// Độ đậm của chữ và icon đo trên ảnh chụp, không cần máy chủ: chữ L và icon thật (ui/icons.tsx) với CSS thật
// của app trong Chrome ẩn, ở màn 2x và 3x.
// - Thân chữ L của chữ thường = 0,0845 ± 0,004 cỡ chữ, ở mọi cỡ của thang.
// - Nét icon = 1,10 ± 0,05 lần thân chữ đứng cạnh, như nhau dù icon vẽ ở 20, 18 hay 16px.
// - Trong các thành phần thật (nút, thẻ, mục điều hướng, cột icon trái, nhóm có tiêu đề), nét icon = 1,00–1,18 lần thân
//   chữ của chính nhãn đứng cạnh, kể cả khi nhãn đậm hơn hay nhỏ hơn chữ thường.
// - Phông thường là Google Sans Flex: tệp phông tải được, đủ dấu tiếng Việt.
// Chạy tay: node tests/ui/type-icon-weight.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import sharp from "sharp";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 400));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import * as I from "./ui/icons";
const SIZES = [20, 18, 16];
function Row({ fs, cls = "" }) {
  return <div className={"row " + cls} style={{ fontSize: fs }}><b className="cell stem">L</b>
    {SIZES.map((s) => <span key={s} className={"cell i" + s}><I.Panel size={s} /></span>)}</div>;
}
const L = <b className="lab">L</b>;
const PAIRS = {
  "nút": <button className="btn"><I.Panel size={16} />{L}</button>,
  "nút Chọn hàng loạt": <button className="btn bk-btn"><I.Panel size={16} />{L}</button>,
  "mục đang mở": <div className="nav-item active"><I.Panel />{L}</div>,
  "mục thường": <div className="nav-item"><I.Panel />{L}</div>,
  "cột icon trái": <div className="rail"><button className="nav-item">
    <span className="rail-ic"><I.Panel /></span><span className="rail-l">{L}</span></button></div>,
  "thẻ artifact": <button className="art-card"><span className="art-card-ic"><I.Panel size={20} /></span>
    <span className="art-card-txt">{L}</span></button>,
  "thanh trên bảng": <div className="md-tbl-bar"><button className="icon-btn"><I.Panel size={16} /></button>
    <span style={{ fontSize: "var(--fs-chat)" }}>{L}</span></div>,
  "mục menu": <button className="menu-item"><I.Panel size={18} /><span>{L}</span></button>,
  // Icon nhỏ (11–14px): viền thêm từng bị chặn quá sớm nên nét mảnh hơn chữ.
  "thẻ nhanh Speech, mũi tên": <button className="sp-qcard"><I.Panel size={14} /><span><b>{L}</b></span></button>,
  "thẻ nhanh Speech, icon công cụ": <button className="sp-qcard"><span className="sp-tic"><I.Panel size={20} /></span>
    <span><b>{L}</b></span></button>,
  "dòng Đã xong, dấu tích": <div className="wl-sum"><button className="wl-sum-h"><span className="wl-sum-ic">
    <I.Panel size={11} /></span><span>{L}</span></button></div>,
  "dòng Đã xong, mũi tên": <div className="wl-sum"><button className="wl-sum-h"><I.Panel size={13} />
    <span>{L}</span></button></div>,
};
function App() {
  return <><Row fs={12} /><Row fs={13} /><Row fs={14} /><Row fs={16} />
    <div className="nav-item cell nav"><I.Panel /></div>
    {Object.entries(PAIRS).map(([k, v]) => <div key={k} className="pair" data-k={k}>{v}</div>)}
    <div className="vi" style={{ fontSize: 14 }}>Đường lên đỉnh, ẵ ễ ợ</div></>;
}
createRoot(document.getElementById("app")).render(<App />);
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/speech.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const PAGE = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/app.css"><style>
body{background:#fff!important;color:#000!important}body::before,body::after{content:none!important}
.row{display:flex;height:40px}
.cell{width:40px;height:40px;display:grid;place-items:center;flex:none}b.cell{font-weight:var(--fw-body)}
.nav{padding:0!important;color:#000!important}.nav svg{color:#000!important}
.pair{height:60px;display:flex;align-items:center}.pair *{position:static!important;color:#000!important;background:none!important;box-shadow:none!important;
border-color:transparent!important;opacity:1!important;transform:none!important}.pair :is(button,.nav-item){display:flex!important;gap:16px!important}
.lab{font:inherit;letter-spacing:0}.art-card-txt .lab{font-weight:var(--fw-label)}</style><div id="app"></div><script src="/b/main.js"></script>`;
const TYPES = { ".js": "text/javascript", ".woff2": "font/woff2", ".css": "text/css" };
const srv = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname;
  const send = (b, t) => { r.writeHead(200, { "content-type": t }); r.end(b); };
  if (p === "/") return send(PAGE, "text/html");
  if (p === "/app.css") return send(CSS, "text/css");
  const f = p.startsWith("/b/") ? path.join(bundle.dir, p.slice(3)) : p.startsWith("/fonts/") ? path.join("public", p) : "";
  if (f && fs.existsSync(f)) return send(fs.readFileSync(f), TYPES[path.extname(f)] ?? "application/octet-stream");
  r.writeHead(404); r.end();
});
await new Promise((y) => srv.listen(0, "127.0.0.1", y));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: 9762, name: "iconw", shots: process.env.SHOTS });
try {
  for (const dpr of [2, 3]) {
    await t.P("Emulation.setDeviceMetricsOverride", { width: 400, height: 900, deviceScaleFactor: dpr, mobile: false });
    await t.P("Page.navigate", { url: base + "/" });
    await t.until(`document.querySelectorAll(".cell svg").length === 13
      && document.querySelectorAll(".pair svg").length === 12`);
    await t.ev(`document.fonts.ready.then(() => 1)`);
    await sleep(300);
    const loaded = await t.ev(`[...document.fonts].filter((f) => f.status === "loaded" && f.family.includes("Google Sans Flex")).length`);
    ok(loaded === 2, `${dpr}x: chỉ hai tệp phông Google Sans Flex được tải (latin, tiếng Việt)`, loaded);
    const { data } = await t.P("Page.captureScreenshot", { format: "png" });
    await t.shot(`weight-${dpr}x`);
    const img = await sharp(Buffer.from(data, "base64")).greyscale().raw().toBuffer({ resolveWithObject: true });
    // Tổng mực của một dòng điểm ảnh cắt ngang giữa ô, đổi ra px: chữ L có một nét đứng, icon thanh bên có ba.
    const ink = (box, strokes) => {
      const y = Math.round((box.y + box.h / 2) * dpr);
      let s = 0;
      for (let x = Math.round(box.x * dpr); x < (box.x + box.w) * dpr; x++) s += 255 - img.data[(y * img.info.width + x) * img.info.channels];
      return s / 255 / dpr / strokes;
    };
    const boxes = await t.ev(`[...document.querySelectorAll(".row")].map((r) => [...r.children].map((c) => {
      const b = c.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }))`);
    for (const [k, fs_] of [12, 13, 14, 16].entries()) {
      const stem = ink(boxes[k][0], 1), lines = boxes[k].slice(1).map((b) => ink(b, 3));
      const r = lines.map((l) => +(l / stem).toFixed(3));
      // Cạnh chữ 12px: icon 20px đã có nét gốc 1,25px (không mảnh hơn được), và nét ~1,1px chỉ hiện được theo nấc 1/8px của khử răng cưa.
      const near = fs_ === 12 ? r.slice(1).every((v) => Math.abs(v - 1.1) <= 0.12) : r.every((v) => Math.abs(v - 1.1) <= 0.05);
      ok(Math.abs(stem / fs_ - 0.0845) <= 0.004, `${dpr}x, chữ ${fs_}px: thân chữ / cỡ chữ = ${(stem / fs_).toFixed(4)}`, stem);
      ok(near, `${dpr}x, cạnh chữ ${fs_}px: nét icon ${lines.map((l) => l.toFixed(2)).join(" / ")}px, gấp ${r.join(" / ")} thân chữ`, r);
    }
    const pairs = await t.ev(`[...document.querySelectorAll(".pair")].map((p) => [p.dataset.k,
      ...[p.querySelector("svg"), p.querySelector(".lab")].map((c) => { const b = c.getBoundingClientRect();
        return { x: b.x - 1, y: b.y, w: b.width + 2, h: b.height }; })])`);
    for (const [k, i, l] of pairs) {
      const v = +(ink(i, 3) / ink(l, 1)).toFixed(2);
      ok(v >= (/Speech|Đã xong/.test(k) ? 1 : 0.98) && v <= 1.18,
        `${dpr}x, ${k}: nét icon gấp ${v} thân chữ của nhãn`, v);
    }
    const nav = await t.ev(`(() => { const b = document.querySelector(".nav svg").getBoundingClientRect(); return [b.width, b.height]; })()`);
    ok(nav.join() === "20,20", `${dpr}x: icon điều hướng 20px`, nav);
  }
} finally {
  t.close(); srv.close(); bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
