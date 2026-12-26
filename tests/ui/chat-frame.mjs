// Khung đoạn chat và bộ chọn model, không cần máy chủ Synchro: thành phần THẬT đóng gói bằng webpack trong Chrome ẩn.
// - Nút "cuộn xuống" biến mất khi khung cao lên tới mức thấy hết đoạn chat (không có sự kiện cuộn nào báo).
// - Bộ chọn model ở cửa sổ hẹp: rê chuột qua tên hãng không mở danh sách đè lên menu, bấm mới mở; cửa sổ rộng thì rê
//   là mở.
// Chạy tay: node tests/ui/chat-frame.mjs   SHOTS=<thư mục>: giữ ảnh.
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
import { ChatThread } from "./ui/Thread";
import { ModelPicker } from "./ui/modelpicker";
import { useChatStore } from "./ui/chatstore.client";
import { AppCtx } from "./ui/store";
import { I18n, useLangReady } from "./ui/i18n";
import { setUserScope } from "./ui/userscope";
setUserScope("U1");
const msgs = Array.from({ length: 6 }, (_, i) => (i % 2 ? { role: "ai", text: "Dòng trả lời. ".repeat(20), done: true, time: i + 1 }
  : { role: "user", text: "Câu hỏi " + i, time: i + 1 }));
useChatStore.getState().setChats([{ id: 1, title: "Thử", msgs }]);
useChatStore.getState().setCur(1);
const hx = { current: new Proxy({}, { get: () => () => {} }) };
const app = { say() {}, me: { id: "U1", isAdmin: false, perms: { features: {}, models: "*" } }, confirm() {}, ask() {}, upgrade() {},
  allow: () => true };
const App = () => (!useLangReady() ? null : <AppCtx.Provider value={app}><I18n />
  {location.search.includes("picker")
    ? <div style={{ position: "fixed", left: 12, bottom: 12 }}><ModelPicker model="auto" setModel={() => {}} /></div>
    : <div id="box" className="main" style={{ height: 320, display: "flex", flexDirection: "column", position: "relative" }}>
      <ChatThread busy={false} copied={null} speaking={null} model="auto" altModels={false} undoFor={null} approval={null}
        brw={null} dock={<div style={{ height: 40 }} />} hx={hx} /></div>}
</AppCtx.Provider>);
createRoot(document.getElementById("app")).render(<App />);
`);
const CSS = ["tokens.css", "globals.css", "synchro-ds.css", "glass.css"]
  .map((f) => fs.readFileSync(`app/_shell/${f}`, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const prov = (id, name) => ({ id, name, kind: id, source: "plan", models: [{ key: `${id}/m1`, id: "m1", name: `${name} 1` },
  { key: `${id}/m2`, id: "m2", name: `${name} 2` }] });
const api = { providers: [prov("openai", "ChatGPT"), prov("gemini", "Gemini")], allowed: "*" };
const srv = http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p.startsWith("/b/")) {
    res.writeHead(200, { "content-type": "text/javascript" });
    return res.end(fs.readFileSync(path.join(bundle.dir, p.slice(3))));
  }
  if (p.startsWith("/api/")) {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify(p === "/api/models" ? api : {}));
  }
  res.writeHead(p === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  res.end(p === "/" ? `<!doctype html><html data-theme="light"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
    <script>localStorage.setItem("p:uilang", '"vi"')</script><style>${CSS}</style>
    <body><div id="app"></div><script src="/b/main.js"></script></body></html>` : "");
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: Number(process.env.CDP_PORT ?? 9688), name: "chat-frame", shots: process.env.SHOTS });
try {
  const down = `!!document.querySelector(".scroll-down")`;
  await t.size(900, 2400);
  await t.P("Page.navigate", { url: base });
  await t.until(`document.querySelectorAll(".thread-in > *").length > 5`, 20000);
  await sleep(400);
  await t.ev(`(() => { const e = document.querySelector(".thread");
    e.dispatchEvent(new WheelEvent("wheel", { deltaY: -200, bubbles: true })); e.scrollTop = 0; })()`);
  ok(await t.until(down, 4000), "kéo lên đầu: hiện nút cuộn xuống");
  await t.ev(`document.getElementById("box").style.height = "2300px"`);
  ok(await t.until(`!(${down})`, 4000), "khung cao lên, thấy hết: nút biến mất");

  const open = async (w) => {
    await t.size(w, 800);
    await t.P("Page.navigate", { url: `${base}/?picker` });
    await t.until(`!!document.querySelector(".mdl, .model-btn, [aria-haspopup]")`, 20000);
    await t.hover(5, 5);
    await t.ev(`document.querySelector(".mdl, .model-btn, [aria-haspopup]").click()`);
    await t.until(`document.querySelectorAll(".mprov").length === 2`, 8000);
    await sleep(400);
    return t.ev(`(() => { const r = document.querySelector(".mprov").getBoundingClientRect(); return [r.x + 60, r.y + r.height / 2]; })()`);
  };
  const sub = `!!document.querySelector(".msub-models")`;
  let at = await open(390);
  await t.hover(...at);
  await sleep(500);
  ok(!(await t.ev(sub)), "390px: rê qua tên hãng không mở danh sách đè lên menu");
  await t.click(...at);
  ok(await t.until(sub, 4000), "390px: bấm thì mở");
  await t.shot("picker-390");
  at = await open(1200);
  await t.hover(...at);
  ok(await t.until(sub, 4000), "1200px: rê là mở");
  ok(!t.logs.length, "không lỗi JavaScript", t.logs);
} catch (e) { ok(false, "chạy hết bài", e.message); }
finally { t.close(); srv.close(); bundle.remove(); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
