// Mục đang chọn đổi nền tại chỗ, không cần máy chủ Synchro: thanh bên THẬT (ui/Sidebar.tsx) và phần chuyển động THẬT
// (ui/motion.ts) đóng gói bằng webpack trong Chrome ẩn, bấm bằng chuột thật, đọc nền của từng hàng ở mỗi khung hình.
// - Chọn đoạn chat khác: hàng mới có đúng nền chọn ngay khung hình đầu, hàng cũ hết nền chọn ngay; các hàng ở giữa
//   không đổi nền; không có tấm nào được thêm vào danh sách để trượt.
// - Mục điều hướng (Dự án, Artifacts…) đổi trang bằng View Transitions: hàng vừa bấm không tắt nền một nhịp nào giữa
//   lúc bấm và lúc trang mới hiện, kể cả khi trang mới vẽ chậm.
// - Nhấn giữ một hàng: nền không đậm hơn nền của hàng đang chọn (không chớp đậm rồi nhạt).
// - Đưa chuột qua các hàng: chỉ hàng dưới con trỏ có nền, không có vệt ở hàng vừa đi qua.
// - Nút chọn đoạn (.ds-seg, .group) và mục của Cài đặt (.s-item): cùng quy tắc.
// Chạy tay: node tests/ui/select-inplace.mjs
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 600));
};
const bundle = await bundleUi(`
import { useLayoutEffect, useState } from "react";
import { motionHook } from "./ui/motionhook";
import { createRoot } from "react-dom/client";
import { Sidebar } from "./ui/Sidebar";
import { installMotion } from "./ui/motion";
import { useChatStore } from "./ui/chatstore.client";
import { setUserScope } from "./ui/userscope";
setUserScope("U1");
useChatStore.getState().setChats([1, 2, 3, 4, 5, 6].map((id) => ({ id, title: "Đoạn " + id,
  msgs: [{ role: "user", text: "a", time: id }] })));
useChatStore.getState().setCur(6);
const Pick = ({ box, item, n }) => { const [on, set] = useState(0);
  return <div className={box}>{Array.from({ length: n }, (_, i) =>
    <button key={i} className={item + (i === on ? " on" : "")} onClick={() => set(i)}>Mục {i}</button>)}</div>; };
let go = () => {};
const hx = { current: new Proxy({}, { get: (_, k) => (k === "setView" ? (v) => go(v) : () => {}) }) };
const App = () => { const cur = useChatStore((s) => s.cur), [view, setView] = useState("chat"), [slow, late] = useState(0);
  // như Home: đổi trang qua cảnh chuyển, báo khi trang đã vẽ; trang mới vẽ xong sau 90ms
  go = (v) => { if (v === view) return;
    if (motionHook.swap) motionHook.swap("space", () => { setView(v); setTimeout(() => late((n) => n + 1), 90); });
    else setView(v); };
  useLayoutEffect(() => { if (slow) motionHook.ready?.(); }, [slow]);
  return <div className="app"><aside className="sidebar"><div className="nav">
    {[["projects", "Dự án"], ["artifacts", "Artifacts"]].map(([v, l]) => <button key={v} onClick={() => go(v)}
      className={"nav-item " + (view === v ? "active" : "")}><span className="nav-l">{l}</span></button>)}</div>
    <Sidebar view={view} cur={cur} curProj={null}
    approvalChat={null} hx={hx} /></aside>
    <main className="main" style={{ padding: 40 }}><Pick box="ds-seg" item="" n={4} /><br /><br />
      <Pick box="group" item="" n={4} />
      <div className="sy-settings"><Pick box="s-nav" item="s-item" n={5} /></div></main></div>; };
createRoot(document.getElementById("app")).render(<App />);
installMotion();
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css"].map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const server = http.createServer((q, r) => {
  const { pathname } = new URL(q.url, "http://x");
  const file = pathname.startsWith("/b/") ? path.join(bundle.dir, path.basename(pathname)) : null;
  if (file && fs.existsSync(file)) {
    r.writeHead(200, { "content-type": "text/javascript" });
    return r.end(fs.readFileSync(file));
  }
  r.writeHead(pathname === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  r.end(pathname !== "/" ? "" : `<!doctype html><html lang="vi" data-theme="light"><head><style>${CSS}</style></head>
<body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9300 + (process.pid % 500)),
  name: `inplace-${process.pid}`, shots: process.env.SHOTS });

// Ghi nền của mọi hàng ở mỗi khung hình trong ms; hàng nào từng đổi nền, đổi mấy lần, có phần tử lạ nào chen vào không.
const WATCH = (sel) => `(() => {
  const rows = [...document.querySelectorAll(${JSON.stringify(sel)})], box = rows[0].parentElement.closest(
    ".nav,.chat-scroll,.s-nav,.ds-seg,.group");
  const kids = box.querySelectorAll("*").length, log = [];
  let on = true, extra = 0;
  const step = () => { if (!on) return;
    log.push(rows.map((r) => getComputedStyle(r).backgroundColor));
    extra = Math.max(extra, box.querySelectorAll("*").length - kids); requestAnimationFrame(step); };
  step();
  window.__stop = () => { on = false; return { extra, sel: rows.map((r) => /\\b(on|active)\\b/.test(r.className)),
    seen: rows.map((_, i) => log.map((l) => l[i]).filter((v, k, a) => !k || v !== a[k - 1])) }; };
})()`;
const at = (sel, i) => t.ev(`(() => { const r = document.querySelectorAll(${JSON.stringify(sel)})[${i}]
  .getBoundingClientRect(); return [r.left + Math.min(40, r.width / 2), r.top + r.height / 2]; })()`);
const alpha = (c) => { const m = c.match(/[\d.]+/g).map(Number); return m.length > 3 ? m[3] : 1; };
const CLEAR = "rgba(0, 0, 0, 0)";

try {
  await t.size(1280, 860);
  await t.P("Page.navigate", { url: B });
  await t.until("window.ready === true && document.querySelectorAll('.chat-item').length >= 6");
  await sleep(1200);
  for (const theme of ["light", "dark"]) {
    await t.theme(theme);
    for (const [name, sel, from, to] of [["đoạn chat", ".chat-item", 1, 4], ["nút chọn đoạn", ".ds-seg>button", 0, 3],
      ["nút nhóm", ".group>button", 0, 3], ["mục của Cài đặt", ".sy-settings .s-item", 0, 4]]) {
      const a = await at(sel, from), b = await at(sel, to);
      await t.click(...a); await sleep(700);
      await t.hover(...b); await sleep(350);
      const picked = await t.ev(`getComputedStyle(document.querySelectorAll(${JSON.stringify(sel)})[${from}]).backgroundColor`);
      await t.ev(WATCH(sel));
      await sleep(60);
      await t.click(...b); await sleep(700);
      const r = await t.ev("window.__stop()");
      const tag = `${name} (${theme})`;
      ok(r.sel[to] && !r.sel[from], `${tag}: bấm là chọn`, r.sel);
      ok(r.extra <= 0, `${tag}: không có tấm trượt chen vào danh sách`, r.extra);
      // hàng mới: nền rê → nền chọn, không sắc nào ở giữa; hàng cũ: nền chọn → trong suốt
      ok(r.seen[to].at(-1) === picked && r.seen[to].length <= 3, `${tag}: mục mới có nền chọn ngay`, r.seen[to]);
      ok(r.seen[from].length === 2 && r.seen[from][1] === CLEAR, `${tag}: mục cũ hết nền ngay`, r.seen[from]);
      ok(r.seen.slice(from + 1, to).every((s) => s.length === 1), `${tag}: các mục ở giữa không đổi nền`,
        r.seen.slice(from + 1, to));
      ok(r.seen[to].every((c) => alpha(c) <= alpha(picked) + 0.001), `${tag}: lúc nhấn không đậm hơn nền chọn`,
        r.seen[to]);
    }
    // Mục điều hướng: đo riêng vì nền của hàng chỉ được đổi đúng một lần, từ nền rê sang nền chọn.
    const NAV = ".sidebar .nav-item", names = await t.ev(`[...document.querySelectorAll("${NAV}")].map((r) => r.textContent)`);
    const i = names.findIndex((n) => /Dự án|Projects/.test(n)), j = names.findIndex((n) => /Artifacts/.test(n));
    await t.click(...await at(NAV, i)); await sleep(1200);
    const lit0 = await t.ev(`getComputedStyle(document.querySelectorAll("${NAV}")[${i}]).backgroundColor`);
    await t.hover(...await at(NAV, j)); await sleep(300);
    await t.ev(WATCH(NAV)); await sleep(60);
    await t.click(...await at(NAV, j)); await sleep(1200);
    const n = await t.ev("window.__stop()");
    ok(n.sel[j] && !n.sel[i], `đổi trang (${theme}): bấm là chọn`, { names, sel: n.sel });
    ok(n.seen[j].length === 2 && n.seen[j][1] === lit0, `đổi trang (${theme}): hàng vừa bấm không tắt nền nhịp nào`,
      { lit0, seen: n.seen[j] });
    ok(n.seen[i].length === 2 && n.seen[i][1] === CLEAR, `đổi trang (${theme}): hàng cũ hết nền một lần`, n.seen[i]);
    await t.click(...await at(".chat-item", 4)); await sleep(1200);
    const p = await at(".chat-item", 2), q = await at(".chat-item", 5);
    await t.hover(...p); await sleep(300);
    await t.hover(...q);
    const lit = await t.ev(`new Promise((y) => requestAnimationFrame(() => requestAnimationFrame(() =>
      y([...document.querySelectorAll(".chat-item")].map((r) => getComputedStyle(r).backgroundColor !== "${CLEAR}")))))`);
    ok(!lit[2] && lit[5], `đưa chuột sang hàng khác (${theme}): hàng cũ hết nền ngay`, lit);
  }
  ok(!t.logs.length, "không có ngoại lệ JS", t.logs);
} catch (e) {
  fail++; console.log("  ✗ lỗi chạy:", e.message);
} finally {
  t.close(); server.close();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
