// Thư bị máy chủ thư từ chối: quản trị viên thấy ở trang sức khỏe và nhật ký bảo mật, không thử lại vô ích; lỗi tạm thì
// chưa báo mà hẹn thử lại; thư nhận được thì ghi mốc gửi. Máy chủ SMTP thật chạy ngay trên máy này, không gửi gì ra ngoài.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
// Trả lời theo người nhận: khong-co@ bị từ chối hẳn (550), ban@ báo bận (451), còn lại nhận thư.
const got = [];
const smtp = net.createServer((c) => {
  let data = false, buf = "";
  c.on("error", () => { /* bên gửi ngắt sau khi bị từ chối */ });
  c.write("220 thu.test ESMTP\r\n");
  c.on("data", (d) => {
    buf += d;
    for (let i; (i = buf.indexOf("\r\n")) >= 0;) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (data) { if (line === ".") { data = false; c.write("250 OK\r\n"); } continue; }
      const to = /^RCPT TO:<(.+?)>/i.exec(line)?.[1];
      if (to) got.push(to);
      if (to?.startsWith("khong-co@")) c.write("550 5.1.1 mailbox does not exist\r\n");
      else if (to?.startsWith("ban@")) c.write("451 4.7.1 try again later\r\n");
      else if (/^DATA/i.test(line)) { data = true; c.write("354 go\r\n"); }
      else if (/^QUIT/i.test(line)) c.end("221 bye\r\n");
      else c.write("250 OK\r\n");
    }
  });
});
await new Promise((r) => smtp.listen(0, "127.0.0.1", r));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-mail-"));
delete process.env.MAIL_CAPTURE_DIR;
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "mail-key", SYNCHRO_OPS_DIR: path.join(tmp, "ops"),
  SMTP_URL: `smtp://127.0.0.1:${smtp.address().port}?ignoreTLS=true` });
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const until = async (f) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 50)); return !!f(); };

try {
  const { mailer: M, ops: O, authstore: A } = await loadTs(["mailer", "ops", "authstore"]);
  const mail = { subject: "Xác minh", text: "Chào bạn", html: "<p>Chào bạn</p>" };
  const state = () => O.opsSnapshot().mail;

  M.sendMail("khong-co@nguoi.test", mail, "verify");
  ok(await until(() => state().failed24 === 1), "địa chỉ bị từ chối hẳn: báo lỗi ngay, không hẹn thử lại", state());
  const f = state().failures?.[0];
  ok(/@nguoi\.test/.test(f?.detail) && !/khong-co/.test(f?.detail), "trang sức khỏe chỉ ghi tên miền người nhận", f);
  const row = A.db().prepare("SELECT target_email FROM audit WHERE action = 'mail_failed'").get();
  ok(row?.target_email === "khong-co@nguoi.test", "nhật ký bảo mật ghi đúng tài khoản", row);
  ok(O.opsProblems(O.opsSnapshot()).some((p) => p.code === "mail_failing"), "có trong danh sách việc cần xử lý");

  M.sendMail("ban@nguoi.test", mail, "verify");
  await until(() => got.includes("ban@nguoi.test"));
  await new Promise((r) => setTimeout(r, 200));
  ok(state().failed24 === 1, "máy chủ thư báo bận: hẹn thử lại, chưa tính là lỗi", state());

  M.sendMail("tot@nguoi.test", mail, "verify");
  ok(await until(() => state().lastOkAt > 0), "thư được nhận: ghi mốc gửi thành công", state());
} finally {
  smtp.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
