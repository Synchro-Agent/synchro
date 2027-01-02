// Levitate không nói hai lần và không tự xô màn hình (cả không gian thật, tests/lib/levspace.mjs):
//   - danh sách việc của lượt đang chạy chỉ ở một chỗ: thẻ trong hội thoại, hay chip ở ô soạn khi đã cuộn khỏi thẻ;
//   - đổi chế độ, quyền, thẻ hỏi đang ở trước mắt: không kèm thông báo lặp lại; thẻ hỏi khuất thì có báo;
//   - agent chạy lệnh: khung Terminal không tự mở, nút Terminal mang chấm, bấm thì thấy nhật ký và chấm hết;
//   - menu ⋮ ở đầu hội thoại không lặp các khung có nút ngay bên cạnh; màn hẹp thì có đủ;
//   - Terminal trong app và Trình duyệt: nơi chạy đứng cùng hàng với dải thẻ, không có hàng nút riêng.
// Chạy tay: node tests/ui/levitate-quiet.mjs   SHOTS=<thư mục>: giữ ảnh sáng, tối ở 1440, 1024, 390.
import { deskFake } from "../lib/deskfake.mjs";
import { memory, openSpace, sleep } from "../lib/levspace.mjs";

const models = { providers: [{ id: "anthropic", name: "Claude", kind: "anthropic", source: "api",
  models: [{ key: "anthropic/claude-opus-5-5", id: "claude-opus-5-5", name: "Claude Opus 5.5" }] }],
default: "anthropic/claude-opus-5-5", allowed: ["*"], effort: {}, replaced: {}, sharedApi: true };
const LANE = { paired: true, connected: true, via: "web", off: false, mine: true, acting: false, paused: false,
  tab: null, last: null, far: false, holds: true };
const EXT = { allowed: true, connected: true, target: "synchro", mine: true, here: "web", latest: "1.2.2", task: null,
  log: [],
  devices: [{ id: "c1", name: "Chrome ở nhà", browser: "Google Chrome", createdAt: 1, lastSeen: 1, connected: true,
    active: true, scope: "group", tab: null, acting: false, paused: false, last: null,
    version: "1.2.2", surface: "web" }],
  surfaces: { web: LANE, desktop: { ...LANE, via: null, paired: false, connected: false } } };
let out = null, seq = 0;
const emit = (e) =>
  out.enqueue(new TextEncoder().encode(`${JSON.stringify(e.t === "run" ? e : { ...e, s: ++seq })}\n`));
const L = await openSpace({ port: 9648, name: "levquiet", m: memory({ ws: { running: true } }), models, api: (a, u) => {
  if (u.pathname === "/api/browser/ext") return a === "GET" ? EXT : { ok: true };
  if (u.pathname !== "/api/agent" || a !== "POST") return undefined;
  const body = new ReadableStream({ start(c) { out = c; } });
  seq = 0; emit({ t: "run", node: null, running: true, count: 0 });
  return new Response(body, { headers: { "content-type": "application/x-ndjson" } });
} });
const { t, ev, until, ok, click, tid, has, text } = L;
const seen = (x) => ev(`!!${tid(x)}?.offsetWidth`);
// Trang này không có Prism nên có lời báo Prism chưa vào được: không thuộc phần đang thử.
const toast = () => ev(`[...document.querySelectorAll(".cs-toast")].map((e) => e.innerText)
  .filter((x) => !/Prism/.test(x)).join(" | ")`);
const SIZES = [[1440, 900], [1024, 768], [390, 844]];
const shot = async (n, sizes = SIZES) => {
  if (!process.env.SHOTS) return;
  for (const [w, h] of sizes) for (const th of ["light", "dark"]) {
    await t.size(w, h, w < 600); await L.theme(th); await sleep(500);
    await t.shot(`${n}-${w}-${th}`);
  }
  await t.size(1440, 900); await L.theme("light"); await sleep(400);
};
const send = async (s) => {
  out = null;
  await click(tid("cs-editor")); await t.type(s); await t.key("Enter", "Enter", 13);
  for (let i = 0; i < 80 && !out; i++) await sleep(100);
  if (!out) throw new Error("lượt không bắt đầu");
};
const finish = async () => { emit({ t: "end" }); out.close(); await until(`!${tid("input-cancel-button")}`); };
const menu = async () => {
  await click(tid("cs-head-more")); await sleep(250);
  const l = await ev(`[...document.querySelectorAll('[role="menu"] [data-testid^="cs-head-"]')]
    .map((e) => e.dataset.testid.slice(8))`);
  return l;
};
const shut = async () => { await t.key("Escape", "Escape", 27); await sleep(200); };
const scroll = (to) => ev(`(() => { const a = document.querySelector('[data-testid="step-plan"]');
  let e = a; while (e && !(e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY)))
    e = e.parentElement;
  if (!e) return 0; e.scrollTop = ${to === "top" ? 0 : "e.scrollHeight"}; return e.scrollHeight; })()`);

await t.size(1440, 900);
console.log("1. Danh sách việc ở một chỗ");
await send("Dựng trang đặt bàn");
emit({ t: "text", text: Array.from({ length: 40 }, (_, i) => `Dòng ${i + 1} của phần giải thích.`).join("\n\n") });
emit({ t: "plan", items: [{ content: "Đọc mã", status: "completed" }, { content: "Sửa lỗi", status: "in_progress" },
  { content: "Chạy thử", status: "pending" }] });
ok(await until(`!!${tid("step-plan")}?.offsetWidth`), "thẻ danh sách việc nằm trong hội thoại");
await sleep(700); await scroll("bottom"); await sleep(400);
ok(!(await has("step-plan-chip")), "thẻ ở trước mắt: ô soạn không lặp lại");
await shot("viec-thay");
await scroll("top");
ok(await until(`/1\\/3/.test(${tid("step-plan-chip")}?.innerText)`), "cuộn khỏi thẻ: ô soạn nói 1/3 việc");
await shot("viec-khuat", [[1440, 900], [390, 844]]);
await scroll("top"); await until(`!!${tid("step-plan-chip")}`);
await click(tid("step-plan-chip"));
ok(await until(`!${tid("step-plan-chip")}`), "bấm chip thì về thẻ, chip rút đi");

console.log("2. Agent chạy lệnh: hội thoại đứng yên");
const wide = () => ev(`document.querySelector(".cs-mainbody").getBoundingClientRect().width`);
const w0 = await wide();
emit({ t: "ui", open: "terminal", tab: "log" });
emit({ t: "tool", id: "b1", name: "bash", input: { command: "npm test", description: "Chạy bộ kiểm" } });
ok(await until(`${tid("cs-pane-terminal")}?.hasAttribute("data-news")`), "nút Terminal mang chấm");
ok(!(await has("cs-pane")) && (await wide()) === w0, "khung không tự mở, bề rộng hội thoại không đổi", await wide());
ok(/vừa chạy lệnh/.test(await ev(`${tid("cs-pane-terminal")}.getAttribute("aria-label")`)),
  "trình đọc màn hình cũng biết");
await shot("lenh");
await t.size(390, 844, true); await sleep(500);
ok(await ev(`${tid("toggle-aux-sidebar")}?.hasAttribute("data-news")
    && !document.querySelector('[data-testid="cs-pane"]')`),
  "390px: chấm ở nút khung duy nhất, không khung nào che câu trả lời");
await t.size(1440, 900); await sleep(300);

console.log("3. Thẻ hỏi và các lựa chọn không kèm thông báo lặp lại");
emit({ t: "question", id: "q1",
  qs: [{ q: "Lưu dữ liệu ở đâu?", options: [{ label: "SQLite" }, { label: "Postgres" }] }] });
await until(`!!${tid("interaction-takeover-card")}`); await sleep(900);
ok((await toast()) === "", "thẻ câu hỏi ở trước mắt: không có thông báo", await toast());
emit({ t: "answered", id: "q1", a: [] }); await sleep(300);
await scroll("top"); await sleep(300);
emit({ t: "question", id: "q2",
  qs: [{ q: "Trang nào trước?", options: [{ label: "Đặt bàn" }, { label: "Thực đơn" }] }] });
const told = await until(`/cần bạn chọn/
  .test([...document.querySelectorAll(".cs-toast")].map((e) => e.innerText).join())`, 3000);
const sight = await ev(`(() => {
  const c = [...document.querySelectorAll('[data-testid="interaction-takeover-card"]')].at(-1)
  ?.getBoundingClientRect(), b = document.querySelector(".cs-composer").getBoundingClientRect();
  return !!c && c.top < b.top - 20 && c.bottom > 68; })()`);
ok(told || sight, "thẻ câu hỏi khuất: có thông báo", { told, sight });
await finish();
await until(`!document.querySelector(".cs-toast")`, 10000);
await click(tid("cs-mode-trigger")); await click(tid("cs-mode-plan")); await sleep(250);
ok((await toast()) === ""
  && await ev(`${tid("cs-mode-trigger")}.dataset.mode === "plan"`), "đổi chế độ: chip nói đủ", await toast());
await click(tid("permissions-selector-trigger")); await click(tid("permissions-preset-option-ask")); await sleep(250);
ok((await toast()) === ""
  && /Hỏi trước/.test(await text(tid("permissions-selector-trigger"))), "đổi quyền: chip nói đủ", await toast());

console.log("4. Menu ⋮ không lặp nút bên cạnh");
const HEAD = ["preview", "changes", "terminal", "files"];
let m = await menu();
ok(HEAD.every((k) => !m.includes(k)) && m.includes("browser"), "màn rộng: chỉ các khung chưa có nút", m);
await shot("menu", [[1440, 900]]);
await shut();
await t.size(390, 844, true); await sleep(500);
m = await menu();
ok(HEAD.every((k) => m.includes(k)), "390px: bốn khung nằm trong menu", m);
if (process.env.SHOTS) await t.shot("menu-390-light");
await shut();
await t.size(1440, 900); await sleep(400);

console.log("5. Khung Trình duyệt và Terminal: nơi chạy cùng hàng với dải thẻ");
await click(tid("cs-pane-terminal"));
ok(await until(`!!${tid("bottom-terminal-panel")}?.offsetWidth`)
  && await ev(`!${tid("cs-pane-terminal")}.hasAttribute("data-news")`),
  "mở Terminal: chấm hết");
const rows = () => ev(`(() => { const p = document.querySelector(".cs-pane").getBoundingClientRect(),
  h = document.querySelector(".cs-pane-h").getBoundingClientRect(),
  w = document.querySelector(".cs-where")?.getBoundingClientRect();
  const tabs = document.querySelector(".cs-pane-tabs").getBoundingClientRect();
  return { same: !!w && w.top >= h.top && w.bottom <= h.bottom, in: !!w && w.right <= p.right,
    clear: !!w && tabs.right <= w.left + 1,
    tabs: tabs.width }; })()`);
await menu(); await click(tid("cs-head-browser"));
ok(await until(`!!${tid("cs-bw-synchro")}?.offsetWidth`), "khung Trình duyệt có nút đổi trình duyệt");
await sleep(300);
let r = await rows();
ok(r.same && r.in && r.clear, "nút nằm trong hàng thẻ, không đè thẻ", r);
ok(await ev(`(() => { const a = document.querySelector(".bp-tabs").getBoundingClientRect(),
  b = document.querySelector(".bp-bar").getBoundingClientRect(),
  n = document.querySelector(".bp-addr-w").getBoundingClientRect();
  return Math.abs(a.top - b.top) < 2 && n.right <= a.left + 1; })()`),
"một trang: nút của trình duyệt đứng cuối thanh địa chỉ");
await shot("trinh-duyet");
for (const [w, h] of SIZES) {
  await t.size(w, h, w < 600); await sleep(450); r = await rows();
  const off = await ev(`(() => { const y = (s) => { const b = document.querySelector(".cs-bw " + s)
    .getBoundingClientRect(); return b.top + b.height / 2; }; return Math.abs(y(".bp-acts button") - y(".bp-bar input")); })()`);
  ok(off <= 1, `${w}px: nút của trình duyệt ngang hàng ô địa chỉ`, off);
  const cut = await ev(`(() => {
    const a = document.querySelector('[data-testid="cs-pane-tab-browser"]').getBoundingClientRect(),
    b = document.querySelector(".cs-pane-tabs").getBoundingClientRect();
    return Math.max(b.left - a.left, a.right - b.right); })()`);
  ok(r.same && r.in && r.clear && cut < 1, `${w}px: thẻ đang xem đọc trọn`, { ...r, cut });
}
await t.size(1440, 900);
await click(tid("cs-bw-user")); await sleep(500);
await shot("chrome-cua-ban");

console.log("6. Trong Synchro Desktop");
await t.P("Page.addScriptToEvaluateOnNewDocument", { source: deskFake({ turn: true, machine: { granted: false },
  shell: { panel: null, panels: ["terminal", "computer"], fullscreen: false, slot: true } }) });
await L.reload();
await click(tid("cs-pane-terminal"));
ok(await until(`!!${tid("cs-term-mac")}?.offsetWidth`), "Terminal trong app: chọn Máy Mac hay Đám mây");
r = await rows();
ok(r.same && r.in && r.clear, "nút nằm trong hàng thẻ", r);
await click(tid("cs-term-mac")); await sleep(300);
ok(await ev(`(() => { const h = document.querySelector(".cs-pane-h").getBoundingClientRect(),
  s = document.querySelector(".cs-slot").getBoundingClientRect(); return Math.abs(s.top - h.bottom) <= 1; })()`),
"terminal của máy bắt đầu ngay dưới hàng thẻ");
await shot("terminal-may", [[1440, 900], [1024, 768]]);
await L.end();
