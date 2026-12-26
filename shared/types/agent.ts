// Kiểu sự kiện của agent Synchro Code (server/agentcore.ts phát, ui/wsclient.ts và shared/agentfold.ts đọc) và thẻ hỏi người dùng (server/approvals.ts).
// Chỉ có kiểu (xóa khi biên dịch): mô-đun gốc xuất lại các kiểu này nên mã đang nhập từ đó không đổi.
import type { CxCard } from "../cxactions";
import type { OrchState } from "../orchestra";

// Từ server/approvals.ts.
export type AskKind = "edit" | "bash" | "site" | "connector";
// conn, about, destructive: chỉ với công cụ connector (hiện logo, mô tả công cụ, cảnh báo xóa dữ liệu trên thẻ).
// schema: schema tham số của công cụ connector (khi đủ nhỏ) để thẻ duyệt kiểm tra ngay lúc người dùng sửa tham số.
// cx: lời gọi Composio nói bằng thao tác thật (ứng dụng, tài khoản, thao tác, tham số chính; strict: chỉ cho phép một lần).
export type Ask = { id: string; kind: AskKind; tool: string; title: string; detail: string; host?: string; key: string; conn?: { name: string; logo?: string; color?: string; icon?: string }; about?: string; until?: number; destructive?: boolean; schema?: unknown;
  cx?: CxCard;
  /** Chỉ cho phép được một lần: thẻ không có Luôn cho phép. */
  once?: boolean };

// Câu hỏi của model ngay giữa lượt (server/agentask.ts): mỗi câu có vài lựa chọn, người dùng luôn gõ được ý khác.
export type AskOption = { label: string; note?: string };
export type AskQ = { q: string; note?: string; options: AskOption[]; multi?: boolean };
/** Trả lời một câu: các nhãn đã chọn và ý gõ tay. */
export type AskA = { pick: string[]; other?: string };

// Từ server/agentcore.ts.
export type PlanItem = { content: string; status: "pending" | "in_progress" | "completed" };
export type Pane = "terminal" | "browser" | "files";
export type AgentEvent =
  | { t: "text"; text: string }
  // label: tên việc bằng lời của công cụ thêm (công cụ trên máy Mac), để đang chạy đã đọc được, không hiện tên mã.
  | { t: "tool"; id: string; name: string; input: Record<string, unknown>; label?: string }
  | { t: "result"; id: string; ok: boolean; summary: string; output?: string; image?: string; diff?: { path: string; add: number; del: number } }
  | { t: "plan"; items: PlanItem[] }
  | { t: "ui"; open: Pane; path?: string; tab?: "log" | "term" }
  | { t: "usage"; input: number; output: number }
  | { t: "steer"; text: string }
  | { t: "done"; text: string; skills: string[]; steer?: string[] }
  // think: suy nghĩ của model (khi model trả về); ask / asked: hỏi người dùng trước khi làm (chế độ quyền, trang web chưa được phép);
  // perm: khóa "luôn cho phép trong phiên này" vừa thêm; meta: trạng thái phiên và gợi ý câu nhắn tiếp sau khi lượt xong.
  | { t: "think"; text: string }
  | ({ t: "ask" } & Ask)
  // chat: cho phép trong phiên này (connector); gone: thẻ hết hạn hay lời gọi bị hủy, không phải người dùng từ chối.
  | { t: "asked"; id: string; ok: boolean; always?: boolean; chat?: boolean; gone?: boolean }
  // app: việc người dùng cần bấm để connector dùng được (kết nối lại, liên kết ứng dụng) hay chờ hãng hết giới hạn.
  | { t: "app"; kind: "conn" | "link" | "rate"; d: Record<string, unknown> }
  // question: model hỏi để quyết định một điểm làm đổi kết quả; answered: người dùng đã chọn, bỏ qua, hay chờ quá lâu.
  | { t: "question"; id: string; qs: AskQ[] }
  | { t: "answered"; id: string; a?: AskA[]; skipped?: true }
  | { t: "perm"; allow: string[] }
  | { t: "meta"; state: string | null; reason: string | null; suggest: string | null }
  // swap: gói của tài khoản chưa có agent viết code (hay model) đã chọn, lượt chạy bằng model thường của hãng.
  // plan: tên gói; missing: thứ gói còn thiếu (Claude Code, hay tên model). gone: hãng đã gỡ model missing, lượt chạy
  // bằng model thay nó (cùng gói hay cùng khóa API). behind: model missing cần bản CLI mới hơn bản đang cài.
  | { t: "swap"; model: string; name: string; plan: string; missing: string; gone?: boolean;
    behind?: boolean }
  // orch: bản chụp nhóm Orchestra của lượt (mỗi lần một nhánh đổi trạng thái; bản sau thay bản trước).
  | { t: "orch"; state: OrchState }
  | { t: "error"; error: string };
