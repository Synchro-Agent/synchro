// Các phần của Cài đặt, không cần máy chủ Synchro: thành phần THẬT đóng gói bằng webpack trong Chrome ẩn, API đóng vai.
// - Xác minh hai bước: mã QR đọc được bằng máy quét, khóa chia nhóm, nút chép chép đúng khóa.
// - Nhà cung cấp: gói đã đăng nhập mở ra thấy ngay model và nút đăng xuất; quản trị viên chưa đăng nhập thì được chọn cách.
// - Thông báo của trình duyệt theo ngôn ngữ giao diện. Bảng phím tắt có phím tải tệp.
// - Lời dẫn và các thẻ cách nhau, thẻ không dính vào hàng phía trên.
// Chạy tay: node tests/ui/settings-parts.mjs   SHOTS=<thư mục>: giữ ảnh.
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
import { MfaRow } from "./ui/mfaui";
import { ProvidersPanel } from "./ui/providersui";
import { SettingsBody } from "./ui/settings";
import { ShortcutsModal } from "./ui/modals";
import { BotProtection } from "./ui/botadmin";
import { AppCtx } from "./ui/store";
import { I18n, useLangReady } from "./ui/i18n";
import { setUserScope } from "./ui/userscope";
setUserScope("U1");
const q = new URLSearchParams(location.search);
window.said = []; window.notes = []; window.copied = [];
navigator.clipboard.writeText = async (t) => { window.copied.push(t); };
window.Notification = class { static permission = "granted"; static requestPermission = async () => "granted";
  constructor(t, o) { window.notes.push(o.body); } };
const say = (m) => window.said.push(m);
const me = { id: "U1", email: "a@x.test", name: "An", isAdmin: q.get("admin") === "1", role: "member", methods: [],
  perms: { features: {} } };
const app = { say, me, setMe() {}, confirm() {}, ask() {}, upgrade() {}, goCode() {}, exportData() {}, wipe() {}, close() {},
  logout() {}, allow: () => true };
const Row = ({ t, d, children }) => <div className="row"><div><div className="t">{t}</div><div className="d">{d}</div></div>
  {children}</div>;
const bot = { on: false, siteKey: "", hasSecret: false, loginAfter: 5, blockDisposable: true };
const V = { bot: () => <><Row t="Xác minh email" d="Hàng phía trên"><button className="btn">Bật</button></Row>
    <BotProtection s={bot} act={async () => {}} call={async () => {}} Toggle={() => <button className="btn">Bật</button>} owner /></>,
   mfa: () => <MfaRow Row={Row} say={say} />, pv: () => <ProvidersPanel />, keys: () => <ShortcutsModal onClose={() => {}} />,
  gen: () => <SettingsBody tab="General" theme="light" setTheme={() => {}} go={() => {}} /> }[q.get("v")];
const App = () => (useLangReady() ? <AppCtx.Provider value={app}><I18n />
  <div className="modal settings sy-settings" style={{ display: "block", width: "min(760px, 100vw)", padding: 16, height: "auto" }}>
    <div className="s-body"><V /></div></div>
  </AppCtx.Provider> : null);
createRoot(document.getElementById("app")).render(<App />);
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/synchro-ds.css", "app/_shell/features.css",
  "ui/styles/settings.css"].map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const URI = `otpauth://totp/Synchro%3Anguoi.dung.ten.dai%40example.test?secret=${SECRET}&issuer=Synchro&digits=6&period=30`;
const api = (p) => {
  if (p === "/api/auth/mfa") return { enabled: false, recoveryLeft: 0, secret: SECRET, uri: URI };
  if (/engines\/codex\/status/.test(p)) return { installed: true, loggedIn: true, method: "chatgpt", login: null };
  if (/engines\/.*\/status/.test(p)) return { installed: true, loggedIn: false, login: null };
  if (p === "/api/models") return { providers: [{ id: "openai", name: "ChatGPT", kind: "openai", source: "plan", plan: { cli: "codex",
    models: [{ key: "sub-codex/gpt-6-sol", name: "GPT-6 Sol" }] }, models: [{ key: "sub-codex/gpt-6-sol", id: "gpt-6-sol",
    name: "GPT-6 Sol" }] }], allowed: "*" };
  return {};
};
const srv = http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p.startsWith("/b/")) {
    res.writeHead(200, { "content-type": "text/javascript" });
    return res.end(fs.readFileSync(path.join(bundle.dir, p.slice(3))));
  }
  // Gói giọng AI trả lời chậm: đo xem dòng Giọng nói có hiện muộn rồi đẩy các dòng dưới xuống không.
  if (/^\/api\/speech\/(plan|voices)$/.test(p)) {
    res.writeHead(200, { "content-type": "application/json" });
    return void setTimeout(() => res.end(JSON.stringify(p.endsWith("plan") ? { connected: true, features: {} }
      : { voices: [{ id: "v1", name: "Lan", desc: "", langCode: "vi", mine: true }] })), 900);
  }
  if (p.startsWith("/api/")) {
    res.writeHead(p.startsWith("/api/admin") ? 503 : 200, { "content-type": "application/json" });
    return res.end(JSON.stringify(api(p)));
  }
  res.writeHead(p === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  res.end(p === "/" ? `<!doctype html><html data-theme="light"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width"><script>localStorage.clear(); const q = new URLSearchParams(location.search);
      localStorage.setItem("p:uilang", JSON.stringify(q.get("lang"))); document.documentElement.dataset.theme = q.get("th");
    </script><style>${CSS} body{overflow:auto}</style>
    <body><div id="app"></div><script src="/b/main.js"></script></body></html>` : "");
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: Number(process.env.CDP_PORT ?? 9686), name: "settings-parts",
  shots: process.env.SHOTS });
const open = async (v, o = {}) => {
  const { lang = "vi", th = "light", w = 1440, admin = 0 } = o;
  await t.size(w, 900);
  await t.P("Page.navigate", { url: `${base}/?v=${v}&lang=${lang}&th=${th}&admin=${admin}` });
  await t.until(`!!document.querySelector(".settings button, .sy-keys")`, 15000);
  await sleep(150);
};
const press = (root, re) => t.ev(`(() => { const b = [...document.querySelectorAll("${root} button")]
  .find((x) => ${re}.test(x.textContent)); b?.click(); return !!b; })()`);
try {
  for (const [lang, th, w] of [["vi", "light", 1440], ["en", "dark", 390], ["vi", "dark", 390], ["en", "light", 1440]]) {
    await open("mfa", { lang, th, w });
    await press(".row", lang === "vi" ? "/^Bật/" : "/^Turn on/");
    await t.until(`!!document.querySelector(".mfa-qr path")`, 5000);
    await sleep(250);
    const wide = await t.ev(`(() => { const m = document.querySelector(".modal.sm"), r = m.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && m.scrollWidth <= m.clientWidth + 1; })()`);
    ok(wide, `${lang} ${th} ${w}: hộp mã QR vừa màn hình`);
    await t.shot(`mfa-${lang}-${th}-${w}`);
  }
  const read = await t.ev(`(async () => {
    if (!("BarcodeDetector" in window)) return "không có máy quét";
    const s = document.querySelector(".mfa-qr").cloneNode(true);
    s.setAttribute("width", 400); s.setAttribute("height", 400); s.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const i = new Image(); i.src = "data:image/svg+xml," + encodeURIComponent(s.outerHTML); await i.decode();
    const c = document.createElement("canvas"); c.width = c.height = 400; c.getContext("2d").drawImage(i, 0, 0, 400, 400);
    return (await new BarcodeDetector({ formats: ["qr_code"] }).detect(c))[0]?.rawValue ?? ""; })()`);
  if (read === "không có máy quét") console.log("  - máy này không có máy quét của Chrome, bỏ qua lượt đọc mã");
  else ok(read === URI, "máy quét đọc ra đúng liên kết otpauth", read);
  ok((await t.ev(`document.querySelector(".mfa-key").children.length`)) === 8, "khóa chia nhóm bốn chữ");
  await press(".mfa-scan", "/Copy key/");
  ok((await t.ev(`window.copied.join()`)) === SECRET, "chép khóa: liền một mạch, không dấu cách");

  const card = `document.querySelector('.pv-vendor[data-vendor="openai"]')`;
  const body = () => t.ev(`${card}.querySelector(".pv-body")?.innerText ?? ""`);
  const openCard = async (o) => {
    await open("pv", o);
    await t.until(`${card}?.querySelector(".pv-tag.ok")`, 8000);
    await t.ev(`${card}.querySelector(".pv-vendor-h").click()`);
    await sleep(300);
  };
  await openCard({ admin: 0 });
  ok(/Đăng xuất/.test(await body()) && /GPT-6 Sol/.test(await body()), "gói đã đăng nhập: thấy model và Đăng xuất",
    await body());
  await t.shot("provider-in-member");
  const gapY = (a, b) => t.ev(`Math.round(document.querySelector("${b}").getBoundingClientRect().top
    - document.querySelector("${a}").getBoundingClientRect().bottom)`);
  ok((await gapY(".adm-head .d", ".api-list")) >= 12, "Nhà cung cấp: lời dẫn cách thẻ đầu", await gapY(".adm-head .d", ".api-list"));
  // Dòng nói đăng nhập bằng gì, nhãn và nút Đăng xuất chung một hàng: điện thoại thiếu chỗ thì xuống hàng, không tràn thẻ.
  for (const lang of ["en", "vi"]) {
    await openCard({ admin: 0, lang, w: 390 });
    const [sub, over] = await t.ev(`(() => { const c = ${card}, r = c.getBoundingClientRect().right;
      return [c.querySelector(".pv-pane-h .api-sub").getBoundingClientRect().width,
        [...c.querySelectorAll(".pv-pane-h *")].filter((e) => e.getBoundingClientRect().right > r).length]; })()`);
    ok(sub > 150 && over === 0, `${lang} 390px: thấy cách đăng nhập, nút Đăng xuất nằm trọn trong thẻ`, { sub, over });
  }
  await openCard({ admin: 1, lang: "en", th: "dark", w: 390 });
  ok(/Sign out/.test(await body()), "quản trị viên, tiếng Anh, 390px: cũng vậy", await body());
  await t.shot("provider-in-admin-390");
  const other = `document.querySelector('.pv-vendor[data-vendor="anthropic"]')`;
  await t.ev(`${other}.querySelector(".pv-vendor-h").click()`);
  await sleep(300);
  ok((await t.ev(`${other}.querySelectorAll('[role=radio][aria-checked=true]').length`)) === 0,
    "quản trị viên, hãng chưa đăng nhập: còn chọn giữa gói và khóa API");
  await open("pv", { admin: 0 });
  await t.ev(`${other}.querySelector(".pv-vendor-h").click()`);
  await sleep(300);
  ok((await t.ev(`${other}.querySelectorAll('[role=radio][aria-checked=true]').length`)) === 1,
    "thành viên chỉ có một cách: mở thẳng phần đăng nhập gói");

  for (const [lang, want] of [["en", "You'll be notified when the answer is ready."],
    ["vi", "Bạn sẽ nhận thông báo khi câu trả lời hoàn tất."]]) {
    await open("gen", { lang });
    await t.ev(`(() => { const r = [...document.querySelectorAll(".settings .row")]
      .find((x) => /completion|hoàn tất/i.test(x.textContent)); r.querySelector("[role=switch], button, input").click(); })()`);
    await sleep(200);
    ok((await t.ev(`window.notes.join()`)) === want, `thông báo của trình duyệt: ${lang}`, await t.ev(`window.notes`));
  }
  await open("bot");
  ok((await gapY(".row", ".bot-card")) >= 12, "Quản trị viên: thẻ Chống bot không dính hàng phía trên", await gapY(".row", ".bot-card"));
  await t.shot("bot-card");
  const speed = `(() => { const r = [...document.querySelectorAll(".settings .row")]
    .find((x) => /^(Tốc độ|Speed)/.test(x.textContent)); 
    return Math.round(r.getBoundingClientRect().top - r.closest(".s-body").getBoundingClientRect().top); })()`;
  for (const w of [1440, 390]) {
    await open("gen", { w });
    const before = await t.ev(speed);
    ok(await t.until(`!document.querySelector(".settings .row .sk-blk")`, 8000), `${w}: danh sách giọng đã tải`);
    const after = await t.ev(speed);
    ok(Math.abs(after - before) <= 1, `${w}: dòng Giọng nói không đẩy dòng dưới`, [before, after]);
  }
  await open("keys", { lang: "en" });
  const keys = await t.ev(`document.querySelector(".sy-keys").innerText`);
  ok(/Upload files\s*⌘U/.test(keys), "bảng phím tắt có ⌘U", keys);
  ok(!t.logs.length, "không lỗi JavaScript", t.logs);
} catch (e) { ok(false, "chạy hết bài", e.message); }
finally { t.close(); srv.close(); bundle.remove(); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
