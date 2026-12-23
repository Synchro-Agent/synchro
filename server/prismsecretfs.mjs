// SPDX-License-Identifier: GPL-3.0-only
// Ổ đĩa mã hóa của tiến trình daemon Prism, chỉ cho các tệp cài đặt có thể chứa khóa nhà cung cấp AI.
//
// Trên PC, Prism ghi khóa của người dùng vào tệp JSON trong thư mục nhà của họ (quyền 600). Ở đây thư mục đó nằm trên
// máy chủ Synchro và đi theo bản sao lưu, nên nội dung phải được mã hóa như mọi khóa khác Synchro giữ: AES-256-GCM
// với khóa riêng của từng tài khoản (server/codeprism.ts dẫn xuất từ khóa gốc của máy chủ và gửi qua IPC, không qua
// biến môi trường). Mã upstream vẫn đọc ghi JSON như thường; chỉ byte nằm trên đĩa khác đi, như ổ đĩa mã hóa của một
// máy. Tên tệp tạm và bản dở dang mà upstream ghi cạnh tệp thật cũng được nhận ra, nên không có lúc nào khóa nằm trần.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Các tệp của upstream có thể mang khóa API hay mật khẩu proxy (tên cố định trong mã upstream). */
export const SECRET_FILES = ["llm-profiles.json", "obsidian-prism-thought.json", "obsidian-prism-suggester.json",
  "obsidian-prism-prompt-enhancer.json", "obsidian-prism-proxy.json"];
const MAGIC = "synchro-sealed:v1:";

/** Tệp này (hay tệp tạm upstream ghi cho nó) phải được mã hóa. Tệp khóa tiến trình (.lock) chỉ chứa số pid. */
export function isSecretPath(p) {
  if (typeof p !== "string" && !(p instanceof URL)) return false;
  const base = path.basename(String(p));
  return !base.includes(".lock") && SECRET_FILES.some((f) => base.includes(f));
}

/** Hàm mã hóa / giải mã nội dung với khóa 32 byte của tài khoản. */
export function sealer(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("khóa mã hóa cài đặt AI phải dài 32 byte");
  const seal = (data) => {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([c.update(Buffer.isBuffer(data) ? data : Buffer.from(String(data), "utf8")), c.final()]);
    return MAGIC + Buffer.concat([iv, c.getAuthTag(), body]).toString("base64") + "\n";
  };
  const open = (raw, name) => {
    const text = raw.toString("utf8");
    // Tệp có từ trước khi mã hóa: đọc như cũ, lần ghi tới sẽ mã hóa.
    if (!text.startsWith(MAGIC)) return raw;
    try {
      const b = Buffer.from(text.slice(MAGIC.length).trim(), "base64");
      const d = crypto.createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]);
    } catch (e) {
      // Khóa gốc của máy chủ đã đổi hoặc tệp hỏng: khóa cũ không lấy lại được. Trả tệp rỗng thì upstream coi như cấu
      // hình hỏng và cho người dùng nhập lại, thay vì chặn cả thẻ AI.
      process.stderr.write(`[prism-daemon] không giải mã được ${name}: ${e?.message ?? e}\n`);
      return Buffer.alloc(0);
    }
  };
  return { seal, open };
}

/** Đặt lớp mã hóa lên node:fs của tiến trình này (gọi một lần, trước khi nạp mã upstream). */
export function installSecretFs(key) {
  const { seal, open } = sealer(key);
  const enc = (o) => (typeof o === "string" ? o : o?.encoding) ?? null;
  const out = (buf, o) => (enc(o) ? buf.toString(enc(o)) : buf);
  const raw = (o) => (o && typeof o === "object" ? { ...o, encoding: null } : null);
  // Upstream ghi theo hai lối: theo đường dẫn, hoặc mở tệp tạm rồi ghi qua số hiệu tệp / FileHandle.
  const fds = new Set();
  const { readFileSync, writeFileSync, openSync, closeSync } = fs;
  fs.readFileSync = (p, o) => (isSecretPath(p) ? out(open(readFileSync(p, raw(o)), path.basename(String(p))), o)
    : readFileSync(p, o));
  fs.writeFileSync = (p, data, o) => writeFileSync(p, isSecretPath(p) || fds.has(p) ? seal(data) : data, o);
  fs.openSync = (p, ...rest) => {
    const fd = openSync(p, ...rest);
    if (isSecretPath(p)) fds.add(fd);
    return fd;
  };
  fs.closeSync = (fd) => { fds.delete(fd); return closeSync(fd); };
  const { readFile, writeFile, open: openFile } = fs.promises;
  fs.promises.readFile = async (p, o) => (isSecretPath(p)
    ? out(open(await readFile(p, raw(o)), path.basename(String(p))), o) : readFile(p, o));
  fs.promises.writeFile = (p, data, o) => writeFile(p, isSecretPath(p) ? seal(data) : data, o);
  fs.promises.open = async (p, ...rest) => {
    const fh = await openFile(p, ...rest);
    if (isSecretPath(p)) {
      const write = fh.writeFile.bind(fh);
      fh.writeFile = (data, o) => write(seal(data), o);
    }
    return fh;
  };
}
