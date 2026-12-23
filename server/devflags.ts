// Cờ chỉ dành cho máy dev và bản giả lập (nới giới hạn tần suất, cho gọi địa chỉ nội bộ). Bật nhầm trên máy chủ thật là
// mở toang cửa dò mật khẩu và gọi vào hạ tầng bên trong, nên APP_URL là một trang công khai thì cờ không có tác dụng.
// Không xét NODE_ENV: bản giả lập dạng --fast và CI cũng chạy bản production.
import "server-only";

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.(localhost|test))$/i;
const warned = new Set<string>();

export function devFlag(name: string): boolean {
  if (process.env[name] !== "1") return false;
  const url = process.env.APP_URL;
  if (!url) return true;
  let host = "";
  try { host = new URL(url).hostname; } catch { /* APP_URL hỏng: coi như trang công khai, cờ không có tác dụng */ }
  if (LOCAL.test(host)) return true;
  if (!warned.has(name)) {
    warned.add(name);
    console.error(`[config] bỏ qua ${name}=1: cờ này chỉ dùng trên máy dev, APP_URL đang là ${url}`);
  }
  return false;
}
