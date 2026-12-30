// Chỉnh trang của dự án ngay trong khung Xem trước. Khung (trang cục bộ của app) tính thay đổi; ở đây chỉ đọc và ghi
// tệp: trong thư mục người dùng đã cấp quyền sửa, tệp vẫn đúng bản vừa đọc, và lần ghi đầu của mỗi lần chỉnh có điểm
// khôi phục trước đó. Trang đang xem không gọi được gì ở đây.
import fs from "node:fs";
import path from "node:path";
import { walker } from "../../../shared/visualedit/walk.mjs";
import type { Core } from "../agent/core";
import { FilePanel } from "../agent/fs/filepanel";
import { guard, isSecretPath, openNoFollow, PathError } from "../agent/fs/pathguard";
import { isCodeKey } from "../chatkeys";
import type { ShellHooks } from "../contracts";
import { run } from "../xcode/run";
import type { Page } from "./pages";
import type { FromPick } from "./pick";
import { devServers } from "./servers";
import type { Sites } from "./site";
import { Watch } from "./watch";

export type EditCore = Pick<Core, "grants" | "draftDir" | "backups" | "deny"> & { code: Pick<Core["code"], "point" | "points" | "at"> };
export type EditText = { text: string; rev: string } | null;
export type EditSaved = { rev: string } | { moved: true };
export type SeenPages = { root: string; pages: { path: string; at: number }[]; dev: { dir: string; cmd: string }[] }[];
/** page: tệp của trang tĩnh, rỗng khi trang do máy chủ dev dựng. */
export type EditWhere = { page: string; writable: boolean };

const SEE = /\.(?:html?|svg|png|jpe?g|webp|avif|gif|pdf)$/i;
const IMG = /\.(?:png|jpe?g|webp|gif|avif|svg)$/i, IMG_MAX = 16 * 1048576;
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const str = (v: unknown, n = 4000) => (typeof v === "string" && v.length <= n ? v : "");

export function registerEditing(h: ShellHooks, core: EditCore, d: { page(p: unknown): Page; key(p: unknown): string;
  sites: Sites; get(chat: string): Page | undefined }) {
  const V = ["preview"];
  const roots = (chat: string) => core.grants.views(chat).map((g) => ({ root: g.root, mode: g.mode }));
  const files = new FilePanel({ backups: core.backups, deny: core.deny, roots,
    trash: () => Promise.reject(new Error("Không xóa tệp ở đây.")) });

  // ---- Trang đang xem thuộc thư mục nào
  const known = new Map<string, string>();
  const rootOf = async (p: Page): Promise<string> => {
    const site = d.sites.find(p.url()), all = roots(p.chat).map((r) => r.root);
    if (site) return site.root;
    const host = new URL(p.url()).host.replace(/^(?:127\.0\.0\.1|\[::1\]|0\.0\.0\.0)/, "localhost");
    const k = `${p.chat} ${host}`, had = known.get(k);
    if (had && all.includes(had)) return had;
    const srv = (await devServers(run, all)).find((s) => new URL(s.url).host === host);
    if (!srv) throw new Error("Trang này không chạy từ thư mục của phiên nên không chỉnh được ở đây.");
    known.set(k, srv.root);
    return srv.root;
  };
  const inRoot = async (raw: unknown, name = "path") => {
    const p = d.page(raw), rel = str(obj(raw)[name]);
    if (!rel || path.isAbsolute(rel) || rel.split("/").includes("..")) throw new Error("Đường dẫn không hợp lệ.");
    return { p, full: path.join(await rootOf(p), rel) };
  };

  // ---- Tệp đổi ở chỗ khác
  const watches = new Map<string, Watch>();
  const follow = (p: Page) => rootOf(p).then((root) => {
    let w = watches.get(p.chat);
    if (!w) watches.set(p.chat, w = new Watch(() => {
      const now = d.get(p.chat);
      if (!now) return;
      // Đang chỉnh: khung chỉnh còn việc đang ghi, để nó tự dựng lại trang. Máy chủ dev thì tự nạp phần vừa đổi.
      if (now.picking.on) h.ipc.send("preview", "preview:moved", { chat: now.chat });
      else if (d.sites.find(now.url())) now.wc.reloadIgnoringCache();
    }));
    w.follow(root);
    return root;
  }, () => watches.get(p.chat)?.follow("")); // trang ngoài: không có thư mục nào để theo dõi
  const drop = (chat: string) => { watches.get(chat)?.close(); watches.delete(chat); };

  h.ipc.handle("preview:pages", V, (raw): SeenPages => roots(d.key(raw)).map(({ root }) => {
    const r = walker(fs, path, root).pages();
    return { root, dev: r.dev, pages: r.pages.filter((x) => SEE.test(x.path)).slice(0, 80) };
  }));
  h.ipc.handle("preview:edit", V, async (raw): Promise<EditWhere | null> => {
    const p = d.page(raw);
    if (obj(raw).on !== true) { await p.picking.stop(); return null; }
    const root = await rootOf(p);
    await follow(p);
    const g = core.grants.views(p.chat).find((x) => x.root === root);
    if (g?.mode !== "rw") throw new Error("Thư mục này chỉ được đọc.");
    void p.picking.start();
    return { page: d.sites.find(p.url())?.path ?? "", writable: true };
  });
  h.ipc.handle("preview:tell", V, (raw) => {
    const m = obj(obj(raw).m);
    if (typeof m.t !== "string") throw new Error("Thiếu nội dung.");
    return d.page(raw).picking.send(m);
  });
  h.ipc.handle("preview:sources", V, async (raw) => {
    const o = obj(raw), needles = (Array.isArray(o.needles) ? o.needles : []).filter((n): n is string =>
      typeof n === "string" && n.length > 2 && n.length < 300).slice(0, 12);
    const r = walker(fs, path, await rootOf(d.page(raw))).sources({ page: str(o.page), needles });
    return { ...r, files: r.files.filter((f: { path: string }) => !isSecretPath(f.path)) };
  });
  h.ipc.handle("preview:read", V, async (raw): Promise<EditText> => {
    const { p, full } = await inRoot(raw);
    if (!fs.existsSync(full)) return null;
    const r = await files.read(p.chat, full);
    return { text: r.text, rev: r.rev };
  });

  // Mỗi lần chỉnh một điểm khôi phục, chụp trước khi tệp đầu tiên bị đổi.
  const marked = new Map<string, string>();
  h.ipc.handle("preview:save", V, async (raw): Promise<EditSaved> => {
    const { p, full } = await inRoot(raw), o = obj(raw), edit = str(o.edit, 40);
    if (typeof o.text !== "string" || o.text.length > 2_000_000 || !str(o.rev, 100)) throw new Error("Thiếu nội dung.");
    if (!p.picking.on) throw new Error("Chưa bật chỉnh.");
    const real = files.at(p.chat, full, "rw");
    if (isSecretPath(real)) throw new Error("Không sửa tệp này ở đây được.");
    if (marked.get(p.chat) !== edit && isCodeKey(p.chat)) {
      await core.code.point(p.chat, "Trước khi chỉnh trên trang").catch((e: Error) =>
        console.warn("[preview] chưa chụp được điểm khôi phục:", e.message));
      marked.set(p.chat, edit);
    }
    const r = await files.save(p.chat, full, o.text, str(o.rev, 100));
    if ("changed" in r) return { moved: true };
    watches.get(p.chat)?.wrote(full);
    return { rev: r.rev };
  });
  /** Ảnh người dùng chọn: vào thư mục ảnh của dự án, không đè tệp có sẵn. */
  h.ipc.handle("preview:image", V, async (raw): Promise<string> => {
    const o = obj(raw), { p, full: dir } = await inRoot(raw, "dir");
    const bytes = o.bytes instanceof Uint8Array ? o.bytes : null;
    const name = path.basename(str(o.name, 200)).replace(/[^\p{L}\p{N}._-]+/gu, "-");
    if (!bytes || bytes.length > IMG_MAX || !IMG.test(name) || name.startsWith("."))
      throw new Error("Chỉ dùng được ảnh dưới 16 MB.");
    let real: string;
    try {
      real = guard(dir, roots(p.chat), "rw", undefined, core.deny);
    } catch (e) {
      if (!(e instanceof PathError)) throw e;
      throw new Error("Thư mục này chỉ được đọc.", { cause: e });
    }
    await fs.promises.mkdir(real, { recursive: true });
    const { name: base, ext } = path.parse(name);
    const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL;
    for (let i = 1; i < 100; i++) {
      const file = i === 1 ? name : `${base}-${i}${ext}`;
      const fh = await openNoFollow(path.join(real, file), flags).catch((e: NodeJS.ErrnoException) => {
        if (e.code === "EEXIST") return null;
        throw e;
      });
      if (!fh) continue;
      await fh.writeFile(bytes).finally(() => fh.close());
      watches.get(p.chat)?.wrote(path.join(dir, file));
      return `${str(o.dir)}/${file}`.replace(/^\.\//, "");
    }
    throw new Error("Đã có mục trùng tên.");
  });
  h.ipc.handle("preview:ask", V, async (raw) => {
    const p = d.page(raw), o = obj(raw), title = str(o.title, 6000).trim(), about = str(o.text, 20_000);
    if (!title) throw new Error("Thiếu nội dung.");
    const jpeg = o.pic !== true ? null : await p.picking.shot().catch((e: Error) => {
      console.warn("[preview] ảnh của phần tử:", e.message);
      return null;
    });
    const at = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
    const f = path.join(core.draftDir(p.chat), `phan-tu-${at}.jpg`), code = isCodeKey(p.chat);
    if (jpeg) await fs.promises.writeFile(f, jpeg);
    // Phiên Levitate chạy ngay trên máy này nên đọc ảnh theo đường dẫn; đoạn chat thường thì đính kèm ảnh vào tin.
    const pic = jpeg && code ? `${h.lang() === "en" ? "Picture of the element" : "Ảnh của phần tử"}: ${f}` : "";
    h.compose({ text: [title, about, pic].filter(Boolean).join("\n\n"), folder: null, send: true, chat: p.chat,
      files: jpeg && !code ? [{ name: path.basename(f), mime: "image/jpeg", size: jpeg.length,
        bytes: new Uint8Array(jpeg).buffer }] : [] });
  });
  return {
    follow, drop,
    said: (p: Page, m: FromPick) => h.ipc.send("preview", "preview:said", { chat: p.chat, m }),
    close: () => { for (const c of [...watches.keys()]) drop(c); },
  };
}
