// Đoán một thao tác ở ứng dụng khác là đọc, soạn nháp hay gửi / ghi, chỉ từ tên thao tác và tham số. Dùng cho khóa gửi
// của Autopilot: chỗ nào không chắc thì trả về "không phải nháp", "không phải đọc", để nó bị giữ lại chờ duyệt.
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
  return !Object.entries(args as Rec).some(([k, v]) => OUT_ARG.test(argWords(k)) && on(v));
}

const WRITE_FIRST = new Set([
  "SEND", "POST", "CREATE", "DELETE", "REMOVE", "UPDATE", "REPLY", "FORWARD", "PUBLISH", "INVITE", "SCHEDULE", "UPLOAD",
  "SHARE", "COMMENT", "ADD", "SET", "SUBMIT", "CANCEL", "MOVE", "WRITE", "INSERT", "EXECUTE", "TRIGGER", "CALL",
]);
/** Tên bắt đầu bằng động từ gửi / ghi: không phải đọc, dù máy chủ của công cụ tự khai báo là chỉ đọc. */
export const startsWrite = (words: string[]) => WRITE_FIRST.has(words[0] ?? "");
