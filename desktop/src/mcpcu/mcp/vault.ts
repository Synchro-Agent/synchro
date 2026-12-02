// Kho bí mật cho máy chủ MCP (giá trị user_config "sensitive", khóa API trong tệp cấu hình người dùng nhập vào).
// Mã hóa bằng Electron safeStorage: khóa nằm trong Keychain ("Synchro Safe Storage"). Giá trị rõ chỉ đi vào biến môi
// trường của đúng tiến trình máy chủ MCP đó; không vào IPC, không vào nhật ký (quy tắc R10).
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface SecretBox {
  get(name: string): string | null;
  set(name: string, value: string): void;
  remove(name: string): void;
  names(): string[];
}

export type Cipher = {
  isEncryptionAvailable(): boolean;
  encryptString(s: string): Buffer;
  decryptString(b: Buffer): string;
};

export class FileVault implements SecretBox {
  private cache: Record<string, string> | null = null;
  private broken = false;

  constructor(
    private readonly file: string,
    private readonly cipher: Cipher,
    private readonly log: (m: string) => void,
  ) {}

  private load(): Record<string, string> {
    if (this.cache) return this.cache;
    let blob: Buffer;
    try {
      blob = readFileSync(this.file);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") this.log(`không đọc được kho bí mật: ${(e as Error).message}`);
      this.cache = {};
      return this.cache;
    }
    try {
      this.cache = JSON.parse(this.cipher.decryptString(blob)) as Record<string, string>;
    } catch (e) {
      // Không giải mã được (Keychain đổi, tệp hỏng): không đoán, coi như kho trống và báo trong nhật ký (không kèm
      // giá trị).
      this.log(`kho bí mật không giải mã được: ${(e as Error).message}`);
      this.cache = {};
      this.broken = true;
    }
    return this.cache;
  }

  private save(next: Record<string, string>): void {
    if (!this.cipher.isEncryptionAvailable()) {
      throw new Error("macOS chưa cho Synchro dùng Keychain để mã hóa; chưa lưu được bí mật.");
    }
    mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, this.cipher.encryptString(JSON.stringify(next)), { mode: 0o600 });
    renameSync(tmp, this.file);
    this.cache = next;
  }

  get(name: string): string | null {
    return this.load()[name] ?? null;
  }

  set(name: string, value: string): void {
    this.save({ ...this.load(), [name]: value });
  }

  remove(name: string): void {
    const next = { ...this.load() };
    delete next[name];
    this.save(next);
  }

  names(): string[] {
    return Object.keys(this.load());
  }

  /** Tệp có (nếu có) đọc và giải mã được không; Keychain đang khóa thì không. */
  readable(): boolean {
    this.load();
    return !this.broken;
  }
}

/** Tên biến môi trường có dáng bí mật (khóa API, mật khẩu, token): khi nhập cấu hình thì chuyển giá trị vào kho. */
export function looksSecret(envName: string): boolean {
  return /(key|token|secret|password|passwd|pass|auth|credential|cookie|session|private)/i.test(envName);
}

/**
 * Chuyển một lần bí mật từ kho riêng của mcpcu (bản chạy trước khi cầu nối có kho chung) sang kho chung, rồi xóa tệp
 * kho riêng. Tên đã có trong kho chung thì giữ giá trị của kho chung. Lỗi giữa chừng thì giữ tệp để lần sau làm lại.
 */
export function migrateVault(from: FileVault, to: SecretBox, file: string, log: (m: string) => void): number {
  if (!existsSync(file)) return 0;
  if (!from.readable()) {
    log("kho bí mật riêng của MCP chưa giải mã được (Keychain khóa?); giữ tệp, chuyển sau");
    return 0;
  }
  let moved = 0;
  try {
    for (const name of from.names()) {
      const v = from.get(name);
      if (v === null || to.get(name) !== null) continue;
      to.set(name, v);
      moved++;
    }
  } catch (e) {
    log(`chưa chuyển được bí mật MCP sang kho chung (${(e as Error).message}); thử lại lần mở app sau`);
    return moved;
  }
  rmSync(file, { force: true });
  log(`đã chuyển ${moved} bí mật MCP sang kho chung và xóa kho riêng`);
  return moved;
}
