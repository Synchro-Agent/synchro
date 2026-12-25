// Bàn phím 3D của bảng tuần hoàn (DLC periodic-keyboard-3d, vendor/periodic-picker: WebGL2 + Canvas) chạy y hệt trên
// /code của Levitate và trên replica gốc (tests/prism-host/run.mjs, PRISM_SUITE=periodic, so `same`). Gói cài từ
// dist/dlc của thư mục cài, chỗ upstream tìm khi không tải được từ mạng (hai bên đều chặn mạng). Các mục nối nhau theo
// thứ tự: cài và bật từ Dock, mở và thao tác, rồi gỡ để trả lại bản 2D. Đo nhịp khung là đo thật trong trang; ngưỡng
// để rộng vì máy kiểm thử chạy nhiều việc cùng lúc.
import { sleep } from "../prism-ref/lib.mjs";
import { clickDock, closeDock, inDock, openDock, railTo } from "./dock-ch20.mjs";
import { HOST, J, OPEN, PICKER, ROOT, centerOf, clickOn, closeAll, hostMark, hostSince, longPress }
  from "./periodic-lib.mjs";
import { COMPOSER, TUNABLE, startRun, stopRun } from "./periodic-ch8.mjs";

const SHOTS = process.env.PRISM_SHOT_DIR;
const shot = (tab, name) => (SHOTS
  ? tab.shot(`${SHOTS}/${name}-${tab.side === "code" ? "levitate" : "goc"}.png`) : Promise.resolve());
const inRoot = (sel) => `${ROOT}?.querySelector(${J(sel)})`;
const DLC = '.prism-dlc-bar[data-prism-dlc="periodic-keyboard-3d"]';
const act = (name) => `${DLC} [data-prism-action="${name}"]`;
// Thẻ con Mô hình & Ô nhập.
const SUB = '[data-subtab="models"]';
const SEG3D = '[data-prism-control="periodicModelPicker"] [data-value="keyboard3d"]';
const CFG = `window.__agPrism?.getState?.()?.cfg?.periodicModelPicker`;
const setting = (tab, key, value) => tab.ev(`window.__agPrismSetting(${J(J({ key, value }))})`);
const status = (tab) => tab.ev(`${PICKER}?.getStatus?.() ?? null`);

/** Mở mục bảng chọn model trong thẻ Không gian làm việc của Dock. */
async function openPickerCard(tab) {
  const open = await openDock(tab) && await railTo(tab, "workspace");
  const seen = Boolean(await tab.until(`!!${inDock(DLC)}`, 10000));
  await clickDock(tab, SUB);
  await tab.ev(`${inDock(DLC)}?.scrollIntoView({ block: 'center' })`);
  await sleep(900);
  return open && seen;
}

/** Số khung hình và khoảng khung dài nhất trong ms mili giây. */
const frames = (tab, ms) => tab.ev(`new Promise((done) => { const t0 = performance.now(); let last = t0, n = 0, max = 0;
  const f = (t) => { n++; max = Math.max(max, t - last); last = t;
    if (t - t0 < ${ms}) requestAnimationFrame(f); else done({ fps: Math.round(n * 1000 / (t - t0)),
      longest: Math.round(max) }); };
  requestAnimationFrame(f); })`);

export const PERIODIC_3D_CHECKS = [
  {
    name: "Dock: bản 3D khóa khi chưa cài; bấm Cài đặt thì cài gói có mã băm khớp, rồi chuyển sang 3D",
    upstream: "dlc-manager-service",
    async run(tab) {
      const card = await openPickerCard(tab);
      const before = await tab.ev(`({ locked: ${inDock(SEG3D)}?.getAttribute('data-locked') ?? null,
        install: !!${inDock(act("dlc-install"))} })`);
      await shot(tab, "periodic-3d-dock-truoc");
      await clickDock(tab, act("dlc-install"));
      const installed = Boolean(await tab.until(`!!${inDock(act("dlc-uninstall"))}`, 40000));
      await sleep(600);
      const error = await tab.ev(`${inDock('[data-testid="prism-ws-dlc-error"]')}?.textContent ?? ''`);
      await clickDock(tab, SEG3D);
      const on = Boolean(await tab.until(`${CFG} === 'keyboard3d'`, 15000));
      await sleep(1500);
      const after = await tab.ev(`({ locked: ${inDock(SEG3D)}?.getAttribute('data-locked') ?? null,
        active: ${inDock(SEG3D)}?.getAttribute('aria-pressed') })`);
      await shot(tab, "periodic-3d-dock-da-cai");
      await closeDock(tab);
      const same = { card, before, installed, error, on, after };
      return { ok: card && before.locked === "1" && before.install && installed && !error && on
        && after.active === "true" && !after.locked, same };
    },
  },
  {
    name: "nhấn giữ mở bàn phím 3D (WebGL), rê phím, khung hình chạy đều; phím F mở sân khấu toàn màn hình, R đặt lại",
    upstream: "w5-periodic-picker-perf",
    async run(tab) {
      await HOST[tab.side].prepare(tab);
      const lp = await longPress(tab, 900);
      await tab.until(`(${PICKER}?.getStatus?.()?.rendererMode ?? 'headless') !== 'headless'`, 15000);
      await sleep(2500);
      const st = await status(tab);
      const keys = await tab.ev(`({ keys: ${ROOT}.querySelectorAll('.ag-pp-key').length,
        avail: ${ROOT}.querySelectorAll('.ag-pp-key[data-available="1"]').length,
        aux: ${ROOT}.querySelectorAll('.ag-pp-aux-key').length,
        canvas: ${ROOT}.querySelectorAll('canvas').length > 0,
        inFlow: ${ROOT}.getAttribute('data-in-flow'), tier: ${ROOT}.getAttribute('data-dock-tier'),
        width: Math.round(${ROOT}.getBoundingClientRect().width) })`);
      await shot(tab, "periodic-3d-dock-nhung");
      const at = await centerOf(tab, inRoot('.ag-pp-key[data-available="1"]'));
      if (at) await tab.P("Input.dispatchMouseEvent", { type: "mouseMoved", x: at[0], y: at[1] });
      const pace = await frames(tab, 2000);
      await tab.key("f", "KeyF", 70);
      const full = Boolean(await tab.until(`${PICKER}.getStatus().stageMode === 'fullscreen'`, 5000));
      await sleep(1800);
      await shot(tab, "periodic-3d-san-khau");
      await tab.ev(`${PICKER}.setChassisOrbit?.(0.4, 0.2)`);
      const turned = await tab.ev(`Boolean(${PICKER}.getChassisOrbit()?.isRotated)`);
      await tab.key("r", "KeyR", 82);
      const reset = Boolean(await tab.until(`!${PICKER}.getChassisOrbit()?.isRotated`, 5000));
      await tab.key("f", "KeyF", 70);
      const inFlow = Boolean(await tab.until(`${PICKER}.getStatus().stageMode !== 'fullscreen'`, 5000));
      await setting(tab, "themeOverride", "light");
      await tab.until(`document.documentElement.getAttribute('data-ag-cs-theme') === 'light'`, 10000);
      await sleep(2000);
      await shot(tab, "periodic-3d-dock-nhung-sang");
      await setting(tab, "themeOverride", "auto");
      await closeAll(tab);
      const closed = !(await tab.ev(OPEN));
      const same = { open: lp.open, renderer: st?.rendererMode, status: st?.status, keys: keys.keys, aux: keys.aux,
        canvas: keys.canvas, drawer: keys.inFlow, tier: keys.tier, width: keys.width, hasModels: keys.avail > 0,
        full, turned, reset, inFlow, closed };
      return { ok: lp.open && /webgl/i.test(st?.rendererMode ?? "") && keys.canvas && same.hasModels && full && reset
        && inFlow && closed && pace.fps >= 10, same, pace, st };
    },
  },
  {
    name: "trong hội thoại khay 3D nằm trong luồng, đẩy ô soạn lên; bấm phím phụ đổi model của chủ nhà",
    upstream: "periodic-picker (3D)",
    async run(tab) {
      // Đang ở Orchestrator thì phím model chỉ đổi người lập kế hoạch: bắt đầu từ một model thường.
      await HOST[tab.side].prepare(tab);
      await HOST[tab.side].select(tab, TUNABLE[tab.side]);
      if (!(await startRun(tab)) || !(await stopRun(tab))) throw new Error("không tạo được hội thoại");
      await tab.until(`!!document.querySelector('[data-testid="conversation-view"]')`, 10000);
      await sleep(1500);
      const top0 = await tab.ev(`${COMPOSER}.getBoundingClientRect().top`);
      await longPress(tab, 900);
      await sleep(2500);
      const top = await tab.ev(`${COMPOSER}.getBoundingClientRect().top`);
      const inConv = await tab.ev(`!!${ROOT}?.closest('[data-testid="conversation-view"]')`);
      await shot(tab, "periodic-3d-hoi-thoai");
      const m = await hostMark(tab);
      // Phím nằm trong hình WebGL. Lần nhấn Tab đầu Prism mới đặt nút bấm được (trợ năng) đúng lên từng phím; lấy chỗ
      // đó làm chỗ bấm chuột thật.
      await tab.key("Tab", "Tab", 9);
      await sleep(500);
      await clickOn(tab, inRoot('.ag-pp-aux-key[data-aux-id="claude-opus"]'), "phím phụ Opus");
      await sleep(1500);
      const got = await hostSince(tab, m);
      const picked = tab.side === "replica" ? got.commits.some((l) => /Opus/.test(String(l)))
        : /opus/.test(got.after?.model ?? "");
      await shot(tab, "periodic-3d-chon-opus");
      await closeAll(tab);
      const same = { inConv, pushed: top < top0 - 40, picked };
      return { ok: Object.values(same).every(Boolean), top0, top, got, same };
    },
  },
  {
    name: "Dock: gỡ gói 3D có hỏi lại, gỡ xong về bản 2D",
    upstream: "module-lifecycle-and-dock-actions",
    async run(tab) {
      const card = await openPickerCard(tab);
      await clickDock(tab, act("dlc-uninstall"));
      const MODAL = `(${inDock('.dock-modal-layer .dock-modal-card')} ?? null)`;
      const asked = Boolean(await tab.until(`!!${MODAL}`, 6000));
      await sleep(500);
      await shot(tab, "periodic-3d-go-hoi-lai");
      await clickOn(tab, `[...(${MODAL}?.querySelectorAll('button') ?? [])].at(-1)`, "nút xác nhận gỡ");
      const gone = Boolean(await tab.until(`!!${inDock(act("dlc-install"))}`, 20000));
      const back = Boolean(await tab.until(`${CFG} === 'standard'`, 15000));
      await closeDock(tab);
      // Bản 3D được tháo rồi bản nhỏ của 2D được giao lại; nhấn trước lúc đó thì chưa có gì để mở.
      await tab.until(`!!window.__agPrismPeriodicStub || ${PICKER}?.getStatus?.()?.pickerVariant === '2d'`, 20000);
      const at = await tab.ev(`({ stub: !!window.__agPrismPeriodicStub, st: ${PICKER}?.getStatus?.() ?? null,
        view: !!document.querySelector('[data-testid="conversation-view"]'),
        dis: document.querySelector('[data-testid="model-selector-trigger"]')?.disabled })`);
      const lp = await longPress(tab, 900);
      const is2d = await tab.ev(`!!${inRoot(".ag-pp2d-cell")}`);
      await closeAll(tab);
      const same = { card, asked, gone, back, open: lp.open, is2d };
      return { ok: Object.values(same).every(Boolean), same, at };
    },
  },
];
