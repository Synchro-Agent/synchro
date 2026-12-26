// Orchestra: nhiều model cùng làm một việc như một công ty (trưởng nhóm lập kế hoạch và viết câu trả lời cuối, quản lý
// duyệt, nhân viên và thực tập làm các nhánh). Tệp này chỉ giữ kiểu dữ liệu và nhãn dùng chung giữa máy chủ
// (server/orchestra/) và giao diện (ui/orchestra.tsx): bản chụp sơ đồ tổ chức mà máy chủ gửi qua sự kiện "orch" của
// lượt chạy.

/**
 * Thẻ của khối kết quả nhóm đính sau tin nhắn mới nhất của người dùng cho trưởng nhóm viết câu trả lời cuối. Đó là dữ
 * liệu Synchro thêm vào, không phải chữ người dùng gõ: chat/prompt.ts lastUserText bỏ khối mở đầu bằng thẻ này.
 */
export const ORCH_TAG = "orchestra_results";

export type OrchRole = "boss" | "manager" | "staff" | "intern";
export const ORCH_ROLES: OrchRole[] = ["boss", "manager", "staff", "intern"];
/** Nhãn tiếng Việt (nguồn i18n); giao diện dịch qua tr(). */
export const ROLE_LABEL: Record<OrchRole, string> = {
  boss: "Trưởng nhóm", manager: "Quản lý", staff: "Nhân viên", intern: "Thực tập",
};

/**
 * stopped: người dùng bấm Dừng (hay rời cuộc gọi) giữa chừng; approval: câu trả lời cuối đang chờ người dùng duyệt
 * công cụ (đồng hồ dừng ở mốc paused cho tới khi lượt chạy tiếp).
 */
export type OrchPhase = "plan" | "work" | "review" | "final" | "approval" | "done" | "failed" | "stopped";
export const PHASE_LABEL: Record<OrchPhase, string> = {
  plan: "Trưởng nhóm đang chia việc",
  work: "Cả nhóm đang làm",
  review: "Quản lý đang duyệt",
  final: "Trưởng nhóm đang viết câu trả lời",
  approval: "Chờ bạn duyệt",
  done: "Nhóm đã xong",
  failed: "Nhóm chưa làm xong",
  stopped: "Đã dừng",
};
/** Giai đoạn kết thúc: nhóm không còn ai làm nữa. */
export const ORCH_ENDED: ReadonlySet<OrchPhase> = new Set(["done", "failed", "stopped"]);

export type OrchTaskStatus = "wait" | "run" | "done" | "fail" | "redo" | "skip";
export type OrchMemberStatus = "idle" | "working" | "done" | "failed";

/** Một thành viên của nhóm: một model với một vai trò (một model có thể nhận nhiều việc). */
export type OrchMember = { role: OrchRole; model: string; name: string; status: OrchMemberStatus; tokens: number };
/** Một nhánh việc trong kế hoạch của trưởng nhóm. note: lý do làm lại / bỏ qua / lỗi, ngắn. */
export type OrchTaskView = {
  id: string; title: string; role: OrchRole; model: string; name: string; status: OrchTaskStatus;
  deps: string[]; tokens: number; ms?: number; note?: string; redo?: boolean; via?: string;
  /** Synchro Code: bản vá của nhánh không áp được (đụng nhánh khác hay không khớp tệp); lý do ở note. */
  conflict?: boolean;
  /**
   * Synchro Code: bản vá đã qua bước kiểm mà sau khi trưởng nhóm làm xong vẫn chưa có trong workspace (trưởng nhóm bỏ
   * sót hay sửa khác đi); lý do ở note.
   */
  unapplied?: boolean;
  /** Số thật của phần đã nộp (nhóm chuẩn bị chất liệu): dữ kiện có nguồn, số trang nguồn, số ảnh có giấy phép. */
  got?: { facts?: number; sources?: number; images?: number };
};
/**
 * Một dòng nhật ký của nhóm, dạng có cấu trúc để giao diện tự viết câu theo ngôn ngữ của người xem (vi / en):
 * assign: nhánh t giao cho model m; start / done / fail / skip: nhánh t bắt đầu / xong / lỗi / bị bỏ qua; alt: nhánh t
 * chuyển sang model dự phòng m; redo: quản lý trả lại nhánh t; conflict: bản vá của nhánh t đụng nhánh khác (note);
 * stop: nhóm dừng vì người dùng bấm Dừng; nocheck: chưa kiểm được bản vá (workspace lỗi); unapplied: bản vá của nhánh
 * t chưa có trong workspace sau khi trưởng nhóm xong; approval: câu trả lời cuối chờ người dùng duyệt công cụ.
 * note: lý do ngắn (tối đa 120 ký tự).
 */
export type OrchLogKind =
  | "assign" | "start" | "done" | "fail" | "skip" | "alt" | "redo" | "conflict" | "review" | "final" | "stop"
  | "nocheck" | "unapplied" | "approval";
export type OrchLog = { at: number; k: OrchLogKind; t?: string; m?: string; note?: string };
/**
 * Lý do của dòng "alt" khi gói từ chối agent / model được giao (nhánh chạy bằng khóa API cùng hãng). Chỉ lý do này hiện
 * trên dòng nhật ký: lý do của các lần đổi model khác là chữ lỗi thô (có khi của hãng), không dịch được.
 */
/** Trưởng nhóm đầu tiên không chia được việc (gói hết hạn mức…): model khác lên thay. */
export const ORCH_LEAD_BUSY = "Trưởng nhóm trước chưa chạy được";
export const ORCH_PLAN_REFUSED = "Gói chưa có agent / model này";
/** Số dòng nhật ký giữ trong bản chụp: bản chụp đi qua sự kiện của lượt chạy (trần 12 KB), chỉ giữ phần mới nhất. */
export const ORCH_LOG_MAX = 30;
/** Nơi nhóm chạy: khung chat (mọi đoạn chat, Autopilot) hay Synchro Code (thành viên trả bản vá, không ghi tệp). */
export type OrchSurface = "chat" | "code";
/**
 * Bản chụp sơ đồ tổ chức của một lượt. tokens là số ước lượng (gói subscription không báo số token thật);
 * usd: tiền khóa API đã tính cho lượt này (gói thì 0). title: tên ngắn của việc (trưởng nhóm đặt, không có thì lấy vài
 * chữ đầu của yêu cầu); log: nhật ký gần nhất của nhóm.
 */
export type OrchState = {
  v: 1; phase: OrchPhase; members: OrchMember[]; tasks: OrchTaskView[];
  tokens: number; usd: number; started: number; ended?: number; title?: string; log?: OrchLog[];
  surface?: OrchSurface;
  /**
   * material: nhóm chuẩn bị chất liệu chạy song song với trưởng nhóm (server/orchestra/material.ts). Trưởng nhóm làm
   * việc từ đầu tới cuối, và tên các nhánh do Synchro đặt nên giao diện dịch được.
   */
  kind?: "material";
  /** Mã của nhóm (máy chủ đặt): danh sách việc trên mọi thiết bị nhận ra cùng một nhóm. */
  id?: string;
  /** Trưởng nhóm thấy việc không có nhánh độc lập (hay không lập được kế hoạch): lượt chạy một model, thẻ ẩn đi. */
  off?: boolean;
  /** Vì sao không chia, khi người dùng cần biết: định gọi cả nhóm mà không ai lập được kế hoạch. */
  why?: "noplan";
  /**
   * Trưởng nhóm là model đã định sẵn cho lượt (người dùng chọn tay, model của phiên Code) và nhóm có thành viên mạnh
   * hơn nó: sơ đồ nói rõ lý do, vì bình thường không ai trong nhóm mạnh hơn trưởng nhóm.
   */
  picked?: boolean;
  /** Lúc câu trả lời cuối dừng chờ người dùng duyệt (phase "approval"): đồng hồ của thẻ đứng ở mốc này. */
  paused?: number;
};

// Đọc bản chụp nằm ở tệp riêng: khung chat cần nó ở phần tải đầu, còn nhãn và vai chỉ thẻ sơ đồ (tải chậm) cần.
export { parseOrch } from "./orchparse";
