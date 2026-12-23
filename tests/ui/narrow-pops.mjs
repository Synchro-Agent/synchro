// Bảng nổi và ô soạn ở khung hẹp, không cần máy chủ Synchro: trang chat THẬT (ui/home.tsx) và trình soạn lời đọc THẬT
// (ui/speech/tts.tsx) đóng gói bằng webpack (tests/lib/uibundle.mjs) trong Chrome ẩn, API do bài kiểm đóng vai.
// - Bàn trộn ngữ cảnh: đứng trên ô soạn tin, trong màn hình, không che thanh trên; cả khi ô có nhiều dòng,
//   có tin chờ gửi.
// - Bộ chọn model: lần bấm đầu vào một hãng đã thấy danh sách; tệp về chậm thì thấy dòng đang tải ngay cạnh hãng.
// - Hội thoại ở Đọc văn bản: mỗi lời thoại chỉ cao bằng chữ của nó, ô một giọng vẫn cao.
// Chạy tay: node tests/ui/narrow-pops.mjs   SHOTS=<thư mục>: giữ ảnh.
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
import { createRoot } from "react-dom/client";
import Home from "./ui/home";
import { TTS } from "./ui/speech/tts";
import { useChatStore } from "./ui/chatstore.client";
import { keepDraft } from "./ui/formdraft";
import { setUserScope } from "./ui/userscope";
import { FULL_PERMS } from "./shared/catalog";
window.store = useChatStore;
const boot = window.BOOT, sub = new URL(location.href).searchParams.get("tts");
boot.user.perms = FULL_PERMS;
if (sub) {
  setUserScope("U1");
  keepDraft("tts", { text: "Xin chào", speakers: [], lines: [{ id: 1, sp: 0, text: "Ê, cậu nghe tin gì chưa?" },
    { id: 2, sp: 1, text: "Tin gì thế? ".repeat(24) }] });
}
const nop = () => {};
createRoot(document.getElementById("app")).render(sub
  ? <div className="app"><main className="main"><div className="sp"><TTS say={nop} sub={sub} setSub={nop} go={nop}
      draft="" auto={0} voice={null} setVoice={nop} admin /></div></main></div>
  : <Home boot={boot} />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/backdrop/backdrop.css", "ui/styles/toprow.css", "ui/styles/efforttrack.css",
  "ui/styles/speech.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const IDS = { anthropic: ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5"],
  openai: ["gpt-6.3-sol", "gpt-6.3-astra", "gpt-6-luna"], google: ["gemini-4-pro", "gemini-4-flash"] };
const providers = [["anthropic", "Claude"], ["openai", "ChatGPT"], ["google", "Gemini"]].map(([id, name]) => ({
  id, name, kind: id, source: "plan", plan: { cli: id === "google" ? "agy" : "claude" },
  models: IDS[id].map((m) => ({ key: `${id}/${m}`, id: m, name: m })) }));
const models = { providers, allowed: ["*"], default: null };
const BOOT = { user: { id: "U1", email: "an@synchro.test", name: "An", isAdmin: true, role: "admin",
  profile: { fullName: "An", callName: "An", work: "", instructions: "" } }, providers: [], signupOpen: false,
  speechReady: true, plansOnly: false, turnstile: null,
  support: null, models, caps: null, studios: null, inboxCount: 0, codePrefs: null };
const blocks = [["system", "static", 7200], ["skills", "static", 9200], ["history", "history", 112],
  ["artifacts", "dynamic", 286]].map(([key, tier, tokens]) => ({ key, tier, tokens }));
const voice = (id, name) => ({ id, name, desc: "", lang: "Tiếng Việt", langCode: "vi", preview: null, mine: true });
const PLAN = { connected: true, features: { tts: true, dialogue: true }, formats: [], tier: "x", tierName: "",
  credits: { used: 0, limit: 10000 }, tts: [{ id: "eleven_v3", name: "Eleven v3", desc: "", max: 5000, langs: [] }] };
const API = { "/api/llm": { blocks, total: 16798, dropped: 0 }, "/api/models": models,
  "/api/auth/me": BOOT, "/api/speech/plan": PLAN, "/api/speech/items": { items: [] },
  "/api/speech/voices": { voices: [voice("a", "Rachel"), voice("b", "Minh")] } };
let slow = 0;
const server = http.createServer(async (q, r) => {
  const { pathname } = new URL(q.url, "http://x");
  const file = pathname.startsWith("/b/") ? path.join(bundle.dir, path.basename(pathname))
    : /^\/fonts\/[\w.-]+$/.test(pathname) ? path.join("public", pathname) : null;
  if (file && fs.existsSync(file)) {
    if (slow && /^c-/.test(path.basename(file))) await sleep(slow);
    r.writeHead(200, { "content-type": file.endsWith(".js") ? "text/javascript" : "font/woff2",
      "cache-control": "no-store" });
    return r.end(fs.readFileSync(file));
  }
  if (pathname.startsWith("/api/")) {
    r.writeHead(200, { "content-type": "application/json" });
    return r.end(JSON.stringify(API[pathname] ?? {}));
  }
  r.writeHead(pathname === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  r.end(pathname !== "/" ? "" : `<!doctype html><html lang="vi" data-theme="light"><head>
<meta name="viewport" content="width=device-width"><style>${CSS}</style></head><body><div id="app"></div>
<script>window.BOOT=${JSON.stringify(BOOT)}</script><script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9700 + (process.pid % 90)),
  name: `narrowpops-${process.pid}`, shots: process.env.SHOTS });

const rect = (sel) => t.ev(`(() => {
  const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.offsetWidth);
  if (!e) return null;
  const b = e.getBoundingClientRect();
  return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom };
})()`);
const wait = async (expr, what, ms = 15000) => {
  if (!(await t.until(expr, ms))) throw new Error(`chờ mãi không thấy ${what}: ${t.logs.slice(0, 2).join(" | ")}`);
};
let n = 0;
const open = async (q, w, h, theme = "light") => {
  await t.size(w, h, w < 700);
  await t.P("Page.navigate", { url: `${B}/?${q}&n=${n++}` });
  await wait("window.ready && !!document.querySelector('textarea')", "trang");
  await t.theme(theme);
};
// Mở đoạn chat có sẵn từ thanh bên. queue: thêm một tin chờ gửi (nằm trong khối soạn tin, trên ô soạn).
const openChat = async (w, h, theme) => {
  await open("chat", w, h, theme);
  await sleep(1200);
  await t.ev(`(() => { const at = Date.now(); store.getState().setChats([{ id: 5, title: "Kế hoạch tuần", msgs: [
    { role: "user", text: "Lập kế hoạch tuần", time: at },
    { role: "ai", text: "Đây là kế hoạch.", time: at }] }]); })()`);
  await wait(`!!document.querySelector(".sidebar .chat-item .ct-t")`, "đoạn chat ở thanh bên");
  await t.ev(`document.querySelector(".sidebar .chat-item .ct-t").closest("button").click()`);
  await wait(`(document.querySelector(".cx-pill")?.textContent.trim() ?? "…") !== "…"`, "bàn trộn");
  await sleep(500);
};
const press = async (sel, how = "mouse") => {
  if (how === "key") {
    await t.ev(`document.querySelector(${JSON.stringify(sel)}).focus()`);
    const k = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
    await t.P("Input.dispatchKeyEvent", { type: "keyDown", ...k, text: "\r" });
    return t.P("Input.dispatchKeyEvent", { type: "keyUp", ...k });
  }
  const r = await rect(sel), x = r.x + Math.min(40, r.w / 2), y = r.y + r.h / 2;
  if (how !== "touch") return t.click(x, y);
  await t.P("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  return t.P("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};

const mixer = async (what) => {
  await press(".cx-pill");
  await wait(`!!document.querySelector(".cx-pop .cx-row")`, "bảng bàn trộn", 4000);
  await sleep(350);
  const [pop, box, bar, W, H] = [await rect(".cx-pop"), await rect(".composer"), await rect(".topbar"),
    await t.ev("innerWidth"), await t.ev("innerHeight")];
  ok(pop.b <= box.y && box.y - pop.b <= 60, `${what}: bảng đứng ngay trên ô soạn tin`, { pop, box });
  ok(pop.x >= 0 && pop.r <= W && pop.y >= (bar?.b ?? 0) && pop.b <= H,
    `${what}: trọn trong màn hình, không che thanh trên`, { pop, bar, W });
  return pop;
};
const PANEL = `[...document.querySelectorAll(".msub-models")].find((e) => !e.classList.contains("out"))`;
const panel = () => t.ev(`(() => {
  const p = ${PANEL}, n = Math.round;
  if (!p) return null;
  const b = p.getBoundingClientRect(), v = document.querySelectorAll(".mprov")[1].getBoundingClientRect();
  return { rows: p.querySelectorAll(".msub-scroll .menu-item").length, load: !!p.querySelector(".mload"),
    y: n(b.y), b: n(b.bottom), x: n(b.x), r: n(b.right), row: [n(v.y), n(v.bottom)], W: innerWidth, H: innerHeight };
})()`);
const fits = (p) => p.x >= 0 && p.r <= p.W && p.y >= 0 && p.b <= p.H;

try {
  console.log("Bàn trộn ngữ cảnh");
  for (const [w, h] of [[390, 844], [620, 844], [900, 700], [1440, 900]]) {
    for (const theme of ["light", "dark"]) {
      await openChat(w, h, theme);
      await mixer(`${w}px ${theme}`);
      await t.shot(`mixer-${w}-${theme}`);
    }
    // Ô soạn tin cao lên vì gõ nhiều dòng: bảng đi theo, không che chữ đang gõ.
    await t.key("Escape", "Escape", 27);
    await t.ev(`document.querySelector(".dock textarea").focus()`);
    await t.type("dòng một\ndòng hai\ndòng ba\ndòng bốn");
    await sleep(300);
    await mixer(`${w}px, ô bốn dòng`);
    if (w === 390) await t.shot("mixer-390-lines");
  }
  // Cột chat hẹp trong cửa sổ rộng, như khi mở khung artifact.
  await openChat(1440, 900, "light");
  await t.ev(`document.querySelector(".main").style.cssText = "flex:none;width:460px;position:relative"; 1`);
  await sleep(400);
  const box = await rect(".composer"), pop = await mixer("cột chat 460px");
  ok(pop.x >= box.x - 1 && pop.r <= box.r + 1, "cột chat 460px: bảng không rộng hơn ô soạn tin", { pop, box });
  await t.shot("mixer-column");
  await openChat(390, 844, "light");
  await t.ev(`(() => { const s = store.getState(); s.setRunning(new Set([5]));
    s.setQueued([{ id: 1, chat: 5, mode: "later", text: "Thêm phần ngân sách" }]); })()`);
  await sleep(500);
  const chip = await rect(".dock .wl-queue");
  ok(!!chip, "390px: có tin chờ gửi trên ô soạn tin", chip);
  await press(".cx-pill");
  await sleep(500);
  const pq = await rect(".cx-pop"), bq = await rect(".composer");
  ok(pq && pq.b <= bq.y, "390px, có tin chờ gửi: bảng không che ô soạn tin", { pq, bq });
  await t.shot("mixer-390-queue");

  console.log("Bộ chọn model");
  const ways = [0, 4000].flatMap((late) => ["mouse", "key", "touch"].map((how) => [late, how]));
  for (const [w, h] of [[1440, 900], [390, 844]]) for (const [late, how] of ways) {
    if (how === "touch" && w > 700) continue;
    const what = `${w}px, ${how}${late ? ", tệp về chậm" : ""}`;
    slow = 0;
    await t.P("Emulation.setTouchEmulationEnabled", { enabled: how === "touch", maxTouchPoints: 1 });
    await open("pick", w, h);
    await sleep(900);
    slow = late;
    await press(".model-btn", how);
    await wait(`document.querySelectorAll(".mprov").length === 3`, "các hãng", 4000);
    await sleep(late ? 200 : 700);
    await press(".mprov ~ .mprov", how);
    // Chỉ chờ, không bấm thêm. Máy bận vẽ chậm nên không đo sau một khoảng cố định.
    await wait(`!!${PANEL}?.querySelector("${late ? ".mload" : ".msub-scroll .menu-item"}")`,
      `${what}: bảng của hãng`, 3500);
    const a = await panel();
    if (late) {
      ok(a?.load && a.rows === 0 && fits(a), `${what}: bấm lần đầu thấy dòng đang tải`, a);
      ok(a && a.y < a.row[1] && a.b > a.row[0], `${what}: dòng đang tải ngang hàng với tên hãng`, a);
      if (how === "mouse") await t.shot(`models-${w}-loading`);
      await wait(`${PANEL}?.querySelectorAll(".msub-scroll .menu-item").length === 3`, "danh sách khi tệp về", 12000);
    }
    // Bảng phóng to dần khi mở: đo khi hoạt ảnh của nó đã xong, không đo giữa chừng.
    await wait(`${PANEL}?.getAnimations().every((x) => x.playState === "finished")`, `${what}: bảng mở xong`, 3000);
    await sleep(late ? 300 : 0);
    const b = await panel();
    ok(b?.rows === 3 && !b.load && fits(b), `${what}: có đủ model, không phải bấm lần hai`, b);
    await sleep(400);
    const c = await panel();
    ok(b.y === c.y && b.x === c.x && b.b === c.b, `${what}: danh sách đứng yên đúng chỗ`, [b, c]);
    if (how === "mouse" && !late) await t.shot(`models-${w}`);
  }
  slow = 0;
  await t.P("Emulation.setTouchEmulationEnabled", { enabled: false });

  console.log("Đọc văn bản");
  for (const w of [390, 620, 900, 1440]) for (const theme of ["light", "dark"]) {
    await open("tts=dialogue", w, 844, theme);
    await wait(`document.querySelectorAll(".sp-dline").length === 2`, "các lời thoại");
    await sleep(500);
    const [one, long] = await t.ev(`[...document.querySelectorAll(".sp-dline")].map((e) => {
      const a = e.querySelector("textarea");
      return { h: e.offsetHeight, ta: a.offsetHeight, cut: a.scrollHeight - a.clientHeight }; })`);
    ok(one.h <= (w <= 600 ? 90 : 50) && one.ta < 40, `${w}px ${theme}: lời thoại một dòng thấp`, one);
    ok(long.ta > one.ta && long.cut <= 1, `${w}px ${theme}: lời dài cao theo chữ`, long);
    await t.shot(`tts-${w}-${theme}`);
    await open("tts=single", w, 844, theme);
    const single = await rect(".sp-editor>textarea");
    ok(single?.h >= 260, `${w}px ${theme}: ô một giọng vẫn cao`, single);
  }
  if (t.logs.length) console.log("Lỗi trong trang:", t.logs.join(" | ").slice(0, 600));
} catch (e) {
  fail++;
  console.log("  ✗", e.message);
  await t.shot("error");
} finally {
  t.close();
  server.close();
  bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
