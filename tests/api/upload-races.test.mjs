// Tranh chấp khi gửi tệp lớn (server/fileproc/staged.ts): hai tệp khác nhau trông giống hệt nhau, khúc tới muộn, hủy
// hay xóa tài khoản lúc đang đọc, hai tiến trình cùng ghép, một mã dùng nhiều lần, nhiều khúc cùng lúc, hàng đọc tệp
// dài. Không cần máy chủ.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-races-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "k", SYNCHRO_MIN_FREE_MB: "1",
  SYNCHRO_PARSE_WAIT_MS: "300" });
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { "fileproc/staged": S, fileproc: F, "fileproc/owners": O, "fileproc/sandbox": X, purge: P, skillstore: K,
  authstore: A, "shared/fileproc/chunks": C } = await loadTs(["fileproc/staged", "fileproc", "fileproc/owners", "fileproc/sandbox",
  "purge", "skillstore", "authstore", "shared/fileproc/chunks"]);
const user = (n) => A.createUser({ email: `${n}@races.test`, name: n, verified: true }).id;
const uid = user("a"), other = user("b"), gone = user("c");
const ROOT = path.join(process.cwd(), ".cache", "uploads"), FILES = path.join(process.cwd(), ".cache", "files");
const dir = (id) => path.join(ROOT, id), MB = 1048576, made = new Set(), kept = [];
const sha = (b, a = "sha256") => crypto.createHash(a).update(b).digest("hex");
const open = async (who, o) => { const r = await S.openUpload(who, o); made.add(r.id); return r; };
const part = (buf, n) => buf.subarray(n * C.PART_BYTES, (n + 1) * C.PART_BYTES);
const put = (who, id, n, b) => S.putPart(who, id, n, new Blob([b]).stream(), sha(b));
const err = async (f) => { try { await f(); return null; } catch (e) { return e; } };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const wait = async (who, id) => {
  for (let i = 0; i < 1500; i++) {
    const s = await S.uploadState(who, id);
    if (s.state !== "run") return s;
    await sleep(20);
  }
  return null;
};
/** Một phiên đã nhận đủ các khúc của buf. */
const full = async (who, name, buf, o = {}) => {
  const { id } = await open(who, { name, size: buf.length, use: "file", raw: true, ...o });
  for (let n = 0; n < C.partCount(buf.length); n++) await put(who, id, n, part(buf, n));
  return id;
};
const store = (who) => async (w) => (await F.processPath(w.file, w.sha1, w.meta.name, who,
  { raw: true, signal: w.signal })).id;
const bin = (id) => path.join(FILES, `${id}.bin`);

try {
  console.log("1. Hai tệp khác nội dung, cùng tên, cỡ và giờ sửa, gửi cùng lúc");
  const one = crypto.randomBytes(20 * MB), two = crypto.randomBytes(20 * MB);
  const same = { name: "ban-ghi.wav", size: one.length, mtime: 5, use: "file", raw: true };
  const a = await open(uid, same), b = await open(uid, same);
  await put(uid, a.id, 0, part(one, 0));
  let e = await err(() => put(uid, b.id, 0, part(two, 0)));
  ok(b.id !== a.id || e?.status === 412, "khúc của tệp thứ hai không đè lên tệp thứ nhất", e ?? "đã nhận");
  await put(uid, a.id, 0, part(one, 0));
  ok(true, "gửi lại đúng khúc đã có vẫn được");
  const c = await open(uid, { ...same, fresh: true });
  ok(c.id !== a.id && !c.have.length, "xin phiên riêng thì không dùng chung phiên cũ", c);
  for (const [id, buf] of [[a.id, one], [c.id, two]]) {
    for (let n = 0; n < 3; n++) await put(uid, id, n, part(buf, n));
    await S.finishUpload(uid, id, async (w) => w.sha1);
    ok((await wait(uid, id))?.result === sha(buf, "sha1"), "mỗi phiên ra đúng tệp của nó");
  }

  console.log("2. Khúc cũ tới muộn, sau khi đã ghép");
  const small = crypto.randomBytes(MB), late = await open(uid, { name: "muon.bin", size: MB, use: "file", raw: true });
  let feed;
  const slow = S.putPart(uid, late.id, 0, new ReadableStream({ start(x) { feed = x; } }));
  feed.enqueue(crypto.randomBytes(MB / 2));
  await put(uid, late.id, 0, small);
  let free;
  await S.finishUpload(uid, late.id, (w) => new Promise((r) => { free = () => r(w.sha1); }));
  while (!free) await sleep(10);
  feed.enqueue(crypto.randomBytes(MB / 2)); feed.close();
  e = await err(() => slow);
  ok(e?.status === 409 && !fs.readdirSync(dir(late.id)).some((f) => f.startsWith("0-")),
    "khúc muộn bị từ chối, không nằm lại trong phiên", e ?? fs.readdirSync(dir(late.id)));
  free();
  ok((await wait(uid, late.id))?.result === sha(small, "sha1"), "kết quả là của tệp đã ghép");

  console.log("3. Hủy lúc đang đọc: tệp cùng nội dung của người khác còn nguyên");
  const shared = Buffer.concat([Buffer.from([0, 1, 2, 0xff]), crypto.randomBytes(31 * MB)]);
  const sid = sha(shared, "sha1");
  kept.push(sid);
  const theirs = await full(other, "chung.bin", shared);
  await S.finishUpload(other, theirs, store(other));
  await wait(other, theirs);
  ok(fs.existsSync(bin(sid)), "người thứ hai có tệp trong kho");
  // Kết quả đọc cũ bị mất: lần gửi sau đọc lại và cất lại tệp.
  fs.rmSync(path.join(FILES, `${sid}.json`));
  const cancelled = path.join(tmp, "khong-con");
  e = await err(() => F.processPath(bin(sid), sid, "chung.bin", uid, { raw: true, live: () => false }));
  ok(e && !O.fileBin(uid, sid), "đã hủy thì không ghi tệp vào tài khoản", String(e));
  fs.writeFileSync(cancelled, shared);
  // Người gửi gỡ thẻ đúng lúc sắp cất vào kho: bản ghép biến mất.
  const vanish = () => { fs.rmSync(cancelled, { force: true }); return true; };
  e = await err(() => F.processPath(cancelled, sid, "chung.bin", uid, { raw: true, live: vanish }));
  ok(e, "tệp đã mất thì lần đọc đó báo lỗi");
  ok(fs.existsSync(bin(sid)) && fs.statSync(bin(sid)).size === shared.length,
    "bản gốc của người kia không mất theo");

  console.log("4. Xóa tài khoản lúc tệp đang đọc");
  const mine = crypto.randomBytes(9 * MB), mid = sha(mine, "sha1");
  kept.push(mid);
  const g = await full(gone, "rieng.bin", mine);
  let go;
  await S.finishUpload(gone, g, async (w) => {
    const buf = fs.readFileSync(w.file);
    await new Promise((r) => { go = r; });
    // Đã đọc xong nội dung vào bộ nhớ, chỉ còn cất vào kho.
    return (await F.processFile(buf, "rieng.bin", gone, { raw: true, signal: w.signal, live: w.live })).id;
  });
  while (!go) await sleep(10);
  await P.purgeUser(gone);
  go();
  await sleep(500);
  ok(!fs.existsSync(bin(mid)), "không còn tệp mồ côi trong kho");
  ok(!A.db().prepare("SELECT 1 FROM file_owners WHERE user_id = ?").get(gone), "không còn dòng chủ tệp của họ");
  ok(!fs.existsSync(dir(g)), "phiên tải lên bị xóa");

  console.log("5. Hai tiến trình cùng ghép (nhịp bị trễ): kho không nhận bản ghép dở");
  const twin = crypto.randomBytes(24 * MB), t = await full(uid, "doi.bin", twin);
  // Tiến trình kia đang ghép dở: tệp whole mới có nửa đầu, nhịp đã cũ.
  fs.writeFileSync(path.join(dir(t), "whole"), twin.subarray(0, 10 * MB));
  fs.writeFileSync(path.join(dir(t), "beat"), "");
  const past = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(dir(t), "beat"), past, past);
  const sizes = new Set();
  const look = setInterval(() => {
    try { sizes.add(fs.statSync(path.join(dir(t), "whole")).size); } catch { /* giữa hai bản */ }
  }, 1);
  await S.finishUpload(uid, t, async (w) => ({ sha1: w.sha1, size: fs.statSync(w.file).size }));
  const both = await wait(uid, t);
  clearInterval(look);
  ok(both?.result?.sha1 === sha(twin, "sha1") && both.result.size === twin.length, "bản ghép đủ", both);
  ok([...sizes].every((n) => n === 10 * MB || n === twin.length), "whole chỉ hiện ra khi đã ghép xong", [...sizes]);

  console.log("6. Biểu mẫu: một mã dùng nhiều lần, hai yêu cầu cùng lúc");
  const f = await full(uid, "goi.zip", crypto.randomBytes(20 * MB), { use: "form", raw: false });
  const form = (n, id = f) => {
    const fd = new FormData();
    for (let i = 0; i < n; i++) fd.append("__staged", JSON.stringify({ field: "file", id }));
    return fd;
  };
  e = await err(() => S.stagedForm(form(2), uid));
  ok(e?.status === 400, "cùng một mã hai lần: từ chối, không đọc lại tệp từng lần", e);
  const f2 = await full(uid, "goi2.zip", crypto.randomBytes(20 * MB), { use: "form", raw: false });
  const got = await Promise.allSettled([S.stagedForm(form(1, f2), uid), S.stagedForm(form(1, f2), uid)]);
  const good = got.filter((r) => r.status === "fulfilled");
  ok(good.length === 1, "hai yêu cầu cùng mã: chỉ một yêu cầu được dùng", got.map((r) => r.status));
  const file = good[0]?.value.form.get("file");
  ok(file && (await file.arrayBuffer().catch(() => null))?.byteLength === 20 * MB, "và đọc được cả tệp");
  for (const r of good) await r.value.done();

  console.log("7. Một người gửi rất nhiều khúc cùng lúc");
  const many = await open(uid, { name: "nhieu.bin", size: 100 * MB, use: "file", raw: true });
  const feeds = [], jobs = [];
  for (let i = 0; i < 60; i++) {
    jobs.push(S.putPart(uid, many.id, i % 13, new ReadableStream({ start(x) { feeds.push(x); } })).then(() => null,
      (x) => x));
  }
  for (const x of feeds) x.enqueue(crypto.randomBytes(1024));
  await sleep(100);
  const temps = fs.readdirSync(dir(many.id)).filter((x) => x.startsWith("t")).length;
  ok(temps <= 16, "số khúc nhận dở trên đĩa có trần", temps);
  const o = await open(other, { name: "o.bin", size: 9 * MB, use: "file" });
  const n1 = await err(() => put(other, o.id, 0, crypto.randomBytes(8 * MB)));
  ok(!n1, "người khác vẫn gửi được", n1);
  for (const x of feeds) x.close();
  const ends = await Promise.all(jobs);
  ok(ends.every((x) => [422, 429].includes(x?.status)), "khúc bị từ chối là loại trình duyệt tự gửi lại", ends[0]);

  console.log("8. Nhiều tệp lớn của một tin: tệp chờ lâu hơn 90 giây vẫn tới lượt");
  // Hàng đọc đang bận 1 giây, thời gian chờ của tệp thường ở bài thử này là 0,3 giây.
  const text = path.join(tmp, "dai.txt");
  fs.writeFileSync(text, "Một dòng chữ.\n".repeat(100));
  const busy = [1, 2].map(() => X.withParseSlot(other, () => sleep(1000)));
  const words = await X.parseInWorker("bigtext", text, "dai.txt", uid, undefined, ["utf-8", "1800"]).catch((x) => x);
  await Promise.all(busy);
  ok(typeof words === "string" && words.includes("Một dòng chữ."), "đọc được khi tới lượt", String(words));

  console.log("9. Gói skill lớn: lần lượt, không cùng nằm hết trong bộ nhớ");
  let inside = 0, most = 0;
  const pack = (who, size) => S.withPack(who, { size, arrayBuffer: async () => new ArrayBuffer(8) }, async () => {
    inside++; most = Math.max(most, inside);
    await sleep(30);
    inside--;
  });
  await Promise.all([uid, uid, other, other, "u3", "u4"].map((who) => pack(who, 90 * MB)));
  ok(most === 2, "cả máy hai gói cùng lúc", most);
  const hold = pack(uid, 90 * MB);
  const full7 = await Promise.allSettled(Array.from({ length: 8 }, () => pack(uid, 90 * MB)));
  await hold;
  ok(full7.some((x) => x.reason?.status === 429) && full7.every((x) => !x.reason || x.reason.status === 429),
    "gửi dồn dập: báo thử lại, không phải lỗi máy chủ", full7.map((x) => String(x.reason)));

  // Hơn một triệu mục rỗng trong 96 MB (zip64): mở bằng thư viện là 1,5 GB bộ nhớ và ba giây máy chủ đứng hình.
  const n = 1_100_000, L = 38, D = 54, at = n * (L + D), bomb = Buffer.alloc(at + 98);
  for (let i = 0; i < n; i++) {
    const name = i.toString(36).padStart(8, "0"), l = i * L, c2 = n * L + i * D;
    bomb.writeUInt32LE(0x04034b50, l); bomb.writeUInt16LE(8, l + 26); bomb.write(name, l + 30);
    bomb.writeUInt32LE(0x02014b50, c2); bomb.writeUInt16LE(8, c2 + 28); bomb.writeUInt32LE(l, c2 + 42);
    bomb.write(name, c2 + 46);
  }
  bomb.writeUInt32LE(0x06064b50, at); bomb.writeBigUInt64LE(44n, at + 4);
  [n, n, n * D, n * L].forEach((v, i) => bomb.writeBigUInt64LE(BigInt(v), at + 24 + i * 8));
  bomb.writeUInt32LE(0x07064b50, at + 56); bomb.writeBigUInt64LE(BigInt(at), at + 64); bomb.writeUInt32LE(1, at + 72);
  bomb.writeUInt32LE(0x06054b50, at + 76); bomb.fill(0xff, at + 84, at + 96);
  const m0 = process.memoryUsage().rss, t0 = Date.now();
  e = await err(() => K.parseUpload("bom.zip", bomb, {}));
  const spent = Date.now() - t0, grew = (process.memoryUsage().rss - m0) / MB;
  ok(/quá nhiều tệp/.test(e?.message) && spent < 1500 && grew < 300, "zip hơn một triệu mục: từ chối trước khi mở",
    { e: String(e), spent, grew });

  console.log("10. Lỗi đĩa không lộ đường dẫn của máy chủ");
  const odd = await full(uid, "loi.bin", crypto.randomBytes(9 * MB));
  await S.finishUpload(uid, odd, async () => fs.readFileSync(path.join(process.cwd(), "khong-co-tep")));
  const bad = await wait(uid, odd);
  ok(bad?.state === "error" && !bad.error.includes(process.cwd()), "thông báo không có đường dẫn", bad);
} finally {
  for (const id of made) fs.rmSync(dir(id), { recursive: true, force: true });
  for (const id of kept) for (const n of fs.readdirSync(FILES)) {
    if (n.startsWith(id)) fs.rmSync(path.join(FILES, n), { force: true });
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
