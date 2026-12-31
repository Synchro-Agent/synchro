// Tệp gửi theo khúc (server/fileproc/staged.ts): tệp 100 MB thật, khúc hỏng, gửi tiếp, hủy, mã của người khác, khai
// sai cỡ, hết hạn mức, đĩa đầy, dọn phiên bỏ dở. Không cần máy chủ.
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-chunks-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "k", SYNCHRO_MIN_FREE_MB: "1" });
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { "fileproc/staged": S, fileproc: F, "fileproc/owners": O, authstore: A, "shared/fileproc/chunks": C } =
  await loadTs(["fileproc/staged", "fileproc", "fileproc/owners", "authstore", "shared/fileproc/chunks"]);
const uid = A.createUser({ email: "a@chunks.test", name: "A", verified: true }).id;
const other = A.createUser({ email: "b@chunks.test", name: "B", verified: true }).id;
const ROOT = path.join(process.cwd(), ".cache", "uploads"), dir = (id) => path.join(ROOT, id);
const MB = 1048576, made = new Set(), kept = [];
const sha = (b, a = "sha256") => crypto.createHash(a).update(b).digest("hex");
const open = async (who, o) => { const r = await S.openUpload(who, o); made.add(r.id); return r; };
const part = (buf, n) => buf.subarray(n * C.PART_BYTES, (n + 1) * C.PART_BYTES);
const body = (b) => new Blob([b]).stream();
const put = (who, id, n, b, h = sha(b)) => S.putPart(who, id, n, body(b), h);
const err = async (f) => { try { await f(); return null; } catch (e) { return e; } };
const wait = async (id) => {
  for (let i = 0; i < 3000; i++) {
    const s = await S.uploadState(uid, id);
    if (s.state !== "run") return s;
    await new Promise((r) => { setTimeout(r, 20); });
  }
  return null;
};

try {
  console.log("1. Tệp 100 MB: khúc hỏng, khúc đứt giữa chừng, gửi tiếp sau khi mở lại trang");
  const big = crypto.randomBytes(100 * MB), file = { name: "du-lieu.bin", size: big.length, mtime: 7, use: "file",
    raw: true };
  const { id } = await open(uid, file);
  const total = C.partCount(big.length);
  ok(total === 13 && C.partSize(big.length, 12) === 4 * MB, "13 khúc, khúc cuối 4 MB", total);
  for (const n of [3, 0, 12]) await put(uid, id, n, part(big, n));
  const bent = Buffer.from(part(big, 1)); bent[5] ^= 1;
  let e = await err(() => put(uid, id, 1, bent, sha(part(big, 1))));
  ok(e?.status === 422, "khúc sai một bit: 422", e);
  e = await err(() => S.putPart(uid, id, 1, body(part(big, 1).subarray(0, 5 * MB))));
  ok(e?.status === 422, "khúc đứt giữa chừng: 422", e);
  const cut = new ReadableStream({ start(c) { c.enqueue(part(big, 1).subarray(0, MB)); },
    pull() { throw new Error("aborted"); } });
  e = await err(() => S.putPart(uid, id, 1, cut));
  ok(e?.status === 422, "mạng rớt giữa khúc: 422 để trình duyệt gửi lại", e);
  ok(fs.readdirSync(dir(id)).filter((f) => f.startsWith("t")).length === 0, "không để lại tệp tạm");
  e = await err(() => S.finishUpload(uid, id, async () => null));
  ok(e?.status === 409, "chưa đủ khúc thì không ghép", e);
  const back = await open(uid, file);
  ok(back.id === id && back.have.map(([n]) => n).sort((a, b) => a - b).join() === "0,3,12",
    "mở lại đúng tệp: cùng phiên, biết khúc đã có", back);
  ok(back.have.every(([n, h]) => h === sha(part(big, n))), "mã băm của khúc đã có đúng");
  const again = await open(uid, { ...file, mtime: 8 });
  ok(again.id !== id, "tệp đã sửa: phiên mới");
  await S.dropUpload(uid, again.id);
  const missing = Array.from({ length: total }, (_, n) => n).filter((n) => ![0, 3, 12].includes(n));
  await Promise.all(missing.map((n) => put(uid, id, n, part(big, n))));
  let seen = null;
  const st = await S.finishUpload(uid, id, async (w) => {
    seen = { sha1: w.sha1, disk: sha(fs.readFileSync(w.file), "sha1") };
    const rec = await F.processPath(w.file, w.sha1, w.meta.name, uid, { raw: true });
    return { id: rec.id };
  });
  ok(st.state === "run", "đọc tệp chạy nền, trả lời ngay", st);
  const end = await wait(id), want = sha(big, "sha1");
  kept.push(want);
  ok(end?.state === "done" && end.result.id === want, "mã tệp là sha1 của đúng tệp gốc", end);
  ok(seen?.sha1 === want && seen.disk === want, "bản ghép trên đĩa giống từng byte", seen);
  const got = await F.storedPath(want, uid);
  ok(got?.size === big.length && sha(fs.readFileSync(got.file), "sha1") === want,
    "bản gốc nằm trong kho tệp, không đổi", got);
  ok(!fs.existsSync(path.join(dir(id), "whole")), "xóa bản ghép tạm");
  ok(!(await F.storedPath(want, other)), "tài khoản khác không lấy được tệp qua mã");

  console.log("2. Mã phiên của người khác");
  const mine = await open(uid, { name: "x.bin", size: 9 * MB, use: "file", raw: true });
  const x = part(big, 0);
  for (const [n, f] of [["gửi khúc", () => put(other, mine.id, 0, x)],
    ["ghép", () => S.finishUpload(other, mine.id, async () => 1)],
    ["hỏi kết quả", () => S.uploadState(other, mine.id)], ["hủy", () => S.dropUpload(other, mine.id)]]) {
    e = await err(f);
    ok(e?.status === 404, `${n}: 404 như mã không có`, e);
  }
  e = await err(() => S.uploadState(uid, "../../etc"));
  ok(e?.status === 404, "mã không đúng dạng: 404", e);
  ok(fs.existsSync(dir(mine.id)), "phiên của chủ còn nguyên");

  console.log("3. Khai sai cỡ");
  e = await err(() => open(uid, { name: "qua.bin", size: 100 * MB + 1, use: "file" }));
  ok(e?.status === 413 && /100MB/.test(e.message), "hơn 100 MB một byte: từ chối trước khi nhận", e);
  for (const size of [0, -1, NaN, 1.5]) {
    e = await err(() => open(uid, { name: "k.bin", size, use: "file" }));
    ok(e?.status === 400, `cỡ ${size}: 400`, e);
  }
  e = await err(() => S.putPart(uid, mine.id, 1, body(x)));
  ok(e?.status === 422, "khúc cuối to hơn cỡ đã khai: 422", e);
  e = await err(() => put(uid, mine.id, 2, x));
  ok(e?.status === 400, "khúc ngoài phạm vi: 400", e);

  console.log("4. Hủy");
  await put(uid, mine.id, 0, x);
  await S.dropUpload(uid, mine.id);
  ok(!fs.existsSync(dir(mine.id)), "xóa hết phần đã nhận");
  e = await err(() => put(uid, mine.id, 1, x.subarray(0, MB)));
  ok(e?.status === 404, "khúc tới sau khi hủy: 404", e);
  const slow = await open(uid, { name: "cham.bin", size: 9 * MB, use: "file", raw: true });
  await put(uid, slow.id, 0, x); await put(uid, slow.id, 1, part(big, 1).subarray(0, MB));
  let stopped = false, began;
  const working = new Promise((r) => { began = r; });
  await S.finishUpload(uid, slow.id, (w) => new Promise((_, no) => {
    began();
    w.signal.addEventListener("abort", () => { stopped = true; no(new Error("dừng")); });
  }));
  await working;
  await S.dropUpload(uid, slow.id);
  await new Promise((r) => { setTimeout(r, 300); });
  ok(stopped && !fs.existsSync(dir(slow.id)), "hủy lúc đang đọc: dừng việc, không tạo lại thư mục");

  console.log("5. Hạn mức, đĩa, số phiên: từ chối trước khúc đầu tiên");
  process.env.SYNCHRO_UPLOAD_QUOTA_MB = "150";
  e = await err(() => open(uid, { name: "nua.bin", size: 60 * MB, use: "file" }));
  ok(e && e.status === 413, "vượt hạn mức tài khoản", e);
  const a1 = await open(uid, { name: "a1.bin", size: 30 * MB, use: "file" });
  e = await err(() => open(uid, { name: "a2.bin", size: 30 * MB, use: "file" }));
  ok(e && e.status === 413, "tính cả tệp đang gửi dở", e);
  await S.dropUpload(uid, a1.id);
  delete process.env.SYNCHRO_UPLOAD_QUOTA_MB;
  process.env.SYNCHRO_MIN_FREE_MB = "99999999";
  e = await err(() => open(uid, { name: "dia.bin", size: 9 * MB, use: "file" }));
  ok(e?.status === 507, "đĩa sắp đầy: 507", e);
  process.env.SYNCHRO_MIN_FREE_MB = "1";
  const many = [];
  for (let i = 0; i < 30; i++) many.push(await open(uid, { name: `m${i}.bin`, size: 50 * MB, use: "file" }));
  e = await err(() => open(uid, { name: "m30.bin", size: 9 * MB, use: "file" }));
  ok(e?.status === 429, "quá 30 phiên một người: 429", e);
  const o1 = await open(other, { name: "o.bin", size: 9 * MB, use: "file" });
  ok(!!o1.id, "người khác vẫn mở được");

  // 30 phiên trống giữ 3 GB: còn hoạt động thì phiên mới phải chờ, nằm im quá năm phút thì không giữ chỗ nữa.
  const fsys = fs.statfsSync(process.cwd());
  process.env.SYNCHRO_MIN_FREE_MB = String(Math.floor(fsys.bavail * fsys.bsize / MB) - 1500);
  const more = { name: "cho.bin", size: 9 * MB, use: "file" };
  e = await err(() => open(other, more));
  ok(e?.status === 507, "chỗ đã hứa cho các phiên đang gửi được tính", e);
  const idle = new Date(Date.now() - 6 * 60_000);
  for (const m of many) fs.utimesSync(path.join(dir(m.id), "meta.json"), idle, idle);
  const o2 = await open(other, more).catch((x) => x);
  ok(o2.id, "phiên mở rồi bỏ đó không khóa đường tải tệp của người khác", o2);
  process.env.SYNCHRO_MIN_FREE_MB = "99999999";
  e = await err(() => put(other, o2.id, 0, crypto.randomBytes(8 * MB)));
  ok(e?.status === 507, "đĩa đầy giữa chừng: 507 trước khi ghi khúc", e);
  process.env.SYNCHRO_MIN_FREE_MB = "1";
  await S.dropUpload(other, o2.id);

  console.log("6. Phiên bỏ dở tự dọn");
  const old = new Date(Date.now() - 3 * 3_600_000), bit = new Date(Date.now() - 11 * 60_000);
  await put(other, o1.id, 0, crypto.randomBytes(8 * MB));
  for (const m of [o1, many[1]]) fs.utimesSync(path.join(dir(m.id), "meta.json"), bit, bit);
  await S.sweepUploads();
  ok(fs.existsSync(dir(o1.id)) && !fs.existsSync(dir(many[1].id)),
    "phiên trống dọn sau 10 phút, phiên đã có khúc thì giữ");
  for (const m of many.slice(2)) fs.utimesSync(path.join(dir(m.id), "meta.json"), old, old);
  await S.sweepUploads();
  ok(many.slice(1).every((m) => !fs.existsSync(dir(m.id))) && fs.existsSync(dir(many[0].id)),
    "xóa phiên quá hai giờ, giữ phiên mới");
  await S.dropUserUploads(other);
  ok(!fs.existsSync(dir(o1.id)) && fs.existsSync(dir(many[0].id)), "xóa tài khoản: chỉ tệp dở của người đó bị xóa");
  await S.dropUpload(uid, many[0].id);

  console.log("7. Tiến trình đang đọc bị thay (đổi phiên bản): đọc lại từ bản ghép, không gửi lại");
  const lost = await open(uid, { name: "lost.bin", size: 9 * MB, use: "file", raw: true });
  const nine = big.subarray(0, 9 * MB);
  fs.writeFileSync(path.join(dir(lost.id), "whole"), nine);
  fs.writeFileSync(path.join(dir(lost.id), "beat"), "");
  const past = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(dir(lost.id), "beat"), past, past);
  ok((await S.uploadState(uid, lost.id)).state === "lost", "báo lost để trình duyệt gọi ghép lại");
  ok((await open(uid, { name: "lost.bin", size: 9 * MB, use: "file", raw: true })).full,
    "kéo lại tệp: không phải gửi khúc nào");
  await S.finishUpload(uid, lost.id, async (w) => w.sha1);
  ok((await wait(lost.id))?.result === sha(nine, "sha1"), "làm lại từ bản ghép trên đĩa");
  await S.dropUpload(uid, lost.id);

  console.log("8. Tệp của biểu mẫu (skill, Speech, báo lỗi)");
  const f = await open(uid, { name: "goi.zip", type: "application/zip", size: 9 * MB, use: "form" });
  await put(uid, f.id, 0, x); await put(uid, f.id, 1, part(big, 1).subarray(0, MB));
  const fd = new FormData(); fd.set("dry", "1"); fd.set("__staged", JSON.stringify({ field: "file", id: f.id }));
  const req = () => new Request("http://x/", { method: "POST", body: fd });
  e = await err(() => S.stagedForm(req(), other));
  ok(e?.status === 404 && fs.existsSync(dir(f.id)), "mã của người khác: 404, không xóa tệp của họ", e);
  const { form, done } = await S.stagedForm(req(), uid);
  const g = form.get("file");
  ok(g instanceof File && g.name === "goi.zip" && g.type === "application/zip" && form.get("dry") === "1"
    && !form.has("__staged"), "biểu mẫu như khi gửi một lần", g);
  ok(sha(Buffer.from(await g.arrayBuffer())) === sha(Buffer.concat([x, part(big, 1).subarray(0, MB)])),
    "nội dung giống từng byte");
  await done();
  ok(!fs.existsSync(dir(f.id)), "dùng xong thì xóa");

  console.log("9. Tin vừa gửi tới model: chữ luôn đi, tệp nặng nhường nhau phần gửi nguyên");
  const note = await F.processFile(Buffer.from(`mật khẩu là hoa-hồng ${Date.now()}`), "ghi-chu.txt", uid);
  kept.push(note.id);
  // Hai PDF mà cộng lại vượt phần gửi nguyên của một tin (34 MB): ghi thẳng bản đã đọc, không dựng PDF 30 MB thật.
  const pdfs = [1, 2].map((n) => {
    const pid = crypto.randomBytes(20).toString("hex");
    const blocks = [{ type: "document", mediaType: "application/pdf", data: "A".repeat(20 * MB),
      fallbackText: `chữ của tệp ${n}` }];
    fs.writeFileSync(path.join(process.cwd(), ".cache", "files", `${pid}.json`),
      JSON.stringify({ id: pid, name: `${n}.pdf`, kind: "application/pdf", tokens: 9, large: false, blocks, v: 99 }));
    O.claimFile(uid, pid, 20 * MB, `${n}.pdf`); kept.push(pid);
    return { type: "file_ref", id: pid, name: `${n}.pdf` };
  });
  const ask = [{ role: "user", content: [...pdfs, { type: "file_ref", id: note.id, name: "ghi-chu.txt" },
    { type: "text", text: "Xem" }] }];
  const sees = (await F.expandFileRefs(ask, "Xem", uid))[0].content;
  const words = sees.filter((b) => b.type === "text").map((b) => b.text).join("\n");
  ok(sees.filter((b) => b.type === "document").length === 1 && words.includes("chữ của tệp 2") &&
    !words.includes("chữ của tệp 1"),
    "PDF đầu gửi nguyên, PDF sau thành chữ", words.slice(0, 400));
  ok((words.match(/cộng lại quá nặng/g) ?? []).length === 1 && words.includes("[2.pdf: "),
    "nói thật cho đúng tệp đó, một lần", words);
  ok(words.includes("mật khẩu là hoa-hồng"), "tệp chữ nhỏ trong cùng tin không mất chữ", words);
} finally {
  for (const id of made) fs.rmSync(dir(id), { recursive: true, force: true });
  for (const id of kept) for (const n of fs.readdirSync(path.join(process.cwd(), ".cache", "files"))) {
    if (n.startsWith(id)) fs.rmSync(path.join(process.cwd(), ".cache", "files", n), { force: true });
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
