// Lựa chọn hiển thị và giọng đọc theo tài khoản (bảng user_prefs). Bản đổi sau cùng thắng, tính theo lúc người dùng bấm
// chứ không theo lúc tin tới nơi: một máy mất mạng cả ngày rồi gửi lên không được đè lựa chọn mới hơn ở máy khác.
import "server-only";
import { isPrefKey, prefOk, type PrefSnap, type PrefWrite } from "../shared/accountprefs";
import { AuthError, db } from "./authstore";

export function readPrefs(uid: string): PrefSnap {
  const rows = db().prepare("SELECT key, value FROM user_prefs WHERE user_id = ?").all(uid) as
    { key: string; value: string }[];
  const items: PrefSnap["items"] = {};
  const read = (k: string, v: string): unknown => {
    try { return JSON.parse(v); } catch (e) {
      // Một dòng hỏng chỉ mất đúng lựa chọn đó (chọn lại là ghi đè), không được làm hỏng cả trang.
      console.error(`[prefs] dòng ${k} của ${uid} không đọc được:`, (e as Error).message);
      return undefined;
    }
  };
  // Dòng của một bản khác (khóa đã bỏ, giá trị bản này không hiểu) thì để yên trong bảng, không đưa cho trình duyệt.
  for (const r of rows) {
    if (!isPrefKey(r.key)) continue;
    const v = read(r.key, r.value);
    if (prefOk(r.key, v)) items[r.key] = v;
  }
  return { uid, t: Date.now(), items };
}

const badWrite = () => new AuthError("Dữ liệu gửi lên không đúng định dạng.", 400);
/** Khóa ngoài danh sách hay giá trị không hợp lệ thì bỏ riêng khóa đó: lúc đổi bản, trang mới có thể gửi một lựa chọn
 *  mà máy chủ cũ chưa biết, các lựa chọn khác vẫn phải được lưu. Trình duyệt thấy khóa nào được lưu qua bản trả về. */
export function writePrefs(uid: string, items: unknown): PrefSnap {
  if (!items || typeof items !== "object" || Array.isArray(items)) throw badWrite();
  const now = Date.now(), rows: { k: string; v: string; at: number }[] = [];
  for (const [k, w] of Object.entries(items) as [string, PrefWrite | null][]) {
    if (!w || typeof w !== "object" || !prefOk(k, w.v)) continue;
    if (w.age !== null && !(typeof w.age === "number" && Number.isFinite(w.age))) throw badWrite();
    // Mốc ít nhất là 1: lần đổi thật luôn thắng lựa chọn có sẵn từ trước (0).
    const at = w.age === null ? 0 : Math.max(1, Math.round(now - Math.max(0, w.age)));
    rows.push({ k, v: JSON.stringify(w.v), at });
  }
  const seed = db().prepare("INSERT INTO user_prefs (user_id, key, value, at) VALUES (?, ?, ?, 0) "
    + "ON CONFLICT(user_id, key) DO NOTHING");
  const edit = db().prepare("INSERT INTO user_prefs (user_id, key, value, at) VALUES (?, ?, ?, ?) "
    + "ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, at = excluded.at "
    + "WHERE excluded.at >= user_prefs.at");
  db().transaction(() => {
    for (const r of rows) if (r.at) edit.run(uid, r.k, r.v, r.at); else seed.run(uid, r.k, r.v);
  })();
  return readPrefs(uid);
}
