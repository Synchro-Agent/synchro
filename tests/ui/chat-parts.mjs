// Các phần của đoạn chat, không cần máy chủ Synchro: thành phần THẬT đóng gói bằng webpack trong Chrome ẩn.
// - Dòng tổng kết của lượt lỗi nói "Chưa xong", không có dấu tích.
// - Tin chờ gửi có nút sửa và nút bỏ.
// - Câu hỏi chọn một: lựa chọn và chữ tự gõ thay nhau, chỉ một thứ được gửi.
// - Khung sản phẩm của câu trả lời bị dừng: nút Sao chép nằm sát các nút của khung, không đứng lẻ.
// Chạy tay: node tests/ui/chat-parts.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 400));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { QueueChips, WorkSummary } from "./ui/worklog";
import { AskCard } from "./ui/askcard";
import { ArtifactPanel } from "./ui/artifactui";
import { I18n, useLangReady } from "./ui/i18n";
window.sent = []; window.acts = [];
window.addEventListener("synchro:ask", (e) => window.sent.push(e.detail));
const parts = [{ k: "say", text: "Để mình làm." }, { k: "tools", items: [{ seq: 1, label: "chạy mã" }] }];
const sum = (id, o) => <div id={id}><WorkSummary parts={parts} ms={7000} render={(t) => t} {...o} /></div>;
const one = JSON.stringify({ q: "Tông nào?", options: ["Xanh", "Đỏ"] });
const two = JSON.stringify({ questions: [{ q: "Tông nào?", options: ["Xanh", "Đỏ"] },
  { q: "Cỡ nào?", options: ["To", "Nhỏ"] }] });
const art = (complete, live) => <div id={live ? "wr" : complete ? "fin" : "cut"} className="main has-art"
  style={{ "--art-w": "100%", position: "relative", height: 160, minWidth: 0, overflow: "hidden" }}>
  <ArtifactPanel versions={[{ ident: "a", title: "Bảng", type: "code", lang: "js", content: "let a = 1", complete }]} index={0}
    setIndex={() => {}} ai={false} onClose={() => {}} expanded={false} setExpanded={() => {}} say={() => {}} live={live} /></div>;
const App = () => (useLangReady() ? <><I18n />
  {sum("done", {})}{sum("bad", { failed: true })}{sum("stop", { stopped: true, failed: true })}
  {sum("plan", { failed: true, plan: [{ content: "a", status: "completed" }, { content: "b", status: "pending" }] })}
  <QueueChips items={[{ id: 7, chat: 1, text: "Thêm bảng giá", mode: "later", meant: true }]}
    onCancel={(n) => window.acts.push("x" + n)} onEdit={(n) => window.acts.push("e" + n)} />
  <div id="one"><AskCard code={one} closed live /></div><div id="two"><AskCard code={two} closed live /></div>
  {art(true, false)}{art(false, true)}{art(false, false)}
  </> : null);
createRoot(document.getElementById("app")).render(<App />);
`);
const read = (f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "");
const CSS = ["tokens.css", "globals.css", "synchro-ds.css"].map((f) => read(`app/_shell/${f}`)).join("\n");
const srv = http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p.startsWith("/b/")) {
    res.writeHead(200, { "content-type": "text/javascript" });
    return res.end(fs.readFileSync(path.join(bundle.dir, p.slice(3))));
  }
  res.writeHead(p === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  res.end(p === "/" ? `<!doctype html><html data-theme="light"><meta charset="utf-8">
    <script>const q = new URLSearchParams(location.search);
      localStorage.setItem("p:uilang", JSON.stringify(q.get("lang"))); document.documentElement.dataset.theme = q.get("th");
    </script><style>${CSS} body{overflow:auto} #app{padding:24px;display:grid;gap:14px;max-width:720px}</style>
    <body><div id="app"></div><script src="/b/main.js"></script></body></html>` : "");
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: Number(process.env.CDP_PORT ?? 9680), name: "chat-parts", shots: process.env.SHOTS });
const open = async (lang, th, w) => {
  await t.size(w, 900);
  await t.P("Page.navigate", { url: `${base}/?lang=${lang}&th=${th}` });
  await t.until(`!!document.querySelector("#two .ask-o")`, 15000);
};
const line = (id) => t.ev(`(() => { const h = document.querySelector("#${id} .wl-sum-h");
  return { t: h.textContent, tick: !!h.querySelector(".sy-tick") }; })()`);
const type = (sel, v) => t.ev(`(() => { const i = document.querySelector("${sel}");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, ${JSON.stringify(v)});
  i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const press = (root, word) => t.ev(`[...document.querySelectorAll("${root} button")]
  .find((b) => b.textContent.trim() === "${word}").click()`);
try {
  await open("vi", "light", 1440);
  const done = await line("done"), bad = await line("bad"), stop = await line("stop"), plan = await line("plan");
  ok(done.t.includes("Đã xong") && done.tick, "lượt xong: Đã xong, có dấu tích", done);
  ok(bad.t.includes("Chưa xong") && !bad.t.includes("Đã xong") && !bad.tick, "lượt lỗi: Chưa xong, không dấu tích", bad);
  ok(stop.t.includes("Đã dừng") && !stop.tick, "bấm Dừng: Đã dừng", stop);
  ok(plan.t.includes("1/2") && !plan.tick, "danh sách việc chưa đủ: không dấu tích", plan);
  await t.ev(`document.querySelectorAll(".wl-q .icon-btn").forEach((b) => b.click())`);
  ok((await t.ev(`window.acts.join()`)) === "e7,x7", "tin chờ gửi: sửa rồi bỏ", await t.ev(`window.acts`));

  // Khoảng từ mép phải nút Sao chép tới mép phải nhóm nút của nó.
  const gap = (id) => t.ev(`(() => { const p = document.querySelector("#${id} .art-head"), r = (e) => e.getBoundingClientRect();
    return Math.round(r(p.querySelector(".art-acts")).right - r(p.querySelector(".art-acts [aria-label='Sao chép']")).right); })()`);
  const fin = await gap("fin"), wr = await gap("wr"), cut = await gap("cut");
  ok(wr === fin && fin > 30, "đang viết: giữ chỗ nút Tải về nên nút Sao chép không nhảy lúc xong", { fin, wr });
  ok(cut >= 0 && cut < 8, "bị dừng: nút Sao chép ra sát mép, không chừa chỗ trống", cut);

  await type("#one .ask-other", "tông tím");
  await press("#one", "Xanh");
  ok((await t.ev(`window.sent.at(-1)`)) === "Xanh", "đã gõ rồi bấm lựa chọn: chỉ gửi lựa chọn", await t.ev(`window.sent`));
  await press("#two .ask-q:nth-of-type(2)", "Xanh");
  await type("#two .ask-other", "tông tím");
  await sleep(50);
  ok(!(await t.ev(`!!document.querySelector("#two .ask-o.on")`)), "gõ ý khác: lựa chọn được bỏ");
  await press("#two .ask-q:nth-of-type(3)", "To");
  await sleep(50);
  await press("#two", "Gửi");
  ok((await t.ev(`window.sent.at(-1)`)) === "Tông nào? → tông tím\nCỡ nào? → To", "chỉ gửi chữ đã gõ",
    await t.ev(`window.sent`));
  for (const [lang, th, w] of [["vi", "dark", 390], ["en", "light", 390], ["en", "dark", 1440], ["vi", "light", 1440]]) {
    await open(lang, th, w);
    const wide = await t.ev(`document.documentElement.scrollWidth - innerWidth`);
    ok(wide <= 0, `${lang} ${th} ${w}: không tràn ngang`, wide);
    if (lang === "en") ok((await line("bad")).t.includes("Incomplete"), "tiếng Anh: Incomplete", await line("bad"));
    await t.shot(`parts-${lang}-${th}-${w}`);
  }
  ok(!t.logs.length, "không lỗi JavaScript", t.logs);
} catch (e) { ok(false, "chạy hết bài", e.message); }
finally { t.close(); srv.close(); bundle.remove(); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
