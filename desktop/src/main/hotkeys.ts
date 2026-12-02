// Phím tắt toàn cục: ⌥Space mở nhập nhanh, ⌥⌘P tạm dừng / tiếp tục. App khác đã giữ phím thì báo để người dùng đổi ở
// Cài đặt.
import { globalShortcut } from "electron";

export type HotkeyResult = { quick: boolean; pause: boolean };

export class Hotkeys {
  private keys: { quick: string; pause: string } | null = null;

  apply(keys: { quick: string; pause: string }, on: { quick(): void; pause(): void }): HotkeyResult {
    this.clear();
    this.keys = { ...keys };
    const reg = (accel: string, fn: () => void): boolean => {
      try {
        return globalShortcut.register(accel, fn);
      } catch (e) {
        console.warn(`[hotkeys] phím ${accel} không hợp lệ:`, e);
        return false;
      }
    };
    return { quick: reg(keys.quick, on.quick), pause: reg(keys.pause, on.pause) };
  }

  clear(): void {
    if (!this.keys) return;
    for (const k of [this.keys.quick, this.keys.pause]) {
      if (globalShortcut.isRegistered(k)) globalShortcut.unregister(k);
    }
    this.keys = null;
  }
}
