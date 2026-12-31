// Mất mạng lúc gửi tin: chờ có mạng rồi gửi, người dùng bấm Dừng thì thôi, lỗi khác vẫn báo như cũ. Không cần máy chủ.
import { loadTs } from "../lib/ts.mjs";

const { "ui/turnretry": T, "ui/online": O } = await loadTs(["ui/turnretry", "ui/online"]);
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 300));
};
const bus = new EventTarget();
globalThis.window = { addEventListener: (k, f) => bus.addEventListener(k, f),
  removeEventListener: (k, f) => bus.removeEventListener(k, f) };
let on = true;
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { get onLine() { return on; } } });
const line = (v) => { on = v; bus.dispatchEvent(new Event(v ? "online" : "offline")); };
let sent = 0, drop = 0;
globalThis.fetch = async () => {
  if (!on) throw new TypeError("Failed to fetch");
  if (drop) { drop--; on = false; throw new TypeError("Failed to fetch"); }
  sent++;
  return new Response("{}", { status: 200 });
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

line(false);
let said = 0;
let p = T.postTurn("/api/llm", {}, 4, { onWait: () => said++, live: () => true });
await wait(30);
ok(sent === 0 && said === 1, "mất mạng: chưa gửi, báo đang chờ mạng", { sent, said });
line(true);
ok((await p).status === 200 && sent === 1, "có mạng lại: tự gửi đúng một lần", sent);

sent = 0; drop = 1;
p = T.postTurn("/api/llm", {}, 4, { live: () => true });
await wait(30);
ok(sent === 0, "rớt mạng đúng lúc gửi: chờ");
line(true);
await p;
ok(sent === 1, "có mạng lại: gửi lại", sent);

line(false);
sent = 0;
let live = true;
p = T.postTurn("/api/llm", {}, 4, { live: () => live }).then(() => "sent", (e) => e.name);
await wait(20);
live = false;
line(true);
ok((await p) === "AbortError" && sent === 0, "bấm Dừng khi đang chờ: không gửi nữa", await p);

line(false);
ok((await T.postTurn("/api/x", {}).catch((e) => e.name)) === "TypeError", "nơi không xin chờ: lỗi như cũ");
ok(!(await O.reachable()), "mất mạng: không tới được Synchro");
line(true);
globalThis.fetch = async () => new Response("", { status: 502 });
ok(!(await O.reachable()), "máy chủ đang khởi động lại (502): chưa tải lại trang");
globalThis.fetch = async () => new Response("", { status: 200 });
ok(await O.reachable(), "máy chủ trả lời: tới được");

// Yêu cầu đã tới máy chủ rồi mạng mới rớt: lần gửi lại mang đúng mã cũ để máy chủ không chạy hai lượt.
const { "ui/llm": L } = await loadTs(["ui/llm"]);
const codes = [];
let first = true;
globalThis.fetch = async (_u, o) => {
  codes.push(JSON.parse(o.body).once);
  if (first) { first = false; line(false); setTimeout(() => line(true), 20); throw new TypeError("Failed to fetch"); }
  return Response.json({ error: "đủ rồi" }, { status: 400 });
};
const send = () => L.callLLM("", [{ role: "user", content: "a" }], 10, undefined, true,
  { live: () => true, onRun: () => {} }).catch((e) => e.message);
const why = await send();
await send();
ok(codes.length === 3 && /^[\w-]{16,64}$/.test(codes[0]) && codes[0] === codes[1] && codes[2] !== codes[0],
  "gửi lại sau khi rớt mạng giữ mã của lần bấm gửi, lần gửi khác có mã khác", { codes, why });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
