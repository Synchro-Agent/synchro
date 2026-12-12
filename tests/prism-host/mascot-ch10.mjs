// Kiểm thử hành vi của linh vật (Ch10: dual-mascot-rig.js, mascot-hop-transition, mascot-winter-decor) và sổ tay gắn
// bó (Ch10.5: mascot-bond-core, mascot-codex-ui, quán trọ Pixel của Dock), chạy y hệt trên /code của Levitate và trên
// replica gốc (tests/prism-host/run.mjs, PRISM_SUITE=mascot, so phần `same`). Mỗi mục ứng với một bộ test upstream
// vốn dựng DOM giả rồi gọi thẳng mã của rig; ở đây là chính rig do daemon giao vào ô soạn thật, thao tác bằng chuột /
// phím thật, đọc DOM, thuộc tính và cấu hình mà Prism để lại. Phần `same` không chứa chữ hiển thị (replica tiếng Anh,
// /code tiếng Việt). Bản cài mới tắt sẵn mô-đun linh vật: mục đầu bật nó qua Dock, mục cuối tắt trả lại.
import { sleep } from "../prism-ref/lib.mjs";
import { centerOf, EDITOR, J, shot } from "./enhancer-lib.mjs";
import { clickAt, clickDock, closeOverlays, cfgOf, dockTab, inDock, setModule, webOnly } from "./stage-lib.mjs";

const STAGE = `document.querySelector('.ag-cs-dual-stage')`;
const READY = `(() => { const c = [...document.querySelectorAll('.ag-cs-dual-stage .ag-v2-mascot-canvas')];
  return c.length > 0 && c.every((x) => x.width > 0); })()`;
const actors = (tab) => tab.ev(`[...document.querySelectorAll('.ag-cs-dual-stage .ag-v2-mascot-actor')]
  .map((e) => e.getAttribute('data-mascot-id'))`);
const actorAt = (id) => `document.querySelector('.ag-cs-dual-stage .ag-v2-mascot-actor[data-mascot-id=${J(id)}]')`;

/** Chọn đội hình ở thẻ Linh vật của Dock (nút data-mascot-preset), đợi rig vẽ lại xong, đóng Dock. */
async function lineup(tab, preset) {
  await dockTab(tab, "mascot");
  await clickDock(tab, `[data-mascot-preset="${preset}"]`);
  const ok = await tab.until(`window.__agPrism.getState().cfg.mascot === ${J(preset)}`, 15000);
  const checked = await tab.ev(`${inDock(`[data-mascot-preset="${preset}"]`)}?.getAttribute('aria-checked')`);
  await closeOverlays(tab);
  await tab.until(READY, 20000);
  await sleep(1500);
  return { ok: Boolean(ok), checked };
}

const P = (tab, type, x, y, buttons = 0) => tab.P("Input.dispatchMouseEvent",
  { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1 });

export const MASCOT_CHECKS = [
  {
    // Bản cài mới: mascot "off", features.mascot false, thẻ Linh vật ẩn khỏi rail. Bật mô-đun (lời gọi module-enable
    // của Dock) thì rig gắn sân khấu vào thẻ ô soạn: cua + mèo, mỗi con một canvas 96x84 (PX=3), đèn môi trường.
    name: "Bật mô-đun linh vật: cặp đôi cua + mèo đứng trên ô soạn",
    upstream: "dual-mascot-rig",
    run: async (tab) => {
      await webOnly(tab);
      await closeOverlays(tab);
      if ((await cfgOf(tab)).features?.mascot) {
        await setModule(tab, "mascot", false);
        await tab.until(`!${STAGE}`, 15000);
      }
      const before = await tab.ev(`!!${STAGE}`);
      const on = await setModule(tab, "mascot", true);
      if ((await cfgOf(tab)).mascot !== "crab") await lineup(tab, "crab");
      const ready = await tab.until(READY, 30000);
      await sleep(2000);
      const cfg = await cfgOf(tab);
      const geo = await tab.ev(`(() => { const s = ${STAGE}; const c = s.querySelector('.ag-v2-mascot-canvas');
        return { inComposer: !!s.closest('.surface-composer-card'), canvas: [c.width, c.height],
          crabAttr: document.documentElement.getAttribute('data-ag-cs-has-crab'),
          habitat: !!s.querySelector('.ag-v2-habitat-prop') }; })()`);
      const same = { before, on, mascot: cfg.mascot, feature: cfg.features?.mascot,
        tabShown: !String(cfg.hiddenDockTabs || "").split(",").includes("mascot"), actors: await actors(tab), ...geo };
      await shot(tab, "mascot-crab", { narrow: true });
      return { ok: !before && on && Boolean(ready) && same.actors.length === 2 && geo.inComposer, same };
    },
  },
  {
    // Đội hình bốn (cua, mèo, rồng, cá voi) chọn bằng thẻ đội hình của Dock; rồi trả về cặp đôi.
    name: "Đội hình Cả bốn chọn từ Dock, rồi trả về cặp đôi",
    upstream: "dual-mascot-rig",
    run: async (tab) => {
      const quad = await lineup(tab, "quad");
      const four = await actors(tab);
      await shot(tab, "mascot-quad");
      const back = await lineup(tab, "crab");
      const same = { quad: quad.ok, checked: quad.checked, four, back: back.ok, two: await actors(tab) };
      return { ok: quad.ok && four.length === 4 && back.ok, same };
    },
  },
  {
    // Một phiên chính: bấm vào ô soạn giữ linh vật ở đúng ô soạn đó (không nhảy sang khung khác), API nhảy có mặt.
    name: "Bấm vào ô soạn: linh vật ở lại ô soạn đang chọn",
    upstream: "mascot-hop-transition",
    run: async (tab) => {
      await clickAt(tab, EDITOR, "ô soạn");
      await sleep(1200);
      const same = await tab.ev(`(() => ({ hop: Object.keys(window.__agPrismMascotHop || {}).sort(),
        inComposer: !!${STAGE}?.closest('.surface-composer-card'),
        actors: document.querySelectorAll('.ag-cs-dual-stage .ag-v2-mascot-actor').length }))()`);
      await closeOverlays(tab);
      return { ok: same.hop.length > 0 && same.inComposer && same.actors === 2, same };
    },
  },
  {
    // Lõi gắn bó: 4 loài, 5 mức, 18 mục sổ tay; chọc nhẹ một linh vật (bấm chuột) cộng XP cho đúng con đó, lưu vào
    // kho của trang (localStorage, mỗi origin một kho: replica và /code khởi đầu như nhau trên hồ sơ Chrome mới).
    name: "Gắn bó: bấm chọc linh vật cộng XP cho đúng con đó",
    upstream: "mascot-bond-codex",
    run: async (tab) => {
      const snap = () => tab.ev(`JSON.parse(JSON.stringify(window.__agPrismMascotBond.readSnapshot()))`);
      const a = await snap();
      const at = await centerOf(tab, actorAt("clawd"));
      if (!at) throw new Error("không thấy cua");
      await tab.click(at[0], at[1]);
      await sleep(1500);
      const b = await snap();
      const xp = (s, id) => Number(s?.pets?.[id]?.xp ?? 0);
      const same = await tab.ev(`(() => { const B = window.__agPrismMascotBond; const n = (v) => Array.isArray(v)
        ? v.length : Object.keys(v || {}).length;
        return { api: Object.keys(B).filter((k) => !k.startsWith('__')).sort(), codex: n(B.CODEX_CATALOG),
          levels: n(B.BOND_LEVELS), species: B.PET_SPECIES }; })()`);
      same.poke = { clawd: xp(b, "clawd") - xp(a, "clawd"), cat: xp(b, "cat") - xp(a, "cat") };
      return { ok: same.codex === 18 && same.poke.clawd > 0 && same.poke.cat === 0, same };
    },
  },
  {
    // Sổ tay mở từ thẻ Linh vật của Dock (nút Mở sổ tay): hộp thoại trong Dock với bảng sổ tay, Esc đóng.
    name: "Sổ tay linh vật mở từ Dock, Esc đóng",
    upstream: "mascot-codex-ui",
    run: async (tab) => {
      await dockTab(tab, "mascot");
      const summary = await tab.ev(`(${inDock('[data-testid="prism-mascot-codex-summary"]')}?.textContent || '')
        .match(/\\d+\\s*\\/\\s*18/)?.[0]?.replace(/\\s/g, '') || null`);
      await clickDock(tab, '[data-testid="prism-mascot-codex-open"]');
      const open = await tab.until(`!!${inDock(".ag-cs-codex-panel")}`, 8000);
      await sleep(1200);
      const panel = await tab.ev(`(() => { const p = ${inDock(".ag-cs-codex-panel")}; return [...new Set([...p
        .querySelectorAll('[class]')].map((e) => [...e.classList].filter((c) => c.startsWith('ag-cs-codex')).join('.'))
        .filter(Boolean))].sort(); })()`);
      await shot(tab, "mascot-codex");
      await tab.key("Escape", "Escape", 27);
      const closed = await tab.until(`!${inDock(".ag-cs-codex-panel")}`, 5000);
      await closeOverlays(tab);
      const same = { summary, open: Boolean(open), panel, closed: Boolean(closed) };
      return { ok: same.open && same.closed && panel.length > 0, same };
    },
  },
  {
    // Quán trọ Pixel (dock-mascot-stage.js, gói giao theo yêu cầu qua mascot-stage-open): sân khấu canvas với các ô
    // linh vật, Esc đóng.
    name: "Quán trọ Pixel mở từ Dock, Esc đóng",
    upstream: "mascot-codex-ui",
    run: async (tab) => {
      await dockTab(tab, "mascot");
      await clickDock(tab, '[data-testid="prism-mascot-tavern-open"]');
      const open = await tab.until(`(() => { const s = ${inDock(".prism-tavern-stage")};
        return !!s && s.getBoundingClientRect().width > 0 && !!s.querySelector('canvas'); })()`, 15000);
      await sleep(2500);
      const slots = await tab.ev(`${inDock(".prism-tavern-slots")}?.children.length ?? 0`);
      const api = await tab.ev(`Object.keys(window.__agStarTavernPanel || {}).sort()`);
      await shot(tab, "tavern-stage");
      await tab.key("Escape", "Escape", 27);
      const closed = await tab.until(`!(${inDock(".prism-tavern-stage")}?.getBoundingClientRect().width > 0)`, 5000);
      await closeOverlays(tab);
      const same = { open: Boolean(open), slots, api, closed: Boolean(closed) };
      return { ok: same.open && slots > 0 && same.closed, same };
    },
  },
  {
    // Trang trí mùa đông của linh vật (mũ, khăn, bụi tuyết): mô-đun nạp cùng rig với đúng bảng tư thế của upstream.
    name: "Trang trí mùa đông của linh vật nạp cùng rig",
    upstream: "holiday-snow-and-mascot-winter",
    run: async (tab) => {
      const same = await tab.ev(`(() => { const W = window.__agPrismMascotWinterDecor || {};
        return { api: Object.keys(W).sort(), hatHide: W.HAT_HIDE_POSES, still: W.STATIC_POSES }; })()`);
      return { ok: same.api.includes("buildWinterLayers"), same };
    },
  },
  {
    // Đèn môi trường: đạo cụ pixel (SVG dữ liệu) không bắt chuột, loại đèn khớp đạo cụ (đèn bàn, đèn lồng, nến, lửa
    // trại: ấm; pha lê, lọ sao: lăng kính; còn lại: không), lớp CSS ánh sáng của rig có trong trang.
    name: "Đèn môi trường của sân khấu linh vật",
    upstream: "mascot-habitat-lights",
    run: async (tab) => {
      const same = await tab.ev(`(() => { const h = document.querySelector('.ag-cs-dual-stage .ag-v2-habitat-prop');
        const KIND = { lamp: 'warm', lantern: 'warm', candle: 'warm', campfire: 'warm', crystal: 'prism',
          starjar: 'prism' }; const mode = h?.getAttribute('data-habitat-mode') || '';
        return { prop: !!h, lightMatches: (KIND[mode] || null) === h?.getAttribute('data-habitat-light'),
          pointer: h && getComputedStyle(h).pointerEvents, svg: /^url\\("data:image\\/svg/.test(h?.style
          .backgroundImage || ''), css: !!document.getElementById('ag-prism-habitat-light-css') }; })()`);
      return { ok: same.prop && same.lightMatches && same.pointer === "none" && same.svg, same };
    },
  },
  {
    // Ánh sáng hướng: đạo cụ đứng bên phải các linh vật (hDir > 0), nên chỉ sườn phải được rọi.
    name: "Đạo cụ phát sáng đứng bên phải linh vật",
    upstream: "mascot-directional-lighting",
    run: async (tab) => {
      const same = await tab.ev(`(() => { const s = ${STAGE}; const h = s.querySelector('.ag-v2-habitat-prop');
        const xs = [...s.querySelectorAll('.ag-v2-mascot-actor')].map((a) => { const r = a.getBoundingClientRect();
          return r.x + r.width / 2; }); const r = h.getBoundingClientRect();
        return { propRight: r.x + r.width / 2 > Math.max(...xs) }; })()`);
      return { ok: same.propRight, same };
    },
  },
  {
    // Kéo thả bằng chuột: trong lúc kéo html mang data-ag-cs-mascot-drag="1", thả ra thì bỏ cờ và linh vật rơi về
    // sân khấu.
    name: "Kéo thả linh vật bằng chuột: cờ kéo, rơi về sân khấu",
    upstream: "v107-clawd-physics",
    run: async (tab) => {
      const at = await centerOf(tab, actorAt("clawd"));
      if (!at) throw new Error("không thấy cua");
      await P(tab, "mouseMoved", at[0], at[1]);
      await P(tab, "mousePressed", at[0], at[1], 1);
      for (let i = 1; i <= 10; i++) { await P(tab, "mouseMoved", at[0] - i * 9, at[1] - i * 7, 1); await sleep(30); }
      const during = await tab.ev(`document.documentElement.getAttribute('data-ag-cs-mascot-drag')`);
      await P(tab, "mouseReleased", at[0] - 90, at[1] - 70);
      await sleep(3500);
      const after = await tab.ev(`document.documentElement.getAttribute('data-ag-cs-mascot-drag')`);
      const landed = await tab.ev(`(() => { const s = ${STAGE}.getBoundingClientRect();
        return [...document.querySelectorAll('.ag-cs-dual-stage .ag-v2-mascot-actor')].every((a) => {
          const r = a.getBoundingClientRect(); return r.x >= s.x - 40 && r.right <= s.right + 40
            && r.bottom <= s.bottom + 8 && r.y >= s.y - 120; }); })()`);
      const same = { during, after, landed };
      return { ok: during === "1" && after === null && landed, same };
    },
  },
  {
    // Sân khấu không chặn ô soạn: lớp sân khấu không bắt chuột, chỉ từng linh vật bắt chuột; sân khấu ẩn với trình
    // đọc màn hình.
    name: "Sân khấu không chặn chuột vào ô soạn",
    upstream: "w5-ui-mascot-qa",
    run: async (tab) => {
      const same = await tab.ev(`(() => { const s = ${STAGE}; const a = s.querySelector('.ag-v2-mascot-actor');
        return { stage: getComputedStyle(s).pointerEvents, actor: getComputedStyle(a).pointerEvents,
          ariaHidden: s.getAttribute('aria-hidden') }; })()`);
      return { ok: same.stage === "none" && same.actor !== "none", same };
    },
  },
  {
    // Nút cuộn xuống đáy (.agy-scroll-bottom của chủ nhà) đè lên linh vật: con trỏ tới đó thì rig nhường chuột
    // (data-ag-mascot-sb-yield), nút biến mất thì thôi. Nút là đồ thử đặt đúng chỗ linh vật trên cả hai trang (trang
    // chủ chưa có hội thoại nên chưa có nút thật).
    name: "Linh vật nhường chuột cho nút cuộn xuống đáy",
    upstream: "scroll-bottom-mascot-yield",
    run: async (tab) => {
      const at = await centerOf(tab, actorAt("cat"));
      if (!at) throw new Error("không thấy mèo");
      await tab.ev(`(() => { const b = document.createElement('button'); b.className = 'agy-scroll-bottom';
        b.id = 'prism-host-sb-fixture'; b.style.cssText = 'position:fixed;left:${at[0] - 15}px;top:${at[1] - 15}px;'
          + 'width:30px;height:30px;z-index:5'; document.body.appendChild(b); return 1; })()`);
      await P(tab, "mouseMoved", at[0], at[1]);
      await sleep(500);
      const yielded = await tab.ev(`${STAGE}.getAttribute('data-ag-mascot-sb-yield')`);
      await tab.ev(`document.getElementById('prism-host-sb-fixture')?.remove()`);
      await P(tab, "mouseMoved", at[0] + 200, at[1] - 300);
      await sleep(500);
      const after = await tab.ev(`${STAGE}.getAttribute('data-ag-mascot-sb-yield')`);
      const same = { yielded, after };
      return { ok: yielded === "1" && after === null, same };
    },
  },
  {
    // Tắt mô-đun (module-disable): rig và sổ tay tháo hết khỏi trang, cấu hình về như bản cài mới.
    name: "Tắt mô-đun linh vật: sân khấu tháo khỏi trang",
    upstream: "mascot-bond-codex",
    run: async (tab) => {
      const off = await setModule(tab, "mascot", false);
      const gone = await tab.until(`!${STAGE}`, 15000);
      const cfg = await cfgOf(tab);
      const same = { off, gone: Boolean(gone), feature: cfg.features?.mascot,
        tabHidden: String(cfg.hiddenDockTabs || "").split(",").includes("mascot"),
        rimLeft: await tab.ev(`document.documentElement.getAttribute('data-ag-cs-has-crab')`) };
      return { ok: off && same.gone, same };
    },
  },
];
