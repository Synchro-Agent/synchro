// Không gian Levitate (/code) trên giao diện thật: tải lại trang giữa lượt thì nối lại, thấy phần đã viết và thẻ đang
// chờ duyệt; mất mạng giữa lượt không xóa phần đã hiện và thẻ chờ duyệt vẫn bấm được; máy chủ khởi động lại giữa lượt
// thì lượt ghi đã dừng với lý do theo ngôn ngữ giao diện. (Gửi khi phiên đang chạy ở tab khác:
// tests/ui/levitate-composer.mjs.) Chạy tay: SYNCHRO_URL=http://localhost:3300 node tests/ui/codereconnect.mjs (mặc
// định cổng 3200).
import { mkdirSync } from "node:fs";
import os from "node:os";
import { login, openChrome, sleep } from "../lib/cdp.mjs";
// Hàng model của bảng chọn model trong ô soạn Code (hàng nhóm mức suy luận, mang data-key của model).
const MODEL_ROW = '[data-testid="model-selector-effort-group-row"]';

const B = process.env.SYNCHRO_URL ?? process.env.BASE ?? "http://localhost:3200";
const SHOTS = process.env.LEVITATE_SHOTS ?? `${os.tmpdir()}/synchro-ui/codereconnect`;
mkdirSync(SHOTS, { recursive: true });
const { cookie } = await login(B);
const api = (method, p, body) => fetch(B + p, { method,
  headers: { "content-type": "application/json", origin: B, cookie },
  body: body === undefined ? undefined : JSON.stringify(body),
});
await api("PATCH", "/api/code/prefs", { allowBypass: true, permMode: "auto" });
const t = await openChrome({
  base: B, port: Number(process.env.CDP_PORT ?? 9367), name: "codereconnect", shots: SHOTS,
});
const { P, ev, shot } = t;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 400));
};
const until = async (expr, ms = 30000, what = expr) => {
  if (!(await t.until(expr, ms))) throw new Error("timeout: " + what);
};
const click = async (expr, what = expr) => {
  const r = await ev(`(() => { const el = ${expr}; if (!el) return null; el.scrollIntoView({ block: "nearest" });
    const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  if (!r) throw new Error("not found: " + what);
  await t.click(r[0], r[1]); await sleep(200);
};
const tid = (id) => `document.querySelector('[data-testid="${id}"]')`;
const editor = tid("cs-editor");
const lastTurn = `[...document.querySelectorAll(".cs-turn")].at(-1)`;
const waitCard = `${lastTurn}?.querySelector('[data-testid="interaction-takeover-card"][data-state="wait"]')`;
const steps = (a) => `Làm theo các bước #seq=${JSON.stringify(a)}`;
const sendMsg = async (text) => {
  await click(editor, "ô soạn"); await t.type(text); await sleep(200);
  await t.key("Enter", "Enter", 13);
};
const net = (offline) => P("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1,
  uploadThroughput: -1 });

try {
  await t.size(1440, 900);
  // Máy chủ trả "không còn lượt nào" (204) khi bật cờ __gone: giống hệt lúc máy chủ khởi động lại giữa lượt.
  await P("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const f = window.fetch;
    window.fetch = (u, o) => (localStorage.getItem("__gone") && String(u).includes("json=1")
      ? Promise.resolve(new Response(null, { status: 204 })) : f(u, o)); })()` });
  await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await P("Page.navigate", { url: B + "/code" });
  await until(`!!${editor}`, 60000, "ô soạn của Levitate");
  await until(`fetch("/api/ws").then((r) => r.json()).then((j) => j.available)`, 15000, "workspace giả lập");
  await sleep(800);

  // Chế độ Code: máy giả lập chạy đúng các bước #seq (chế độ Tự động trả lời mẫu theo giai đoạn).
  await click(tid("cs-mode-trigger"), "nút chế độ");
  await click(tid("cs-mode-code"), "chế độ Code");
  await sleep(300);
  // Kịch bản công cụ (#seq) chỉ có ở API Anthropic giả lập: chọn hẳn một model Claude thay cho Tự động.
  await click(tid("model-selector-trigger"), "bộ chọn model");
  await until(`!!document.querySelector('${MODEL_ROW}[data-key^="anthropic/"]')`, 15000,
    "danh sách model");
  const claude = await ev(`[...document.querySelectorAll('${MODEL_ROW}[data-key^="anthropic/"]')]
    .find((e) => e.getAttribute("aria-disabled") !== "true")?.dataset.key`);
  await click(`document.querySelector('${MODEL_ROW}[data-key="${claude}"]')`, "chọn Claude");
  // Chọn hàng chưa chọn thì Prism đổi model mà giữ bảng mở (như chủ nhà gốc): đóng bảng trước bước sau.
  await ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
  await sleep(300);

  console.log("1. Tải lại giữa lượt có thẻ chờ duyệt, rồi mất mạng");
  await click(tid("permissions-selector-trigger"), "nút quyền");
  await click(`document.querySelector('[data-testid^="permissions-preset-option-ask"]')`, "hỏi trước mỗi lần");
  await sleep(300);
  await sendMsg(steps([{ tool: "read_file", args: { path: "phan-da-hien.txt" } },
    { tool: "bash", args: { command: "echo xong > a.txt", description: "Ghi tệp" } }]));
  await until(`!!${waitCard}`, 30000, "thẻ chờ duyệt");
  await sleep(1500);
  await P("Page.reload", {});
  await until(`!!${waitCard}`, 30000, "thẻ chờ duyệt sau khi tải lại");
  ok(await ev(`${lastTurn}.innerText.includes("phan-da-hien.txt")`), "nối lại: thấy phần đã viết và thẻ chờ duyệt");
  await net(true); await sleep(1500); await net(false);
  await sleep(5000); // nối lại sau khoảng chờ của follow
  ok(await ev(`${lastTurn}.innerText.includes("phan-da-hien.txt")`), "có mạng lại: phần đã hiện vẫn còn",
    await ev(`${lastTurn}.innerText`));
  const allow = `${waitCard}?.querySelector('[data-testid="ask-question-option"]:not([data-ask])')`;
  ok(await ev(`!!${allow} && !${allow}.disabled`), "thẻ chờ duyệt vẫn bấm được");
  await shot("after-offline");
  await click(allow, "Cho phép");
  await until(`!${tid("input-cancel-button")} && !!${tid("send-button")}`, 30000, "lượt xong");
  ok(await ev(`!${lastTurn}.querySelector(".cs-stopped") && ${lastTurn}.innerText.includes("phan-da-hien.txt")`),
    "bấm cho phép được, lượt chạy hết, không mất chữ", await ev(`${lastTurn}.innerText`));
  await click(tid("permissions-selector-trigger"), "nút quyền");
  await click(`document.querySelector('[data-testid^="permissions-preset-option-auto"]')`, "tự động");
  await sleep(300);

  console.log("2. Máy chủ khởi động lại giữa lượt: lý do theo ngôn ngữ giao diện");
  await sendMsg(steps([{ tool: "bash", args: { command: "sleep 4", description: "Chờ để khởi động lại" } }]));
  await until(`!!${tid("input-cancel-button")}`, 15000, "lượt đang chạy");
  await sleep(1500);
  await ev(`localStorage.setItem("p:uilang", '"en"'), localStorage.setItem("__gone", "1"), 1`);
  await P("Page.reload", {});
  await until(`!!${lastTurn}?.querySelector(".cs-stopped")`, 30000, "lượt ghi đã dừng");
  const txt = await ev(`${lastTurn}.innerText`);
  ok(/The server restarted/.test(txt) && !/Máy chủ vừa khởi động lại/.test(txt), "giao diện tiếng Anh: lý do tiếng Anh",
    txt);
  await shot("gone-en");
  ok(!(t.logs ?? []).length, "không có lỗi trong trang", t.logs);
} catch (e) {
  ok(false, "lỗi khi chạy " + e.message);
  await shot("loi").catch((x) => console.log("không chụp được ảnh lỗi:", x.message));
} finally {
  await ev(`localStorage.setItem("p:uilang", '"vi"'), localStorage.removeItem("__gone"), 1`)
    .catch((e) => console.log("không trả lại ngôn ngữ:", e.message));
  t.close();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh ở ${SHOTS}`);
process.exit(fail ? 1 : 0);
