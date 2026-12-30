// Mất mạng giữa lúc dùng Levitate, trên cả không gian thật (tests/lib/levspace.mjs): xóa phiên vẫn làm được và máy chủ
// xóa nốt khi có mạng lại; mở một khung chưa tải thì trang còn nguyên, nói đang mất mạng, có mạng thì khung tự mở.
// Trước đây cả hai thay cả trang bằng màn báo lỗi. Máy chủ do bài thử đóng vai.
// Chạy tay: node tests/ui/levitate-offline.mjs   SHOTS=<thư mục>: giữ ảnh.
import { memory, openSpace, sleep } from "../lib/levspace.mjs";

const models = { providers: [{ id: "anthropic", name: "Claude", kind: "anthropic", source: "api",
  models: [{ key: "anthropic/claude-opus-5-5", id: "claude-opus-5-5", name: "Claude Opus 5.5" }] }],
default: "anthropic/claude-opus-5-5", allowed: ["*"], effort: {}, replaced: {}, sharedApi: true };
const gone = [];
const L = await openSpace({ port: Number(process.env.CDP_PORT ?? 9669), name: "levoffline", m: memory(), models,
  api: (a, u) => {
    if (u.pathname === "/api/code/sessions" && a === "DELETE") {
      gone.push(...u.searchParams.get("id").split(",").map(Number));
      return { ok: true };
    }
    if (u.pathname === "/api/ws" && a === "GET") return { available: true, running: true };
    if (u.pathname !== "/api/agent" || a !== "POST") return undefined;
    const e = (x) => `${JSON.stringify(x)}\n`;
    return new Response(e({ t: "run", node: null, running: true, count: 0 }) + e({ t: "text", text: "Đã xong.", s: 1 })
      + e({ t: "end", s: 2 }), { headers: { "content-type": "application/x-ndjson" } });
  } });
const { t, ev, until, ok, click, tid } = L;
const row = (name) => `[...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')]
  .find((e) => e.innerText.includes(${JSON.stringify(name)}))`;
const send = async (s) => {
  await click(tid("cs-editor")); await t.type(s); await t.key("Enter", "Enter", 13);
  if (!await until(`!!${row(s)} && !${tid("input-cancel-button")}`, 15000)) throw new Error("lượt không xong");
  await sleep(300);
};
const net = (offline) => t.P("Network.emulateNetworkConditions",
  { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
const page = () => ev("document.body.innerText.slice(0, 400)");
await t.P("Network.enable");

console.log("— Xóa phiên lúc mất mạng");
await send("Phiên giữ lại");
await click(tid("new-conversation-button")); await sleep(300);
await send("Phiên sẽ xóa");
const id = Number(/s=(\d+)/.exec(await ev("location.hash"))[1]);
await net(true); await sleep(300);
await t.P("Input.dispatchMouseEvent", { type: "mouseMoved", ...await ev(`(() => {
  const b = ${row("Phiên sẽ xóa")}.getBoundingClientRect(); return { x: b.x + 40, y: b.y + 12 }; })()`) });
await click(`${row("Phiên sẽ xóa")}.querySelector('[data-testid="cs-row-menu-button"]')`);
await click(tid("cs-row-delete"));
ok(await until(`${tid("cs-row-delete-ok")} && !${tid("cs-row-delete-ok")}.disabled`, 15000), "hộp hỏi vẫn mở được",
  await page());
await click(tid("cs-row-delete-ok"));
ok(await until(`!${row("Phiên sẽ xóa")} && !!${row("Phiên giữ lại")}`, 5000), "hàng đó mất, phiên kia còn",
  await page());
ok(await until(`[...document.querySelectorAll(".cs-toast")].some((e) => /Máy chủ chưa nhận được/.test(e.innerText))`,
  8000), "nói rõ máy chủ chưa nhận được", await page());
ok(!gone.includes(id), "máy chủ chưa nhận gì");
await net(false);
await until("navigator.onLine", 3000);
for (let i = 0; i < 40 && !gone.includes(id); i++) await sleep(250);
ok(gone.includes(id), "có mạng lại: máy chủ xóa nốt", gone);

console.log("— Mở khung chưa tải lúc mất mạng");
await click(row("Phiên giữ lại")); await sleep(300);
await click(tid("cs-editor")); await t.type("chữ đang gõ dở");
await net(true); await sleep(300);
for (const [k, name] of [["changes", "Thay đổi"], ["files", "Tệp"]]) {
  if (await ev(`!!${tid("cs-pane-" + k)}?.offsetWidth`)) await click(tid("cs-pane-" + k));
  else { await click(tid("cs-head-more")); await click(tid("cs-head-" + k)); }
  ok(await until(`/Phần này tự mở khi có mạng lại/.test(${tid("cs-pane")}?.innerText ?? "")`, 8000),
    `khung ${name} nói đang mất mạng`, await page());
}
ok(await ev(`${tid("cs-editor")}?.innerText.trim()`) === "chữ đang gõ dở", "trang và chữ đang gõ còn nguyên",
  await page());
const over = await ev(`(() => {
  const top = document.querySelector(".surface-composer-card").getBoundingClientRect().top;
  return [...document.querySelectorAll(".cs-toast")].map((e) => e.getBoundingClientRect().bottom - top); })()`);
ok(over.every((x) => x <= 0), "thông báo không đè ô soạn", over);
if (process.env.SHOTS) await t.shot("khung-mat-mang");
await net(false);
ok(await until(`!!${tid("cs-pane")}.innerText.trim() && !/mất mạng/.test(${tid("cs-pane")}.innerText)`, 10000),
  "có mạng lại thì khung tự mở", await ev(`${tid("cs-pane")}.innerText.slice(0, 300)`));
ok(await ev(`${tid("cs-editor")}?.innerText.trim()`) === "chữ đang gõ dở", "không tải lại trang", await page());
await L.end();
