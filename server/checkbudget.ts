// Ngân sách thời gian cho bước tự kiểm hiển thị của một lượt (check_artifact): chỉ tính số giây máy thật sự dựng và đo,
// không tính lúc model đọc kết quả hay viết bản sửa. Trước đây đồng hồ chạy từ lần kiểm đầu: bộ slide 24 trang kiểm xong
// lần một, model sửa mất bốn phút, lần kiểm bản sửa bị từ chối và model tự viết script mở trình duyệt, chậm hơn nhiều.
// Số vòng kiểm - sửa đã có trần riêng (artcheck.ts MAX_CHECK_ROUNDS), số lần xem to cũng vậy.
import "server-only";

export const SELF_CHECK_MS = 120_000;
export const SELF_CHECK_SPENT = `Đã dùng hết ${SELF_CHECK_MS / 60_000} phút tự kiểm hiển thị của lượt này nên không`
  + " kiểm tra thêm. check_artifact đã đo và chụp mọi slide; cần xem to thì gọi lại với slides. Không tự viết script mở"
  + " trình duyệt để kiểm artifact. Giao bản hiện tại cho người dùng; lỗi đã thấy mà chưa sửa được thì nói rõ là lỗi gì.";
// Lần Synchro tự đo bộ slide trước khi giao (artcheck.ts autoDeckCheck) có phần riêng, ngoài ngân sách của model:
// model dùng hết 2 phút để kiểm rồi sửa thì bản sửa cuối cùng vẫn phải được đo tràn khung trước khi tới người dùng.
export const AUTO_CHECK_MS = 60_000;
const used = new WeakMap<object, number>();

/** Số ms đã dùng để tự kiểm trong lượt; 0 khi lượt chưa tự kiểm lần nào. */
export const checkSpent = (turn: object) => used.get(turn) ?? 0;

/** Chạy một lần tự kiểm trong phần ngân sách còn lại của lượt `turn`. Hết ngân sách trước khi chạy, hoặc chạy quá phần
 *  còn lại (tín hiệu hủy truyền vào f: thôi chờ), thì trả null; người dùng bấm Dừng (signal) thì trả đúng kết quả của
 *  f. */
export async function withinCheckBudget<T>(
  turn: object,
  signal: AbortSignal | undefined,
  f: (s: AbortSignal) => Promise<T>,
  budget = SELF_CHECK_MS,
): Promise<T | null> {
  const left = budget - checkSpent(turn);
  // Còn dưới một phần trăm thì coi như hết: không đủ để dựng gì.
  if (left < budget / 100) return null;
  const cap = AbortSignal.timeout(left), t0 = Date.now();
  try {
    const r = await f(signal ? AbortSignal.any([signal, cap]) : cap);
    return cap.aborted && !signal?.aborted ? null : r;
  } finally {
    used.set(turn, checkSpent(turn) + Date.now() - t0);
  }
}

// Khóa riêng cho lần tự đo trước khi giao của mỗi lượt (không dùng chung khóa lượt với check_artifact của model).
const autoKeys = new WeakMap<object, object>();
/** Lần Synchro tự đo bộ slide trước khi giao: phần ngân sách riêng AUTO_CHECK_MS của lượt `turn`. */
export function withinAutoCheck<T>(turn: object, signal: AbortSignal | undefined, f: (s: AbortSignal) => Promise<T>) {
  let key = autoKeys.get(turn);
  if (!key) autoKeys.set(turn, (key = {}));
  return withinCheckBudget(key, signal, f, AUTO_CHECK_MS);
}
