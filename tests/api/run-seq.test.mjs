// Lúc đổi bản, hai tiến trình cùng ghi bước cho một lượt: không trùng số thứ tự, không mất bước nào.
// Hai tiến trình Node thật cùng mở một cơ sở dữ liệu tạm.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTs } from "../lib/ts.mjs";

const EACH = 300, RUN = "run_two_writers";
const writer = process.argv[2];
if (writer) {
  const { runs: R } = await loadTs(["runs"]);
  R.getRun(RUN);
  process.stdout.write("ready\n");
  await new Promise((go) => { process.stdin.once("data", go); });
  R.inRun(RUN, () => { for (let i = 0; i < EACH; i++) R.progress("step", `${writer} ${i}`); });
  process.exit(0);
}

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 700)); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-seq-"));
process.env.DATA_DIR = tmp;
process.env.DATA_KEY = "seq-key";
process.env.SYNCHRO_ENGINE_HOME = path.join(tmp, "engine");
const { authstore: AS } = await loadTs(["authstore"]);
const d = AS.db();
d.prepare(`INSERT INTO runs (id, user_id, kind, status, events, created_at, updated_at)
  VALUES (?, 'u1', 'chat', 'running', '[]', ?, ?)`).run(RUN, Date.now(), Date.now());

const start = (name) => {
  const p = spawn(process.execPath, [fileURLToPath(import.meta.url), name], { env: process.env, stdio: ["pipe", "pipe", "pipe"] });
  let err = "";
  p.stderr.on("data", (x) => { err += x; });
  const ready = new Promise((r) => { p.stdout.once("data", r); });
  const done = new Promise((r) => { p.once("exit", (code) => r({ code, err })); });
  return { p, ready: Promise.race([ready, done]), done };
};
const two = [start("a"), start("b")];
await Promise.all(two.map((x) => x.ready));
for (const x of two) x.p.stdin.write("go\n");
const ends = await Promise.all(two.map((x) => x.done));
ok(ends.every((e) => e.code === 0), "cả hai tiến trình ghi xong, không lỗi trùng khóa", ends.map((e) => e.err).join("\n"));
const rows = d.prepare("SELECT seq, text FROM run_events WHERE run_id = ? ORDER BY seq").all(RUN);
ok(rows.length === EACH * 2, "đủ mọi bước", rows.length);
ok(rows.every((r, i) => r.seq === i + 1), "số thứ tự liên tục, không trùng, không hổng");
ok(rows.some((r, i) => i && r.text[0] !== rows[i - 1].text[0]), "hai tiến trình thật sự ghi xen nhau");

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
