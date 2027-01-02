// Mục Extension trong Cài đặt của Levitate, bằng hộp thoại THẬT trong Chrome ẩn, API do bài thử đóng vai:
// - Một tiện ích, hai kết nối Web và Desktop: trạng thái, bật tắt từng kết nối, kết nối ở đây đứng trước.
// - Đổi tên trình duyệt (bấm Lưu hay Enter, Esc chỉ bỏ sửa), ngắt phải bấm hai lần, ghép thêm hiện mã.
// - Bản mới: nói đúng trình duyệt nào còn cũ. Hoạt động gần đây bằng lời thường. Ô tìm cài đặt tìm được cả mục này.
// Chạy tay: node tests/ui/levitate-ext.mjs   SHOTS=<thư mục>: giữ ảnh.
import { openLev, sleep } from "../lib/levbundle.mjs";

const NOW = Date.now(), J = JSON.stringify;
const LANE = { paired: true, connected: true, via: "web", off: false, mine: true, acting: false, paused: false,
  tab: null, last: null, far: false, holds: true };
const dev = (id, surface, o) => ({ id, name: `Chrome ${id}`, browser: "Google Chrome", createdAt: NOW, lastSeen: NOW,
  connected: true, active: true, scope: "group", tab: null, acting: false, paused: false, last: null, version: "1.2.2",
  surface, ...o });
const base = () => ({ allowed: true, connected: true, target: "user", mine: true, here: "web", latest: "1.2.2",
  task: null,
  devices: [dev("a", "web", { name: "Chrome ở nhà", version: "1.1.0" }),
    dev("b", "desktop", { name: "Edge cơ quan", connected: false, lastSeen: NOW - 864e5 * 2, scope: "all" })],
  surfaces: { web: { ...LANE, acting: true, tab: { title: "Đơn hàng", url: "https://shop.vi-du.vn/don" } },
    desktop: { ...LANE, via: null, connected: false, last: { kind: "click", label: "Gửi", at: NOW - 6e4 } } },
  log: [{ s: "web", d: "a", kind: "click", label: "Gửi đơn", at: NOW - 3000 },
    { s: "desktop", d: "b", kind: "navigate", label: "https://mail.vi-du.vn/thu", at: NOW - 6e4 }] });
let st = base(), caps = { mine: false, browse: true }, locks = {};
const api = (m, u, b) => {
  if (u.pathname === "/api/caps") {
    if (m !== "GET") caps = { ...caps, ...b };
    return { caps, locks, runner: null, paired: st.devices.length > 0 };
  }
  if (u.pathname === "/api/code/prefs") return { classify: true, sync: true, allowBypass: true, permMode: "auto",
    suggest: true, archiveAfter: 0, style: "auto", cookies: "keep", siteAsk: false, sites: [], blocked: [] };
  if (u.pathname !== "/api/browser/ext") return undefined;
  if (m === "GET") return st;
  if (b.op === "code") return { code: "ABCD-EFGH", expiresAt: Date.now() + 6e5, surface: "web" };
  if (b.op === "off") st = { ...st, surfaces: { ...st.surfaces, [b.surface]: { ...st.surfaces[b.surface],
    off: b.off } } };
  if (b.op === "remove") st = { ...st, devices: st.devices.filter((d) => d.id !== b.id) };
  if (b.op === "rename") st = { ...st, devices: st.devices.map((d) => (d.id === b.id ? { ...d, name: b.name } : d)) };
  return b.op === "stop" ? { ok: true } : st;
};
const L = await openLev(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { SettingsDialog } from "./ui/codespace/settingsdialog";
import { setUserScope } from "./ui/userscope";
import { I18n, useLangVer } from "./ui/i18n";
import { usePref } from "./ui/store";
setUserScope("U1");
Object.assign(window, { said: [], shut: 0 });
function App() {
  const [k, set] = useState(0);
  [, window.setLang] = usePref("uilang", "vi");
  useLangVer();
  window.again = () => set((x) => x + 1);
  return <div className="cs-root"><I18n /><SettingsDialog key={k} start="ext"
    nSessions={3} say={(m) => window.said.push(m)}
    onClose={() => { window.shut++; }} onClearAll={async () => {}} /></div>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`, { port: 9654, api, name: "lev-ext", css: ["machine", "ui/styles/codeview.css"] });
const { t, ev, until, ok, click } = L;
const body = `document.querySelector('[data-syn-tab]')`,
  txt = () => ev(`${body}?.innerText.replace(/\\s+/g, " ") ?? ""`);
const btn = (s, i = 0) => `[...${body}.querySelectorAll("button")].filter((b) => b.innerText.trim() === ${J(s)})[${i}]`;
const ops = () => L.got.filter((x) => x.method === "POST" && x.url === "/api/browser/ext").map((x) => x.body);
const last = () => ops().at(-1);
/** Prism tự ghi nền đang vẽ lên <html>; ở đây không có Prism nên ghi hộ. */
const theme = (v, world) => ev(`document.documentElement.dataset.agCsTheme = "${v}";
  document.documentElement.dataset.agCsPalette = ${J(world ?? "obsidian")}; applyHostTheme("${v}")`);
const shot = async (name) => {
  if (!process.env.SHOTS) return;
  for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) for (const th of ["light", "dark"])
    for (const lang of ["vi", "en"]) {
      await t.size(w, h); await theme(th); await ev(`setLang("${lang}")`); await sleep(350);
      await t.shot(`${name}-${w}-${th}-${lang}`);
    }
  for (const th of ["light", "dark"]) {
    await t.size(1440, 900); await theme(th, "warm"); await ev(`setLang("vi")`); await sleep(350);
    await t.shot(`${name}-warm-${th}`);
  }
  await theme("light"); await sleep(200);
};

await t.size(1440, 900);
await theme("light");
console.log("1. Hai kết nối");
ok(await until(`${body}?.innerText.includes("Chrome ở nhà")`), "mục Extension mở thẳng", await txt());
const names = await ev(`[...${body}.querySelectorAll('[role="switch"]')].map((x) => x.getAttribute("aria-label"))`);
ok(names.length === 3 && names[2] === "Ưu tiên Chrome của bạn",
  "Web và Desktop mỗi bên một công tắc, thêm công tắc ưu tiên",
  names);
const all = await txt();
ok(all.indexOf("Web") < all.indexOf("Tại đây") && all.indexOf("Tại đây") < all.indexOf("Edge cơ quan"),
  "kết nối ở đây đứng trước, trình duyệt nằm dưới kết nối của nó", all);
ok(/shop\.vi-du\.vn/.test(all), "đang làm: nói trang nào");
ok(/Bấm Gửi đơn/.test(all) && /Mở mail\.vi-du\.vn/.test(all), "hoạt động gần đây bằng lời thường");
ok(/Chrome ở nhà đang dùng bản cũ/.test(all) && !/Edge cơ quan đang dùng/.test(all),
  "có bản mới: gọi tên đúng trình duyệt cũ");
ok(await ev(`!!${body}.querySelector('a[download][href="/api/browser/ext/download"]')`), "tải bản mới ngay tại đây");
await shot("extension");
await click(btn("Dừng"));
await until(`${L.got.length} >= 0`);
await sleep(200);
ok(last()?.op === "stop" && last().surface === "web", "Dừng đúng kết nối đang làm", last());
await click(`${body}.querySelectorAll('[role="switch"]')[1]`);
await sleep(300);
ok(J([last().op, last().surface, last().off]) === J(["off", "desktop", true]), "tắt riêng kết nối Desktop", last());
ok(await ev(`${body}.querySelectorAll('[role="switch"]')[0].getAttribute("aria-checked")`) === "true"
  && await ev(`${body}.querySelectorAll('[role="switch"]')[1].getAttribute("aria-checked")`) === "false",
    "kết nối Web còn nguyên");

console.log("\n2. Trình duyệt đã ghép");
await click(btn("Đổi tên"));
const field = `${body}.querySelector(".cs-ext-d input")`;
ok(await ev(`document.activeElement === ${field}`), "đổi tên: ô chữ nhận bàn phím ngay");
await ev(`${field}.select()`);
await t.type("Máy bàn");
const n0 = ops().length;
await t.key("Escape");
await sleep(150);
ok(ops().length === n0 && !await ev(`!!${field}`) && await ev("shut") === 0, "Esc: chỉ bỏ sửa tên, hộp thoại còn mở");
await click(btn("Đổi tên"));
await ev(`${field}.select()`);
await t.type("Máy bàn");
await click(btn("Lưu"));
ok(await until(`${body}.innerText.includes("Máy bàn")`) && J([last().op, last().id, last().name]) === J(["rename", "a",
  "Máy bàn"]),
  "lưu tên mới", last());
const n1 = ops().length;
await click(btn("Ngắt kết nối"));
ok(ops().length === n1 && await ev(`!!(${btn("Bấm lần nữa để ngắt")})`), "ngắt: lần bấm đầu chỉ hỏi lại");
await click(btn("Bấm lần nữa để ngắt"));
ok(await until(`!${body}.innerText.includes("Máy bàn đang")`) && last().op === "remove" && last().id === "a",
  "bấm lần nữa mới ngắt",
  last());

console.log("\n3. Ghép và ưu tiên");
await click(btn("Ghép thêm"));
await until(`${body}.querySelector(".cs-ext-p")?.innerText.length > 5`);
if (!/ABCD/.test(await txt())) await ev(`[...${body}.querySelectorAll(".cs-ext-p button")].at(0)?.click()`);
ok(await until(`/ABCD-?\\s?EFGH/.test(${body}.innerText)`), "ghép thêm: hiện mã để dán vào tiện ích", await txt());
await shot("extension-ghep");
await click(`${body}.querySelectorAll('[role="switch"]')[2]`);
await sleep(300);
ok(L.got.some((x) => x.url === "/api/caps" && x.method !== "GET" && x.body.mine === true),
  "Ưu tiên Chrome của bạn: lưu theo tài khoản",
  L.got.filter((x) => x.url === "/api/caps"));

console.log("\n4. Tìm, chưa ghép, bị khóa");
await ev(`${body}.querySelector("input[data-testid='cs-set-find']").focus()`);
await t.type("bản mới nhất");
await sleep(300);
ok(/Tiện ích Synchro/.test(await txt()) && !/Quyền dùng tab/.test(await txt()), "ô tìm cài đặt tìm được trong mục này",
  await txt());
st = { ...base(), connected: false, devices: [], log: [], surfaces: { web: { ...LANE, via: null, paired: false,
  connected: false },
  desktop: { ...LANE, via: null, paired: false, connected: false } } };
await L.open();
await theme("light");
ok(await until(`${body}?.innerText.includes("Chưa có thao tác nào")`) && await ev(`!!(${btn("Ghép nối")})`),
  "chưa ghép: mời ghép nối");
await click(btn("Ghép nối"));
await sleep(300);
await shot("extension-chua-ghep");
await t.size(390, 844);
await L.open();
await until(`${body}?.innerText.includes("Chưa có thao tác nào")`);
const tab = await ev(`(() => { const b = document.querySelector('[data-testid="cs-set-tab-ext"]');
  const r = b.getBoundingClientRect(), s = b.parentElement.getBoundingClientRect();
  return [r.left >= s.left, r.right <= s.right]; })()`);
ok(tab.every(Boolean), "điện thoại: mở thẳng mục này thì thẻ của nó nằm trong tầm mắt", tab);
const sw = await ev(`(() => { const r = ${body}.querySelectorAll('[role="switch"]'), e = r[r.length - 1];
  const a = e.closest(".cs-setdlg-row").querySelector(".cs-setdlg-row-t").getBoundingClientRect();
  return e.getBoundingClientRect().left >= a.right; })()`);
ok(sw, "điện thoại: công tắc đứng cạnh chữ của nó, không rơi xuống dòng riêng");
await t.size(1440, 900);
locks = { mine: "admin" };
await L.open();
ok(await until(`${body}?.innerText.includes("Quản trị viên chưa cho")`),
  "quản trị viên khóa: nói rõ, không có nút nào bấm vào vô ích");
await L.end();
