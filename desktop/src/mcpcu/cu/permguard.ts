// Quyền macOS (Ghi màn hình, Trợ năng, Tự động hóa) không có thẻ hay trang cấp quyền nào: lần đầu Synchro cần, chính
// macOS hỏi bằng hộp thoại của hệ thống (CGRequestScreenCaptureAccess, AXIsProcessTrustedWithOptions có prompt, hộp
// đồng ý Apple Events). Người dùng đã từ chối trước đó thì lỗi mang `perm`, để câu trả lời trong chat có đúng một dòng
// ngắn với nút "Mở Cài đặt" tới đúng trang Quyền riêng tư.
import path from "node:path";
import { readJson, writeJson } from "../common";
import { type CallOpts, type DeskPermRef, HelperError, type HelperApi, type HelperEvent } from "./helper";

const KIND: Record<string, DeskPermRef["kind"]> = {
  no_screen_permission: "screen",
  no_ax_permission: "ax",
  no_automation_permission: "automation",
};
const NAME: Record<DeskPermRef["kind"], string> = {
  screen: "Ghi màn hình",
  ax: "Trợ năng",
  automation: "Tự động hóa",
};

export const SETTINGS_URL: Record<DeskPermRef["kind"], string> = {
  screen: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
  ax: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
  automation: "x-apple.systempreferences:com.apple.preference.security?Privacy_Automation",
};
export const isPermKind = (k: unknown): k is DeskPermRef["kind"] => typeof k === "string" && k in SETTINGS_URL;

/** Lỗi thiếu quyền mà người dùng đã từ chối: lời cho model, kèm perm cho dòng "Mở Cài đặt" trong chat. */
export function deniedError(code: string, kind: DeskPermRef["kind"], app?: string): HelperError {
  const what = kind === "automation" && app ? `${NAME[kind]} với ${app}` : NAME[kind];
  const e = new HelperError(
    code,
    `macOS chưa cho Synchro quyền ${what}. Người dùng bấm "Mở Cài đặt" ngay trong câu trả lời, bật Synchro, ` +
      "rồi nhờ Synchro thử lại.",
  );
  e.perm = app ? { kind, app } : { kind };
  return e;
}

/** Gắn tên ứng dụng vào lỗi Tự động hóa (permguard không biết script nhắm app nào). */
export function withApp(e: unknown, app: string): unknown {
  if (e instanceof HelperError && e.perm?.kind === "automation") return deniedError(e.code, "automation", app);
  return e;
}

export class PermGuard implements HelperApi {
  private asked: Set<string>;

  constructor(
    private readonly inner: HelperApi,
    private readonly file: string,
    private readonly log: (m: string) => void,
  ) {
    this.asked = new Set(readJson<{ asked?: string[] }>(file, {}, log).asked ?? []);
  }

  static at(inner: HelperApi, dataDir: string, log: (m: string) => void): PermGuard {
    return new PermGuard(inner, path.join(dataDir, "mcpcu", "perms.json"), log);
  }

  /** Quyền macOS đã từng được hỏi (khung Màn hình chỉ nhắc khi người dùng đã từ chối). */
  askedKinds(): string[] {
    return [...this.asked];
  }

  async call<T = unknown>(method: string, params: Record<string, unknown> = {}, opts: CallOpts = {}): Promise<T> {
    try {
      return await this.inner.call<T>(method, params, opts);
    } catch (e) {
      const kind = e instanceof HelperError ? KIND[e.code] : undefined;
      if (!kind || !(e instanceof HelperError)) throw e;
      // Tự động hóa: macOS tự hiện hộp đồng ý ngay khi script gửi Apple Event đầu tiên; tới được đây là đã bị từ chối.
      if (kind !== "automation" && !this.asked.has(kind)) {
        this.asked.add(kind);
        try {
          writeJson(this.file, { asked: [...this.asked] });
        } catch (x) {
          this.log(`không lưu được quyền đã hỏi: ${(x as Error).message}`);
        }
        try {
          await this.inner.call("perms.request", { kind }, { timeoutMs: 10_000 });
        } catch (x) {
          this.log(`không mở được hộp hỏi quyền ${kind} của macOS: ${(x as Error).message}`);
        }
        throw new HelperError(
          e.code,
          `macOS vừa hỏi người dùng cho Synchro quyền ${NAME[kind]}. Nhờ người dùng bấm Cho phép (hay bật Synchro ` +
            "trong hộp thoại của macOS), rồi thử lại.",
        );
      }
      throw deniedError(e.code, kind);
    }
  }

  onEvent(cb: (e: HelperEvent) => void): () => void {
    return this.inner.onEvent(cb);
  }
  available(): boolean {
    return this.inner.available();
  }
  cancel(): void {
    this.inner.cancel();
  }
  pause(on: boolean): void {
    this.inner.pause(on);
  }
  stop(): void {
    this.inner.stop();
  }
}
