// Chữ đang gõ ở ô soạn của Levitate theo từng phiên (ui/codespace/solid/drafts.ts), trên cả không gian thật
// (tests/lib/levspace.mjs): đổi phiên, về màn phiên mới và tải lại trang đều còn đúng chữ của nơi đó; phiên vừa sinh
// ra mang chữ theo đúng một lần; gửi xong thì hết nháp; khóa bí mật giữ ở dạng che. Máy chủ do bài thử đóng vai.
// Chạy tay: node tests/ui/levitate-drafts.mjs
import { memory, openSpace, sleep } from "../lib/levspace.mjs";

const models = { providers: [{ id: "anthropic", name: "Claude", kind: "anthropic", source: "api",
  models: [{ key: "anthropic/claude-opus-5-5", id: "claude-opus-5-5", name: "Claude Opus 5.5" }] }],
default: "anthropic/claude-opus-5-5", allowed: ["*"], effort: {}, replaced: {}, sharedApi: true };
const L = await openSpace({ port: Number(process.env.CDP_PORT ?? 9669), name: "levdraft", m: memory(), models,
  api: (a, u) => {
    if (u.pathname === "/api/ws" && a === "GET") return { available: true, running: true };
    if (u.pathname !== "/api/agent" || a !== "POST") return undefined;
    const e = (x) => `${JSON.stringify(x)}\n`;
    return new Response(e({ t: "run", node: null, running: true, count: 0 }) + e({ t: "text", text: "Đã xong.", s: 1 })
      + e({ t: "end", s: 2 }), { headers: { "content-type": "application/x-ndjson" } });
  } });
const { t, ev, until, ok, click, tid, reload } = L;
const editor = () => ev(`${tid("cs-editor")}.innerText.trim()`);
const row = (name) => `[...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')]
  .find((e) => e.innerText.includes(${JSON.stringify(name)}))`;
const type = async (s) => { await click(tid("cs-editor")); await t.type(s); await sleep(500); };
const send = async (s) => {
  await click(tid("cs-editor")); await t.type(s); await t.key("Enter", "Enter", 13);
  if (!await until(`!!${row(s)} && !${tid("input-cancel-button")}`, 15000)) throw new Error("lượt không xong");
  await sleep(300);
};
const fresh = async () => { await click(tid("new-conversation-button")); await sleep(300); };
const goto = async (name) => { await click(row(name)); await sleep(400); };

console.log("— Mỗi phiên một bản nháp");
await send("Phiên thứ nhất");
ok(await editor() === "", "gửi xong thì ô soạn trống", await editor());
await fresh();
ok(await editor() === "", "màn phiên mới trống", await editor());
await type("nháp của màn mới");
await goto("Phiên thứ nhất");
ok(await editor() === "", "mở phiên vừa tạo: không mang chữ của màn phiên mới theo", await editor());
await type("nháp của phiên một");
await fresh();
ok(await editor() === "nháp của màn mới", "về màn phiên mới: chữ của nó còn", await editor());
await goto("Phiên thứ nhất");
ok(await editor() === "nháp của phiên một", "về phiên một: chữ của phiên một còn", await editor());

console.log("— Tải lại trang");
await reload();
await sleep(600);
ok(await editor() === "nháp của phiên một", "tải lại giữa phiên có hội thoại: chữ còn", await editor());
await reload();
await sleep(600);
ok(await editor() === "nháp của phiên một", "tải lại lần nữa vẫn còn", await editor());
await fresh();
ok(await editor() === "nháp của màn mới", "màn phiên mới cũng còn", await editor());

console.log("— Phiên sinh ra lúc đang gõ");
// Mở Terminal ở màn phiên mới tạo phiên ngay: chữ đang gõ thuộc về phiên đó.
await click(tid("cs-head-more")); await click(tid("cs-head-files"));
ok(await until(`/s=\\d+/.test(location.hash)`), "có phiên mới"); await sleep(400);
ok(await editor() === "nháp của màn mới", "mở khung Tệp tạo phiên: chữ đang gõ đi theo", await editor());
await fresh();
ok(await editor() === "", "màn phiên mới không giữ bản thứ hai", await editor());

console.log("— Khóa bí mật");
await goto("Phiên thứ nhất");
await type(" sk-ant-api03-" + "Ab1".repeat(20));
const kept = await ev(`Object.entries(sessionStorage).filter(([k]) => k.includes("codeText"))
  .map(([, v]) => v).join()`);
ok(!kept.includes("Ab1Ab1") && kept.includes("nháp của phiên một"), "bản giữ lại không có khóa", kept);
await fresh(); await goto("Phiên thứ nhất");
ok((await editor()).includes("Ab1Ab1"), "ô soạn vẫn hiện đúng khóa người dùng gõ", await editor());

await L.end();
