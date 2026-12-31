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
if (!process.argv[2]) process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-restart-"));
const ranFile = path.join(process.env.DATA_DIR, "ran.log");
if (old) Object.assign(process.env, { SYNCHRO_REMOTE_POLL_MS: "20", SYNCHRO_PARTIAL_MS: "40" });
const { runs: RN, authstore: AU, outputs: OUT } = await loadTs(["runs", "authstore", "outputs"]);
const HALF = "Phần một của báo cáo đã viết xong, đang sang phần hai";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Bó mã khác của máy chủ mới (route đọc lượt) mở kho lượt sau khi việc chạy lại đã xong.
if (process.argv[2] === "late") {
  const seen = () => RN.getRun(process.argv[4], process.argv[3])?.status ?? "none";
  const first = seen();
  await sleep(60);
  process.stdout.write(`${first} ${seen()}`);
  process.exit(0);
}
if (old) {
  const u = AU.getUser(process.argv[3]);
  RN.registerExec("longjob", async (body) => {
    fs.appendFileSync(ranFile, `${body.name}\n`);
    if (body.mail) {
      // Công cụ chạy code giao một tệp, rồi tới bước gửi thư đang chạy dở.
      const [f] = OUT.saveOutputs(u.id, [{ path: "bao-cao.csv", data: Buffer.from("a,b\n1,2\n") }]);
      const ref = RN.progress("tool", "Đang chạy code");
      const outs = [f.id, "khong-con"];
      RN.progress("res", JSON.stringify({ ref, ok: true, name: "run_code", sum: "Đã chạy xong", outs }));
      RN.progress("tool", "Đang gửi thư");
      RN.markEffect("Gmail: Gửi thư");
    }
    // Bộ slide đã viết xong và ghim lại, model đang gọi công cụ: bước mới chưa có chữ nào.
    if (body.pin) {
      RN.pinLive(HALF);
      RN.markEffect("Gmail: Gửi thư");
      RN.deltaStep();
    } else RN.delta(HALF);
    await new Promise(() => setInterval(() => {}, 1000));
  });
  for (const b of [{ name: "plain" }, { name: "mail", mail: true }, { name: "secret", incognito: true },
    { name: "deck", pin: true }]) {
    RN.startRun(u, "longjob", b, `c-${b.name}`);
  }
  await sleep(250);
  // Chết đột ngột: không có bước lưu lúc tắt. Tắt có trình tự: persistPartials.
  if (process.argv[4] === "crash") process.kill(process.pid, "SIGKILL");
  RN.persistPartials();
  process.exit(0);
}

try {
  const u = AU.createUser({ email: `rp${Date.now()}@synchro.test`, name: "R", verified: true });
  const r = spawnSync(process.execPath, [process.argv[1], "old-process", u.id], { encoding: "utf8", env: process.env });
  ok(r.status === 0, "bản cũ đã chạy bốn lượt rồi tắt giữa chừng", r.stderr);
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
  ok(byConv("c-deck").result.text?.trim() === HALF, "bộ slide đã ghim giữa lượt còn nguyên", byConv("c-deck").result);
  const res = mail.result, [f] = res.files ?? [];
  ok(res.files?.length === 1 && f.name === "bao-cao.csv" && f.size > 0 && !!OUT.outputFile(u.id, f.id),
    "tệp lượt đó đã giao vẫn có thẻ tải về", res);
  ok(res.trace?.length === 2 && res.trace[0].status === "ok" && res.trace[1].status === "error"
    && /chưa có kết quả/.test(res.trace[1].summary), "dấu vết công cụ: bước nào xong, bước nào chưa biết", res.trace);

  AU.db().prepare("DELETE FROM runs").run();
  const crash = [process.argv[1], "old-process", u.id, "crash"];
  const k = spawnSync(process.execPath, crash, { encoding: "utf8", env: process.env });
  ok(k.signal === "SIGKILL", "bản cũ chết đột ngột", k.stderr);
  RN.resumeInterrupted();
  await sleep(200);
  const dead = byConv("c-mail").result, anon = byConv("c-secret").result;
  ok(dead.text === HALF && dead.files?.length === 1, "chết đột ngột: phần đã viết và tệp vẫn còn", dead);
  ok(byConv("c-deck").result.text?.trim() === HALF, "chết đột ngột: bộ slide đã ghim còn nguyên", byConv("c-deck"));
  ok(!anon.text, "đoạn chat ẩn danh: chữ không bị ghi xuống đĩa giữa chừng", anon);
  const late = (ms) => spawnSync(process.execPath, [process.argv[1], "late", u.id, byConv("c-secret").id],
    { encoding: "utf8", env: { ...process.env, SYNCHRO_EPHEMERAL_MS: String(ms) } }).stdout;
  const kept = late(600_000), gone = late(1);
  ok(kept === "error error", "lượt ẩn danh vừa bị ngắt: trang nối lại vẫn nhận được kết cục", kept);
  ok(/none$/.test(gone), "quá hạn giữ thì xóa hẳn, kể cả khi tiến trình hẹn giờ đã tắt", gone);
} finally { fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); }
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
