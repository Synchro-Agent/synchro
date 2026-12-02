// Nhật ký stderr của máy chủ MCP cục bộ trước khi đưa ra trang web (Connectors → Nâng cao): trang có thể bị XSS hay do
// máy chủ bị chiếm phục vụ, nên mọi thứ trông như khóa đều bị che. Ngoài giá trị đang có trong kho bí mật (đã che ở
// nơi gọi), máy chủ còn có thể in token nó tự lấy lúc chạy hay giá trị biến môi trường thường mà người dùng điền khóa.
import { MASK, redactPatterns } from "../../agent/secrets";

const EXTRA: RegExp[] = [
  // JWT (ba phần base64url, hai phần đầu bắt đầu bằng eyJ).
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{20,}\b/g,
  /\bntn_[A-Za-z0-9]{20,}\b/g,
  /\bsecret_[A-Za-z0-9]{20,}\b/g,
  // Chuỗi dài lẫn chữ và số (khóa API không có tiền tố quen): 32 ký tự trở lên, có ít nhất một chữ số và một chữ cái.
  /\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g,
];
// "token=…", "api_key: …", "Authorization: Basic …", "password": "…": giữ tên, che giá trị.
const KEYED = new RegExp(
  "((?:token|secret|password|passwd|api[_-]?key|access[_-]?key|authorization|cookie|session)[\"']?\\s*[:=]\\s*" +
    "[\"']?)(?:(?:basic|bearer|token)\\s+)?[^\\s\"',;]{4,}",
  "gi",
);

/** Che khóa trong chữ: mẫu khóa quen, cặp tên=giá trị nhạy cảm, và các giá trị cho trước (≥ 6 ký tự). */
export function redactLog(text: string, values: string[] = []): string {
  let out = values
    .filter((v) => v && v.length >= 6)
    .sort((a, b) => b.length - a.length)
    .reduce((t, v) => t.split(v).join(MASK), text);
  out = redactPatterns(out);
  for (const re of EXTRA) out = out.replace(re, MASK);
  return out.replace(KEYED, (_m, pre: string) => `${pre}${MASK}`);
}
