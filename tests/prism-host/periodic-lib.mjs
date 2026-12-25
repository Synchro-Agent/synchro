// Phần dùng chung của kiểm thử bảng chọn model với Prism (thanh mức suy luận Ch14, bảng tuần hoàn Ch8) trên hai trang:
// replica gốc của upstream (workbench/replica.html) và /code của Levitate. Mọi thao tác là chuột / phím thật của Chrome
// (Input.*); trạng thái của chủ nhà đọc ở chỗ chủ nhà giữ nó.
//
// Replica: chủ nhà gốc đặt bốn tầng React của bảng chọn quanh cả nút chọn lẫn bảng, nên Prism đọc danh sách model từ
// chính nút chọn (bảng tuần hoàn, huy hiệu phím nhỏ). replica.js chỉ gắn bốn tầng đó (buildMockFiberContext) lên bảng
// đang mở, nên khi nhấn giữ nút chọn, bảng tuần hoàn trên replica báo "không có model". Bộ kiểm thử vì thế (chỉ trên
// tab replica, không sửa tệp nào của upstream):
//   - cho nút chọn mượn đúng bốn tầng mà replica.js vừa gắn lên bảng (thuộc tính đếm được như __reactFiber$ của React);
//   - ghi lại mọi lần gọi setModelConfigByLabelForConversation của tầng toàn cục rồi gọi tiếp hàm của replica với hai
//     tham số đầu đổi chỗ: hàm của replica nhận (mã hội thoại, nhãn) trong khi Prism gọi (nhãn, mã hội thoại, giữ mở)
//     như chủ nhà gốc (và như các bộ test upstream dựng), nên không đổi chỗ thì nhãn của replica bị ghi thành mã hội
//     thoại và replica không bao giờ chọn được gì qua Prism. Lần gọi ghi lại cho biết Prism đã chọn lựa chọn nào;
//   - sau mỗi lần ghi đặt lựa chọn mới vào bốn tầng đang mượn (replica.js chỉ dựng lại chúng khi bảng gốc đang mở).
// /code: Prism đọc bốn tầng thật của Levitate (ui/codespace/hoststore.tsx); lựa chọn của chủ nhà đọc ở khóa lưu của
// bảng chọn Levitate (p:codeModel, p:codeEffort, p:codeTeam) và nhãn của nút chọn.
import { sleep } from "../prism-ref/lib.mjs";

export const J = JSON.stringify;
export const TRIG = `document.querySelector('[data-testid="model-selector-trigger"]')`;
export const PANEL = `document.querySelector('[data-testid="model-selector-panel"]')`;
export const ROOT = `document.getElementById('ag-prism-periodic-picker-root')`;
export const PICKER = `window.__agPrismPeriodicPicker`;

/** Bảng tuần hoàn đang mở (API của Prism và gốc DOM của nó cùng báo mở). */
export const OPEN = `!!(${PICKER}?.getStatus?.()?.open) && ${ROOT}?.getAttribute('data-open') === '1'`;
/** Bảng chọn gốc của chủ nhà đang mở. */
export const NATIVE_OPEN = `(() => { const p = ${PANEL}; if (!p) return false;
  const b = p.getBoundingClientRect(); return b.width > 0 && b.height > 0; })()`;

export const centerOf = (tab, expr) => tab.ev(`(() => { const e = ${expr}; if (!e) return null;
  e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect();
  return b.width && b.height ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
const mouse = (tab, type, x, y, buttons = 0) => tab.P("Input.dispatchMouseEvent", { type, x, y,
  button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1 });

/** Bấm chuột thật vào phần tử (biểu thức JS). */
export async function clickOn(tab, expr, what = expr) {
  const c = await centerOf(tab, expr);
  if (!c) throw new Error("không thấy để bấm: " + what);
  await tab.click(c[0], c[1]);
  return c;
}

/** Nhấn chuột trái vào nút chọn model, giữ ms mili giây rồi nhả. onHold(tab) chạy giữa lúc giữ (đo vòng nhấn giữ). */
export async function pressTrigger(tab, ms, onHold) {
  const c = await centerOf(tab, TRIG);
  if (!c) throw new Error("không thấy nút chọn model");
  await mouse(tab, "mouseMoved", c[0], c[1]);
  await mouse(tab, "mousePressed", c[0], c[1], 1);
  const t0 = Date.now();
  const seen = onHold ? await onHold(tab) : null;
  await sleep(Math.max(0, ms - (Date.now() - t0)));
  await mouse(tab, "mouseReleased", c[0], c[1]);
  return seen;
}

/** Vòng nhấn giữ của Prism (.ag-pp-hold-ring) có hiện trong lúc giữ không (đợi tối đa 380 ms, trước mốc mở 420 ms). */
export const ringDuringHold = (tab) => tab.until(`!!document.querySelector('.ag-pp-hold-ring')`, 380)
  .then(Boolean);

/** Nhấn giữ để mở bảng tuần hoàn; trả về có mở không. */
export async function longPress(tab, ms = 750) {
  const ring = await pressTrigger(tab, ms, ringDuringHold);
  const open = Boolean(await tab.until(OPEN, 15000));
  // Chuột rời chỗ nút chọn: bảng mở có thể phủ lên nút, ô dưới chuột thành ô đang rê (tiêu đề, thanh mức theo ô đó).
  await mouse(tab, "mouseMoved", 4, 4);
  await sleep(500);
  return { ring, open };
}

/** Đóng bảng tuần hoàn bằng Esc (phím của Prism) nếu đang mở; đóng bảng chọn gốc nếu đang mở. */
export async function closeAll(tab) {
  for (let i = 0; i < 3; i++) {
    const p = await tab.ev(OPEN), n = await tab.ev(NATIVE_OPEN);
    if (!p && !n) break;
    await tab.key("Escape", "Escape", 27);
    await sleep(500);
  }
  await tab.ev("document.activeElement?.blur?.()");
  await sleep(300);
}

/** Mở bảng chọn gốc bằng một lần chạm nhanh vào nút chọn (Prism phát lại cú bấm gốc cho chủ nhà). */
export async function openNative(tab) {
  if (await tab.ev(NATIVE_OPEN)) return true;
  await pressTrigger(tab, 60);
  return Boolean(await tab.until(NATIVE_OPEN, 8000));
}

// ── Chủ nhà ở mỗi bên ────────────────────────────────────────────────────────────────────────────────────────────

/** Bộ móc của bộ kiểm thử trên replica (xem đầu tệp). Chạy lại được; trả true khi đã gắn. */
const REPLICA_HOOK = `(() => {
  if (window.__s13Hook) return true;
  const KEY = '__reactFiber$replica';
  window.__s13Commits = [];
  // replica.js chỉ dựng lại bốn tầng khi bảng gốc có trong trang; bảng đóng thì tầng nút chọn mượn giữ lựa chọn cũ.
  // Chủ nhà gốc vẽ lại cả cây sau mỗi lần chọn, nên sau mỗi lần ghi, đặt lựa chọn mới vào các tầng đang mượn.
  const sync = (label) => {
    for (let n = window.__s13Fiber, i = 0; n && i < 8; n = n.return, i++) {
      const p = n.memoizedProps, v = p && p.value;
      const pool = [...((p && p.modelOptions) || []), ...((v && v.modelOptions) || []),
        ...((v && v.orchestratorPlanners) || [])];
      const o = pool.find((x) => x && x.label === label);
      if (!o) continue;
      if (p && 'selectedModel' in p) p.selectedModel = o;
      if (v && 'selectedModel' in v) v.selectedModel = o;
    }
  };
  const wrap = (f) => {
    for (let n = f, i = 0; n && i < 8; n = n.return, i++) {
      const v = n.memoizedProps && n.memoizedProps.value;
      if (v && typeof v.setModelConfigByLabelForConversation === 'function' && !v.__s13) {
        const orig = v.setModelConfigByLabelForConversation;
        v.setModelConfigByLabelForConversation = function (...args) {
          window.__s13Commits.push({ args: args.map((a) => (typeof a === 'string' || typeof a === 'boolean'
            || a == null ? a : String(a))), at: performance.now() });
          const out = orig.call(this, args[1], args[0], ...args.slice(2));
          sync(args[0]);
          return out;
        };
        v.__s13 = true;
      }
    }
    return f;
  };
  // replica.js gán panel.__reactFiber$replica = buildMockFiberContext() mỗi lần vẽ lại hàng; móc setter trên nguyên mẫu
  // để mỗi lần gán được ghi lại rồi thành thuộc tính riêng đếm được như của React.
  Object.defineProperty(HTMLElement.prototype, KEY, { configurable: true,
    set(v) {
      let cur = wrap(v);
      window.__s13Fiber = cur;
      Object.defineProperty(this, KEY, { enumerable: true, configurable: true, get: () => cur,
        set: (n) => { cur = wrap(n); window.__s13Fiber = cur; } });
    } });
  const arm = () => document.querySelectorAll('[data-testid="model-selector-trigger"]').forEach((b) => {
    if (Object.prototype.hasOwnProperty.call(b, KEY)) return;
    Object.defineProperty(b, KEY, { get: () => window.__s13Fiber, enumerable: true, configurable: true });
  });
  // Bảng đã được vẽ trước khi gắn bộ móc thì giữ thuộc tính dữ liệu riêng: chuyển nó qua setter ở trên.
  document.querySelectorAll('[data-testid="model-selector-panel"]').forEach((p) => {
    if (!Object.prototype.hasOwnProperty.call(p, KEY)) return;
    const v = p[KEY];
    delete p[KEY];
    p[KEY] = v;
  });
  new MutationObserver(arm).observe(document.body, { childList: true, subtree: true });
  arm();
  window.__s13Hook = true;
  return true; })()`;

// Khóa lưu của Levitate mang tiền tố tài khoản (ui/userscope.ts: "u:<id>:p:<tên>"), nên tìm theo đuôi.
export const SYNCHRO_STATE = `(() => { const g = (k, d) => { const key = Object.keys(localStorage)
    .find((x) => x.endsWith(':p:' + k)); if (!key) return d;
  try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return d; } };
  return { model: g('codeModel', null), effort: g('codeEffort', null), team: Boolean(g('codeTeam', false)),
    label: ${TRIG}?.getAttribute('data-model-label') ?? null }; })()`;

/** Bộ chuyển cho từng bên: nhãn đang chọn của chủ nhà, chuẩn bị trang, và đọc các lần chọn. */
export const HOST = {
  replica: {
    hook: (tab) => tab.ev(REPLICA_HOOK),
    label: (tab) => tab.ev(`document.getElementById('ag-model-trigger-label')?.textContent.trim() ?? null`),
    async prepare(tab) {
      await tab.ev(REPLICA_HOOK);
      // Một lần mở bảng gốc để replica.js dựng bốn tầng của nó (bộ móc giữ lại cho nút chọn), rồi đóng.
      if (!(await tab.ev("!!window.__s13Fiber"))) {
        await openNative(tab);
        await closeAll(tab);
      }
      return Boolean(await tab.ev("!!window.__s13Fiber"));
    },
    commits: (tab) => tab.ev("(window.__s13Commits || []).map((c) => c.args[0])"),
    /** Chọn một model bằng hàng của chính bảng gốc replica (data-model-pick), như người dùng bấm. */
    async select(tab, label) {
      // Hàng đang chọn của replica mang nhãn kèm mức đang dùng, hàng khác mang nhãn trong danh mục: so theo tên gốc.
      const base = label.replace(/ \(.*\)$/, "");
      if ((await HOST.replica.label(tab))?.replace(/ \(.*\)$/, "") === base) return true;
      await openNative(tab);
      await clickOn(tab, `[...document.querySelectorAll('[data-model-pick]')]
        .find((b) => b.getAttribute('data-model-pick').replace(/ \\(.*\\)$/, '') === ${J(base)})`, label);
      await sleep(400);
      await closeAll(tab);
      return (await HOST.replica.label(tab))?.replace(/ \(.*\)$/, "") === base;
    },
  },
  code: {
    hook: async () => true,
    label: (tab) => tab.ev(`${TRIG}?.getAttribute('data-model-label') ?? null`),
    // Lần chạm đầu nạp bản đủ của bảng tuần hoàn (bản nhỏ chưa vẽ vòng nhấn giữ), như replica sau lần mở bảng gốc.
    async prepare(tab) {
      if (!(await tab.ev(`!!${PICKER}?.getStatus`))) {
        await openNative(tab);
        await closeAll(tab);
      }
      return Boolean(await tab.ev(`!!${PICKER}?.getStatus`));
    },
    state: (tab) => tab.ev(SYNCHRO_STATE),
    /** Chọn model (và mức) bằng hàng của bảng chọn Levitate. */
    async select(tab, key) {
      await openNative(tab);
      await clickOn(tab, `[...document.querySelectorAll('[data-testid="model-selector-effort-group-row"]')]
        .find((r) => r.getAttribute('data-key') === ${J(key)})`, key);
      await sleep(500);
      await closeAll(tab);
      return (await tab.ev(SYNCHRO_STATE)).model === key;
    },
  },
};

/** Lần chọn của chủ nhà kể từ mốc: replica đọc bộ ghi, /code đọc trạng thái bảng chọn Levitate. */
export async function hostMark(tab) {
  return tab.side === "replica" ? { n: (await HOST.replica.commits(tab)).length }
    : { st: await HOST.code.state(tab) };
}
export async function hostSince(tab, mark) {
  if (tab.side === "replica") return { commits: (await HOST.replica.commits(tab)).slice(mark.n) };
  const st = await HOST.code.state(tab);
  return { before: mark.st, after: st, changed: J(st) !== J(mark.st) };
}
