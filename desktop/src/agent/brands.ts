// Đối tượng có "dấu" chỉ mã gốc trong tiến trình chính tạo được: đường dẫn người dùng chọn trong hộp chọn của macOS
// (PickedPath) và thao tác thật của người dùng trên khay, menu gốc, phím tắt hay hộp thoại gốc (LocalGesture).
// Đối tượng JSON gửi qua IPC hay từ máy chủ, dù đúng các trường, không nằm trong WeakSet nên bị từ chối (R5, R9).
import type { LocalGesture, PickedPath } from "../contracts";

const picked = new WeakSet<object>();
const gestures = new WeakSet<object>();
// Thao tác cũ hơn chừng này không còn là "người dùng vừa bấm": tránh giữ một gesture để dùng lại về sau.
const GESTURE_TTL_MS = 10_000;

/** Chỉ pickers.ts gọi, ngay sau khi dialog.showOpenDialog trả về đường dẫn người dùng đã chọn. */
export function pickedPath(path: string): PickedPath {
  const p = Object.freeze({ path, brand: "picked" as const });
  picked.add(p);
  return p;
}
// Hộp chọn và nơi nhận thao tác của nhóm shell (desktop/src/main/pickers.ts, gesture.ts) có WeakSet riêng: tiến trình
// chính đăng ký hàm kiểm của chúng một lần lúc khởi động. Chỉ mã trong tiến trình chính gọi được hàm này, và lần đăng
// ký sau không thay được lần đầu, nên không gì "nới" được việc kiểm về sau.
let extraPicked: ((p: unknown) => boolean) | null = null;
let extraGesture: ((g: unknown) => boolean) | null = null;
export function trustMinters(o: { picked?: (p: unknown) => boolean; gesture?: (g: unknown) => boolean }) {
  if (o.picked && !extraPicked) extraPicked = o.picked;
  if (o.gesture && !extraGesture) extraGesture = o.gesture;
}

export const isPicked = (p: unknown): p is PickedPath =>
  !!p && typeof p === "object" && (picked.has(p) || extraPicked?.(p) === true);

/** Chỉ shell gọi, trong hàm xử lý click, phím hay nút hộp thoại gốc của người dùng. */
export function localGesture(): LocalGesture {
  const g = Object.freeze({ brand: "gesture" as const, at: Date.now() });
  gestures.add(g);
  return g;
}
export const isGesture = (g: unknown): g is LocalGesture =>
  !!g &&
  typeof g === "object" &&
  ((gestures.has(g) && Date.now() - (g as LocalGesture).at < GESTURE_TTL_MS) || extraGesture?.(g) === true);
