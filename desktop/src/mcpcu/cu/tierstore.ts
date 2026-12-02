// Lựa chọn của người dùng về mức ứng dụng (mở khóa, tự chặn thêm), lưu ở <userData>/mcpcu/apps.json, có chữ ký HMAC.
// Mở khóa chỉ đi qua unblock(), và ipc.ts chỉ gọi nó sau hộp xác nhận gốc của macOS. Tệp bị sửa ngoài Synchro thì danh
// sách mở khóa bị bỏ, danh sách tự chặn vẫn giữ (chỉ làm mọi thứ chặt hơn).
import { readSigned, writeSigned, type Signer } from "../common";
import { sanitizeOverrides, tierOf, type AppRef, type TierInfo, type TierOverrides } from "./tiers";

export class TierStore {
  private o: TierOverrides;
  private listeners = new Set<() => void>();
  readonly tampered: boolean;

  constructor(
    private readonly file: string,
    private readonly log: (m: string) => void,
    private readonly signer: Signer,
  ) {
    const r = readSigned<unknown>(file, {}, signer, log);
    this.tampered = r.tampered;
    if (r.tampered) {
      const raw = (r.raw && typeof r.raw === "object" ? r.raw : {}) as { blocked?: unknown };
      this.o = sanitizeOverrides({ unblocked: [], blocked: raw.blocked });
    } else this.o = sanitizeOverrides(r.value);
  }

  get(): TierOverrides {
    return { unblocked: [...this.o.unblocked], blocked: this.o.blocked.map((b) => ({ ...b })) };
  }

  info(app: AppRef): TierInfo {
    return tierOf(app, this.o);
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private save(next: TierOverrides): void {
    this.o = sanitizeOverrides(next);
    writeSigned(this.file, this.o, this.signer);
    for (const cb of this.listeners) cb();
  }

  /**
   * Mở khóa một app mức blocked. Kiểm theo cả tên lẫn bundle id, vì nhiều app ngân hàng, ví chỉ bị chặn theo tên.
   * App hard hay app không bị chặn sẵn: trả về false. Lưu theo bundle id; app người dùng tự chặn vẫn bị chặn tới khi
   * họ bỏ chặn ở danh sách của mình.
   */
  unblock(app: { bundleId: string; name?: string }): boolean {
    if (tierOf(app, { unblocked: [], blocked: [] }).tier !== "blocked") return false;
    this.save({ ...this.o, unblocked: [...new Set([...this.o.unblocked, app.bundleId.toLowerCase()])] });
    return true;
  }

  reblock(bundleId: string): void {
    const id = bundleId.toLowerCase();
    this.save({ ...this.o, unblocked: this.o.unblocked.filter((x) => x.toLowerCase() !== id) });
  }

  block(app: { bundleId?: string; name?: string }): void {
    if (!app.bundleId && !app.name) return;
    this.save({ ...this.o, blocked: [...this.o.blocked, app] });
  }

  unblockUser(app: { bundleId?: string; name?: string }): void {
    const same = (b: { bundleId?: string; name?: string }) =>
      (app.bundleId && b.bundleId?.toLowerCase() === app.bundleId.toLowerCase()) ||
      (app.name && b.name?.toLowerCase() === app.name.toLowerCase());
    this.save({ ...this.o, blocked: this.o.blocked.filter((b) => !same(b)) });
  }
}
