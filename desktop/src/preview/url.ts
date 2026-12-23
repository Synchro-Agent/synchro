// Địa chỉ mở được trong khung Xem trước. Trang chạy trên chính máy này (localhost) thì cả người dùng lẫn model đều mở
// được; trang ngoài chỉ người dùng tự mở, model không đi theo.
const LOCAL = /^(?:localhost|(?:[\w-]+\.)+localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i;

export const isLocal = (u: URL) => /^https?:$/.test(u.protocol) && LOCAL.test(u.hostname);

/** Địa chỉ web hợp lệ, hoặc null (file:, app:, javascript:, chuỗi hỏng…). */
export function webUrl(raw: string): URL | null {
  try {
    const u = new URL(raw);
    // 0.0.0.0 là cách máy chủ dev in ra "mọi địa chỉ": trình duyệt cần tên thật.
    if (u.hostname === "0.0.0.0" || u.hostname === "[::]") u.hostname = "localhost";
    return /^https?:$/.test(u.protocol) && u.hostname && !u.username && !u.password ? u : null;
  } catch {
    return null; // không phải địa chỉ: nơi gọi nói lại bằng lời
  }
}

/** Chữ người dùng gõ ở ô địa chỉ: "3000", "localhost:5173/a", "example.com", "https://…". */
export function typedUrl(raw: string): URL | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  if (/^:?\d{2,5}(?:\/|$)/.test(s)) return webUrl(`http://localhost:${s.replace(/^:/, "")}`);
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(s)) return webUrl(s);
  const u = webUrl(`http://${s}`);
  if (!u) return null;
  if (isLocal(u) || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(u.hostname)) return u;
  return u.hostname.includes(".") ? webUrl(`https://${s}`) : null;
}
