// Kiểm thử hành vi của ảnh nền dựng sẵn (Ch7: vendor/wallpaper/*, L0 giao lúc tiêm, L1 runtime và L2 HUD trang tự xin
// qua binding request-runtime-bundle / request-hud-bundle), chạy y hệt trên /code của Levitate và trên replica gốc
// (tests/prism-host/run.mjs, PRISM_SUITE=wallpaper, so phần `same`). Mỗi mục ứng với một bộ test upstream vốn gọi
// thẳng wallpaper-service / optics-* / runtime trên DOM giả; ở đây là chính lớp ảnh nền do daemon giao vào trang thật,
// bật bằng công tắc của Dock, chọn ảnh bằng thẻ trong thư viện, phím thật (Alt+Shift+V), đọc DOM, thuộc tính và
// trạng thái mà Prism để lại. /code chạy như trang web thật: cổng loopback của daemon bị chặn (webOnly), nên ảnh
// master tới trang dưới dạng blob: (máy chủ đổi URL loopback trong biểu thức, xem server/prismtransport.ts).
// Bản cài mới tắt sẵn mô-đun ảnh nền: mục đầu bật, mục cuối tắt trả lại.
import { sleep } from "../prism-ref/lib.mjs";
import { J, shot } from "./enhancer-lib.mjs";
import { ALT, bgOf, cfgOf, clickDock, closeOverlays, dockTab, inDock, ROOT, setModule, SHIFT, webOnly }
  from "./stage-lib.mjs";

const DBG = (tab) => tab.ev(`JSON.parse(JSON.stringify(window.__agPrismWallpaper?.getDebugState?.() || {}))`);
const WP = (tab) => tab.ev(`JSON.parse(JSON.stringify(window.__agPrismDock?.getState?.()?.wallpaper || {}))`);
const SWITCH = '[data-testid="prism-wp-master-enabled"]';
const MOUNTED = `window.__agPrismWallpaper?.getDebugState?.()?.runtimeMounted === true`;
const card = (id) => `[data-testid="prism-wp-world-${id}"]`;
/** Các thuộc tính data-ag-*wp* trên <html> (lớp ảnh nền đánh dấu trạng thái ở đây). */
const HTML_WP = `Object.fromEntries([...document.documentElement.attributes]
  .filter((a) => /^data-ag-(prism-)?wp|^data-ag-prism-wallpaper/.test(a.name)).map((a) => [a.name, a.value]))`;

/** Mở thư viện ảnh nền trong Dock, bấm thẻ ảnh id, đợi runtime đổi sang ảnh đó. */
async function pick(tab, id) {
  const now = `window.__agPrismWallpaper?.getDebugState?.()?.mediaKey === ${J("builtin:" + id)}`;
  // Dock vẽ lại cả thư viện mỗi lần trạng thái daemon về; thẻ vừa đo có thể bị thay ngay lúc bấm, nên thử lại vài vòng
  // (mở lại Dock từ đầu) thay vì coi một lần trượt là hỏng.
  for (let round = 0; round < 3; round++) {
    try {
      if (round) await closeOverlays(tab);
      await dockTab(tab, "wallpaper");
      await tab.until(`!!${inDock(card(id))}`, 45000);
      await clickDock(tab, card(id));
      if (await tab.until(now, 20000)) break;
    } catch (e) {
      console.warn("[wallpaper] chọn ảnh vòng", round, tab.side, id, e?.message || e);
    }
  }
  const ok = await tab.ev(now);
  await sleep(2500);
  return Boolean(ok);
}

/** Công tắc của Dock khớp cấu hình mà client ảnh nền đang giữ. */
const SYNCED = `${inDock(SWITCH)}?.getAttribute('aria-checked')
  === String(window.__agPrismWallpaper?.getState?.()?.enabled === true)
  && window.__agPrismDock.getState().wallpaper?.config?.enabled === window.__agPrismWallpaper.getState().enabled`;
const RUNNING = `${MOUNTED} && window.__agPrismWallpaper.getDebugState().enabled === true
  && window.__agPrismWallpaper.getDebugState().renderMode !== 'idle'`;

/** Bật hình nền bằng công tắc của Dock cho tới khi runtime vẽ. Dock giữ trạng thái ảnh nền lần trước cho tới khi
 *  get-state của nó về (sau khi mô-đun vừa bật lại, công tắc có thể còn vẽ "bật" trong khi cấu hình đã tắt), nên chỉ
 *  bấm khi công tắc khớp cấu hình mà client ảnh nền đã đọc; công tắc bật mà runtime chưa vẽ thì tắt rồi bật lại. */
async function switchOn(tab) {
  for (let round = 0; round < 3; round++) {
    if (await tab.ev(RUNNING)) return true;
    try {
      await closeOverlays(tab);
      await dockTab(tab, "wallpaper");
      if (!(await tab.until(SYNCED, 45000))) throw new Error("công tắc chưa khớp cấu hình");
      if (await tab.ev(`window.__agPrismWallpaper.getState().enabled === true`)) {
        await clickDock(tab, SWITCH);
        await tab.until(`window.__agPrismWallpaper.getState().enabled === false && ${SYNCED}`, 30000);
        await sleep(1500);
      }
      await clickDock(tab, SWITCH);
      if (await tab.until(RUNNING, 45000)) return true;
    } catch (e) {
      console.warn("[wallpaper] bật công tắc vòng", round, tab.side, e?.message || e);
    }
  }
  return false;
}

export const WALLPAPER_CHECKS = [
  {
    // Bật mô-đun (module-enable của Dock), rồi công tắc Bật hình nền của thẻ Hình nền: trang tự xin L1 runtime qua
    // binding, vẽ ảnh dựng sẵn mặc định Deep Sea Glow (obsidian-caustics); máy chủ studio của daemon đang chạy.
    name: "Bật hình nền từ Dock: runtime L1 vẽ Deep Sea Glow",
    upstream: "wallpaper-lifecycle-audio",
    run: async (tab) => {
      await webOnly(tab);
      await closeOverlays(tab);
      if ((await cfgOf(tab)).features?.wallpaper) {
        await setModule(tab, "wallpaper", false);
        await tab.until(`!window.__agPrismWallpaper`, 30000);
      }
      const on = await setModule(tab, "wallpaper", true);
      // Kênh ảnh nền (L0) giao lại sau khi bật mô-đun: đợi client mới gắn, đọc xong cấu hình thật và (nếu cấu hình
      // đang bật) nhận xong runtime L1, rồi mới mở Dock bấm công tắc.
      await tab.until(`window.__agPrismWallpaper?.getDebugState?.()?.destroyed === false
        && window.__agPrismWallpaper.getState().schemaVersion >= 2`, 45000);
      await sleep(5000);
      const mounted = await switchOn(tab);
      // Lần chạy trước có thể dừng ở ảnh khác: chọn lại ảnh mặc định (bấm thẻ ảnh khi đang tắt thì Dock tự bật hình
      // nền, nên chỉ chọn sau khi đã bật).
      if ((await WP(tab)).slots?.dark?.source?.builtinId !== "obsidian-caustics") await pick(tab, "obsidian-caustics");
      await closeOverlays(tab);
      await sleep(3000);
      const d = await DBG(tab);
      const wp = await WP(tab);
      const same = { on, mounted: Boolean(mounted), runtime: await tab.ev("!!window.__agPrismWallpaperRuntimeFactory"),
        renderMode: d.renderMode, mediaKey: d.mediaKey, mediaTag: d.mediaTag, studio: wp.diagnostics?.studioRunning,
        html: (await tab.ev(HTML_WP))["data-ag-prism-wallpaper"] };
      await shot(tab, "wallpaper-obsidian-caustics", { narrow: true });
      return { ok: on && same.mounted && same.renderMode === "builtin" && same.studio === true, same };
    },
  },
  {
    // Ảnh dựng sẵn có ảnh master (Sunlit Blinds: daylight-blinds.avif + bản đồ sâu): runtime nạp ảnh từ masterAssets.
    // Replica: URL loopback của máy chủ studio; /code: blob: tạo từ bản vendored cùng origin.
    name: "Chọn Sunlit Blinds: ảnh master nạp được trên trang",
    upstream: "v107-beta3-wallpaper",
    run: async (tab) => {
      const picked = await pick(tab, "daylight-blinds");
      const masters = (await WP(tab)).masterAssets?.["daylight-blinds"] || {};
      const scheme = (u) => String(u || "").split(":")[0];
      // Ảnh master không nằm trong DOM: stage-bridge.js nạp hai ảnh vào Image rồi vẽ bằng WebGL (depth sandwich).
      const webgl = await tab.until(`window.__agPrismWallpaper?.getDebugState?.()?.webglActive === true`, 20000);
      const d = await DBG(tab);
      await closeOverlays(tab);
      await sleep(1500);
      await shot(tab, "wallpaper-daylight-blinds");
      const want = tab.side === "code" ? "blob" : "http";
      const same = { picked, mediaKey: d.mediaKey, renderMode: d.renderMode, webgl: Boolean(webgl),
        depth: d.depthSandwichTier, masters: Object.keys(masters).sort(), lastError: d.lastError };
      return { ok: picked && same.webgl && scheme(masters.beauty) === want && scheme(masters.depth) === want,
        same, info: { beauty: scheme(masters.beauty), depth: scheme(masters.depth) } };
    },
  },
  {
    // Một khe duy nhất (sân khấu tối): đổi ảnh ghi vào slots.dark; quay lại ảnh cũ thì phơi sáng nhớ theo ảnh được
    // trả về nguyên vẹn (mediaPresets).
    name: "Một khe ảnh nền: đổi ảnh ghi slots.dark, quay lại giữ thông số",
    upstream: "wallpaper-presets",
    run: async (tab) => {
      const a = await WP(tab);
      const back = await pick(tab, "obsidian-caustics");
      const b = await WP(tab);
      await closeOverlays(tab);
      const same = { first: a.slots?.dark?.source?.builtinId, active: a.activeSlotKey, effective: a.effectiveSlotKey,
        back, now: b.slots?.dark?.source?.builtinId, exposure: b.slots?.dark?.exposure };
      return { ok: same.first === "daylight-blinds" && back && same.now === "obsidian-caustics", same };
    },
  },
  {
    // Bật hình nền nhớ chủ đề trước đó (preWallpaperTheme) và luôn phục vụ ảnh của khe tối dù chủ nhà sáng hay tối.
    name: "Khe tối dùng chung, nhớ chủ đề trước khi bật hình nền",
    upstream: "wallpaper-slot-isolation",
    run: async (tab) => {
      const w = await WP(tab);
      const same = { pre: w.preWallpaperTheme, sync: w.syncLightDarkSlot, active: w.activeSlotKey,
        effective: w.effectiveSlotKey, light: w.slots?.light?.source?.builtinId };
      return { ok: same.effective === "dark", same };
    },
  },
  {
    // Màu của giao diện hài hòa theo ảnh: nhân cách màu (persona), sắc phủ, quầng đáy đánh dấu trên <html>.
    name: "Màu giao diện theo ảnh nền (persona, sắc phủ)",
    upstream: "wallpaper-optics-harmony",
    run: async (tab) => {
      const h = await tab.ev(HTML_WP);
      const same = { persona: h["data-ag-wp-persona"], tint: h["data-ag-wp-tint"],
        adaptive: h["data-ag-wp-adaptive-tint"], live: h["data-ag-wp-live"] };
      return { ok: Boolean(same.persona), same };
    },
  },
  {
    // Bộ phân tích ảnh (optics-dna) xếp loại ảnh, chọn tông, sân khấu và cảnh; độ tương phản APCA của chữ.
    name: "Phân tích ảnh nền: loại ảnh, tông, sân khấu, tương phản",
    upstream: "wallpaper-curator",
    run: async (tab) => {
      const d = await DBG(tab);
      const same = { archetype: d.archetype, tone: d.toneKey, stage: d.stage, scene: d.scene, apca: d.apcaLc,
        focal: d.focalPoint };
      return { ok: Boolean(same.archetype && same.tone), same };
    },
  },
  {
    // Kính của khung: thanh bên và ô soạn thành kính trong (nền có alpha < 1), mặt chủ nhà trong suốt để ảnh lộ ra.
    name: "Thanh bên và ô soạn thành kính trên ảnh nền",
    upstream: "wallpaper-glass-titlebar-ripple",
    run: async (tab) => {
      const side = await tab.ev(bgOf(`document.querySelector('[data-testid="sidebar-split"]>div:first-child')`));
      const comp = await tab.ev(bgOf(`document.querySelector('.surface-composer-card')`));
      const glass = (c) => Array.isArray(c) && c[3] > 0 && c[3] < 1;
      const same = { sidebarGlass: glass(side), composerGlass: glass(comp),
        surface: (await tab.ev(HTML_WP))["data-ag-wp-surface"] };
      return { ok: same.sidebarGlass && same.composerGlass, same };
    },
  },
  {
    // Quầng sáng đáy dưới ô soạn và phần đầu khung theo ảnh nền.
    name: "Quầng sáng đáy của ảnh nền",
    upstream: "wallpaper-titlebar-aux-aura",
    run: async (tab) => {
      const h = await tab.ev(HTML_WP);
      const same = { aura: h["data-ag-wp-bottom-aura"], rim: h["data-ag-prism-wp-rim"],
        grain: h["data-ag-prism-wp-grain"] };
      return { ok: same.aura === "1", same };
    },
  },
  {
    // Lớp tối phủ hội thoại (convOverlay mặc định: theo chủ đề) và lớp hạt phim nằm trong gốc ảnh nền.
    name: "Lớp tối phủ hội thoại và hạt phim",
    upstream: "wallpaper-video-and-scrim",
    run: async (tab) => {
      const same = await tab.ev(`(() => { const r = document.getElementById('ag-prism-wallpaper-root');
        const dim = r?.querySelector('.ag-prism-wp-dim'), grain = r?.querySelector('.ag-prism-wp-grain');
        return { layers: [...(r?.children || [])].map((e) => e.className), dim: !!dim, grain: !!grain,
          fixed: r && getComputedStyle(r).position, z: r && getComputedStyle(r).zIndex }; })()`);
      same.overlay = (await WP(tab)).config?.convOverlay ?? null;
      return { ok: same.dim && same.fixed === "fixed", same };
    },
  },
  {
    // Rê chuột khắp cửa sổ không làm runtime đổi trạng thái hay báo lỗi (điểm nhìn giữ nguyên).
    name: "Rê chuột qua ảnh nền: runtime đứng yên, không lỗi",
    upstream: "wallpaper-mouse-coords",
    run: async (tab) => {
      const a = await DBG(tab);
      for (const [x, y] of [[300, 200], [900, 450], [1300, 700], [700, 120]]) {
        await tab.P("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" });
        await sleep(120);
      }
      await sleep(600);
      const b = await DBG(tab);
      const same = { focal: b.focalPoint, sameFocal: J(a.focalPoint) === J(b.focalPoint), error: b.lastError };
      return { ok: same.sameFocal && !same.error, same };
    },
  },
  {
    // Cửa sổ mất tiêu điểm quá 1,2 giây: Prism đánh dấu data-ag-cs-win-blur, ảnh nền và linh vật thôi chạy hiệu
    // ứng; con trỏ quay lại thì bỏ dấu.
    name: "Cửa sổ mất tiêu điểm: ảnh nền nghỉ, có lại thì chạy",
    upstream: "wallpaper-perf-a-class",
    run: async (tab) => {
      // Một tab trống ra trước (như người dùng chuyển cửa sổ): trang mất tiêu điểm thật; đóng tab đó, rê chuột lại.
      const other = await tab.P("Target.createTarget", { url: "about:blank" });
      await sleep(2500);
      const blurred = await tab.ev(`document.documentElement.getAttribute('data-ag-cs-win-blur')`);
      const d = await DBG(tab);
      await tab.P("Target.closeTarget", { targetId: other.targetId });
      await tab.P("Page.bringToFront");
      await tab.P("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1200, y: 300, button: "none" });
      await sleep(1500);
      const back = await tab.ev(`document.documentElement.getAttribute('data-ag-cs-win-blur')`);
      const same = { blurred, back, procedural: d.proceduralRunning, ambilight: d.ambilightRunning };
      return { ok: blurred === "1" && back !== "1", same };
    },
  },
  {
    // Chế độ ngắm (Alt+Shift+V): giao diện mờ đi cho ảnh nền hiện rõ, phím lại lần nữa thì về.
    name: "Chế độ ngắm ảnh nền Alt+Shift+V",
    upstream: "wallpaper-moats",
    run: async (tab) => {
      await closeOverlays(tab);
      await tab.key("V", "KeyV", 86, ALT | SHIFT);
      const on = await tab.until(`document.documentElement.getAttribute('data-ag-wp-admire') === '1'`, 5000);
      await sleep(1500);
      await shot(tab, "wallpaper-admire");
      await tab.key("V", "KeyV", 86, ALT | SHIFT);
      const off = await tab.until(`!document.documentElement.hasAttribute('data-ag-wp-admire')`, 5000);
      await sleep(800);
      const same = { on: Boolean(on), off: Boolean(off) };
      return { ok: same.on && same.off, same };
    },
  },
  {
    // Nền chủ nhà trong suốt khi bật ảnh nền: body trong suốt, phần trống giữa trang không có lớp nền đặc nào che ảnh.
    name: "Khung chủ nhà không che ảnh nền",
    upstream: "wallpaper-cinema-chrome",
    run: async (tab) => {
      const same = await tab.ev(`(() => { const op = (e) => { const m = getComputedStyle(e).backgroundColor
          .match(/[\\d.]+/g) || []; return m.length === 3 || (m.length === 4 && Number(m[3]) >= 0.98); };
        const body = !op(document.body); const cover = [];
        for (const [x, y] of [[innerWidth * 0.9, innerHeight * 0.45], [innerWidth * 0.97, innerHeight * 0.97]]) {
          let e = document.elementFromPoint(x, y);
          while (e && e !== document.body && e !== document.documentElement) { if (op(e)) cover.push(e.tagName);
            e = e.parentElement; } }
        return { bodyClear: body, opaqueOverWallpaper: cover }; })()`);
      return { ok: same.bodyClear && same.opaqueOverWallpaper.length === 0, same };
    },
  },
  {
    // HUD của ảnh nền (L2, trang tự xin request-hud-bundle khi mở lần đầu): thanh tâm trạng ở đáy, đóng được. Mở
    // bằng openHud(true) của client, đúng lời gọi nút "Mở HUD" trong mục ảnh nền của Cài đặt.
    name: "HUD ảnh nền: mở, thanh tâm trạng, đóng",
    upstream: "wallpaper-studio",
    run: async (tab) => {
      await closeOverlays(tab);
      const r = await tab.ev(`window.__agPrismWallpaper.openHud(true)`);
      const shown = await tab.until(`(() => { const h = document.getElementById('ag-prism-wp-hud');
        return !!h && h.getBoundingClientRect().width > 0; })()`, 15000);
      await sleep(1500);
      const ui = await tab.ev(`(() => { const h = document.getElementById('ag-prism-wp-hud');
        return { chips: h.querySelectorAll('.ag-wp-hud-chip').length, moods: !!h.querySelector('.ag-wp-hud-moods'),
          api: Object.keys(window.__agPrismWallpaperHud || {}).filter((k) => !k.startsWith('__')).sort() }; })()`);
      await shot(tab, "wallpaper-hud");
      const c = await tab.ev(`window.__agPrismWallpaper.openHud(false)`);
      await sleep(800);
      const same = { opened: r?.ok === true && r?.open === true, shown: Boolean(shown), ...ui,
        closed: c?.open === false };
      return { ok: same.opened && same.shown && same.closed, same };
    },
  },
  {
    // Thư viện ảnh nền trong Dock (gói wp-gallery giao theo yêu cầu): bộ lọc, nhóm ảnh dựng sẵn, ảnh đang chọn.
    name: "Thư viện ảnh nền trong Dock",
    upstream: "wallpaper-curator",
    run: async (tab) => {
      await dockTab(tab, "wallpaper");
      await tab.until(`!!${inDock('[data-testid="prism-wp-filter-all"]')} && !!${inDock(card("daylight-blinds"))}`,
        45000);
      await tab.ev(`${inDock(SWITCH)}?.scrollIntoView({ block: 'start' })`);
      await sleep(1200);
      const same = await tab.ev(`(() => { const R = ${ROOT};
        const ids = (sel, a) => [...R.querySelectorAll(sel)].map((e) => e.getAttribute(a));
        return { filters: ids('[data-testid^="prism-wp-filter-"]', 'data-testid'),
          cards: ids('.wp-card[data-wp-kind="builtin"]', 'data-wp-id'),
          selected: ids('.wp-card.is-selected', 'data-wp-id'),
          controls: ['prism-wp-pick-btn', 'prism-wp-local-path', 'prism-wp-steam-detect']
            .filter((t) => R.querySelector('[data-testid="' + t + '"]')) }; })()`);
      await shot(tab, "dock-wallpaper-gallery");
      await closeOverlays(tab);
      return { ok: same.cards.length >= 5 && same.selected.length === 1, same };
    },
  },
  {
    // Thêm một cửa sổ mới của cùng bản cài (số cửa sổ đang mở đổi từ 1 lên 2): daemon giao kênh ảnh nền cho cửa sổ
    // mới, runtime tự gắn đúng ảnh đang chọn, không cần bấm gì; đóng cửa sổ đó thì cửa sổ cũ vẫn chạy.
    name: "Mở thêm cửa sổ: ảnh nền tự gắn, cửa sổ cũ vẫn chạy",
    upstream: "v107-beta3-update-resilience",
    run: async (tab) => {
      const win = await tab.fresh("");
      let same;
      try {
        win.side = tab.side;
        await webOnly(win);
        await win.P("Page.bringToFront");
        const mounted = await win.until(MOUNTED, 120000);
        await sleep(2500);
        const d = await DBG(win);
        same = { mounted: Boolean(mounted), mediaKey: d.mediaKey, renderMode: d.renderMode };
      } finally {
        await tab.closeTab(win);
        await tab.P("Page.bringToFront");
      }
      // Chrome báo daemon đóng tab ngay; đường truyền của /code chỉ biết khi trang không nối lại sau 20 giây (tải lại
      // cũng làm rớt SSE). Đợi cửa sổ vừa đóng rời danh sách tab để các lệnh sau của daemon không chờ trang đã đóng.
      if (tab.side === "code") {
        await tab.until(`fetch('/api/code/prism?state=1').then((r) => r.json())
          .then((j) => (j.state?.tabs || []).length === 1)`, 40000);
      }
      await sleep(1500);
      same.oldStill = (await DBG(tab)).renderMode;
      return { ok: same.mounted && same.oldStill === "builtin", same };
    },
  },
  {
    // Nút "Chọn tệp" của thư viện (pick-media): đo lúc binding đi ra còn kích hoạt người dùng không (điều kiện để trang
    // mở được bộ chọn tệp của trình duyệt), có còn trong sự kiện click không, và câu trả lời của daemon. Chỉ bấm trên
    // /code: ở replica daemon tham chiếu chạy trên chính máy này và sẽ mở hộp chọn tệp thật của hệ điều hành.
    name: "Nút Chọn tệp ảnh nền trên web: còn kích hoạt người dùng, daemon không mở hộp chọn",
    upstream: "pick-media",
    run: async (tab) => {
      if (tab.side !== "code") {
        return { ok: true, same: {}, info: "không bấm: daemon tham chiếu cùng máy sẽ mở hộp chọn tệp thật" };
      }
      const exec0 = await tab.ev(`fetch('/api/code/prism?state=1').then((r) => r.json())
        .then((j) => j.state?.daemon?.refused?.exec ?? -1)`);
      await dockTab(tab, "wallpaper");
      await tab.until(`!!${inDock('[data-testid="prism-wp-pick-btn"]')}`, 45000);
      // Đo trong trang: bọc binding (client ảnh nền đọc window.__agPrismWallpaperCall mỗi lần gọi), ghi trạng thái
      // kích hoạt người dùng và sự kiện đang phát lúc lời gọi pick-media đi ra, rồi gọi tiếp binding thật.
      await tab.ev(`(() => { const real = window.__agPrismWallpaperCall; window.__s15Pick = [];
        window.__agPrismWallpaperCall = function (s) {
          try { if (JSON.parse(s).action === 'pick-media') window.__s15Pick.push({
            active: navigator.userActivation?.isActive === true, event: window.event?.type || null }); }
          catch (e) { console.warn('[s15] payload ảnh nền không đọc được', e); }
          return real.call(this, s);
        };
        window.__s15PickReal = real; })()`);
      await clickDock(tab, '[data-testid="prism-wp-pick-btn"]');
      const called = await tab.until(`window.__s15Pick.length > 0`, 10000);
      const probe = await tab.ev(`window.__s15Pick[0] || null`);
      const refused = await tab.until(`fetch('/api/code/prism?state=1').then((r) => r.json())
        .then((j) => (j.state?.daemon?.refused?.exec ?? -1) > ${Number(exec0)})`, 20000);
      await sleep(1500);
      const toast = await tab.ev(`(() => { const R = ${ROOT};
        const t = R && [...R.querySelectorAll('[role="alert"], [role="status"], .toast, .dock-toast')]
          .map((e) => e.textContent.trim()).filter(Boolean); return t || []; })()`);
      await shot(tab, "wallpaper-pick-media");
      await tab.ev(`window.__agPrismWallpaperCall = window.__s15PickReal`);
      await closeOverlays(tab);
      const info = { called: Boolean(called), ...probe, daemonRefusedExec: Boolean(refused), toast };
      // Kết luận (plan mục 6): kích hoạt người dùng còn, nhưng tệp phải nằm trên máy daemon → không áp dụng trên web.
      return { ok: Boolean(called) && probe?.active === true && Boolean(refused), same: {}, info };
    },
  },
  {
    // Tắt mô-đun: features.wallpaper false, runtime và gốc ảnh nền tháo khỏi trang.
    name: "Tắt mô-đun ảnh nền: runtime tháo khỏi trang",
    upstream: "wallpaper-lifecycle-audio",
    run: async (tab) => {
      await dockTab(tab, "wallpaper");
      await tab.until(SYNCED, 45000);
      if (await tab.ev(`window.__agPrismWallpaper?.getState?.()?.enabled === true`)) {
        await clickDock(tab, SWITCH);
        await tab.until(`window.__agPrismWallpaper.getState().enabled === false && ${SYNCED}`, 30000);
      }
      await closeOverlays(tab);
      const off = await setModule(tab, "wallpaper", false);
      const gone = await tab.until(`!document.getElementById('ag-prism-wallpaper-root')`, 15000);
      const same = { off, gone: Boolean(gone), html: (await tab.ev(HTML_WP))["data-ag-prism-wallpaper"] ?? null };
      return { ok: off && same.gone, same };
    },
  },
];

// Phần của Ch7 không chạy trên web, kèm lý do (in ra cùng kết quả của bộ).
export const WALLPAPER_NA = [
  { upstream: "pick-media", why: "Chọn tệp ảnh nền: binding đi ra sau khi trình xử lý cú bấm đã xong (không còn "
    + "trong sự kiện click) nhưng kích hoạt người dùng tạm thời vẫn còn, "
    + "nhưng tệp chọn xong phải nằm trên máy của daemon và được phục vụ qua cổng loopback của máy chủ studio "
    + "(/api/wallpaper/media/*); trang web không tới được cổng đó. Trên web: daemon không mở được hộp chọn tệp nên "
    + "trả lỗi như upstream; Synchro Desktop chạy nguyên bản (hộp chọn tệp của máy người dùng)." },
  { upstream: "local-path / steam", why: "Đường dẫn nhập tay, thư mục Steam/Wallpaper Engine: là đường dẫn trên máy "
    + "của daemon (máy chủ Synchro dùng chung) nên mọi lời gọi ảnh nền mang path / mediaPath / authorizedRoot bị "
    + "giữ lại; Synchro Desktop chạy nguyên bản." },
];
