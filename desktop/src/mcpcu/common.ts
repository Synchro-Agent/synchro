// Mảnh dùng chung của mcpcu: dựng PermSpec, đọc tham số đầu vào của model, lưu tệp JSON nhỏ an toàn.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PermSpec, PermTarget, RiskClass } from "../contracts";

export function perm(
  cls: RiskClass,
  target: PermTarget,
  key: string,
  title: string,
  detail: string,
  o: { session?: boolean; always?: boolean; blocked?: string } = {},
): PermSpec {
  const spec: PermSpec = {
    cls,
    target,
    key,
    title,
    detail: detail.length > 4000 ? detail.slice(0, 4000) + "…" : detail,
    session: o.session ?? true,
    always: o.always ?? true,
  };
  if (o.blocked) spec.blocked = o.blocked;
  return spec;
}

export const NONE: PermTarget = { kind: "none", id: "", label: "" };

/** Lỗi đầu vào: registry trả cho model bằng lời, kèm cách sửa. */
export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

export function str(input: Record<string, unknown>, k: string, max = 10_000): string | undefined {
  const v = input[k];
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string") throw new InputError(`Tham số ${k} phải là chuỗi.`);
  if (v.length > max) throw new InputError(`Tham số ${k} dài quá ${max} ký tự.`);
  return v;
}

export function reqStr(input: Record<string, unknown>, k: string, max = 10_000): string {
  const v = str(input, k, max);
  if (v === undefined) throw new InputError(`Thiếu tham số ${k}.`);
  return v;
}

export function num(input: Record<string, unknown>, k: string): number | undefined {
  const v = input[k];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v)) throw new InputError(`Tham số ${k} phải là số.`);
  return v;
}

export function reqNum(input: Record<string, unknown>, k: string): number {
  const v = num(input, k);
  if (v === undefined) throw new InputError(`Thiếu tham số ${k}.`);
  return v;
}

export function oneOf<T extends string>(input: Record<string, unknown>, k: string, allowed: readonly T[]): T {
  const v = reqStr(input, k, 64);
  if (!(allowed as readonly string[]).includes(v)) {
    throw new InputError(`Tham số ${k} phải là một trong: ${allowed.join(", ")}.`);
  }
  return v as T;
}

export function cut(s: string, max: number): string {
  if (s.length <= max) return s;
  const head = Math.floor(max * 0.7);
  return `${s.slice(0, head)}\n…[bỏ ${s.length - max} ký tự]…\n${s.slice(s.length - (max - head))}`;
}

/** Đọc JSON; tệp hỏng hay chưa có thì trả về giá trị mặc định và ghi lý do vào nhật ký. */
export function readJson<T>(file: string, fallback: T, log: (m: string) => void): T {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") log(`không đọc được ${file}: ${(e as Error).message}`);
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch (e) {
    log(`${file} không phải JSON hợp lệ (${(e as Error).message}); dùng mặc định`);
    return fallback;
  }
}

/** Ghi JSON qua tệp tạm rồi đổi tên, để tắt app giữa chừng không để lại tệp dở. */
export function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(tmp, file);
}

// Ký tệp cấu hình bằng HMAC với khóa nằm trong kho bí mật (Keychain): lệnh shell đã được duyệt hay một máy chủ MCP chạy
// dưới tên người dùng sửa được apps.json, servers.json, nhưng không có khóa để ký lại, nên bản sửa bị bỏ qua.
export interface Signer {
  sign(body: string): string;
  verify(body: string, sig: string): boolean;
}

type KeyStore = { get(name: string): string | null; set(name: string, value: string): void };

export function vaultSigner(vault: KeyStore, name = "mcpcu:sign-key"): Signer {
  const key = (create: boolean): Buffer | null => {
    const have = vault.get(name);
    if (have) return Buffer.from(have, "base64");
    if (!create) return null;
    const fresh = randomBytes(32);
    vault.set(name, fresh.toString("base64"));
    return fresh;
  };
  const mac = (k: Buffer, body: string) => createHmac("sha256", k).update(body).digest("base64url");
  return {
    sign: (body) => mac(key(true)!, body),
    verify: (body, sig) => {
      let k: Buffer | null;
      try {
        k = key(false);
      } catch (e) {
        // Kho chưa mở được (Keychain khóa): không kiểm được thì không tin, như chữ ký sai.
        process.stderr.write(`mcpcu: chưa đọc được khóa ký (${(e as Error).message})\n`);
        return false;
      }
      if (!k) return false;
      const want = Buffer.from(mac(k, body));
      const got = Buffer.from(String(sig));
      return want.length === got.length && timingSafeEqual(want, got);
    },
  };
}

export type SignedRead<T> = { value: T; tampered: boolean; raw: unknown };

/** Đọc tệp đã ký. Chưa có tệp: giá trị mặc định. Sai chữ ký, sai dạng, không có khóa: tampered = true, kèm nội dung
 * chưa tin được (raw) để bên gọi chỉ lấy phần làm mọi thứ chặt hơn. */
export function readSigned<T>(file: string, fallback: T, signer: Signer, log: (m: string) => void): SignedRead<T> {
  const o = readJson<{ body?: unknown; sig?: unknown } | null>(file, null, log);
  if (o === null) return { value: fallback, tampered: false, raw: null };
  let raw: unknown = o;
  try {
    if (typeof o.body !== "string" || typeof o.sig !== "string") throw new Error("thiếu chữ ký");
    raw = JSON.parse(o.body);
    if (!signer.verify(o.body, o.sig)) throw new Error("chữ ký sai");
    return { value: raw as T, tampered: false, raw };
  } catch (e) {
    log(`${file} bị sửa ngoài Synchro hoặc không kiểm được chữ ký (${(e as Error).message}); bỏ qua nội dung`);
    return { value: fallback, tampered: true, raw };
  }
}

export function writeSigned(file: string, value: unknown, signer: Signer): void {
  const body = JSON.stringify(value);
  writeJson(file, { body, sig: signer.sign(body) });
}
