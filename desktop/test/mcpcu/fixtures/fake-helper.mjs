// Helper giả nói cùng giao thức với synchro-helper, để kiểm trình khách: trả lời, lỗi có mã, sự kiện, chết giữa chừng.
import { createInterface } from "node:readline";

const out = (m) => process.stdout.write(JSON.stringify(m) + "\n");
out({ event: "ready" });
// Lệnh điều khiển (cancel, pause) không có id; ghi lại để echo trả về cho kiểm thử.
const control = [];
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === "cancel" || method === "pause") control.push(method === "pause" ? `pause:${params.on}` : method);
  else if (method === "echo") out({ id, result: { params, argv: process.argv.slice(2), control } });
  else if (method === "fail") out({ id, error: { code: params.code, message: "Synchro chưa có quyền" } });
  else if (method === "event") {
    out({ event: "user_input", kind: "mouse" });
    out({ id, result: true });
  } else if (method === "slow") setTimeout(() => out({ id, result: "late" }), 2000);
  else if (method === "die") process.exit(1);
  else process.stdout.write("không phải json\n");
});
