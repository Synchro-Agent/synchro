// Trạng thái chụp theo tên cho hai trang: replica gốc của upstream (workbench/replica.html, cổng 3390) và /code của
// Levitate. Mỗi trạng thái là một hàm (tab, ctx) đưa trang tới đúng trạng thái đó bằng thao tác người dùng (bấm, phím);
// chỉ gọi API của Prism khi không có đường bấm tương đương, và khi đó ghi lại trong kết quả. Tên trạng thái dùng chung
// cho ảnh -goc và -levitate.
//
// Replica luôn mở với ?prism=1: nút "Prism 实时注入" của chính replica được bật (replica tự nạp /api/prism-inject.js
// với cfg mẫu của nó: zh-CN, motion ultra). Mỗi trạng thái mở một tab MỚI: daemon chỉ gắn vào tab mới ở lần quét kế
// tiếp, sau khi replica đã tự tiêm, nên payload của Antigravity với config.json của bản cài mới giao sau cùng và thắng
// (cùng cách Prism gắn vào một cửa sổ Antigravity đang mở). Nếu điều hướng trong tab cũ thì script đầu trang của daemon
// chạy trước và cfg mẫu của replica thắng. Ảnh chỉ chụp khi trang đã mang cfg của bộ tiêm thật (ctx.injectedCfg) và đã
// có Dock, để replica và Levitate được so trên cùng một cấu hình.
import { sleep, waitFor } from "./lib.mjs";

export const PRISM_READY = `!!(window.__agPrism || window.__agClaudeStyle)
  && document.documentElement.getAttribute('data-ag-cs-style') === '1'`;

const api = "(window.__agPrism || window.__agClaudeStyle)";
/** Tóm tắt trạng thái Prism trên trang để ghi kèm mỗi ảnh. */
export const PRISM_BRIEF = `(() => { const s = ${api}?.getState?.(); const c = (s && s.cfg) || {};
  return { attached: !!s, language: c.language, motionLevel: c.motionLevel, palette: c.palette,
    theme: document.documentElement.getAttribute('data-ag-cs-theme'),
    dock: !!window.__agPrismDock, dockOpen: !!window.__agPrismDock?.getState?.()?.open,
    settingsPanel: !!window.__agPrismSettingsPanel, homeStudio: !!window.__agPrismHomeStudioPanel }; })()`;

/** Tâm của phần tử đầu tiên khớp biểu thức JS (trả [x, y] hoặc null). */
export const centerOf = (tab, expr) => tab.ev(`(() => { const e = ${expr}; if (!e) return null;
  e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect();
  return b.width && b.height ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);

export async function clickExpr(tab, expr, what = expr) {
  const at = await centerOf(tab, expr);
  if (!at) throw new Error("không thấy để bấm: " + what);
  await tab.click(at[0], at[1]);
}

/** Đợi bộ tiêm thật giao xong: Dock có mặt và cfg trong trang trùng config.json của bộ tiêm (ngôn ngữ). */
export async function awaitInjector(tab, ctx, ms = 45000) {
  const want = JSON.stringify(ctx.injectedCfg?.language ?? "");
  return Boolean(await tab.until(`!!window.__agPrismDock && ${api}?.getState?.()?.cfg?.language === ${want}`, ms));
}

/** Đợi Prism gắn xong rồi đợi DOM đứng yên (MutationObserver đếm số thay đổi trong 600 ms). */
export async function settlePrism(tab, ms = 30000) {
  const ok = await tab.until(PRISM_READY, ms);
  await waitFor(() => tab.ev(`new Promise((ok) => { let n = 0;
    const mo = new MutationObserver((l) => { n += l.length; });
    mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
    setTimeout(() => { mo.disconnect(); ok(n < 8); }, 600); })`), 10000, { every: 50 });
  return Boolean(ok);
}

// Dock (Ch20) do daemon giao. Mở bằng phím của dock-shell.js (Alt+Shift+P); thẻ Appearance chọn bằng switchTab chỉ khi
// Dock mở ở thẻ khác (dock-shell nhớ thẻ cuối), vì bấm vào shadow root kín không làm được qua tọa độ ổn định.
async function openDockAppearance(tab) {
  const have = await tab.until("!!window.__agPrismDock", 20000);
  if (!have) return { dock: false, why: "bộ tiêm không giao Prism Dock (Ch20) trên trang này" };
  await tab.ev("document.activeElement?.blur?.()");
  await tab.key("P", "KeyP", 80, 1 | 8);
  const open = await tab.until("!!window.__agPrismDock.getState().open", 5000);
  let how = "phím Alt+Shift+P";
  const tabNow = await tab.ev("window.__agPrismDock.getState().activeTab || window.__agPrismDock.getState().tab || ''");
  if (open && tabNow !== "appearance") {
    await tab.ev("window.__agPrismDock.switchTab('appearance')");
    how += ` + switchTab('appearance') (đang ở '${tabNow}')`;
  }
  await sleep(1500);
  return { dock: true, open: Boolean(open), how };
}

// Thẻ Hệ thống của Dock (dock-tab-system.js, mục chung): ảnh chụp cấu hình, xuất cấu hình, đặt lại mặc định. Nút nằm
// trong shadow root mở của Dock (host data-testid="ag-prism-dock-host"), bấm bằng tọa độ thật của nút (data-dock-action
// do bt() của Dock đặt, data-subtab do thanh mục con đặt). Thẻ Hệ thống chọn bằng switchTab như thẻ Appearance ở trên.
const DOCK_ROOT = `document.querySelector('[data-testid="ag-prism-dock-host"]')?.shadowRoot`;
const inDock = (sel) => `${DOCK_ROOT}?.querySelector(${JSON.stringify(sel)})`;
async function openDockSystem(tab) {
  const have = await tab.until("!!window.__agPrismDock", 20000);
  if (!have) return { dock: false, why: "bộ tiêm không giao Prism Dock (Ch20) trên trang này" };
  await tab.ev("document.activeElement?.blur?.()");
  await tab.key("P", "KeyP", 80, 1 | 8);
  const open = await tab.until("!!window.__agPrismDock.getState().open", 5000);
  let how = "phím Alt+Shift+P";
  if (open && (await tab.ev("window.__agPrismDock.getState().activeTab")) !== "system") {
    await tab.ev("window.__agPrismDock.switchTab('system')");
    how += " + switchTab('system')";
  }
  // Thẻ Hệ thống mở ở mục con "Mô-đun & gói"; ảnh chụp, xuất, đặt lại nằm ở mục con "Chung & giới thiệu" (bấm nút).
  await tab.until(`!!${inDock('[data-subtab="general"]')}`, 15000);
  if (await tab.ev(`${inDock('[data-subtab="general"]')}?.getAttribute("aria-selected") !== "true"`)) {
    await clickDock(tab, '[data-subtab="general"]');
    how += " + bấm mục con general";
  }
  const ready = await tab.until(`!!${inDock('[data-dock-action="config-export"]')}`, 15000);
  await sleep(1200);
  return { dock: true, open: Boolean(open), systemTab: Boolean(ready), how };
}
// Cuộn vùng cuộn của Dock chứa phần tử sel xuống cuối (hai trang cùng khung nhìn nếu nội dung Dock như nhau).
const dockScrollEnd = (tab, sel) => tab.ev(`(() => { let e = ${inDock(sel)};
  while (e && !(e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY))) {
    e = e.parentElement || e.getRootNode()?.host; }
  if (e) e.scrollTop = e.scrollHeight; return e ? e.scrollHeight : 0; })()`);
async function clickDock(tab, sel) {
  await clickExpr(tab, inDock(sel), "nút Dock " + sel);
}
async function dockSnapshots(tab) {
  const go = await openDockSystem(tab);
  // Ảnh chụp thủ công qua nút "tạo ảnh chụp" của Dock, rồi danh sách ảnh chụp (tối đa 5) hiện ra.
  await clickDock(tab, '[data-dock-action="snapshot-create"]');
  const listed = await tab.until(`!!${inDock(".dock-snapshot-row")}`, 15000);
  const dockHeight = await dockScrollEnd(tab, ".dock-snapshot-row");
  await sleep(1900);
  // Lần cuộn sau cùng: các mục tải sau (dung lượng lưu trữ, danh sách ảnh chụp) có thể làm Dock dài thêm.
  const endHeight = await dockScrollEnd(tab, ".dock-snapshot-row");
  await sleep(300);
  const snapshotRows = await tab.ev(`${DOCK_ROOT}?.querySelectorAll(".dock-snapshot-row").length ?? 0`);
  return { ...go, dockHeight, endHeight, snapshotRows, listed: Boolean(listed) };
}
async function dockExport(tab) {
  const go = await openDockSystem(tab);
  const dockHeight = await dockScrollEnd(tab, '[data-dock-action="config-export"]');
  await sleep(400);
  await clickDock(tab, '[data-dock-action="config-export"]');
  // Nút tắt trong lúc chờ daemon trả lời (onD của Dock), bật lại khi đã có kết quả và thông báo.
  await sleep(300);
  const done = await tab.until(`${inDock('[data-dock-action="config-export"]')}?.disabled === false`, 20000);
  await sleep(1200);
  const endHeight = await dockScrollEnd(tab, '[data-dock-action="config-export"]');
  await sleep(300);
  const toast = await tab.ev(`${DOCK_ROOT}?.querySelector('[class*="toast"]')?.textContent?.trim() ?? ""`);
  return { ...go, dockHeight, endHeight, done: Boolean(done), toast };
}
async function dockResetConfirm(tab) {
  const go = await openDockSystem(tab);
  const dockHeight = await dockScrollEnd(tab, '[data-dock-action="config-reset"]');
  await sleep(400);
  await clickDock(tab, '[data-dock-action="config-reset"]');
  const modal = await tab.until(`!!${inDock(".dock-reset-keep-list")}`, 8000);
  await sleep(1200);
  return { ...go, dockHeight, confirmModal: Boolean(modal) };
}

// Trung tâm cài đặt của settings-panel.js gập sẵn (nhớ trạng thái trong localStorage); mở bằng cách bấm đầu mục gập.
async function unfold(tab) {
  const head = `document.querySelector('.ag-cs-settings-fold-head')`;
  if (!(await tab.ev(`!!${head}`))) return "không có trung tâm cài đặt của Prism trong hộp thoại";
  if (await tab.ev(`${head}.getAttribute('aria-expanded') !== 'true'`)) await clickExpr(tab, head, "đầu mục gập Prism");
  await sleep(1800);
  return await tab.ev(`${head}.getAttribute('aria-expanded')`);
}

// ── Thẻ Cài đặt của Prism (Ch9, settings-panel.js) trong hộp thoại Cài đặt của chủ nhà ─────────────────────────────
// Cùng một chuỗi thao tác cho cả hai trang sau khi hộp thoại đã mở: gập/mở thẻ, bấm mục con, bấm nút của thẻ. Mục con
// và trạng thái gập được settings-panel.js nhớ trong localStorage, nên mỗi trạng thái tự bấm tới đúng chỗ.
const SEC = `document.getElementById('ag-cs-settings-sec')`;
const inSec = (sel) => `${SEC}?.querySelector(${JSON.stringify(sel)})`;
const CARD_SUBS = ["appearance", "interaction", "thought", "modules", "beta", "about", "all"];
const PRESETS = ["ultra", "focus", "eco"];
/** Cuộn phần tử của thẻ lên đầu vùng cuộn của hộp thoại (cùng chỗ trên hai trang). */
const scrollCardTo = (tab, sel) => tab.ev(`(() => { const e = ${inSec(sel)}; if (!e) return false;
  e.scrollIntoView({ block: 'start' }); return true; })()`);
async function fold(tab) {
  const head = `document.querySelector('.ag-cs-settings-fold-head')`;
  if (!(await tab.ev(`!!${head}`))) return "không có trung tâm cài đặt của Prism trong hộp thoại";
  if (await tab.ev(`${head}.getAttribute('aria-expanded') === 'true'`)) await clickExpr(tab, head, "đầu mục gập Prism");
  await sleep(1200);
  return await tab.ev(`${head}.getAttribute('aria-expanded')`);
}
async function cardSub(tab, sub) {
  const unfolded = await unfold(tab);
  await clickExpr(tab, inSec(`[data-ag-cs-subtab="${sub}"]`), "mục con " + sub);
  await sleep(700);
  const top = await scrollCardTo(tab, ".ag-cs-settings-topdeck");
  return { unfolded, sub, top,
    selected: await tab.ev(`${inSec(`[data-ag-cs-subtab="${sub}"]`)}?.getAttribute('aria-selected')`),
    rows: await tab.ev(`${SEC}?.querySelectorAll('[data-ag-cs-row]:not([data-ag-cs-ext-owned])').length ?? 0`),
    extRows: await tab.ev(`${SEC}?.querySelectorAll('[data-ag-cs-row][data-ag-cs-ext-owned]').length ?? 0`),
    visibleRows: await tab.ev(`[...(${SEC}?.querySelectorAll('[data-ag-cs-row]') ?? [])]
      .filter((r) => r.getClientRects().length).map((r) => r.getAttribute('data-ag-cs-row'))`) };
}
/** Cấu hình Prism trong trang lúc này (để trả lại sau các trạng thái đổi cấu hình). */
const cfgNow = (tab) => tab.ev(`JSON.parse(JSON.stringify(${api}?.getState?.()?.cfg || {}))`);
/** Trả các khóa về giá trị cũ bằng một patch-batch qua binding cài đặt (lối saveSettingsBatch của thẻ dùng). */
export async function restoreCfg(tab, saved) {
  const now = await cfgNow(tab);
  const entries = {};
  for (const [k, v] of Object.entries(saved ?? {})) if (JSON.stringify(now[k]) !== JSON.stringify(v)) entries[k] = v;
  if (!Object.keys(entries).length) return [];
  await tab.ev(`window.__agPrismSetting(${JSON.stringify(JSON.stringify({ action: "patch-batch", entries }))})`);
  const back = await tab.until(`(() => { const c = ${api}?.getState?.()?.cfg || {};
    return Object.entries(${JSON.stringify(entries)})
      .every(([k, v]) => JSON.stringify(c[k]) === JSON.stringify(v)); })()`,
  20000);
  if (!back) console.warn("[prism-ref] không trả lại được cấu hình", Object.keys(entries));
  return Object.keys(entries);
}
async function cardPreset(tab, ctx, p) {
  const sub = await cardSub(tab, "appearance");
  ctx.savedCfg = await cfgNow(tab);
  await clickExpr(tab, inSec(`[data-ag-cs-preset="${p}"]`), "cấu hình cảnh " + p);
  const applied = await tab.until(`${inSec(`[data-ag-cs-preset="${p}"]`)}?.getAttribute('data-active') === '1'`, 15000);
  await sleep(1500);
  await scrollCardTo(tab, ".ag-cs-settings-topdeck");
  await parkMouse(tab);
  await sleep(600);
  const c = await cfgNow(tab);
  return { ...sub, preset: p, applied: Boolean(applied),
    cfg: { motionLevel: c.motionLevel, targetFps: c.targetFps, mascot: c.mascot, ambientIntensity: c.ambientIntensity,
      sidebarCompact: c.sidebarCompact, smoothCaret: c.smoothCaret, homeRipple: c.homeRipple } };
}
async function cardMascotStage(tab) {
  const sub = await cardSub(tab, "interaction");
  await clickExpr(tab, inSec("[data-ag-mascot-stage-open]"), "nút mở sân khấu linh vật");
  const open = await tab.until(`(() => { const v = ${inSec("[data-ag-mascot-stage-view]")};
    return !!v && v.getClientRects().length > 0; })()`, 15000);
  await sleep(2500);
  await parkMouse(tab);
  return { ...sub, stageOpen: Boolean(open) };
}
async function cardExport(tab) {
  const sub = await cardSub(tab, "about");
  await scrollCardTo(tab, ".ag-cs-cfg-footer");
  await sleep(400);
  const t0 = Date.now();
  await clickExpr(tab, inSec('[data-ag-cs-cfg-action="export"]'), "nút Xuất JSON");
  // Ô trạng thái hiện sẵn dòng gợi ý; xuất xong thì thẻ đặt data-tone="ok" và câu "đã xuất".
  const status = `${inSec("[data-ag-cs-cfg-status]")}?.textContent?.trim() || ''`;
  const done = await tab.until(`${inSec("[data-ag-cs-cfg-status]")}?.getAttribute('data-tone') === 'ok'`, 40000);
  const ms = Date.now() - t0;
  await sleep(600);
  await parkMouse(tab);
  return { ...sub, done: Boolean(done), ms, status: await tab.ev(status),
    tone: await tab.ev(`${inSec("[data-ag-cs-cfg-status]")}?.getAttribute('data-tone')`) };
}
async function cardUpdate(tab) {
  const sub = await cardSub(tab, "about");
  await scrollCardTo(tab, "[data-ag-cs-about]");
  await sleep(400);
  await clickExpr(tab, inSec("[data-ag-cs-repo-sync]"), "nút Đồng bộ");
  await clickExpr(tab, inSec("[data-ag-cs-update-check]"), "nút Kiểm tra cập nhật");
  const chip = (sel) => `({ status: ${inSec(sel)}?.getAttribute('data-status'),
    text: ${inSec(sel)}?.textContent?.trim() })`;
  const settled = await tab.until(`${inSec("[data-ag-cs-repo-status]")}?.getAttribute('data-status') !== 'idle'
    && ${inSec("[data-ag-cs-update-status]")}?.getAttribute('data-status') !== 'idle'
    && !${inSec("[data-ag-cs-update-check]")}?.disabled`, 30000);
  // Bấm Gỡ cài đặt chỉ mở hộp xác nhận (chưa gọi daemon); không bấm Xác nhận: trên bản tham chiếu đó là gỡ thật.
  await clickExpr(tab, inSec("[data-ag-cs-uninstall]"), "nút Gỡ cài đặt");
  await sleep(800);
  await scrollCardTo(tab, "[data-ag-cs-about]");
  await parkMouse(tab);
  await sleep(600);
  return { ...sub, settled: Boolean(settled), repo: await tab.ev(chip("[data-ag-cs-repo-status]")),
    update: await tab.ev(chip("[data-ag-cs-update-status]")),
    uninstallBox: await tab.ev(`!${inSec("[data-ag-cs-uninstall-box]")}?.hidden`) };
}
/** Trạng thái của thẻ, chạy sau khi hộp thoại Cài đặt đã mở (cùng cho replica và /code). */
const CARD_STEPS = {
  "settings-card-folded": (tab) => fold(tab).then((expanded) => ({ expanded })),
  ...Object.fromEntries(CARD_SUBS.map((s) => [`settings-card-${s}`, (tab) => cardSub(tab, s)])),
  ...Object.fromEntries(PRESETS.map((p) => [`settings-scene-preset-${p}`, (tab, ctx) => cardPreset(tab, ctx, p)])),
  "settings-mascot-stage": (tab) => cardMascotStage(tab),
  "settings-export": (tab) => cardExport(tab),
  "settings-update-standalone": (tab) => cardUpdate(tab),
};
/** Sau khi chụp: trạng thái cấu hình cảnh trả cấu hình về như trước (các trạng thái sau bắt đầu cùng chỗ). */
const afterPreset = async (tab, ctx) => ({ restored: await restoreCfg(tab, ctx.savedCfg) });

// ── Replica gốc (workbench/replica.html) ─────────────────────────────────────────────────────────────────────────
const RB = "http://127.0.0.1:3390/";
// ctx.replicaTab(url) do bộ chạy cấp: tab mới đã mở url; bộ chạy chụp ctx.tab rồi đóng nó.
const replicaGo = async (ctx, qs) => {
  const tab = (ctx.tab = await ctx.replicaTab(RB + qs));
  await tab.P("Page.bringToFront");
  const prism = await settlePrism(tab);
  const injector = await awaitInjector(tab, ctx);
  await settlePrism(tab);
  return { prism, injectorCfg: injector };
};
// Hộp thoại Settings của replica khai cỡ bằng bốn lớp tiện ích (w-[860px], h-[660px], max-h-[calc(100vh-64px)], cột
// điều hướng w-[200px]) mà CSS thật của chủ nhà trong host mirror không có (Antigravity chỉ biên dịch lớp nó dùng),
// nên trên replica hộp thoại lớn theo nội dung: mở trung tâm cài đặt Prism ra là hộp thoại tràn cả cửa sổ, lệch khỏi
// màn hình, và cột điều hướng co theo chữ. Bộ chụp thêm đúng bốn lớp đó với giá trị chúng khai, chỉ trên tab replica
// và chỉ khi chụp, để ảnh gốc là hộp thoại đúng cỡ replica định vẽ.
const REPLICA_DIALOG_SIZE = ".w-\\[860px\\]{width:860px}.h-\\[660px\\]{height:660px}"
  + ".max-h-\\[calc\\(100vh-64px\\)\\]{max-height:calc(100vh - 64px)}.w-\\[200px\\]{width:200px}";
async function openReplicaSettings(ctx, qs = "?prism=1") {
  const go = await replicaGo(ctx, qs);
  const tab = ctx.tab;
  await tab.ev(`(() => { const st = document.createElement('style'); st.setAttribute('data-prism-ref-harness', '');
    st.textContent = ${JSON.stringify(REPLICA_DIALOG_SIZE)}; document.head.appendChild(st); return 1; })()`);
  await clickExpr(tab, `[...document.querySelectorAll('#ag-sidebar-pane button')]
    .find((b) => b.textContent.trim() === 'Settings')`, "nút Settings ở thanh bên");
  const shown = await tab.until("!document.getElementById('ag-settings-scrim')?.hidden", 5000);
  // settings-panel.js tự gắn vào hộp thoại (mốc h2 "外观"); đợi khối của nó xuất hiện trong hộp thoại.
  const mounted = await tab.until(`!!document.querySelector('#ag-settings-scrim [class*="ag-cs-"]')`, 20000);
  await sleep(1200);
  return { ...go, dialog: Boolean(shown), settingsPanelInDialog: Boolean(mounted) };
}

// Các mục của Synchro trong hộp thoại Cài đặt gốc (không phải Appearance) dựng bằng điều khiển gốc mà Prism khoác áo,
// để trông như trung tâm cài đặt của Prism. Ảnh -goc của mọi settings-host-tab-<mục> vì thế là một nhóm cài đặt của
// Prism trong hộp thoại của replica (trung tâm cài đặt mở, nhóm Workspace: dòng, nhóm phân đoạn, công tắc), đặt nhóm ở
// đầu thân hộp thoại như thân một mục của Levitate.
const SYN_TABS = ["sessions", "perm", "browser", "github", "editor", "run"];
// Đưa chuột ra nền trước khi chụp, để ảnh không mang trạng thái di chuột của nút vừa bấm.
const parkMouse = (tab) => tab.P("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1430, y: 890 });
async function replicaHostTab(ctx, qs) {
  const go = await openReplicaSettings(ctx, qs);
  const tab = ctx.tab;
  const unfolded = await unfold(tab);
  await clickExpr(tab, `document.querySelector('[data-ag-cs-subtab="interaction"]')`, "nhóm Workspace của Prism");
  await sleep(600);
  const group = await tab.ev(`(() => { const g = document.querySelector('[data-ag-cs-group="interaction"]');
    if (!g) return false; g.scrollIntoView({ block: "start" }); return true; })()`);
  await parkMouse(tab);
  await sleep(1200);
  return { ...go, unfolded, prismGroup: "interaction", groupShown: group };
}

// Mỗi bước thẻ: mở hộp thoại như settings-dialog-open rồi làm bước của thẻ; bước đổi cấu hình mang .after để bộ chạy
// trả cấu hình lại sau khi chụp.
const withAfter = (name, fn) => (name.startsWith("settings-scene-preset-")
  ? Object.assign(fn, { after: afterPreset }) : fn);
export const REPLICA = {
  ...Object.fromEntries(Object.entries(CARD_STEPS).map(([n, step]) => [n, withAfter(n, async (ctx) => {
    const go = await openReplicaSettings(ctx);
    return { ...go, card: await step(ctx.tab, ctx) };
  })])),
  ...Object.fromEntries(SYN_TABS.map((k) => [`settings-host-tab-${k}`, (ctx) => replicaHostTab(ctx)])),
  // Nền sáng của chủ nhà: nhóm cài đặt Prism / mục Phiên của Synchro.
  "settings-host-tab-sessions-light": (ctx) => replicaHostTab(ctx, "?theme=light&prism=1"),
  "home-dark": (ctx) => replicaGo(ctx, "?view=home&prism=1"),
  "home-light": (ctx) => replicaGo(ctx, "?view=home&theme=light&prism=1"),
  // Nền sáng / tối của chủ nhà (class trên <body>), Prism ở themeOverride "auto" theo chủ nhà.
  "host-dark": (ctx) => replicaGo(ctx, "?view=home&prism=1"),
  "host-light": (ctx) => replicaGo(ctx, "?view=home&theme=light&prism=1"),
  // Bố cục điện thoại: ảnh -mobile (390x844) của trạng thái này là ảnh so; ảnh 1440x900 đi kèm như mọi trạng thái.
  "mobile-layout": (ctx) => replicaGo(ctx, "?view=home&prism=1"),
  "conversation-dark": (ctx) => replicaGo(ctx, "?prism=1"),
  // Hộp thoại Cài đặt vừa mở (trung tâm cài đặt của settings-panel.js gập như mặc định), rồi sau khi mở mục gập.
  "settings-dialog-open": (ctx) => openReplicaSettings(ctx),
  "settings-dialog-appearance": async (ctx) => ({ ...(await openReplicaSettings(ctx)),
    unfolded: await unfold(ctx.tab) }),
  "dock-open-appearance": async (ctx) => ({ ...(await replicaGo(ctx, "?prism=1")),
    ...(await openDockAppearance(ctx.tab)) }),
  "dock-system-snapshots": async (ctx) => ({ ...(await replicaGo(ctx, "?prism=1")),
    ...(await dockSnapshots(ctx.tab)) }),
  "dock-system-export": async (ctx) => ({ ...(await replicaGo(ctx, "?prism=1")), ...(await dockExport(ctx.tab)) }),
  "dock-system-reset-confirm": async (ctx) => ({ ...(await replicaGo(ctx, "?prism=1")),
    ...(await dockResetConfirm(ctx.tab)) }),
};

// ── /code của Levitate ───────────────────────────────────────────────────────────────────────────────────────────
const codeEditor = `document.querySelector('[data-testid="cs-editor"]')`;
const levitateGo = async (tab, ctx, theme, url = ctx.base + "/code") => {
  await tab.P("Page.bringToFront");
  await tab.P("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
  await tab.navigate(url, `!!${codeEditor}`, 180000);
  // Nền chủ nhà theo cài đặt giao diện của Synchro (khóa "theme"), như người dùng chọn ở hộp thoại Cài đặt; đổi thì mở
  // lại trang để Prism khởi động trên đúng nền.
  if ((await tab.ev(`localStorage.getItem('theme')`)) !== theme) {
    await tab.ev(`localStorage.setItem('theme', ${JSON.stringify(theme)})`);
    await tab.navigate(url, `!!${codeEditor}`, 180000);
  }
  const prism = await settlePrism(tab);
  const injector = await awaitInjector(tab, ctx);
  await settlePrism(tab);
  return { prism, injectorCfg: injector };
};
async function openLevitateSettings(tab, ctx, theme = "dark") {
  const go = await levitateGo(tab, ctx, theme);
  await clickExpr(tab, `document.querySelector('[data-testid="settings-button"]')`, "settings-button");
  await sleep(2000);
  return {
    ...go,
    dialog: await tab.ev(`!!document.querySelector('[role="dialog"]')`),
    settingsPanelInDialog: await tab.ev(`!!document.querySelector('[role="dialog"] [class*="ag-cs-"]')`),
  };
}

async function levitateHostTab(tab, ctx, k, theme) {
  const go = await openLevitateSettings(tab, ctx, theme);
  await clickExpr(tab, `document.querySelector('[data-testid="cs-set-tab-${k}"]')`, "mục " + k);
  await parkMouse(tab);
  await sleep(1200);
  return { ...go, hostTab: k,
    prismCardInTab: await tab.ev(`!!document.querySelector('[role="dialog"] #ag-cs-settings-sec')`) };
}

export const LEVITATE = {
  ...Object.fromEntries(Object.entries(CARD_STEPS).map(([n, step]) => [n, withAfter(n, async (tab, ctx) => {
    const go = await openLevitateSettings(tab, ctx);
    return { ...go, card: await step(tab, ctx) };
  })])),
  ...Object.fromEntries(SYN_TABS.map((k) => [`settings-host-tab-${k}`, (tab, ctx) => levitateHostTab(tab, ctx, k)])),
  "settings-host-tab-sessions-light": (tab, ctx) => levitateHostTab(tab, ctx, "sessions", "light"),
  "home-dark": (tab, ctx) => levitateGo(tab, ctx, "dark"),
  "home-light": (tab, ctx) => levitateGo(tab, ctx, "light"),
  "host-dark": (tab, ctx) => levitateGo(tab, ctx, "dark"),
  "host-light": (tab, ctx) => levitateGo(tab, ctx, "light"),
  "mobile-layout": (tab, ctx) => levitateGo(tab, ctx, "dark"),
  "conversation-dark": async (tab, ctx) => {
    if (ctx.convUrl) return levitateGo(tab, ctx, "dark", ctx.convUrl);
    const go = await levitateGo(tab, ctx, "dark");
    await clickExpr(tab, codeEditor, "ô soạn");
    await tab.P("Input.insertText", { text: "Viết hàm greet bằng TypeScript" });
    await sleep(250);
    await tab.key("Enter", "Enter", 13);
    const started = await tab.until(`!!document.querySelector('[data-testid="input-cancel-button"]')`, 30000);
    const done = await tab.until(`!document.querySelector('[data-testid="input-cancel-button"]')
      && !!document.querySelector('[data-testid="send-button"]')`, 180000);
    ctx.convUrl = await tab.ev("location.href");
    await settlePrism(tab);
    return { ...go, turnStarted: Boolean(started), turnDone: Boolean(done), url: ctx.convUrl };
  },
  "settings-dialog-open": (tab, ctx) => openLevitateSettings(tab, ctx),
  "settings-dialog-appearance": async (tab, ctx) => ({ ...(await openLevitateSettings(tab, ctx)),
    unfolded: await unfold(tab) }),
  "dock-open-appearance": async (tab, ctx) => ({ ...(await levitateGo(tab, ctx, "dark")),
    ...(await openDockAppearance(tab)) }),
  "dock-system-snapshots": async (tab, ctx) => ({ ...(await levitateGo(tab, ctx, "dark")),
    ...(await dockSnapshots(tab)) }),
  "dock-system-export": async (tab, ctx) => ({ ...(await levitateGo(tab, ctx, "dark")), ...(await dockExport(tab)) }),
  "dock-system-reset-confirm": async (tab, ctx) => ({ ...(await levitateGo(tab, ctx, "dark")),
    ...(await dockResetConfirm(tab)) }),
};
