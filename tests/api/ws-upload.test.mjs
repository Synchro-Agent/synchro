// Tệp từ máy người dùng vào thư mục của phiên Levitate (POST /api/ws/upload), trên npm run dev:mock:fast: tệp nhỏ gửi
// thẳng, tệp 100 MB đã tới theo khúc, trùng tên, đường dẫn thoát ra ngoài, mã phiên tải lên của người khác, tài khoản
// không có Levitate, ngắt giữa chừng, và bộ nhớ máy chủ khi hai tệp 100 MB tới cùng lúc.
// MOCK_DATA: thư mục dữ liệu của máy chủ giả lập, mặc định data-mock.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BIG, bigMp4, bigZip, sha1File } from "../lib/bigfiles.mjs";
import { memMB, serverPid } from "../lib/servermem.mjs";
import { tempUser } from "../lib/tempuser.mjs";
import { sleep, waitFor } from "../lib/wait.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200", PART = 8 * 1048576;
const DATA = path.resolve(process.env.MOCK_DATA ?? "data-mock"), SID = "1767190000001";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(process.env.BIG_TMP ?? os.tmpdir(), "synchro-ws-up-"));
const zip = path.join(tmp, "goi.zip"), mp4 = path.join(tmp, "phim.mp4");
bigZip(zip); bigMp4(mp4);
const u = await tempUser(B, "ws-up", { verified: true }), v = await tempUser(B, "ws-up-b", { verified: true });
const call = async (who, method, p, body, o = {}) => {
  const r = await fetch(B + p, { method, body, signal: o.signal, headers: { origin: B, cookie: who.cookie, ...o.h } });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
const J = { h: { "content-type": "application/json" } };
/** Gửi tệp theo khúc như ui/chunkup.ts stageForm, trả mã phiên tải lên. */
async function stage(who, file) {
  const { j } = await call(who, "POST", "/api/files/upload", JSON.stringify({ name: path.basename(file), size: BIG,
    mtime: Date.now(), use: "form", feature: "code" }), J);
  const fd = fs.openSync(file), b = Buffer.alloc(PART);
  for (let n = 0; n * PART < BIG; n++) {
    const part = b.subarray(0, fs.readSync(fd, b, 0, PART, n * PART));
    await call(who, "PUT", `/api/files/upload/${j.id}?n=${n}`, part, { h: {
      "content-type": "application/octet-stream",
      "x-chunk-sha256": crypto.createHash("sha256").update(part).digest("hex") } });
  }
  fs.closeSync(fd);
  return j.id;
}
const send = (who, { dir = ".", name, text, id, sid = SID }, o) => {
  const f = new FormData();
  f.append("sid", sid); f.append("dir", dir); f.append("name", name);
  if (id) f.append("__staged", JSON.stringify({ field: "file", id }));
  if (text !== undefined) f.append("file", new File([text], "x"));
  return call(who, "POST", "/api/ws/upload", f, o);
};
const at = (p) => path.join(DATA, "ws", u.uid, `s${SID}`, p);
const text = (p) => fs.readFileSync(at(p), "utf8");
const temps = () => fs.readdirSync(at(".synchro/uploads")).filter((f) => f.startsWith(".tai-len"));
const pid = serverPid(B), mem = async () => (pid ? Math.round(await memMB(pid)) : 0);

try {
  let r = await send(u, { name: "a.txt", text: "một" });
  ok(r.s === 200 && r.j.path === "a.txt" && text("a.txt") === "một", "tệp nhỏ vào gốc phiên", r);
  r = await send(u, { dir: "src/lib", name: "ghi chú/b.txt", text: "hai" });
  ok(r.j.path === "src/lib/ghi chú/b.txt" && text(r.j.path) === "hai", "thư mục con được tạo", r);
  r = await send(u, { name: "a.txt", text: "ba" });
  ok(r.j.path === "a (2).txt" && text("a.txt") === "một" && text("a (2).txt") === "ba", "trùng tên: không đè", r);
  r = await send(u, { name: "rong.txt", text: "" });
  ok(r.s === 200 && fs.statSync(at("rong.txt")).size === 0, "tệp rỗng", r);
  r = await send(u, { name: "../../thoat.txt", text: "x" });
  ok(r.s === 400, "tên thoát ra ngoài phiên bị từ chối", r);
  r = await send(u, { dir: "a.txt", name: "c.txt", text: "x" });
  ok(r.s === 400 && /thư mục/.test(r.j.error), "đích là một tệp: báo rõ", r);
  r = await send(u, { name: "khong.txt" });
  ok(r.s === 400, "thiếu tệp", r);
  r = await send({ cookie: "" }, { name: "x.txt", text: "x" });
  ok(r.s === 401, "chưa đăng nhập", r);

  const theirs = await stage(u, zip);
  r = await send(v, { name: "goi.zip", id: theirs });
  ok(r.s === 404, "mã tải lên của người khác: như không có", r);
  r = await send(u, { dir: "data", name: "goi.zip", id: theirs });
  ok(r.s === 200 && sha1File(at("data/goi.zip")) === sha1File(zip), "100 MB giống bản gốc từng byte", r);
  ok((await send(u, { name: "goi.zip", id: theirs })).s === 404, "dùng xong thì phần tải lên đã xóa");

  const ids = [await stage(u, zip), await stage(u, mp4)], before = await mem();
  let top = before;
  // Mỗi lần đo mở một lệnh top, máy bận thì nó lâu hơn nhịp đo: còn lần trước chưa xong thì bỏ nhịp này.
  let asking = false;
  const watch = setInterval(async () => {
    if (asking) return;
    asking = true;
    try { top = Math.max(top, await mem()); } finally { asking = false; }
  }, 250), t0 = Date.now();
  const two = await Promise.all(ids.map((id, i) => send(u, { dir: "hai", name: `${i}.bin`, id })));
  clearInterval(watch);
  ok(two.every((x) => x.s === 200) && sha1File(at("hai/1.bin")) === sha1File(mp4), "hai tệp 100 MB cùng lúc", two);
  console.log(`    ${((Date.now() - t0) / 1000).toFixed(1)} giây; bộ nhớ máy chủ ${before} → cao nhất ${top} MB`);

  const cut = new AbortController(), id = await stage(u, mp4);
  const going = send(u, { name: "huy.mp4", id }, { signal: cut.signal }).catch((e) => e.name);
  ok(await waitFor(() => temps().length > 0, 20_000), "đang chép");
  cut.abort();
  ok(await going === "AbortError", "người dùng hủy");
  ok(await waitFor(() => temps().length === 0, 30_000), "bản chép tạm được dọn", temps());
  await sleep(1000);
  ok(!fs.existsSync(at("huy.mp4")), "tệp đã hủy không hiện ra trong phiên");

  const { j } = await v.admin("GET", "/api/admin"), row = j.users.find((x) => x.id === v.uid);
  await v.admin("PATCH", `/api/admin/users/${v.uid}`, { action: "set_perms",
    perms: { ...row.perms, features: { ...row.perms.features, code: false } } });
  r = await send(v, { name: "x.txt", text: "x" });
  ok(r.s === 403, "tài khoản không có Levitate", r);
} catch (e) { ok(false, "bài thử chạy hết", e.stack); } finally {
  await u.remove(); await v.remove();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
