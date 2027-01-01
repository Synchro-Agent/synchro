// Bộ nhớ của máy chủ giả lập đang chạy trên máy này, cho các bài thử tệp lớn.
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const MAC = process.platform === "darwin";

/** Tiến trình đang nghe ở cổng của base. Máy CI (Linux) có thể thiếu lsof nên hỏi thêm ss. null: không tìm được. */
export function serverPid(base) {
  const { port } = new URL(base);
  for (const [cmd, args, re] of [["lsof", ["-t", `-iTCP:${port}`, "-sTCP:LISTEN"], /^(\d+)/],
    ["ss", ["-ltnpH", `sport = :${port}`], /pid=(\d+)/]]) {
    try {
      const pid = re.exec(execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }))?.[1];
      if (pid) return pid;
    } catch { /* máy không có lệnh này, hoặc lệnh không thấy cổng: thử lệnh sau */ }
  }
  return null;
}

/** Số MB tiến trình đang giữ. macOS: kể cả phần đã nén hay ra đĩa, vì RSS không tính phần đó nên thấp giả khi máy
 *  thiếu RAM. */
export async function memMB(pid) {
  if (!MAC) return Number((await run("ps", ["-o", "rss=", "-p", pid])).stdout) / 1024;
  const { stdout } = await run("top", ["-l", "1", "-pid", pid, "-stats", "mem"]);
  const m = /(\d+)([KMG])/.exec(stdout.trim().split("\n").at(-1));
  return Number(m[1]) * { K: 1 / 1024, M: 1, G: 1024 }[m[2]];
}
