// Hợp đồng dây giữa máy chủ Next, dịch vụ chuyển tiếp (workspace/desktop-relay.mjs) và Synchro Desktop.
// Chỉ có kiểu và hằng số: Next lẫn bundle của desktop (esbuild) đều nhập tệp này.
export const DESKTOP_PROTO = 1;
// Mã đoạn chat hợp lệ trên dây: chữ, số, gạch dưới, gạch ngang (thư mục nháp, khóa quyền theo đoạn chat dựng từ mã này,
// nên "..", "/" không bao giờ được lọt vào). Máy Mac nhận thêm khóa nháp "new:<mã>" của đoạn chat chưa có id.
export const CONV_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const isConvId = (c: unknown): c is string => typeof c === "string" && CONV_ID.test(c);

export type DeskState = "online" | "paused" | "locked";
// desktop: lượt gửi từ chính cửa sổ desktop · remote: từ thiết bị khác · task: việc tự động. Máy Mac chỉ tin đúng
// "desktop"; giá trị khác (kể cả giá trị bản app chưa biết) đi theo luật của lượt từ thiết bị khác.
export type CallOrigin = "desktop" | "remote" | "task";
export type ToolFamily =
  | "fs" | "shell" | "computer" | "apps" | "clipboard" | "notify" | "localmcp" | "sim" | "code" | "scan"
  // Công cụ có sẵn cho ứng dụng macOS phổ biến (Ghi chú, Lịch, Lời nhắc, Mail, Finder, Ảnh, Nhạc, trình duyệt,
  // Spotlight).
  | "macapps";

export type DeskToolDef = {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  readOnly: boolean;
  family: ToolFamily;
  // Nhãn bước trong chat, tiếng Việt, có thể chèn {tên tham số}: "Đọc tệp {path}".
  label: string;
};
export type DeskFolder = { id: string; name: string; path: string; mode: "ro" | "rw"; scope: "chat" | "all" };
export type DeskPlugin = { id: string; name: string; kind: "mcp" | "mcpb"; on: boolean; tools: number; error?: string };
export type DeskManifest = {
  proto: number;
  rev: string;
  state: DeskState;
  remote: boolean;
  device: { name: string; os: string; arch: string; app: string };
  tools: DeskToolDef[];
  folders: DeskFolder[];
  plugins: DeskPlugin[];
  // Cây rút gọn của các thư mục đã gắn (≤ 8 KB) và thư mục nháp của đoạn chat.
  tree: string;
  draft: string;
  cu: { screen: boolean; ax: boolean };
  // Đoạn chat này đang ở Toàn quyền theo chính máy Mac (người dùng bật trên thẻ trong cửa sổ của app). Bản app cũ không
  // gửi: coi như không.
  full?: boolean;
};

export type CallEnvelope = {
  v: 1;
  id: string;
  uid: string;
  device: string;
  conv: string | null;
  turn: string;
  origin: CallOrigin;
  tool: string;
  input: Record<string, unknown>;
  taint: boolean;
  iat: number;
  exp: number;
  // HMAC-SHA256(callKey, canonical(envelope không có mac)), base64url. canonical: JSON với khóa sắp xếp đệ quy.
  mac: string;
};
export type DeskImage = { data: string; mime: "image/jpeg" | "image/png" };
export type DeskErr =
  | "paused" | "locked" | "denied" | "timeout" | "blocked" | "bad_input" | "not_found" | "too_large"
  | "wrong_account" | "bad_mac" | "expired" | "offline" | "busy" | "internal";
// Quyền macOS người dùng đã từ chối (Ghi màn hình, Trợ năng, Tự động hóa với một app): câu trả lời trong chat hiện
// một dòng ngắn có nút "Mở Cài đặt" tới đúng trang Quyền riêng tư.
export type DeskPerm = { kind: "screen" | "ax" | "automation"; app?: string };
export const isDeskPerm = (v: unknown): v is DeskPerm => {
  const o = v as { kind?: unknown; app?: unknown } | null;
  return !!o && typeof o === "object" && (o.kind === "screen" || o.kind === "ax" || o.kind === "automation")
    && (o.app === undefined || (typeof o.app === "string" && o.app.length <= 80));
};
export type CallResult =
  // taint: máy Mac báo kết quả là nội dung bên ngoài (tệp tải về, đầu ra lệnh mạng, MCP cục bộ); máy chủ ghi dấu cho
  // cả đoạn chat. perm: lỗi vì quyền macOS đã bị từ chối.
  | { ok: true; content: string; isError?: boolean; images?: DeskImage[]; taint?: boolean; perm?: DeskPerm }
  | { ok: false; code: DeskErr; message: string };
export type CallEvent =
  | { t: "wait"; id: string; title: string }
  | { t: "waited"; id: string; ok: boolean }
  | { t: "progress"; id: string; text: string };

export type RelayToDesk =
  | { t: "call"; env: CallEnvelope }
  | { t: "cancel"; id: string }
  | { t: "manifest"; id: string; conv: string | null; origin: CallOrigin }
  | { t: "stopall" }
  | { t: "bye"; reason: "replaced" | "revoked" | "signed_out" };
export type DeskToRelay =
  | { t: "hello"; proto: number; app: string; os: string; arch: string; state: DeskState; rev: string; remote: boolean }
  | { t: "state"; state: DeskState; rev: string }
  | { t: "res"; id: string; r: CallResult }
  | { t: "mres"; id: string; m: DeskManifest }
  // Sự kiện của một lời gọi đang chạy (chờ duyệt, tiến độ), bọc trong ev vì CallEvent đã dùng trường t.
  | { t: "ev"; ev: CallEvent }
  | { t: "ka" };

// Next → relay: POST /desktop (khóa WS_AGENT_SECRET). op "call" trả NDJSON: các dòng {"t":"ev","ev":CallEvent}
// rồi một dòng {"t":"result","r":CallResult}.
export type RelayOp =
  | { u: string; d: string; op: "call"; env: CallEnvelope; timeout: number }
  | { u: string; d: string; op: "manifest"; conv: string | null; origin: CallOrigin }
  | { u: string; d: string; op: "cancel"; id: string }
  | { u: string; op: "status" }
  | { u: string; d?: string; op: "stopall" | "kick" };
export type DeskLive = {
  id: string; state: DeskState; app: string; since: number; seen: number; rev: string; remote: boolean;
};

/** Thân yêu cầu của lượt chat gửi từ desktop. */
export type TurnDesktop = { device: string };

export const DESK_LIMITS = {
  frame: 8 * 1048576,
  result: 6 * 1048576,
  text: 100_000,
  image: 1_500_000,
  images: 3,
  manifest: 256 * 1024,
  directTools: 128,
  perMin: 120,
  concurrent: 8,
  pendingApprovals: 20,
  approvalWaitMs: 10 * 60_000,
  reconnectMs: 30_000,
  skewMs: 60_000,
} as const;
