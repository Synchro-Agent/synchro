// Đóng vai gói điều khiển chạy trong máy giả lập: cùng giao thức (mỗi dòng một JSON, dòng đầu là mã), ghi lại từng lệnh
// vào tệp "ops". Tệp "op-error" có chữ thì lệnh kế tiếp trả lỗi đó; "die" thì tắt ngay khi nhận lệnh.
import fs from "node:fs";
import net from "node:net";

const state = process.argv[2];
const file = (n) => `${state}/${n}`;
const read = (n) => (fs.existsSync(file(n)) ? fs.readFileSync(file(n), "utf8") : "");
const srv = net.createServer((s) => {
  let buf = "";
  let ok = false;
  s.on("error", () => { if (!read("linger")) process.exit(0); });
  s.on("data", (d) => {
    buf += d;
    for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
      const j = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if (!ok) {
        if (j.token !== process.env.TEST_RUNNER_SYNCHRO_SIM_TOKEN) return s.destroy();
        ok = true;
        continue;
      }
      if (j.op === "ping") { s.write(`${JSON.stringify({ id: j.id })}\n`); continue; }
      if (read("die")) { fs.rmSync(file("die")); process.exit(1); }
      const { id, ...op } = j;
      fs.appendFileSync(file("ops"), `${JSON.stringify(op)}\n`);
      const error = read("op-error");
      fs.rmSync(file("op-error"), { force: true });
      s.write(`${JSON.stringify({ id, ...(error ? { error } : {}), ...(op.op === "tree" ? { app: "Mau", list: [
        { t: 9, l: "Thanh toán", i: "pay", v: "", on: true, f: [16, 760, 370, 54] }] } : {}) })}\n`);
    }
  });
});
srv.listen(Number(process.env.TEST_RUNNER_SYNCHRO_SIM_PORT), "127.0.0.1");
// "linger": xcodebuild thật cần một lúc mới thoát sau khi bị ngắt.
process.on("SIGINT", () => {
  srv.close();
  setTimeout(() => process.exit(0), Number(read("linger")) || 0);
});
