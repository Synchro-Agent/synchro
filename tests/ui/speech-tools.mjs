// Mục Speech thật (ui/speech/view.tsx) trong Chrome ẩn, không cần máy chủ Synchro: /api/speech do bài kiểm đóng vai.
// - Mở công cụ lần thứ hai (hướng dẫn đã thu gọn) thì đứng ở đầu trang.
// - Lời báo lỗi và bản vừa tạo nằm trọn trong màn, không bị thanh dưới che.
// - Dải công cụ ở điện thoại: thẻ đang chọn nằm trọn trong dải.
// - Mỗi công cụ tính theo thời lượng ghi credit ước tính trước khi chạy.
// Chạy tay: node tests/ui/speech-tools.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { CSS } from "../lib/homepage.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 400));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { SpeechView } from "./ui/speech/view";
import { I18n } from "./ui/i18n";
window.said = [];
function App() {
  const [tool, setTool] = useState(new URL(location.href).searchParams.get("tool") ?? "home");
  window.go = setTool;
  return <div className="main" style={{ height: "100dvh", display: "flex", flexDirection: "column" }}>
    <SpeechView say={(m) => window.said.push(m)} tool={tool} setTool={setTool} sideOpen onSide={() => {}} /></div>;
}
createRoot(document.getElementById("app")).render(<><App /><I18n /></>);
window.ready = true;
`);
const css = CSS + fs.readFileSync("ui/styles/speech.css", "utf8");
const wav = (sec) => {
  const n = 16000 * sec, b = Buffer.alloc(44 + n);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
};
const FEATS = ["tts", "dialogue", "stt", "live", "agent", "sfx", "isolate", "changer", "align", "music", "design",
  "remix", "ivc", "dub", "podcast", "book", "dict", "native"];
const model = (id, name) => ({ id, name, desc: "", langs: [], max: 5000, rate: 1, style: true, boost: true });
const plan = { connected: true, readPlan: true, tier: "creator", tierName: "Creator", status: "active",
  credits: { used: 100, limit: 3000, resetAt: null }, voices: { used: 0, limit: 30 }, pro: { used: 0, limit: 1 },
  features: Object.fromEntries(FEATS.map((f) => [f, true])), locked: {}, perms: {}, realtime: true, library: true,
  formats: [{ id: "mp3_44100_128", label: "MP3 44,1 kHz · 128 kbps" }], tts: [model("eleven_v4", "Eleven v4")],
  sts: [model("eleven_multilingual_sts_v2", "Eleven Multilingual v2")], note: null, checkedAt: 1 };
const VOICE = { id: "v1", name: "Giọng thiết kế 1", desc: "Ấm", lang: "Tiếng Việt", langCode: "vi", accent: "", gender: "",
  age: "", use: "", category: "generated", preview: null, mine: true };
let made = 0;
const itemOf = (kind, meta) => ({ id: `i${++made}`, kind, title: "Bản vừa tạo", meta, mime: "audio/wav", size: 1,
  createdAt: Date.now(), url: "/a.wav" });
const api = (op) => {
  if (op === "plan") return plan;
  if (op === "voices") return { voices: [VOICE] };
  if (op === "items") return { items: [] };
  if (op === "tts") return { item: itemOf("tts", { voice: "v1", voiceName: VOICE.name, modelName: "Eleven v4", cost: 19 }) };
  if (op === "changer") return { item: itemOf("changer", { voiceName: VOICE.name, cost: 100 }) };
  if (op === "sfx") return { item: itemOf("sfx", { cost: 200 }) };
  return { filters: [], spaces: [], noises: [], dicts: [] };
};
const server = http.createServer((q, w) => {
  const u = new URL(q.url, "http://x");
  const send = (code, type, b) => { w.writeHead(code, { "content-type": type }); w.end(b); };
  q.resume();
  if (u.pathname.startsWith("/api/speech/")) return send(200, "application/json", JSON.stringify(api(u.pathname.slice(12))));
  if (u.pathname.startsWith("/api/")) return send(200, "application/json", "{}");
  if (u.pathname === "/a.wav") return send(200, "audio/wav", wav(3));
  if (u.pathname.startsWith("/b/")) {
    const f = path.join(bundle.dir, path.basename(u.pathname));
    return fs.existsSync(f) ? send(200, "text/javascript", fs.readFileSync(f)) : send(404, "text/plain", "");
  }
  if (/^\/fonts\/[\w.-]+$/.test(u.pathname) && fs.existsSync(`public${u.pathname}`)) {
    return send(200, "font/woff2", fs.readFileSync(`public${u.pathname}`));
  }
  return send(200, "text/html; charset=utf-8", `<!doctype html><html lang="vi" data-theme="light"><head>
    <meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head>
    <body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const base = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ base, port: Number(process.env.CDP_PORT ?? 9690), name: "speech-tools",
  shots: process.env.SHOTS });
const s = JSON.stringify;
const TOOLS = ["tts", "changer", "agent", "voices", "create", "stt", "dub", "music", "sfx", "isolate", "dict", "native",
  "studio"];
// Hướng dẫn của mọi công cụ đã xem và tự thu gọn, như từ lần mở thứ hai.
const seen = Object.fromEntries(TOOLS.map((k) => [k, true]));
let lang = "vi";
await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `try {
  localStorage.setItem("p:spGuideSeen", ${s(s(seen))}); localStorage.setItem("p:spGuideHidden", ${s(s(seen))});
  localStorage.setItem("p:uilang", JSON.stringify(new URL(location.href).searchParams.get("lang") ?? "vi")); } catch {}` });
const open = async (tool) => {
  await t.P("Page.navigate", { url: `${base}/?tool=${tool}&lang=${lang}` });
  await t.until(`window.ready && document.querySelector(".sp-body .sp-head, .sp-hero")
    && !document.querySelector(".sp-tab-wait")`);
  await t.ev("document.fonts.ready.then(() => 1)");
  await sleep(700);
};
const pick = (sec, name) => t.ev(`(async () => {
  const b = await (await fetch("/a.wav")).arrayBuffer(), v = new DataView(b), n = 16000 * ${sec};
  const out = new Uint8Array(44 + n); out.set(new Uint8Array(b, 0, 44)); const d = new DataView(out.buffer);
  d.setUint32(4, 36 + n, true); d.setUint32(40, n, true);
  const dt = new DataTransfer(); dt.items.add(new File([out], ${s(name)}, { type: "audio/wav" }));
  const i = document.querySelector(".sp-body input[type=file]"); i.files = dt.files;
  i.dispatchEvent(new Event("change", { bubbles: true })); })()`).then(() => sleep(900));
/** Khối có thấy trọn không: trong màn và không nằm sau thanh tạo ở đáy. */
const clear = (sel) => t.ev(`(() => { const e = document.querySelector(${s(sel)}); if (!e) return null;
  const r = e.getBoundingClientRect(), bar = document.querySelector(".sp-bottom")?.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, bar: bar?.top ?? null, h: innerHeight,
    ok: r.top >= 0 && r.bottom <= Math.min(innerHeight, bar?.top ?? Infinity) + 1 }; })()`);
const cost = () => t.ev(`document.querySelector(".sp-body .sp-cost")?.textContent ?? null`);
const shots = async (name) => {
  if (!process.env.SHOTS) return;
  for (const th of ["light", "dark"]) { await t.theme(th); await sleep(200); await t.shot(`${name}-${th}`); }
  await t.theme("light");
};

try {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const at = `${w}px`;
    await t.size(w, h, w < 500);
    console.log(`1. Mở lại công cụ, ${at}`);
    const low = [];
    for (const k of TOOLS) {
      await open(k);
      const y = await t.ev(`[...document.querySelectorAll(".sp-body, .sp-main")].map((e) => e.scrollTop)
        .reduce((a, b) => a + b, scrollY)`);
      if (y > 0) low.push([k, y]);
    }
    ok(!low.length, "mọi công cụ mở ra ở đầu trang", low);

    console.log(`2. Lời báo lỗi và kết quả, ${at}`);
    await open("changer");
    await pick(2, "ngan.wav");
    let c = await clear(".sp-main .api-err");
    ok(c?.ok, "tệp quá ngắn: lời báo thấy trọn trên thanh tạo", c);
    await shots(`loi-${w}`);
    await pick(6, "dai.wav");
    ok(await cost() === "≈ 100 credit", "Đổi giọng 6 giây: ≈ 100 credit trước khi chạy", await cost());
    await t.ev(`document.querySelector(".sp-go").click()`);
    await t.until(`document.querySelector(".sp-gcard .aud-player")`);
    await sleep(900);
    c = await clear(".sp-gcard");
    ok(c?.ok, "đổi giọng xong: thẻ kết quả thấy trọn", c);
    ok(!/Giọng Giọng/i.test(await t.ev("document.body.innerText")), "không ghi “Giọng Giọng thiết kế 1”");
    await shots(`doi-giong-${w}`);
    await open("tts");
    await t.ev(`(() => { const a = document.querySelector(".sp-editor textarea"); a.focus(); })()`);
    await t.type("Xin chào, đây là bản đọc thử dài bốn mươi bảy ký");
    await sleep(200);
    ok(/^≈ (19|20) credit$/.test(await cost()), "Đọc văn bản: ước tính theo giá của Eleven v4", await cost());
    await t.ev(`document.querySelector(".sp-go").click()`);
    await t.until(`document.querySelector(".sp-gcard .aud-player")`);
    await sleep(900);
    c = await clear(".sp-gcard");
    ok(c?.ok, "tạo xong: trình phát nằm trong màn", c);
    await shots(`tts-${w}`);
    await open("sfx");
    await t.ev(`document.querySelector("#sfx-p").focus()`);
    await t.type("mưa");
    await t.ev(`document.querySelector(".sp-go").click()`);
    await t.until(`document.querySelector(".sp-hrow .aud-player")`);
    await sleep(900);
    c = await clear(".sp-hrow");
    ok(c?.ok, "tiếng động: bản mới nằm trong màn", c);
  }

  await open("changer");
  const wide = await t.ev(`(() => { const b = document.querySelector(".sp-bottom"), g = b.querySelector(".sp-go");
    return g.getBoundingClientRect().width / b.getBoundingClientRect().width; })()`);
  ok(wide > 0.85, "điện thoại: nút tạo xuống dòng riêng thì chiếm trọn hàng", wide);
  console.log("3. Dải công cụ ở điện thoại");
  const cut = [];
  for (const k of TOOLS) {
    await open(k);
    const x = await t.ev(`(() => { const n = document.querySelector(".sp-tabs"), a = n.querySelector(".on");
      const b = n.getBoundingClientRect(), r = a.getBoundingClientRect();
      return [Math.round(r.left - b.left), Math.round(b.right - r.right)]; })()`);
    if (x[0] < 0 || x[1] < 0) cut.push([k, x]);
  }
  ok(!cut.length, "mở thẳng một công cụ: thẻ của nó không bị mép cắt", cut);
  await open("stt");
  await shots("dai-390");
  // Phông chữ rộng hơn về sau khi dải đã đặt chỗ: thẻ đang chọn vẫn nằm trọn.
  await t.ev(`document.querySelector(".sp-tabs").style.letterSpacing = "3px"; 1`);
  await sleep(400);
  const gap = await t.ev(`(() => { const n = document.querySelector(".sp-tabs"), a = n.querySelector(".on");
    return n.getBoundingClientRect().right - a.getBoundingClientRect().right; })()`);
  ok(gap >= 0, "chữ giãn ra sau khi tải phông: thẻ đang chọn vẫn thấy trọn", gap);

  console.log("4. Ước tính của từng công cụ");
  // Ô nhập của từng quy tắc xếp theo bề rộng thẻ: ở cửa sổ vừa, thẻ hẹp lại và ô từng co về vài px.
  for (const w of [1440, 1024, 780]) {
    await t.size(w, 900); await open("dict");
    await t.ev(`document.querySelector(".sp-head .sp-go")?.click()`); await sleep(400);
    const box = await t.ev(`[...document.querySelectorAll(".sp-rule:not(.head) input")]
      .map((e) => Math.round(e.getBoundingClientRect().width))`);
    ok(box.length >= 2 && Math.min(...box) >= 100, `${w}px: ô nhập của quy tắc phát âm đủ rộng để gõ`, box);
    await open("voices");
    const ph = await t.ev(`(() => { const e = document.querySelector(".sp-libf input"), c = getComputedStyle(e);
      const g = document.createElement("canvas").getContext("2d"); g.font = c.font;
      return { text: e.placeholder, need: g.measureText(e.placeholder).width, has: e.clientWidth }; })()`);
    ok(ph.need <= ph.has, `${w}px: chữ gợi ý của ô tìm giọng hiện trọn`, ph);
  }
  await t.size(1440, 900);
  for (const [k, before, sec, after] of [["stt", "330 credit mỗi phút", 12, "≈ 66 credit"],
    ["dub", "2.000 credit mỗi phút", 12, "≈ 400 credit"], ["isolate", "1.000 credit mỗi phút", 6, "≈ 100 credit"]]) {
    await open(k);
    const a = await cost();
    await pick(sec, "a.wav");
    ok(a === before && await cost() === after, `${k}: ${before} → ${after}`, [a, await cost()]);
    await shots(`uoc-tinh-${k}`);
  }
  await open("dub");
  await pick(200, "dai.wav");
  ok(/^≈ 6\.667 credit · vượt số credit còn lại$/.test(await cost()), "vượt số còn lại: nói ngay trước khi bấm", await cost());
  for (const [k, want] of [["sfx", "≈ 200 credit"], ["studio", "≈ 3.000 credit · tính lại khi xong"],
    ["agent", "800 credit mỗi phút"], ["music", "≈ 375 credit"]]) {
    await open(k);
    ok((await cost())?.startsWith(want), `${k}: ${want}`, await cost());
    const off = await t.ev(`(() => { const e = document.querySelector(".sp-body .sp-cost"), r = document.createRange();
      r.selectNodeContents(e); const a = r.getBoundingClientRect(), b = e.getBoundingClientRect();
      return Math.abs(a.top + a.bottom - b.top - b.bottom) / 2; })()`);
    ok(off < 2, `${k}: chữ giá nằm giữa viền của nó`, off);
  }
  lang = "en";
  await open("dub");
  await sleep(500);
  const a = await cost();
  await pick(12, "a.wav");
  ok(a === "2,000 credits per minute" && await cost() === "≈ 400 credits", "tiếng Anh", [a, await cost()]);
  await open("studio");
  await sleep(500);
  ok(/^≈ 3,000 credits · adjusted when done/.test(await cost()), "tiếng Anh: tính lại khi xong", await cost());
  // Nút tạo đúng chữ mà hướng dẫn bảo bấm, không lặp lại tên công cụ.
  const verbs = { changer: "Change voice", stt: "Transcribe", dub: "Dub", isolate: "Isolate voice" };
  for (const [k, verb] of Object.entries(verbs)) {
    await open(k);
    await t.until(`!!document.querySelector(".sp-body .sp-go")`, 8000);
    const go = await t.ev(`document.querySelector(".sp-body .sp-go")?.innerText.trim()`);
    ok(go === verb, `tiếng Anh, ${k}: nút ghi “${verb}”`, go);
  }
  plan.credits.shared = true; delete plan.owner; lang = "vi";
  await open("tts");
  ok(/Máy chủ hết mức hôm nay/.test(await t.ev(`document.querySelector(".sp-credit").innerText`)),
    "hết mức chung của máy chủ: nói lý do thay vì 0 credit");
  ok(!t.logs.length, "không có lỗi trong trang", t.logs);
} finally { t.close(); server.close(); bundle.remove(); }
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
