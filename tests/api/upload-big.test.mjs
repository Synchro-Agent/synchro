// Tệp 100 MB thật qua máy chủ giả lập (npm run dev:mock:fast): gửi theo khúc như trình duyệt, chat với PDF, CSV, ZIP,
// video; xem đúng thứ đã gửi cho hãng, bản gốc tới thư mục chạy code giống từng byte, và bộ nhớ máy chủ.
// Máy CI không có Python đọc PDF và không chạy code được (CODE_RUN=local chỉ có trên macOS): bài thử nói rõ phần bỏ
// qua.
// Đủ mọi phần: PYTHON_BIN và MOCK_CODE_RUN=workspace cho máy chủ giả lập.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BIG, makeBig, sha1File } from "../lib/bigfiles.mjs";
import { memMB, serverPid } from "../lib/servermem.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200", M = process.env.MOCK_URL ?? "http://127.0.0.1:4010";
const PART = 8 * 1048576;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 700));
};
const hasPython = () => {
  const py = process.env.PYTHON_BIN || path.join(process.cwd(), ".mkvenv", "bin", "python");
  return spawnSync(py, ["-c", "import pdfplumber, pypdfium2"], { stdio: "ignore" }).status === 0;
};
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-100-"));
const big = makeBig(tmp);
const u = await tempUser(B, "up100", { verified: true }), v = await tempUser(B, "up100b", { verified: true });
const hdr = (who) => ({ origin: B, cookie: who.cookie });
const call = async (who, method, p, body, h = {}) => {
  const r = await fetch(B + p, { method, headers: { ...hdr(who), ...h }, body, ...(body ? { duplex: "half" } : {}) });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
const json = (who, method, p, o) => call(who, method, p, JSON.stringify(o), { "content-type": "application/json" });
const slice = (file, n) => {
  const b = Buffer.alloc(Math.min(PART, BIG - n * PART)), fd = fs.openSync(file);
  fs.readSync(fd, b, 0, b.length, n * PART); fs.closeSync(fd);
  return b;
};
const open = (who, file, o = {}) =>
  json(who, "POST", "/api/files/upload", { name: path.basename(file), size: BIG, type: "", mtime: 1, ...o });
const put = (who, id, n, b) => call(who, "PUT", `/api/files/upload/${id}?n=${n}`, b,
  { "x-chunk-sha256": crypto.createHash("sha256").update(b).digest("hex"),
    "content-type": "application/octet-stream" });
async function finish(who, id, q = "") {
  let r = await call(who, "POST", `/api/files/upload/${id}${q}`);
  while (r.s === 200 && r.j.state === "run") { await sleep(500); r = await call(who, "GET", `/api/files/upload/${id}`);
  }
  await call(who, "DELETE", `/api/files/upload/${id}`);
  return r.j.state === "done" ? { s: 200, j: r.j.result } : { s: r.j.status ?? r.s, j: r.j };
}
async function upload(who, file, o) {
  const s = await open(who, file, o);
  if (s.s !== 200) return s;
  for (let n = 0; n * PART < BIG; n++) {
    const r = await put(who, s.j.id, n, slice(file, n));
    if (r.s !== 200) return r;
  }
  return finish(who, s.j.id);
}
const pid = serverPid(B), mem = async () => (pid ? memMB(pid) : 0);

try {
  console.log("1. Ba tệp 100 MB tới cùng lúc: bộ nhớ máy chủ");
  const before = await mem(); let peak = before, watch = true;
  const watching = (async () => { while (watch) { peak = Math.max(peak, await mem()); await sleep(100); } })();
  const [pdf, csv, zip] = await Promise.all([big.pdf, big.csvFile, big.zip].map((f) => upload(u, f)));
  watch = false; await watching;
  console.log(`  Bộ nhớ máy chủ: trước ${before.toFixed(0)} MB, cao nhất ${peak.toFixed(0)} MB `
    + `(+${(peak - before).toFixed(0)} MB)`);
  ok([pdf, csv, zip].every((r) => r.s === 200 && /^[a-f0-9]{40}$/.test(r.j.id)), "cả ba tệp tải lên và đọc xong",
    [pdf, csv, zip]);
  // Giữ nội dung trong bộ nhớ thì tăng ít nhất bằng cả ba tệp, thường gấp đôi (biểu mẫu rồi Buffer).
  if (pid) ok(peak - before < 300, "không giữ các tệp trong bộ nhớ (tăng dưới 300 MB)", peak - before);
  else console.log("  (bỏ qua phép đo bộ nhớ: máy này không có lsof hay ss để tìm máy chủ)");
  ok(pdf.j.id === sha1File(big.pdf) && csv.j.id === sha1File(big.csvFile) && zip.j.id === sha1File(big.zip),
    "mã tệp đúng là sha1 bản gốc");
  // Máy chủ thiếu Python thì PDF vẫn được giữ, không trích được chữ, và người dùng được báo đúng như vậy.
  const unread = /quá lớn để đọc nội dung ngay/.test(pdf.j.note ?? "") && !hasPython();
  ok(unread || /quá nặng để gửi nguyên tệp/.test(pdf.j.note ?? ""), "PDF: báo thật phần model đọc được", pdf.j);
  if (unread) console.log("  (máy này không có Python kèm pdfplumber: không kiểm chữ trích từ PDF)");
  const mp4 = await upload(u, big.mp4);
  const heard = (await (await fetch(`${M}/_debug/el`)).json()).last?.stt?.bytes;
  ok(mp4.s === 200 && heard === BIG, "video 100 MB: hãng chép lời nhận đủ từng byte", { mp4, heard });

  console.log("2. Rớt giữa chừng, gửi tiếp, hủy, mã của người khác");
  const s = await open(u, big.zip, { raw: true, mtime: 2 }), id = s.j.id;
  await put(u, id, 0, slice(big.zip, 0));
  const ac = new AbortController();
  const half = new ReadableStream({ async pull(c) { c.enqueue(slice(big.zip, 1).subarray(0, 1048576)); await sleep(200);
  ac.abort(); } });
  const cut = await fetch(`${B}/api/files/upload/${id}?n=1`,
    { method: "PUT", headers: hdr(u), body: half, duplex: "half", signal: ac.signal })
    .then((r) => r.status, (e) => e.name);
  ok(cut === "AbortError", "kết nối đứt giữa khúc", cut);
  await sleep(300);
  const back = await open(u, big.zip, { raw: true, mtime: 2 });
  ok(back.j.id === id && back.j.have.map((h) => h[0]).join() === "0", "mở lại: chỉ khúc trọn vẹn được tính", back);
  for (const r of [await put(v, id, 1, slice(big.zip, 1)), await call(v, "POST", `/api/files/upload/${id}`),
    await call(v, "GET", `/api/files/upload/${id}`), await call(v, "DELETE", `/api/files/upload/${id}`)]) {
    ok(r.s === 404, "người khác dùng mã phiên: 404", r);
  }
  ok((await fetch(`${B}/api/files/upload/${id}`)).status === 401, "chưa đăng nhập: 401");
  await call(u, "DELETE", `/api/files/upload/${id}`);
  ok((await call(u, "GET", `/api/files/upload/${id}`)).s === 404, "hủy xong phiên không còn");
  ok((await open(u, big.zip, { size: BIG + 1 })).s === 413, "hơn 100 MB: 413");

  console.log("3. Chat: thứ gửi cho hãng và bản gốc trong thư mục chạy code");
  await json(u, "PATCH", "/api/caps", { code: true });
  const last = async (vendor, re) => {
    const h = (await (await fetch(`${M}/_debug/hist`)).json())[vendor] ?? [];
    return [...h].reverse().find((b) => re.test(JSON.stringify(b)));
  };
  const code = "import hashlib,os\nfor n in sorted(os.listdir('inputs')):\n"
    + "  print('SHA', hashlib.sha1(open('inputs/'+n,'rb').read()).hexdigest(), n)";
  const hash = ` #tool=run_code #args=${JSON.stringify({ language: "python", code })}`;
  for (const [what, up, file, sees] of [
    ["PDF", pdf, big.pdf, unread ? /Synchro chưa đọc hết nội dung. Tệp gốc còn nguyên/
      : /Page 40 of the survey: total for region 40 is 44440/],
    ["CSV", csv, big.csvFile, new RegExp(`${big.csv.rows.toLocaleString("vi-VN").replaceAll(".", "\\.")} dòng dữ liệu`)],
    ["ZIP", zip, big.zip, /hoa-sen-42/],
    ["video", mp4, big.mp4, /Bản phiên âm tệp .*Đà Nẵng/]]) {
    const name = path.basename(file), tag = `thu-${what}-${Date.now()}`;
    const ask = { system: "", messages: [{ role: "user",
      content: [{ type: "file_ref", id: up.j.id, name }, { type: "text", text: `Xem tệp ${tag}` }] }] };
    for (const [vendor, model] of [["anthropic", "anthropic/claude-haiku-5-5"], ["openai", "openai/gpt-6-luna"]]) {
      const r = await json(u, "POST", "/api/llm", { ...ask, model });
      const sent = JSON.stringify(await last(vendor, new RegExp(tag)) ?? {});
      ok(r.s === 200 && sees.test(sent) && !/file_ref/.test(sent), `${what} → ${vendor}: nội dung tệp tới model`,
        r.j.error ?? sent.slice(0, 600));
      ok(sent.length < 32 * 1048576, `${what} → ${vendor}: yêu cầu ${(sent.length / 1048576).toFixed(1)} MB, dưới trần của hãng`);
    }
    const conv = `up100-${Date.now()}`;
    ask.messages[0].content[1].text += hash;
    const r = await json(u, "POST", "/api/llm", { ...ask, conv, skills: true, model: "anthropic/claude-haiku-5-5" });
    const told = JSON.stringify(await last("anthropic", new RegExp(tag)) ?? {});
    if (/CODE_RUN=local chỉ chạy được trên macOS/.test(told)) {
      console.log(`  (${what}: bỏ qua bản gốc trong inputs/, máy này không chạy code được; xem run-big-inputs)`);
      continue;
    }
    const out = JSON.stringify(await last("anthropic", new RegExp(`${tag}.*SHA [a-f0-9]{40}`)) ?? {});
    ok(out.includes(`SHA ${sha1File(file)} ${name}`), `${what}: bản gốc trong inputs/ giống từng byte`,
      r.j.error ?? out.slice(-600));
  }

  console.log("4. Hạn mức và số phiên");
  let r = null, n = 0;
  for (; n < 25; n++) { r = await open(u, big.zip, { mtime: 100 + n, raw: true }); if (r.s !== 200) break; }
  ok(r.s === 413 && /hết 2000 MB/.test(r.j.error), `phiên thứ ${n + 1}: hết hạn mức 2000 MB, từ chối trước khúc đầu tiên`, r);
} finally {
  await u.remove(); await v.remove();
  fs.rmSync(tmp, { recursive: true, force: true });
  // Chạy code tại chỗ giữ bản chép của 4 tệp (400 MB) thêm 24 giờ ở đây: tài khoản thử đã xóa thì xóa luôn.
  if (u.uid) fs.rmSync(path.join(os.tmpdir(), "synchro-keep", u.uid), { recursive: true, force: true });
}
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
