// Kiểm thử bảng chọn model với Prism chạy nguyên văn: thanh mức suy luận (Ch14: crystal-prism-core, orch-crystal-panel,
// vendor/effort-slider) và bảng tuần hoàn 2D (Ch8: vendor/periodic-picker, bản nhỏ giao trước rồi nâng cấp), chạy y hệt
// trên /code của Levitate và trên replica gốc của upstream (tests/prism-host/run.mjs, PRISM_SUITE=periodic, so `same`).
// Mỗi mục mang tên bộ test upstream mà nó chuyển sang: các bộ đó dựng DOM giả rồi gọi thẳng mã Prism; ở đây là chính mã
// do daemon giao vào trang thật, thao tác bằng chuột / phím thật của Chrome và đọc kết quả ở chỗ chủ nhà giữ lựa chọn.
// Phần `same` chỉ chứa cấu trúc và kết quả đúng / sai (replica chạy tiếng Anh với danh mục model riêng, /code tiếng
// Việt).
//
// Không chuyển được trên web (ghi trong kết quả, không giả lập): w5-periodic-picker-perf và phần 3D của periodic-picker
// cần gói DLC bàn phím 3D đã ký trên máy (builders-studio.cjs readVerifiedPeriodic3d); không có gói thì Prism tự chạy
// bản 2D. Phím F (bật / tắt sân khấu) và R (đặt lại góc nhìn) chỉ có trong bản 3D (periodic-picker.js), không có Ctrl.
import { sleep } from "../prism-ref/lib.mjs";
import { HOST, J, OPEN, NATIVE_OPEN, PANEL, PICKER, ROOT, TRIG, centerOf, clickOn, closeAll, hostMark, hostSince,
  longPress, openNative, pressTrigger, ringDuringHold } from "./periodic-lib.mjs";

const SHOTS = process.env.PRISM_SHOT_DIR;
// Trạng thái có ảnh gốc từ trang demo của upstream (workbench/periodic-demo.html, bản 3D): ảnh replica của chúng mang
// đuôi -replica-goc để đứng cạnh ảnh demo (tests/prism-host/periodic-demo-shots.mjs).
const DEMO_STATES = new Set(["periodic-2d-open", "periodic-mini-keycap", "periodic-dock-push"]);
/** Ảnh cặp của trạng thái (khi có PRISM_SHOT_DIR), 1440x900 rồi 390x844: <tên>[-390]-goc.png (replica) và
 *  <tên>[-390]-levitate.png (/code). Khung 390 là khung điện thoại giả lập; chụp xong trả lại 1440x900. */
async function shot(tab, name) {
  if (!SHOTS) return;
  const tail = tab.side === "code" ? "levitate" : DEMO_STATES.has(name) ? "replica-goc" : "goc";
  await tab.shot(`${SHOTS}/${name}-${tail}.png`);
  await tab.size(390, 844, true);
  await sleep(1200);
  await tab.shot(`${SHOTS}/${name}-390-${tail}.png`);
  await tab.size(1440, 900, false);
  await sleep(1200);
}
const inRoot = (sel) => `${ROOT}?.querySelector(${J(sel)})`;
const COMPOSER = `document.querySelector('[data-testid="agent-input-box"]')`;
const RUNNING = `!!document.querySelector('[data-testid="input-cancel-button"]')`;
const MEM = `(() => { try { return JSON.parse(localStorage.getItem('ag.prism.effortMemory.v1')); }
  catch (e) { return { error: String(e) }; } })()`;
/** Model thử ở mỗi bên, có thanh mức (replica: danh mục của replica.js, /code: danh mục giả lập). */
const OPUS = { replica: "Claude Opus 4.6 (High)", code: "anthropic/claude-opus-5-5" };
const TUNABLE = { replica: "Gemini 4 Carbon (High)", code: "anthropic/claude-sonnet-5-5" };

/** Chủ nhà có nhận lựa chọn khớp điều kiện không (replica: lần gọi ghi lại; /code: khóa lưu của bảng chọn Levitate). */
function hostGot(side, since, want) {
  if (side === "replica") return since.commits.some((l) => want.replica(String(l)));
  return Boolean(since.changed && want.code(since.after));
}

async function sim(tab, action) {
  // Nút mô phỏng của bàn thử replica (không phải giao diện chủ nhà); bấm bằng chuột thật nếu đang hiện.
  const sel = `document.querySelector('[data-sim-action=${J(action)}]')`;
  const at = await centerOf(tab, sel);
  if (at) await tab.click(at[0], at[1]);
  else await tab.ev(`${sel}?.click()`);
  await sleep(600);
}

/** Đưa mỗi bên vào khung hội thoại đang chạy một lượt (replica: mô phỏng phát chữ; /code: một lượt thật chảy chậm). */
async function startRun(tab) {
  if (tab.side === "replica") {
    await sim(tab, "go-conv");
    if (!(await tab.ev(RUNNING))) await sim(tab, "toggle-streaming");
    return Boolean(await tab.until(RUNNING, 8000));
  }
  await clickOn(tab, `document.querySelector('[data-testid="cs-editor"]')`, "ô soạn");
  await tab.P("Input.insertText", { text: "Kiểm thử khóa bảng chọn #streamslow" });
  await sleep(250);
  await tab.key("Enter", "Enter", 13);
  return Boolean(await tab.until(RUNNING, 30000));
}
async function stopRun(tab) {
  if (!(await tab.ev(RUNNING))) return true;
  await clickOn(tab, `document.querySelector('[data-testid="input-cancel-button"]')`, "nút dừng");
  return Boolean(await tab.until(`!${RUNNING}`, 20000));
}

export const PERIODIC_CHECKS = [
  {
    name: "bản nhỏ giao trước; nhấn giữ lần đầu nạp bản đủ và mở luôn",
    upstream: "r2-coldstart-and-v8-pool",
    async run(tab) {
      await HOST[tab.side].hook(tab);
      // Bản nhỏ là điều kiện của mục này: nhấn trước khi daemon giao nó thì chưa có gì của Prism để thử. Số ms chờ nằm
      // trong kết quả để giao chậm vẫn lộ ra.
      const t0 = Date.now();
      await tab.until("!!window.__agPrismPeriodicStub", 20000);
      const before = { waitedMs: Date.now() - t0, ...await tab.ev(`({ full: !!${PICKER}?.getStatus,
        stub: !!window.__agPrismPeriodicStub })`) };
      const lp = await longPress(tab, 900);
      const after = await tab.ev(`({ status: ${PICKER}?.getStatus?.()?.status, variant: ${PICKER}?.getStatus?.()
        ?.pickerVariant, renderer: ${PICKER}?.getStatus?.()?.rendererMode })`);
      await closeAll(tab);
      return { ok: before.stub && !before.full && lp.open && after.status === "active", before, lp, after,
        same: { stubFirst: before.stub, coldWithoutFull: !before.full, openedOnFirstHold: lp.open, status: after.status,
          variant: after.variant, renderer: after.renderer } };
    },
  },
  {
    name: "nhấn giữ hiện vòng rồi mở bảng tuần hoàn; chạm nhanh vẫn mở bảng gốc của chủ nhà",
    upstream: "periodic-picker",
    async run(tab) {
      const prepared = await HOST[tab.side].prepare(tab);
      const lp = await longPress(tab);
      const st = await tab.ev(`({ native: ${NATIVE_OPEN}, htmlOpen: document.documentElement
        .getAttribute('data-ag-pp-open'), held: document.documentElement.getAttribute('data-ag-pp-holding') })`);
      await closeAll(tab);
      await pressTrigger(tab, 60);
      const tap = { native: Boolean(await tab.until(NATIVE_OPEN, 6000)), picker: await tab.ev(OPEN) };
      await closeAll(tab);
      const same = { ring: lp.ring, open: lp.open, nativeDismissed: !st.native, htmlOpen: st.htmlOpen,
        tapOpensNative: tap.native, tapOpensPicker: tap.picker };
      return { ok: prepared && lp.ring && lp.open && !st.native && tap.native && !tap.picker, prepared, same };
    },
  },
  {
    name: "bảng 2D chỉ bật ô của model có thật và đánh dấu model đang chọn",
    upstream: "periodic-picker-2d",
    async run(tab) {
      const picked = await HOST[tab.side].select(tab, TUNABLE[tab.side]);
      const host = await HOST[tab.side].label(tab);
      const lp = await longPress(tab);
      const r = await tab.ev(`(() => { const r = ${ROOT}; const st = ${PICKER}.getStatus();
        const on = [...r.querySelectorAll('.ag-pp2d-cell[data-available="1"], .ag-pp2d-aux-btn[data-available="1"]')];
        const sel = r.querySelectorAll('.is-selected');
        return { status: st, title: r.querySelector('[data-testid="ag-pp-well-title"]')?.textContent,
          available: st.availableCount, enabled: on.length, selected: sel.length,
          selectedIsEnabled: [...sel].every((e) => e.getAttribute('data-available') === '1'),
          orchAux: !!r.querySelector('.ag-pp2d-aux-btn[data-aux-id="orchestrator"]'),
          effortBar: !!r.querySelector('[data-testid="ag-pp-effort-bar"]'),
          effortShown: r.querySelector('[data-testid="ag-pp-effort-bar"]')?.hidden === false }; })()`);
      await shot(tab, "periodic-2d-open");
      await closeAll(tab);
      const same = { open: lp.open, hasModels: r.available > 0 && r.enabled > 0, oneSelected: r.selected >= 1,
        selectedIsEnabled: r.selectedIsEnabled, orchAux: r.orchAux, effortShown: r.effortShown };
      return { ok: picked && lp.open && same.hasModels && same.oneSelected && r.effortShown, picked, host, detail: r,
        same };
    },
  },
  {
    name: "bấm ô đổi model của chủ nhà, đổi mức, Esc đóng không hoàn tác; nhớ mức theo model",
    upstream: "periodic-picker-interaction",
    async run(tab) {
      await longPress(tab);
      const m1 = await hostMark(tab);
      await clickOn(tab, inRoot('.ag-pp2d-aux-btn[data-aux-id="claude-opus"]'), "ô Opus");
      await sleep(800);
      const SEL = `(({ selectedZ, selectedAuxIndex, orchLatched }) => ({ selectedZ, selectedAuxIndex, orchLatched }))(
        ${PICKER}.getStatus())`;
      const opus = { open: await tab.ev(OPEN), host: await hostSince(tab, m1), sel: await tab.ev(SEL),
        title: await tab.ev(`${inRoot('[data-testid="ag-pp-well-title"]')}?.textContent.trim()`) };
      const m2 = await hostMark(tab);
      await clickOn(tab, inRoot('.ag-pp2d-effort-btn[data-ag-pp-effort="low"]'), "mức thấp");
      await sleep(800);
      const low = { open: await tab.ev(OPEN), host: await hostSince(tab, m2), mem: await tab.ev(MEM) };
      const m3 = await hostMark(tab);
      await tab.key("Escape", "Escape", 27);
      await sleep(800);
      const esc = { open: await tab.ev(OPEN), host: await hostSince(tab, m3) };
      const gotOpus = hostGot(tab.side, opus.host, { replica: (l) => /^Claude Opus/.test(l),
        code: (a) => a.model === OPUS.code && /Claude Opus/.test(a.label) });
      const gotLow = hostGot(tab.side, low.host, { replica: (l) => l === "Claude Opus 4.6 (Low)",
        code: (a) => a.effort === "low" && a.model === OPUS.code });
      const noRollback = tab.side === "replica" ? esc.host.commits.length === 0 : !esc.host.changed;
      const memLow = Object.values(low.mem?.models || {}).includes("low");
      const same = { opusKeepsOpen: opus.open, hostGotOpus: gotOpus, lowKeepsOpen: low.open, hostGotLow: gotLow,
        memLow, escCloses: !esc.open, noRollback };
      return { ok: Object.values(same).every(Boolean), opus, low, esc, same };
    },
  },
  {
    name: "huy hiệu phím nhỏ trên nút chọn theo model chủ nhà đang chọn, không chặn chuột",
    upstream: "periodic-picker (mini keycap)",
    async run(tab) {
      const picked = await HOST[tab.side].select(tab, OPUS[tab.side]);
      await tab.until(`/OP/.test(${TRIG}?.querySelector('.ag-pp-mini-keycap')?.textContent || '')`, 6000);
      const k = await tab.ev(`(() => { const k = ${TRIG}?.querySelector('.ag-pp-mini-keycap');
        return k ? { text: k.textContent.replace(/\\s+/g, ' ').trim(), pe: getComputedStyle(k).pointerEvents,
          inTrigger: !!k.closest('[data-testid="model-selector-trigger"]') } : null; })()`);
      await shot(tab, "periodic-mini-keycap");
      const same = { keycap: Boolean(k), symbol: k?.text.match(/[A-Z][A-Za-z]?/)?.[0] ?? null,
        pointerEvents: k?.pe ?? null, inTrigger: k?.inTrigger ?? false };
      return { ok: picked && same.keycap && same.pointerEvents === "none", picked, keycap: k, same };
    },
  },
  {
    name: "thanh mức gắn vào bảng gốc khi mở, bấm thanh đổi mức một lần và bảng vẫn mở",
    upstream: "effort-slider-cascading-menu",
    async run(tab) {
      await HOST[tab.side].select(tab, TUNABLE[tab.side]);
      const opened = await openNative(tab);
      const mounted = Boolean(await tab.until(`!!${PANEL}?.querySelector('.ces-ag-section .ces-root')`, 15000));
      const geo = await tab.ev(`({ ready: document.documentElement.getAttribute('data-ces-slider-ready'),
        // Khung kính ngoài cùng của bảng (Prism đặt 368px cho khung, bảng bên trong lấp đầy phần trong khung).
        w: (${PANEL}.closest('[data-ces-panel-shell="1"], .agy-overlay[data-ag-cs-model-overlay="1"]') || ${PANEL})
          .offsetWidth,
        enhanced: ${PANEL}.classList.contains('ces-ag-panel-enhanced'),
        value: document.querySelector('.ces-ag-effort-value')?.textContent.trim() })`);
      const m = await hostMark(tab);
      // Bấm vào đầu thanh xa núm hơn để chắc chắn đổi mức.
      const track = await tab.ev(`(() => { const t = ${PANEL}.querySelector('.ces-ag-effort-row .ces-track');
        if (!t) return null; const b = t.getBoundingClientRect();
        const k = t.parentElement.querySelector('.ces-knob')?.getBoundingClientRect();
        const left = k ? k.x + k.width / 2 > b.x + b.width / 2 : true;
        return [left ? b.x + 3 : b.right - 3, b.y + b.height / 2]; })()`);
      if (track) await tab.click(track[0], track[1]);
      await sleep(900);
      const after = { open: await tab.ev(NATIVE_OPEN), host: await hostSince(tab, m),
        value: await tab.ev(`document.querySelector('.ces-ag-effort-value')?.textContent.trim()`) };
      await shot(tab, "model-menu-effort-slider");
      await closeAll(tab);
      const commits = tab.side === "replica" ? after.host.commits.length : after.host.changed ? 1 : 0;
      const same = { opened, mounted, ready: geo.ready, keepsOpen: after.open,
        oneCommit: commits === 1, valueChanged: after.value !== geo.value };
      return { ok: Object.values(same).every(Boolean), geo, after, same };
    },
  },
  {
    name: "khung kính ngoài và bảng model cùng 368px, không tràn ngang; khung được Prism đánh dấu",
    upstream: "model-selector-panel",
    async run(tab) {
      await openNative(tab);
      await tab.until(`!!${PANEL}?.querySelector('.ces-ag-section .ces-root')`, 15000);
      const r = await tab.ev(`(() => { const p = ${PANEL};
        const shell = p.closest('[data-ces-panel-shell="1"], .agy-overlay[data-ag-cs-model-overlay="1"]');
        const f = shell || p;
        return { shell: Boolean(shell), w: f.offsetWidth, noOverflow: f.scrollWidth <= f.clientWidth + 1,
          inner: p.offsetWidth <= f.offsetWidth }; })()`);
      await closeAll(tab);
      return { ok: r.w === 368 && r.noOverflow && r.inner, detail: r,
        same: { w368: r.w === 368, noOverflow: r.noOverflow, innerFits: r.inner } };
    },
  },
  {
    name: "kéo núm thanh mức: một lần ghi khi nhả; hàng Orchestrator bấm lần đầu giữ bảng mở và được chọn",
    upstream: "model-selector-resilience",
    async run(tab) {
      await HOST[tab.side].select(tab, TUNABLE[tab.side]);
      await openNative(tab);
      await tab.until(`!!${PANEL}?.querySelector('.ces-ag-section .ces-root')`, 15000);
      const g = await tab.ev(`(() => { const t = ${PANEL}.querySelector('.ces-ag-effort-row .ces-track');
        const k = t?.parentElement.querySelector('.ces-knob'); if (!t || !k) return null;
        const b = t.getBoundingClientRect(), kb = k.getBoundingClientRect();
        const x = kb.x + kb.width / 2; return { x, y: kb.y + kb.height / 2,
          to: x > b.x + b.width / 2 ? b.x + 2 : b.right - 2 }; })()`);
      const m = await hostMark(tab);
      if (g) {
        // Chuột thật đang kéo thì sự kiện di chuyển vẫn báo nút trái. Gửi "none" lúc nút đang nhấn là sự kiện không có
        // thật, và Chrome có thể thu quyền giữ con trỏ giữa chừng nên Prism kết thúc cú kéo sớm.
        const ev = (type, x, buttons) => tab.P("Input.dispatchMouseEvent", { type, x, y: g.y,
          button: type === "mouseMoved" && !buttons ? "none" : "left", buttons,
          clickCount: type === "mouseMoved" ? 0 : 1 });
        await ev("mouseMoved", g.x, 0);
        await ev("mousePressed", g.x, 1);
        for (let i = 1; i <= 8; i++) { await ev("mouseMoved", g.x + ((g.to - g.x) * i) / 8, 1); await sleep(40); }
        const midDrag = await hostSince(tab, m);
        await ev("mouseReleased", g.to, 0);
        await sleep(900);
        m.midDrag = tab.side === "replica" ? midDrag.commits.length : midDrag.changed ? 1 : 0;
      }
      const drag = await hostSince(tab, m);
      const commits = tab.side === "replica" ? drag.commits.length : drag.changed ? 1 : 0;
      const ORCH = `${PANEL}?.querySelector('[data-testid="model-selector-orchestrator"]')`;
      await clickOn(tab, ORCH, "hàng Orchestrator");
      await sleep(900);
      const first = { open: await tab.ev(NATIVE_OPEN),
        selected: await tab.ev(`${ORCH}?.getAttribute('data-ces-model-selected')`) };
      if (first.open) { await clickOn(tab, ORCH, "hàng Orchestrator"); await sleep(900); }
      const secondCloses = !(await tab.ev(NATIVE_OPEN));
      await closeAll(tab);
      // Lần bấm thứ hai Prism để cú bấm đi tiếp tới chủ nhà; đóng bảng hay không là việc của chủ nhà (bảng của
      // replica.js không đóng khi bấm hàng, bảng Levitate đóng như chủ nhà gốc), nên chỉ ghi lại, không so.
      const same = { knob: Boolean(g), noCommitMidDrag: m.midDrag === 0, oneCommit: commits === 1,
        orchFirstKeepsOpen: first.open, orchSelected: first.selected };
      return { ok: same.knob && same.noCommitMidDrag && same.oneCommit && first.open && first.selected === "true",
        hostClosedOnSecondClick: secondCloses, drag, same };
    },
  },
  {
    name: "hàng Orchestrator vẽ thanh tinh thể trong bảng gốc",
    upstream: "crystal-prism-core",
    async run(tab) {
      await openNative(tab);
      const ORCH = `${PANEL}?.querySelector('[data-testid="model-selector-orchestrator"]')`;
      if ((await tab.ev(`${ORCH}?.getAttribute('data-ces-model-selected')`)) !== "true") {
        await clickOn(tab, ORCH, "hàng Orchestrator");
        await sleep(900);
        if (!(await tab.ev(NATIVE_OPEN))) await openNative(tab);
      }
      const BAR = `!!${PANEL}?.querySelector('[data-testid="orchestrator-effort-bar"]')`;
      const bar = Boolean(await tab.until(BAR, 10000));
      const r = await tab.ev(`(() => { const p = ${PANEL}; return {
        canvas: !!p.querySelector('canvas[data-orch-crystal-canvas="true"]'),
        tunable: p.getAttribute('data-ces-orch-tunable'),
        orchSelected: p.querySelector('[data-testid="model-selector-orchestrator"]')
          ?.getAttribute('data-ces-model-selected') }; })()`);
      await sleep(600);
      await shot(tab, "orch-crystal");
      await closeAll(tab);
      const same = { bar, canvas: r.canvas, orchSelected: r.orchSelected };
      return { ok: bar && r.canvas, tunable: r.tunable, same };
    },
  },
  {
    name: "đang chạy một lượt thì nút chọn bị khóa: nhấn giữ không mở bảng tuần hoàn",
    upstream: "v108-periodic-lock-and-cssom",
    async run(tab) {
      if (tab.side === "code") await HOST.code.select(tab, OPUS.code);
      const running = await startRun(tab);
      await pressTrigger(tab, 750);
      await sleep(900);
      const openWhileRunning = await tab.ev(OPEN);
      await closeAll(tab);
      const stopped = await stopRun(tab);
      return { ok: running && !openWhileRunning && stopped,
        same: { running, openWhileRunning, stopped } };
    },
  },
  {
    name: "trong hội thoại bảng nằm trong luồng, đẩy ô soạn lên",
    upstream: "periodic-picker-2d (dock push)",
    async run(tab) {
      await tab.until(`!!document.querySelector('[data-testid="conversation-view"]')`, 10000);
      const top0 = await tab.ev(`${COMPOSER}?.getBoundingClientRect().top ?? null`);
      const lp = await longPress(tab);
      await sleep(600);
      const r = await tab.ev(`(() => { const r = ${ROOT}; return { inFlow: r?.getAttribute('data-in-flow'),
        inConv: !!r?.closest('[data-testid="conversation-view"]'),
        top: ${COMPOSER}?.getBoundingClientRect().top ?? null }; })()`);
      await shot(tab, "periodic-dock-push");
      await closeAll(tab);
      const same = { open: lp.open, inFlow: r.inFlow, inConv: r.inConv, pushed: top0 != null && r.top < top0 - 40 };
      return { ok: lp.open && r.inFlow === "1" && r.inConv && same.pushed, top0, top: r.top, same };
    },
  },
];

/** Không chuyển được trên web, kèm lý do (run.mjs in ra như mục bỏ qua). */
export const PERIODIC_NA = [
  { upstream: "w5-periodic-picker-perf",
    why: "đo bản bàn phím 3D (WebGL) cần gói DLC đã ký trên máy; web không tải" },
  { upstream: "v107-beta3-slider-slash (3, 4)",
    why: "đếm lần đọc khung / đi fiber bên trong mã Prism khi kéo; trang thật chỉ thấy được một lần ghi khi nhả" },
  { upstream: "periodic-picker (3D, phím F / R)",
    why: "phím F và R chỉ có trong bản 3D, không có Ctrl; bản 2D chỉ có Esc" },
];
