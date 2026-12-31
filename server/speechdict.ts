// Chủ của từng từ điển phát âm. Từ điển nằm chung một tài khoản ElevenLabs của máy chủ, nên phải ghi ai tạo: mỗi người
// chỉ thấy, sửa, lưu trữ và đọc bằng từ điển của mình. Từ điển có từ trước khi ghi chủ thì chỉ quản trị viên thấy.
import "server-only";
import { db, isAdmin, type UserRow } from "./authstore";
import { VOICE_PURGE, el } from "./speechapi";

export const claimDict = (id: string, uid: string) => {
  db().prepare("INSERT OR REPLACE INTO speech_dict_owner (dict_id, user_id, created_at) VALUES (?, ?, ?)")
    .run(id, uid, Date.now());
};
const ownerOf = (id: string) => (db().prepare("SELECT user_id FROM speech_dict_owner WHERE dict_id = ?").get(id) as
  { user_id: string } | undefined)?.user_id ?? null;
export const dictOpenTo = (id: string, u: UserRow) => {
  const o = ownerOf(id);
  return o === u.id || (isAdmin(u) && o !== VOICE_PURGE);
};

const archive = (id: string, timeout?: number) => el(`/v1/pronunciation-dictionaries/${encodeURIComponent(id)}`, {
  method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ archived: true }),
  feat: "dict", ...(timeout ? { timeout } : {}),
});
export async function archiveDict(id: string) {
  await archive(id);
  db().prepare("DELETE FROM speech_dict_owner WHERE dict_id = ?").run(id);
}

/** Từ điển của tài khoản đã xóa: lưu trữ ở ElevenLabs. Lỗi thì giữ dòng, bộ hẹn giờ của giọng thử lại. */
export async function retryDictPurges(timeout = 15_000) {
  const rows = db().prepare("SELECT dict_id FROM speech_dict_owner WHERE user_id = ?").all(VOICE_PURGE) as
    { dict_id: string }[];
  let left = 0;
  for (const { dict_id: id } of rows) {
    const gone = await archive(id, timeout).then(() => true, (e: { status?: number; message: string }) => {
      if (e.status === 404) return true;
      console.error(`[speech] chưa lưu trữ được từ điển ${id} của tài khoản đã xóa, sẽ thử lại:`, e.message);
      return false;
    });
    if (gone) db().prepare("DELETE FROM speech_dict_owner WHERE dict_id = ?").run(id); else left++;
  }
  return left;
}
/** Xóa tài khoản: đổi chủ trước khi gọi mạng, vì bước xóa dòng theo user_id sẽ làm mất dấu từ điển cần lưu trữ. */
export async function purgeUserDicts(uid: string) {
  db().prepare("UPDATE speech_dict_owner SET user_id = ? WHERE user_id = ?").run(VOICE_PURGE, uid);
  return retryDictPurges();
}
