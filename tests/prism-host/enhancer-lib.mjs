// Phần dùng chung của bộ kiểm thử lớp làm đẹp chủ nhà của Prism (Ch15 workbenchEnhancer, Ch16 contextMenu, Ch22
// visualAccents, Ch26 hostPerf) trên hai trang: replica gốc của upstream (workbench/replica.html, màn hội thoại có
// Prism chạy thật) và /code của Levitate. Mọi thao tác là chuột / phím thật của Chrome (Input.*).
//
// /code: bộ kiểm thử tự dựng một phiên nhiều lượt bằng ô soạn thật trên máy chủ giả lập (tools/mock-providers.mjs:
// #hostmd trả một lượt giàu nội dung như lượt của replica: bảng, checklist, trích dẫn, hai thẻ cảnh báo, khối code 56
// dòng), rồi các lượt ngắn để dải chấm lượt và nhảy lượt có chỗ chạy.
import { sleep } from "../prism-ref/lib.mjs";
import { PRISM_READY, settlePrism } from "../prism-ref/states.mjs";

export const J = JSON.stringify;
export const REPLICA_CONV = "http://127.0.0.1:3390/?prism=1";
const BASE = process.env.SYNCHRO_URL ?? "http://localhost:3300";
const SHOTS = process.env.PRISM_SHOT_DIR;

export const VP = `document.querySelector('[data-testid="conversation-view"] [data-testid="autoscroll-viewport"]')`;
export const EDITOR = `document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"]')`;
export const STEPS = `document.querySelectorAll('[data-testid="user-input-step"]')`;
export const RUNNING = `!!document.querySelector('[data-testid="input-cancel-button"]')`;

/** Ảnh của trạng thái (khi có PRISM_SHOT_DIR): <tên>-goc.png (replica) / <tên>-levitate.png (/code) ở 1440x900;
 *  narrow: thêm khung điện thoại 390x844 (<tên>-390-…), chụp xong trả lại 1440x900. prep chạy lại sau mỗi lần đổi
 *  khung (đưa phần cần thấy vào giữa màn). */
export async function shot(tab, name, { narrow = false, prep } = {}) {
  if (!SHOTS) return;
  const tail = tab.side === "code" ? "levitate" : "goc";
  await tab.shot(`${SHOTS}/${name}-${tail}.png`);
  if (!narrow) return;
  await tab.size(390, 844, true);
  await sleep(1200);
  if (prep) { await prep(); await sleep(500); }
  await tab.shot(`${SHOTS}/${name}-390-${tail}.png`);
  await tab.size(1440, 900, false);
  await sleep(1200);
}

/** Tâm phần tử, đo sau khi đưa vào khung và vị trí đứng yên (khung cuộn của hai trang cuộn mượt). */
export const centerOf = (tab, expr, block = "center") => tab.ev(`(async () => { const e = ${expr}; if (!e) return null;
  e.scrollIntoView({ block: ${J(block)} });
  let last = '', b = e.getBoundingClientRect();
  for (let i = 0; i < 40; i++) {
    await new Promise((ok) => setTimeout(ok, 50));
    b = e.getBoundingClientRect();
    const k = b.x + ',' + b.y;
    if (k === last) break;
    last = k;
  }
  return b.width && b.height ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);

/** Một sự kiện chuột thật. */
export const mouse = (tab, type, x, y, { button = "left", buttons = 0, clickCount = 1, modifiers = 0 } = {}) =>
  tab.P("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : button,
    buttons,
    clickCount: type === "mouseMoved" ? 0 : clickCount, modifiers });

/** Bấm chuột (trái, giữa hoặc phải) clickCount lần ở một điểm. */
export async function press(tab, x, y, { button = "left", clickCount = 1, modifiers = 0 } = {}) {
  const buttons = { left: 1, right: 2, middle: 4 }[button];
  await mouse(tab, "mouseMoved", x, y);
  for (let i = 1; i <= clickCount; i++) {
    await mouse(tab, "mousePressed", x, y, { button, buttons, clickCount: i, modifiers });
    await mouse(tab, "mouseReleased", x, y, { button, clickCount: i, modifiers });
  }
}

export async function clickOn(tab, expr, what = expr) {
  const c = await centerOf(tab, expr);
  if (!c) throw new Error("không thấy để bấm: " + what);
  await tab.click(c[0], c[1]);
  return c;
}

/** Rê chuột tới phần tử (hai lần di chuột để trình duyệt phát pointerenter / mouseover). */
export async function hoverOn(tab, expr, what = expr) {
  const c = await centerOf(tab, expr);
  if (!c) throw new Error("không thấy để rê chuột: " + what);
  await mouse(tab, "mouseMoved", c[0] + 1, c[1]);
  await sleep(80);
  await mouse(tab, "mouseMoved", c[0], c[1]);
  return c;
}

/** Phím kèm phím bổ trợ (1 Alt, 2 Ctrl, 4 Meta, 8 Shift). */
export const ARROW = { up: ["ArrowUp", "ArrowUp", 38], down: ["ArrowDown", "ArrowDown", 40] };
export const ESC = ["Escape", "Escape", 27];

/** Bấm vào dòng đầu ô soạn: ô cao nhiều dòng thì tâm của nó có thể nằm dưới nút cuộn xuống cuối của replica. */
export async function focusComposer(tab) {
  const p = await tab.ev(`(() => { const r = ${EDITOR}?.getBoundingClientRect();
    return r && [r.left + 24, r.top + Math.min(16, r.height / 2)]; })()`);
  if (!p) throw new Error("không thấy ô soạn");
  await tab.click(p[0], p[1]);
}

/** Xóa chữ trong ô soạn của chủ nhà như người dùng: bấm vào ô, chọn hết (lệnh selectAll của phím tắt), Backspace. */
export async function clearComposer(tab) {
  if (!(await tab.ev(`!!(${EDITOR}?.innerText.trim())`))) return;
  await focusComposer(tab);
  await tab.P("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65,
    modifiers: 4, commands: ["selectAll"] });
  await tab.P("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65,
    modifiers: 4 });
  await tab.key("Backspace", "Backspace", 8);
  await sleep(250);
  if (await tab.ev(`!!(${EDITOR}?.innerText.trim())`)) throw new Error("không xóa được ô soạn");
}

/** Đoạn văn trả lời của agent đầu tiên còn thấy trong khung (không thuộc câu hỏi, code, nút, thẻ cảnh báo). */
export const AGENT_P = `[...document.querySelectorAll('[data-testid="conversation-view"] p')].filter((p) =>
  !p.closest('[data-testid="user-input-step"],[data-testid="agent-input-box"]')
  && !p.closest('pre,button,aside,.markdown-alert,blockquote,table,[role="dialog"]')
  && p.textContent.trim().length > 24).at(-1)`;

/** Gửi một câu qua ô soạn thật của /code (không đợi lượt chạy xong). */
export async function submit(tab, text) {
  const n = await tab.ev(`${STEPS}.length`);
  await clickOn(tab, EDITOR, "ô soạn");
  await sleep(150);
  await tab.P("Input.insertText", { text });
  await sleep(300);
  await tab.key("Enter", "Enter", 13);
  if (!(await tab.until(`${STEPS}.length > ${n}`, 30000))) throw new Error("không gửi được: " + text);
}

/** Gửi một câu qua ô soạn thật của /code và đợi lượt chạy xong. */
export async function sendTurn(tab, text) {
  await submit(tab, text);
  await sleep(400);
  if (!(await tab.until(`!${RUNNING}`, 180000))) throw new Error("lượt chưa xong: " + text);
  await sleep(500);
}

/** Mở phiên mới trống trên /code (nút phiên mới của chủ nhà). */
export async function openNewSession(tab) {
  if (!(await tab.ev("location.pathname === '/code'"))) {
    await tab.navigate(BASE + "/code", `!!${EDITOR}`, 180000);
    await settlePrism(tab);
  }
  await clickOn(tab, `document.querySelector('[data-testid="app-icon-new-conversation-button"]')`, "phiên mới");
  await tab.until(`${STEPS}.length === 0`, 10000);
}

/** Phiên mới trên /code, trả địa chỉ phiên sau lượt đầu. */
export async function newSession(tab, first) {
  await openNewSession(tab);
  await sendTurn(tab, first);
  return tab.ev("location.href");
}

/** Lượt của phiên nhiều lượt trên /code. */
const TURNS = ["Đối chiếu khối hiển thị với chủ nhà gốc. #hostmd", "Lượt thứ hai: tóm tắt ngắn",
  "Lượt thứ ba: liệt kê bước tiếp theo", "Lượt thứ tư: kết luận"];

/** Đưa tab về hội thoại nhiều lượt của bên đó và đợi lớp làm đẹp của Prism gắn xong. */
export async function conversation(tab) {
  if (tab.side === "replica") {
    // Màn hội thoại của replica với Prism bật ở công tắc trên cùng (?prism=1), không phải chế độ bản gốc.
    if (!(await tab.ev(`location.port === '3390' && location.pathname.startsWith('/c/') && ${STEPS}.length >= 3
      && document.getElementById('sim-mode-native')?.getAttribute('data-active') !== 'true'`))) {
      await tab.navigate(REPLICA_CONV, `${STEPS}.length >= 3`, 60000);
      await tab.until(PRISM_READY, 60000);
      await settlePrism(tab);
    }
  } else if (!tab.enhSession) {
    tab.enhSession = await newSession(tab, TURNS[0]);
    for (const t of TURNS.slice(1)) await sendTurn(tab, t);
    await settlePrism(tab);
  } else if ((await tab.ev("location.href")) !== tab.enhSession) {
    await tab.navigate(tab.enhSession, `${STEPS}.length >= ${TURNS.length}`, 120000);
    await settlePrism(tab);
  }
  if (!(await tab.until("!!window.__agPrismHostEnhancer && !!document.querySelector('.ag-cs-code-fold-btn')", 30000))) {
    throw new Error("lớp làm đẹp chủ nhà của Prism chưa gắn");
  }
}

/** Đặt một mục cấu hình của Prism như thẻ Cài đặt / Dock và đợi cấu hình trong trang đổi theo. */
export async function setPrism(tab, key, value) {
  await tab.ev(`window.__agPrismSetting(${J(J({ key, value }))})`);
  return Boolean(await tab.until(`window.__agPrism?.getState?.()?.cfg?.[${J(key)}] === ${J(value)}`, 20000));
}
export const prismCfg = (tab, key) => tab.ev(`window.__agPrism?.getState?.()?.cfg?.[${J(key)}]`);
