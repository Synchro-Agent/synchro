// Mảnh giao diện chạy bằng mã thật (tests/lib/uibundle.mjs) với CSS thật của app trong Chrome ẩn, không cần máy chủ:
// - Bảng trong câu trả lời: "650.000 đ", "12 km", "30 %", "1,5 triệu đồng" không rời đơn vị xuống dòng sau, kể cả khi
//   số nằm giữa câu; chữ trong trang, bản chép và bản CSV vẫn là dấu cách thường.
// - Cài đặt lưu theo tài khoản: đọc ngoài React (warmping.ts) trước khi màn có nút bật / tắt hiện ra không làm nút
//   mất mặc định (mục Bộ nhớ trong menu + từng không có dấu tích).
// - Tấm duyệt của app máy Mac: thẻ không kèm giờ hết hạn thì không có dòng đếm ngược, không hiện "NaN".
// Chạy tay: node tests/ui/look-parts.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep, waitFor } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const app = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Markdown } from "./ui/md";
import { readPref, usePref } from "./ui/store";
const NOTE = "Giao trong ngày ở nội thành, ngoại thành thêm phí theo quãng đường thực tế";
const TABLE = ["| Hạng mục | Chi phí | Quãng đường | Tỷ lệ | Ghi chú |", "|---|---|---:|---|---|",
  "| Gói cơ bản | 650.000 đ | 12 km | 30 % | " + NOTE + " |",
  "| Gói đủ | **1,5 triệu đồng** | 1 250 km | 12,5 % | Từ 650.000 đ cho 12 km đầu, sau đó 8.000 đ mỗi km |",
  "| Gói lớn | $1,200 USD | 5 – 10 km | 100 % | " + NOTE + " |"].join("\\n");
function Tick() {
  const [mem] = usePref("chatMemory", true);
  return <span id="tick" data-on={String(mem)} />;
}
function App() {
  const [late, setLate] = useState(false);
  window.showTick = () => setLate(true);
  return <><div className="ai-msg" id="msg"><Markdown text={TABLE} say={() => {}} /></div>{late && <Tick />}</>;
}
// Như warmping.ts: hỏi cài đặt khi chưa thành phần nào khai báo mặc định của nó.
window.early = readPref("chatMemory", true);
createRoot(document.getElementById("app")).render(<App />);
`);
const desk = await bundleUi(`import ${JSON.stringify(path.resolve("desktop/ui/approval/main.ts"))};`);
const read = (l) => l.map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const WEB = read(["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css",
  "app/_shell/synchro-ds.css",
  "app/_shell/features.css"]);
const DESK = read(["desktop/ui/approval/font.css", "desktop/ui/approval/base.css", "desktop/ui/approval/approval.css"]);
const PAGES = {
  "/": `<!doctype html><meta charset="utf-8"><style>${WEB}</style><body><div id="app"></div>
<script src="/b/main.js"></script>`,
  "/desk": `<!doctype html><meta charset="utf-8"><style>${DESK}</style><body class="ap-body"><main id="root"></main>
<script>
const card = (over) => ({ id: "c1", chat: null, turn: "t", taint: false, ticket: "x", rev: 1, ...over,
  items: [{ id: "i1", cls: "exec", title: "Chạy lệnh", detail: "ls -la", target: "", why: "",
    session: true, always: false }] });
let now = [], cbs = {};
window.synchroLocal = { platform: "darwin", lang: () => "vi", theme: () => "light", openPort: () => "",
  on: (c, f) => { cbs[c] = f; return () => {}; },
  invoke: async (c) => c === "approval:list" ? now : c === "shell:state" ? null : true };
window.show = (over) => { now = [card(over)]; cbs["approval:card"](); };
</script><script src="/d/main.js"></script>`,
};
const TYPES = { ".js": "text/javascript", ".woff2": "font/woff2" };
const srv = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname;
  const f = p.startsWith("/b/") ? path.join(app.dir, p.slice(3)) : p.startsWith("/d/") ? path.join(desk.dir, p.slice(3))
    : p.startsWith("/fonts/") ? path.join("public", p) : "";
  if (PAGES[p]) { r.writeHead(200, { "content-type": "text/html" }); return r.end(PAGES[p]); }
  if (f && fs.existsSync(f)) {
    r.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "application/octet-stream" });
    return r.end(fs.readFileSync(f));
  }
  r.writeHead(404); r.end();
});
await new Promise((y) => srv.listen(0, "127.0.0.1", y));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: 9763, name: "lookparts", shots: process.env.SHOTS });
try {
  console.log("Bảng: số và đơn vị");
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `window.__clip = ""; window.__csv = null;
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (s) => { window.__clip = s; } } });
    const mk = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__csv = b; return mk(b); };` });
  await t.P("Page.navigate", { url: base + "/" });
  await t.until(`!!document.querySelector("#msg table")`);
  await t.ev(`document.fonts.ready.then(() => 1)`);
  // Chỗ số và đơn vị nằm ở hai dòng: tìm từng cặp "số + dấu cách + chữ" trong ô rồi so mép trên của hai đầu.
  const SPLIT = `[...document.querySelectorAll("#msg td")].flatMap((td) => {
    const w = document.createTreeWalker(td, NodeFilter.SHOW_TEXT), ch = [];
    for (let n; (n = w.nextNode());) for (let i = 0; i < n.data.length; i++) ch.push([n, i]);
    const s = td.textContent, top = (k) => { const r = document.createRange(); r.setStart(...ch[k]);
      r.setEnd(ch[k][0], ch[k][1] + 1); return Math.round(r.getBoundingClientRect().top); };
    return [...s.matchAll(/[\\d.,]*\\d (?:\\d{3} )?(?:triệu )?(?:đồng|đ|km|%|USD)(?= |$)/g)]
      .map((m) => [m[0], top(m.index) === top(m.index + m[0].length - 1)]);
  })`;
  for (const w of [720, 520, 390, 340]) {
    await t.P("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
    const pairs = await t.ev(SPLIT);
    ok(pairs.length >= 12 && pairs.every((p) => p[1]), 
      `khung ${w}px: ${pairs.length} cặp số và đơn vị đều cùng dòng`, pairs);
    await t.shot(`table-${w}`);
  }
  const txt = await t.ev(`document.querySelector("#msg table").textContent`);
  ok(!/[\u00a0\u202f]/.test(txt) && txt.includes("650.000 đ"), "chữ trong bảng vẫn là dấu cách thường", txt);
  await t.ev(`document.querySelectorAll(".md-tbl-bar button")[0].click()`);
  ok((await t.ev(`window.__clip`)).includes("Gói đủ\t1,5 triệu đồng\t1 250 km\t12,5 %"), "bản chép giữ nguyên chữ",
    await t.ev(`window.__clip`));
  await t.ev(`document.querySelectorAll(".md-tbl-bar button")[1].click()`);
  const csv = await t.ev(`window.__csv.text()`);
  ok(!/[\u00a0\u202f]/.test(csv) && csv.includes("650.000 đ,12 km,30 %"), "bản CSV giữ nguyên chữ", csv);
  ok(await waitFor(() => fs.readdirSync(t.downloads).some((f) => f.endsWith(".csv")), 10000),
    "tệp CSV vào hồ sơ thử, không vào Downloads", fs.readdirSync(t.downloads));

  console.log("Cài đặt đọc sớm");
  ok((await t.ev(`window.early`)) === true, "đọc trước khi có khai báo: trả mặc định của nơi đọc");
  await t.ev(`window.showTick()`); await t.until(`!!document.querySelector("#tick")`);
  ok((await t.ev(`document.querySelector("#tick").dataset.on`)) === "true",
    "màn hiện ra sau đó vẫn thấy Bộ nhớ đang bật", await t.ev(`document.querySelector("#tick").dataset.on`));

  console.log("Tấm duyệt của app máy Mac");
  await t.P("Page.navigate", { url: base + "/desk" });
  await t.until(`typeof window.show === "function" && !!window.synchroLocal`); await sleep(300);
  const card = async (over) => {
    await t.ev(`window.show(${over})`); await t.until(`!!document.querySelector(".ap-card")`); await sleep(150);
    return t.ev(`[document.querySelector(".ap-time")?.textContent ?? null,
      document.querySelector(".ap-card").textContent]`);
  };
  const [none, all] = await card("{}");
  ok(none === null && !/NaN/.test(all), "không có giờ hết hạn: không có dòng đếm ngược", [none, all]);
  await t.shot("approval-khong-han");
  ok((await card("{ rev: 2, expires: Date.now() + 9.8 * 60000 }"))[0] === "còn 10 phút", "có giờ hết hạn: còn 10 phút");
  ok((await card("{ rev: 3, expires: Date.now() - 5000 }"))[0] === "còn 0 phút", "đã quá giờ: còn 0 phút, không âm");
} finally {
  t.close(); srv.close(); app.remove(); desk.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
