// Lúc gửi tin trong Synchro Desktop có thư mục (ui/desktop/folderlive.ts): phần đồng bộ chạy từ lúc gõ, lúc gửi chỉ
// quét lại trên máy; không tệp nào đổi thì không chờ máy chủ. Có đổi, hay lần trước chưa trọn, thì vẫn gửi đủ như cũ.
// Máy chủ giả trả lời chậm thật (300 ms mỗi lượt đi về), máy quét mất 150 ms.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (JSON.stringify(x) ?? "").slice(0, 600));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let files = [{ p: "a", s: 1, m: 1 }], calls = [], scans = 0, refuse = false, saved = null, down = false;
const chip = { id: "g1", name: "g1", path: "/x/g1", mode: "rw" };
globalThis.window = { synchroDesktop: { api: 1,
  status: async () => ({ device: { id: "d1" } }),
  folders: async () => [chip],
  scanFolders: async () => {
    scans++;
    const entries = structuredClone(files);
    await sleep(150);
    return [{ id: "g1", entries, truncated: false, at: Date.now() }];
  } } };
const view = () => ({ ...chip, device: "d1", deviceName: "Mac", secrets: false, files: files.length, truncated: false,
  at: 1, fresh: { added: 0, changed: 0, removed: 0 } });
globalThis.fetch = async (_u, o) => {
  calls.push(o.method);
  await sleep(300);
  if (down) throw new TypeError("offline");
  if (o.method === "GET") return Response.json({ folders: saved ? [view()] : [] });
  if (o.method === "PUT") {
    if (refuse) return Response.json({ error: "đầy", code: "full" }, { status: 409 });
    saved = JSON.parse(o.body).entries;
  }
  return Response.json({ folder: view() });
};
console.warn = () => {};
const L = (await loadTs(["ui/desktop/folderlive"]))["ui/desktop/folderlive"];
const send = async (chat) => { calls = []; const t = Date.now(); await L.syncBeforeTurn(chat); return Date.now() - t; };
const has = (p) => saved?.some((f) => f.p === p);

const A = "1733300000001";
L.syncWhileTyping?.(A);
await sleep(1500);
const n0 = scans;
const ms = await send(A);
ok(scans === n0 + 1, "lúc gửi vẫn quét lại thư mục trên máy", [n0, scans]);
ok(!calls.length && ms < 300, "không tệp nào đổi: không chờ máy chủ", { ms, calls });

files = [...files, { p: "b", s: 2, m: 2 }];
await send(A);
ok(calls.includes("PUT") && has("b"), "có tệp mới lúc gửi: máy chủ có bản mới trước khi lượt đi", { calls, saved });

files = [...files, { p: "c", s: 3, m: 3 }];
L.syncFolders(A);
await sleep(200);
files = [...files, { p: "d", s: 4, m: 4 }];
await send(A);
ok(has("c") && has("d"), "đổi tiếp trong lúc đang đồng bộ: không sót", saved);

refuse = true;
files = [...files, { p: "e", s: 5, m: 5 }];
await send(A);
await send(A);
ok(calls.includes("PUT"), "máy chủ chưa nhận: lần gửi sau thử lại, không coi là xong", calls);
refuse = false;

down = true;
calls = [];
const B = "1733300000002";
for (let i = 0; i < 6; i++) { L.syncWhileTyping?.(B); await sleep(150); }
await sleep(300);
ok(calls.length === 1, "mất mạng: gõ nhiều phím chỉ thử một lần", calls);

console.log(`${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
