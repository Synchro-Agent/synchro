// Đoán một thao tác ở ứng dụng khác là đọc, soạn nháp hay gửi / ghi, chỉ từ tên thao tác và tham số. Dùng cho khóa gửi
// của Autopilot: chỗ nào không chắc thì trả về "không phải nháp", "không phải đọc", để nó bị giữ lại chờ duyệt.
import { READ_VERBS } from "./cxactions";

type Rec = Record<string, unknown>;

/** "createDraft", "GMAIL_CREATE_EMAIL_DRAFT", "create-draft" → chữ hoa từng từ. */
export const actWords = (s: string): string[] =>
  s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);

const MAKE = new Set(["CREATE", "UPDATE", "SAVE", "WRITE", "MAKE", "ADD", "EDIT", "COMPOSE", "PREPARE", "DRAFT"]);
const OUT = new Set([
  "SEND", "SENT", "SHARE", "PUBLISH", "POST", "FORWARD", "SUBMIT", "SCHEDULE", "DELIVER", "DISPATCH", "NOTIFY",
  "INVITE",
  "DELETE", "REMOVE", "TRASH", "AND", "OR", "THEN", "RELEASE", "MERGE", "APPROVE",
]);
const MAIL = new Set(["EMAIL", "MAIL", "MESSAGE", "REPLY"]);
// Tham số kiểu send_now: true, publish: "yes", scheduled_at: "…" biến một lời gọi soạn nháp thành gửi thật.
const OUT_ARG = /(^|_)(send|sent|publish|published|schedule|scheduled|share|notify|post|submit|deliver)(_|$)/;
// Cũng việc đó nhưng nói bằng giá trị: status: "sent", mode: "publish"; hay draft: false.
const OUT_MODE = /(^|_)(action|status|state|mode|operation)$/;
const OUT_VALUE = /^(send|sent|publish|published|post|posted|schedule|scheduled|submit|submitted|live)$/i;
const IS_DRAFT = /^((is|as|save_as)_)?draft$/;
const argWords = (k: string) => actWords(k).join("_").toLowerCase();
const on = (v: unknown) => !(v === undefined || v === null || v === false || v === "" || v === 0
  || (typeof v === "string" && /^(false|no|none|draft|0)$/i.test(v.trim())));

/** Soạn thư nháp: tên có động từ tạo / sửa, kết thúc bằng DRAFT (hay DRAFT_EMAIL, DRAFT_REPLY), không kèm từ nào chỉ
 *  việc gửi. create_draft_release hay create_draft_order không phải: người khác thấy được. */
export function isDraftAct(words: string[], args: unknown): boolean {
  const at = words.lastIndexOf("DRAFT") >= 0 ? words.lastIndexOf("DRAFT") : words.lastIndexOf("DRAFTS");
  if (at < 0 || !words.some((w) => MAKE.has(w)) || words.some((w) => OUT.has(w))) return false;
  if (!words.slice(at + 1).every((w) => MAIL.has(w))) return false;
  if (args === undefined || args === null) return true;
  if (typeof args !== "object" || Array.isArray(args)) return false;
  return !Object.entries(args as Rec).some(([k0, v]) => {
    const k = argWords(k0);
    return (OUT_ARG.test(k) && on(v)) || (IS_DRAFT.test(k) && !on(v) && v !== undefined && v !== null)
      || (OUT_MODE.test(k) && typeof v === "string" && OUT_VALUE.test(v.trim()));
  });
}

const WRITE_FIRST = new Set([
  "SEND", "POST", "CREATE", "DELETE", "REMOVE", "UPDATE", "REPLY", "FORWARD", "PUBLISH", "INVITE", "SCHEDULE", "UPLOAD",
  "SHARE", "COMMENT", "ADD", "SET", "SUBMIT", "CANCEL", "MOVE", "WRITE", "INSERT", "EXECUTE", "TRIGGER", "CALL",
]);
const LINK = new Set(["AND", "OR", "THEN"]);
const DOES = new Set([...WRITE_FIRST, ...OUT].filter((x) => !LINK.has(x)));
// Ở giữa tên thì chỉ tính những chữ gần như không bao giờ là danh từ (post, set, call, comment có thể là danh từ).
const PLAIN = new Set([
  "SEND", "CREATE", "DELETE", "REMOVE", "UPDATE", "REPLY", "FORWARD", "PUBLISH", "INVITE", "UPLOAD", "SUBMIT", "WRITE",
  "INSERT", "EXECUTE", "TRIGGER", "SHARE", "CANCEL", "SCHEDULE",
]);
/** Tên nói việc gửi / ghi, nên không phải đọc dù máy chủ của công cụ tự khai báo là chỉ đọc: động từ gửi đứng đầu
 *  (send_email), đứng sau tên ứng dụng (slack_send_message), hay nối thêm vào việc đọc (find_or_create_contact).
 *  strict: động từ gửi ở bất cứ đâu cũng tính; không thì động từ đọc đứng trước quyết định (get_share_link là đọc). */
export function namesWrite(words: string[], strict = false): boolean {
  if (WRITE_FIRST.has(words[0] ?? "")) return true;
  if (words.some((w, i) => i > 0 && LINK.has(words[i - 1]) && DOES.has(w))) return true;
  const read = strict ? -1 : words.findIndex((w) => READ_VERBS.has(w));
  return words.slice(0, read < 0 ? undefined : read).some((w) => PLAIN.has(w));
}
/** Tham số bảo một thao tác tìm tạo luôn khi không thấy (create_if_missing: true). */
export const createsToo = (args: unknown): boolean => !!args && typeof args === "object"
  && Object.entries(args as Rec).some(([k, v]) => actWords(k).includes("CREATE") && on(v));
