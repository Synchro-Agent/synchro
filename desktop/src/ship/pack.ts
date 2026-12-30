// "Đưa lên web" và "Chia sẻ phiên" khi phiên mở thư mục trên máy Mac. Ba công cụ chỉ dành cho cú bấm của người dùng:
// hidden, nên không manifest nào khai chúng cho model. Mọi thứ sắp rời máy được đọc, quét khóa rồi cho người dùng xem
// trên thẻ của app; sau khi họ đồng ý thì gửi đúng những byte đã đọc lúc đó, bằng chữ ký của máy, tới vé máy chủ phát.
import crypto from "node:crypto";
import path from "node:path";
import { shipMessage } from "../../../shared/desktop/canon";
import { collect, ShipError, type Collected, type ShipReader } from "../../../shared/shipcollect";
import { envLevel, dropSecrets, secretForms } from "../../../shared/secretscan";
import { envOf, scanFiles, type Hit } from "../../../shared/shipprep";
import { manifestText } from "../../../shared/shippack";
import * as walk from "../../../shared/shipwalk.cjs";
import type { FileChange, FilePatch } from "../../../shared/types/code";
import type { Http } from "../agent/channel";
import { isSecretPath } from "../agent/fs/pathguard";
import type { CodeSessions } from "../code/sessions";
import { isCodeKey } from "../chatkeys";
import type { LocalTool, PermSpec, ToolCtx } from "../contracts";

type Deps = {
  http: Http; device(): { id: string; sign(m: string): string } | null;
  code: Pick<CodeSessions, "list" | "patch">; en(): boolean;
};
const PART = 3 * 1048576;
/** Bản chia sẻ giữ tối đa 1 MB code (server/codeshare.ts): gửi hơn nữa là thừa. */
const DIFF_BYTES = 2 * 1048576;
const sha = (s: string | Uint8Array) => crypto.createHash("sha256").update(s).digest("hex");
const str = (v: unknown, n = 2000) => (typeof v === "string" && v.length <= n ? v : "");
const mb = (n: number, en: boolean) => `${(n / 1048576).toLocaleString(en ? "en-US" : "vi-VN",
  { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;

export function localReader(root: string): ShipReader {
  const open = <T extends { p: string }>(l: T[]) => l.filter((f) => !isSecretPath(path.join(root, f.p)));
  return {
    walk: async (dir) => {
      const w = walk.walk(root, dir, true);
      return { ...w, files: open(w.files) };
    },
    hash: async (paths) => walk.hash(root, open(paths.map((p) => ({ p }))).map((f) => f.p)),
    read: async (files) => new Map(files.flatMap(({ p, s }) => {
      const [b] = walk.chunks(root, [{ p, o: 0, n: Math.max(1, s) }]);
      return b === null ? [] : [[p, new Uint8Array(Buffer.from(b, "base64"))] as const];
    })),
  };
}

/** Gửi từng khúc: máy chủ nhận tối đa vài MB một yêu cầu, và mỗi khúc có chữ ký phủ vé cùng mã băm của nó. */
async function upload(d: Deps, ticket: string, body: unknown, signal: AbortSignal) {
  const dev = d.device();
  if (!dev) throw new Error("Máy này chưa nối với tài khoản.");
  if (!/^[\w-]{20,64}$/.test(ticket)) throw new Error("Lần gửi này không có vé hợp lệ.");
  const all = Buffer.from(JSON.stringify(body)), n = Math.max(1, Math.ceil(all.length / PART));
  for (let part = 0; part < n; part++) {
    signal.throwIfAborted();
    const data = all.subarray(part * PART, (part + 1) * PART).toString("base64");
    const ts = Date.now(), nonce = crypto.randomBytes(12).toString("base64url");
    const sig = dev.sign(shipMessage(dev.id, ts, nonce, ticket, sha(data)));
    const r = await d.http("/api/codeship/upload",
      { deviceId: dev.id, ts, nonce, sig, ticket, part, last: part === n - 1, data });
    if (r.status !== 200) throw new Error(str(r.json?.error, 400) || `Máy chủ trả lỗi ${r.status}.`);
  }
}

type Pack = { c: Collected; found: Hit[]; bodies: Map<string, Uint8Array> | null };
async function pack(root: string, choice: string): Promise<Pack> {
  const r = localReader(root), look = walk.look(root), c = await collect(r, choice);
  const bodies = await r.read(c.items.map((f) => ({ p: f.src, s: f.s })));
  const found = scanFiles(c.items.flatMap((f) => {
    const body = bodies.get(f.src);
    return body ? [{ src: f.src, body }] : [];
  }), await envOf(r, look));
  return { c, found, bodies: found.some((h) => h.level === "block") ? null : bodies };
}

/** Dấu của các giá trị .env: máy chủ nhận ra chúng trong câu chữ của phiên mà không biết chúng là gì. */
async function marks(root: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const vals = (await envOf(localReader(root), walk.look(root))).filter((e) => envLevel(e) === "block")
    .flatMap((e) => secretForms(e.value));
  return { salt, env: [...new Set(vals)].slice(0, 300).map((v) => ({ n: v.length, h: sha(salt + v) })) };
}

type Diff = { files: FileChange[]; patches: FilePatch[] };
async function diff(code: Deps["code"], chat: string, root: string, signal: AbortSignal): Promise<Diff> {
  const files = await code.list(chat), patches: FilePatch[] = [];
  const env = await envOf(localReader(root), walk.look(root));
  let size = 0;
  for (const f of files) {
    signal.throwIfAborted();
    // Tệp giữ khóa: người xem chỉ thấy tên và số dòng.
    if (f.binary || isSecretPath(path.join(root, f.path))) continue;
    const raw = await code.patch(chat, f.path);
    // Giá trị của .env chỉ máy này biết: che ngay ở đây, máy chủ không bao giờ thấy.
    const p = { ...raw, hunks: raw.hunks.map((h) => ({ ...h,
      lines: h.lines.map((l) => dropSecrets(l, env, "<REDACTED_KEY_1>").text) })) };
    size += JSON.stringify(p).length;
    if (size > DIFF_BYTES) break;
    patches.push(p);
  }
  return { files, patches };
}

export function shipTools(d: Deps): LocalTool[] {
  const t = (vi: string, en: string) => (d.en() ? en : vi);
  const input_schema = { type: "object", properties: {} };
  const def = (name: string, label: string) => ({ name, description: label, input_schema, readOnly: true, label,
    family: "fs" as const });
  /** Đúng một thư mục đã cấp cho phiên này, không phải thư mục con hay chỗ khác. */
  const rootOf = async (input: Record<string, unknown>, ctx: ToolCtx) => {
    if (!isCodeKey(ctx.env.conv)) throw new Error("Phiên không hợp lệ.");
    const real = await ctx.resolve(str(input.root), "ro");
    if (!ctx.grants().some((g) => g.root === real)) throw new Error("Phiên này không có quyền với thư mục đó.");
    return real;
  };
  const spec = (o: Pick<PermSpec, "title" | "detail"> & { root: string; ask: boolean }): PermSpec => ({
    cls: o.ask ? "send" : "fs-read", target: { kind: "path", id: o.root, label: o.root },
    key: `ship:${o.root}`, title: o.title, detail: o.detail, session: false, always: false,
    ...(o.ask ? { irreversible: true } : {}),
  });
  const words = (e: unknown) => { throw e instanceof ShipError ? new Error(e.message) : e; };
  const list = (l: string[]) => [...l.slice(0, 40), ...(l.length > 40
    ? [t(`… và ${l.length - 40} tệp khác`, `… and ${l.length - 40} more files`)] : [])].join("\n");
  // Thứ đã đọc lúc hỏi, giữ tới lúc chạy: gửi đúng cái người dùng vừa đồng ý, dù tệp trên đĩa vừa đổi.
  const packs = new WeakMap<ToolCtx, Pack>(), diffs = new WeakMap<ToolCtx, Diff>();

  return [{
    hidden: true, def: def("ship_look", "Xem dự án có gì để đưa lên web"),
    classify: async (input, ctx) => [spec({ root: await rootOf(input, ctx), ask: false,
      title: t("Xem dự án có gì để đưa lên web", "See what this project can publish"), detail: "" })],
    run: async (input, ctx) => {
      const root = await rootOf(input, ctx);
      const body = input.op === "hash"
        ? { hash: sha(manifestText(str(input.choice, 302),
          (await collect(localReader(root), str(input.choice, 302)).catch(words)).items)) }
        : input.op === "env" ? await marks(root) : walk.look(root);
      await upload(d, str(input.ticket), body, ctx.signal);
      return { content: "ok" };
    },
  }, {
    hidden: true, def: def("ship_pack", "Gửi trang của dự án để đưa lên web"),
    classify: async (input, ctx) => {
      const root = await rootOf(input, ctx), p = await pack(root, str(input.choice, 302)).catch(words);
      packs.set(ctx, p);
      const n = p.c.items.length, size = p.c.items.reduce((s, f) => s + f.s, 0);
      const files = list(p.c.items.map((f) => f.src).sort());
      return [spec({ root, ask: !!p.bodies, title: t("Gửi trang này để đưa lên web", "Send this page to publish it"),
        detail: `${t(`${n} tệp, ${mb(size, false)}, sẽ gửi tới Synchro để đưa lên web.`,
          `${n} files, ${mb(size, true)}, will be sent to Synchro to be published.`)}\n${files}` })];
    },
    run: async (input, ctx) => {
      const p = packs.get(ctx);
      if (!p) throw new Error("Chưa đọc được dự án. Hãy thử lại.");
      // Có khóa trong tệp: chỉ gửi danh sách và chỗ có khóa (giá trị đã che), không gửi nội dung tệp nào.
      await upload(d, str(input.ticket), { c: p.c, found: p.found, env: [], bodies: p.bodies
        && Object.fromEntries([...p.bodies].map(([k, v]) => [k, Buffer.from(v).toString("base64")])) }, ctx.signal);
      return { content: "ok" };
    },
  }, {
    hidden: true, def: def("ship_diff", "Gửi code đã đổi của phiên để chia sẻ"),
    classify: async (input, ctx) => {
      const root = await rootOf(input, ctx), got = await diff(d.code, ctx.env.conv!, root, ctx.signal);
      const all = got.files;
      diffs.set(ctx, got);
      return [spec({ root, ask: all.length > 0,
        title: t("Gửi code đã đổi để chia sẻ phiên", "Send the changed code to share this session"),
        detail: `${t(`Phần đã đổi trong ${all.length} tệp sẽ gửi tới Synchro, khóa và mật khẩu được che trước khi lưu.`,
          `Changes in ${all.length} files will be sent to Synchro; keys and passwords are hidden before saving.`)}\n${
          list(all.map((f) => f.path))}` })];
    },
    run: async (input, ctx) => {
      const got = diffs.get(ctx);
      if (!got) throw new Error("Chưa đọc được phần đã đổi. Hãy thử lại.");
      await upload(d, str(input.ticket), got, ctx.signal);
      return { content: "ok" };
    },
  }];
}
