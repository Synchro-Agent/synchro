// Một phiên Levitate trên giao diện thật với dev:mock, bằng tài khoản tạm: mở trang, bấm, gõ, gửi lượt, đọc workspace.
// Dùng chung cho levitate-keep.mjs và levitate-faults.mjs.
import { mkdirSync } from "node:fs";
import os from "node:os";
import { openChrome, sleep } from "./cdp.mjs";
import { tempUser } from "./tempuser.mjs";

const J = JSON.stringify;
export const B = process.env.SYNCHRO_URL ?? "http://localhost:3200";
/** Tin nhắn làm model giả lập gọi đúng các công cụ này: seq(["bash", { command }], …). */
export const seq = (...steps) => `Làm theo các bước #seq=${J(steps.map(([tool, args]) => ({ tool, args })))}`;
export { sleep };

export async function openLive({ name, user }) {
  const SHOTS = process.env.LEVITATE_SHOTS ?? `${os.tmpdir()}/synchro-ui/${name}`;
  mkdirSync(SHOTS, { recursive: true });
  let pass = 0, fail = 0;
  const ok = (c, n, x = "") => {
    if (c) pass++; else fail++;
    console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 700));
  };
  const u = await tempUser(B, user, { fullPerms: true, verified: true });
  await u.api("PATCH", "/api/code/prefs", { permMode: "auto", suggest: false });
  const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9668), name, shots: SHOTS });
  const { ev } = t;
  const must = async (expr, ms, what) => {
    if (!(await t.until(expr, ms))) throw new Error("chờ mãi: " + (what ?? expr));
  };
  const tid = (x) => `document.querySelector('[data-testid="${x}"]')`;
  const click = async (js, what = js) => {
    await must(`!!${js}`, 15000, what);
    const p = await ev(`(() => { const e = ${js}; e.scrollIntoView({ block: "nearest" });
      const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
    await t.click(p[0], p[1]); await sleep(250);
  };
  const esc = async () => { await t.key("Escape", "Escape", 27); await sleep(250); };
  const editor = () => ev(`${tid("cs-editor")}.innerText.trim()`);
  const go = async (url) => {
    await t.P("Page.navigate", { url: "about:blank" }); await sleep(200);
    await t.P("Page.navigate", { url: B + url });
    await must(`!!${tid("cs-editor")} && !document.querySelector(".cs-cover")`, 60000, "Levitate mở");
    await sleep(700);
  };
  const reload = async () => {
    // Trang cũ còn trả lời một lúc sau lệnh tải lại: chờ tới khi dấu của nó mất.
    await ev("window.cu = 1"); await t.P("Page.reload", {});
    await must(`!window.cu && !!${tid("cs-editor")} && !document.querySelector(".cs-cover")`, 60000, "tải lại");
    await sleep(800);
  };
  const rowBy = (name) => `[...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')]
    .find((e) => e.innerText.includes(${J(name)}))`;
  const sid = () => ev(`Number(/s=(\\d+)/.exec(location.hash)?.[1] ?? 0)`);
  const ws = (op, id, body = {}) => u.api("POST", "/api/ws", { op, sid: String(id), ...body });
  const send = async (text) => {
    await click(tid("cs-editor")); await t.type(text); await t.key("Enter", "Enter", 13);
    await must(`!!${tid("input-cancel-button")}`, 30000, "lượt đang chạy");
    await must(`!${tid("input-cancel-button")}`, 90000, "lượt xong");
    await sleep(500);
  };
  /** Mở Levitate đã đăng nhập, có workspace. */
  const start = async () => {
    await t.P("Network.enable");
    await t.P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
    await t.size(1440, 900);
    await go("/code");
    await must(`fetch("/api/ws").then((r) => r.json()).then((j) => j.available)`, 15000, "workspace giả lập");
    // Kịch bản công cụ của máy giả lập chạy với model gọi thẳng API Anthropic giả lập.
    await click(tid("model-selector-trigger"));
    await click(`document.querySelector('[data-testid="model-selector-effort-group-row"][data-key^="anthropic/"]'
      + ':not([aria-disabled="true"])')`, "model Claude");
    await esc(); await esc();
  };
  /** Chạy phần thân của bài thử; lỗi giữa chừng thì ghi ảnh, luôn đóng trình duyệt và xóa tài khoản tạm. */
  const run = async (body) => {
    try { await body(); } catch (e) {
      ok(false, "lỗi khi chạy " + e.message);
      await t.shot("loi").catch((x) => console.log("không chụp được ảnh lỗi:", x.message));
    } finally {
      t.close();
      await u.remove();
    }
    console.log(`\n${pass} đạt, ${fail} lỗi · ảnh ở ${SHOTS}`);
    process.exit(fail ? 1 : 0);
  };
  return { u, t, ev, ok, must, tid, click, esc, editor, go, reload, rowBy, sid, ws, send, start, run };
}
