// Cả không gian Levitate (ui/codespace/space.tsx) trên trang trắng của levbundle.mjs, với một máy chủ nhỏ giữ dữ liệu
// thật trong bộ nhớ: dự án, artifact, tệp của phiên, connector, kỹ năng, ghi chú Brain. Nơi nào ghi thì lần đọc sau
// thấy, nên bài thử kiểm được kết quả chứ không chỉ kiểm lời gọi.
import { openLev, sleep } from "./levbundle.mjs";

const conn = (id, name, o = {}) => ({ id, name, url: `https://${id}.example.com/mcp`, host: `${id}.example.com`,
  dir: null,
  enabled: true, status: "ok", error: null, serverName: null, auth: "oauth", tools: [], checkedAt: 1, settings: {},
  adminBlocked: false, ...o });
const skill = (name, description, o = {}) => ({ id: name, name, description, enabled: true, source: "upload",
  studio: null,
  version: 1, versions: [], created_at: 1, updated_at: 1, fileCount: 1, warnings: [], projects: [], useCount: 0,
  lastUsed: null, scripts: 0, ...o });
const lib = (slug, name, skillCount, o = {}) => ({ id: slug, scope: "personal", slug, name, studio: null, enabled: true,
  mine: { enabled: true, everywhere: false }, skillCount, catalogId: null, description: `Thư viện ${name}`,
    author: null,
  homepage: null, color: null, studioMode: "auto", everywhere: false, sources: [], commits: {}, size: 2048,
    updatedAt: 1,
  checkedAt: 1, updateAvailable: false, risk: "none", licenses: ["MIT"], skills: Array.from({ length: skillCount },
    (_, i) => ({ id: `${slug}-${i}`, name: `${slug}-${i}`, enabled: true, useCount: 0 })), ...o });
const PAGE = "<!doctype html><html><head><title>Đặt bàn</title><style>body{font:16px sans-serif;padding:24px}</style>"
  + "</head><body><h1>Đặt bàn tối nay</h1><p>Chọn giờ và số người.</p></body></html>";

export function memory(o = {}) {
  const now = Date.now();
  return {
    projects: new Map([[701, { id: 701, name: "Hải Âu", desc: "Trang đặt bàn của quán", pinned: true, upd: now - 5e6,
      ins: "Luôn viết test trước.", ctx: [{ id: 1, name: "quy-uoc.md", kind: "file", size: 210,
        text: "Tên bảng số ít.", on: true }] }],
    [702, { id: 702, name: "Bán hàng tháng 1", desc: "", pinned: false, upd: now - 9e6 }]]),
    arts: [{ id: "a1", conv: "code-9001", ident: "dat-ban", title: "Đặt bàn", type: "html", lang: null, created_at: now,
      updated_at: now, count: 1, preview: PAGE, full: true, content: PAGE },
    { id: "a2", conv: "55", ident: "ke-hoach", title: "Kế hoạch tuần", type: "markdown", lang: null, created_at: now,
      updated_at: now - 864e5, count: 2, preview: "# Tuần này", full: true, content: "# Tuần này\n\n- Gửi báo giá" }],
    files: new Map(), conns: [conn("notion", "Notion", { logo: "notion", color: "#111" }),
      conn("lich", "Lịch nhóm", { status: "needs_auth", error: "Phiên đăng nhập đã hết hạn" }),
      conn("kho", "Kho hàng", { status: "needs_auth", auth: "token" }), conn("cu", "Bản cũ", { enabled: false })],
    skills: [skill("viet-test", "Viết bài thử trước khi sửa code"), skill("bao-cao", "Trình bày báo cáo gọn"),
      skill("tat-roi", "Đang tắt", { enabled: false })],
    libs: [lib("do-ben", "Độ bền", 4), lib("an-di", "Đã ẩn", 2, { mine: { enabled: false } })],
    notes: [{ title: "Quy ước đặt tên", kind: "topic", snippet: "Tên bảng số ít" },
      { title: "Khách quen", kind: "note", snippet: "_Danh sách_ **khách** đặt nhiều ở [[Hải Âu]], tệp khach_quen.csv" }],
    sessions: new Map(), ...o,
  };
}

/** Trả lời các API mà Levitate gọi, từ dữ liệu m. */
export const serve = (m) => (method, u, b) => {
  const p = u.pathname, q = u.searchParams;
  if (p === "/api/chats" && method === "GET") {
    if (q.get("view") === "projects") return { projects: [...m.projects.values()]
      .map((x) => ({ ...x, ctx: x.ctx?.map(({ text: _t, ...c }) => c) })) };
    const id = Number(/^project:(\d+)$/.exec(q.get("keys") ?? "")?.[1]), x = m.projects.get(id);
    return { items: x ? [{ kind: "project", id: String(id), data: JSON.stringify(x) }] : [] };
  }
  if (p === "/api/chats" && method === "PUT") {
    for (const i of b.items) i.deleted ? m.projects.delete(Number(i.id)) : m.projects.set(Number(i.id),
      JSON.parse(i.data));
    return { results: b.items.map(() => ({ ok: true })) };
  }
  if (p === "/api/artifacts" && method === "GET") return { artifacts: m.arts.map(({ content: _c, ...a }) => a) };
  if (p.startsWith("/api/artifacts/") && method === "GET") {
    const a = m.arts.find((x) => x.id === decodeURIComponent(p.slice(15)));
    return a ? { artifact: { ...a, versions: [{ content: a.content, at: a.updated_at }] } } : [404,
      { error: "Không thấy" }];
  }
  if (p === "/api/ws" && method === "GET") return { available: true, running: false, ...m.ws };
  if (p === "/api/ws" && method === "POST") {
    const k = `${b.sid}/${b.path}`;
    if (b.op === "read") return m.files.has(k) ? { path: b.path, content: m.files.get(k), size: m.files.get(k).length }
      : [404, { error: "Không tìm thấy tệp" }];
    if (b.op === "write") { m.files.set(k, b.content); return { ok: true }; }
    if (b.op === "find") return { files: (m.find ?? []).filter((f) => f.includes(b.q)) };
    return {};
  }
  if (p === "/api/connectors") return { connectors: m.conns, policy: { custom: true, allowed: [], destructive: true },
    composio: { state: "unlinked", manageUrl: "https://example.com", connector: null } };
  if (/^\/api\/connectors\/[\w-]+\/connect$/.test(p)) return { authorizeUrl: "http://127.0.0.1:9/dang-nhap",
    connectors: m.conns };
  if (p === "/api/skills") return { skills: m.skills, refining: false };
  if (p === "/api/plugins") return { plugins: q.get("q") ? [] : m.libs, admin: false, canInstall: true, studios: {},
    catalogInstalled: [], directory: [] };
  if (p === "/api/brain") {
    const f = q.get("q");
    if (f !== null) return { results: m.notes.filter((n) => n.title.toLowerCase().includes(f.toLowerCase())) };
    if (q.get("tags")) return { tags: [] };
    if (q.get("log")) return { log: [] };
    return { nodes: m.notes.map((n, i) => ({ id: `n${i}`, title: n.title, kind: n.kind, tags: [], created: 1,
      links: 1 })),
      edges: [{ s: "n0", t: "n1" }], cfg: { gen: true, sens: false, autoIns: true },
      stats: { notes: m.notes.length, links: 1, chats: 0, topics: 1, entities: 0, maps: 0, pending: 0, memories: 0,
        learnedAt: null, gardenAt: null } };
  }
  // Bộ não mở ra là đọc ngay một ghi chú.
  if (p === "/api/brain/note") {
    const n = m.notes.find((x) => x.title === q.get("title")) ?? m.notes[0];
    return { note: { id: "n0", title: n.title, kind: n.kind, tags: [], body: n.snippet ?? n.title, createdAt: 1,
      updatedAt: 1, editable: true, generated: false, props: {} }, outgoing: [], backlinks: [], unlinked: [],
      similar: [] };
  }
  if (p === "/api/code/sessions") return q.get("project")
    ? { ids: [...m.sessions].filter(([, s]) => s.project?.id === Number(q.get("project"))).map(([id]) => id) } : {};
  return undefined;
};

const CSS = ["app/_shell/glass.css", "app/_shell/synchro-ds.css", "app/_shell/features.css",
  ...["settings", "skills", "projects", "brainview", "artpanel", "toprow"].map((f) => `ui/styles/${f}.css`),
  "machine", "studio", "solid", "ship"];
/** api: trả lời trước dữ liệu m; models: danh sách model của tài khoản. reload("off=skills"): mở lại trang với tính
 *  năng quản trị viên đã tắt. */
export async function openSpace(o) {
  const m = o.m ?? memory(), base = serve(m);
  const L = await openLev(`
import { createRoot } from "react-dom/client";
import CodeSpace from "./ui/codespace/space";
import { I18n } from "./ui/i18n";
import { usePref } from "./ui/store";
import { setUserScope } from "./ui/userscope";
const off = (new URLSearchParams(location.search).get("off") ?? "").split(",").filter(Boolean);
const boot = { user: { id: "u1", email: "an@example.com", name: "An", role: "user", verifyPending: false,
  perms: { features: Object.fromEntries(off.map((k) => [k, false])) } }, models: ${JSON.stringify(o.models ?? null)},
    caps: null,
  studios: null, inboxCount: null, codePrefs: null };
setUserScope("u1");
function Lang() { [, window.setLang] = usePref("uilang", "vi"); return null; }
createRoot(document.getElementById("app")).render(<><I18n /><Lang /><CodeSpace boot={boot} /></>);
// Prism tự ghi các dấu này khi style.css của nó đã vào trang; ở đây style.css nằm sẵn trong trang.
Object.assign(document.documentElement.dataset, { agCsStyle: "1", agCsTheme: "light", agCsPalette: "obsidian" });
window.ready = true;
`, { port: o.port, name: o.name, css: CSS, api: async (a, u, b) => await o.api?.(a, u, b)
    ?? (u.pathname === "/api/models" && o.models ? o.models : base(a, u, b)) });
  await L.until(`!document.querySelector('[data-testid="cs-cover"]')`);
  const tid = (x) => `document.querySelector('[data-testid="${x}"]')`;
  const has = (x) => L.ev(`!!${tid(x)}`), text = (js) => L.ev(`${js}?.innerText.replace(/\\s+/g, " ").trim() ?? null`);
  const btn = (label, root = "document") => `[...${root}.querySelectorAll("button,[role=menuitem],[role=option]")]
    .find((e) => e.offsetParent && e.innerText.trim() === ${JSON.stringify(label)})`;
  const reload = async (query) => {
    await (query === undefined ? L.t.P("Page.reload")
      : L.t.P("Page.navigate", { url: await L.ev(`location.origin + "/code?${query}"`) }));
    await sleep(300);
    await L.until("!!window.ready", 30000);
    await L.until(`!document.querySelector('[data-testid="cs-cover"]')`);
  };
  return { ...L, m, tid, has, text, btn, reload };
}
export { sleep };
