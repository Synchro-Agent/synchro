// Trang Autopilot không cần máy chủ Synchro: trang THẬT đóng gói bằng webpack (tests/lib/uibundle.mjs) trong Chrome ẩn,
// API do bài kiểm đóng vai và ghi lại mọi yêu cầu.
// - Mọi trạng thái (hôm nay, mọi việc, ngày và tuần, 0 / 3 / 14 / 50 việc, lọc, tìm, chọn nhiều, đã quyết, lần đầu,
//   đang tải, lỗi tải) ở 1440, 1024 và 390px, sáng và tối, hai ngôn ngữ: không gì tràn hay đè nhau, đủ tiếng Anh, trên
//   điện thoại nút nào cũng chạm được.
// - Vào trang: mục cần quyết đầu tiên mở sẵn khi có hai cột, không thì không tự phủ lên danh sách.
// - Một lần chưa xong: mở ra vẫn còn trong "Cần bạn", Bỏ qua thì rời đi; kết quả khác mở ra là đã đọc.
// - Phím mũi tên, N, /, Esc. Lọc, tìm không dấu, đánh dấu đã đọc hết, ngày cũ hơn. Bật tắt lịch, chạy ngay, chọn nhiều.
// - Hỏi lại mà không có gì mới: trang không vẽ lại. Tab ẩn: không hỏi.
// Chạy tay: node tests/ui/autopilot-look.mjs   SHOTS=<thư mục>: giữ ảnh.   PART=look, W=390, LOOK=dark, ONLY=01,10: chỉ
// phần, bề rộng, kiểu và trạng thái đó.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { loadTs } from "../lib/ts.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

// Ngày giờ cố định (thứ Hai, giữa buổi sáng) để ảnh và các nhóm theo ngày không đổi theo lúc chạy bài thử.
process.env.TZ = "Asia/Ho_Chi_Minh";
const SHIFT = Date.parse("2026-12-28T10:42:00+07:00") - Date.now(), clock = () => Date.now() + SHIFT;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  if (!c || !n.startsWith("·")) console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 700));
};
const { schedule: SC } = await loadTs(["schedule"]);
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { Profiler, useState } from "react";
import { AutopilotPage } from "./ui/autopilot/page";
import { AppCtx } from "./ui/store";
import { I18n, useLangReady } from "./ui/i18n";
import { setUserScope } from "./ui/userscope";
setUserScope("U1");
window.__say = []; window.__open = []; window.__chat = []; window.__confirm = []; window.__draws = 0;
const q = new URLSearchParams(location.search), say = (m) => window.__say.push(m);
const ME = { id: "U1", email: "a@x.test", name: "An", avatar: null, isAdmin: false, role: "member", hasPassword: true,
  methods: [], createdAt: 1, emailVerified: true, perms: { features: { code: true, chrome: true, skills: true } } };
function App() {
  useLangReady();
  const [at, setAt] = useState(q.get("at")), side = q.get("side") !== "0" && innerWidth > 760;
  window.openAt = setAt;
  const app = { say, me: ME, setMe() {}, confirm: (t, d, b, f) => { window.__confirm.push(t); f(); }, ask() {},
    upgrade() {},
    goCode() {}, exportData() {}, wipe() {}, close() {}, logout() {}, allow: () => true,
    openSettings: (t) => window.__open.push(t) };
  return <AppCtx.Provider value={app}><I18n />
    <div className="app" style={{ display: "flex", height: "100dvh" }}>
      {side && <div style={{ width: 300, flex: "none" }} />}
      <main className="main" style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <Profiler id="ap" onRender={() => { window.__draws++; }}>
          <AutopilotPage say={say} at={at} onAt={() => setAt(null)} onOpenChat={(...a) => window.__chat.push(a)}
            sideOpen={side} onSide={() => {}}
            workbar={<div className="workbar"><button className="btn wb-text code-btn">Levitate</button></div>} />
        </Profiler></main>
    </div></AppCtx.Provider>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/unbounded-preload.css", "app/_shell/tokens.css", "app/_shell/globals.css",
  "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/workbar.css", "ui/styles/efforttrack.css", "ui/styles/autopilot.css",
  "ui/styles/autopilot-job.css"].map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");

// ---------------------------------------------------------------- dữ liệu mẫu
const HCM = "Asia/Ho_Chi_Minh", MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, NOW = clock();
const midnight = new Date(NOW).setHours(0, 0, 0, 0);
const back = (min) => NOW - min * MIN;
const job = (id, title, schedule, o = {}) => ({ id, title, prompt: `${title}. Ghi rõ nguồn và thời điểm của số liệu.`,
  schedule: { tz: HCM, ...schedule }, model: null, effort: null, enabled: true, last_run_at: back(60),
  created_at: NOW - 40 * DAY, runs: 24, browser: "auto", memory: true, email: false, wait_since: null, retries: 0,
  last: null, pending: 0, engine: "chat", sid: null, relogin: null, ...o });
const daily = (time) => ({ kind: "daily", time });
const JOBS = [
  job("reply", "Trả lời bình luận trên fanpage", { kind: "hourly", every: 3 },
    { line: "7 bình luận mới, 3 câu cần trả lời." }),
  job("flight", "Vé Tết Sài Gòn đi Hà Nội", { kind: "hourly", every: 4 }, { browser: "user", wait_since: back(160) }),
  job("repo", "Repo GitHub hay trong ngày", daily("07:15"), { line: "Đáng chú ý nhất hôm nay: typst-slides." }),
  job("deps", "Kiểm tra và vá thư viện synchro-site", daily("02:00"), { engine: "code", bad: true }),
  job("mail", "Tổng hợp email khách hàng", { kind: "weekdays", time: "17:30" }, { enabled: false, relogin: "Gemini",
    model: "g/gemini", line: "12 email mới, 2 email cần trả lời trong ngày." }),
  job("shopee", "Đối soát đơn hàng Shopee", daily("10:30"), { live: true }),
  job("iphone", "Giá iPhone 17 Pro 256GB", { kind: "hourly", every: 6 }, { browser: "user",
    line: "Rẻ nhất là CellphoneS: 32.490.000 đ, giảm 300.000 đ so với hôm qua." }),
  job("vocab", "Từ vựng tiếng Anh mỗi ngày", daily("06:30"), { line: "12 từ mới về đàm phán." }),
  job("news", "Bản tin AI buổi sáng", daily("07:00"), { line: "Chip suy luận mới giảm nửa điện năng.", read: true }),
  job("stock", "Giá cổ phiếu FPT và VNM", { kind: "weekdays", time: "08:30" },
    { line: "FPT giữ xu hướng tăng, VNM đi ngang." }),
  job("board", "Tài liệu họp ban giám đốc", { kind: "once", at: "2027-03-01T14:00" }, { runs: 0, last_run_at: null }),
  job("deal", "Hợp đồng sắp hết hạn", { kind: "cron", cron: "0 9 1 * *" },
    { line: "2 hợp đồng hết hạn trước 15/1.", read: true }),
  job("sales", "Báo cáo doanh thu tuần", { kind: "weekly", weekday: 1, time: "09:00" },
    { line: "Tuần 52 đạt 1,284 tỷ đồng, tăng 8,2%." }),
  job("rent", "Nhắc tiền thuê mặt bằng", { kind: "cron", cron: "0 8 25 * *" },
    { enabled: false, line: "Đã nhắc.", read: true }),
];
const NAMES = ["Tỷ giá USD", "Lịch họp hôm sau", "Tồn kho dưới mức", "Đánh giá mới trên Shopee", "Giá vàng SJC",
  "Bài viết đối thủ", "Tin tuyển dụng ngành gốm", "Thời tiết Đà Lạt cuối tuần", "Sao lưu bảng tính đơn hàng"];
const MORE = Array.from({ length: 36 }, (_, i) => job(`m${i}`,
  `${NAMES[i % 9]}${i > 8 ? ` ${Math.floor(i / 9) + 1}` : ""}`,
  i % 3 ? daily(`${String(5 + (i * 7) % 18).padStart(2, "0")}:${i % 2 ? "00" : "20"}`)
    : { kind: "hourly", every: 2 + i % 6 },
  { line: "Không có gì mới so với lần trước.", read: i % 4 > 0, enabled: i % 11 !== 10 }));
/** Các lần đã chạy của một việc trong mười ngày qua, tính ngược từ lịch bằng đúng vòng của máy chủ. */
function runsOf(t) {
  const l = t.runs ? SC.fires(t.schedule, NOW - 10 * DAY, { days: 10, max: 60 })
    .filter((at) => at < NOW - 5 * MIN) : [];
  const out = l.map((at, i) => ({ run: `${t.id}-${l.length - i}`, at, status: "done" }));
  if (t.wait_since) return out.filter((r) => r.at < t.wait_since);
  const last = out.at(-1);
  if (last && t.bad) last.status = "error";
  if (t.live) out.push({ run: `${t.id}-0`, at: back(12), status: "running" });
  return out;
}
const item = (t, r, last) => ({ run: r.run, task: t.id, title: t.title, at: r.at, kind: "task", model: "c/sonnet",
  read: r.status !== "running" && !(last && !t.read && r.at > midnight) && !(last && t.bad), status: r.status,
  ...(r.status === "running" ? { text: "" } : r.status === "error" ? { text: "", end: r.at + 3 * MIN, did: [],
    error: "529 overloaded_error: Overloaded. The model is currently overloaded, please retry." }
    : { text: `${t.line ?? "Đã làm xong."}\n\nChi tiết ở dưới.\n\n- Nguồn: trang chính thức.\n- Cập nhật lúc chạy.`,
      line: t.line ?? "Đã làm xong.", end: r.at + 2 * MIN, chat: 7,
      used: [{ k: "search", n: 2 }, { k: "read", n: 3 }] }) });
const prop = (id, kind, task, title, min, payload, o = {}) => ({ id, kind, title, payload, task,
  taskTitle: JOBS.find((t) => t.id === task).title, run: null, summary: "", status: "pending", result: null,
  at: back(min),
  decidedAt: null, ...o });
const PROPS = [
  prop("p-reply", "action", "reply", "Gửi 3 câu trả lời bình luận", 100, { instructions: "Trả lời ba bình luận." }, {
    summary: "**Chị Hạnh**: Dạ bộ 6 món còn 4 bộ ạ. Chị nhắn địa chỉ, shop gửi trong hôm nay.\n\n**Anh Quân**: Dạ Đà "
      + "Nẵng nhận sau 2 đến 3 ngày ạ, phí 35.000 đ." }),
  prop("p-skill", "skill", "repo", "Tạo skill typst-slides", 200, { description: "Dựng bản trình bày từ Markdown.",
    skill_md: "---\nname: typst-slides\n---\n", source: "https://github.com/touying/typst-slides" }),
  prop("p-old", "site", "stock", "Mở trang cafef.vn", 3000, { host: "cafef.vn" }, { status: "done",
    decidedAt: back(2900),
    result: "Đã cho phép" }),
  prop("p-no", "tool", "sales", "Gửi email cho cả phòng", 5000, { tool: "send_email" }, { status: "rejected",
    decidedAt: back(4900) }),
];
const NOTICE = { run: "n1", task: "", title: "Autopilot cần bạn đăng nhập lại gói Gemini", at: back(700), read: true,
  status: "done", text: "Đăng nhập lại.", kind: "notice", link: "settings:Providers" };

/** Máy chủ đóng vai: giữ việc, kết quả, đề xuất trong bộ nhớ và trả lời như máy chủ thật. */
function world(kind = "") {
  const seed = kind === "empty" ? [] : kind === "three" ? JOBS.filter((t) => ["iphone", "news", "stock"].includes(t.id))
    : kind === "calm" ? JOBS.filter((t) => !["reply", "flight", "repo", "deps", "mail", "shopee"].includes(t.id))
    : kind === "many" ? [...JOBS, ...MORE] : JOBS;
  const w = { sent: [], gets: 0, chrome: kind === "three", slow: kind === "loading", down: kind === "error" ? ["page"]
    : kind === "dead" ? ["page", "tasks", "props"] : [], runs: new Map(), items: [], tasks: [],
  props: ["empty", "three", "calm"].includes(kind) ? [] : structuredClone(PROPS) };
  for (const t0 of seed) {
    const { line, bad, live, read, ...t } = t0, l = runsOf(t0), last = l.at(-1);
    w.runs.set(t.id, l);
    w.items.push(...l.map((r) => item({ ...t0 }, r, r === l.filter((x) => x.status !== "running").at(-1))));
    const s = SC.cleanSchedule(t.schedule);
    w.tasks.push({ ...t, schedule: s, next_run_at: t.enabled && !t.wait_since ? SC.nextRun(s, NOW) : t.wait_since
      ? SC.nextRun(s, NOW) : null, last: last ? { run: last.run, at: last.at, status: last.status, chat: 7 } : null });
  }
  if (seed.length > 10) w.items.push({ ...NOTICE });
  if (kind === "notice") w.items = [{ ...NOTICE, run: "n2", at: clock(), title: "Đã cập nhật CLI",
    text: "Kết quả lần cập nhật CLI bạn vừa chạy:\n\n- **Codex** đã cập nhật lên bản mới." }];
  w.items.sort((a, b) => b.at - a.at);
  return w;
}
let S = world();
const PAGE = 50;
const waits = () => S.tasks.filter((t) => t.wait_since).map((t) => ({ run: `wait_${t.id}`, task: t.id, title: t.title,
  at: t.wait_since, read: true, status: "waiting", text: "", kind: "task" }));
const stuck = () => S.items.filter((x) => x.status === "error" && !x.read
  && !S.items.some((y) => y.task === x.task && y.at > x.at));
const start = (t) => {
  const run = `${t.id}-moi`;
  S.items.unshift({ run, task: t.id, title: t.title, at: clock(), read: false,
    status: "running", text: "", kind: "task" });
  t.last = { run, at: clock(), status: "running" }; t.wait_since = null;
  return { run };
};
const route = async (m, u, j) => {
  const p = u.pathname, get = (k) => u.searchParams.get(k);
  if (m !== "GET") S.sent.push({ m, p, j }); else S.gets++;
  if (S.slow) await sleep(60_000);
  if (S.down.includes(p === "/api/autopilot" ? "page" : p === "/api/tasks" ? "tasks" : p.endsWith("/proposals")
    ? "props" : "-")) return { status: 500, error: "Máy chủ bận" };
  if (p === "/api/autopilot" && m === "GET") {
    if (get("run")) return { item: S.items.find((x) => x.run === get("run")) ?? null };
    const before = Number(get("before")) || Infinity, l = S.items.filter((x) => x.at < before);
    return { items: [...(get("before") ? [] : waits()), ...l.slice(0, PAGE)], more: l.length > PAGE,
      unread: 0, pending: 0,
      needs: 0, ...(get("before") ? {} : { stuck: stuck() }) };
  }
  if (p === "/api/autopilot") {
    for (const x of S.items) {
      if (j.read === "all" || j.read?.includes(x.run)) x.read = true;
      if (j.unread?.includes(x.run)) x.read = false;
    }
    if (j.remove) S.items = S.items.filter((x) => !j.remove.includes(x.run));
    return {};
  }
  if (p === "/api/autopilot/view") {
    if (S.lag) await sleep(S.lag);
    const b = Number(get("back")) * HOUR, a = Number(get("ahead")) / 24, fires = {}, latest = {}, marks = [];
    for (const t of S.tasks) {
      if (t.enabled && t.next_run_at)
        fires[t.id] = SC.fires(t.schedule, NOW, { days: a, max: 200, first: t.next_run_at });
      const l = S.items.filter((x) => x.task === t.id);
      marks.push(...l.filter((x) => x.at > NOW - b).map(({ run, at, status }) => ({ run, task: t.id, at, status })));
      if (l[0]) latest[t.id] = {
        run: l[0].run, at: l[0].at, status: l[0].status, line: l[0].line, error: l[0].error, read: l[0].read };
    }
    return { marks, latest, fires };
  }
  if (p === "/api/autopilot/proposals" && m === "GET") return { proposals: S.props };
  if (p === "/api/autopilot/proposals") {
    const x = S.props.find((y) => y.id === j.id);
    Object.assign(x, { status: j.decision === "reject" ? "rejected" : "done", decidedAt: clock() });
    return { proposal: x };
  }
  if (p === "/api/tasks" && m === "GET") return { tasks: S.tasks };
  if (p === "/api/tasks") {
    // Như máy chủ thật: việc "ngay bây giờ" đợi nhịp hẹn giờ kế tiếp nên lúc trả về chưa có lượt nào.
    const made = { ...S.tasks[0], ...j, id: "vua-tao", enabled: true, last: null, wait_since: null, next_run_at: NOW };
    S.tasks = [...S.tasks, made];
    return { task: made };
  }
  const id = p.split("/")[3], t = S.tasks.find((x) => x.id === id);
  if (p.endsWith("/runs")) return { runs: S.items.filter((x) => x.task === id).slice(0, 30) };
  if (p.endsWith("/run") && t) {
    await sleep(120);
    return t.last?.status === "running" ? { run: t.last.run, already: true } : start(t);
  }
  if (m === "PATCH" && t) {
    Object.assign(t, j);
    t.next_run_at = t.enabled ? SC.nextRun(t.schedule, clock()) : null;
    if (!t.enabled) t.wait_since = null;
    return { task: t };
  }
  if (m === "DELETE" && t) {
    S.tasks = S.tasks.filter((x) => x !== t);
    S.items = S.items.filter((x) => x.task !== id);
    return { ok: true };
  }
  if (p === "/api/browser/ext") return { allowed: true, connected: S.chrome, devices: [{ id: "d" }] };
  if (p === "/api/caps") return { caps: { browse: true, code: true, net: S.chrome }, locks: {} };
  if (p === "/api/models") return { default: null, allowed: [], effort: {}, replaced: {}, providers: [] };
  if (p.startsWith("/api/runs/")) return { run: { status: "running",
    events: [{ seq: 1, at: back(12), kind: "tool", text: "Đang chạy code" }] } };
  return { status: 404, error: "không có" };
};
const server = http.createServer(async (rq, r) => {
  const u = new URL(rq.url, "http://x");
  let body = ""; for await (const c of rq) body += c;
  const send = (code, type, b) => { r.writeHead(code, { "content-type": type }); r.end(b); };
  if (u.pathname === "/") return send(200, "text/html; charset=utf-8",
    `<!doctype html><html lang="vi" data-tips="js" data-theme="${u.searchParams.get("theme") ?? "light"}"><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
  if (u.pathname.startsWith("/b/")) {
    const f = path.join(bundle.dir, path.basename(u.pathname));
    return fs.existsSync(f) ? send(200, "text/javascript", fs.readFileSync(f)) : send(404, "text/plain", "");
  }
  if (u.pathname.startsWith("/fonts/")) return send(200, "font/woff2", fs.readFileSync(`public${u.pathname}`));
  if (!u.pathname.startsWith("/api/")) return send(404, "text/plain", "");
  const { status = 200, ...j } = await route(rq.method, u, /^[[{]/.test(body) ? JSON.parse(body) : {});
  send(status, "application/json", JSON.stringify(j));
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`, SHOTS = process.env.SHOTS, ONLY = process.env.ONLY;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9300 + (process.pid % 500)),
  name: `aplook-${process.pid}`, shots: SHOTS });

await t.P("Emulation.setTimezoneOverride", { timezoneId: process.env.TZ });
await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `{ const D = Date;
  Date = class extends D { constructor(...a) { a.length ? super(...a) : super(D.now() + S); }
    static now() { return D.now() + S; } };
  const S = ${SHIFT} + Number(new URLSearchParams(location.search).get("later") ?? 0) * ${HOUR}; }` });

// ---------------------------------------------------------------- thao tác như người dùng
const J = JSON.stringify;
const by = (sel, text) => `[...document.querySelectorAll(${J(sel)})]`
  + `.find((e) => e.textContent.trim().startsWith(${J(text)}) && e.getBoundingClientRect().width > 0)`;
const spot = async (expr, what) => {
  if (!(await t.until(`!!(${expr})`, 8000))) throw new Error("không thấy: " + what);
  return t.ev(`(() => { const el = ${expr}; el.scrollIntoView({ block: "nearest" });
    const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
};
const click = async (expr, what = expr) => { await t.click(...await spot(expr, what)); await sleep(300); };
const q1 = (sel) => `document.querySelector(${J(sel)})`;
const key = async (k, code = k) => {
  for (const type of ["keyDown", "keyUp"]) {
    await t.P("Input.dispatchKeyEvent", { type, key: k, code,
      ...(k.length === 1 && type === "keyDown" ? { text: k } : {}) });
  }
  await sleep(250);
};
const type = (s) => t.P("Input.insertText", { text: s }).then(() => sleep(300));
const texts = (sel) => t.ev(`[...document.querySelectorAll(${J(sel)})].map((e) => e.textContent.trim())`);
const title = () => t.ev(`document.querySelector(".au-read h2, .au-read textarea")?.textContent ?? ""`);
const open = async (o = {}) => {
  S = world(o.demo);
  o.edit?.(S);
  const params = { theme: o.theme ?? "light", r: Math.random(), ...(o.at ? { at: o.at } : {}),
    ...(o.side ? { side: o.side } : {}), ...(o.later ? { later: o.later } : {}) };
  const go = async () => {
    await t.P("Page.navigate", { url: `${B}/?${new URLSearchParams(params)}` });
    if (!(await t.until("window.ready === true", 20000))) throw new Error("gói không chạy: " + t.logs.join(" | "));
  };
  await go();
  await t.ev(`sessionStorage.clear(); localStorage.clear();
    localStorage.setItem("p:uilang", ${J(J(o.lang ?? "vi"))}); 1`);
  await go();
  await t.until(`document.documentElement.dataset.lang === ${J(o.lang ?? "vi")}`, 5000);
  if (o.demo !== "loading") await t.until(`!document.querySelector(".au-panel [aria-busy=true]")`, 8000);
  await sleep(350);
};

// ---------------------------------------------------------------- mọi trạng thái, mọi bề rộng
const menu = (i) => click(`document.querySelectorAll(".au-gt .icon-btn")[${i}]`, "nút danh mục");
const pickMenu = (i) => click(`document.querySelectorAll(".au-menu .menu-item")[${i}]`, `mục ${i} của danh mục`);
const jobs = () => click(`document.querySelectorAll(".au-top [role=tab]")[1]`, "Mọi việc");
const STATES = {
  "01-hom-nay": {}, "01b-cuon": { do: () => t.ev(`(() => { const l = document.querySelector(".au-ls");
    (getComputedStyle(l).overflowY === "visible" ? l.closest(".au-panel") : l).scrollTop = 560; })()`) },
  "02-ket-qua": { do: () => click(q1(`[data-go^="run:stock-"]`)) },
  "10-moi-viec": { do: jobs }, "11-moi-viec-tuan": { do: async () => { await jobs();
    await click(`document.querySelectorAll(".au-tabs [role=tab]")[1]`, "Tuần"); } },
  "12-mot-viec": { do: async () => { await jobs(); await click(q1(`[data-go="job:iphone"]`)); } },
  "13-50-viec": { demo: "many", do: jobs }, "13b-50-hom-nay": { demo: "many" }, "13c-3-hom-nay": { demo: "three" },
  "13d-3-viec": { demo: "three", do: jobs }, "14-yen": { demo: "calm" },
  "20-viec-moi": { do: () => click(q1(".au-top>.btn.dark")) },
  "30-lan-dau": { demo: "empty" }, "31-loi-tai": { demo: "error" }, "31b-loi-het": { demo: "dead" },
  "31c-loi-viec": { demo: "dead", do: jobs }, "32-dang-tai": { demo: "loading" },
  "33-chon-viec": { do: async () => { await jobs(); await click(q1(".au-bar .icon-btn"));
    for (const id of ["repo", "shopee"]) await click(q1(`[data-go="job:${id}"]`)); } },
  "33b-chon-ket-qua": { do: async () => {
    await menu(1);
    await click(`[...document.querySelectorAll(".au-menu .menu-item")]
      .find((e) => /Chọn nhiều|Select/.test(e.textContent))`);
    for (const i of [2, 3]) await click(`document.querySelectorAll(".au-row:enabled")[${i}]`);
  } },
  "34-loc": { do: () => menu(0) }, "34b-loc-mot-viec": { do: async () => { await menu(0); await pickMenu(9); } },
  "34c-ky-hieu": { do: async () => { await menu(1); await click(`[...document.querySelectorAll(".au-menu .menu-item")]
    .find((e) => /Ký hiệu|Signs/.test(e.textContent))`); } },
  "35-tim": { do: async () => { await click(q1(".au-top>.icon-btn")); await type("gia"); } },
  "35b-tim-khong-co": { do: async () => { await click(q1(".au-top>.icon-btn")); await type("zzz"); } },
  "38-da-quyet": { do: async () => { await menu(1); await click(`[...document.querySelectorAll(".au-menu .menu-item")]
    .find((e) => /Đã quyết|Recent/.test(e.textContent))`); } },
  "41-sap-toi": { do: () => click(q1(".au-gr [aria-expanded]")) },
};
// Chữ của người dùng (tên việc, kết quả) giữ nguyên ngôn ngữ của họ: chỉ xét chữ của giao diện.
const CHECK = `(() => {
  const root = document.querySelector(".au"), W = innerWidth, out = [], raw = [], small = [], over = [];
  const seen = (e) => { const b = e.getBoundingClientRect();
    return b.width > 0 && b.height > 0 && e.checkVisibility(); };
  const VI = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵ]/i;
  for (const e of root.querySelectorAll("*")) {
    if (!seen(e) || e.closest("svg,.au-marks,.au-lane")) continue;
    const b = e.getBoundingClientRect();
    if (b.right > W + 1 || b.left < root.getBoundingClientRect().left - 1)
      out.push(e.className?.toString?.() || e.tagName);
    if (W < 700 && e.matches("button,a.btn") && b.height < 39
      && !e.matches(".auj-lk,.au-bars *,.toggle,.wb-text,.side-toggle,.ds-seg>*,sup *")) {
      small.push((e.className || e.tagName) + " " + Math.round(b.height));
    }
    // Chữ bị cắt mà không có dấu … thì người đọc không biết là còn chữ.
    const css = getComputedStyle(e);
    if (e.matches("h1,h2,h3,button,.btn,.au-gr>span,.au-lk") && e.scrollWidth > e.clientWidth + 1
      && css.overflowX !== "visible" && css.textOverflow !== "ellipsis") out.push("cắt: " + e.textContent);
  }
  // Chữ dưới icon của thanh chọn nhiều không được rộng hơn nút: hộp nút không đè nhau mà chữ vẫn đè.
  for (const s of root.querySelectorAll(".au-ft.pick button>span")) {
    if (seen(s) && s.getBoundingClientRect().width > s.parentElement.getBoundingClientRect().width + 1)
      over.push("chữ rộng hơn nút: " + s.textContent);
  }
  // Nút của dòng phải nằm trong dòng, không đẩy dòng cao lên.
  for (const b of root.querySelectorAll(".au-rw>.btn")) {
    if (seen(b) && b.getBoundingClientRect().bottom
      > b.parentElement.querySelector(".au-row").getBoundingClientRect().bottom) {
      over.push("nút rơi khỏi dòng: " + b.textContent);
    }
  }
  // Các phần tử cùng hàng không được đè lên nhau.
  for (const box of root.querySelectorAll(".au-top,.au-gr,.au-row,.au-rw,.au-jr,.au-ft,.au-bar,.au-df>*,"
    + ".au-dh,.au-hrs:not(.week)")) {
    const kids = [...box.children].filter((k) => seen(k) && !k.matches(".au-gap")
      && !(box.matches(".au-rw") && k.matches(".au-row"))).map((k) => [k, k.getBoundingClientRect()]);
    if (box.matches(".au-rw") && box.querySelector(".btn")) {
      for (const k of box.querySelectorAll(".au-tx")) kids.push([k, { ...k.getBoundingClientRect().toJSON(),
        right: k.getBoundingClientRect().right - parseFloat(getComputedStyle(k).paddingRight) }]);
    }
    const edge = box.getBoundingClientRect().right + 1;
    for (const [k, b] of kids) if (b.right > edge) out.push(box.className + " tràn: " + k.textContent.slice(0, 40));
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
      const a = kids[i][1], b = kids[j][1];
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
        && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
        over.push(box.className + ": " + kids[i][0].textContent.slice(0, 30) + " / "
          + kids[j][0].textContent.slice(0, 30));
      }
    }
  }
  for (const base of [root, ...document.querySelectorAll(".au-menu")]) {
    const w = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const p = n.parentElement;
      if (seen(p) && !p.closest("[data-notr],.mdx,textarea,.au-ov,.auj-md") && VI.test(n.textContent))
        raw.push(n.textContent.trim());
    }
    for (const e of base.querySelectorAll("[placeholder],[aria-label]"))
      for (const a of ["placeholder", "aria-label"]) {
      const s = e.getAttribute(a) ?? "";
      // Nhãn có tên việc đi kèm: bỏ phần tên.
      if (VI.test(s) && !e.matches(".au-dm,.au-rw>.btn,.toggle") && !e.closest(".au-bars")) raw.push(a + ": " + s);
    }
  }
  const m = document.querySelector(".au-menu:not(.out)")?.getBoundingClientRect();
  if (m && (m.left < 0 || m.right > W || m.top < 0 || m.bottom > innerHeight)) out.push("danh mục");
  return { out: [...new Set(out)], over: [...new Set(over)], raw: [...new Set(raw)], small: [...new Set(small)],
    wide: document.documentElement.scrollWidth - W };
})()`;
async function look() {
  for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) {
    if (process.env.W && !process.env.W.split(",").includes(String(w))) continue;
    await t.size(w, h, w < 700);
    for (const [theme, lang] of [["light", "vi"], ["dark", "vi"], ["light", "en"]]) {
      if (process.env.LOOK && !process.env.LOOK.split(",").includes(theme === "dark" ? "dark" : lang)) continue;
      for (const [name, st] of Object.entries(STATES)) {
        if (ONLY && !ONLY.split(",").some((x) => name.startsWith(x))) continue;
        const tag = `${name}-${w}${theme === "dark" ? "-toi" : ""}${lang === "en" ? "-en" : ""}`;
        try { await open({ demo: st.demo, theme, lang }); await st.do?.(); }
        catch (e) { ok(false, `${tag}: ${e.message}`); continue; }
        await sleep(300);
        const r = await t.ev(CHECK);
        ok(!r.out.length && r.wide <= 0, `· ${tag}: không gì tràn`, r.out);
        ok(!r.over.length, `· ${tag}: không gì đè nhau`, r.over);
        ok(!r.small.length, `· ${tag}: nút chạm được`, r.small);
        if (lang === "en") ok(!r.raw.length, `· ${tag}: đủ tiếng Anh`, r.raw);
        if (SHOTS) await t.shot(tag);
      }
    }
    console.log(`  đã xem mọi trạng thái ở ${w}px`);
  }
  await t.size(1440, 900, false);
}

// ---------------------------------------------------------------- hành vi
const goes = (g) => t.ev(`!!document.querySelector(${J(`[data-go="${g}"]`)})`);
const go = (g) => click(q1(`[data-go="${g}"]`));
const on = () => t.ev(`document.querySelector("[data-go].on,[data-go][aria-selected=true]")?.dataset.go ?? ""`);
const said = () => t.ev(`document.querySelector(".au-say h2")?.textContent ?? ""`);
const patched = (p, m = "POST") => S.sent.filter((x) => x.m === m && x.p === p).map((x) => x.j);
const row = (task) => S.items.find((x) => x.task === task && x.status === "done");
const phone = (yes) => (yes ? t.size(390, 844, true) : t.size(1440, 900, false));

async function enter() {
  await phone(false); await open();
  ok(await on() === "need:p-reply", "vào trang: mục cần quyết đầu tiên mở sẵn", await on());
  ok(!S.sent.length, "mở sẵn không gửi gì lên máy chủ", S.sent);
  await open({ demo: "calm" });
  ok((await on()).startsWith("run:"), "không có gì chờ: kết quả đáng đọc nhất mở sẵn", await on());
  await open({ at: "iphone" });
  ok(await title() === "Giá iPhone 17 Pro 256GB", "mở theo mã việc: đúng việc đó", await title());
  const r = row("stock"); await open({ at: r.run });
  ok(await on() === `run:${r.run}`, "mở theo mã lượt chạy: đúng kết quả đó", await on());
  await phone(true); await open();
  ok(!(await t.ev(`!!document.querySelector(".au-read")`)), "điện thoại: không tự phủ khung đọc lên danh sách");
  await phone(false);
}

async function needs() {
  await open();
  ok(await said() === "5 việc chờ bạn", "đầu trang nói số việc chờ", await said());
  await go("need:deps-1");
  ok(!patched("/api/autopilot").length, "mở một lần chưa xong: chưa coi là đã xử lý", S.sent);
  await click(by(".au-read .btn", "Bỏ qua"), "Bỏ qua");
  ok(await t.until(`!document.querySelector('[data-go="need:deps-1"]')`, 4000), "Bỏ qua: rời khỏi Cần bạn");
  ok(patched("/api/autopilot").some((j) => j.read?.includes("deps-1")), "Bỏ qua: đánh dấu đã đọc", S.sent);
  ok(await said() === "4 việc chờ bạn", "số việc chờ giảm theo", await said());
  await go("need:p-reply");
  await click(by(".au-read .btn", "Cho phép làm"), "Cho phép làm");
  ok(await t.until(`!document.querySelector('[data-go="need:p-reply"]')`, 4000), "cho phép xong: mục rời danh sách");
  ok((await on()).startsWith("need:"), "mục cần quyết kế tiếp tự mở", await on());
  const n = patched("/api/autopilot/proposals").length;
  ok(n === 1, "chỉ gửi một quyết định", n);
  // Chạy lại ngay trên dòng, bấm đúp: một lệnh.
  await open();
  const [x, y] = await spot(by(".au-rw>.btn", "Chạy lại"), "Chạy lại trên dòng");
  await t.click(x, y); await t.click(x, y);
  await t.until(`!document.querySelector('[data-go="need:deps-1"]')`, 5000);
  ok(patched("/api/tasks/deps/run").length === 1, "bấm đúp Chạy lại: một lệnh chạy", S.sent);
  ok(await t.until(`document.querySelector(".au-read h2")?.textContent.includes("vá thư viện")`, 4000),
    "chạy lại xong mở lượt đang chạy", await title());
  await open();
  await click(by(".au-rw>.btn", "Đăng nhập"), "Đăng nhập trên dòng");
  ok(J(await t.ev("window.__open")) === J(["Providers"]), "Đăng nhập lại: mở đúng mục cài đặt");
}

async function today() {
  // Câu đầu trang khớp với danh sách ngay bên dưới, kể cả khi hôm nay không có lần nào xong.
  const line = async (status) => {
    await open({ demo: "three", edit: (w) => {
      const now = w.items.filter((x) => new Date(x.at).getDate() === new Date(NOW).getDate());
      if (status) for (const x of now) Object.assign(x, { status, read: true });
      else w.items = w.items.filter((x) => !now.includes(x));
    } });
    return t.ev(`document.querySelector(".au-say p")?.textContent ?? ""`);
  };
  await phone(false);
  for (const [status, want] of [["done", "Hôm nay 3 lần xong"], ["error", "Hôm nay 3 lần chưa xong"],
    ["stopped", "Hôm nay chưa có lần nào chạy xong"], ["", "Hôm nay chưa có lần chạy nào"]]) {
    const got = await line(status);
    ok(got === want, `hôm nay ${status || "trống"}: ${want}`, got);
  }
}

async function making() {
  await phone(false); await open();
  await click(q1(".au-top>.btn.dark"), "Việc mới");
  await click(by(".auj-wr-b .btn", "Tự điền từng mục"), "Tự điền từng mục");
  await click(q1("textarea.auj-ttl"), "tên việc"); await type("Tóm tắt một lần");
  await click(q1(".auj-sheet textarea"), "yêu cầu"); await type("Tóm tắt tin công nghệ hôm nay.");
  await click(`document.querySelectorAll(".auj-row>button")[1]`, "Khi nào");
  await click(by(".auj-chs button", "Ngay bây giờ"), "Ngay bây giờ");
  await click(by(".au-df .btn.dark", "Chạy ngay"), "Chạy ngay");
  ok(await t.until(`document.querySelector(".au-read h2")?.textContent.includes("Tóm tắt một lần")
    && !!document.querySelector('[data-go^="run:vua-tao"].on')`, 6000), "việc chạy ngay: mở luôn lượt đang chạy",
  [await on(), await title()]);
  ok(patched("/api/tasks/vua-tao/run").length === 1, "việc chạy ngay: đúng một lệnh chạy", S.sent);
}

async function axis() {
  // Giờ nào trong ngày thì nhãn trên trục cũng không đè nhau, kể cả sát nửa đêm và khi khung đọc làm bảng hẹp lại.
  const over = `[...document.querySelectorAll(".au-hrs")].flatMap((h) => {
    const b = [...h.children].map((e) => [e.textContent, e.getBoundingClientRect()]).filter(([, q]) => q.width)
      .sort((x, y) => x[1].left - y[1].left);
    return b.slice(1).filter(([, q], i) => q.left < b[i][1].right + 2).map(([s], i) => b[i][0] + "|" + s); })`;
  const bad = [];
  for (const small of [false, true]) {
    await phone(small);
    for (const later of [-11, -9.5, -8, -6, -5, -3, 2, 6, 7.5, 9, 11, 12.5]) {
      await open({ later });
      bad.push(...(await t.ev(over)).map((s) => `${small} ${later} hôm nay ${s}`));
      await jobs();
      bad.push(...(await t.ev(over)).map((s) => `${small} ${later} mọi việc ${s}`));
      if (small) continue;
      await click(q1(`[data-go="job:iphone"]`));
      bad.push(...(await t.ev(over)).map((s) => `${small} ${later} mở việc ${s}`));
    }
  }
  ok(!bad.length, "nhãn giờ và nhãn ngày không đè nhau ở mọi giờ trong ngày", bad);
  await phone(false); await open(); await jobs();
  await click(`document.querySelectorAll(".au-tabs [role=tab]")[1]`, "Tuần");
  await click(`document.querySelectorAll(".au-tabs [role=tab]")[0]`, "Ngày");
  ok((await texts(".au-bh .au-hrs span")).length > 1, "đổi Tuần rồi Ngày: trục giờ vẫn có nhãn");
}

async function reading() {
  await open();
  const r = row("stock");
  await go(`run:${r.run}`);
  await sleep(300);
  ok(patched("/api/autopilot").some((j) => j.read?.includes(r.run)), "mở kết quả là đã đọc", S.sent);
  ok(await t.ev(`!document.querySelector('[data-go="run:${r.run}"] .au-mk.new')`), "chấm chưa đọc tắt ngay");
  // Đánh dấu chưa đọc: không tự đọc lại.
  await click(q1(".au-read .au-da .icon-btn[aria-haspopup=menu]"), "danh mục của kết quả");
  await click(by(".au-menu .menu-item", "Đánh dấu chưa đọc"), "Đánh dấu chưa đọc");
  await sleep(400);
  ok(S.items.find((x) => x.run === r.run).read === false, "đánh dấu chưa đọc giữ nguyên", S.sent);
  // Đã đọc hết: chừa lần chưa xong đang chờ người dùng.
  await menu(1);
  await click(by(".au-menu .menu-item", "Đánh dấu đã đọc hết"), "Đánh dấu đã đọc hết");
  await sleep(400);
  ok(S.items.filter((x) => !x.read && x.status === "done").length === 0, "đã đọc hết");
  ok(await goes("need:deps-1"), "lần chưa xong vẫn còn trong Cần bạn");
  // Ngày cũ hơn: hôm nay và hôm qua trước, rồi từng ngày, qua cả trang sau của máy chủ.
  const heads = () => texts(".au-gr>span:first-child");
  const a = (await heads()).length;
  for (let i = 0; i < 3; i++) await click(by(".au-ls button", "Xem ngày trước đó"), "Xem ngày trước đó");
  ok((await heads()).length === a + 3, "mỗi lần bấm thêm đúng một ngày", await heads());
  // Gỡ một kết quả.
  await go(`run:${r.run}`);
  await click(q1(".au-read .au-da .icon-btn[aria-haspopup=menu]"), "danh mục của kết quả");
  await click(by(".au-menu .menu-item", "Gỡ khỏi danh sách"), "Gỡ khỏi danh sách");
  await sleep(400);
  ok(!(await goes(`run:${r.run}`)) && patched("/api/autopilot").some((j) => j.remove?.includes(r.run)), "gỡ kết quả");
}

async function finding() {
  await open();
  await key("/", "Slash");
  ok(await t.ev(`document.activeElement?.closest(".au-find") !== null`), "phím / mở ô tìm và đặt con trỏ vào");
  await type("gia vang fpt");
  ok(await t.ev(`!!document.querySelector(".au-ls .au-st")`), "không khớp: nói rõ", await texts(".au-ls"));
  await key("Escape");
  ok(await t.ev(`!document.querySelector(".au-find")`), "Esc đóng ô tìm");
  await key("/", "Slash"); await type("co phieu");
  const l = await t.ev(`[...document.querySelectorAll(".au-ls [data-go^='run:']")].map((e) => e.dataset.go)`);
  ok(l.length > 0 && l.every((g) => g.startsWith("run:stock-")), "tìm không cần dấu", l);
  await key("Escape");
  await menu(0);
  await click(by(".au-menu .menu-item", "Bản tin AI buổi sáng"), "lọc một việc");
  const f = await t.ev(`[...document.querySelectorAll(".au-ls [data-go^='run:']")].map((e) => e.dataset.go)`);
  ok(f.length > 2 && f.every((g) => g.startsWith("run:news-")), "lọc theo một việc: mọi lần của việc đó", f);
  await menu(0);
  await click(by(".au-menu .menu-item", "Chưa xong"), "lọc chưa xong");
  const b = await t.ev(`[...document.querySelectorAll(".au-ls [data-go^='run:']")].map((e) => e.dataset.go)`);
  ok(J(b) === J(["run:deps-1"]), "lọc các lần chưa xong", b);
}

async function keys() {
  await open();
  await key("ArrowDown");
  ok(await on() === "need:flight" || (await on()).startsWith("need:"), "mũi tên xuống sang dòng sau", await on());
  const a = await on();
  await key("ArrowDown"); await key("ArrowUp");
  ok(await on() === a, "mũi tên lên quay lại dòng trước", await on());
  await key("n", "KeyN");
  ok(await t.until(`document.activeElement?.tagName === "TEXTAREA"`, 3000), "phím N: ô giao việc, con trỏ ở sẵn đó");
  await type("n/");
  ok(await t.ev(`document.querySelector(".au-read textarea")?.value`) === "n/", "đang gõ: phím tắt không cướp chữ");
  await open();
  await menu(1);
  await key("ArrowDown");
  ok(await on() === "need:p-reply", "danh mục đang mở: mũi tên thuộc về danh mục", await on());
  await key("Escape");
  await phone(true); await open();
  await go("need:p-reply");
  await key("Escape");
  ok(await t.ev(`!document.querySelector(".au-read") && document.activeElement?.dataset.go === "need:p-reply"`),
    "điện thoại: Esc về danh sách, con trỏ ở dòng vừa mở");
  await phone(false);
}

async function board() {
  await open(); await jobs();
  const sw = (id) => q1(`[data-go="job:${id}"] .toggle`);
  await click(sw("news"), "tắt việc");
  ok(J(patched("/api/tasks/news", "PATCH")) === J([{ enabled: false }]), "gạt tắt: gửi đúng một lệnh", S.sent);
  ok(await t.until(`${by("h3", "Đang tạm dừng")} && ${sw("news")}?.getAttribute("aria-checked") === "false"`, 3000),
    "việc xuống nhóm tạm dừng");
  await click(sw("news"), "bật việc");
  ok((await t.ev("window.__say.at(-1)")).startsWith("Đã bật, lần tới"), "bật lại: nói lần chạy tới",
    await t.ev("window.__say"));
  ok(!(await t.ev(`!!document.querySelector(".au-read")`)), "gạt không mở việc");
  await click(q1(".au-bar .icon-btn"), "chọn nhiều");
  for (const id of ["news", "stock"]) await go(`job:${id}`);
  await click(by(".au-ft.pick button", "Tạm dừng"), "tạm dừng hàng loạt");
  await sleep(500);
  ok(["news", "stock"].every((id) => !S.tasks.find((x) => x.id === id).enabled), "tạm dừng nhiều việc một lần");
  await go("job:deal");
  await click(q1(".au-read .au-da .icon-btn[aria-haspopup=menu]"), "danh mục của việc");
  await click(by(".au-menu .menu-item", "Xóa việc này"), "Xóa việc này");
  ok(await t.until(`!document.querySelector('[data-go="job:deal"]')`, 3000), "xóa việc: rời bảng");
  ok(J(await t.ev("window.__confirm")) === J(["Xóa việc này?"]), "xóa thì hỏi trước");
}

async function quiet() {
  await open();
  await sleep(700);
  const n = await t.ev("window.__draws"), g = S.gets;
  // Quay lại tab: hỏi máy chủ ngay, dữ liệu y như cũ.
  await t.ev(`document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); 1`);
  await sleep(1200);
  ok(S.gets > g, "quay lại tab: hỏi lại máy chủ", [g, S.gets]);
  ok(await t.ev("window.__draws") - n <= 1, "không có gì mới: trang không vẽ lại", [n, await t.ev("window.__draws")]);
  await t.ev(`Object.defineProperty(document, "hidden", { get: () => true, configurable: true });
    Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true }); 1`);
  const h = S.gets;
  await sleep(13_000);
  ok(S.gets === h, "tab ẩn: không hỏi máy chủ", [h, S.gets]);
}

/** Chữ không cụt, tín hiệu không lẫn: những chỗ người mới nhìn lần đầu dễ vấp. */
async function plain() {
  await phone(false);
  await open();
  const cap = await texts(".au-side");
  ok(J(cap) === J(["đã chạy", "sắp chạy"]), "đường ngày: hai chữ hai bên giờ hiện tại", cap);
  const hit = await t.ev(`(() => { const m = [...document.querySelectorAll(".au-dm")].map((e) => e.getBoundingClientRect());
    return [...document.querySelectorAll(".au-side")].filter((e) => { const b = e.getBoundingClientRect();
      return m.some((r) => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top); }).length; })()`);
  ok(hit === 0, "đường ngày: chữ không đè lên vạch nào", hit);
  await open({ demo: "many" });
  ok((await texts(".au-side")).length !== 1, "ngày rất dày: có đủ hai chữ hoặc không chữ nào");

  await open();
  await STATES["33b-chon-ket-qua"].do();
  const cut = await t.ev(`[...document.querySelectorAll(".au-ft.pick button>span")]
    .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)`);
  ok(cut.length === 0, "chọn nhiều ở cột hẹp: chữ trên các nút đầy đủ", cut);

  await open({ demo: "dead" });
  const st = await t.ev(`[document.querySelectorAll(".au-st .btn").length, document.querySelectorAll(".au-read").length,
    document.querySelector(".au-st b")?.textContent]`);
  ok(st[0] === 1 && st[1] === 0, "không tải được gì: một lời, một nút Thử lại, không cột trống", st);

  await open({ demo: "notice" });
  const day = await t.ev(`[document.querySelector("section>.au-gr")?.textContent,
    document.querySelector('[data-k="n2"] .au-tx>span')?.textContent]`);
  ok(J(day) === J(["Hôm nay", "Codex đã cập nhật lên bản mới."]),
    "ngày chỉ có thông báo: không nói đã chạy, dòng dưới là nội dung chứ không phải câu dẫn", day);

  // Danh sách về lệch nhau: giữa lúc bấm và lúc lượt mới mở ra, khung đọc không được nói sang chuyện khác.
  await open();
  await click(q1(`[data-go="need:deps-1"]`), "mục chưa xong");
  await t.until(`!!document.querySelector(".au-df .btn.dark")`, 5000);
  S.lag = 400;
  await t.ev(`window.__seen = []; window.__slid = 0; (function look() {
    const h = document.querySelector(".au-read h2")?.textContent, r = document.querySelector('[data-go="run:deps-1"]');
    if (h && !__seen.includes(h)) __seen.push(h);
    if (r?.getAnimations().some((a) => a.effect.getKeyframes().some((k) => k.transform && k.transform !== "none")))
      __slid++;
    if (__seen.length < 9) requestAnimationFrame(look); })(); 1`);
  await click(by(".au-df .btn.dark", "Chạy lại"), "chạy lại từ khung đọc");
  const went = await t.until(`document.querySelector(".au-read h2")?.textContent.includes("vá thư viện")`, 5000);
  await sleep(400);
  const seen = await t.ev("[...__seen]");
  ok(went && seen.length === 2, "chạy lại: từ lỗi sang thẳng lượt mới, không chớp câu nào khác", seen);
  ok(await t.ev("__slid") === 0, "dòng sang mục khác không bay đè lên các dòng khác");
  await t.ev("__seen.length = 9; 1");

  await open();
  await jobs();
  await click(q1(`[data-go="job:stock"]`));
  await click(q1(".auj-runs button"), "lần chạy gần nhất");
  await t.until(`!!document.querySelector(".au-read .au-rh")`, 5000);
  const lit = await t.ev(`document.querySelector('[data-go="job:stock"]')?.closest(".au-jr")?.className ?? ""`);
  ok(/\bon\b/.test(lit), "Mọi việc: đang đọc một lần chạy thì dòng của việc vẫn sáng", lit);
}

const PARTS = [enter, needs, today, making, axis, reading, finding, keys, board, plain, quiet, look];
try {
  for (const f of PARTS) {
    if (process.env.PART && !process.env.PART.split(",").includes(f.name)) continue;
    try { await f(); } catch (e) { ok(false, `${f.name}: ${e.message}`, t.logs); }
  }
  ok(!t.logs.length, "không lỗi JavaScript nào", t.logs);
} finally {
  t.close(); server.close(); bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
