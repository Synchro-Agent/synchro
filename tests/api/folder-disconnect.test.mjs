// Ngắt kết nối thư mục trong Synchro Desktop khi mạng hay app trục trặc: máy chủ không trả lời thì quyền trên máy vẫn
// mất ngay và máy chủ được xóa ở lần đồng bộ sau; app không gỡ được quyền hay thư mục ở máy khác không xóa được thì
// chip quay lại để bấm lần nữa. Chạy mã thật của trang (ui/desktop/folderlive.ts) với cầu nối và máy chủ giả.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 600));
};
const CHAT = "code-1733300000001";
const view = (id, device) => ({ id, device, deviceName: "Mac", name: id, path: `/x/${id}`, mode: "rw", secrets: false,
  files: 1, truncated: false, at: 1, fresh: { added: 0, changed: 0, removed: 0 } });
let grants, server, offline, stuck, deletes;
const reset = () => {
  grants = [{ id: "g1", name: "g1", path: "/x/g1", mode: "rw" }];
  server = [view("g1", "d1"), view("g2", "d2")];
  offline = false; stuck = false; deletes = 0;
};
reset();
globalThis.window = { synchroDesktop: { api: 1,
  status: async () => ({ device: { id: "d1" } }),
  folders: async () => [...grants],
  scanFolders: async () => grants.map((g) => ({
    id: g.id, entries: [{ p: "a", s: 1, m: 1 }], truncated: false, at: 1 })),
  removeFolder: async (_c, id) => {
    if (stuck) throw new Error("app bận");
    grants = grants.filter((g) => g.id !== id);
  } } };
globalThis.fetch = async (url, o) => {
  if (offline) throw new TypeError("offline");
  const q = new URL(url, "http://x").searchParams;
  if (o.method === "GET") return Response.json({ folders: structuredClone(server) });
  if (o.method === "DELETE") {
    deletes++;
    server = server.filter((v) => !(v.id === q.get("id") && v.device === q.get("device")));
    return Response.json({ ok: true });
  }
  return Response.json({ folder: view(JSON.parse(o.body).id, "d1") });
};
console.warn = () => {};
const L = (await loadTs(["ui/desktop/folderlive"]))["ui/desktop/folderlive"];
const names = () => L.folderState(CHAT).rows.map((r) => `${r.kind}:${r.id}`).join();
const row = (id) => L.folderState(CHAT).rows.find((r) => r.id === id);

await L.syncFolders(CHAT);
ok(names() === "here:g1,other:g2", "ban đầu hai chip", names());

offline = true;
await L.disconnectFolder(CHAT, row("g1"));
ok(!grants.length, "máy chủ không trả lời: quyền trên máy vẫn mất ngay", grants);
ok(names() === "other:g2", "chip đã ngắt không còn", names());
offline = false;
await L.syncFolders(CHAT);
ok(!server.some((v) => v.id === "g1") && deletes === 1, "có mạng lại: máy chủ được xóa nốt", server);
ok(names() === "other:g2", "không hiện lại thành cần chọn lại", names());

offline = true;
const other = await L.disconnectFolder(CHAT, row("g2")).then(() => "", (e) => e.message);
ok(other === "offline" && names() === "other:g2", "thư mục ở máy khác: báo lỗi và chip còn để bấm lại",
  [other, names()]);
offline = false;
await L.disconnectFolder(CHAT, row("g2"));
ok(names() === "" && !server.length, "bấm lại thì xong", names());

reset();
L.undrop("g1");
await L.syncFolders(CHAT);
stuck = true;
const app = await L.disconnectFolder(CHAT, { ...row("g1"), device: "" }).then(() => "", (e) => e.message);
await L.syncFolders(CHAT);
ok(app === "app bận" && names().startsWith("here:g1"), "app không gỡ được: báo lỗi, chip còn", [app, names()]);
stuck = false;
await L.disconnectFolder(CHAT, row("g1"));
ok(!grants.length && !names().includes("g1"), "bấm lại thì xong", names());

console.log(`${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
