// Thẻ mức dùng ở Cài đặt → Mức dùng và bảng nhỏ của vòng tròn, bằng thành phần THẬT (ui/usageui.tsx, ui/usagering.tsx)
// đóng gói bằng webpack trong Chrome ẩn; /api/usage do bài kiểm đóng vai theo đúng dạng máy chủ trả về. Mọi trạng thái:
// bình thường, gần hết, đã hết, phiên chưa bắt đầu, chưa dùng lần nào, chưa đọc được, hãng không báo số, chỉ khóa API,
// chưa nối gì, đang tải, lỗi; người dùng miễn phí và quản trị viên; tiếng Việt và tiếng Anh; 390, 768, 1440; sáng và
// tối. Chạy tay: node tests/ui/usage-cards.mjs   SHOTS=<thư mục>: giữ ảnh.   ONLY=<trạng thái>
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 700));
};
const bundle = await bundleUi(`
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { UsageRing, UsageSettings } from "./ui/usageui";
import { I18n, useLangReady } from "./ui/i18n";
import { AppCtx } from "./ui/store";
const q = new URLSearchParams(location.search);
window.went = [];
const app = { say(m) { window.went.push("say:" + m); }, me: { id: "U1" }, openSettings: (t) => window.went.push(t) };
const Settings = () => <div className="modal settings sy-settings"><div className="s-body">
  <div className="sy-sbody-h"><h2>Mức dùng</h2></div><UsageSettings go={(t) => window.went.push(t)} /></div></div>;
// Hàng dưới ô soạn tin như ui/home.tsx: vòng tròn ở mép phải của hàng.
const Ring = () => {
  const [model, setModel] = useState(q.get("model") ?? undefined);
  window.pick = setModel;
  return <div className="dock" style={{ position: "fixed", left: 0, right: 0, bottom: 12,
  padding: "0 12px" }}>
  <div className="disclaimer dock-note" style={{ margin: "0 auto" }}><span>Synchro là AI và có thể mắc lỗi.</span>
    <UsageRing model={model} onDetails={() => window.went.push("Usage")} /></div></div>;
};
const Page = () => useLangReady() ? <main className="sy-main">{q.has("ring") ? <Ring /> : <Settings />}</main> : null;
createRoot(document.getElementById("app")).render(<AppCtx.Provider value={app}><I18n /><Page /></AppCtx.Provider>);
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/usage.css", "ui/styles/settings.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");

const MIN = 60_000, H = 60 * MIN, D = 24 * H;
const win = (window, usedPct, left, more = {}) => ({
  window, usedPct, resetsAt: left ? Date.now() + left : undefined, status: usedPct >= 100 ? "rejected" : "allowed",
  kind: /five_hour$/.test(window) ? "session" : /seven_day/.test(window) ? "weekly" : "other", label: window, ...more,
});
const plan = (vendor, cli, name, plan, windows, more = {}) => ({ vendor, cli, name, models: 4, mode: "plan",
  provider: null, sub: { cli, name, plan, windows, at: Date.now(), setup: false, relogin: false, ranAt: null,
  ...more } });
const key = (vendor, name, cost, left = null) => ({ vendor, cli: null, name, models: 3, mode: "api", provider: vendor,
  cost,
  credit: left === null ? null : { provider: vendor, amount: 20, since: 1, spent: 20 - left, remaining: left,
    pct: ((20 - left) / 20) * 100 } });
const cap = (key, pct, limit, left) => ({ key, used: (pct / 100) * limit, turn: 0.1, limit, pct,
  resetAt: Date.now() + left, active: true });
const free = [cap("session", 2, 2, 3 * H), cap("weekly", 31, 20, 4 * D), cap("daily", 84, 3, 9 * H)];
const open = ["session", "weekly", "daily"].map((k) => ({ key: k, used: 1, limit: null, pct: 0, resetAt: null,
  active: false }));
const G = "Gemini models", O = "Claude and GPT models";
const claude = (s, w, more = []) => plan("anthropic", "claude", "Claude", "Max", [
  win("five_hour", s, 2 * H + 14.5 * MIN), win("seven_day", w, 3 * D), ...more]);
const gemini = (a, b) => plan("google", "agy", "Gemini", null, [
  win("gemini:five_hour", a, 1 * H, { group: G }), win("gemini:seven_day", 12, 5 * D, { group: G }),
  win("other:five_hour", b, 40 * MIN, { group: O }), win("other:seven_day", 61, 5 * D, { group: O })]);
const STATES = {
  normal: { vendors: [claude(42, 18, [win("seven_day_opus", 64, 3 * D)]), plan("openai", "codex", "ChatGPT", "Plus", [
    win("five_hour", 0.3, 4 * H), win("seven_day", 27, 6 * D), win("codex_x:seven_day", 5, 6 * D,
    { group: "GPT-6 Codex" })]),
  gemini(8, 33), plan("xai", "grok", "Grok", null, []), key("deepseek", "DeepSeek", 1.24)],
  next: { mode: "plan", vendor: "google", provider: null, group: G, pct: 12 } },
  ownlimit: { vendors: [plan("openai", "codex", "ChatGPT", "Plus", [win("five_hour", 3, 4 * H),
    win("seven_day", 27, 6 * D), win("codex_x:seven_day", 100, 6 * D, { group: "GPT-6 Spark" })])] },
  near: { vendors: [claude(86, 80)], next: { mode: "plan", vendor: "anthropic", provider: null, pct: 86 } },
  reached: { vendors: [claude(100, 55), plan("xai", "grok", "Grok", null, [win("plan_limit", 100, 26 * H)])],
  next: null },
  idle: { vendors: [plan("anthropic", "claude", "Claude", "Pro", [
    win("five_hour", 0, 0, { idle: true }), win("seven_day", 99.7, 3 * D)])] },
  never: { vendors: [plan("anthropic", "claude", "Claude", "Pro", []), plan("google", "agy", "Gemini", null, [],
    { setup: true })] },
  unread: { vendors: [plan("openai", "codex", "ChatGPT", "Plus", []), plan("google", "agy", "Gemini", null, [],
    { setup: true, ranAt: Date.now() }), plan("anthropic", "claude", "Claude", "Max", [win("five_hour", 40, H)],
    { relogin: true })] },
  reading: { vendors: [claude(42, 18), plan("google", "agy", "Gemini", null, [], { reading: true })] },
  steps: { vendors: ["trust", "question", "first-run", "none", "signin"].map((step, i) => plan(`v${i}`, "agy",
    "Gemini", null, [], { step, setup: step === "first-run", ranAt: 1 })) },
  aged: { vendors: [plan("anthropic", "claude", "Claude", "Max", [win("five_hour", 42, H), win("seven_day", 18, D)],
    { at: Date.now() - 3 * H - MIN }), { ...gemini(8, 33), sub: { ...gemini(8, 33).sub, at: Date.now() - 2 * D - MIN,
    } }, plan("openai", "codex", "ChatGPT", "Plus", [win("seven_day", 27, 6 * D)], { at: Date.now() - 50 * MIN }),
  plan("xai", "agy", "Gemini", null, [win("five_hour", 42, 0)], { step: "trust", at: Date.now() - 5 * H })] },
  nonumbers: { vendors: [plan("xai", "grok", "Grok", null, [])] },
  keyonly: { vendors: [key("anthropic", "Claude", 3.5, 8.76), key("openai", "ChatGPT", 0.004, 1.2),
    key("c-rat-dai", "Nhà cung cấp tương thích OpenAI có tên rất dài của công ty", 128.4)], limits: free,
  next: { mode: "api", vendor: "anthropic", provider: "anthropic", pct: 84 } },
  admin: { vendors: [claude(42, 18), key("openai", "ChatGPT", 12.8, 8)], limits: open, admin: true },
  viakey: { vendors: [{ ...claude(100, 55), mode: "api", provider: "anthropic", cost: 0.8, credit: null }],
  limits: free },
  none: { vendors: [{ vendor: "anthropic", cli: "claude", name: "Claude", models: 0, mode: "none", provider: null }] },
  loading: null, error: null,
};
let state = "normal", broken = false, slowAll = 0;
const asked = [];
const server = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"), p = u.pathname;
  const send = (code, type, b) => { r.writeHead(code, { "content-type": type }); r.end(b); };
  const file = p.startsWith("/b/") ? path.join(bundle.dir, path.basename(p))
    : /^\/fonts\/[\w.-]+$/.test(p) ? path.join("public", p) : null;
  if (file && fs.existsSync(file)) return send(200, file.endsWith(".js") ? "text/javascript" : "font/woff2",
    fs.readFileSync(file));
  if (p === "/api/usage") {
    asked.push(u.search);
    if (state === "loading") return undefined;
    if (state === "error" || broken) return send(500, "application/json", `{"error":"hỏng"}`);
    const st = { limits: open, admin: false, credit: null, ...STATES[state] };
    const one = u.searchParams.get("provider"), v = one && st.vendors.find((x) => `sub-${x.cli}` === one
      || x.vendor === one);
    const reply = JSON.stringify(v ? { limits: st.limits, admin: st.admin, sub: v.sub, cost: v.cost,
      credit: v.credit } : st);
    return setTimeout(() => send(200, "application/json", reply), one ? 0 : slowAll);
  }
  if (p.startsWith("/api/")) return send(200, "application/json", "{}");
  return send(200, "text/html; charset=utf-8", `<!doctype html><html lang="vi" data-theme="light"><head>
<meta name="viewport" content="width=device-width"><style>${CSS}</style></head><body><div id="app"></div>
<script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9700 + (process.pid % 90)),
  name: `usagecards-${process.pid}`, shots: process.env.SHOTS });

// Đọc thẻ như người dùng thấy: chữ, màu số, chữ tràn khỏi khung, hai chữ đè nhau.
const READ = `(() => {
  const root = document.querySelector(".us-pop") ?? document.querySelector(".us-page");
  if (!root) return null;
  const text = (e) => (e?.innerText ?? "").replace(/\\s+/g, " ").trim();
  const wins = [...root.querySelectorAll(".us-win")].map((w) => ({ name: text(w.querySelector(".us-win-n")),
    pct: text(w.querySelector(".us-win-p b")), say: text(w.querySelector(".us-win-r")),
    tone: w.classList.contains("hot") ? "hot" : w.classList.contains("warn") ? "warn" : "",
    now: w.querySelector("[role=progressbar]").getAttribute("aria-valuenow") }));
  const leaf = [...root.querySelectorAll("*")].filter((e) => !e.children.length && e.textContent.trim()
    && !e.closest("svg"));
  const cut = leaf.filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline"
    && getComputedStyle(e).textOverflow !== "ellipsis").map(text);
  const box = leaf.map((e) => [text(e), e.getBoundingClientRect()]);
  const hit = box.flatMap(([a, p], i) => box.slice(i + 1).filter(([, q]) => Math.min(p.right,
    q.right) - Math.max(p.left, q.left) > 1
    && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 3).map(([b]) => a + " × " + b));
  // Tên hãng dùng khóa API hiện đủ; số thẳng cột (tabular-nums) chỉ cho số đứng riêng: phông nới cả dấu cách và dấu câu,
  // đặt cho cả câu thì chữ thưa ra.
  const names = [...root.querySelectorAll(".us-key b")].filter((e) => e.scrollWidth > e.clientWidth
    && innerWidth <= 390 && text(e).length < 20).map(text);
  const spread = leaf.filter((e) => /tabular/.test(getComputedStyle(e).fontVariantNumeric)
    && /\\p{L}\\s+\\p{L}/u.test(text(e))).map(text);
  const f = root.getBoundingClientRect(), pop = root.classList.contains("us-pop");
  const out = pop && (f.left < 0 || f.right > innerWidth || f.top < 0 || f.bottom > innerHeight)
    ? [f.left, f.top, f.right, f.bottom].map(Math.round) : null;
  const heavy = leaf.filter((e) => Number(getComputedStyle(e).fontWeight) > 500).map(text);
  return { wins, cards: [...root.querySelectorAll(".us-card")].map((c) => text(c.querySelector("header"))),
  text: text(root),
    bad: { cut, hit, heavy, names, spread, out, wide: document.documentElement.scrollWidth - innerWidth } };
})()`;
const show = async (s, { w = 1440, lang = "vi", theme = "light", ring = false, model = "" } = {}) => {
  state = s; broken = false;
  await t.size(w, 900, w < 700);
  await t.ev(`localStorage.setItem("p:uilang", JSON.stringify("${lang}")); 1`);
  await t.P("Page.navigate", { url: `${B}/?s=${s}${ring ? "&ring" : ""}${model ? `&model=${model}` : ""}` });
  if (!(await t.until(`!!document.querySelector("${ring ? ".us-ring" : ".us-page"}")`, 20000)))
    throw new Error(`không dựng được ${s}: ${t.logs.join(" | ")}`);
  await t.theme(theme);
  if (ring) {
    if (s !== "loading" && s !== "error")
      await t.until(`document.querySelector(".us-ring").getAttribute("aria-label").includes(":")`, 8000);
    await t.ev(`document.querySelector(".us-ring").click(); 1`);
    await t.until(`!!document.querySelector(".us-pop")`, 5000);
  }
  if (s !== "loading") await t.until(`!document.querySelector(".us-wait")`, 8000);
  await sleep(500);
  return t.ev(READ);
};
const clean = (v) => v && !v.bad.cut.length && !v.bad.hit.length && !v.bad.heavy.length && !v.bad.names.length
  && !v.bad.spread.length && !v.bad.out
  && v.bad.wide <= 0;
const want = (s) => !process.env.ONLY || process.env.ONLY.split(",").includes(s);

try {
  await t.P("Page.navigate", { url: B });
  console.log("1. Nội dung từng trạng thái");
  let v = await show("normal");
  ok(v.cards.join("|") === "Claude Gói Max|ChatGPT Gói Plus|Gemini|Grok|Khóa API",
    "mỗi hãng một thẻ, khóa API một thẻ", v.cards);
  ok(v.wins[0].name === "Phiên 5 giờ" && v.wins[0].pct === "42%" && v.wins[0].say === "Đặt lại sau 2 giờ 15 phút"
    && v.wins[1].name === "Hằng tuần" && /^Đặt lại (thứ \S+|Chủ Nhật), \d\d:\d\d$/.test(v.wins[1].say)
    && v.wins[2].name === "Hằng tuần · Opus", "phiên, tuần, tuần của riêng một model", v.wins.slice(0, 3));
  ok(v.wins[3].pct === "1%" && /GPT-6 Codex/.test(v.text), "mới dùng 0,3% ghi 1%; model có hạn mức riêng thành nhóm",
  v.wins[3]);
  ok(/Model Gemini/.test(v.text) && /Model Claude và GPT/.test(v.text) && v.wins.every((x) => !x.tone),
    "gói Google chia hai nhóm, không màu cảnh báo khi còn nhiều", v.text);
  ok(/Grok không báo hạn mức còn lại\./.test(v.text) && /DeepSeek \$1\.24 tháng này/.test(v.text),
    "hãng không báo số: một câu; khóa API: chi phí tháng này", v.text);
  v = await show("near");
  ok(v.wins.every((x) => x.tone === "warn") && !/Đã chạm/.test(v.text), "từ 80% đổi màu cảnh báo", v.wins);
  v = await show("reached");
  ok(v.wins[0].tone === "hot" && v.wins[0].say === "Đã chạm giới hạn. Mở lại sau 2 giờ 15 phút"
    && v.wins[0].pct === "100%"
    && /^Đã chạm giới hạn\. Mở lại (thứ|Chủ)/.test(v.wins.at(-1).say), "đã hết: nói rõ và nói lúc dùng lại được",
    v.wins);
  v = await show("idle");
  ok(v.wins[0].say === "Bắt đầu khi bạn gửi tin nhắn" && v.wins[0].pct === "0%" && v.wins[1].pct === "99%",
    "phiên chưa bắt đầu; 99,7% chưa phải 100%", v.wins);
  v = await show("never");
  ok(!v.wins.length && /Gửi một tin nhắn để xem hạn mức\./.test(v.text) && /bước làm quen của Gemini/.test(v.text),
    "chưa dùng lần nào: việc cần làm", v.text);
  v = await show("unread");
  ok(!v.wins.length && v.text.match(/Chưa đọc được hạn mức\./g)?.length === 2 && /cần đăng nhập lại/.test(v.text),
    "chưa đọc được, phiên đăng nhập bị từ chối: không hiện số cũ", v.text);
  asked.length = 0;
  await t.ev(`[...document.querySelectorAll(".us-none .btn")].find((b) => b.innerText === "Đọc lại").click(); 1`);
  await sleep(300);
  ok(asked.some((x) => /fresh=1/.test(x) && /all=1/.test(x)), "bấm Đọc lại: hỏi hãng ngay", asked);
  v = await show("reading");
  ok(v.wins.length === 2 && v.cards.length === 2 && /Gemini Đang đọc hạn mức…/.test(v.text),
    "một gói còn đang đọc: thẻ khác hiện số ngay, gói đó có dòng chờ riêng", v.text);
  asked.length = 0;
  STATES.reading.vendors[1] = gemini(8, 33);
  ok(await t.until(`document.querySelectorAll(".us-win").length === 6`, 6000)
    && asked.length === 1 && /idle=1/.test(asked[0]), "tự hỏi lại, có số thì thôi hỏi", asked);
  STATES.reading.vendors[1] = plan("google", "agy", "Gemini", null, [], { reading: true });
  v = await show("steps");
  ok(v.text.match(/Cần bạn làm một bước: mở Antigravity CLI và/g)?.length === 3 && /tin cậy thư mục/.test(v.text)
    && /không báo hạn mức còn lại/.test(v.text) && /cần đăng nhập lại/.test(v.text), "nói việc cần người dùng làm",
    v.text);
  v = await show("aged");
  ok(/Cập nhật 3 giờ trước/.test(v.text) && /Cập nhật 2 ngày trước/.test(v.text)
    && v.text.match(/Cập nhật/g).length === 2, "số cũ hơn một giờ: nói rõ đọc lúc nào", v.text);
  ok(v.wins.at(-1).pct === "42%" && v.wins.at(-1).say === "" && /tin cậy thư mục/.test(v.text),
    "có số cũ mà đang vướng một câu hỏi: giữ số, nói việc cần làm", v.wins.at(-1));
  v = await show("keyonly");
  ok(/còn \$8\.76/i.test(v.text) && /<\$0\.01 tháng này/.test(v.text) && v.wins.length === 3
    && v.wins[2].tone === "warn"
    && /Hạn mức chi tiêu của bạn/.test(v.text), "tài khoản miễn phí dùng khóa chung: chi phí, số dư, hạn mức chi tiêu",
    v);
  ok(!/bảng giá/.test(v.text), "tài khoản thường không thấy lối vào phần quản trị", v.text);
  v = await show("admin");
  ok(/Hạn mức chi tiêu và bảng giá/.test(v.text) && v.wins.length === 2,
    "quản trị viên: có lối tới bảng giá, không hạn mức trống", v);
  v = await show("viakey");
  ok(v.cards.length === 2 && /Đang tạm dùng khóa API/.test(v.text), "gói hết, đang tạm dùng khóa API: cả hai thẻ",
    v.text);
  v = await show("none");
  ok(/Chưa kết nối hãng AI nào\./.test(v.text) && !v.cards.length, "chưa nối gì: một câu và một nút", v.text);
  await t.ev(`document.querySelector(".us-none .btn").click(); 1`);
  ok((await t.ev("window.went.join()")) === "Providers", "nút Kết nối mở Providers");
  v = await show("loading");
  ok(await t.ev(`!!document.querySelector(".us-cards[role=status] .us-wait")`), "đang tải: khung chờ, không số 0");
  v = await show("error");
  ok(/Chưa tải được mức dùng/.test(v.text), "lỗi: nói rõ, có nút Thử lại", v.text);
  state = "normal";
  await t.ev(`document.querySelector(".err-box .btn").click(); 1`);
  ok(await t.until(`document.querySelectorAll(".us-card header").length === 5`, 5000), "Thử lại thì có số");
  broken = true;
  await t.ev(`[...document.querySelectorAll(".us-foot button")].find((b) => b.innerText === "Làm mới").click(); 1`);
  ok(await t.until(`/đang hiện số cũ/.test(document.querySelector(".us-foot").innerText)`, 5000)
    && await t.ev(`document.querySelectorAll(".us-card").length === 5`), "làm mới hỏng: giữ số cũ và nói là số cũ");

  console.log("2. Bảng nhỏ của vòng tròn");
  v = await show("normal", { ring: true });
  ok(v.cards[0] === "Gemini" && (await t.ev(`document.querySelector(".us-ring").getAttribute("aria-label")`))
    === "Mức dùng: 12% · gói Gemini · model Gemini", "hãng của lượt kế tiếp đứng đầu, nhãn vòng nói nguồn", v.cards);
  v = await show("reached", { ring: true });
  ok(/^Mọi gói và khóa API đều đã chạm giới hạn\./.test(v.text)
    && await t.ev(`!!document.querySelector(".us-ring.hot")`),
    "hết mọi nguồn: vòng đỏ và một câu", v.text);
  v = await show("normal", { ring: true, model: "sub-claude/opus" });
  ok(v.cards.join() === "Claude Gói Max" && (await t.ev(`document.querySelector(".us-ring-n").innerText`)) === "64%",
    "chọn một model: chỉ hãng đó", v);
  for (const s of ["never", "nonumbers", "none"]) {
    await show(s, { ring: true });
    ok(await t.ev(`!document.querySelector(".us-ring-n")`) && (await t.ev(`document.querySelector(".us-ring")
      .getAttribute("aria-label")`)) === "Mức dùng: chưa có số", `${s}: vòng trống, không ghi 0%`);
  }
  v = await show("normal", { ring: true, model: "sub-agy/gemini-3.8-pro" });
  ok((await t.ev(`document.querySelector(".us-ring-n").innerText`)) === "12%",
    "gói Google: vòng theo nhóm của model đang chọn");
  v = await show("keyonly", { ring: true, model: "openai/gpt-6" });
  ok(v.cards.join() === "Khóa API" && /ChatGPT|OpenAI/.test(v.text) && /còn \$1\.20/i.test(v.text),
    "model khóa API: chi phí và số dư", v);
  v = await show("normal", { ring: true });
  ok(await t.ev(`(() => { const s = document.querySelector(".us-pop .gl-scroll"), p = s.parentElement
    .getBoundingClientRect(), b = document.querySelector(".us-more").getBoundingClientRect();
    return s.scrollHeight > s.clientHeight && b.bottom <= p.bottom
      && b.top >= s.getBoundingClientRect().bottom - 1; })()`),
  "danh sách dài: Xem chi tiết luôn hiện dưới phần cuộn");
  slowAll = 1500;
  await t.P("Page.navigate", { url: `${B}/?s=normal&ring` });
  state = "normal";
  await t.until(`!!document.querySelector(".us-ring")`, 8000);
  await t.ev(`window.pick("sub-claude/opus"); 1`);
  await t.until(`document.querySelector(".us-ring-n")?.innerText === "64%"`, 1200);
  await sleep(2200);
  ok((await t.ev(`document.querySelector(".us-ring-n")?.innerText`)) === "64%",
    "đổi từ Tự động sang một model: câu trả lời cũ về muộn không đè số mới");
  slowAll = 0;
  v = await show("ownlimit", { ring: true, model: "sub-codex/gpt-6-spark" });
  ok((await t.ev(`document.querySelector(".us-ring-n")?.innerText`)) === "100%",
    "model có hạn mức riêng đã hết: vòng báo hết");
  await show("ownlimit", { ring: true, model: "sub-codex/gpt-6" });
  ok((await t.ev(`document.querySelector(".us-ring-n")?.innerText`)) === "27%",
    "model khác trong gói đó: theo hạn mức chung");
  await show("keyonly", { ring: true, model: "openai/gpt-6" });
  await t.ev(`document.querySelector(".us-more").click(); 1`);
  ok((await t.ev("window.went.at(-1)")) === "Usage", "Xem chi tiết mở Cài đặt → Mức dùng");

  console.log("3. Mọi khổ màn, hai ngôn ngữ, sáng và tối: không tràn, không đè, không chữ đậm");
  for (const [w, lang, theme] of [[1440, "vi", "light"], [1440, "en", "dark"], [768, "vi", "dark"], [768, "en",
  "light"],
    [390, "vi", "light"], [390, "en", "dark"]]) for (const s of Object.keys(STATES)) for (const ring of [false, true]) {
    if (!want(s)) continue;
    v = await show(s, { w, lang, theme, ring });
    const what = `${ring ? "ring" : "page"}-${s}-${w}-${lang}-${theme}`;
    const vi = lang === "en" && /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(v?.text.replace(/Nhà cung cấp.*?công ty/, "") ?? "");
    if (s === "loading") ok(!!v && !v.bad.out && v.bad.wide <= 0, what, v?.bad); else ok(clean(v) && !vi, what, vi
    ? v.text : v?.bad);
    await t.shot(what);
  }
  if (t.logs.length) console.log("Lỗi trong trang:", t.logs.join(" | ").slice(0, 600));
} catch (e) {
  fail++;
  console.log("  ✗", e.stack);
} finally {
  t.close();
  server.close();
  bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
