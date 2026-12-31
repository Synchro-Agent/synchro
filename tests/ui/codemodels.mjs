// Bộ chọn model ở Synchro Code (không gian Levitate, /code): mỗi hãng là agent viết code của hãng (Claude Code, Codex,
// Antigravity, Grok Build) khi tài khoản dùng được, không thì model thường của hãng kèm một dòng ghi chú (gói Free
// không có Claude Code, chưa đăng nhập gói, hãng không có model riêng cho code); nhóm có agent / model code đứng trước.
// Bộ chọn của chat không đổi. Trên mock, /api/models được thay bằng hai
// tài khoản giống thật (trả phí: đủ bốn gói; miễn phí: gói Claude Free, chỉ đăng nhập Gemini) như máy chủ tính; chụp
// giao diện sáng / tối, tiếng Việt / tiếng Anh. Cuối bài chạy một lượt Code thật trên CLI giả lập mà gói từ chối vì
// không gồm Claude Code: lượt chạy bằng model thường, báo một lần, lựa chọn model của người dùng (cũng là của chat)
// giữ nguyên. Ảnh ở CODE_SHOTS (mặc định thư mục tạm).
// Chạy tay: node tests/ui/codemodels.mjs (mock ở cổng 3200, CLI giả lập ở cổng 4010; SYNCHRO_URL / MOCK_URL để đổi).
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { loadTs } from "../lib/ts.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200", M = process.env.MOCK_URL ?? "http://127.0.0.1:4010";
const { "shared/codemodels": CM } = await loadTs(["shared/codemodels"]);
const SCR = process.env.CODE_SHOTS ? process.env.CODE_SHOTS.replace(/\/?$/, "/")
  : `${os.tmpdir()}/synchro-ui/codemodels/`;
mkdirSync(SCR, { recursive: true });
const PROF = `${os.tmpdir()}/synchro-ui/chrome-prof-codemodels`;
rmSync(PROF, { recursive: true, force: true });

let cookie = "";
const login = await fetch(B + "/api/auth/login", {
  method: "POST", headers: { "content-type": "application/json", origin: B },
  body: JSON.stringify({ email: "admin@synchro.test", password: "synchro-mock-123" }),
});
for (const c of login.headers.getSetCookie?.() ?? []) if (c.startsWith("synchro_session=")) cookie = c.split(";")[0];
if (!cookie) throw new Error("login failed");
const api = (method, p, body) => fetch(B + p, { method,
  headers: { "content-type": "application/json", origin: B, cookie },
  body: body === undefined ? undefined : JSON.stringify(body),
}).then(async (r) => ({ s: r.status, j: await r.json().catch(() => null) }));
const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const chromeBin = process.env.CHROME_PATH ?? (process.platform === "darwin" ? MAC_CHROME : "google-chrome");
const CDP = process.env.CDP_PORT ?? "9397";
const chrome = spawn(chromeBin, ["--headless=new", "--mute-audio", `--remote-debugging-port=${CDP}`, `--user-data-dir=${PROF}`,
  "--window-size=1440,900", "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver;
for (let i = 0; i < 300 && !ver; i++) {
  await sleep(200);
  // Chrome chưa mở xong cổng gỡ lỗi thì lần hỏi này lỗi: chờ rồi hỏi lại.
  ver = await fetch(`http://127.0.0.1:${CDP}/json/version`).then((r) => r.json()).catch(() => null);
}
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let seq = 0; const waits = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (!m.id || !waits.has(m.id)) return;
  const [ok, no] = waits.get(m.id); waits.delete(m.id);
  m.error ? no(new Error(JSON.stringify(m.error))) : ok(m.result);
});
const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
  const id = ++seq; waits.set(id, [ok, no]); ws.send(JSON.stringify({ id, method, params, sessionId }));
});
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId: S } = await send("Target.attachToTarget", { targetId, flatten: true });
const P = (method, params) => send(method, params, S);
await P("Runtime.enable"); await P("Page.enable");
await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
const ev = async (expr) => {
  const r = await P("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const until = async (expr, ms = 30000, what = expr) => {
  const t = Date.now();
  // Trang đang tải lại thì biểu thức lỗi: coi như chưa đạt và hỏi lại tới hết hạn.
  while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return; await sleep(200); }
  throw new Error("timeout: " + what);
};
const at = async (expr, what) => {
  const r = await ev(`(() => { const el = ${expr}; if (!el) return null; const b = el.getBoundingClientRect();
    return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  if (!r) throw new Error("not found: " + what);
  return r;
};
const click = async (expr, what) => {
  const [x, y] = await at(expr, what);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await P("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
};
const hover = async (expr, what) => {
  const [x, y] = await at(expr, what);
  await P("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
};
const results = [];
const ok = (c, n, x = "") => { results.push(c); console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 500)); };
const shot = async (n) => {
  const { data } = await P("Page.captureScreenshot", { format: "png" });
  writeFileSync(`${SCR}${n}.png`, Buffer.from(data, "base64"));
};

// Hai tài khoản như máy chủ tính (server/codemodels.ts withCode): code là cách nhóm chạy ở Synchro Code.
const OLD = Date.now() - 60 * 86_400_000;
const ms = (prov, rows) => rows.map(([id, name]) => ({ key: `${prov}/${id}`, id, name, since: OLD }));
const plan = (cli) => ({ cli, models: [], blockedUntil: null, usingApiUntil: null, relogin: false });
const CLAUDE_PLAN = ms("sub-claude", [["fable", "Claude Fable 5.2"], ["opus", "Claude Opus 5.5"],
  ["sonnet", "Claude Sonnet 5.5"], ["haiku", "Claude Haiku 5.5"]]);
const CLAUDE_API = ms("anthropic", [["claude-fable-5-2", "Claude Fable 5.2"], ["claude-opus-5-5", "Claude Opus 5.5"],
  ["claude-sonnet-5-5", "Claude Sonnet 5.5"], ["claude-haiku-5-5", "Claude Haiku 5.5"],
  ["claude-opus-5", "Claude Opus 5"]]);
const CODEX = ms("sub-codex", [["gpt-6.2-sol", "GPT-6.2 Sol"], ["gpt-6.2-astra", "GPT-6.2 Astra"],
  ["gpt-6.1-sol", "GPT-6.1 Sol"], ["gpt-6.1-terra", "GPT-6.1 Terra"], ["gpt-6-luna", "GPT-6 Luna"]]);
const OPENAI_API = ms("openai", [["gpt-6.2-sol", "GPT-6.2 Sol"], ["gpt-6.2-astra", "GPT-6.2 Astra"],
  ["gpt-6-luna", "GPT-6 Luna"], ["gpt-6.5-codex", "GPT-6.5 Codex"], ["gpt-6.5-codex-mini", "GPT-6.5 Codex Mini"]]);
const AGY = ms("sub-agy", [["gemini-4-hydrogen", "Gemini 4 Hydrogen"], ["gemini-4-neon", "Gemini 4 Neon"],
  ["gemini-4-carbon", "Gemini 4 Carbon"], ["gemini-3.8-flash", "Gemini 3.8 Flash"]]);
const AGY_FREE = ms("sub-agy", [["gemini-4-hydrogen", "Gemini 4 Hydrogen"], ["gemini-3.8-flash", "Gemini 3.8 Flash"]]);
const GROK = ms("sub-grok", [["grok-4.7", "Grok 4.7"], ["grok-4.7-fast", "Grok 4.7 Fast"]]);
const XAI = ms("xai", [["grok-4.7", "Grok 4.7"], ["grok-4.7-fast", "Grok 4.7 Fast"]]);
const DS = ms("deepseek", [["deepseek-flash", "DeepSeek Flash"], ["deepseek-chat", "DeepSeek Chat"],
  ["deepseek-v4-pro", "DeepSeek V4 Pro"]]);
// Cách nhóm chạy ở Code tính bằng đúng luật của máy chủ (shared/codemodels.ts codeInfo), từ điều máy chủ biết.
const facts = (o = {}) => ({ installed: true, blocked: [], api: [], ...o });
const grp = (p, f) => ({ ...p, code: CM.codeInfo(p, f) });
const CLAUDE_G = { id: "anthropic", name: "Claude", kind: "anthropic", source: "plan", plan: plan("claude"),
  models: CLAUDE_PLAN };
const DS_G = { id: "deepseek", name: "DeepSeek", kind: "deepseek", source: "api", models: DS };
const XAI_G = { id: "xai", name: "Grok", kind: "xai", source: "api", models: XAI };
const PAID = [
  grp(CLAUDE_G, facts()),
  grp({ id: "openai", name: "ChatGPT", kind: "openai", source: "plan", plan: plan("codex"), models: CODEX }, facts()),
  grp({ id: "google", name: "Gemini", kind: "google", source: "plan", plan: plan("agy"), models: AGY }, facts()),
  grp({ id: "xai", name: "Grok", kind: "xai", source: "plan", plan: plan("grok"), models: GROK }, facts()),
  grp(DS_G, facts()),
];
const FREE = [
  // Claude Free đăng nhập được nhưng không có Claude Code: chat vẫn hiện nhóm gói, Code dùng model khóa API.
  grp(CLAUDE_G, facts({ blocked: "all", api: CLAUDE_API })),
  grp({ id: "openai", name: "ChatGPT", kind: "openai", source: "api", models: OPENAI_API }, facts()),
  grp({ id: "google", name: "Gemini", kind: "google", source: "plan", plan: plan("agy"), models: AGY_FREE }, facts()),
  grp(XAI_G, facts()),
  grp(DS_G, facts()),
];
// Tài khoản chưa có agent hay model viết code nào: Tự động của Code dùng model thường của từng hãng.
const PLAIN = [grp(CLAUDE_G, facts({ blocked: "all", api: CLAUDE_API })), grp(XAI_G, facts()), grp(DS_G, facts())];
await P("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const f = window.fetch;
  window.fetch = async (...a) => { const r = await f(...a); if (!String(a[0]).includes("/api/models")) return r;
  // Phản hồi không phải JSON (trang lỗi của máy chủ) thì để nguyên cho ứng dụng tự xử lý như bình thường.
  const j = await r.clone().json().catch(() => null); if (!j) return r;
  j.providers = ({ free: ${JSON.stringify(FREE)}, plain: ${JSON.stringify(PLAIN)} })[window.__acct]
    ?? ${JSON.stringify(PAID)};
  j.allowed = ["*"]; j.default = null;
  window.__loads = (window.__loads || 0) + 1;
  return new Response(JSON.stringify(j), { status: 200, headers: { "content-type": "application/json" } }); }; })()` });

const menuOpen = `!!document.querySelector(".model-menu:not(.out)")`;
const openSub = `[...document.querySelectorAll(".msub-models")].find((e) => !e.classList.contains("out"))`;
const groups = `[...document.querySelectorAll(".model-menu:not(.out) .mprov .mname-t")]
  .map((e) => e.textContent.trim())`;
const autoText = `document.querySelector(".model-menu:not(.out) .mauto em")?.textContent.trim() ?? ""`;
const rows = `(() => { const s = ${openSub}; if (!s) return null;
  return [...s.querySelectorAll(".msub-scroll > .mline")]
    .map((e) => e.querySelector(".mname-t")?.textContent.trim()); })()`;
// Mọi tên model trong menu con đang mở, kể cả phần "Xem tất cả model".
const allRows = `(() => { const s = ${openSub}; return s ? [...s.querySelectorAll(".mline .mname-t")]
  .map((e) => e.textContent.trim()) : []; })()`;
// Ghi chú lý do của Code (không phải dòng "Từ gói của bạn" mà nhóm gói ở chat cũng có).
const note = `(${openSub})?.querySelector(".msub-code")?.textContent.trim() ?? ""`;
const provRow = (i) => `document.querySelectorAll(".model-menu:not(.out) .mprov")[${i}]`;
const openPicker = async (btn) => {
  const n = await ev("window.__loads || 0");
  if (!(await ev(menuOpen))) await click(`document.querySelector(${JSON.stringify(btn)})`, "nút model");
  await until(menuOpen, 5000, "menu model");
  await until(`(window.__loads || 0) > ${n}`, 60000, "danh sách model giả");
  await sleep(300);
};
const closePicker = async (btn) => {
  await P("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape" }); await sleep(300);
  if (await ev(menuOpen)) await click(`document.querySelector(${JSON.stringify(btn)})`, "đóng menu");
  await sleep(300);
};
const showProv = async (i) => { await hover(provRow(i), `nhóm ${i}`); await sleep(450); };
const CHAT_BTN = ".model-btn";
// Bộ chọn của Code (Levitate): một bảng phẳng, mỗi nhóm một tiêu đề, ghi chú ngay dưới tiêu đề, rồi các hàng model
// (tên model ở model-selector-effort-group, như hàng nhóm mức suy luận của chủ nhà gốc).
const CODE_BTN = '[data-testid="model-selector-trigger"]';
const codeOpen = `!!document.querySelector('[data-testid="model-selector-panel"]')`;
const codeGroups = `[...document.querySelectorAll('[data-testid="cs-model-group"] > .cs-mgroup-h')]
  .map((e) => e.textContent.trim())`;
const codeAuto = `document.querySelector('[data-testid="cs-auto-desc"]')?.textContent.trim() ?? ""`;
const codeGroup = (i) => `document.querySelectorAll('[data-testid="cs-model-group"]')[${i}]`;
const codeRows = (i) => `[...(${codeGroup(i)})
  ?.querySelectorAll('[data-testid="model-selector-effort-group"]') ?? []]
  .map((e) => e.textContent.trim())`;
const codeNoteOf = (i) => `(${codeGroup(i)})?.querySelector(".cs-mgroup-note")?.textContent.trim() ?? ""`;
const codeFits = `(() => {
  const r = document.querySelector('[data-testid="model-selector-panel"]').getBoundingClientRect();
  return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; })()`;
const openCode = async () => {
  const n = await ev("window.__loads || 0");
  if (!(await ev(codeOpen))) await click(`document.querySelector(${JSON.stringify(CODE_BTN)})`, "nút model của Code");
  await until(codeOpen, 5000, "bảng model của Code");
  await until(`(window.__loads || 0) > ${n}`, 60000, "danh sách model giả");
  await sleep(300);
};
const closeCode = async () => {
  await P("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape" }); await sleep(300);
  if (await ev(codeOpen)) await click(`document.querySelector(${JSON.stringify(CODE_BTN)})`, "đóng bảng model");
  await sleep(300);
};
// Các bậc trong một nhóm: so như tập hợp (thứ tự hiện là thứ tự máy chủ trả về).
const sameSet = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const load = async (lang, theme, acct) => {
  await P("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
  await ev(`(() => { localStorage.setItem("theme", ${JSON.stringify(theme)});
    localStorage.setItem("p:uilang", ${JSON.stringify(JSON.stringify(lang))}); return 1; })()`).catch(() => 0);
  await P("Page.navigate", { url: B + "/" });
  await until(`!!document.querySelector(".model-btn")`, 30000, "app");
  await ev(`window.__acct = ${JSON.stringify(acct)}`);
  await sleep(1000);
};
// Code là không gian riêng ở /code (mục Code của thanh bên chuyển hẳn sang trang này).
const toCode = async () => {
  const acct = await ev("window.__acct");
  await P("Page.navigate", { url: B + "/code" });
  await until(`!!document.querySelector(${JSON.stringify(CODE_BTN)})`, 60000, "nút model của Code");
  await ev(`window.__acct = ${JSON.stringify(acct)}`);
  await sleep(800);
};

// Một lượt Code thật: gói Claude (CLI giả lập) từ chối vì không gồm Claude Code. Máy chủ chạy lượt bằng model thường;
// giao diện chỉ báo một lần, và lựa chọn model (lưu chung với chat) không bị đổi sang model của khóa API.
const codeBox = `document.querySelector('[data-testid="cs-editor"]')`;
const toasts = `[...document.querySelectorAll(".cs-toast")].map((e) => e.textContent).join(" | ")`;
const picked = `(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
  if (/(^|:)(code)?[mM]odel$/.test(k)) o[k] = localStorage.getItem(k); } return o; })()`;
const idle = `!document.querySelector('[data-testid="input-cancel-button"]')`;
const sendCode = async (text) => {
  await until(idle, 30000, "không có lượt đang chạy");
  await click(codeBox, "ô soạn"); await P("Input.insertText", { text });
  await sleep(200);
  await click(`document.querySelector('[data-testid="send-button"]')`, "gửi");
};
const turnDone = (n) => until(`document.querySelectorAll(".cs-turn").length >= ${n} && ${idle}`, 90000,
  `lượt ${n} xong`);
async function swapKeepsChoice() {
  console.log("== gói từ chối Claude Code giữa lượt");
  await api("POST", "/api/engines/claude/logout");
  await api("POST", "/api/engines/claude/login/start", {});
  const page = await fetch(`${M}/mock-login/claude`).then((r) => r.text());
  const code = /id="code"[^>]*>([^<]+)</.exec(page)?.[1];
  const st = (await api("POST", "/api/engines/claude/login/code", { code })).j?.state;
  ok(st === "done", "đăng nhập gói Claude trên CLI giả lập", st);
  await api("PATCH", "/api/code/prefs", { allowBypass: true, permMode: "auto" });
  await load("vi", "light", "paid");
  await toCode();
  await until(`fetch("/api/ws").then((r) => r.json()).then((j) => j.available)`, 15000, "workspace mock");
  await openCode();
  await click(`[...(${codeGroup(0)}).querySelectorAll('[data-testid="model-selector-effort-group-row"]')]
    .find((e) => e.textContent.includes("Claude Sonnet 5.5"))`, "chọn Claude Sonnet");
  await closeCode(); // chọn hàng chưa chọn thì Prism giữ bảng mở (như chủ nhà gốc)
  await sleep(500);
  const before = await ev(picked), label0 = await ev(`document.querySelector(${JSON.stringify(CODE_BTN)}).textContent`);
  ok(Object.values(before).some((v) => v.includes("sub-claude/sonnet")) && label0.includes("Claude Sonnet"),
    "đã chọn Claude Sonnet của gói", JSON.stringify([before, label0]));
  await sendCode("[mock:notinplan] Viết hàm cộng hai số");
  await until(`(${toasts}).includes("chưa có Claude Code")`, 60000, "lời báo đổi model");
  const said = await ev(toasts);
  ok(/Gói Claude của bạn chưa có Claude Code nên lượt này dùng .+\./.test(said), "báo một dòng ngắn", said);
  await turnDone(1);
  const last = await ev(`document.querySelectorAll(".cs-turn")[0].innerText`);
  ok(!last.includes("⚠"), "lượt xong, không có lỗi đáng sợ", last.slice(0, 300));
  await shot("code-swap-toast-vi-light");
  ok(same(await ev(picked), before), "lựa chọn model không bị đổi sang model của khóa API", JSON.stringify(
    [before, await ev(picked)]));
  ok((await ev(`document.querySelector(${JSON.stringify(CODE_BTN)}).textContent`)).includes("Claude Sonnet"),
    "nút model vẫn là lựa chọn của người dùng");
  // Toast cũ tắt hẳn rồi mới gửi lượt hai: lượt hai mà báo lại là lỗi.
  await until(`!(${toasts}).includes("chưa có Claude Code")`, 15000, "toast cũ tắt");
  let again = false;
  await sendCode("Thêm chú thích cho hàm");
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    if ((await ev(toasts)).includes("chưa có Claude Code")) again = true;
    if (await ev(`document.querySelectorAll(".cs-turn").length >= 2 && ${idle}`)) break;
    await sleep(150);
  }
  ok(!again, "lượt sau đi thẳng tới model thường, không báo lại");
  ok(same(await ev(picked), before), "sau lượt hai lựa chọn vẫn giữ nguyên");
  // Đăng nhập lại (gói có thể đã nâng): máy chủ xét lại, lựa chọn của người dùng vẫn là model gói nên dùng lại agent.
  await api("POST", "/api/engines/claude/logout");
}

let startAuto = false;
try {
  await P("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await P("Page.navigate", { url: B + "/" });
  await until(`!!document.querySelector(".model-btn")`, 30000, "app");
  startAuto = await ev(`document.querySelector(".model-btn").textContent.includes("Tự động")`);
  for (const lang of ["vi", "en"]) for (const theme of ["light", "dark"]) {
    const tag = `${lang}-${theme}`, vi = lang === "vi";
    console.log(`== ${tag}`);
    await load(lang, theme, "paid");
    await openPicker(CHAT_BTN);
    let g = await ev(groups);
    ok(same(g, ["Claude", "ChatGPT", "Gemini", "Grok", "DeepSeek"]), `${tag} chat: nhóm theo hãng như cũ`, g);
    ok((await ev(autoText)).startsWith(vi ? "Chọn qua mọi hãng đã kết nối" : "Picks across every connected provider"),
      `${tag} chat: mô tả Tự động như cũ`, await ev(autoText));
    await showProv(0);
    ok(same(await ev(rows), ["Claude Haiku 5.5", "Claude Sonnet 5.5", "Claude Opus 5.5", "Claude Fable 5.2"]),
      `${tag} chat: đội hình Claude không đổi`, await ev(rows));
    await shot(`chat-picker-${tag}`);
    await closePicker(CHAT_BTN);

    await toCode();
    await openCode();
    g = await ev(codeGroups);
    ok(same(g, ["Claude Code", "Codex", "Antigravity", "Grok Build", "DeepSeek"]),
      `${tag} Code (trả phí): mỗi hãng là agent viết code của hãng`, g);
    const at = await ev(codeAuto);
    // DeepSeek không có agent hay model code: Tự động của Code không dùng nó nên không được kể ở đây.
    const four = "(Claude Code, Codex, Antigravity, Grok Build)";
    const lead = vi ? "Ưu tiên agent và model viết code" : "Prefers coding agents and coding models";
    ok(at.startsWith(`${lead} ${four}:`), `${tag} Code: Tự động chỉ kể agent viết code`, at);
    ok(sameSet(await ev(codeRows(0)), ["Claude Haiku 5.5", "Claude Sonnet 5.5", "Claude Opus 5.5", "Claude Fable 5.2"])
      && !(await ev(codeNoteOf(0))), `${tag} Claude Code: các bậc chạy trong agent, không ghi chú`,
    await ev(codeRows(0)));
    ok(await ev(codeFits), `${tag} bảng model nằm trọn trong màn hình`);
    await shot(`code-picker-paid-${tag}`);
    ok((await ev(codeNoteOf(4))) === (vi ? "Hãng chưa có model riêng cho code, đây là model thường."
      : "This provider has no dedicated coding model; these are its regular models."),
    `${tag} DeepSeek: ghi rõ là model thường`, await ev(codeNoteOf(4)));
    await closeCode();

    // Tài khoản miễn phí: tải lại trang với danh sách của tài khoản đó.
    await load(lang, theme, "free");
    // Chat của tài khoản này: model -codex của khóa API OpenAI chỉ ở Code, kể cả ở "Xem tất cả model".
    await openPicker(CHAT_BTN);
    await showProv(1);
    if (await ev(`!!(${openSub})?.querySelector(".mall")`)) {
      await click(`(${openSub}).querySelector(".mall")`, "Xem tất cả model"); await sleep(400);
    }
    const chatAll = await ev(allRows);
    ok(chatAll.length && !chatAll.some((n) => /codex/i.test(n)), `${tag} chat: không có model -codex`, chatAll);
    await closePicker(CHAT_BTN);
    await toCode();
    await openCode();
    g = await ev(codeGroups);
    // Nhóm có agent / model viết code đứng trước (ChatGPT có model -codex của khóa API, Antigravity đã đăng nhập).
    ok(same(g, ["ChatGPT", "Antigravity", "Claude", "Grok", "DeepSeek"]),
      `${tag} Code (miễn phí): hãng chưa có agent dùng tên hãng`, g);
    const ix = (n) => g.indexOf(n);
    const cl = await ev(codeRows(ix("Claude")));
    ok(["Claude Haiku 5.5", "Claude Sonnet 5.5", "Claude Opus 5.5"].every((n) => cl.includes(n)),
      `${tag} Claude Free: model thường của khóa API, dùng được`, cl);
    ok((await ev(codeNoteOf(ix("Claude")))) === (vi
      ? "Gói Claude của bạn chưa có Claude Code nên Code dùng model thường."
      : "Your Claude plan doesn't include Claude Code, so Code uses the regular models."),
    `${tag} Claude Free: ghi chú ngắn`, await ev(codeNoteOf(ix("Claude"))));
    // Chỉ xét hàng model: thanh mức của Prism mang aria-disabled khi model đang chọn không có mức để kéo (Tự động).
    ok(!(await ev(`!!document.querySelector(
      '[data-testid="model-selector-panel"] [role="menuitem"][aria-disabled="true"]')`)),
      `${tag} không có dòng bị khóa`);
    await shot(`code-picker-free-${tag}`);
    const gpt = await ev(codeRows(ix("ChatGPT")));
    ok(gpt.slice(0, 2).every((n) => /Codex/.test(n)) && (await ev(codeNoteOf(ix("ChatGPT")))) === (vi
      ? "Đăng nhập gói ChatGPT có Codex để dùng agent này."
      : "Sign in to a ChatGPT plan that includes Codex to use it."),
    `${tag} khóa API có model riêng cho code: model code đứng đầu`,
    JSON.stringify([gpt, await ev(codeNoteOf(ix("ChatGPT")))]));
    ok((await ev(codeNoteOf(ix("Grok")))) === (vi
      ? "Chưa đăng nhập gói Grok có Grok Build nên Code dùng model thường."
      : "You're not signed in to a Grok plan that includes Grok Build, so Code uses the regular models."),
    `${tag} Grok chưa đăng nhập: model thường, không hứa mọi gói Grok có Grok Build`, await ev(codeNoteOf(ix("Grok"))));
    const fat = await ev(codeAuto);
    ok(fat.startsWith(`${lead} (ChatGPT, Antigravity):`), `${tag} Code (miễn phí): Tự động chỉ kể nhóm có model code`,
      fat);
    await closeCode();

    await load(lang, theme, "plain");
    await toCode();
    await openCode();
    const pat = await ev(codeAuto);
    ok(pat.startsWith(vi ? "Dùng model thường của từng hãng (Claude, Grok, DeepSeek):"
      : "Uses each provider's regular models (Claude, Grok, DeepSeek):"), `${tag} Code: chưa có model code nào`, pat);
    await shot(`code-picker-plain-auto-${tag}`);
    await closeCode();
  }
  await swapKeepsChoice();
} catch (e) {
  ok(false, "lỗi khi chạy " + e.message);
  await shot("loi").catch((x) => console.log("không chụp được ảnh lỗi:", x.message));
}
finally {
  await api("POST", "/api/engines/claude/logout")
    .catch((e) => console.log("không đăng xuất được gói Claude:", e.message));
  await ev(`(() => { localStorage.setItem("theme", "light"); localStorage.setItem("p:uilang", '"vi"'); return 1; })()`)
    .catch((e) => console.log("không trả được giao diện về như cũ:", e.message));
  // Trả lựa chọn model của tài khoản mock về Tự động như lúc đầu (bài này chỉ mở menu, không chọn).
  if (!startAuto) console.log("model của tài khoản mock không ở Tự động từ trước: để nguyên");
  chrome.kill();
}
const bad = results.filter((c) => !c).length;
console.log(`\n${results.length - bad} đạt, ${bad} lỗi`);
process.exit(bad ? 1 : 0);
