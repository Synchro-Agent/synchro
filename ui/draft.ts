// Tin đang soạn dở của từng đoạn chat: chữ, skill đã chọn, tệp đính kèm. Giữ trong sessionStorage của tab theo tài khoản
// và theo đoạn chat (formdraft.ts), nên đi chỗ khác rồi về, trang lỗi hay tải lại trang đều không mất, và không lẫn sang
// đoạn chat khác. Đoạn chat ẩn danh chỉ giữ trong bộ nhớ của trang, không ghi xuống trình duyệt.
import { draftNames, keepDraft, readDraft } from "./formdraft";
import { getStatus, keptFile, readyFiles, setHeldCards } from "./filestate";
import type { Msg } from "./store";
import { userScope } from "./userscope";

export type ChatDraft = { t: string; pick: NonNullable<Msg["pick"]> };
const TEXT = "chat:", FILES = "chatf:";
const hidden = new Map<string, ChatDraft>();
const hid = (key: string) => `${userScope()}:${key}`;
const cards = new Map<string, string[]>();
// Trạng thái tệp đi theo tên thẻ: tệp thêm ở đây không được lấy tên một thẻ đang chờ ở đoạn chat khác.
setHeldCards(() => [...cards.values()].flat());

export const draftOf = (key: string): ChatDraft =>
  hidden.get(hid(key)) ?? readDraft<ChatDraft>(TEXT + key) ?? { t: "", pick: [] };

export function keepText(key: string, d: ChatDraft, inc = false) {
  const v = d.t.trim() || d.pick.length ? d : null;
  if (inc && v) hidden.set(hid(key), v); else hidden.delete(hid(key));
  keepDraft(TEXT + key, inc ? null : v);
}

/** Nhớ các thẻ tệp của một đoạn chat kèm mã ở máy chủ; tệp đang tải lên thì ghi thêm mã khi xong. */
export function keepFiles(key: string, names: string[], inc = false) {
  cards.set(key, names);
  const uid = userScope();
  const write = () => {
    if (cards.get(key) !== names || userScope() !== uid) return;
    keepDraft(FILES + key, inc || !names.length ? null : names.map((n) => [n, getStatus(n)?.id ?? ""]));
  };
  write();
  if (!inc && names.some((n) => !getStatus(n)?.id)) void readyFiles(names).then(write);
}

/** Vừa mở trang: thẻ tệp của mọi bản nháp, và tên các tệp chưa kịp lên máy chủ (không lấy lại được). */
export function keptFiles() {
  const by: Record<string, string[]> = {}, lost: string[] = [];
  for (const name of draftNames(FILES)) {
    const all = readDraft<[string, string][]>(name) ?? [], ok = all.filter(([, id]) => id);
    lost.push(...all.filter(([, id]) => !id).map(([n]) => n));
    for (const [n, id] of ok) keptFile(n, id);
    by[name.slice(FILES.length)] = ok.map(([n]) => n);
  }
  return { by, lost };
}

/** Đoạn chat đã xóa: nháp của nó cũng bỏ. */
export function dropChatDrafts(keys: (string | number)[]) {
  for (const k of keys) { keepText(String(k), { t: "", pick: [] }); keepFiles(String(k), []); }
}
