// LocalGesture: bằng chứng một thao tác thật của người dùng trên máy (bấm khay, menu gốc, phím tắt toàn cục, nút trong
// hộp thoại gốc của macOS). Bỏ tạm dừng chỉ nhận đối tượng do đây tạo; trang web tự nó chỉ tạm dừng được, muốn tiếp tục
// thì phải qua hộp thoại gốc mà trang không bấm thay được.
import type { LocalGesture } from "../contracts";

const MINTED = new WeakSet<object>();
export type GestureSource = "tray" | "hotkey" | "menu" | "dialog";

export function mintGesture(_from: GestureSource): LocalGesture {
  const g: LocalGesture = Object.freeze({ brand: "gesture" as const, at: Date.now() });
  MINTED.add(g);
  return g;
}

/** Cho agent kiểm lúc chạy: đối tượng do shell tạo và mới tạo (trong 10 giây), không phải giả bằng { brand }. */
export function isGesture(g: unknown, now = Date.now()): g is LocalGesture {
  return typeof g === "object" && g !== null && MINTED.has(g) && now - (g as LocalGesture).at < 10_000;
}
