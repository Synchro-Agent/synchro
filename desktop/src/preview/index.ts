// Khung Xem trước (app://local/panels/preview/): thanh địa chỉ là trang cục bộ của app, trang web nằm ở một view riêng
// đặt đúng vào chỗ trống mà khung báo về. Hai bên không nói chuyện được với nhau.
import fs from "node:fs";
import path from "node:path";
import { shell, type Rectangle } from "electron";
import type { Core } from "../agent/core";
import { isChatId, isCodeKey, isDraftKey } from "../chatkeys";
import type { ShellHooks } from "../contracts";
import { bridgeEn } from "../i18n/bridge";
import { run } from "../xcode/run";
import { registerEditing, type EditCore } from "./editing";
import { keepRequest } from "./keep";
import { isSite, type Page, Pages, SIZES, type PageLog, type PageLook, type PageSize } from "./pages";
import { devServers, type DevServer } from "./servers";
import { Sites } from "./site";
import { registerVersions } from "./versions";
import { previewTools } from "./tools";
import { typedUrl } from "./url";

export type PreviewView = { url: string; title: string; loading: boolean; back: boolean; fwd: boolean; error: string;
  dead: boolean; size: PageSize; errors: PageLog[]; own: number; look: PageLook; slides: { n: number; cur: number };
  /** Tệp đang xem khi trang dựng thẳng từ thư mục, rỗng khi là một địa chỉ. */
  file: string };
export type PreviewServers = DevServer[];
const NONE: PreviewView = { url: "", title: "", loading: false, back: false, fwd: false, error: "", dead: false,
  size: "fit", errors: [], own: 0, look: "auto", slides: { n: 0, cur: 0 }, file: "" };
const SEE = /\.(?:html?|svg|png|jpe?g|webp|avif|gif|pdf)$/i;
const PNG = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;

const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const text = (v: unknown, n = 1000) => (typeof v === "string" && v && v.length <= n ? v : undefined);
const box = (v: unknown): Rectangle | null => {
  const o = obj(v);
  const n = ["x", "y", "width", "height"].map((k) => Number(o[k]));
  if (n.some((q) => !Number.isFinite(q) || q < 0 || q > 10_000) || n[2] < 40 || n[3] < 40) return null;
  // Làm tròn từng mép, không làm tròn bề cao: trang không thò xuống dưới khung một điểm.
  const [x, y] = [Math.round(n[0]), Math.round(n[1])];
  return { x, y, width: Math.round(n[0] + n[2]) - x, height: Math.round(n[1] + n[3]) - y };
};

export type Preview = { view(chat: string | null): void; close(): void };

export function registerPreview(h: ShellHooks, core: Pick<Core, "registry"> & EditCore): Preview {
  const V = ["preview"];
  const en = () => h.lang() === "en";
  let viewed: string | null = null;
  // Chỗ trống của khung, đo ở trang của khung; null khi khung cần cả chỗ đó cho mình (vẽ lên ảnh, màn hình trống).
  let room: Rectangle | null = null;
  const sites = new Sites((chat, root) => core.grants.views(chat).some((g) => g.root === root),
    (chat, point, f) => core.code.at(chat, point, f));
  const pages: Pages = new Pages({ sites, said: (p, m) => edit.said(p, m),
    escape: (chat) => { if (chat === viewed) h.ipc.send("preview", "preview:escape", null); },
    changed: (chat) => h.ipc.send("preview", "preview:changed", { chat }),
    lay: () => lay(), add: (p) => h.panels.guest("preview", p.view, null),
    drop: (p) => { edit.drop(p.chat); h.panels.guest("preview", p.view, null, true); } });
  /** Tên của trang cho người dùng và model: tệp thì là đường dẫn trong thư mục, không phải địa chỉ nội bộ. */
  const name = (p: Page) => sites.find(p.url())?.path || p.url();
  const file = (chat: string, raw: string) => {
    const at = raw.trim().replace(/^\.\//, "");
    for (const { root } of core.grants.views(chat)) {
      const rel = path.isAbsolute(at) ? path.relative(root, at) : at;
      if (rel && SEE.test(rel) && !rel.split(path.sep).includes("..") && fs.existsSync(path.join(root, rel)))
        return sites.url(chat, root, rel);
    }
    return null;
  };

  const lay = () => {
    const p = viewed ? pages.get(viewed) : undefined;
    if (!p || !room) return h.panels.guest("preview", null, null);
    p.place(room);
    h.panels.guest("preview", p.view, p.spot());
  };
  const key = (p: unknown) => {
    const c = obj(p).chat;
    if (!isCodeKey(c) && !isChatId(c) && !isDraftKey(c)) throw new Error("Đoạn chat không hợp lệ");
    return c as string;
  };
  const view = (chat: string): PreviewView => {
    const p = pages.get(chat);
    if (!p) return NONE;
    const nav = p.wc.navigationHistory;
    return { url: p.url(), title: p.wc.getTitle(), loading: p.wc.isLoadingMainFrame(), back: nav.canGoBack(),
      fwd: nav.canGoForward(), error: p.error, dead: p.dead, size: p.size, own: p.own,
      look: p.look, slides: p.picking.slides, file: isSite(p.url()) ? name(p) : "",
      errors: p.logs.filter((l) => l.level === "error").slice(-20) };
  };
  const width = (p: Page) => p.own || SIZES[p.size] || p.spot().width;
  const page = (p: unknown) => {
    const got = pages.get(key(p));
    if (!got) throw new Error("Chưa mở trang nào.");
    // Người dùng đã làm việc khác: câu báo của lần trước không còn ý nghĩa.
    if (!got.dead) got.error = "";
    return got;
  };
  const edit = registerEditing(h, core, { page, key, sites, get: (c) => pages.get(c) });

  for (const t of previewTools({ get: (c) => pages.get(c), open: (c) => pages.open(c), file, name,
    folders: (c) => core.grants.list(c).length > 0,
    // Model mở trang: cho người dùng thấy luôn, nhưng không giành chỗ của khung họ đang xem.
    show: (c) => { if (c === viewed && !h.panels.current()) h.panels.open("preview"); } })) core.registry.register(t);
  h.panels.register({ id: "preview", title: en() ? bridgeEn("Xem trước") : "Xem trước", icon: "globe",
    url: "app://local/panels/preview/index.html", order: 16 });

  h.ipc.handle("preview:view", V, (p) => view(key(p)));
  h.ipc.handle("preview:servers", V, (p) => devServers(run, core.grants.views(key(p)).map((g) => g.root)));
  h.ipc.handle("preview:stage", V, (p) => {
    room = box(obj(p).rect);
    if (viewed === key(p)) lay();
  });
  h.ipc.handle("preview:go", V, (p) => {
    const chat = key(p);
    const raw = text(obj(p).url, 4096) ?? "", href = file(chat, raw) ?? typedUrl(raw)?.href;
    if (!href) throw new Error("Địa chỉ không hợp lệ. Ví dụ: localhost:3000");
    const pg = pages.open(chat);
    void pg.load(href).then(() => edit.follow(pg));
    if (viewed === chat) lay();
    return view(chat);
  });
  h.ipc.handle("preview:nav", V, (p) => {
    const pg = page(p);
    const to = obj(p).to;
    if (to === "back") pg.wc.navigationHistory.goBack();
    else if (to === "fwd") pg.wc.navigationHistory.goForward();
    else if (to === "stop") pg.wc.stop();
    else if (to === "reload") pg.wc.reloadIgnoringCache();
    else if (to === "close") pages.close(pg.chat);
    lay();
  });
  h.ipc.handle("preview:size", V, (p) => {
    const s = obj(p).size, own = Number(obj(p).own) || 0;
    if (own ? own < 240 || own > 3840 : typeof s !== "string" || !(s in SIZES))
      throw new Error("Bề rộng từ 240 tới 3840.");
    page(p).resize(own ? "fit" : s as PageSize, Math.round(own));
    return view(key(p));
  });
  h.ipc.handle("preview:look", V, async (p) => {
    const l = obj(p).look;
    if (l !== "auto" && l !== "light" && l !== "dark") throw new Error("Nền không hợp lệ.");
    await page(p).theme(l);
  });
  h.ipc.handle("preview:slide", V, (p) => page(p).picking.slide(Number(obj(p).to) || 0));
  // Cả cửa sổ cho khung này; Esc ở khung hay ở trang đều thoát.
  h.ipc.handle("preview:fill", V, (p) => h.panels.fill("preview", obj(p).on === true));
  h.ipc.handle("preview:publish", V, (p) => {
    const chat = key(p), at = sites.find(pages.get(chat)?.url() ?? "");
    h.compose({ text: "", files: [], folder: null, send: false, chat, ship: at?.path ?? "" });
  });
  h.ipc.handle("preview:keep", V, async (p) => {
    const at = sites.find(page(p).url());
    if (!at) throw new Error("Chỉ lưu được trang là tệp trong thư mục.");
    h.compose(await keepRequest(sites, at));
  });
  registerVersions(h, core, { page, sites, pages });
  h.ipc.handle("preview:outside", V, async (p) => {
    const pg = page(p), at = sites.find(pg.url());
    if (!at) return shell.openExternal(pg.url());
    const err = await shell.openPath(path.join(at.root, at.path));
    if (err) throw new Error("Máy chưa có app mở được tệp này.");
  });
  h.ipc.handle("preview:shot", V, async (p) => {
    const s = await page(p).shot(92);
    return { src: `data:image/jpeg;base64,${s.data}`, w: s.w, h: s.h };
  });
  h.ipc.handle("preview:send", V, async (p) => {
    const chat = key(p);
    const pg = page(p);
    const m = PNG.exec(text(obj(p).png, 28_000_000) ?? "");
    if (!m) throw new Error("Ảnh không hợp lệ.");
    const bytes = Buffer.from(m[1], "base64");
    const at = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
    const f = path.join(core.draftDir(chat), `trang-${at}.png`);
    await fs.promises.writeFile(f, bytes);
    const code = isCodeKey(chat);
    const note = text(obj(p).text, 4000)?.trim() || (en() ? "Look at this page and fix what I marked."
      : "Xem trang này và sửa chỗ tôi đã vẽ.");
    const about = en() ? `${name(pg)} at ${width(pg)}px wide, marked where needed`
      : `${name(pg)}, rộng ${width(pg)}px, đã vẽ chỗ cần xem`;
    // Phiên Levitate chạy ngay trên máy này nên đọc ảnh theo đường dẫn; đoạn chat thường thì đính kèm ảnh vào tin.
    h.compose({ text: `${note}\n\n${about}${code ? `: ${f}` : "."}`, send: true, folder: null, chat,
      files: code ? [] : [{ name: path.basename(f), mime: "image/png", size: bytes.length,
        bytes: new Uint8Array(bytes).buffer }] });
  });
  h.ipc.handle("preview:fix", V, (p) => {
    const pg = page(p);
    const bad = pg.logs.filter((l) => l.level === "error").slice(-10);
    if (!bad.length) throw new Error("Trang vừa tải lại và không còn lỗi.");
    const lines = bad.map((l) => `- ${l.text.slice(0, 1000)}${l.at ? ` (${l.at})` : ""}`);
    h.compose({ text: [en() ? `Fix these errors on ${name(pg)}:` : `Sửa các lỗi này trên ${name(pg)}:`, "", ...lines]
      .join("\n"), files: [], folder: null, send: true, chat: pg.chat });
  });
  return {
    view(chat) {
      viewed = chat;
      lay();
    },
    close: () => { pages.closeAll(); edit.close(); },
  };
}
