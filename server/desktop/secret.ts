// Khóa ký callKey của Synchro Desktop. Đọc lười theo từng lần gọi: process.env trước, không có thì đọc DESKTOP_SECRET=
// trong <cwd>/.env.production. Lý do: Next chỉ nạp .env.production lúc khởi động, nên khóa được thêm sau khi tiến
// trình đã bật (deploy cũ) làm /api/health báo desktop:false tới lần deploy sau. Thấy rồi thì giữ; chưa thấy thì đọc
// lại tối đa 30 giây một lần để không đọc đĩa ở mỗi yêu cầu.
import "server-only";
import fs from "node:fs";
import path from "node:path";

const RECHECK_MS = 30_000;
let found = "";
let checkedAt = 0;

function fromFile(): string {
  const file = path.join(process.cwd(), ".env.production");
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    // Không có tệp (máy phát triển, CI) là bình thường; lỗi khác (quyền đọc) thì ghi lại để vận hành thấy.
    if ((e as NodeJS.ErrnoException).code !== "ENOENT")
      console.warn("[desktop] không đọc được .env.production:", (e as Error).message);
    return "";
  }
  const m = /^DESKTOP_SECRET=(.*)$/m.exec(text);
  return m ? m[1].trim().replace(/^(["'])(.*)\1$/, "$2") : "";
}

export function desktopSecret(): string {
  const env = process.env.DESKTOP_SECRET ?? "";
  if (env) return env;
  if (found) return found;
  const now = Date.now();
  if (now - checkedAt < RECHECK_MS) return "";
  checkedAt = now;
  found = fromFile();
  return found;
}
