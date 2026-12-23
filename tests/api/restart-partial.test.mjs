// Máy chủ tắt giữa một lượt dài (deploy, khởi động lại): tiến trình con đóng vai bản cũ, chạy lượt thật rồi tắt giữa
// chừng như lúc hết giờ chờ; bài thử đóng vai bản mới nhận kho lượt. Việc đã có tác động ra ngoài không chạy lần hai,
// phần đã viết không mất, lượt chưa đụng gì thì tự chạy lại tới khi có kết quả.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 700));
};
const old = process.argv[2] === "old-process";
if (!old) process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-restart-"));
const ranFile = path.join(process.env.DATA_DIR, "ran.log");
const { runs: RN, authstore: AU } = await loadTs(["runs", "authstore"]);
const HALF = "Phần một của báo cáo đã viết xong, đang sang phần hai";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (old) {
  const u = AU.getUser(process.argv[3]);
  RN.registerExec("longjob", async (body) => {
    fs.appendFileSync(ranFile, `${body.name}\n`);
    if (body.mail) RN.markEffect("Gmail: Gửi thư");
    RN.delta(HALF);
    await new Promise(() => setInterval(() => {}, 1000));
  });
  for (const b of [{ name: "plain" }, { name: "mail", mail: true }, { name: "secret", incognito: true }]) {
    RN.startRun(u, "longjob", b, `c-${b.name}`);
  }
  await sleep(150);
  RN.persistPartials();
  process.exit(0);
}

try {
  const u = AU.createUser({ email: `rp${Date.now()}@synchro.test`, name: "R", verified: true });
  const r = spawnSync(process.execPath, [process.argv[1], "old-process", u.id], { encoding: "utf8", env: process.env });
  ok(r.status === 0, "bản cũ đã chạy ba lượt rồi tắt giữa chừng", r.stderr);
  RN.registerExec("longjob", async (body) => {
    fs.appendFileSync(ranFile, `${body.name}\n`);
    return { http: 200, json: { text: "Báo cáo đủ hai phần." } };
  });
  RN.resumeInterrupted();
  await sleep(200);
  const ran = (n) => fs.readFileSync(ranFile, "utf8").split("\n").filter((x) => x === n).length;
  const byConv = (c) => RN.getRun(AU.db().prepare("SELECT id FROM runs WHERE conv = ?").get(c).id, u.id);
  const plain = byConv("c-plain"), mail = byConv("c-mail"), secret = byConv("c-secret");
  ok(plain.status === "done" && plain.result.text === "Báo cáo đủ hai phần." && ran("plain") === 2,
    "lượt chưa đụng gì bên ngoài: tự chạy lại và có kết quả", plain);
  ok(ran("mail") === 1 && mail.status === "error" && /Gmail: Gửi thư/.test(mail.result.error),
    "lượt đã gửi thư: không gửi lần hai, nói rõ đã làm gì", mail);
  ok(mail.result.text === HALF, "phần đã viết của lượt đó vẫn tới người dùng", mail.result);
  ok(ran("secret") === 1 && secret.status === "error" && secret.result.text === HALF,
    "đoạn chat ẩn danh không lưu yêu cầu nên không chạy lại được: giữ phần đã viết, báo gửi lại", secret);
} finally { fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); }
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
