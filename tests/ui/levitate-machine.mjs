// Quyền và điều khiển máy của Levitate bằng thành phần THẬT (menu quyền, dòng trạng thái, khung Trình duyệt, khung
// Màn hình, mục Quyền của Cài đặt) trong Chrome ẩn; app do tests/lib/deskfake.mjs đóng vai, API do bài thử đóng vai.
// - Trên web: bốn mức, Toàn quyền đứng riêng và nói rõ chỉ gồm Chrome. Trong app: mức đang hiện là điều máy nói; hạ thì
//   báo máy ngay, lên Toàn quyền thì máy hỏi bằng thẻ của nó, từ chối thì không đổi gì. App bản cũ: không chọn được.
// - Phiên mới hạ mức trước khi có mã: máy được báo trước khi lượt đầu tiên chạy.
// - Dòng trạng thái: nói đang làm gì, tạm dừng, chạy tiếp, dừng, nhật ký, về Tự động; chữ đổi mà ô soạn đứng yên.
// Chạy tay: node tests/ui/levitate-machine.mjs   SHOTS=<thư mục>: giữ ảnh.
import { deskFake } from "../lib/deskfake.mjs";
import { openLev, sleep } from "../lib/levbundle.mjs";

const NOW = Date.now(), J = JSON.stringify;
const LANE = { paired: true, connected: true, via: "web", off: false, mine: true, acting: false, paused: false,
  tab: null, last: null, far: false, holds: true };
const DEV = { id: "c1", name: "Chrome ở nhà", browser: "Google Chrome", createdAt: NOW, lastSeen: NOW, connected: true,
  active: true, scope: "group", tab: null, acting: false, paused: false, last: null, version: "1.2.2", surface: "web" };
const EXT = { allowed: true, connected: true, devices: [DEV], target: "user", mine: true, here: "web", latest: "1.2.2",
  surfaces: { web: LANE, desktop: { ...LANE, via: null, paired: false, connected: false } }, task: null, log: [] };
let ext = EXT, prefs = { classify: true, sync: true, allowBypass: true, permMode: "auto", suggest: true,
  archiveAfter: 0,
  style: "auto", cookies: "keep", siteAsk: false, sites: [], blocked: [] };
const api = (m, u, b) => {
  if (u.pathname === "/api/caps") return { caps: { mine: true, browse: true }, locks: {}, runner: null, paired: true };
  if (u.pathname === "/api/code/prefs") return m === "PATCH" ? (prefs = { ...prefs, ...b }) : prefs;
  if (u.pathname === "/api/browser/ext") return m === "GET" ? ext : b.op === "prefer" ? { ...ext } : { ok: true };
  if (u.pathname === "/api/agent") return [400, { error: "bài thử chỉ cần thân yêu cầu" }];
  if (u.pathname === "/api/ws") return { available: true, running: true };
  return undefined;
};
const L = await openLev(`
import { createRoot } from "react-dom/client";
import { useRef, useState } from "react";
import { PermMenu } from "./ui/codespace/machine/permmenu";
import { LiveBar } from "./ui/codespace/machine/livebar";
import { ScreenPane } from "./ui/codespace/machine/screen";
import { BrowserWork } from "./ui/codespace/machine/browserwork";
import { LeadSlot } from "./ui/codespace/frame/where";
import { PermTab } from "./ui/codespace/machine/permtab";
import { useCodePrefs, saveCodePrefs } from "./ui/codesync";
import { streamAgent } from "./ui/wsclient";
import { setUserScope } from "./ui/userscope";
import { I18n, useLangVer } from "./ui/i18n";
import { usePref } from "./ui/store";
setUserScope("U1");
Object.assign(window, { did: [], step: (name, input = {}, o = {}) => ({ k: "tool", id: "s", name,
  input, ...o }) });
const note = (k) => (...a) => { window.did.push([k, ...a]); };
window.turn = (sid) => streamAgent({ sid, text: "x" }, () => {}, new AbortController().signal)
  .catch((e) => { window.did.push(["lỗi", e.message]); });
function Prefs() { const cp = useCodePrefs(); return cp && <PermTab cp={cp} save={saveCodePrefs} say={note("say")} />; }
function App() {
  const [o, set] = useState({ v: "perm", sid: 5, mode: "auto", bypass: true, busy: true, step: null, cloud: true });
  [, window.setLang] = usePref("uilang", "vi");
  useLangVer();
  window.put = (p) => set((x) => ({ ...x, ...p }));
  window.now = o;
  const card = useRef(null);
  const c = { sid: o.sid, busy: o.busy, step: o.step, perm: { mode: o.mode,
    set: (m) => { note("mode")(m); window.put({ mode: m }); } },
    desk: !!window.synchroDesktop, folder: null, narrow: false, say: note("say"), stop: note("stop"),
    openPane: note("pane"), openSettings: note("settings") };
  const foot = <div ref={card} className="ag-composer-shell cs-composer" data-testid="box"
    style={{ minHeight: 96, display: "flex", alignItems: "end", border: "1px solid var(--border)", borderRadius: 16,
      padding: 8, background: "var(--card)" }}>
    <PermMenu sid={o.sid} mode={o.mode} allow={o.allow ?? []} setMode={c.perm.set} resetAllow={note("reset")}
      bypass={o.bypass} say={c.say} over={card} /></div>;
  return <div className="cs-root" style={{ height: "100vh", display: "flex", flexDirection: "column" }}><I18n />
    {o.v === "perm" && <main style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
      <div className="cs-dock" style={{ padding: 16 }}>{foot}<LiveBar c={c} /></div></main>}
    {o.v === "screen" && <div className="cs-pane-in" style={{ flex: 1, display: "flex", maxWidth: 560 }}>
      <ScreenPane sid={o.sid} active say={c.say} c={c} hold={!!o.hold} /></div>}
    {o.v === "browser" && <div className="cs-pane-in" style={{ flex: 1, display: "flex", maxWidth: 560 }}>
      <BrowserPaneHost><BrowserWork c={c} sid={5} visible cloud={o.cloud} autoOpen setAutoOpen={() => {}}
        goto="" onGoto={() => {}} /></BrowserPaneHost></div>}
    {o.v === "set" && <div className="cs-setdlg" style={{ margin: 16, height: "auto" }}><div className="cs-setdlg-body">
      <div className="p-6"><div className="cs-setdlg-stack"><Prefs /></div></div></div></div>}
  </div>;
}
// Đầu khung thật (frame/panehost.tsx) đưa chỗ cho nút chọn trình duyệt.
function BrowserPaneHost({ children }) {
  const [lead, setLead] = useState(null);
  return <LeadSlot.Provider value={lead}><div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
    <div ref={setLead} style={{ display: "flex", justifyContent: "flex-end", padding: 8 }} />{children}</div>
  </LeadSlot.Provider>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`, { port: 9653, api, name: "lev-machine",
  css: ["machine", "ui/styles/codeview.css", "ui/codespace/desk/codedesk.css"] });
const { t, ev, until, ok, click } = L;
const id = (x) => `document.querySelector('[data-testid="${x}"]')`;
const TRIG = id("permissions-selector-trigger"), row = (k) => id(`permissions-preset-option-${k}`);
const put = async (p) => { await ev(`put(${J(p)})`); await sleep(120); };
const text = (q) => ev(`document.querySelector(${J(q)})?.innerText.replace(/\\s+/g, " ").trim() ?? null`);
const did = () => ev("window.did.splice(0)");
const shown = () => ev(`${TRIG}?.dataset.mode ?? null`);
const deskCalls = (n) => ev(`window.__deskCalls.filter((c) => c[0] === ${J(n)}).map((c) => c[1])`);
const posts = () => L.got.filter((x) => x.method === "POST" && x.url === "/api/browser/ext").map((x) => x.body);
/** Prism tự ghi nền đang vẽ lên <html>; ở đây không có Prism nên ghi hộ. */
const theme = (v, world) => ev(`document.documentElement.dataset.agCsTheme = "${v}";
  document.documentElement.dataset.agCsPalette = ${J(world ?? "obsidian")}; applyHostTheme("${v}")`);
const shot = async (name, sizes = [[1440, 900]]) => {
  if (!process.env.SHOTS) return;
  for (const [w, h] of sizes) for (const th of ["light", "dark"]) for (const lang of ["vi", "en"]) {
    await t.size(w, h); await theme(th); await ev(`setLang("${lang}")`); await sleep(350);
    await t.shot(`${name}-${w}-${th}-${lang}`);
  }
  for (const th of ["light", "dark"]) {
    await t.size(1440, 900); await theme(th, "warm"); await ev(`setLang("vi")`); await sleep(350);
    await t.shot(`${name}-warm-${th}`);
  }
  await theme("light"); await sleep(150);
};
const ALL = [[1440, 900], [1024, 768], [390, 844]];
const pick = async (k) => { await click(TRIG); await sleep(150); await click(row(k)); await sleep(250); };

console.log("1. Menu quyền trên web");
await t.size(1440, 900);
await theme("light");
ok(await shown() === "auto", "mặc định Tự động", await shown());
await click(TRIG);
await sleep(200);
ok((await ev(`[...document.querySelectorAll('[role="menuitemradio"]')].map((x) => x.dataset.testid.split("-").pop())`))
  .join() === "ask,edits,auto,full", "bốn mức, Toàn quyền đứng cuối");
ok(/Chrome của bạn/.test(await text(".cs-perm-full")) && /máy Mac/.test(await text(".cs-perm-note"))
  && await ev(`document.querySelector(".cs-perm-note a").getAttribute("href")`) === "/download",
"nói rõ chỉ gồm Chrome, ứng dụng và màn hình cần app", await text(".cs-perm-full"));
await shot("quyen-web", ALL);
await click(row("full"));
await sleep(200);
ok(J((await did())[0]) === J(["mode", "full"]) && await shown() === "full", "chọn là áp ngay cho phiên");
await put({ mode: "auto", bypass: false });
await click(TRIG);
ok(await ev(`["auto", "full"].every((k) => document.querySelector('[data-testid="permissions-preset-option-' + k + '"]')
  .getAttribute("aria-disabled") === "true")`), "tắt chế độ Tự động ở Cài đặt: Tự động và Toàn quyền cùng khóa");
await did();
await click(row("full"));
ok(!(await did()).length, "bấm vào mức bị khóa: không đổi gì");
await t.key("Escape");
await put({ bypass: true, v: "set" });
await t.size(390, 844);
await sleep(300);
const seg = await ev(`[...document.querySelector('.cs-setdlg-seg:has(>[data-value="full"])').children]
  .map((b) => b.getBoundingClientRect()).map((r) => [Math.round(r.top), Math.round(r.width)])`);
ok(seg.length === 4 && seg[0][0] === seg[1][0] && seg[2][0] === seg[3][0] && seg[2][0] > seg[0][0]
  && new Set(seg.map((x) => x[1])).size === 1, "điện thoại: bốn mức mặc định xếp hai hàng đều nhau", seg);
await shot("mac-dinh-web", [[390, 844]]);
await t.size(1440, 900);
await put({ v: "perm" });

console.log("\n2. Dòng trạng thái khi làm trong Chrome");
{
  const top = () => ev(`${id("box")}.getBoundingClientRect().top`);
  ext = { ...EXT, target: "synchro" };
  await ev(`put({ step: step("browser_click", { ref: 1, browser: "synchro" }) })`);
  await sleep(900);
  ok(!await ev(`!!${id("cs-live")}`), "trình duyệt của Synchro: không có dòng này");
  const act = (o) => ({ ...EXT, surfaces: { ...EXT.surfaces, web: { ...LANE, acting: true,
    last: { kind: "click", label: "Gửi", at: Date.now() }, ...o } },
  log: [{ s: "web", d: "c1", kind: "click", label: "Gửi", at: NOW }, { s: "web", d: "c1", kind: "navigate",
    label: "https://shop.vi-du.vn/don", at: NOW - 4000 }] });
  ext = act();
  await ev(`put({ step: step("browser_click", { ref: 1, browser: "user" }) })`);
  ok(await until(`${id("cs-live")}?.innerText.includes("Đang bấm Gửi trong Chrome")`),
    "nói đang làm gì bằng lời thường",
    await text('[data-testid="cs-live"]'));
  const y0 = await top();
  ext = act({ last: { kind: "type", label: "một đoạn chữ rất dài ".repeat(20), at: Date.now() } });
  ok(await until(`${id("cs-live")}?.innerText.includes("Đang gõ")`) && await top() === y0,
    "chữ đổi, dài bao nhiêu cũng một hàng: ô soạn đứng yên", [y0, await top()]);
  ok(await ev(`${id("cs-live")}.getBoundingClientRect().bottom <= ${id("box")}.getBoundingClientRect().top`),
    "nằm ngay trên ô soạn");
  ok(!await ev(`!!${id("cs-live-auto")}`), "đang ở Tự động: không có nút Về Tự động");
  await put({ mode: "full" });
  await shot("dong-trang-thai", ALL);
  await click(id("cs-live-log"));
  ok(await until(`document.querySelectorAll(".cs-mlog li").length === 2`)
    && /Mở shop\.vi-du\.vn/.test(await text(".cs-mlog")), "nhật ký các thao tác vừa làm", await text(".cs-mlog"));
  await shot("nhat-ky", ALL);
  await t.key("Escape");
  await did(); L.got.length = 0;
  await click(id("cs-live-pause"));
  await sleep(200);
  ok(J(posts()) === J([{ op: "pause", surface: "web" }]), "Tạm dừng tới tiện ích, đúng kết nối Web", posts());
  ext = act({ acting: false, paused: true, far: true });
  ok(await until(`!!${id("cs-live-resume")}`), "đang tạm dừng: nút thành Tiếp tục");
  await click(id("cs-live-resume"));
  await sleep(200);
  ok(posts().at(-1).op === "resume", "chạy tiếp được từ đây", posts());
  ext = act({ acting: false, paused: true, far: false });
  ok(await until(`${id("cs-live")}?.innerText.includes("bấm Tiếp tục ở đó") && !${id("cs-live-resume")}`),
    "người dùng tạm dừng trong Chrome: chỉ chạy tiếp ở Chrome");
  await click(id("cs-live-auto"));
  await sleep(150);
  ok(J(await did()) === J([["mode", "auto"]]), "Về Tự động: một cú bấm");
  await click(id("cs-live-stop"));
  await sleep(200);
  ok((await did())[0][0] === "stop" && posts().at(-1).op === "stop", "Dừng: dừng lượt và trả Chrome", posts());
  await click(id("cs-live-watch"));
  ok(J(await did()) === J([["pane", "browser"]]), "Xem: mở khung Trình duyệt");
  await put({ busy: false });
  ok(!await ev(`!!${id("cs-live")}`), "hết lượt: dòng biến mất");
}

console.log("\n3. Khung Trình duyệt");
{
  ext = EXT;
  L.got.length = 0;
  await put({ v: "browser", busy: false, step: null });
  ok(await until(`document.querySelector(".cs-bw")?.dataset.view === "user"`), "đang chọn Chrome: khung nói về Chrome");
  ok(/Đã kết nối/.test(await text(".cs-bw-h")) && /Chrome ở nhà/.test(await text(".cs-bw-c")), "tên và trạng thái",
    await text(".cs-bw"));
  await shot("trinh-duyet", ALL);
  await click(id("cs-bw-set"));
  ok(J(await did()) === J([["settings", "ext"]]), "mở đúng mục Extension của Cài đặt");
  await click(id("cs-bw-synchro"));
  await sleep(200);
  ok(posts().some((b) => b.op === "prefer" && b.mine === false), "đổi trình duyệt: ghi lựa chọn của tài khoản",
    posts());
  ext = { ...EXT, connected: false, devices: [], surfaces: { web: { ...LANE, via: null, paired: false,
    connected: false }, desktop: EXT.surfaces.desktop } };
  await put({ v: "perm" });
  await put({ v: "browser", cloud: false });
  ok(await until(`/Kết nối Chrome của bạn/.test(document.querySelector(".cs-bw-c")?.innerText)`)
    && await ev(`${id("cs-bw-synchro")}.disabled`), "không có workspace, chưa ghép: hiện các bước kết nối",
  await text(".cs-bw"));
  await shot("trinh-duyet-chua-ghep", [[1440, 900], [390, 844]]);
  ext = EXT;
}

console.log("\n4. Trong app Mac");
const inApp = async (o) => {
  const { identifier } = await t.P("Page.addScriptToEvaluateOnNewDocument", { source: deskFake({ turn: true,
    shell: { panel: null, panels: ["terminal", "computer"], fullscreen: false, slot: true }, ...o }) });
  await L.open();
  await theme("light");
  await sleep(300);
  return () => t.P("Page.removeScriptToEvaluateOnNewDocument", { identifier });
};
{
  const off = await inApp({ machine: { granted: true }, plugins: [{ id: "p", name: "Kho ghi chú", kind: "mcp", on: true,
    tools: 4 }] });
  ok(await until(`${TRIG}?.dataset.mode === "full"`), "máy đã bật: phiên hiện Toàn quyền dù trang nhớ Tự động",
    await shown());
  await click(TRIG);
  await sleep(150);
  ok(!await ev(`!!document.querySelector(".cs-perm-note")`) && /màn hình/.test(await text(".cs-perm-full")),
    "trong app: nói đủ tệp, ứng dụng, màn hình, không mời tải app", await text(".cs-perm-full"));
  ok(/hỏi lại/.test(await text('[data-testid="permissions-preset-option-auto"]'))
    && /việc nguy hiểm/.test(await text(".cs-perm-full")), "trong app: Tự động và Toàn quyền nói đúng khi nào còn hỏi",
    await text(".cs-perm"));
  await shot("quyen-app");
  await did();
  await click(row("auto"));
  await sleep(250);
  ok(J(await deskCalls("machine.lower")) === J([["code-5"]]) && await shown() === "auto",
    "hạ mức: báo máy ngay, đúng phiên",
    await deskCalls("machine.lower"));
  await did();
  await ev("__deskCard(false)");
  await pick("full");
  ok(J(await deskCalls("machine.askFull")) === J([["code-5"]]) && await shown() === "auto"
    && !(await did()).some((x) => x[0] === "mode"), "lên lại: máy hỏi bằng thẻ của nó; từ chối thì không đổi gì");
  await ev("__deskCard(true)");
  await pick("full");
  ok(await shown() === "full", "đồng ý trên thẻ: phiên về Toàn quyền");

  // Phiên mới chưa có mã.
  await put({ sid: null });
  ok(await shown() === "full", "phiên mới: mặc định của máy");
  await pick("edits");
  ok(await shown() === "edits" && (await deskCalls("machine.lower")).length === 1,
    "hạ trước khi có mã: hiện mức vừa chọn");
  L.got.length = 0;
  await put({ sid: 9 });
  await ev("void turn(9)");
  for (let i = 0; i < 60 && !L.got.some((x) => x.url === "/api/agent"); i++) await sleep(100);
  const lowered = await deskCalls("machine.lower");
  ok(lowered.length === 2 && lowered[1][0] === "code-9", "trước lượt đầu tiên: máy được báo hạ mức của phiên vừa tạo",
    lowered);
  const body = L.got.find((x) => x.url === "/api/agent")?.body;
  ok(J(body?.desktop) === J({ device: "dk_1", free: true }),
    "lượt không mở thư mục: vẫn kèm máy, nói rõ là không có thư mục",
    body);

  await put({ sid: 5, busy: true, mode: "auto" });
  await ev(`put({ step: step("app_ui", { action: "tree", app: "Ghi chú" }) })`);
  ok(await until(`!!${id("cs-live")}`), "chạm vào ứng dụng: dòng trạng thái hiện");
  await ev(`put({ step: step("app_ui", { action: "press", path: ["Lưu"] }) })`);
  ok(await until(`${id("cs-live")}?.innerText.includes("Đang chọn Lưu ở Ghi chú")`),
    "chọn lệnh: nói lệnh nào, trong ứng dụng nào",
    await text('[data-testid="cs-live"]'));
  await shot("dong-trang-thai-app");
  await click(id("cs-live-pause"));
  await ev(`__deskSet({ phase: "paused" })`);
  ok((await deskCalls("pause")).length === 1 && await until(`!!${id("cs-live-resume")}`),
    "tạm dừng bằng đúng nút của app");
  await click(id("cs-live-resume"));
  ok((await deskCalls("askResume")).length === 1, "chạy tiếp: app hỏi trong cửa sổ của nó");
  await ev(`__deskSet({ phase: "online" })`);
  await did();
  await click(id("cs-live-watch"));
  ok(J(await did()) === J([["pane", "screen"]]), "Xem: mở khung Màn hình");
  await click(id("cs-live-auto"));
  await sleep(200);
  ok((await deskCalls("machine.lower")).at(-1)[0] === "code-5" && !(await ev(`!!${id("cs-live-auto")}`)),
    "Về Tự động: máy hạ mức của phiên này");

  await put({ v: "screen", busy: false, step: null });
  ok(await until(`window.__deskSlot?.panel === "computer"`), "khung Màn hình: app đặt ảnh thật vào đúng chỗ",
    await ev("__deskSlot"));
  ok(/Tự động/.test(await text(".cs-scr-h")), "nói phiên đang ở mức nào", await text(".cs-scr-h"));
  await click(id("cs-screen-servers"));
  ok(await until(`/Kho ghi chú/.test(document.querySelector(".cs-scr-m")?.innerText)`), "danh sách máy chủ trên máy");
  const [sw, name] = await ev(`[".cdk-sw", ".cdk-t"].map((q) => {
    const r = document.querySelector(".cs-scr-m " + q).getBoundingClientRect(); return [r.left, r.right, r.width]; })`);
  ok(sw[2] > 20 && sw[0] >= name[1], "mỗi máy chủ một hàng: tên bên trái, công tắc bên phải", [sw, name]);
  await shot("man-hinh", ALL);
  await put({ hold: true });
  ok(await until("window.__deskSlot === null"), "đang kéo bề rộng: ảnh tạm cất");

  await put({ v: "set" });
  ok(await until(`${id("cs-set-full")}?.innerText.includes("Bỏ toàn quyền")`),
    "Cài đặt: Toàn quyền của máy này đang bật");
  ok(!await ev(`[...document.querySelectorAll(".cs-setdlg button")].some((b) => b.innerText.trim() === "Toàn quyền")`),
    "Quyền mặc định trong app chỉ có ba mức");
  await shot("cai-dat-quyen", ALL);
  await click(id("cs-set-full"));
  ok(await until(`${id("cs-set-full")}?.innerText.trim() === "Bật"`)
    && (await deskCalls("machine.turnOff")).length === 1,
    "bỏ Toàn quyền của cả máy");
  await off();
}
{
  const off = await inApp({});
  await put({ mode: "full" });
  ok(await shown() === "auto", "app bản cũ: không hiện Toàn quyền mà máy không hề có", await shown());
  await click(TRIG);
  await did();
  await click(row("full"));
  ok(!(await did()).length && /Cập nhật Synchro/.test(await text(".cs-perm-full")), "không chọn được, nói cần cập nhật",
    await text(".cs-perm-full"));
  await off();
}
await L.end();
