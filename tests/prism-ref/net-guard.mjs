// Nạp trước (node --import) cho daemon / inject.js của upstream khi chạy làm tham chiếu: chỉ cho phép kết nối tới máy
// này. Daemon có dịch vụ cập nhật và proxy-fetch có thể gọi GitHub; lần chạy tham chiếu không được tải gì từ mạng,
// và cũng không được để kết quả phụ thuộc vào mạng. Mọi lần chặn được ghi ra stderr (vào log của tiến trình).
import http from "node:http";
import https from "node:https";
import net from "node:net";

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
