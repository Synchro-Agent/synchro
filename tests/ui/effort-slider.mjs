// Thanh trượt mức nỗ lực trong menu chọn model, không cần máy chủ Synchro: ModelPicker THẬT đóng gói bằng webpack
// (tests/lib/uibundle.mjs) trong Chrome ẩn, danh sách model do bài kiểm đóng vai.
// - Kéo bằng chuột và ngón tay: núm bám con trỏ, chữ đổi theo, ra ngoài menu vẫn kéo, thả ra mới lưu và chỉ một lần.
// - Bấm rãnh, bấm tên mức, bàn phím; mức bị quản trị viên khóa không chọn được.
// - Mức theo từng hãng và từng model; đổi model giữ mức gần nhất; model không có mức thì nói một dòng.
// - Rê chéo từ tên hãng sang danh sách model của nó: không đổi hãng giữa đường; rê dọc thì đổi ngay.
// - Luôn có mặt: cửa sổ thấp thì danh sách hãng cuộn, thanh vẫn thấy trọn; không tràn, không đè chữ ở mọi khổ.
// Chạy tay: node tests/ui/effort-slider.mjs   SHOTS=<thư mục>: giữ ảnh.   FILM=<tệp mp4>: quay một lần kéo.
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
import { ModelPicker } from "./ui/modelpicker";
import { installA11y } from "./ui/a11y";
import { seedModels } from "./ui/models";
import { getActiveEffort } from "./ui/llm";
import { I18n, loadDict, setPageLang } from "./ui/i18n";
import { usePref } from "./ui/store";
import { setUserScope } from "./ui/userscope";
setUserScope("U1"); installA11y();
window.active = getActiveEffort; window.lang = (l) => loadDict(l).then(() => { document.documentElement.lang = l;
  setPageLang(l); });
// Đếm số lần lưu: bộ nhớ của trình duyệt chỉ được ghi một lần cho mỗi lần thả tay.
window.writes = [];
const set = Storage.prototype.setItem;
Storage.prototype.setItem = function (k, v) { if (/p:effort$/.test(k)) window.writes.push(v); set.call(this, k, v); };
function App() {
  const [model, setModel] = useState("sub-claude/opus");
  const [, setEff] = usePref("effort", "auto");
  window.pref = setEff;
  const [o, setO] = useState({ n: 0, down: false, prefix: undefined });
  window.show = (m, p, x = {}) => { if (p) seedModels(p); setModel(m); setO({ n: o.n + 1, down: false, ...x }); };
  window.pick = setModel;
  return <div className={o.down ? "pj-compose" : "dock"} key={o.n}
    style={{ position: "fixed", right: "max(12px, calc(50% - 384px))", ...(o.down ? { top: 80 } : { bottom: 24 }) }}>
    <I18n /><ModelPicker model={model} setModel={setModel} prefix={o.prefix} /></div>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/projects.css", "ui/styles/efforttrack.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const m = (key, name, efforts) => ({ key, id: key.split("/")[1], name, ...(efforts ? { efforts } : {}) });
const plan = (cli) => ({ cli, models: [], blockedUntil: null, usingApiUntil: null, relogin: false });
const PROVIDERS = [
  { id: "anthropic", name: "Claude", kind: "anthropic", source: "plan", plan: plan("claude"),
    models: [m("sub-claude/opus", "Claude Opus 5.6"), m("sub-claude/haiku", "Claude Haiku 4.5", [])] },
  { id: "openai", name: "ChatGPT", kind: "openai", source: "plan", plan: plan("codex"),
    models: [m("sub-codex/gpt-6.1-sol", "GPT-6.1 Sol", ["low", "medium", "high", "extra", "max", "ultra"]), m("sub-codex/gpt-5.5", "GPT-5.5",
      ["low", "medium", "high", "extra"])] },
  { id: "google", name: "Gemini", kind: "google", source: "api",
    models: [m("google/gemini-4-carbon", "Gemini 4 Carbon"),
    m("google/gemini-helium", "Gemini Helium", ["minimal", "low", "medium", "high", "extra"])] },
  { id: "xai", name: "Grok", kind: "xai", source: "api", models: [m("xai/grok-4.7", "Grok 4.7")] },
  { id: "deepseek", name: "DeepSeek", kind: "deepseek", source: "api",
    models: [m("deepseek/deepseek-flash", "DeepSeek Flash")] },
];
let models = { providers: PROVIDERS, sharedApi: true, default: null, allowed: ["*"], effort: {}, replaced: {} };
const TYPES = { ".js": "text/javascript", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const f = u.pathname.startsWith("/b/") ? path.join(bundle.dir, u.pathname.slice(3)) : path.join("public", u.pathname);
  if (/^\/(b|fonts|logos|brands)\//.test(u.pathname)) {
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "application/octet-stream" });
    return res.end(fs.readFileSync(f));
  }
  if (u.pathname.startsWith("/api/")) {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify(u.pathname === "/api/models" ? models : {}));
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html lang="vi" data-theme="light"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width"><style>${CSS}</style>
    <body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: Number(process.env.CDP_PORT ?? 9680), name: "effort",
  shots: process.env.SHOTS });

const mouse = (type, x, y) => t.P("Input.dispatchMouseEvent",
  { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
const read = () => t.ev(`(() => {
  const q = (s) => document.querySelector(".model-menu:not(.out) " + s),
    box = (e) => { const r = e.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; };
  const et = q(".et"), menu = document.querySelector(".model-menu:not(.out)");
  if (!et) return { none: true, open: !!menu, note: q(".eff-n")?.textContent ?? "" };
  const k = box(q(".et-knob"));
  return { open: true, val: q(".eff-v").textContent,
    names: [...menu.querySelectorAll(".et-names span")].map((e) => e.textContent),
    rail: box(q(".et-rail")), knob: k.x + k.w / 2, et: box(et), menu: box(menu), note: q(".eff-n").textContent,
    cap: q(".eff-cap")?.textContent ?? "", hit: !!q(".eff-cap.hit"),
      locked: menu.querySelectorAll(".et-names .locked").length,
    now: et.getAttribute("aria-valuenow"), max: et.getAttribute("aria-valuemax"),
      text: et.getAttribute("aria-valuetext"),
    role: et.getAttribute("role"), btn: document.querySelector(".model-btn").textContent, writes: window.writes,
    clash: (() => { const b = [...menu.querySelectorAll(".et-names span")].map(box);
      return b.some((x, i) => i && x.x < b[i - 1].r + 2) || b[0].x < box(menu).x + 8
        || b.at(-1).r > box(menu).r - 8; })() };
})()`);
const open = async (model, o = {}) => {
  models = { ...models, effort: o.caps ?? {} };
  await t.ev(`window.pref(${JSON.stringify(o.pref ?? "auto")});
    window.show(${JSON.stringify(model)}, ${JSON.stringify(models)}, ${JSON.stringify(o.view ?? {})})`);
  await sleep(150);
  await t.ev(`window.writes = []; document.querySelector(".model-btn").click()`);
  await t.until(`!!document.querySelector(".model-menu:not(.out) :is(.et,.eff-n)")`, 8000);
  await sleep(450);
  return read();
};
const shut = async () => { await t.ev(`document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))`); await sleep(220); };
const at = (s, i) => s.rail.x + (s.rail.w * i) / (s.names.length - 1);
const mid = (s) => s.rail.y + s.rail.h / 2;

try {
  await t.size(1440, 900);
  await t.P("Page.navigate", { url: base });
  await t.until("window.ready");

  console.log("1. Kéo bằng chuột");
  let s = await open("sub-claude/opus");
  ok(s.names.join() === "Tự động,Thấp,Trung bình,Cao,Cao hơn,Tối đa" && s.val === "Tự động" && s.role === "slider",
    "Claude: Tự động rồi năm mức, đang ở Tự động", s);
  ok(await t.ev(`!document.querySelector(".model-menu .eff-row") && ![...document.querySelectorAll(".model-menu [aria-haspopup]")]
    .some((e) => /nỗ lực/.test(e.textContent))`), "không còn hàng mũi tên mở menu con");
  const y = mid(s);
  await t.hover(at(s, 0), y); await mouse("mousePressed", at(s, 0), y);
  const off = [], seen = new Set();
  for (let i = 1; i <= 40; i++) {
    const x = at(s, 0) + (s.rail.w * 0.72 * i) / 40;
    // Con trỏ đi chéo lên trên, ra khỏi thanh rồi ra khỏi menu.
    await mouse("mouseMoved", x, y - i * 14);
    const n = await read();
    off.push(Math.abs(n.knob - x)); seen.add(n.val);
  }
  let n = await read();
  ok(Math.max(...off) <= 7, `núm bám con trỏ (lệch nhiều nhất ${Math.max(...off).toFixed(1)}px)`, off);
  ok(["Thấp", "Trung bình", "Cao"].every((v) => seen.has(v)), "chữ giá trị đổi trong lúc kéo", [...seen]);
  ok(n.writes.length === 0 && n.open, "chưa thả thì chưa lưu, menu vẫn mở dù con trỏ ở ngoài", n.writes);
  await mouse("mouseReleased", at(s, 0) + s.rail.w * 0.72, y - 560); await sleep(500);
  n = await read();
  ok(n.open && n.val === "Cao hơn" && n.writes.length === 1 && Math.abs(n.knob - at(n, 4)) < 1.5,
    "thả ngoài menu: menu còn mở, núm về đúng nấc, lưu một lần", n);
  ok(/Cao hơn/.test(n.btn) && await t.ev(`window.active()`) === "extra", "nút model và lượt gửi dùng mức mới", n.btn);
  // Kéo đi rồi về đúng chỗ cũ: không lưu lại, núm không kẹt giữa chừng.
  await mouse("mousePressed", at(n, 4), y); await mouse("mouseMoved", at(n, 2) + 9, y); await mouse("mouseMoved",
    at(n, 4) - 12, y);
  await mouse("mouseReleased", at(n, 4) - 12, y); await sleep(500);
  n = await read();
  ok(n.writes.length === 1 && Math.abs(n.knob - at(n,
    4)) < 1.5, "kéo rồi trả về chỗ cũ: không lưu lại, núm về đúng nấc", n);

  console.log("2. Bấm và bàn phím");
  await t.click(at(n, 2) + 6, y); await sleep(350); n = await read();
  ok(n.val === "Trung bình" && n.writes.length === 2, "bấm lên rãnh: tới nấc gần nhất", n);
  const nm = await t.ev(`(() => { const r = [...document.querySelectorAll(".et-names span")].at(-1).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  await t.click(...nm); await sleep(350); n = await read();
  ok(n.val === "Tối đa", "bấm lên tên mức", n);
  await t.key("ArrowLeft"); n = await read(); ok(n.val === "Cao hơn"
    && /^Cao hơn\. /.test(n.text), "mũi tên trái, đọc tên mức", n);
  await t.key("Home"); n = await read(); ok(n.val === "Tự động" && n.now === "0", "Home về Tự động", n);
  await t.key("End"); n = await read(); ok(n.val === "Tối đa" && n.open, "End tới mức cao nhất", n);
  await t.key("ArrowUp"); await sleep(60);
  ok(await t.ev(`document.activeElement.matches(".mprov")`), "mũi tên lên rời thanh, sang mục hãng ngay trên",
    await t.ev(`document.activeElement.outerHTML.slice(0, 200)`));
  await t.key("ArrowDown"); await sleep(60);
  ok(await t.ev(`document.activeElement.matches(".et")`), "mũi tên xuống quay lại thanh");
  await shut();

  console.log("3. Mức theo hãng và model");
  for (const [k, want] of [["sub-codex/gpt-5.5", "Tự động,Thấp,Trung bình,Cao,Cao hơn"],
    ["google/gemini-4-carbon", "Tự động,Thấp,Trung bình,Cao"],
    ["google/gemini-helium", "Tự động,Tối thiểu,Thấp,Trung bình,Cao,Cao hơn"],
      ["xai/grok-4.7", "Tự động,Thấp,Trung bình,Cao,Cao hơn"],
      ["sub-codex/gpt-6.1-sol", "Tự động,Thấp,Trung bình,Cao,Cao hơn,Tối đa,Ultra"],
    ["deepseek/deepseek-flash", "Tự động,Thấp,Cao,Tối đa"], ["auto", "Tự động,Thấp,Trung bình,Cao,Tối đa"]]) {
    s = await open(k); ok(s.names?.join() === want, `${k}: ${want}`, s); await shut();
  }
  s = await open("sub-claude/haiku");
  ok(s.none && s.open && s.note === "Model này không có mức nỗ lực để chọn."
    && !/Tự động/.test(await t.ev(`document.querySelector(".model-btn").textContent`)),
    "model không có mức: một dòng, nút không ghi mức", s);
  await shut();
  s = await open("google/gemini-4-carbon", { pref: "max" });
  ok(s.val === "Cao", "đang Tối đa, sang Gemini: dùng mức gần nhất (Cao)", s);
  await t.ev(`window.pick("sub-claude/opus")`); await sleep(300); s = await read();
  ok(s.val === "Tối đa" && s.writes.length === 0, "quay lại Claude: mức cũ trở lại", s);
  await shut();

  s = await open("sub-codex/gpt-6.1-sol", { pref: "ultra" });
  ok(s.val === "Ultra" && /tốn hạn mức hơn hẳn/.test(s.note), "Ultra: nói rõ tốn hạn mức hơn hẳn", s);
  await shut();
  s = await open("sub-codex/gpt-6.1-sol", { pref: "max" });
  ok(s.val === "Tối đa" && !/nhất/.test(s.note), "model có Ultra: Tối đa không nhận là mức tốn nhất", s);
  await shut();
  for (const k of ["sub-claude/opus", "auto"]) {
    s = await open(k, { pref: "ultra" });
    ok(s.val === "Tối đa" && await t.ev("window.active()") === "max", `đang ở Ultra, sang ${k}: chạy ở Tối đa`, s);
    await shut();
  }
  s = await open("sub-codex/gpt-6.1-sol", { caps: { "*": "max" }, pref: "ultra" });
  ok(s.val === "Tối đa" && s.locked === 1, "quản trị viên giới hạn Tối đa: Ultra bị khóa", s);
  await shut();

  console.log("4. Quản trị viên khóa");
  s = await open("sub-claude/opus", { caps: { "*": "high" }, pref: "low" });
  ok(s.locked === 2 && /tối đa ở mức Cao/.test(s.cap) && s.max === "3", "hai mức trên bị khóa, có một dòng lý do", s);
  await t.click(at(s, 5), mid(s)); await sleep(400); n = await read();
  ok(n.val === "Thấp" && n.writes.length === 0 && n.hit, "bấm mức bị khóa: giữ nguyên, dòng lý do nổi lên", n);
  await mouse("mousePressed", at(s, 1), mid(s)); await mouse("mouseMoved", at(s, 3), mid(s));
    await mouse("mouseMoved", at(s, 5), mid(s));
  n = await read(); ok(n.knob < at(s, 3) + 20, "kéo quá mức được phép: núm dừng lại", n);
  await mouse("mouseReleased", at(s, 5), mid(s)); await sleep(450); n = await read();
  ok(n.val === "Cao" && n.writes.length === 1, "thả: ở mức cao nhất được phép", n);
  await shut();

  console.log("5. Ngón tay trên điện thoại");
  await t.size(390, 844, true); await t.P("Emulation.setTouchEmulationEnabled", { enabled: true });
  s = await open("sub-claude/opus");
  ok(s.et.h >= 44 && s.menu.x >= 8 && s.menu.r <= 382, "vùng chạm cao ít nhất 44px, menu nằm trong màn hình", s);
  const touch = (type, x, yy) => t.P("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? []
    : [{ x, y: yy }] });
  const top0 = await t.ev(`scrollY + document.querySelector(".mm-list").scrollTop`);
  await touch("touchStart", at(s, 0), mid(s));
  for (let i = 1; i <= 20; i++) await touch("touchMove", at(s, 0) + (s.rail.w * 0.61 * i) / 20, mid(s) - i * 8);
  n = await read(); ok(n.val === "Cao" && n.writes.length === 0, "kéo bằng ngón tay, tay trượt lên vẫn kéo", n);
  await touch("touchEnd"); await sleep(450); n = await read();
  ok(n.val === "Cao" && n.writes.length === 1 && n.open
    && await t.ev(`scrollY + document.querySelector(".mm-list").scrollTop`) === top0,
    "thả: lưu một lần, menu không đóng, không cuộn", n);
  await shut();
  await t.P("Emulation.setTouchEmulationEnabled", { enabled: false });

  console.log("6. Mọi khổ cửa sổ, hai chủ đề, hai ngôn ngữ");
  for (const lang of ["vi", "en"]) {
    await t.ev(`window.lang(${JSON.stringify(lang)})`);
    for (const [w, h] of [[1440, 900], [1024, 768], [390, 844], [360, 740], [1440, 380], [844, 390]]) {
      await t.size(w, h, w < 500);
      for (const [k, o] of [["google/gemini-helium", { pref: "extra" }],
        ["sub-codex/gpt-6.1-sol", { pref: "ultra" }], ["sub-claude/opus",
        { caps: { "*": "high" }, pref: "high" }],
        ["auto", { view: { down: true } }]]) {
        s = await open(k, o);
        ok(!s.none && !s.clash && s.et.y >= 0 && s.menu.y >= 4 && s.menu.b <= h - 4 && s.et.b <= s.menu.b,
          `${lang} ${w}x${h} ${k}: thanh thấy trọn, tên mức không đè nhau`, s);
        if (process.env.SHOTS) {
          for (const th of ["light", "dark"]) { await t.theme(th); await sleep(150);
            await t.shot(`${lang}-${w}x${h}-${k.split("/").pop()}-${th}`); }
          await t.theme("light");
        }
        await shut();
      }
    }
  }
  await t.ev(`window.lang("vi")`);
  await t.size(1440, 380);
  s = await open("sub-claude/opus");
  ok(await t.ev(`(() => { const l = document.querySelector(".mm-list"); return l.scrollHeight > l.clientHeight + 4; })()`), "cửa sổ thấp: danh sách hãng cuộn");
  await shut();

  console.log("7. Rê chéo sang danh sách model");
  const SUB = `document.querySelector(".model-sub:not(.out)")`;
  const many = Array.from({ length: 12 }, (_, i) => m(`sub-claude/x${i}`, `Model thử ${i + 1}`));
  const spot = (e, fx = 0.5, fy = 0.5) => t.ev(`(() => { const r = ${e}.getBoundingClientRect();
    return [r.x + r.width * ${fx}, r.y + r.height * ${fy}]; })()`);
  const prov = (i) => `document.querySelectorAll(".mprov")[${i}]`;
  const shown = () => t.ev(`[...document.querySelectorAll(".mprov")].findIndex((e) => e.ariaExpanded === "true")`);
  const glide = async (a, b, ms, each) => {
    const n = Math.max(2, Math.round(ms / 16));
    for (let i = 1; i <= n; i++) {
      await t.hover(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n);
      await sleep(12); await each?.();
    }
  };
  for (const [w, side] of [[1440, "phải"], [1100, "trái"]]) {
    await t.size(w, 900);
    models = { ...models, providers: [{ ...PROVIDERS[0], models: many }, ...PROVIDERS.slice(1)] };
    for (const ms of [120, 450, 1100]) {
      await t.hover(5, 5);
      await open("auto");
      const from = await spot(prov(0), side === "phải" ? 0.25 : 0.75);
      await t.hover(...from); await sleep(300);
      if (await t.ev(`!!${SUB}?.querySelector(".mall")`)) {
        await t.ev(`${SUB}.querySelector(".mall").click()`); await sleep(300);
      }
      const r = await t.ev(`(() => { const r = ${SUB}.getBoundingClientRect();
        return [r.left, r.right, r.bottom]; })()`);
      const to = [side === "phải" ? r[0] + 30 : r[1] - 30, Math.min(r[2] - 30, from[1] + 170)], saw = new Set();
      await glide(from, to, ms, async () => saw.add(await shown()));
      await sleep(350); saw.add(await shown());
      ok([...saw].join() === "0" && await t.ev(`!!document.elementFromPoint(${to}).closest(".model-sub")`),
        `danh sách bên ${side}, đi trong ${ms}ms: vẫn là hãng đã chỉ`, [...saw]);
      await shut();
    }
  }
  await open("auto");
  const top = await spot(prov(0)), low = await spot(prov(4)), late = [];
  await t.hover(...top); await sleep(250);
  // Tay người không đi thẳng tuyệt đối: lệch vài điểm về phía danh sách model mà vẫn phải đổi ngay.
  await glide(top, [low[0] + 8, low[1]], 500, async () => {
    const on = await t.ev(`[...document.querySelectorAll(".mprov")].findIndex((e) => e.matches(":hover"))`);
    if (on >= 0 && on !== await shown()) late.push(on);
  });
  ok(!late.length && await shown() === 4, "rê dọc: dòng nào dưới con trỏ thì danh sách của dòng đó hiện ngay", late);
  await glide([low[0] + 8, low[1]], top, 300);
  await glide(top, [top[0] + 40, top[1] + 40], 60); await sleep(400);
  ok(await shown() === 1, "đi chéo rồi dừng ở hãng khác: đổi sang hãng đó", await shown());
  await shut();
  // Cửa sổ thấp, tay đi vòng cung: lúc đầu hướng quá mép danh sách rồi mới vòng vào.
  await t.size(1440, 480);
  for (const [i, fy] of [[0, 0.92], [1, 0.92], [2, 0.08]]) {
    await t.hover(5, 5); await open("auto");
    const a = await spot(prov(i), 0.4); await t.hover(...a); await sleep(300);
    const b = await spot(SUB, 0.1, fy), saw = new Set();
    for (let k = 1; k <= 24; k++) {
      const q = k / 24, e = q * q * (3 - 2 * q), bow = Math.sin(q * Math.PI) * (fy > 0.5 ? 10 : -10);
      await t.hover(a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e + bow);
      await sleep(12); saw.add(await shown());
    }
    await sleep(300); saw.add(await shown());
    ok([...saw].join() === String(i), `cửa sổ thấp, đường cong từ hãng ${i + 1}: không đổi hãng`, [...saw]);
    await shut();
  }
  // Chạm trên máy tính bảng: không có con trỏ lướt qua, mỗi lần chạm đổi hãng ngay.
  await t.size(1024, 768, true); await t.P("Emulation.setTouchEmulationEnabled", { enabled: true });
  await open("auto");
  for (const i of [0, 3, 1]) {
    const [x, y] = await spot(prov(i));
    await t.P("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await t.P("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(120);
    ok(await shown() === i, `chạm hãng ${i + 1}: danh sách của nó hiện`, await shown());
  }
  await shut(); await t.P("Emulation.setTouchEmulationEnabled", { enabled: false });
  // Bàn phím sau khi chuột đã lướt qua: hướng đi cũ của chuột không giữ lại lựa chọn.
  await t.size(1440, 900); await open("auto");
  await t.ev(`${prov(2)}.focus()`); await t.key(" ", "Space", 32); await sleep(120);
  ok(await shown() === 2, "phím cách trên tên hãng: danh sách của nó hiện", await shown());
  await shut();
  ok(!t.logs.length, "không có lỗi trong trang", t.logs);
} finally {
  t.close(); srv.close(); bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
