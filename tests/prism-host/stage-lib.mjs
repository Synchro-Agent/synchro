// Phần dùng chung của bộ kiểm thử linh vật (Ch10/10.5) và ảnh nền (Ch7) trên hai trang: replica gốc của upstream và
// /code của Levitate. Mọi thao tác là chuột / phím thật của Chrome (Input.*) trên chính Dock và lớp Prism mà daemon
// giao vào trang; lời gọi binding chỉ dùng đúng chỗ Dock tự gọi binding đó (bật / tắt mô-đun).
import { sleep } from "../prism-ref/lib.mjs";
import { centerOf, J } from "./enhancer-lib.mjs";

export const ROOT = `document.querySelector('[data-testid="ag-prism-dock-host"]')?.shadowRoot`;
export const inDock = (sel) => `${ROOT}?.querySelector(${J(sel)})`;
export const cfgOf = (tab) => tab.ev(`JSON.parse(JSON.stringify(window.__agPrism?.getState?.()?.cfg || {}))`);
export const dockCall = (tab, action, payload = {}) => tab.ev(`Promise.race([
  window.__agPrismDockBridge.call(${J(action)}, ${J(payload)}),
  new Promise((r) => setTimeout(() => r({ ok: false, error: { code: 'timeout' } }), 45000)),
])`);
export const ALT = 1, SHIFT = 8;

/** /code chạy như trang web thật: trình duyệt của người dùng không tới được cổng loopback của daemon trên máy chủ
 *  (máy giả lập cùng máy nên phải chặn tay), để mọi thứ trang lấy từ 127.0.0.1 hỏng như ngoài đời. */
export async function webOnly(tab) {
  if (tab.side !== "code" || tab.webOnly) return;
  await tab.P("Network.enable");
  await tab.P("Network.setBlockedURLs", { urls: ["http://127.0.0.1:*", "http://127.0.0.1:*/*"] });
  tab.webOnly = true;
}

/** Nhấn tâm phần tử (biểu thức JS) bằng chuột thật. Dock vẽ lại thẻ mỗi khi trạng thái daemon về (trên máy giả lập
 *  dev mỗi lượt mất vài trăm ms), nên phần tử có thể vừa được thay: đợi tới khi đo được rồi mới bấm. */
export async function clickAt(tab, expr, what = expr) {
  for (let i = 0; i < 40; i++) {
    const at = await centerOf(tab, expr);
    if (at) { await tab.click(at[0], at[1]); return at; }
    await sleep(250);
  }
  throw new Error("không thấy để bấm: " + what);
}
export const clickDock = (tab, sel) => clickAt(tab, inDock(sel), "Dock " + sel);

/** Đóng mọi lớp phủ bằng Esc (hộp thoại của Dock rồi Dock), bỏ tiêu điểm. */
export async function closeOverlays(tab) {
  for (let i = 0; i < 3; i++) {
    if (!(await tab.ev("!!window.__agPrismDock?.getState?.()?.open"))) break;
    await tab.key("Escape", "Escape", 27);
    await sleep(500);
  }
  await tab.ev("document.activeElement?.blur?.()");
  await sleep(300);
}

/** Mở Dock (Alt+Shift+P) ở thẻ id. */
export async function dockTab(tab, id) {
  if (!(await tab.ev("!!window.__agPrismDock?.getState?.()?.open"))) {
    await tab.ev("document.activeElement?.blur?.()");
    await tab.key("P", "KeyP", 80, ALT | SHIFT);
    if (!(await tab.until("window.__agPrismDock.getState().open === true", 5000))) throw new Error("Dock không mở");
  }
  if ((await tab.ev("window.__agPrismDock.getState().activeTab")) !== id) {
    await clickDock(tab, `.rail-btn[data-tab="${id}"]`);
    if (!(await tab.until(`window.__agPrismDock.getState().activeTab === ${J(id)}`, 8000))) {
      throw new Error("Dock không sang thẻ " + id);
    }
  }
  await sleep(800);
}

/** Bật / tắt mô-đun bằng đúng lời gọi Dock gửi khi bấm công tắc mô-đun, đợi cấu hình trong trang đổi theo. */
export async function setModule(tab, id, on) {
  const r = await dockCall(tab, on ? "module-enable" : "module-disable", { moduleId: id });
  const ok = await tab.until(`window.__agPrism?.getState?.()?.cfg?.features?.[${J(id)}] === ${on}`, 45000);
  if (!r?.ok || !ok) console.warn("[module]", tab.side, id, on, JSON.stringify(r?.error ?? r?.ok), Boolean(ok));
  return Boolean(r?.ok && ok);
}

/** Màu nền tính ra của phần tử: [r,g,b,a]. */
export const bgOf = (expr) => `(() => { const e = ${expr}; if (!e) return null;
  const m = getComputedStyle(e).backgroundColor.match(/[\\d.]+/g) || []; const v = m.map(Number);
  return v.length === 3 ? [...v, 1] : v; })()`;
