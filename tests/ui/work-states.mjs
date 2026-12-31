// Autopilot, Dự án, Bộ nhớ, Bộ não không cần máy chủ Synchro: thành phần giao diện THẬT đóng gói bằng webpack
// (tests/lib/uibundle.mjs) trong Chrome ẩn, API do bài kiểm đóng vai và ghi lại mọi yêu cầu.
// - Lọc theo việc rồi xóa việc: hết lọc, không kẹt ở danh sách trống. Việc chưa có kết quả trong trang: có lối ra.
// - Chạy ngay bấm hai lần: một lệnh; máy chủ nói đang chạy rồi thì báo đúng vậy.
// - Gói cần đăng nhập lại: nút Đăng nhập lại ở dòng lỗi, thông báo và thẻ việc. Đề xuất đã quyết hết: nhãn thường.
// - Form việc, hộp hướng dẫn và văn bản của dự án: lỡ đóng thì mở lại còn chữ, Hủy thì bỏ.
// - Dự án đầy: hộp ở lại kèm lý do. Công tắc skill không lưu được: về chỗ cũ. Thẻ vừa chọn hiện trọn ở 390px.
// - Bộ nhớ sửa tại chỗ, xóa rồi hoàn tác, lời nhắc sao chép đúng chữ đang hiện. Khung Bộ não có tiếng Anh.
// Chạy tay: node tests/ui/work-states.mjs   SHOTS=<thư mục>: giữ ảnh (1440 / 390, sáng / tối, hai ngôn ngữ).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { AutopilotPage } from "./ui/tasksui";
import { ProjectPage } from "./ui/projects";
import { SettingsBody } from "./ui/settings";
import { BrainWorkspace } from "./ui/brainui";
import { AppCtx } from "./ui/store";
import { I18n, useLangReady } from "./ui/i18n";
import { setUserScope } from "./ui/userscope";
setUserScope("U1");
window.__say = []; window.__open = []; window.__copied = [];
navigator.clipboard.writeText = async (t) => { window.__copied.push(t); };
const say = (m) => window.__say.push(m);
const q = new URLSearchParams(location.search);
const ME = { id: "U1", email: "a@x.test", name: "An", avatar: null, isAdmin: false, role: "member", hasPassword: true,
  methods: [], createdAt: 1, emailVerified: q.get("mail") !== "0",
  perms: { features: { code: false, chrome: true, skills: true } } };
const FULL = { id: 9, name: "f.txt", kind: "file", text: "x", chars: 1999990 };
const P0 = { id: 5, name: "Ra mắt sản phẩm mùa xuân", upd: Date.now(), ins: "Trả lời ngắn.", mem: [],
  ctx: q.get("full") ? [FULL] : [{ ...FULL, chars: 10 }] };
function App() {
  useLangReady();
  const [v, go] = useState("none");
  const [p, setP] = useState(P0);
  window.go = go; window.proj = p;
  const app = { say, me: ME, setMe() {}, confirm: (a, b, c, f) => f(), ask() {}, upgrade() {}, goCode() {},
    exportData() {}, wipe() {}, close() {}, logout() {}, allow: () => true, openSettings: (t) => window.__open.push(t) };
  return <AppCtx.Provider value={app}><I18n />
    {v === "ap" ? <AutopilotPage say={say} onOpenChat={() => {}} />
      : v === "pj" ? <ProjectPage proj={p} chats={[]} composer={null} patch={(id, f) => setP((o) => ({ ...o, ...f }))}
        onBack={() => {}} onOpenChat={() => {}} onEdit={() => {}} onDelete={() => {}} onChats={() => {}} say={say} />
      : v === "mem" ? <div className="modal settings" style={{ width: "min(760px, 100vw)", padding: 24 }}>
        <SettingsBody tab="Memory" theme="light" setTheme={() => {}} go={() => {}} /></div>
      : v === "brain" ? <BrainWorkspace /> : null}
  </AppCtx.Provider>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/skills.css", "ui/styles/settings.css", "ui/styles/projects.css",
  "ui/styles/brainview.css"].map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");

// ---------------------------------------------------------------- API đóng vai
const NOW = Date.now(), HCM = "Asia/Ho_Chi_Minh";
const task = (id, title, o) => ({ id, title, prompt: "Làm việc.", model: null, enabled: true, next_run_at: NOW + 9e6,
  last_run_at: NOW - 60_000, created_at: NOW - 86_400_000, runs: 1, browser: "auto", memory: true, email: false,
  wait_since: null, retries: 0, last: null, pending: 0, engine: "chat", sid: null, relogin: null,
  schedule: { kind: "daily", time: "08:00", tz: HCM }, ...o });
const item = (run, t, o) => ({ run, task: t, title: "Bản tin", at: NOW - 10_000, read: true, status: "done",
  text: "Đã gửi.", kind: "task", ...o });
const WHY = "Phiên đăng nhập đã hết hạn.";
let S;
const reset = () => { S = {
  tasks: [task("t1", "Bản tin sáng"), task("t2", "Theo dõi giá", { enabled: false, relogin: "Grok" }),
    task("t3", "Việc chưa chạy lần nào")],
  items: [item("r1", "t1", { title: "Bản tin sáng", proposals: 3, waiting: 0 }),
    item("r2", "t2", { title: "Theo dõi giá", status: "error", text: "", error: WHY, relogin: true, read: false }),
    item("r3", "notice", { kind: "notice", title: "Autopilot cần bạn đăng nhập lại gói Grok", text: "Đăng nhập lại.",
      link: "settings:Providers" }),
    item("r4", "t1", { title: "Bản tin sáng", at: NOW - 90_000, proposals: 2, waiting: 1 })],
  mem: [{ id: "m1", content: "Thích câu trả lời ngắn gọn.", createdAt: 1, source: "chat" },
    { id: "m2", content: "Đang học tiếng Nhật.", createdAt: 2, source: "chat" }],
  skills: 0, patch: 500, already: false, sent: [] }; };
reset();
const NODES = ["Quy tắc hàng đầu", "Bộ não", "Về bạn", "Mục lục", "Hoạt động bộ não"].map((title, i) => ({ id: `n${i}`,
  title, kind: ["rule", "hub", "about", "index", "log"][i], tags: ["bo-nao"], created: NOW, links: 1, aliases: [] }));
const HUB = { note: { id: "n1", kind: "hub", title: "Bộ não", createdAt: NOW, updatedAt: NOW, editable: false,
  generated: true, tags: ["bo-nao", "rieng-toi"], props: {},
  body: "## Lối vào\n- [[Về bạn]]: chân dung và thói quen của bạn\n\n## Ghi chú của bạn\n## Liên kết\nChữ của tôi" },
outgoing: [{ title: "Về bạn", exists: true }], backlinks: [], unlinked: [], similar: [] };
const route = async (m, u, body) => {
  const p = u.pathname, j = body && /^[[{]/.test(body) ? JSON.parse(body) : {};
  if (m !== "GET") S.sent.push({ m, p, j });
  if (p === "/api/autopilot") return m === "GET" ? { items: S.items, more: true, unread: 0, pending: 0 } : {};
  if (p === "/api/tasks") return { tasks: S.tasks };
  if (p.endsWith("/run")) { await sleep(400); return { run: "r9", ...(S.already ? { already: true } : {}) }; }
  if (p.startsWith("/api/tasks/") && m === "DELETE") {
    if (p.endsWith(`/${S.stuck}`)) return { status: 503, error: "Máy chủ bận." };
    S.tasks = S.tasks.filter((t) => t.id !== p.split("/")[3]);
    return { ok: true };
  }
  if (p === "/api/autopilot/proposals") return { proposals: [] };
  if (p === "/api/browser/ext") return { allowed: true, connected: false, devices: [] };
  if (p === "/api/caps") return { caps: {}, locks: {} };
  if (p === "/api/models") return { models: [], default: null };
  if (p === "/api/skills") return S.skills++ ? { skills: [{ name: "bao-cao", description: "", enabled: false,
    projects: [] }] } : { status: 500, error: "Lỗi máy chủ. Vui lòng thử lại." };
  if (p.startsWith("/api/skills/")) return S.patch === 200 ? { ok: true } : { status: S.patch, error: "Chưa lưu được." };
  if (p === "/api/memory") {
    const id = u.searchParams.get("id");
    if (m === "DELETE") S.mem = S.mem.filter((x) => x.id !== id);
    if (m === "PATCH") S.mem = S.mem.map((x) => (x.id === j.id ? { ...x, content: j.content } : x));
    if (j.restore) S.mem = [...S.mem, { ...j.restore, id: "m9" }].sort((a, b) => a.createdAt - b.createdAt);
    return { items: S.mem, cfg: { sens: false } };
  }
  if (p === "/api/brain/note") return HUB;
  if (p === "/api/brain") {
    if (u.searchParams.get("log")) return { log: [{ at: NOW, text: "Học từ [[Kế hoạch]]: cập nhật [[Về bạn]]" }] };
    if (u.searchParams.get("tags")) return { tags: [{ tag: "bo-nao", count: 2 }] };
    return { nodes: NODES, edges: [], links: [], cfg: { gen: true, sens: false, autoIns: true }, stats: { notes: 5, links: 1, pending: 0, chats: 0, topics: 0,
      entities: 0 } };
  }
  return { status: 404, error: "không có" };
};
const server = http.createServer(async (q, r) => {
  const u = new URL(q.url, "http://x");
  let body = ""; for await (const c of q) body += c;
  const send = (code, type, b) => { r.writeHead(code, { "content-type": type }); r.end(b); };
  if (u.pathname === "/") return send(200, "text/html; charset=utf-8",
    `<!doctype html><html lang="vi" data-theme="${u.searchParams.get("theme") ?? "light"}"><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
  if (u.pathname.startsWith("/b/")) {
    const f = path.join(bundle.dir, path.basename(u.pathname));
    return fs.existsSync(f) ? send(200, "text/javascript", fs.readFileSync(f)) : send(404, "text/plain", "");
  }
  if (!u.pathname.startsWith("/api/")) return send(404, "text/plain", "");
  const { status = 200, ...j } = await route(q.method, u, body);
  send(status, "application/json", JSON.stringify(j));
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9300 + (process.pid % 500)),
  name: `workst-${process.pid}`, shots: process.env.SHOTS });

// ---------------------------------------------------------------- thao tác như người dùng
const s = JSON.stringify;
const inside = (root, sel, text) => `[...((${root})?.querySelectorAll(${s(sel)}) ?? [])]`
  + `.find((e) => e.textContent.trim().startsWith(${s(text)}) && e.getBoundingClientRect().width > 0)`;
const by = (sel, text) => inside("document", sel, text);
const click = async (expr, what) => {
  if (!(await t.until(`!!(${expr})`, 8000))) throw new Error("không thấy: " + what);
  const [x, y] = await t.ev(`(() => { const el = ${expr}; el.scrollIntoView({ block: "center" });
    const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  await t.click(x, y); await sleep(200);
};
const fill = (sel, value) => t.ev(`(() => { const i = ${sel};
  const P = i.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(P.prototype, "value").set.call(i, ${s(value)});
  i.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
const value = (sel) => t.ev(`${sel}?.value ?? null`);
const said = (re) => t.until(`window.__say.some((m) => ${re}.test(m))`, 5000);
const see = (expr, ms = 5000) => t.until(`!!(${expr})`, ms);
const load = async (view, o = {}) => {
  await t.P("Page.navigate", { url: `${B}/?${new URLSearchParams({ r: Math.random(), ...o.q })}` });
  if (!(await t.until("window.ready === true", 20000))) throw new Error("gói không chạy: " + t.logs.join(" | "));
  if (!o.keep) {
    await t.ev(`sessionStorage.clear(); localStorage.setItem("p:uilang", ${s(s(o.lang ?? "vi"))}); 1`);
    return load(view, { ...o, keep: true });
  }
  await t.until(`document.documentElement.dataset.lang === ${s(o.lang ?? "vi")}`, 5000);
  await t.ev(`window.go(${s(view)}); 1`);
  await sleep(500);
};
const tab = (name) => click(by(".tk-tabs [role=tab]", name), "thẻ " + name);
const MODAL = `document.querySelector(".tk-modal")`, PJ = `document.querySelector(".pj-modal")`;
const outside = async (box) => {
  await t.click(6, 6);
  if (!(await t.until(`!(${box})`, 4000))) throw new Error("bấm ra ngoài mà hộp chưa đóng: "
    + await t.ev(`document.elementFromPoint(6, 6)?.outerHTML.slice(0, 200) + " " + scrollY + " " + innerWidth`));
};
const runs = () => S.sent.filter((x) => x.p.endsWith("/run")).length;
const parts = [];
const part = (name, f) => parts.push([name, f]);

part("1. Lọc kết quả theo một việc", async () => {
  await load("ap"); await tab("Kết quả");
  const pick = async (id) => {
    await click(`document.querySelector(".dd.tk-filter button, button.dd.tk-filter")`, "ô lọc");
    await click(`document.querySelector('.dd-pop [role=option][data-value="${id}"]')`, "việc trong ô lọc");
  };
  const titles = () => t.ev(`[...document.querySelectorAll(".tk-item .tk-t b")].map((e) => e.textContent)`);
  await pick("t3");
  ok(await see(by(".apps-empty b", "Việc này chưa có kết quả nào ở đây")), "việc chưa có kết quả: nói đúng vậy");
  ok(await see(by(".apps-empty button", "Xem kết quả cũ hơn")), "còn kết quả cũ hơn thì tải được ngay đó");
  await click(by(".apps-empty button", "Xem mọi việc"), "Xem mọi việc");
  ok((await titles()).length === 4, "bấm Xem mọi việc: đủ kết quả trở lại", await titles());
  await pick("t2");
  ok((await titles()).join() === "Theo dõi giá", "lọc đúng việc", await titles());
  S.tasks = S.tasks.filter((x) => x.id !== "t2"); // xóa ở thiết bị khác
  await t.ev(`window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); 1`);
  await tab("Việc tự động"); await tab("Kết quả");
  ok(await t.until(`document.querySelectorAll(".tk-item").length === 4`, 25_000), "việc bị xóa: tự hết lọc",
    await titles());
});

part("2. Chạy ngay bấm hai lần", async () => {
  await load("ap"); await tab("Việc tự động");
  const btn = inside(by(".tk-job", "Bản tin sáng"), "button", "Chạy ngay");
  await see(btn);
  await t.ev(`(() => { const b = ${btn}; b.click(); b.click(); return 1; })()`);
  await sleep(100);
  ok(await t.ev(`${btn}?.disabled === true`), "đang gửi thì nút khóa");
  await sleep(700);
  ok(runs() === 1, "chỉ một lệnh tới máy chủ", S.sent);
  S.already = true;
  await tab("Việc tự động"); await click(btn, "Chạy ngay");
  ok(await said(/đang chạy rồi/), "máy chủ có lượt đang chạy: báo đúng vậy", await t.ev("window.__say"));
});

part("2b. Chọn hàng loạt, một việc hỏng", async () => {
  await load("ap"); await tab("Việc tự động");
  await click(by("button", "Chọn hàng loạt"), "Chọn hàng loạt");
  await click(`document.querySelector(".bk-all")`, "chọn hết");
  S.stuck = "t1";
  await click(by(".bk-act", "Xóa"), "Xóa");
  ok(await said(/Làm được 2\/3 mục\. Phần còn lại: Máy chủ bận/), "việc đầu hỏng: vẫn làm các việc sau, báo đúng số",
    await t.ev("window.__say"));
  ok(await t.until(`document.querySelectorAll(".tk-job").length === 1`, 5000), "danh sách đọc lại, còn việc chưa xóa được");
});

part("3. Gói cần đăng nhập lại, nhãn đề xuất", async () => {
  await load("ap"); await tab("Kết quả");
  const row = by(".tk-line", "Theo dõi giá"), fresh = inside(row, "button", "Đăng nhập lại");
  ok(await see(fresh) && !(await t.ev(`!!${inside(row, "button", "Chạy lại")}`)),
    "dòng lỗi: nút Đăng nhập lại thay cho Chạy lại");
  await click(fresh, "Đăng nhập lại");
  ok((await t.ev("window.__open")).join() === "Providers", "mở đúng chỗ đăng nhập", await t.ev("window.__open"));
  await click(by(".tk-item", "Autopilot cần bạn"), "thông báo");
  ok(await see(inside(`document.querySelector(".tk-body")`, "button", "Đăng nhập lại")), "thông báo có nút đó");
  const chips = await t.ev(`[...document.querySelectorAll(".tk-item .tk-chip")].map((e) =>
    [e.textContent, e.classList.contains("warn")])`);
  ok(s(chips) === s([["3 đề xuất", false], ["1 chờ duyệt", true]]), "chỉ đề xuất còn chờ mới màu nhắc", chips);
  await tab("Việc tự động");
  const card = by(".tk-job", "Theo dõi giá");
  ok(await t.ev(`/tạm dừng: gói Grok cần đăng nhập lại/.test(${card}.textContent)`), "thẻ việc nói vì sao dừng",
    await t.ev(`${card}?.textContent`));
  ok(await t.ev(`!!${inside(card, "button", "Đăng nhập lại")}`), "thẻ việc có nút đó");
});

part("4. Form việc đang gõ dở", async () => {
  const NAME = `${MODAL}?.querySelector("input.field")`, ASK = `${MODAL}?.querySelector("textarea")`;
  const open = async () => { await click(by(".tk-acts button, .ds-acts button, .tk-top button, button.btn", "Tự đặt"),
    "Tự đặt"); await see(MODAL); await sleep(300); };
  await load("ap"); await tab("Việc tự động");
  await open();
  await fill(NAME, "Báo cáo tuần"); await fill(ASK, "Tổng hợp số liệu"); await sleep(200);
  await outside(MODAL);
  await open();
  ok(await value(NAME) === "Báo cáo tuần" && await value(ASK) === "Tổng hợp số liệu", "bấm ra ngoài: mở lại còn chữ",
    [await value(NAME), await value(ASK)]);
  ok(await see(by(".tk-modal .tk-note", "Đã mở lại phần bạn đang gõ dở.")), "nói rõ đây là phần gõ dở");
  await click(inside(MODAL, "button", "Bỏ phần này"), "Bỏ phần này");
  ok(await value(NAME) === "" && await value(ASK) === "", "bỏ được để bắt đầu lại", await value(NAME));
  await fill(NAME, "Thử"); await sleep(200);
  await click(inside(MODAL, ".modal-foot button", "Hủy"), "Hủy"); await sleep(500);
  await open();
  ok(await value(NAME) === "", "Hủy thì bỏ thật", await value(NAME));
});

part("5. Gửi email khi email chưa xác minh", async () => {
  await load("ap", { q: { mail: "0" } }); await tab("Việc tự động");
  await click(by("button.btn", "Tự đặt"), "Tự đặt");
  const sw = `${MODAL}?.querySelector('[role=switch][aria-label="Gửi email khi xong"]')`;
  ok(await see(sw) && await t.ev(`${sw}.disabled`), "công tắc khóa");
  ok(await see(inside(MODAL, "button", "Gửi thư xác minh")), "kèm nút gửi thư xác minh");
});

part("6. Dự án: hộp văn bản, hướng dẫn", async () => {
  await load("pj", { q: { full: "1" } });
  await click(by(".pj-tabbar [role=tab]", "Ngữ cảnh"), "thẻ Ngữ cảnh");
  const open = async () => { await click(by(".pj-tabbar button", "Thêm ngữ cảnh"), "Thêm ngữ cảnh");
    await click(by(".menu-item", "Thêm nội dung văn bản"), "Thêm nội dung văn bản"); await see(PJ); await sleep(300); };
  const TXT = `${PJ}?.querySelector("textarea")`;
  await open(); await fill(TXT, "Biên bản họp dài hơn chỗ còn lại"); await sleep(150);
  await click(inside(PJ, ".modal-foot button", "Thêm"), "Thêm");
  ok(await see(by(".pj-modal [role=alert]", "Dự án đã đầy")) && /Biên bản/.test(await value(TXT) ?? ""),
    "dự án đầy: hộp và chữ ở lại, kèm lý do");
  ok(!(await t.ev(`window.__say.some((m) => /Đã thêm/.test(m))`)), "không báo đã thêm", await t.ev("window.__say"));
  await outside(PJ); await open();
  ok(/Biên bản/.test(await value(TXT) ?? ""), "lỡ đóng: mở lại còn chữ");
  await fill(TXT, "abc"); await sleep(150);
  await click(inside(PJ, ".modal-foot button", "Thêm"), "Thêm"); await sleep(400);
  ok(await t.ev(`window.proj.ctx.length === 2 && window.__say.includes("Đã thêm nội dung văn bản")`), "vừa chỗ thì thêm");
  await click(by(".pj-tabbar [role=tab]", "Hướng dẫn"), "thẻ Hướng dẫn");
  const ins = async () => { await click(by(".pj-tabbar button", "Chỉnh sửa hướng dẫn"), "Chỉnh sửa hướng dẫn");
    await see(PJ); await sleep(300); };
  await ins(); await fill(TXT, "Hướng dẫn mới đang viết"); await sleep(150); await outside(PJ); await ins();
  ok(await value(TXT) === "Hướng dẫn mới đang viết", "hướng dẫn gõ dở còn nguyên", await value(TXT));
  await click(inside(PJ, ".modal-foot button", "Hủy"), "Hủy"); await sleep(400); await ins();
  ok(await value(TXT) === "Trả lời ngắn.", "Hủy: về bản đã lưu", await value(TXT));
});

part("7. Dự án: công tắc skill, thẻ ở 390px, dấu chấm", async () => {
  await t.size(390, 844, true);
  await load("pj");
  await click(by(".pj-tabbar [role=tab]", "Skill"), "thẻ Skill");
  ok(await see(by(".pj-panel [role=alert]", "Lỗi máy chủ")), "không tải được: nói lỗi, không nói chưa có skill");
  await click(inside(`document.querySelector(".pj-panel")`, "button", "Thử lại"), "Thử lại");
  const sw = `document.querySelector(".pj-skills [role=switch]")`;
  await click(sw, "công tắc skill");
  ok(await said(/Chưa lưu được/) && await t.ev(`${sw}.getAttribute("aria-checked") === "false"`),
    "chưa lưu được: công tắc về chỗ cũ và báo", await t.ev("window.__say"));
  S.patch = 200;
  await click(sw, "công tắc skill"); await sleep(300);
  ok(await t.ev(`${sw}.getAttribute("aria-checked") === "true"`), "lưu được thì bật");
  await click(by(".pj-tabbar [role=tab]", "Ngữ cảnh"), "thẻ Ngữ cảnh"); await sleep(900);
  const box = await t.ev(`(() => { const r = document.querySelector(".pj-tabbar .ds-seg").getBoundingClientRect(),
    b = document.querySelector(".pj-tabbar [aria-selected=true]").getBoundingClientRect();
    return [b.left - r.left, r.right - b.right]; })()`);
  ok(box.every((x) => x >= 0), "thẻ vừa chọn hiện trọn", box);
  // Dấu chấm vẽ bằng ::before: mục đứng đầu một hàng thì chấm phải nằm ngoài khung (bị cắt).
  const dots = await t.ev(`(() => { const f = document.querySelector(".pj-facts"), L = f.getBoundingClientRect().left;
    return [...f.children].map((e) => { const c = getComputedStyle(e, "::before"), b = e.getBoundingClientRect();
      return [e.textContent, b.left - L, c.content === "none" ? null : b.left - L + parseFloat(c.marginLeft)]; }); })()`);
  ok(dots.filter(([, x]) => x < 1).length > 1 && dots.every(([, x, d]) => x >= 1 || d === null || d + 3 <= 0),
    "hàng mới không bắt đầu bằng dấu chấm lẻ", dots);
  await t.size(1440, 900);
});

part("8. Bộ nhớ: sửa, xóa, hoàn tác, sao chép lời nhắc", async () => {
  await load("mem");
  const row = (x) => by(".mem-row", x);
  await click(`${row("Thích câu")}?.querySelector('[aria-label="Sửa mục bộ nhớ"]')`, "Sửa");
  const ta = `document.querySelector(".mem-row textarea")`;
  await fill(ta, "Thích câu trả lời có ví dụ."); await sleep(100);
  await click(by(".mem-row button", "Lưu"), "Lưu");
  ok(await see(row("Thích câu trả lời có ví dụ.")), "sửa tại chỗ rồi lưu", S.mem);
  await click(`${row("Đang học")}?.querySelector('[aria-label="Xóa mục bộ nhớ"]')`, "Xóa");
  ok(await see(row("Đã xóa mục này")) && S.mem.length === 1, "xóa: hàng ở lại kèm Hoàn tác", S.mem);
  await click(by(".mem-row button", "Hoàn tác"), "Hoàn tác");
  ok(await see(row("Đang học tiếng Nhật.")) && S.mem.length === 2, "hoàn tác: mục trở lại", S.mem);
  await click(by("button.btn", "Bắt đầu nhập"), "Bắt đầu nhập");
  const shown = await t.ev(`document.querySelector(".cb-copy span")?.textContent`);
  await click(`document.querySelector(".cb-copy .cb-btn")`, "Sao chép"); await sleep(200);
  const copied = await t.ev("window.__copied");
  ok(copied.length === 1 && copied[0] === shown && /[ạảấầ]/.test(shown), "sao chép đúng chữ đang hiện", [shown, copied]);
});

part("9. Giao diện tiếng Anh", async () => {
  await load("ap", { lang: "en" }); await click(`document.querySelectorAll(".tk-tabs [role=tab]")[2]`, "thẻ việc");
  await sleep(300);
  const jobs = await t.ev(`[...document.querySelectorAll(".tk-job")].map((e) => e.innerText).join("\\n")`);
  ok(!/Tự động|tạm dừng/.test(jobs) && /sign in to Grok again/i.test(jobs), "thẻ việc không còn tiếng Việt", jobs);
  await load("pj", { lang: "en" });
  const facts = await t.ev(`document.querySelector(".pj-facts").innerText`);
  ok(/\b1 context file\b/.test(facts) && /\b0 memories\b/.test(facts), "một tệp là số ít, còn lại số nhiều", facts);
  await load("brain", { lang: "en" });
  await click(by(".bw-entry button", "Brain"), "Brain");
  ok(await see(by(".bn-title", "Brain")), "tên trang", await t.ev(`document.querySelector(".bn-title")?.textContent`));
  const note = await t.ev(`document.querySelector(".bn-note").innerText`);
  ok(/Start here/.test(note) && /your portrait and habits/.test(note) && /#brain/.test(note) && /#rieng-toi/.test(note),
    "khung và thẻ dịch, thẻ riêng giữ nguyên", note);
  ok(/Your notes/.test(note) && /Liên kết\s+Chữ của tôi/.test(note), "chữ người dùng viết không bị dịch", note);
  const heads = await t.ev(`[...document.querySelectorAll(".bw-outline button")].map((e) => e.textContent)`);
  ok(s(heads) === s(["Start here", "Your notes", "Liên kết"]), "mục lục trang: đề mục của người dùng giữ nguyên", heads);
  await click(by("button", "Activity"), "Activity");
  ok(await see(by(".bw-act-t", "Learned from")), "dòng hoạt động", await t.ev("document.body.innerText.slice(0, 400)"));
});

if (process.env.SHOTS) part("Ảnh", async () => {
  for (const [w, h] of [[1440, 900], [390, 844]]) for (const [theme, lang] of [["light", "vi"], ["dark", "en"]]) {
    await t.size(w, h, w < 500); reset();
    const shot = (n) => t.shot(`${n}-${w}-${theme}-${lang}`), o = { lang, q: { theme } };
    await load("ap", o); await click(`document.querySelectorAll(".tk-tabs [role=tab]")[0]`, "thẻ 1"); await shot("ket-qua");
    await click(`document.querySelectorAll(".tk-tabs [role=tab]")[2]`, "thẻ 2"); await shot("viec");
    await load("ap", { lang, q: { theme, mail: "0" } });
    await click(`document.querySelectorAll(".tk-tabs [role=tab]")[2]`, "thẻ 2");
    await click(by("button.btn", lang === "en" ? "Set up manually" : "Tự đặt"), "Tự đặt");
    await fill(`${MODAL}.querySelector("input.field")`, "Báo cáo"); await sleep(200); await outside(MODAL);
    await click(by("button.btn", lang === "en" ? "Set up manually" : "Tự đặt"), "Tự đặt"); await sleep(400);
    await shot("form"); await t.ev(`${MODAL}.querySelector(".tk-mem:last-of-type")?.scrollIntoView(); 1`);
    await shot("form-duoi");
    await load("pj", { lang, q: { theme, full: "1" } });
    await click(`[...document.querySelectorAll(".pj-tabbar [role=tab]")].at(-1)`, "thẻ cuối"); await sleep(700);
    await shot("du-an");
    await click(`[...document.querySelectorAll(".pj-tabbar .ds-acts .btn.dark")].at(-1)`, "Thêm ngữ cảnh");
    await click(`document.querySelectorAll(".pj-tabbar .menu-item")[1]`, "văn bản"); await sleep(300);
    await fill(`${PJ}.querySelector("textarea")`, "Biên bản họp dài hơn chỗ còn lại"); await sleep(150);
    await click(`${PJ}.querySelector(".btn.dark")`, "Thêm"); await sleep(300); await shot("van-ban");
    await load("mem", o);
    await click(`document.querySelectorAll(".mem-row .icon-btn")[0]`, "Sửa");
    await click(`[...document.querySelectorAll(".mem-row .icon-btn")].at(-1)`, "Xóa"); await sleep(300);
    await shot("bo-nho");
    await load("brain", o); await click(`document.querySelectorAll(".bw-entry button")[1]`, "Bộ não"); await sleep(500);
    await shot("bo-nao");
  }
});

const only = process.env.ONLY?.split(",");
for (const [name, f] of parts) {
  if (only && !only.some((x) => name.startsWith(x))) continue;
  console.log(name); reset();
  try { await f(); } catch (e) {
    ok(false, "bước bị ngắt: " + e.message, await t.ev("document.body.innerText.slice(0, 300)").catch(() => ""));
    await t.shot(`loi-${parts.findIndex((p) => p[0] === name) + 1}`);
  }
}
ok(!t.logs.length, "không lỗi JavaScript", t.logs);
t.close(); server.close(); bundle.remove();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
