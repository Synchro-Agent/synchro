// Tệp gốc 100 MB tới thư mục chạy code của dịch vụ workspace: gửi dần từ đĩa, chia đợt dưới trần 160 MB mỗi yêu cầu,
// tới nơi
// giống từng byte, không chép lại khi đã có. Dịch vụ là một máy chủ HTTP nhỏ của bài thử, giữ thư mục theo keep như
// bản thật.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { BIG, bigCsv, bigMp4, bigZip, sha1File } from "../lib/bigfiles.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-ship-")), root = path.join(tmp, "keep");
const calls = [];
const srv = http.createServer(async (req, res) => {
  const ch = []; let n = 0;
  for await (const c of req) { ch.push(c); n += c.length; }
  const b = JSON.parse(Buffer.concat(ch));
  const dir = b.keep ? path.join(root, b.keep) : fs.mkdtempSync(path.join(tmp, "run-"));
  fs.mkdirSync(path.join(dir, "inputs"), { recursive: true });
  for (const f of b.files) fs.writeFileSync(path.join(dir, f.path), Buffer.from(f.b64, "base64"));
  calls.push({ bytes: n, said: Number(req.headers["content-length"]), files: b.files.map((f) => f.path),
    argv: b.argv });
  const r = spawnSync(b.argv[0], b.argv.slice(1), { cwd: dir, encoding: "utf8" });
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ code: r.status, out: r.stdout, err: r.stderr, files: [] }));
});
await new Promise((r) => { srv.listen(0, "127.0.0.1", r); });
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "k", CODE_RUN: "workspace",
  SYNCHRO_MIN_FREE_MB: "1",
  WS_AGENT_URL: `http://127.0.0.1:${srv.address().port}`, WS_AGENT_SECRET: "x".repeat(40) });
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { runinputs: R, coderun: C, fileproc: F, authstore: A } = await loadTs(["runinputs", "coderun", "fileproc",
  "authstore"]);
const uid = A.createUser({ email: "a@ship.test", name: "A", verified: true }).id;
const cache = path.join(process.cwd(), ".cache", "files"), ids = [];
try {
  const refs = [];
  for (const [name, make] of [["don-hang.csv", bigCsv], ["goi.zip", bigZip], ["phim.mp4", bigMp4]]) {
    const file = path.join(tmp, name); make(file);
    const id = sha1File(file); ids.push([name, id]);
    await F.processPath(file, id, name, uid, { raw: true });
    refs.push({ type: "text", text: `<file name="${name}" id="${id}"></file>` });
  }
  const msgs = [{ role: "user", content: refs }], keep = "conv1";
  const kept = () => C.keptInputs(uid, keep);
  global.gc?.();
  const base = process.memoryUsage().rss; let peak = 0;
  const iv = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 20);
  const inp = await R.runInputs(uid, msgs, [], new Set(), kept);
  ok(inp.names.length === 3 && !inp.over.length, "cả ba tệp 100 MB được chép", inp);
  ok(peak - base < 60 * 1048576, "chọn tệp không đọc nội dung vào bộ nhớ", `${Math.round((peak - base) / 1048576)} MB`);
  clearInterval(iv);
  calls.length = 0;
  const sum = "for f in inputs/*; do (sha1sum \"$f\" 2>/dev/null || shasum -a 1 \"$f\"); done";
  const run = await C.execRun({ uid, keep, net: false, argv: ["bash", "-c", sum],
    files: [{ path: "main.sh", data: Buffer.from(sum) }, ...inp.files] });
  ok(ids.every(([n, h]) => run.stdout.includes(`${h}  inputs/${n}`)), "tới nơi giống từng byte", run);
  ok(calls.length === 3 && calls.every((c) => c.files.length <= 2), "chia ba đợt", calls.map((c) => c.files));
  ok(calls.every((c) => c.bytes === c.said && c.bytes < 160_000_000), "mỗi yêu cầu dưới trần 160 MB, đúng cỡ đã báo",
    calls);
  ok(calls.slice(0, -1).every((c) => c.argv.join() === "true"), "các đợt đầu chỉ chép tệp", calls.map((c) => c.argv));
  calls.length = 0;
  const next = await R.runInputs(uid, msgs, [], new Set(), kept);
  ok(next.names.length === 3 && !next.files.length && calls.length === 1,
    "lượt sau: đã có đúng bản đó thì không chép lại", next);
  fs.appendFileSync(path.join(root, keep, "inputs", "goi.zip"), "x");
  const mended = await R.runInputs(uid, msgs, [], new Set(), kept);
  ok(mended.files.map((f) => f.path).join() === "inputs/goi.zip", "tệp bị code sửa: chép lại đúng tệp đó",
    mended.files.map((f) => f.path));
  const loose = await R.runInputs(uid, msgs, []);
  ok(loose.names.length === 1 && loose.over.length === 2 && loose.max === BIG,
    "không có thư mục giữ lại: tối đa 100 MB, báo tệp thừa", loose);
} finally {
  srv.close();
  for (const [, id] of ids) for (const e of [".bin", ".json"]) fs.rmSync(path.join(cache, id + e), { force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
