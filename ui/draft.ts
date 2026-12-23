// Tin đang soạn dở của từng đoạn chat: chữ, skill đã chọn, tệp đính kèm. Giữ trong sessionStorage của tab theo tài khoản
// và theo đoạn chat (formdraft.ts), nên đi chỗ khác rồi về, trang lỗi hay tải lại trang đều không mất, và không lẫn sang
// đoạn chat khác. Đoạn chat ẩn danh chỉ giữ trong bộ nhớ của trang, không ghi xuống trình duyệt.
import { draftNames, keepDraft, readDraft } from "./formdraft";
import { useChatStore } from "./chatstore.client";
import { getStatus, keptFile, onFiles, setHeldCards } from "./filestate";
import type { Msg } from "./store";
import { userScope } from "./userscope";

export type ChatDraft = { t: string; pick: NonNullable<Msg["pick"]> };
const TEXT = "chat:", FILES = "chatf:";
const hidden = new Map<string, ChatDraft>();
const hid = (key: string) => `${userScope()}:${key}`;
// Thẻ tệp của từng nơi soạn. was: bản đã ghi gần nhất, khỏi ghi lại ở mỗi nhịp của thanh tiến trình.
type Held = { names: string[]; inc: boolean; uid: string; was?: string };
const cards = new Map<string, Held>();
// Trạng thái tệp đi theo tên thẻ: tệp thêm ở đây không được lấy tên một thẻ đang chờ ở đoạn chat khác.
setHeldCards(() => [...cards.values()].flatMap((c) => c.names));

export const draftOf = (key: string): ChatDraft =>
  hidden.get(hid(key)) ?? readDraft<ChatDraft>(TEXT + key) ?? { t: "", pick: [] };

export function keepText(key: string, d: ChatDraft, inc = false) {
  const v = d.t.trim() || d.pick.length ? d : null;
  if (inc && v) hidden.set(hid(key), v); else hidden.delete(hid(key));
  keepDraft(TEXT + key, inc ? null : v);
}

function writeFiles(key: string, c: Held) {
  if (c.uid !== userScope()) return;
  const v = c.inc || !c.names.length ? null
    : c.names.map((n) => { const st = getStatus(n); return [n, st?.id ?? "", st?.error ?? ""]; });
  const now = JSON.stringify(v);
  if (now === c.was) return;
  c.was = now;
  keepDraft(FILES + key, v);
}
// Tải xong, lỗi hay bấm Thử lại đều không đổi danh sách thẻ: ghi lại theo trạng thái của tệp.
onFiles(() => cards.forEach((c, key) => writeFiles(key, c)));

/** Nhớ các thẻ tệp của một đoạn chat kèm mã ở máy chủ (hay lý do lỗi). */
export function keepFiles(key: string, names: string[], inc = false) {
  const c = { names, inc, uid: userScope() };
  cards.set(key, c);
  writeFiles(key, c);
}

/** Thẻ này còn ở bản nháp của nơi khác, hay ở tin đang xếp hàng chờ gửi: bỏ nó ở đây không được hủy lần tải lên. */
export const heldElsewhere = (name: string, key: string) =>
  [...cards].some(([k, c]) => k !== key && c.names.includes(name))
  || useChatStore.getState().queued.some((q) => q.files?.includes(name));

/** Vừa mở trang: thẻ tệp của mọi bản nháp, và tên các tệp chưa kịp lên máy chủ (không lấy lại được). */
export function keptFiles() {
  const by: Record<string, string[]> = {}, lost: string[] = [];
  for (const name of draftNames(FILES)) {
    const all = readDraft<[string, string, string?][]>(name) ?? [], ok = all.filter(([, id, err]) => id || err);
    lost.push(...all.filter(([, id, err]) => !id && !err).map(([n]) => n));
    for (const [n, id, err] of ok) keptFile(n, id, err);
    by[name.slice(FILES.length)] = ok.map(([n]) => n);
  }
  return { by, lost };
}

/** Đoạn chat đã xóa: nháp của nó cũng bỏ. */
export function dropChatDrafts(keys: (string | number)[]) {
  for (const k of keys) { keepText(String(k), { t: "", pick: [] }); keepFiles(String(k), []); }
}
