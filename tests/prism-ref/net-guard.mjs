// Nạp trước (node --import) cho daemon / inject.js của upstream khi chạy làm tham chiếu: chỉ cho phép kết nối tới máy
// này. Daemon có dịch vụ cập nhật và proxy-fetch có thể gọi GitHub; lần chạy tham chiếu không được tải gì từ mạng,
// và cũng không được để kết quả phụ thuộc vào mạng. Mọi lần chặn được ghi ra stderr (vào log của tiến trình).
//
// Bảng tiến trình cũng rỗng như máy chủ của Levitate (server/prismdaemon.mjs): ps / lsof / tasklist / netstat trả bảng
// rỗng, /proc không liệt kê tiến trình. Máy này có thể đang chạy ứng dụng chủ nhà thật của chủ dự án; phần tìm máy
// chủ ngôn ngữ của upstream (discovery.mjs) không được thấy tiến trình đó, càng không được nối tới nó qua cổng loopback.
// Nhờ vậy daemon tham chiếu đọc dịch vụ hội thoại trên trang replica (renderer-proxy), đúng nhánh daemon của Levitate đi.
import cp from "node:child_process";
import fsp from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";

const LOCAL = /^(?:127\.\d+\.\d+\.\d+|localhost|\[?::1\]?|0\.0\.0\.0)$/i;
const blocked = (host, via) => {
  const h = String(host ?? "").replace(/:\d+$/, "");
  if (!h || LOCAL.test(h)) return false;
  console.error(`[net-guard] chặn ${via} tới ${h}`);
  return true;
};
const hostOf = (input) => {
  try { return new URL(typeof input === "string" ? input : input.url ?? input.href).hostname; }
  catch (e) { console.error("[net-guard] không đọc được địa chỉ, coi như ngoài máy:", e?.message); return "?"; }
};

const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => blocked(hostOf(input), "fetch")
  ? Promise.reject(new TypeError("net-guard: mạng ngoài bị chặn trong lần chạy tham chiếu"))
  : realFetch(input, init);

for (const [mod, name] of [[http, "http"], [https, "https"]]) {
  for (const fn of ["request", "get"]) {
    const real = mod[fn];
    mod[fn] = function guarded(...args) {
      const a = args[0];
      const host = typeof a === "string" || a instanceof URL ? hostOf(a) : (a?.hostname ?? a?.host);
      if (blocked(host, `${name}.${fn}`)) throw new Error("net-guard: mạng ngoài bị chặn trong lần chạy tham chiếu");
      return real.apply(this, args);
    };
  }
}

const realConnect = net.connect;
net.connect = net.createConnection = function guardedConnect(...args) {
  const a = args[0];
  // Dạng { path } là socket cục bộ (IPC), dạng (port, host) không có host là localhost.
  const host = typeof a === "object" && a ? (a.host ?? "localhost") : (args[1] ?? "localhost");
  if (blocked(host, "net.connect")) throw new Error("net-guard: mạng ngoài bị chặn trong lần chạy tham chiếu");
  return realConnect.apply(this, args);
};

const LISTING = new Set(["ps", "lsof", "tasklist", "tasklist.exe", "netstat", "netstat.exe"]);
for (const k of ["exec", "execFile"]) {
  const real = cp[k];
  const isListing = (cmd) => LISTING.has(path.basename(String(k === "exec"
    ? String(cmd).trim().split(/\s+/)[0] : cmd)));
  const guarded = function guardedExec(cmd, ...rest) {
    if (!isListing(cmd)) return real.call(this, cmd, ...rest);
    console.error(`[net-guard] bảng tiến trình rỗng cho ${k} ${cmd}`);
    const cb = rest.find((a) => typeof a === "function");
    process.nextTick(() => cb?.(null, "", ""));
    return undefined;
  };
  guarded[promisify.custom] = (cmd, ...rest) => (isListing(cmd)
    ? Promise.resolve({ stdout: "", stderr: "" }) : real[promisify.custom](cmd, ...rest));
  cp[k] = guarded;
}
const realReaddir = fsp.readdir;
fsp.readdir = (p, ...rest) => (path.resolve(String(p)) === "/proc" ? Promise.resolve([]) : realReaddir(p, ...rest));
syncBuiltinESMExports();
