// Kho bí mật của máy (R10): khóa riêng Ed25519 của thiết bị, khóa ký policy.json, giá trị nhạy cảm của tiện ích MCP.
// Tệp vault.bin được mã hóa bằng safeStorage của Electron, khóa mã hóa nằm trong Keychain ("Synchro Safe Storage").
// API chỉ có trong tiến trình chính; không hàm nào trả giá trị cho IPC. redact() quét kết quả công cụ và nhật ký.
import fs from "node:fs";
import path from "node:path";

export interface Cipher {
  available(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(data: Buffer): string;
}

export class SecretsUnavailable extends Error {
  constructor() {
    super("Máy này chưa mở được Keychain nên Synchro không lưu bí mật. Mở khóa Keychain rồi thử lại.");
  }
}

// Mẫu bí mật hay gặp trong đầu ra lệnh và tệp: khóa riêng PEM, khóa API theo tiền tố của các nhà cung cấp, Bearer.
const PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\b(?:sk|rk|pk)-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bsxt_[A-Za-z0-9_-]{20,}\b/g,
  /(\bBearer\s+)[A-Za-z0-9._~+/-]{20,}=*/gi,
];
export const MASK = "[bí mật]";

export class Vault {
  private cache: Map<string, string> | null = null;
  constructor(
    private file: string,
    private cipher: Cipher,
  ) {}

  available() {
    return this.cipher.available();
  }
  private load(): Map<string, string> {
    if (this.cache) return this.cache;
    if (!this.cipher.available()) throw new SecretsUnavailable();
    let m = new Map<string, string>();
    try {
      const raw = fs.readFileSync(this.file);
      m = new Map(Object.entries(JSON.parse(this.cipher.decrypt(raw)) as Record<string, string>));
    } catch (e) {
      // Chưa có tệp là bình thường lần đầu. Tệp hỏng hay khóa Keychain đổi thì không đọc được: báo trong nhật ký,
      // coi như kho trống (thiết bị phải ghép nối lại) thay vì làm sập app.
      if ((e as NodeJS.ErrnoException).code !== "ENOENT")
        console.error("[secrets] không đọc được vault.bin:", (e as Error).message);
    }
    this.cache = m;
    return m;
  }
  private save(m: Map<string, string>) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, this.cipher.encrypt(JSON.stringify(Object.fromEntries(m))), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
  get(name: string): string | null {
    return this.load().get(name) ?? null;
  }
  set(name: string, value: string) {
    const m = this.load();
    m.set(name, value);
    this.save(m);
  }
  remove(name: string) {
    const m = this.load();
    if (m.delete(name)) this.save(m);
  }
  /** Chỉ tên: trang cài đặt hiện "••••" và nút Thay, không bao giờ thấy giá trị. */
  names(): string[] {
    return [...this.load().keys()].sort();
  }
  /** Che mọi giá trị đang có trong kho (dài từ 8 ký tự) và các mẫu bí mật phổ biến. */
  redact(text: string): string {
    let out = text;
    let vals: string[] = [];
    try {
      vals = [...this.load().values()];
    } catch (e) {
      // Kho không mở được thì không có giá trị nào để che theo tên; mẫu chung bên dưới vẫn chạy.
      if (!(e instanceof SecretsUnavailable)) throw e;
    }
    for (const v of vals.flatMap(valueForms)) if (v.length >= 8) out = out.split(v).join(MASK);
    return redactPatterns(out);
  }
}

// Khóa PEM nhiều dòng còn xuất hiện ở dạng một dòng (thân base64) trong đầu ra: che cả thân.
function valueForms(v: string): string[] {
  const forms = [v];
  const body = /-----BEGIN [^-]+-----([\s\S]+?)-----END/.exec(v)?.[1]?.replace(/\s+/g, "");
  if (body) forms.push(body);
  return forms;
}

export function redactPatterns(text: string): string {
  let out = text;
  for (const re of PATTERNS)
    out = out.replace(re, (m, pre) => (typeof pre === "string" && /bearer/i.test(pre) ? `${pre}${MASK}` : MASK));
  return out;
}
