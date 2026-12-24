// Kiểm thử hành vi của Prism Dock (Ch20: vendor/prism-dock/*) và nút đổi nền (theme-toggle.js), chạy y hệt trên /code
// của Levitate và trên replica gốc của upstream (tests/prism-host/run.mjs, PRISM_SUITE=dock, so phần `same`).
// Mỗi mục ứng với một bộ test upstream (prism-dock-channel, prism-dock-ui, prism-dock-overlay-scroll, theme-toggle)
// vốn dựng DOM giả rồi gọi thẳng mã Dock; ở đây là chính Dock do daemon giao vào trang thật, thao tác bằng phím và
// chuột thật của Chrome (Input.*), đọc DOM, trạng thái Dock và cấu hình mà Dock để lại. Phần `same` không chứa chữ
// hiển thị (replica chạy tiếng Anh, /code chạy tiếng Việt), chỉ cấu trúc và giá trị cấu hình. Mục nào đổi cấu hình
// thì tự trả lại.
import { START_LOOK } from "../../server/prismlook.mjs";
import { sleep } from "../prism-ref/lib.mjs";

const J = JSON.stringify;
const ROOT = `document.querySelector('[data-testid="ag-prism-dock-host"]')?.shadowRoot`;
export const inDock = (sel) => `${ROOT}?.querySelector(${J(sel)})`;
const cfgOf = (tab) => tab.ev(`JSON.parse(JSON.stringify(window.__agPrism?.getState?.()?.cfg || {}))`);
const setting = (tab, key, value) => tab.ev(`window.__agPrismSetting(${J(J({ key, value }))})`);
const dockCall = (tab, action, payload = {}) => tab.ev(`Promise.race([window.__agPrismDockBridge.call(${J(action)},
  ${J(payload)}), new Promise((r) => setTimeout(() => r({ ok: false, error: { code: 'timeout' } }), 20000))])`);

const ALT = 1, CTRL = 2, META = 4, SHIFT = 8;
const altShiftP = (tab) => tab.key("P", "KeyP", 80, ALT | SHIFT);

/** Tâm phần tử (biểu thức JS) trong khung nhìn, sau khi cuộn tới. */
const centerOf = (tab, expr) => tab.ev(`(() => { const e = ${expr}; if (!e) return null;
  e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect();
  return b.width && b.height ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
async function clickAt(tab, expr, what) {
  const at = await centerOf(tab, expr);
  if (!at) throw new Error("không thấy để bấm: " + what);
  await tab.click(at[0], at[1]);
  return at;
}
export const clickDock = (tab, sel) => clickAt(tab, inDock(sel), "Dock " + sel);
const mouse = (tab, type, x, y, button = "none", buttons = 0) => tab.P("Input.dispatchMouseEvent",
  { type, x, y, button, buttons, clickCount: button === "none" ? 0 : 1 });

/** Đóng Dock bằng Esc (phím của dock-shell) nếu đang mở, rồi bỏ tiêu điểm. */
export async function closeDock(tab) {
  if (await tab.ev("!!window.__agPrismDock?.getState?.()?.open")) {
    await tab.key("Escape", "Escape", 27);
    await tab.until("!window.__agPrismDock.getState().open", 5000);
  }
  await tab.ev("document.activeElement?.blur?.()");
  await sleep(300);
}
export async function openDock(tab) {
  await closeDock(tab);
  await altShiftP(tab);
  return Boolean(await tab.until("window.__agPrismDock.getState().open === true", 5000));
}
export async function railTo(tab, id) {
  if ((await tab.ev("window.__agPrismDock.getState().activeTab")) === id) return true;
  await clickDock(tab, `.rail-btn[data-tab="${id}"]`);
  return Boolean(await tab.until(`window.__agPrismDock.getState().activeTab === ${J(id)}`, 8000));
}

/** Trả các khóa về giá trị cũ bằng một patch-batch qua binding cài đặt (hai lượt: daemon còn ghi khóa suy ra). */
async function restoreCfg(tab, saved) {
  for (let pass = 0; pass < 2; pass++) {
    await sleep(1200);
    const now = await cfgOf(tab);
    const entries = {};
    for (const [k, v] of Object.entries(saved)) if (J(now[k]) !== J(v)) entries[k] = v;
    if (!Object.keys(entries).length) return true;
    await tab.ev(`window.__agPrismSetting(${J(J({ action: "patch-batch", entries }))})`);
    const ok = await tab.until(`(() => { const c = window.__agPrism?.getState?.()?.cfg || {};
      return Object.entries(${J(entries)}).every(([k, v]) => JSON.stringify(c[k]) === JSON.stringify(v)); })()`, 20000);
    if (!ok) return false;
  }
  const end = await cfgOf(tab);
  return Object.entries(saved).every(([k, v]) => J(end[k]) === J(v));
}

// Biến toàn cục mỗi kênh đặt khi chạy xong; thứ tự xuất hiện trên một tab mới cho biết thứ tự giao của bộ giao kênh.
const CHANNEL_GLOBALS = ["__agPrismHomeStudioPanel", "__agPrismTelemetry", "__agPrismDock", "__agPrismEffortSlider",
  "__agPrismHostEnhancer", "__agPrismContextMenu", "__agPrismHostPerf"];
const RECORDER = `(() => { const G = ${J(CHANNEL_GLOBALS)}; const seen = {}; window.__prismHostSeen = seen;
  const id = setInterval(() => { for (const g of G) if (!(g in seen) && window[g]) seen[g] = performance.now();
    if (G.every((g) => g in seen)) clearInterval(id); }, 2);
  setTimeout(() => clearInterval(id), 120000); })()`;
async function deliveryOrder(tab) {
  const fresh = await tab.fresh(RECORDER);
  try {
    await fresh.until(`${J(CHANNEL_GLOBALS)}.every((g) => !!window[g])`, 120000);
    const seen = await fresh.ev("window.__prismHostSeen");
    return Object.entries(seen).sort((a, b) => a[1] - b[1]).map(([k]) => k.replace("__agPrism", ""));
  } finally {
    await tab.closeTab(fresh);
  }
}

export const DOCK_CHECKS = [
  {
    // channel-sync-engine: Dock là kênh bậc lõi; chỉ khi prismDockPinned mới vào bậc 2 (cùng i18n, telemetry,
    // homeStudio), còn lại giao ở bậc 3 sau các kênh tăng cường. Đo trên tab mới, như cửa sổ vừa mở.
    name: "Dock giao bậc 3 khi nổi, lên bậc 2 khi ghim (prismDockPinned)",
    upstream: "prism-dock-channel",
    run: async (tab) => {
      const saved = await cfgOf(tab);
      const overlay = await deliveryOrder(tab);
      await setting(tab, "prismDockPinned", true);
      await tab.until("window.__agPrism.getState().cfg.prismDockPinned === true", 15000);
      await sleep(1500);
      const pinned = await deliveryOrder(tab);
      const restored = await restoreCfg(tab, { prismDockPinned: saved.prismDockPinned ?? false });
      const pos = (list, g) => list.indexOf(g);
      const same = {
        overlayAfterTier3: pos(overlay, "Dock") > pos(overlay, "ContextMenu"),
        pinnedBeforeTier3: pos(pinned, "Dock") < pos(pinned, "EffortSlider"),
        pinnedAfterTier2: pos(pinned, "Dock") > pos(pinned, "Telemetry"),
      };
      return { ok: Object.values(same).every(Boolean) && restored, same, info: { overlay, pinned, restored } };
    },
  },
  {
    // dock-host-trigger.js + theme-toggle.js: nút mở Dock gắn vào thanh công cụ của khung (pane-titlebar-toolbar),
    // không bị dịch (data-ag-no-i18n), không kéo cửa sổ (app-region no-drag); nút đổi nền đứng ngay trước nó.
    name: "Nút mở Dock và nút đổi nền gắn đúng chỗ trên thanh công cụ",
    upstream: "prism-dock-channel",
    run: async (tab) => {
      const same = await tab.ev(`(() => { const trig = document.querySelector('[data-testid="ag-prism-dock-trigger"]');
        const tt = document.getElementById('ag-prism-theme-toggle');
        const region = (e) => e && (getComputedStyle(e).getPropertyValue('-webkit-app-region')
          || getComputedStyle(e).appRegion);
        const overview = trig?.parentElement?.querySelector(':scope > [data-testid="toggle-overview-panel"]');
        return { trigger: !!trig, toolbar: trig?.parentElement?.getAttribute('data-testid') ?? null,
          noI18n: trig?.getAttribute('data-ag-no-i18n') ?? null, triggerRegion: region(trig) || null,
          beforeOverview: overview ? trig.nextElementSibling === overview : 'không có toggle-overview-panel',
          themeToggle: !!tt, toggleRightBeforeTrigger: tt?.nextElementSibling === trig,
          toggleRegion: region(tt) || null }; })()`);
      const ok = same.trigger && same.toolbar === "pane-titlebar-toolbar" && same.noI18n === "1"
        && same.triggerRegion === "no-drag" && same.themeToggle && same.toggleRightBeforeTrigger
        && same.toggleRegion === "no-drag";
      return { ok, same: { ...same, beforeOverview: same.beforeOverview !== false } };
    },
  },
  {
    // dock-shell.js: Alt+Shift+P bật / tắt, Esc đóng, sự kiện ag-prism-open-dock mở; "/" (không phím bổ trợ) đưa
    // tiêu điểm vào ô tìm của Dock; Ctrl+/ và Cmd+/ không phải phím của Dock (strict-input-focus.js để chủ nhà dùng)
    // nên đi tới window và không đụng ô tìm; phím số 1-6 đổi thẻ khi tiêu điểm ở trong Dock,
    // đếm theo các thẻ đang hiện (thẻ Hệ thống luôn đứng cuối).
    name: "Phím của Dock: Alt+Shift+P, Esc, /, Ctrl/Cmd+/, số đổi thẻ",
    upstream: "prism-dock-ui",
    run: async (tab) => {
      await closeDock(tab);
      await tab.ev(`(() => { window.__prismHostKeys = [];
        if (!window.__prismHostKeyHook) { window.__prismHostKeyHook = 1; window.addEventListener('keydown', (e) => {
          if (e.key !== '/') return;
          window.__prismHostKeys.push((e.ctrlKey ? 'ctrl+' : '') + (e.metaKey ? 'cmd+' : '') + '/'); }); }
        return 1; })()`);
      const searchFocused = `${ROOT}?.activeElement?.classList?.contains('dock-search-input') === true`;
      const r = {};
      await altShiftP(tab);
      r.altShiftPOpens = Boolean(await tab.until("window.__agPrismDock.getState().open === true", 5000));
      await tab.key("/", "Slash", 191, CTRL);
      await tab.key("/", "Slash", 191, META);
      await sleep(400);
      r.ctrlCmdSlashLeaveSearch = !(await tab.ev(searchFocused));
      r.ctrlCmdSlashReachWindow = await tab.ev("window.__prismHostKeys.filter((k) => k !== '/').sort()");
      await tab.key("/", "Slash", 191);
      r.slashFocusesSearch = Boolean(await tab.until(searchFocused, 3000));
      await tab.ev(`${ROOT}.activeElement?.blur?.(); ${inDock('.rail-btn[data-tab="appearance"]')}?.focus()`);
      r.rail = await tab.ev(`[...${ROOT}.querySelectorAll('.rail-btn[data-tab]')]
        .filter((b) => !b.hidden && b.getClientRects().length).map((b) => b.getAttribute('data-tab'))`);
      const last = r.rail.length;
      await tab.key(String(last), "Digit" + last, 48 + last);
      r.digitLast = await tab.until("window.__agPrismDock.getState().activeTab === 'system' && 'system'", 3000) || null;
      await tab.key("1", "Digit1", 49);
      r.digit1 = await tab.until("window.__agPrismDock.getState().activeTab === 'appearance' && 'appearance'", 3000)
        || null;
      await tab.key("Escape", "Escape", 27);
      r.escapeCloses = Boolean(await tab.until("window.__agPrismDock.getState().open === false", 5000));
      await tab.ev("window.dispatchEvent(new CustomEvent('ag-prism-open-dock'))");
      r.eventOpens = Boolean(await tab.until("window.__agPrismDock.getState().open === true", 5000));
      await tab.ev("document.activeElement?.blur?.()");
      await altShiftP(tab);
      r.altShiftPCloses = Boolean(await tab.until("window.__agPrismDock.getState().open === false", 5000));
      const ok = r.altShiftPOpens && r.ctrlCmdSlashLeaveSearch
        && J(r.ctrlCmdSlashReachWindow) === J(["cmd+/", "ctrl+/"]) && r.slashFocusesSearch
        && r.rail.at(-1) === "system" && r.digitLast === "system" && r.digit1 === "appearance" && r.escapeCloses
        && r.eventOpens && r.altShiftPCloses;
      return { ok, same: r };
    },
  },
  {
    // dock-shell.js: nút ghim chuyển nổi ↔ ghim; khi ghim, vỏ Dock vào aux-pane-split của chủ nhà (cột phải, cao trọn
    // vùng làm việc) và cấu hình ghi prismDockPinned; khi nổi, vỏ về #ag-prism-overlay-portal. Ghim thì bấm ra ngoài
    // không đóng Dock.
    name: "Ghim / bỏ ghim Dock: chỗ gắn, hình học, cấu hình",
    upstream: "prism-dock-channel",
    run: async (tab) => {
      const saved = await cfgOf(tab);
      const where = () => tab.ev(`(() => { const h = document.querySelector('[data-testid="ag-prism-dock-host"]');
        const p = h?.parentElement; const b = h?.getBoundingClientRect();
        return { parent: p?.getAttribute('data-testid') || p?.id || null,
          layout: window.__agPrismDock.getState().layout,
          rightEdge: b ? Math.round(innerWidth - b.right) : null, width: b ? Math.round(b.width) : null,
          splitRow: p ? getComputedStyle(p).flexDirection : null }; })()`);
      await openDock(tab);
      const overlay = await where();
      await clickDock(tab, '[data-dock-action="pin"]');
      await tab.until("window.__agPrismDock.getState().layout === 'pinned'", 8000);
      await sleep(800);
      const pinned = await where();
      const cfgPinned = await tab.until("window.__agPrism.getState().cfg.prismDockPinned === true", 10000);
      // Bấm vào nền trang bên trái (không phải nút): Dock ghim vẫn mở.
      await tab.click(200, 600);
      await sleep(600);
      const stillOpen = await tab.ev("window.__agPrismDock.getState().open");
      await clickDock(tab, '[data-dock-action="pin"]');
      await tab.until("window.__agPrismDock.getState().layout === 'overlay'", 8000);
      await sleep(800);
      const unpinned = await where();
      const cfgUnpinned = await tab.until("window.__agPrism.getState().cfg.prismDockPinned === false", 10000);
      await closeDock(tab);
      const restored = await restoreCfg(tab, { prismDockPinned: saved.prismDockPinned ?? false });
      const same = {
        overlayParent: overlay.parent, pinnedParent: pinned.parent, pinnedLayout: pinned.layout,
        pinnedSplitIsRow: pinned.splitRow === "row", pinnedAtRightEdge: pinned.rightEdge === 0,
        pinnedWidth: pinned.width, cfgPinned: Boolean(cfgPinned), pinnedClickOutsideKeepsOpen: stillOpen,
        unpinnedParent: unpinned.parent, cfgUnpinned: Boolean(cfgUnpinned),
      };
      const ok = same.overlayParent === "ag-prism-overlay-portal" && same.pinnedParent === "aux-pane-split"
        && same.pinnedSplitIsRow && same.pinnedAtRightEdge && same.cfgPinned && same.pinnedClickOutsideKeepsOpen
        && same.unpinnedParent === "ag-prism-overlay-portal" && same.cfgUnpinned && restored;
      return { ok, same, info: { overlay, pinned, unpinned, restored } };
    },
  },
  {
    // prism-dock-overlay-scroll: lớp phủ nền của Dock nổi để pointer-events:none (bánh xe cuộn trang bên trái đi
    // thẳng xuống trang); nhấn trong Dock rồi nhả ngoài không đóng; bấm vào nền trang bên trái thì đóng.
    name: "Dock nổi: lớp phủ không chặn cuộn, bấm ngoài thì đóng",
    upstream: "prism-dock-overlay-scroll",
    run: async (tab) => {
      await openDock(tab);
      await sleep(600);
      const scrim = await tab.ev(`(() => { const s = ${inDock(".dock-backdrop-scrim")};
        return s ? getComputedStyle(s).pointerEvents : null; })()`);
      const leftHit = await tab.ev(`(() => { const e = document.elementFromPoint(200, 600);
        return !!e && !e.closest('[data-testid="ag-prism-dock-host"]'); })()`);
      const box = await tab.ev(`(() => { const b = ${inDock(".prism-dock")}?.getBoundingClientRect();
        return b ? [b.x, b.y, b.width, b.height] : null; })()`);
      // Nhấn trong Dock (vùng trống đầu Dock), kéo và nhả ở trang bên trái.
      const [x0, y0] = [box[0] + box[2] / 2, box[1] + box[3] - 30];
      await mouse(tab, "mouseMoved", x0, y0);
      await mouse(tab, "mousePressed", x0, y0, "left", 1);
      await mouse(tab, "mouseMoved", 200, 600, "left", 1);
      await mouse(tab, "mouseReleased", 200, 600, "left", 0);
      await sleep(500);
      const dragOutKeepsOpen = await tab.ev("window.__agPrismDock.getState().open");
      await tab.click(200, 600);
      const clickOutsideCloses = Boolean(await tab.until("window.__agPrismDock.getState().open === false", 5000));
      const same = { scrimPointerEvents: scrim, leftPageReceivesPointer: leftHit, dragOutKeepsOpen,
        clickOutsideCloses };
      return { ok: scrim === "none" && leftHit && dragOutKeepsOpen && clickOutsideCloses, same };
    },
  },
  {
    // dock-shell.js + dock-tab-system-modules.js: thẻ của mô-đun tắt (hiddenDockTabs lúc khởi đầu) ẩn khỏi rail;
    // tìm "opacity" khớp điều khiển của mô-đun hình nền đang tắt và hiện nút bật lại [data-reenable-module]; bấm nút đó
    // gọi module-enable. Rồi thanh trượt "bóng mờ" của hình nền: kéo quá 4px và giữ 120ms thì Dock vào is-ghosting,
    // nhả chuột thì thôi. Cuối cùng tắt mô-đun bằng module-disable và trả cấu hình.
    name: "Thẻ ẩn, tìm kiếm bật lại mô-đun, thanh trượt bóng mờ",
    upstream: "prism-dock-channel",
    run: async (tab) => {
      const saved = await cfgOf(tab);
      await openDock(tab);
      const hiddenRail = await tab.ev(`[...(${ROOT}?.querySelectorAll('.rail-btn[data-tab]') ?? [])]
        .filter((b) => b.hidden || !b.getClientRects().length).map((b) => b.getAttribute('data-tab')).sort()`);
      await clickDock(tab, ".dock-search-input");
      await tab.P("Input.insertText", { text: "opacity" });
      const reenable = await tab.until(`(() => { const b = ${inDock('[data-reenable-module="wallpaper"]')};
        return !!b && b.getClientRects().length > 0; })()`, 6000);
      await clickDock(tab, '[data-reenable-module="wallpaper"]');
      const enabled = await tab.until(`window.__agPrism.getState().cfg.features?.wallpaper === true
        && !${inDock('.rail-btn[data-tab="wallpaper"]')}?.hidden`, 20000);
      // Thanh trượt độ mờ ở mục con optics của thẻ Hình nền.
      // Xóa ô tìm bằng phím xóa lùi (bảy ký tự của "opacity") để thẻ Hình nền hiện đủ.
      await clickDock(tab, ".dock-search-input");
      await tab.key("End", "End", 35);
      for (let i = 0; i < 7; i++) await tab.key("Backspace", "Backspace", 8);
      await tab.until("!window.__agPrismDock.getState().searchQuery", 5000);
      await railTo(tab, "wallpaper");
      const opt = await tab.until(`!!${inDock('[data-subtab="optics"]')}`, 10000);
      if (opt) await clickDock(tab, '[data-subtab="optics"]');
      const slider = '[data-testid="prism-wp-slider-opacity"]';
      const has = await tab.until(`!!${inDock(slider)}`, 10000);
      // Mô-đun vừa bật còn vẽ lại thẻ một lần khi dịch vụ hình nền báo trạng thái: đợi thẻ đứng yên rồi mới kéo.
      await sleep(2500);
      let ghost = { has: Boolean(has) };
      if (has) {
        const [x, y] = await centerOf(tab, inDock(slider));
        const ghosting = `!!${inDock(".is-ghosting")}`;
        await mouse(tab, "mouseMoved", x, y);
        await mouse(tab, "mousePressed", x, y, "left", 1);
        await mouse(tab, "mouseMoved", x + 2, y, "left", 1);
        await sleep(250);
        ghost.insideDeadzone = await tab.ev(ghosting);
        await mouse(tab, "mouseMoved", x + 12, y, "left", 1);
        ghost.afterMove = Boolean(await tab.until(ghosting, 2000));
        await mouse(tab, "mouseReleased", x + 12, y, "left", 0);
        ghost.afterRelease = !(await tab.until(`!${ghosting}`, 3000));
      }
      const off = await dockCall(tab, "module-disable", { moduleId: "wallpaper" });
      await sleep(1500);
      await closeDock(tab);
      const restored = await restoreCfg(tab, saved);
      const same = { hiddenRail, reenableButton: Boolean(reenable), enabledByButton: Boolean(enabled), ghost,
        disabled: off?.ok === true };
      const ok = J(hiddenRail) === J(START_LOOK.hiddenDockTabs.split(",").sort()) && same.reenableButton
        && same.enabledByButton && ghost.has && !ghost.insideDeadzone && ghost.afterMove
        && !ghost.afterRelease && same.disabled && restored;
      return { ok, same, info: { restored } };
    },
  },
  {
    // dock-tab-system-about.js: mục Giới thiệu ở mục con "general" mang móc data-ag-prism-managed-hide cho nút cập nhật
    // và gỡ cài đặt (bản cài được quản lý ẩn chúng); mục con "modules" là danh sách công tắc mô-đun.
    name: "Thẻ Hệ thống: mục con modules / general, móc managed-hide",
    upstream: "prism-dock-channel",
    run: async (tab) => {
      await openDock(tab);
      await railTo(tab, "system");
      await tab.until(`!!${inDock('[data-subtab="general"]')}`, 10000);
      const subtabs = await tab.ev(`[...${ROOT}.querySelectorAll('[data-subtab]')]
        .map((e) => e.getAttribute('data-subtab'))`);
      if (await tab.ev(`${inDock('[data-subtab="modules"]')}?.getAttribute('aria-selected') !== 'true'`)) {
        await clickDock(tab, '[data-subtab="modules"]');
      }
      const modules = await tab.until(`(() => {
        const l = [...${ROOT}.querySelectorAll('[data-dock-action="module-toggle"]')]
          .map((e) => e.getAttribute('data-module-id') + ':' + e.getAttribute('aria-checked'));
        return l.length ? l : 0; })()`,
      10000);
      await clickDock(tab, '[data-subtab="general"]');
      await tab.until(`!!${inDock('[data-dock-section="about-version"]')}`, 10000);
      const managedHide = await tab.ev(`[...${ROOT}.querySelectorAll('[data-ag-prism-managed-hide]')]
        .map((e) => e.getAttribute('data-ag-prism-managed-hide')).sort()`);
      await closeDock(tab);
      const same = { subtabs, modules, managedHide };
      return { ok: J(subtabs) === J(["modules", "general"]) && Array.isArray(modules)
        && managedHide.includes("update") && managedHide.includes("uninstall"), same };
    },
  },
  {
    // dock-tab-appearance.js (prism-dock-ui 27): hàng thu phóng của chủ nhà chỉ hiện khi có cầu electronNative đủ bốn
    // hàm; trên web không có cầu này nên hàng phải ẩn như replica. Ngôn ngữ "auto" (#349) theo navigator.language /
    // data-ag-cs-lang, không theo <html lang>.
    name: "Appearance: hàng hostZoom ẩn khi không có electronNative; ngôn ngữ auto",
    upstream: "prism-dock-ui",
    run: async (tab) => {
      await openDock(tab);
      await railTo(tab, "appearance");
      await sleep(800);
      const r = await tab.ev(`(() => { const row = ${inDock('[data-testid="prism-dock-ctrl-hostZoom"]')};
        const st = window.__agPrismDock.getState(); const nav = String(navigator.language || '').toLowerCase();
        return { electronNative: typeof window.electronNative,
          hostZoomRow: row ? (row.hidden || !row.getClientRects().length ? 'ẩn' : 'hiện') : 'không dựng',
          language: window.__agPrism.getState().cfg.language,
          dockLangFollowsNavigator: !!st.lang && nav.startsWith(String(st.lang).toLowerCase().slice(0, 2)),
          dockLangFollowsCsLang: st.lang === document.documentElement.getAttribute('data-ag-cs-lang') }; })()`);
      await closeDock(tab);
      const ok = r.electronNative === "undefined" && r.hostZoomRow !== "hiện" && r.language === "auto"
        && r.dockLangFollowsNavigator && r.dockLangFollowsCsLang;
      return { ok, same: r };
    },
  },
  {
    // theme-toggle.js: bấm đổi nền sáng ↔ tối (ghi themeOverride); bấm phải đặt lại "auto" và hiện thông báo
    // .ag-prism-theme-toast trong khoảng 1,8 giây rồi tự tắt.
    name: "Nút đổi nền: bấm đổi, bấm phải về auto kèm thông báo",
    upstream: "theme-toggle",
    run: async (tab) => {
      const saved = await cfgOf(tab);
      const btn = "document.getElementById('ag-prism-theme-toggle')";
      const theme = () => tab.ev("document.documentElement.getAttribute('data-ag-cs-theme')");
      const before = await theme();
      await clickAt(tab, btn, "nút đổi nền");
      const flipped = await tab.until(`document.documentElement.getAttribute('data-ag-cs-theme')
        !== ${J(before)}`, 5000);
      const override = (await cfgOf(tab)).themeOverride;
      // Đợi lượt chuyển nền (lớp ag-th-sw) xong: đang chuyển thì nút bỏ qua thao tác mới.
      await tab.until("!document.documentElement.classList.contains('ag-th-sw')", 5000);
      await sleep(800);
      const [x, y] = await centerOf(tab, btn);
      await mouse(tab, "mouseMoved", x, y);
      await mouse(tab, "mousePressed", x, y, "right", 2);
      await mouse(tab, "mouseReleased", x, y, "right", 0);
      const toast = Boolean(await tab.until("!!document.querySelector('.ag-prism-theme-toast')", 1500));
      const auto = await tab.until("window.__agPrism.getState().cfg.themeOverride === 'auto'", 5000);
      const gone = Boolean(await tab.until("!document.querySelector('.ag-prism-theme-toast')", 6000));
      await mouse(tab, "mouseMoved", 1430, 890);
      const restored = await restoreCfg(tab, { themeOverride: saved.themeOverride });
      const same = { flipped: Boolean(flipped), clickOverride: override === "light" || override === "dark",
        rightClickAuto: Boolean(auto), toast, toastGone: gone };
      return { ok: Object.values(same).every(Boolean) && restored, same, info: { before, override, restored } };
    },
  },
  {
    // Gói phụ của Dock (builders-prism-dock.cjs buildAuxDockBundle): mascot-stage-open và wp-gallery-open tiêm gói
    // qua đường đánh giá trong trang của bên truyền (CDP ở replica, đường truyền ở /code), lần sau dùng lại; mã băm
    // của gói phải trùng nhau ở hai trang. we-scene-props-open tiêm gói thuộc tính cảnh; môi trường cảnh Wallpaper
    // Engine (we-scene-env) thì mô-đun hình nền tắt trả wallpaper_service_unavailable, và chỉ có trên Windows.
    name: "Gói phụ: mascot-stage-open, wp-gallery-open, we-scene-props-open",
    upstream: "prism-dock-channel",
    run: async (tab) => {
      const pick = (r) => (r && typeof r === "object" ? { ok: r.ok === true, injected: r.injected ?? null,
        reused: r.reused ?? null, hash: r.codeHash ?? null, code: r.error?.code ?? r.code ?? null } : r);
      const first = {}, second = {};
      for (const a of ["mascot-stage-open", "wp-gallery-open", "we-scene-props-open"]) {
        first[a] = pick(await dockCall(tab, a));
        second[a] = pick(await dockCall(tab, a));
      }
      const env = pick(await dockCall(tab, "we-scene-env"));
      const same = { first, second, weSceneEnvWithWallpaperOff: env.code ?? env };
      const ok = Object.values(first).every((r) => r.ok) && Object.values(second).every((r) => r.ok);
      return { ok, same };
    },
  },
];
