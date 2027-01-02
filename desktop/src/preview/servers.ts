// Máy chủ dev đang chạy của dự án: tiến trình đang nghe cổng TCP mà thư mục làm việc nằm trong thư mục người dùng đã
// cấp cho đoạn chat. Nhận ra theo thư mục nên đúng với mọi ngôn ngữ, và không lộ dịch vụ khác của máy.
import path from "node:path";
import type { Runner } from "../xcode/run";

/** root: thư mục đã cấp mà máy chủ đang chạy trong đó. */
export type DevServer = { url: string; name: string; dir: string; root: string };
type Proc = { pid: number; name: string; ports: number[] };

/** Đầu ra `lsof -F pcn`: p<pid>, c<tên>, rồi n<địa chỉ:cổng> cho từng ổ cắm. */
export function parseListen(out: string): Proc[] {
  const list: Proc[] = [];
  for (const l of out.split("\n")) {
    const v = l.slice(1);
    if (l[0] === "p") list.push({ pid: Number(v), name: "", ports: [] });
    const p = list.at(-1);
    if (!p) continue;
    if (l[0] === "c") p.name = v;
    const port = l[0] === "n" ? Number(/:(\d+)$/.exec(v)?.[1]) : 0;
    if (port && !p.ports.includes(port)) p.ports.push(port);
  }
  return list.filter((p) => p.ports.length);
}
export function parseCwd(out: string): Map<number, string> {
  const m = new Map<number, string>();
  let pid = 0;
  for (const l of out.split("\n")) {
    if (l[0] === "p") pid = Number(l.slice(1));
    if (l[0] === "n") m.set(pid, l.slice(1));
  }
  return m;
}

export async function devServers(run: Runner, roots: string[]): Promise<DevServer[]> {
  if (!roots.length) return [];
  const lsof = (...a: string[]) => run("/usr/sbin/lsof", ["-nP", "-w", ...a], { timeout: 8000 });
  // lsof thoát 1 khi không có dòng nào khớp: đọc đầu ra, không xét mã.
  const procs = parseListen((await lsof("-iTCP", "-sTCP:LISTEN", "-a", "-u", String(process.getuid?.() ?? ""),
    "-F", "pcn")).out);
  if (!procs.length) return [];
  const cwd = parseCwd((await lsof("-a", "-d", "cwd", "-p", procs.map((p) => p.pid).join(), "-F", "pn")).out);
  const seen = new Set<number>();
  const list: DevServer[] = [];
  for (const p of procs) {
    const dir = cwd.get(p.pid);
    const root = dir && roots.find((r) => dir === r || dir.startsWith(r + path.sep));
    if (!root) continue;
    for (const port of p.ports) {
      if (seen.has(port)) continue;
      seen.add(port);
      list.push({ url: `http://localhost:${port}`, name: p.name, root,
        dir: path.relative(path.dirname(root), dir) });
    }
  }
  return list.sort((a, b) => a.url.localeCompare(b.url, "en", { numeric: true })).slice(0, 12);
}
