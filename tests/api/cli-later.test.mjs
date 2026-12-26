// CLI của gói trước khi model chạy: danh sách model của nhiều gói đọc cùng lúc (tối đa hai CLI một lần), danh sách chỉ
// quá hạn thì dùng ngay, và việc đọc lại chạy từng CLI một sau khi lượt chat đã có chữ đầu. CLI giả lập ghi giờ bắt đầu
// và kết thúc của từng tiến trình, mỗi tiến trình chậm thêm 0,6 giây. Không cần máy chủ.
import fs from "node:fs";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { finish, L, me, ok, signIn, sleep, user } from "../lib/modellab.mjs";

const { "ai/subs": S, "ai/cli_auth": A } = L;
const BIN = path.join(process.env.SYNCHRO_ENGINE_HOME, ".local", "bin");
const LOG = path.join(process.env.DATA_DIR, "cli.log");
const CLIS = ["claude", "codex", "agy", "grok"];
const note = (ev) => `require("node:fs").appendFileSync(${JSON.stringify(LOG)}, JSON.stringify({ ev: "${ev}", `
  + `pid: process.pid, cli: require("node:path").basename(__filename), at: Date.now(), `
  + `arg: process.argv.slice(2, 4).join(" ") }) + "\\n");`;
/** Các tiến trình CLI đã chạy: { cli, arg, from, to }. Bỏ --version: không hỏi hãng. codex app-server sống tiếp sau
 *  khi trả lời: chỉ tính lúc nó khởi động. */
const runs = () => {
  const by = new Map();
  for (const l of fs.existsSync(LOG) ? fs.readFileSync(LOG, "utf8").split("\n").filter(Boolean) : []) {
    const e = JSON.parse(l), r = by.get(e.pid) ?? { cli: e.cli, arg: e.arg, from: e.at, to: Infinity };
    if (e.ev === "end") r.to = e.at;
    else if (/^app-server/.test(e.arg)) r.to = e.at + 600;
    by.set(e.pid, r);
  }
  return [...by.values()].filter((r) => r.arg !== "--version");
};
const until = async (f, ms = 60_000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(50)) if (f()) return true;
  return false;
};
const real = Date.now;
let ahead = 0;
const later = (min) => { ahead += min * 60_000; Date.now = () => real() + ahead; };

try {
  for (const c of CLIS.filter((x) => x !== "agy")) await signIn(c);
  await A.startLogin("agy", user.id);
  await A.submitCode("agy", user.id, "MOCK-AGY-OK");
  for (let i = 0; i < 100 && !(await A.status("agy", user.id, { fresh: true })).loggedIn; i++) await sleep(300);
  for (const c of CLIS) {
    const f = path.join(BIN, c), [bang, ...rest] = fs.readFileSync(f, "utf8").split("\n");
    fs.writeFileSync(f, [bang, `${note("start")} process.on("exit", () => { ${note("end")} });`,
      'if (process.argv[2] !== "--version") Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);',
      ...rest].join("\n"));
  }
  const groups = async () => (await S.mergedProviders(me(), [])).filter((p) => p.plan).map((p) => p.plan.cli);

  console.log("1. Bốn gói chưa có danh sách: đọc cùng lúc, tối đa hai CLI");
  for (const c of CLIS) { S.forgetAllSubModels(c); A.forget(c); }
  later(2);
  fs.rmSync(LOG, { force: true });
  const list = await groups();
  ok(list.join() === "claude,codex,agy,grok", "đủ bốn gói, đúng thứ tự hãng", list);
  await until(() => runs().every((r) => r.to < Infinity));
  const pairs = runs().flatMap((a) => runs().filter((b) => b.cli !== a.cli && a.from < b.to && b.from < a.to));
  ok(pairs.length > 0, "có lúc hai gói được đọc cùng nhau", runs());
  const live = (t) => new Set(runs().filter((r) => r.from <= t && t < r.to).map((r) => r.cli)).size;
  ok(runs().every((r) => live(r.from) <= 2), "không lúc nào quá hai gói", runs());

  console.log("2. Danh sách chỉ quá hạn: trả lời ngay, không chờ CLI nào");
  await sleep(4000);
  await until(() => runs().every((r) => r.to < Infinity));
  later(11);
  fs.rmSync(LOG, { force: true });
  const again = await groups();
  ok(again.join() === list.join() && runs().length === 0, "chưa CLI nào phải chạy", runs());

  console.log("3. Đọc lại ở nền: nhường lượt chat đang chờ chữ đầu, rồi từng CLI một");
  const { "ai/later": Q } = await loadTs(["ai/later"]);
  const free = Q.holdLater();
  await sleep(3000);
  ok(runs().length === 0, "lượt đang khởi động CLI: chưa CLI nền nào chạy", runs());
  free();
  ok(await until(() => new Set(runs().filter((r) => r.to < Infinity).map((r) => r.cli)).size === 4),
    "lượt đã có chữ: cả bốn gói được kiểm tra lại", runs());
  await sleep(2500);
  await until(() => runs().every((r) => r.to < Infinity));
  const by = CLIS.map((c) => runs().filter((r) => r.cli === c));
  ok(by.every((a, i) => by.every((b, j) => i === j || !a.some((x) => b.some((y) => x.from < y.to && y.from < x.to)))),
    "không bao giờ hai gói cùng lúc", runs());

  console.log("4. Quá một ngày: đọc rồi mới trả lời");
  later(25 * 60);
  fs.rmSync(LOG, { force: true });
  await groups();
  ok(runs().some((r) => r.cli === "codex" && r.to < Infinity), "danh sách quá cũ thì chờ CLI", runs());
} catch (e) { ok(false, "bài thử chạy hết", e.stack); }
Date.now = real;
await finish();
