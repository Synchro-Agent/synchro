// SPDX-License-Identifier: GPL-3.0-only
// Mạng của tiến trình daemon Prism (server/prismdaemon.mjs).
//
// Trên PC, daemon dùng mạng của chính người dùng. Ở đây nó chạy trên máy chủ Synchro dùng chung, nên máy cấp mạng theo
// hai lớp, đều nằm dưới mã upstream (không đổi dòng nào của net-guard.mjs hay proxy-fetch.mjs):
//   1. Ai được gọi mạng: chỉ phần xử lý của các tính năng AI mà người dùng tự bật và tự nhập khóa (dịch suy nghĩ, gợi
//      ý câu nhắn, viết lại câu nhắn, hồ sơ AI của Dock). Phần khác (kiểm tra bản cập nhật, gói tải thêm, GitHub của
//      repo…) bị từ chối như hệ điều hành từ chối.
//   2. Đi được tới đâu: mọi ổ cắm mở ra đều qua một cửa (net.Socket.prototype.connect, kể cả TLS, HTTP và fetch). Địa
//      chỉ loopback / mạng nội bộ / siêu dữ liệu đám mây là của máy chủ Synchro, không phải của người dùng, nên "không
//      có ai nghe" (ECONNREFUSED). Upstream cho phép http://localhost để dùng mô hình chạy trên máy người dùng và chỉ
//      kiểm địa chỉ đích chứ không kiểm địa chỉ proxy người dùng nhập; cửa này phủ cả hai, và kiểm đúng địa chỉ DNS
//      trả về lúc nối. Phép thử địa chỉ là của chính upstream (isPrivateOrReservedIp, isBlockedSsrfHost).
// Máy chủ một người dùng có mô hình chạy tại chỗ (vd. Ollama) khai cổng ở SYNCHRO_PRISM_LOCAL_PORTS ("11434,1234").
import dns from "node:dns";
import net from "node:net";

/** Cổng loopback được mở, đọc từ biến cấu hình của máy chủ. */
export const localPorts = (v) => new Set(String(v ?? "").split(",").map((s) => Number(s.trim()))
  .filter((n) => Number.isInteger(n) && n > 0 && n < 65536));

const refusal = (host, port) => Object.assign(new Error(`connect ECONNREFUSED ${host}:${port}`),
  { code: "ECONNREFUSED", errno: -61, syscall: "connect", address: host, port });

/**
 * Đặt cửa mạng lên mọi ổ cắm của tiến trình.
 * guard: mô-đun net-guard.mjs của cây vendored. ports: cổng loopback được mở. onRefuse(đích): ghi nhận lần bị chặn.
 */
export function installNetGate({ guard, ports, onRefuse }) {
  const ok = (ip, port) => {
    if (guard.isExplicitLoopbackHost(ip)) return ports.has(port);
    return !guard.isBlockedSsrfHost(ip) && !guard.isPrivateOrReservedIp(ip);
  };
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    // Node gọi nội bộ bằng mảng đã chuẩn hóa [tùy chọn, hàm gọi lại]; mã ngoài gọi bằng tùy chọn hoặc (cổng, máy).
    const a = args[0];
    const o = Array.isArray(a) ? a[0] : a && typeof a === "object" ? a
      : { port: a, ...(typeof args[1] === "string" ? { host: args[1] } : {}) };
    const port = Number(o.port), host = String(o.host ?? "localhost").replace(/^\[|\]$/g, "");
    const refuse = (where) => {
      onRefuse?.(`${where}:${port}`);
      return refusal(where, port);
    };
    if (o.path || o.fd !== undefined || !Number.isInteger(port)) {
      process.nextTick(() => this.destroy(refuse(o.path ? "ổ cắm cục bộ" : host)));
      return this;
    }
    if (net.isIP(host)) {
      if (ok(host, port)) return connect.apply(this, args);
      process.nextTick(() => this.destroy(refuse(host)));
      return this;
    }
    // Tên máy: kiểm đúng địa chỉ sẽ nối (DNS trả lời khác giữa lần kiểm của upstream và lần nối cũng không lọt).
    const lookup = o.lookup ?? dns.lookup;
    const checked = (name, opts, cb) => lookup(name, opts, (err, address, family) => {
      if (err) return cb(err, address, family);
      const list = Array.isArray(address) ? address : [{ address, family }];
      const bad = list.find((x) => !ok(x.address, port));
      if (bad) return cb(refuse(bad.address));
      return cb(null, address, family);
    });
    if (a === o || Array.isArray(a)) { o.lookup = checked; return connect.apply(this, args); }
    return connect.call(this, { ...o, lookup: checked }, args.find((x) => typeof x === "function"));
  };
}
