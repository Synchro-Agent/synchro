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
import { HOME_BRIEF, HOME_STEPS, homeReady, replicaPreload } from "./home-states.mjs";
import { PULSE_STEPS, pulseReady, pulseStep } from "./pulse-states.mjs";
import { closeAll as closeDiff, openBox as openDiff, press as pressDiff, rows as diffRows }
  from "../prism-host/inline-diff-ch6.mjs";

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

// ── Prism Dock (Ch20): mọi thẻ, tìm kiếm, lọc mục đã đổi, ghim, nền sáng, nút đổi nền ─────────────────────────────
// Thẻ chọn bằng cách bấm nút trên thanh rail (data-tab do dock-shell.js đặt). Thẻ của mô-đun tắt sẵn ở bản cài mới
// (wallpaper, mascot, ai: hiddenDockTabs) được bật bằng công tắc mô-đun ở thẻ Hệ thống như người dùng làm; .after tắt
// lại bằng đúng lệnh module-disable của Dock rồi trả cấu hình về như trước.
const DOCK_TABS = ["appearance", "wallpaper", "workspace", "mascot", "ai", "system"];
const MODULE_TABS = ["wallpaper", "mascot", "ai"];
const dockOpenNow = (tab) => tab.ev("!!window.__agPrismDock?.getState?.()?.open");
async function openDockByKey(tab) {
  const have = await tab.until("!!window.__agPrismDock", 20000);
  if (!have) return { dock: false, why: "bộ tiêm không giao Prism Dock (Ch20) trên trang này" };
  await tab.ev("document.activeElement?.blur?.()");
  if (!(await dockOpenNow(tab))) await tab.key("P", "KeyP", 80, 1 | 8);
  return { dock: true, open: Boolean(await tab.until("!!window.__agPrismDock.getState().open", 5000)) };
}
async function railTo(tab, id) {
  if ((await tab.ev("window.__agPrismDock.getState().activeTab")) === id) return "đã ở thẻ";
  await clickDock(tab, `.rail-btn[data-tab="${id}"]`);
  return Boolean(await tab.until(`window.__agPrismDock.getState().activeTab === ${JSON.stringify(id)}`, 8000));
}
async function enableModule(tab, ctx, id) {
  ctx.savedCfg = await cfgNow(tab);
  await railTo(tab, "system");
  if (await tab.ev(`${inDock('[data-subtab="modules"]')}?.getAttribute("aria-selected") !== "true"`)) {
    await clickDock(tab, '[data-subtab="modules"]');
  }
  const sw = `[data-dock-action="module-toggle"][data-module-id="${id}"]`;
  await tab.until(`!!${inDock(sw)}`, 10000);
  if ((await tab.ev(`${inDock(sw)}?.getAttribute('aria-checked')`)) !== "true") await clickDock(tab, sw);
  const btn = inDock(`.rail-btn[data-tab="${id}"]`);
  return Boolean(await tab.until(`!!${btn} && !${btn}.hidden
    && ${api}?.getState?.()?.cfg?.features?.[${JSON.stringify(id)}] === true`, 20000));
}
const dockCall = (tab, action, payload = {}) => tab.ev(`Promise.race([window.__agPrismDockBridge.call(
  ${JSON.stringify(action)}, ${JSON.stringify(payload)}), new Promise((r) => setTimeout(() => r('hết giờ'), 15000))])`);
const afterModule = (id) => async (tab, ctx) => {
  const r = await dockCall(tab, "module-disable", { moduleId: id });
  await sleep(1500);
  return { disable: r?.ok ?? r, restored: await restoreCfg(tab, ctx.savedCfg) };
};
const afterCfg = async (tab, ctx) => {
  await tab.ev("window.__agPrismDock?.close?.({ immediate: true })");
  return { restored: await restoreCfg(tab, ctx.savedCfg) };
};
// Dock đứng yên: không có thay đổi DOM nào trong shadow root suốt 1,2 giây (tối đa 15 giây). Các thẻ hỏi daemon khi
// mở (trạng thái AI, cầu nối cài đặt, ảnh chụp cấu hình…); ở Synchro giả lập (Next dev) mỗi lượt hỏi chậm hơn replica,
// nên đợi theo nội dung chứ không theo một khoảng cố định.
const dockSettle = (tab) => tab.ev(`new Promise((ok) => { const R = ${DOCK_ROOT}; if (!R) return ok(false);
  let last = performance.now(); const t0 = last;
  const mo = new MutationObserver(() => { last = performance.now(); });
  mo.observe(R, { subtree: true, childList: true, attributes: true, characterData: true });
  const id = setInterval(() => { const now = performance.now();
    if (now - last <= 1200 && now - t0 <= 15000) return;
    clearInterval(id); mo.disconnect(); ok(now - last > 1200); }, 100); })`);
// Hàng thu phóng của chủ nhà (Appearance) chỉ hiện khi có electronNative; trên web không có nên phải ẩn như replica.
const hostZoomShown = (tab) => tab.ev(`(() => { const e = ${inDock('[data-testid="prism-dock-ctrl-hostZoom"]')};
  return e ? e.getClientRects().length > 0 && !e.hidden : null; })()`);
async function dockTab(tab, ctx, id) {
  const go = await openDockByKey(tab);
  if (!go.dock) return go;
  const enabled = MODULE_TABS.includes(id) ? await enableModule(tab, ctx, id) : undefined;
  const switched = await railTo(tab, id);
  // Thẻ AI: thẻ "Đồng bộ cài đặt" hiện chữ đang dò cho tới khi host-bridge-probe trả lời (rồi có nút).
  const probed = id === "ai"
    ? Boolean(await tab.until(`!!${inDock('[data-dock-section="host-thinking-bridge"] button')}`, 15000)) : undefined;
  await parkMouse(tab);
  const settled = await dockSettle(tab);
  return { ...go, enabled, switched, probed, settled,
    hostZoomShown: id === "appearance" ? await hostZoomShown(tab) : undefined };
}
async function dockSystemSub(tab, sub) {
  const go = await openDockByKey(tab);
  await railTo(tab, "system");
  await tab.until(`!!${inDock(`[data-subtab="${sub}"]`)}`, 15000);
  if (await tab.ev(`${inDock(`[data-subtab="${sub}"]`)}?.getAttribute("aria-selected") !== "true"`)) {
    await clickDock(tab, `[data-subtab="${sub}"]`);
  }
  let about;
  if (sub === "general") {
    about = await tab.until(`!!${inDock('[data-dock-section="about-version"]')}`, 15000);
    // Danh sách ảnh chụp cấu hình đến sau các lượt hỏi khác của thẻ (các bước tắt mô-đun trước đó đã tạo ảnh chụp).
    await tab.until(`!!${inDock(".dock-snapshot-row")}`, 10000);
  }
  await parkMouse(tab);
  const settled = await dockSettle(tab);
  // Cuộn sau khi Dock đứng yên: danh sách ảnh chụp cấu hình tải sau làm mục Giới thiệu dời xuống.
  if (about) await tab.ev(`${inDock('[data-dock-section="about-version"]')}?.scrollIntoView({ block: "start" })`);
  await sleep(400);
  return { ...go, sub, settled, about: about === undefined ? undefined : Boolean(about),
    managedHide: await tab.ev(`[...(${DOCK_ROOT}?.querySelectorAll('[data-ag-prism-managed-hide]') ?? [])]
      .map((e) => e.getAttribute('data-ag-prism-managed-hide'))`) };
}
// Tìm "opacity" (ví dụ của chính kiểm thử upstream): khớp hàng của mô-đun hình nền đang tắt và hiện nút bật lại.
async function dockSearch(tab) {
  const go = await openDockByKey(tab);
  await clickDock(tab, ".dock-search-input");
  await tab.P("Input.insertText", { text: "opacity" });
  await sleep(1500);
  await parkMouse(tab);
  return { ...go, query: "opacity",
    reenable: await tab.ev(`[...(${DOCK_ROOT}?.querySelectorAll('[data-reenable-module]') ?? [])]
      .map((e) => e.getAttribute('data-reenable-module'))`) };
}
async function dockModified(tab, ctx) {
  ctx.savedCfg = await cfgNow(tab);
  const go = await openDockByKey(tab);
  await railTo(tab, "appearance");
  await clickDock(tab, '[data-testid="prism-dock-cornerStyle-sharp"]');
  await tab.until(`${api}?.getState?.()?.cfg?.cornerStyle === 'sharp'`, 10000);
  const pill = await tab.until(`(() => { const p = ${inDock(".modified-pill")};
    return !!p && !p.classList.contains('is-hidden'); })()`, 8000);
  await clickDock(tab, ".modified-pill");
  const on = await tab.until(`${inDock(".modified-pill")}?.getAttribute('aria-pressed') === 'true'`, 5000);
  await parkMouse(tab);
  await sleep(1500);
  return { ...go, changed: "cornerStyle=sharp", pill: Boolean(pill), filterOn: Boolean(on) };
}
async function dockPinned(tab, ctx) {
  ctx.savedCfg = await cfgNow(tab);
  const go = await openDockByKey(tab);
  await clickDock(tab, '[data-dock-action="pin"]');
  const pinned = await tab.until(`window.__agPrismDock.getState().layout === 'pinned'`, 8000);
  await parkMouse(tab);
  await sleep(2000);
  return { ...go, pinned: Boolean(pinned),
    parent: await tab.ev(`document.querySelector('[data-testid="ag-prism-dock-host"]')?.parentElement
      ?.getAttribute('data-testid') ?? null`),
    box: await tab.ev(`(() => { const b = document.querySelector('[data-testid="ag-prism-dock-host"]')
      ?.getBoundingClientRect(); return b ? [b.x, b.y, b.width, b.height].map(Math.round) : null; })()`) };
}
// Nút đổi nền của theme-toggle.js: bấm phải đặt themeOverride về "auto" và hiện thông báo 1,8 giây; chụp ngay sau đó.
async function themeToast(tab, ctx) {
  ctx.savedCfg = await cfgNow(tab);
  await tab.until("!!document.getElementById('ag-prism-theme-toggle')", 15000);
  const at = await centerOf(tab, "document.getElementById('ag-prism-theme-toggle')");
  if (!at) return { toggle: false };
  await tab.P("Input.dispatchMouseEvent", { type: "mouseMoved", x: at[0], y: at[1] });
  for (const type of ["mousePressed", "mouseReleased"]) {
    await tab.P("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "right", clickCount: 1 });
  }
  const toast = await tab.until("!!document.querySelector('.ag-prism-theme-toast')", 1500);
  await parkMouse(tab);
  return { toggle: true, toast: Boolean(toast),
    text: await tab.ev("document.querySelector('.ag-prism-theme-toast')?.textContent ?? ''"),
    themeOverride: await tab.ev(`${api}?.getState?.()?.cfg?.themeOverride`) };
}
/** Các bước Dock dùng chung cho hai trang (sau khi trang đã mở); bước đổi cấu hình mang .after. */
const DOCK_STEPS = {
  "dock-closed": async (tab) => ({ closed: !(await dockOpenNow(tab)) }),
  ...Object.fromEntries(DOCK_TABS.map((id) => [`dock-open-${id}`, Object.assign((tab, ctx) => dockTab(tab, ctx, id),
    MODULE_TABS.includes(id) ? { after: afterModule(id) } : {})])),
  "dock-system-about": (tab) => dockSystemSub(tab, "general"),
  "dock-system-modules": (tab) => dockSystemSub(tab, "modules"),
  "dock-search": (tab) => dockSearch(tab),
  "dock-modified-filter": Object.assign((tab, ctx) => dockModified(tab, ctx), { after: afterCfg }),
  "dock-pinned": Object.assign((tab, ctx) => dockPinned(tab, ctx), { after: afterCfg }),
  "dock-light": (tab, ctx) => dockTab(tab, ctx, "appearance"),
  "theme-toggle-toast": Object.assign((tab, ctx) => themeToast(tab, ctx), { after: afterCfg }),
};
const dockLight = (name) => name === "dock-light";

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
const replicaGo = async (ctx, qs, preload) => {
  const tab = (ctx.tab = await ctx.replicaTab(RB + qs, preload));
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
// Diff trong lượt (kênh 6): dòng công cụ của lượt (replica: hai dòng Edited có sẵn và dòng .env trỏ tệp thật; /code:
// lượt sửa thật của agent), thu gọn / mở hộp / menu chuột phải / tệp nhạy cảm bị chặn.
const DIFF_STEPS = {
  "inline-diff-collapsed": async (tab) => {
    const r = await diffRows(tab);
    await closeDiff(tab);
    tab.shotPrep = async () => {
      await tab.ev("document.activeElement?.blur?.()");
      await centerOf(tab, r.edit);
      await parkMouse(tab);
    };
    await tab.shotPrep();
    return { badges: await tab.ev(`document.querySelectorAll('[data-testid="diff-line-count"]').length`) };
  },
  "inline-diff-expanded": async (tab) => diffBox(tab, "edit"),
  "inline-diff-ctx-menu": async (tab) => {
    const r = await diffRows(tab);
    await closeDiff(tab);
    // Menu mở ở chỗ con trỏ: đổi cỡ thì mở lại trên huy hiệu ở vị trí mới.
    tab.shotPrep = async () => {
      await tab.key("Escape", "Escape", 27);
      await pressDiff(tab, r.sensitive, { button: "right" });
    };
    await tab.shotPrep();
    return { menu: await tab.ev(`!!document.querySelector('.ag-cs-diff-ctx-menu')`) };
  },
  "inline-diff-sensitive-blocked": async (tab) => diffBox(tab, "sensitive"),
};
/** Mở hộp diff của dòng `which` và giữ hộp (cùng dòng của nó) trong khung nhìn khi chụp. */
async function diffBox(tab, which) {
  const r = await diffRows(tab);
  const opened = await openDiff(tab, r[which]);
  tab.shotPrep = async () => {
    // Bỏ tiêu điểm bàn phím mà cú bấm để lại trên dòng (vòng focus của chủ nhà), như người dùng bấm xong rời chuột.
    await tab.ev(`document.activeElement?.blur?.();
      document.querySelector('.ag-cs-inline-diff-box')?.scrollIntoView({ block: 'center' })`);
    await parkMouse(tab);
  };
  await tab.shotPrep();
  return { opened };
}

// Home Studio trên replica: dịch vụ hội thoại từ bản chụp câu trả lời của Levitate cho cùng tài khoản
// (home-fixture.mjs); trạng thái trống là replica như upstream giao, không có máy chủ ngôn ngữ.
const withHome = (step, run) => (step.after ? Object.assign(run, { after: step.after }) : run);
const REPLICA_HOME = {
  ...Object.fromEntries(Object.entries(HOME_STEPS).map(([n, step]) => [n, withHome(step, async (ctx) => {
    const go = await replicaGo(ctx, "?view=home&prism=1", replicaPreload(ctx.homeSnap));
    const ready = await homeReady(ctx.tab, { sessions: ctx.homeSessions });
    return { ...go, ready, ...(await step(ctx.tab, ctx)), home: await ctx.tab.ev(HOME_BRIEF) };
  })])),
  "home-studio-empty": async (ctx) => {
    const go = await replicaGo(ctx, "?view=home&prism=1", replicaPreload(null));
    const ready = await homeReady(ctx.tab, {}, 30000);
    return { ...go, ready, home: await ctx.tab.ev(HOME_BRIEF) };
  },
};

// Thanh đo trên replica: hội thoại mặc định của replica, dịch vụ hội thoại từ bản chụp phiên của Levitate
// (pulse-states.mjs); trạng thái hạn mức gần hết dùng bản chụp lúc hạn mức tuần của tài khoản gần hết.
const afterPulse = (step) => (step.cfg ? { after: afterPreset } : {});
const replicaPulse = (step) => async (ctx) => {
  const snap = step.low ? ctx.pulseLowSnap : ctx.pulseSnap;
  const go = await replicaGo(ctx, step.theme === "light" ? "?theme=light&prism=1" : "?prism=1", replicaPreload(snap));
  const ready = await pulseReady(ctx.tab);
  if (step.cfg) ctx.savedCfg = await cfgNow(ctx.tab);
  return { ...go, ready, ...(await pulseStep(ctx.tab, step, api)) };
};
const REPLICA_PULSE = Object.fromEntries(Object.entries(PULSE_STEPS)
  .map(([n, step]) => [n, Object.assign(replicaPulse(step), afterPulse(step))]));

export const REPLICA = {
  ...REPLICA_HOME,
  ...REPLICA_PULSE,
  ...Object.fromEntries(Object.entries(DOCK_STEPS).map(([n, step]) => [n, Object.assign(async (ctx) => {
    const go = await replicaGo(ctx, dockLight(n) ? "?theme=light&prism=1" : "?prism=1");
    return { ...go, ...(await step(ctx.tab, ctx)) };
  }, step.after ? { after: step.after } : {})])),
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
  "dock-system-snapshots": async (ctx) => ({ ...(await replicaGo(ctx, "?prism=1")),
    ...(await dockSnapshots(ctx.tab)) }),
  "dock-system-export": async (ctx) => ({ ...(await replicaGo(ctx, "?prism=1")), ...(await dockExport(ctx.tab)) }),
  "dock-system-reset-confirm": async (ctx) => ({ ...(await replicaGo(ctx, "?prism=1")),
    ...(await dockResetConfirm(ctx.tab)) }),
  ...Object.fromEntries(Object.entries(DIFF_STEPS).map(([n, step]) => [n, async (ctx) => {
    const go = await replicaGo(ctx, "?prism=1");
    return { ...go, ...(await step(ctx.tab, ctx)) };
  }])),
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

// Home Studio trên /code: tài khoản quản trị giả lập (có bản ghi lượt chạy); trạng thái trống đăng nhập tài khoản thử
// chưa chạy lượt nào trong cùng tab rồi trả lại phiên quản trị.
const setSession = (tab, ctx, cookie) => tab.P("Network.setCookie", { name: "synchro_session", value: cookie,
  url: ctx.base });
const LEVITATE_HOME = {
  ...Object.fromEntries(Object.entries(HOME_STEPS).map(([n, step]) => [n, withHome(step, async (tab, ctx) => {
    const go = await levitateGo(tab, ctx, "dark");
    const ready = await homeReady(tab, { sessions: ctx.homeSessions });
    return { ...go, ready, ...(await step(tab, ctx)), home: await tab.ev(HOME_BRIEF) };
  })])),
  "home-studio-empty": Object.assign(async (tab, ctx) => {
    await setSession(tab, ctx, ctx.emptyCookie);
    const go = await levitateGo(tab, ctx, "dark");
    const ready = await homeReady(tab, {}, 60000);
    return { ...go, ready, home: await tab.ev(HOME_BRIEF) };
  }, { after: async (tab, ctx) => { await setSession(tab, ctx, ctx.cookie); return { session: "quản trị" }; } }),
};

// Thanh đo trên /code: đúng phiên của bản chụp (ctx.pulseSid), mở bằng tải trang mới để Prism khởi động trên phiên đó;
// trạng thái hạn mức gần hết đặt hạn mức tuần riêng của tài khoản trước khi mở và trả lại sau khi chụp.
const LEVITATE_PULSE = Object.fromEntries(Object.entries(PULSE_STEPS).map(([n, step]) => {
  const after = async (tab, ctx) => {
    const r = step.cfg ? await afterPreset(tab, ctx) : {};
    if (step.low && ctx.pulseLowRestore) {
      await ctx.pulseLowRestore();
      ctx.pulseLowRestore = null;
      r.quota = "trả lại";
    }
    return r;
  };
  return [n, Object.assign(async (tab, ctx) => {
    if (step.low) ctx.pulseLowRestore = (await ctx.pulseLow()).restore;
    await levitateGo(tab, ctx, step.theme ?? "dark");
    await tab.navigate("about:blank");
    const go = await levitateGo(tab, ctx, step.theme ?? "dark", `${ctx.base}/code#s=${ctx.pulseSid}`);
    const ready = await pulseReady(tab);
    if (step.cfg) ctx.savedCfg = await cfgNow(tab);
    return { ...go, ready, ...(await pulseStep(tab, step, api)) };
  }, step.cfg || step.low ? { after } : {})];
}));

export const LEVITATE = {
  ...LEVITATE_HOME,
  ...LEVITATE_PULSE,
  ...Object.fromEntries(Object.entries(DOCK_STEPS).map(([n, step]) => [n, Object.assign(async (tab, ctx) => {
    const go = await levitateGo(tab, ctx, dockLight(n) ? "light" : "dark");
    return { ...go, ...(await step(tab, ctx)) };
  }, step.after ? { after: step.after } : {})])),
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
  "dock-system-snapshots": async (tab, ctx) => ({ ...(await levitateGo(tab, ctx, "dark")),
    ...(await dockSnapshots(tab)) }),
  "dock-system-export": async (tab, ctx) => ({ ...(await levitateGo(tab, ctx, "dark")), ...(await dockExport(tab)) }),
  "dock-system-reset-confirm": async (tab, ctx) => ({ ...(await levitateGo(tab, ctx, "dark")),
    ...(await dockResetConfirm(tab)) }),
  // Phiên có lượt sửa tệp tạo một lần (lần đầu), các trạng thái sau mở lại đúng phiên đó.
  ...Object.fromEntries(Object.entries(DIFF_STEPS).map(([n, step]) => [n, async (tab, ctx) => {
    const go = await levitateGo(tab, ctx, "dark", tab.diffSession?.url);
    return { ...go, ...(await step(tab, ctx)) };
  }])),
};
