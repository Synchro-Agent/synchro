// Công cụ fs_* cho model: làm trên tệp thật trong thư mục người dùng đã cấp và thư mục nháp của đoạn chat. Mọi đường
// dẫn đi qua ctx.resolve (R4). Ghi đè và chuyển vào Thùng rác luôn có bản sao để hoàn tác; không bao giờ xóa vĩnh viễn.
// Việc nhiều tệp (đổi tên, xóa hàng loạt) được xét từng tệp: mỗi (lớp rủi ro, thư mục) một mục duyệt, tệp nháp không
// kéo cả lô xuống mức tự chạy. Ghi vào chỗ máy tự chạy (.git, tệp khởi động shell, LaunchAgents) hỏi mỗi lần.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { DeskToolDef } from "../../../../shared/desktop/protocol";
import type { GrantView, LocalTool, PermSpec, RiskClass, ToolCtx } from "../../contracts";
import type { Backups } from "./backup";
import { canConvert, convert, targetExt } from "./convert";
import { autoExecPath, fromOutside, fromOutsideDir, inside, isSecretPath, writeAtomic } from "./pathguard";
import { readForModel } from "./readers";

export type FsDeps = { backups: Backups; trash(p: string): Promise<void>; rg(): Promise<string | null> };

const WRITE_MAX = 5 * 1048576;
const SKIP = new Set([".git", "node_modules", ".DS_Store", ".next", "__pycache__", ".venv", "dist", "build", ".Trash"]);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const def = (d: Omit<DeskToolDef, "family">): DeskToolDef => ({ ...d, family: "fs" });

type Where = { root: GrantView | null; draft: boolean; name: string };
function where(ctx: ToolCtx, real: string): Where {
  if (inside(real, ctx.draftDir, true)) return { root: null, draft: true, name: "Nháp" };
  let best: GrantView | null = null;
  for (const g of ctx.grants()) if (inside(real, g.root, true) && (!best || g.root.length > best.root.length)) best = g;
  return { root: best, draft: false, name: best?.name ?? path.basename(real) };
}
function spec(cls: RiskClass, w: Where, real: string, title: string, detail = ""): PermSpec {
  const secret = isSecretPath(real);
  const auto = cls === "fs-read" ? null : autoExecPath(real);
  const c: RiskClass = auto ? "exec-danger" : secret ? "fs-secret" : w.draft && cls !== "fs-read" ? "fs-write" : cls;
  const key = `${c}@${w.root?.root ?? (w.draft ? "draft" : real)}`;
  const name = path.basename(real);
  const t = auto
    ? `Ghi vào chỗ máy tự chạy ‘${name}’?`
    : secret
      ? cls === "fs-read"
        ? `Đọc tệp bí mật ${name}?`
        : `Đụng vào tệp bí mật ${name}?`
      : title;
  if (auto) detail = `${auto}\n\n${detail || real}`;
  return {
    cls: c,
    target: { kind: "path", id: real, label: real },
    key,
    title: t,
    detail,
    session: true,
    always: true,
  };
}
// Gộp các mục cùng khóa (cùng lớp, cùng thư mục) của một lô: mỗi khóa một mục duyệt, chi tiết liệt kê đủ tệp của mục.
function merge(list: { s: PermSpec; line: string }[]): PermSpec[] {
  const by = new Map<string, { s: PermSpec; lines: string[] }>();
  for (const { s, line } of list) {
    const g = by.get(s.key);
    if (g) g.lines.push(line);
    else by.set(s.key, { s, lines: [line] });
  }
  return [...by.values()].map(({ s, lines }) => {
    const head = s.cls === "exec-danger" ? `${s.detail.split("\n\n")[0]}\n\n` : "";
    return { ...s, detail: `${head}${lines.join("\n")}`.slice(0, 20_000) };
  });
}
const exists = (p: string) =>
  fs.promises.lstat(p).then(
    () => true,
    () => false,
  );
const kb = (n: number) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;

async function tree(dir: string, depth: number, max: number): Promise<string[]> {
  const out: string[] = [];
  const walk = async (d: string, lvl: number, pre: string) => {
    if (out.length >= max) return;
    let ents: fs.Dirent[];
    try {
      ents = await fs.promises.readdir(d, { withFileTypes: true });
    } catch (e) {
      out.push(`${pre}[không đọc được: ${(e as NodeJS.ErrnoException).code}]`);
      return;
    }
    ents.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    for (const e of ents) {
      if (out.length >= max) {
        out.push(`${pre}…`);
        return;
      }
      if (SKIP.has(e.name)) {
        if (e.isDirectory()) out.push(`${pre}${e.name}/ (bỏ qua)`);
        continue;
      }
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        out.push(`${pre}${e.name}/`);
        if (lvl < depth) await walk(p, lvl + 1, `${pre}  `);
      } else if (e.isSymbolicLink()) out.push(`${pre}${e.name} → (liên kết)`);
      else {
        const st = await fs.promises.stat(p).catch(() => null);
        out.push(`${pre}${e.name}${st ? ` (${kb(st.size)})` : ""}`);
      }
    }
  };
  await walk(dir, 1, "");
  return out;
}

/** Cây rút gọn của các thư mục đã cấp (≤ 8 KB) cho manifest và lời nhắc của lượt. */
export async function folderTree(grants: GrantView[], draft: string, max = 8 * 1024): Promise<string> {
  const parts: string[] = [];
  for (const g of grants)
    parts.push(
      `${g.root} (${g.mode === "rw" ? "đọc ghi" : "chỉ đọc"})\n` +
        (await tree(g.root, 2, 120)).map((l) => `  ${l}`).join("\n"),
    );
  parts.push(`${draft} (thư mục nháp của đoạn chat, ghi tự do)`);
  const s = parts.join("\n");
  return s.length > max ? `${s.slice(0, max - 20)}\n…(đã lược)` : s;
}

/** " · +3 −1 dòng": máy chủ đọc hai số này để ghi +/− ở bước sửa tệp trong Levitate (server/desktop/codeturn.ts). */
function changed(a: string, b: string): string {
  const n = new Map<string, number>();
  // Xuống dòng ở cuối tệp không phải một dòng nữa: đếm như git, để khớp với khung Thay đổi.
  const rows = (s: string) => (s ? s.replace(/\n$/, "").split("\n") : []);
  for (const l of rows(a)) n.set(l, (n.get(l) ?? 0) - 1);
  for (const l of rows(b)) n.set(l, (n.get(l) ?? 0) + 1);
  let add = 0;
  let del = 0;
  for (const v of n.values()) {
    if (v > 0) add += v;
    else del -= v;
  }
  return ` · +${add} −${del} dòng`;
}

function diffLines(a: string, b: string, ctxN = 2): string {
  const x = a.split("\n");
  const y = b.split("\n");
  let s = 0;
  while (s < x.length && s < y.length && x[s] === y[s]) s++;
  let e = 0;
  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const from = Math.max(0, s - ctxN);
  const out = [`@@ dòng ${from + 1} @@`];
  for (let i = from; i < s; i++) out.push(`  ${x[i]}`);
  for (let i = s; i < x.length - e; i++) out.push(`- ${x[i]}`);
  for (let i = s; i < y.length - e; i++) out.push(`+ ${y[i]}`);
  for (let i = y.length - e; i < Math.min(y.length, y.length - e + ctxN); i++) out.push(`  ${y[i]}`);
  return out.join("\n").slice(0, 20_000);
}

export function fsTools(d: FsDeps): LocalTool[] {
  const list: LocalTool = {
    def: def({
      name: "fs_list",
      label: "Xem thư mục {path}",
      readOnly: true,
      description:
        "Liệt kê thư mục trên máy Mac của người dùng (trong các thư mục đã cấp và thư mục nháp). Bỏ qua .git, " +
        "node_modules. " +
        "Không có path: liệt kê mọi thư mục đã cấp.",
      input_schema: {
        type: "object",
        properties: {
          path: { type: "string" },
          depth: { type: "number", description: "1–5, mặc định 2" },
          max: { type: "number" },
        },
      },
    }),
    async classify(input, ctx) {
      if (!str(input.path))
        return [spec("fs-read", { root: null, draft: false, name: "" }, ctx.draftDir, "Xem thư mục")];
      const real = await ctx.resolve(str(input.path), "ro");
      return [spec("fs-read", where(ctx, real), real, "Xem thư mục")];
    },
    async run(input, ctx) {
      const depth = Math.max(1, Math.min(Number(input.depth) || 2, 5));
      const max = Math.max(10, Math.min(Number(input.max) || 500, 3000));
      if (!str(input.path)) return { content: await folderTree(ctx.grants(), ctx.draftDir, 60_000) };
      const real = await ctx.resolve(str(input.path), "ro");
      return { content: `${real}\n${(await tree(real, depth, max)).join("\n") || "(trống)"}` };
    },
  };

  const read: LocalTool = {
    def: def({
      name: "fs_read",
      label: "Đọc tệp {path}",
      readOnly: true,
      description:
        "Đọc tệp trên máy Mac ngay tại chỗ, người dùng không phải tải lên: chữ theo dòng (offset, limit), Excel/CSV " +
        "(tóm tắt từng sheet + CSV `rows` dòng đầu, chọn `sheet`), Word .docx/.doc, PDF (offset/limit theo " +
        "trang), ảnh (kể cả HEIC, " +
        "gửi bản thu nhỏ). Tính toán trên bảng lớn thì dùng shell_run với python/node của máy rồi chỉ đọc kết quả.",
      input_schema: {
        type: "object",
        properties: {
          path: { type: "string" },
          offset: { type: "number" },
          limit: { type: "number" },
          sheet: { type: "string" },
          rows: { type: "number" },
        },
        required: ["path"],
      },
    }),
    async classify(input, ctx) {
      const real = await ctx.resolve(str(input.path), "ro");
      return [spec("fs-read", where(ctx, real), real, "Đọc tệp")];
    },
    async run(input, ctx) {
      const real = await ctx.resolve(str(input.path), "ro");
      const r = await readForModel(real, {
        offset: Number(input.offset) || undefined,
        limit: Number(input.limit) || undefined,
        sheet: str(input.sheet) || undefined,
        rows: Number(input.rows) || undefined,
      });
      // Tệp tải về hay lưu từ thư (thư mục Tải về, Mail, dấu quarantine của macOS): nội dung lạ (taint).
      return { content: r.content, images: r.images, taint: await fromOutside(real) };
    },
  };

  const search: LocalTool = {
    def: def({
      name: "fs_search",
      label: "Tìm tệp {query}",
      readOnly: true,
      description: "Tìm tệp theo tên (glob, ví dụ *.xlsx) và/hoặc nội dung (chữ hay regex) trong thư mục đã cấp.",
      input_schema: {
        type: "object",
        properties: {
          path: { type: "string" },
          name: { type: "string" },
          query: { type: "string" },
          max: { type: "number" },
        },
      },
    }),
    async classify(input, ctx) {
      const real = await ctx.resolve(str(input.path) || ctx.grants()[0]?.root || ctx.draftDir, "ro");
      return [spec("fs-read", where(ctx, real), real, "Tìm tệp")];
    },
    async run(input, ctx) {
      const real = await ctx.resolve(str(input.path) || ctx.grants()[0]?.root || ctx.draftDir, "ro");
      const max = Math.max(1, Math.min(Number(input.max) || 200, 2000));
      const rg = await d.rg();
      const lines = rg
        ? await searchRg(rg, real, str(input.name), str(input.query), max, ctx.signal)
        : await searchNode(real, str(input.name), str(input.query), max);
      // Tìm nội dung không bao giờ trả dòng của tệp bí mật (khóa, .env): đọc tệp đó phải qua fs_read và thẻ duyệt.
      const shown = str(input.query) ? lines.filter((l) => !isSecretPath(lineFile(l))) : lines;
      const hidden = lines.length - shown.length;
      const note = hidden ? `\n(bỏ ${hidden} dòng của tệp bí mật; đọc tệp đó bằng fs_read nếu cần)` : "";
      const content = shown.length ? shown.join("\n") + note : `Không tìm thấy.${note}`;
      return { content, taint: !!str(input.query) && fromOutsideDir(real) };
    },
  };

  const write: LocalTool = {
    def: def({
      name: "fs_write",
      label: "Ghi tệp {path}",
      readOnly: false,
      description:
        "Tạo tệp mới hoặc ghi đè tệp trong thư mục đã cấp ghi (hay thư mục nháp). Ghi đè có bản sao để hoàn tác. " +
        "encoding: utf8 (mặc định) hoặc base64. Tối đa 5 MB; lớn hơn thì tạo bằng shell_run.",
      input_schema: {
        type: "object",
        properties: {
          path: { type: "string" },
          content: { type: "string" },
          encoding: { type: "string", enum: ["utf8", "base64"] },
        },
        required: ["path", "content"],
      },
    }),
    async classify(input, ctx) {
      const real = await ctx.resolve(str(input.path), "rw");
      const size =
        str(input.encoding) === "base64"
          ? Math.floor(str(input.content).length * 0.75)
          : Buffer.byteLength(str(input.content));
      if (size > WRITE_MAX) throw new Error("Nội dung quá 5 MB; tạo tệp lớn bằng shell_run.");
      const w = where(ctx, real);
      if (await exists(real)) {
        return [spec("fs-overwrite", w, real, `Ghi đè tệp trong ‘${w.name}’? Synchro giữ bản sao để hoàn tác.`, real)];
      }
      return [spec("fs-write", w, real, `Tạo tệp mới trong ‘${w.name}’`, real)];
    },
    async run(input, ctx) {
      const real = await ctx.resolve(str(input.path), "rw");
      await fs.promises.mkdir(path.dirname(real), { recursive: true });
      // Thư mục cha vừa tạo cũng phải còn trong gốc đã cấp (không ai chen symlink vào giữa).
      const again = await ctx.resolve(real, "rw");
      const bak = await d.backups.save(again, "overwrite", ctx.env.conv);
      const text = str(input.encoding) !== "base64";
      const before = text && bak ? await fs.promises.readFile(again, "utf8") : "";
      const data = str(input.encoding) === "base64" ? Buffer.from(str(input.content), "base64") : str(input.content);
      await writeAtomic(again, data);
      const plus = typeof data === "string" ? changed(before, data) : "";
      const copy = bak ? ` · bản sao ${bak.id}` : "";
      return { content: `${bak ? "Đã ghi đè" : "Đã tạo"} ${again} (${kb(Buffer.byteLength(data))})${plus}${copy}` };
    },
  };

  const edit: LocalTool = {
    def: def({
      name: "fs_edit",
      label: "Sửa tệp {path}",
      readOnly: false,
      description:
        "Sửa tệp chữ: thay đoạn `old` (phải khớp đúng một chỗ, hoặc đặt all=true để thay mọi chỗ) bằng `new`. " +
        "Trả về diff. Có bản sao để hoàn tác.",
      input_schema: {
        type: "object",
        properties: {
          path: { type: "string" },
          old: { type: "string" },
          new: { type: "string" },
          all: { type: "boolean" },
        },
        required: ["path", "old", "new"],
      },
    }),
    async classify(input, ctx) {
      const real = await ctx.resolve(str(input.path), "rw");
      const w = where(ctx, real);
      return [
        spec(
          "fs-overwrite",
          w,
          real,
          `Sửa tệp trong ‘${w.name}’? Synchro giữ bản sao để hoàn tác.`,
          `${real}\n\n- ${str(input.old).slice(0, 2000)}\n+ ${str(input.new).slice(0, 2000)}`,
        ),
      ];
    },
    async run(input, ctx) {
      const real = await ctx.resolve(str(input.path), "rw");
      const old = str(input.old);
      if (!old) throw new Error("Thiếu đoạn old.");
      const text = await fs.promises.readFile(real, "utf8");
      const n = text.split(old).length - 1;
      if (!n || (n > 1 && input.all !== true))
        throw new Error(
          n
            ? `Đoạn old khớp ${n} chỗ; thêm ngữ cảnh để chỉ khớp một chỗ, hoặc đặt all=true để thay hết.`
            : "Không tìm thấy đoạn old trong tệp.",
        );
      const next = text.split(old).join(str(input.new));
      const bak = await d.backups.save(real, "overwrite", ctx.env.conv);
      await writeAtomic(real, next);
      const head = `Đã sửa ${real}${changed(text, next)}${bak ? ` · bản sao ${bak.id}` : ""}`;
      return { content: `${head}\n${diffLines(text, next)}` };
    },
  };

  const move: LocalTool = {
    def: def({
      name: "fs_move",
      label: "Đổi tên, di chuyển tệp",
      readOnly: false,
      description:
        "Đổi tên / di chuyển một hay nhiều tệp theo kế hoạch moves: [{from, to}] (đổi tên hàng loạt: một lần " +
        "duyệt cho cả " +
        "kế hoạch). Đích đã có tệp thì chỉ ghi đè khi overwrite=true (có bản sao).",
      input_schema: {
        type: "object",
        properties: {
          moves: {
            type: "array",
            items: {
              type: "object",
              properties: { from: { type: "string" }, to: { type: "string" } },
              required: ["from", "to"],
            },
          },
          overwrite: { type: "boolean" },
        },
        required: ["moves"],
      },
    }),
    async classify(input, ctx) {
      const moves = Array.isArray(input.moves) ? (input.moves as { from?: unknown; to?: unknown }[]) : [];
      if (!moves.length || moves.length > 2000) throw new Error("Cần 1–2000 mục trong moves.");
      const list: { s: PermSpec; line: string }[] = [];
      for (const m of moves) {
        const from = await ctx.resolve(str(m.from), "rw");
        const to = await ctx.resolve(str(m.to), "rw");
        const over = await exists(to);
        if (over && input.overwrite !== true) throw new Error(`${to} đã có; đặt overwrite=true nếu muốn ghi đè.`);
        const line = `${from} → ${to}`;
        // Cả nguồn lẫn đích đều được xét: chuyển tệp ra khỏi thư mục đã cấp là xóa nó khỏi đó; chuyển tệp bí mật đi
        // đâu (kể cả vào nháp rồi đọc) cũng là đụng vào tệp bí mật.
        const wf = where(ctx, from);
        const wt = where(ctx, to);
        const title = (w: Where) => `Đổi tên ${moves.length} tệp${over ? " (có ghi đè)" : ""} trong ‘${w.name}’?`;
        list.push({ s: spec(over ? "fs-overwrite" : "fs-write", wt, to, title(wt), line), line });
        // Chuyển sang thư mục khác (hay vào nháp) là lấy tệp ra khỏi thư mục nguồn: tính như chuyển vào Thùng rác.
        const away = wf.draft !== wt.draft || wf.root?.root !== wt.root?.root;
        list.push({ s: spec(away ? "fs-delete" : "fs-write", wf, from, title(wf), line), line });
      }
      return merge(list);
    },
    async run(input, ctx) {
      const moves = input.moves as { from: string; to: string }[];
      const done: string[] = [];
      for (const m of moves) {
        const from = await ctx.resolve(m.from, "rw");
        const to = await ctx.resolve(m.to, "rw");
        await fs.promises.mkdir(path.dirname(to), { recursive: true });
        if (await exists(to)) {
          await d.backups.save(to, "overwrite", ctx.env.conv);
          await d.trash(to);
        }
        try {
          await fs.promises.rename(from, to);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
          // Khác ổ đĩa: chép rồi chuyển bản gốc vào Thùng rác (không xóa vĩnh viễn).
          await fs.promises.cp(from, to, { recursive: true, verbatimSymlinks: true });
          await d.trash(from);
        }
        done.push(`${from} → ${to}`);
      }
      return { content: `Đã chuyển ${done.length} mục:\n${done.join("\n")}` };
    },
  };

  const del: LocalTool = {
    def: def({
      name: "fs_delete",
      label: "Chuyển vào Thùng rác",
      readOnly: false,
      description:
        "Chuyển tệp hay thư mục vào Thùng rác của macOS (không bao giờ xóa vĩnh viễn; có bản sao để hoàn tác).",
      input_schema: {
        type: "object",
        properties: { paths: { type: "array", items: { type: "string" } } },
        required: ["paths"],
      },
    }),
    async classify(input, ctx) {
      const ps = Array.isArray(input.paths) ? input.paths.map(String) : [];
      if (!ps.length || ps.length > 1000) throw new Error("Cần 1–1000 đường dẫn.");
      const reals: string[] = [];
      for (const p of ps) reals.push(await ctx.resolve(p, "rw"));
      for (const r of reals) {
        if (ctx.grants().some((g) => g.root === r)) throw new Error(`Không xóa cả thư mục đã cấp (${r}).`);
      }
      const title = `Chuyển ${reals.length} tệp vào Thùng rác?`;
      return merge(reals.map((r) => ({ s: spec("fs-delete", where(ctx, r), r, title, r), line: r })));
    },
    async run(input, ctx) {
      const out: string[] = [];
      for (const p of (input.paths as unknown[]).map(String)) {
        const real = await ctx.resolve(p, "rw");
        await d.backups.save(real, "trash", ctx.env.conv);
        await d.trash(real);
        out.push(real);
      }
      return { content: `Đã chuyển ${out.length} mục vào Thùng rác:\n${out.join("\n")}` };
    },
  };

  const conv: LocalTool = {
    def: def({
      name: "fs_convert",
      label: "Đổi định dạng {path}",
      readOnly: false,
      description:
        "Đổi định dạng tệp bằng công cụ của macOS: ảnh (jpg/png/heic/tiff/gif/bmp/pdf, size = cạnh dài), văn bản " +
        "(txt/html/rtf/doc/docx/odt), âm thanh (m4a/wav/aiff/caf/aac), bảng tính (csv/xlsx). Đầu ra mặc định " +
        "vào thư mục nháp.",
      input_schema: {
        type: "object",
        properties: {
          path: { type: "string" },
          to: { type: "string" },
          out: { type: "string" },
          size: { type: "number" },
        },
        required: ["path", "to"],
      },
    }),
    async classify(input, ctx) {
      const src = await ctx.resolve(str(input.path), "ro");
      if (!canConvert(src, str(input.to)))
        throw new Error(`Chưa đổi được ${path.extname(src) || "tệp này"} sang ${str(input.to)}.`);
      const out = await ctx.resolve(outOf(ctx, src, input), "rw");
      const w = where(ctx, out);
      if (await exists(out)) return [spec("fs-overwrite", w, out, `Ghi đè ${path.basename(out)}?`, out)];
      return [spec("fs-write", w, out, `Tạo ${path.basename(out)}`, out)];
    },
    async run(input, ctx) {
      const src = await ctx.resolve(str(input.path), "ro");
      const out = await ctx.resolve(outOf(ctx, src, input), "rw");
      await d.backups.save(out, "overwrite", ctx.env.conv);
      await convert(src, str(input.to), out, { size: Number(input.size) || undefined });
      const st = await fs.promises.stat(out);
      return { content: `Đã tạo ${out} (${kb(st.size)})` };
    },
  };
  return [list, read, search, write, edit, move, del, conv];
}

function outOf(ctx: ToolCtx, src: string, input: Record<string, unknown>) {
  const o = str(input.out);
  if (o) return o;
  return path.join(ctx.draftDir, `${path.basename(src, path.extname(src))}.${targetExt(str(input.to))}`);
}

// "tệp:dòng:nội dung" (rg -n, tìm bằng Node) hay chỉ "tệp" (tìm theo tên): phần tên tệp.
function lineFile(l: string) {
  const m = /^(.*?):\d+:/.exec(l);
  return m ? m[1] : l;
}

function searchRg(
  rg: string,
  dir: string,
  name: string,
  query: string,
  max: number,
  signal: AbortSignal,
): Promise<string[]> {
  const args = query
    ? ["-n", "--max-columns", "300", "--max-count", "5", "-S", ...(name ? ["-g", name] : []), "--", query, dir]
    : ["--files", ...(name ? ["-g", name] : []), dir];
  return new Promise((ok) => {
    execFile(rg, args, { signal, maxBuffer: 16 * 1048576, timeout: 60_000 }, (e, out) => {
      // rg thoát 1 khi không có kết quả: không phải lỗi.
      if (e && (e as { code?: unknown }).code !== 1 && !out) console.error("[fs_search] rg:", e.message);
      ok(
        String(out ?? "")
          .split("\n")
          .filter(Boolean)
          .slice(0, max),
      );
    });
  });
}

async function searchNode(dir: string, name: string, query: string, max: number): Promise<string[]> {
  const re = name
    ? new RegExp(
        `^${name
          .replace(/[.+^${}()|[\]\\]/g, "\\$&")
          .replace(/\*/g, ".*")
          .replace(/\?/g, ".")}$`,
        "i",
      )
    : null;
  const out: string[] = [];
  const walk = async (d: string, depth: number) => {
    if (out.length >= max || depth > 12) return;
    let ents: fs.Dirent[] = [];
    try {
      ents = await fs.promises.readdir(d, { withFileTypes: true });
    } catch (e) {
      console.error("[fs_search] đọc thư mục:", d, (e as Error).message);
      return;
    }
    for (const e of ents) {
      if (out.length >= max) return;
      if (SKIP.has(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p, depth + 1);
      else if (e.isFile() && (!re || re.test(e.name))) {
        if (!query) out.push(p);
        else if (isSecretPath(p)) continue;
        else {
          const st = await fs.promises.stat(p);
          if (st.size > 2 * 1048576) continue;
          const lines = (await fs.promises.readFile(p, "utf8")).split("\n");
          lines.forEach((l, i) => {
            if (out.length < max && l.includes(query)) out.push(`${p}:${i + 1}:${l.slice(0, 300)}`);
          });
        }
      }
    }
  };
  await walk(dir, 0);
  return out;
}
