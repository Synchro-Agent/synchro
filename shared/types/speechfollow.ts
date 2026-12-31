// Danh mục ElevenLabs mà Synchro tự theo dõi: máy chủ (server/speechfollow.ts) dựng, giao diện chỉ đọc. Chỉ có kiểu.
// Mọi chữ lấy từ ElevenLabs trong các kiểu này là dữ liệu: luôn hiển thị như chữ thường, không bao giờ như HTML.

export type ToolKey = "tts" | "dialogue" | "speak" | "stt" | "live" | "agent" | "sfx" | "music" | "videoMusic" | "stems"
  | "isolate" | "changer" | "design" | "remix" | "dub" | "podcast" | "book" | "native" | "align";
/**
 * Giá: số credit cho mỗi ký tự, giây, phút hoặc lần. from: đo trên bản thật, theo bảng giá, hay theo hệ số hãng báo.
 */
export type Cost = { per: "char" | "sec" | "min" | "run"; credits: number; from: "measured" | "table" | "vendor" };
export type Stage = "stable" | "preview" | "deprecated";
export type ModelInfo = {
  id: string; name: string; stage: Stage; isNew: boolean;
  /** Ngày hãng ngừng model (YYYY-MM-DD). */
  endsOn?: string;
  /** Mã ngôn ngữ; null khi hãng không nêu danh sách. */
  langs: string[] | null;
  maxChars: number | null; cost: Cost | null;
  /** Tên gói cần có: model vẫn hiện nhưng chưa dùng được. */
  need?: string;
  can: { tags: boolean; dialogue: boolean; stability3: boolean; style: boolean; boost: boolean };
};
export type Control = {
  name: string; label: string; help?: string; en?: { label: string; help?: string };
  kind: "toggle" | "range" | "number" | "choice" | "text" | "longText" | "file" | "voice";
  /** min của ô chữ là số ký tự ít nhất. */
  required: boolean; min?: number; max?: number; step?: number; maxLength?: number;
  options?: { value: string; label: string }[]; def?: string | number | boolean;
  accept?: string; maxMB?: number;
  /** Chỉ hiện khi đang chọn một trong các model này; trống là mọi model. */
  models?: string[];
  isNew: boolean;
};
export type ToolInfo = {
  models: ModelInfo[]; def: string | null; formats: { id: string; label: string; need?: string }[];
  extras: Control[];
  /** Giới hạn theo tên: chars (ký tự), minSec và maxSec (giây), speakers, keyterms, editChars, files. */
  limits: Record<string, number>;
};
/**
 * Thứ người dùng chọn đã được thay bằng thứ khác trong chính lời gọi này. from, to là tên để hiện, toId là giá trị để
 * lưu.
 */
export type Swap = { kind: "model" | "voice" | "format" | "param"; from: string; to: string; toId?: string;
  why: "gone" | "plan" | "refused" };
export type Catalog = {
  rev: number; checkedAt: number | null; tools: Partial<Record<ToolKey, ToolInfo>>;
  /** Model đã ngừng → model thay. */
  replaced: Record<string, { to: string; name: string }>;
  /** Công cụ mới dựng từ mô tả API: chỉ những công cụ người xem chạy được. */
  more: MoreTool[];
};
export type MoreTool = { id: string; ver: string; name: string; desc: string; isNew: boolean; adminOnly: boolean;
  controls: Control[]; gives: "audio" | "video" | "image" | "file" | "text" | "facts"; slow: boolean;
    cost: Cost | null };
export type FollowChange = { at: number;
  items: { kind: "model" | "voice" | "tool" | "param" | "format" | "default" | "plan"
  | "price" | "source"; what: "new" | "ending" | "gone" | "changed" | "back"; tool?: ToolKey; text: string }[] };

/** Dấu của một giọng: mới có, sắp ngừng (YYYY-MM-DD), cần gói cao hơn (tên gói). */
export type VoiceMark = { isNew?: boolean; endsOn?: string; need?: string };

// ---- câu trả lời của công cụ mới và trang quản trị ----
export type MoreFact = { name: string; value: string | number | boolean };
/** listed: chỉ liệt kê, kèm lý do; admin: quản trị viên dùng được; open: mọi người; off: đã tắt; gone: hãng đã bỏ. */
export type ToolState = "listed" | "admin" | "open" | "off" | "gone";
export type AdminTool = MoreTool & { state: ToolState; why?: string; path: string; orig: { name: string;
  desc: string } };
export type AdminModel = { id: string; name: string; tools: ToolKey[]; stage: Stage | "retired";
  firstSeen: number | null;
  endsOn?: string; heir?: string;
  /** Đang bị chặn tới lúc này: hãng từ chối, hoặc quản trị viên chặn (byAdmin). */
  blocked?: { until: number | null; why: string; byAdmin: boolean };
  /** Lý do chỉ liệt kê, không dùng ở công cụ nào. */
  why?: string };
export type FollowSource = { key: "models" | "spec" | "docs" | "live"; ok: boolean;
  /** Lần đọc tốt gần nhất; lỗi từ lúc nào; đọc được bao nhiêu mục. */
  at: number | null; since: number | null; why?: string; count: number };
/** GET /api/admin/speech. */
export type SpeechAdmin = {
  state: { last: number | null; next: number | null; running: boolean; off: boolean; unseen: number };
  changes: FollowChange[]; models: AdminModel[]; tools: AdminTool[]; sources: FollowSource[];
  defaults: { tool: ToolKey; id: string | null; pinned: boolean; options: { id: string; name: string }[] }[];
};
/** POST /api/admin/speech. Mọi việc đều trả SpeechAdmin mới; check kèm changed: lượt vừa đọc có gì mới không. */
export type SpeechAdminAction =
  | { action: "check" } | { action: "seen" }
  | { action: "tool"; id: string; state: "admin" | "open" | "off"; name?: string; desc?: string }
  | { action: "default"; tool: ToolKey; id: string | null }
  | { action: "block"; model: string; on: boolean };

// ---- thứ lưu cùng một sản phẩm (item.meta) ----
/**
 * Mốc của từng từ: [vị trí chữ đầu, vị trí sau chữ cuối, giây bắt đầu, giây kết thúc] trong meta.text; hội thoại: theo
 * từng lượt.
 */
export type WordTime = [from: number, to: number, start: number, end: number];
export type ItemExtra = {
  /** Mốc từ của bài đọc; hội thoại: một mảng cho mỗi lượt lời (meta.lines). */
  words?: WordTime[] | WordTime[][];
  /** Danh sách không mang words cho nhẹ; true là có, đọc bằng GET items?id= (data.words). */
  timed?: boolean;
  /** Độ cao sóng âm 0 đến 99, cách đều nhau trên cả bài. */
  peaks?: number[];
  /** Cài đặt đã dùng để tạo, để mở lại đúng như cũ. */
  set?: { model?: string; format?: string; lang?: string; settings?: Record<string, number | boolean | string>;
    extra?: Record<string, unknown> };
  /** Lồng tiếng: ElevenLabs dự tính mất bao nhiêu giây. */
  expectedSec?: number;
  swaps?: Swap[];
};
/** Nét giọng: 48 điểm [cao độ 0 đến 99, độ lớn 0 đến 99], đo từ bản nghe thử. */
export type VoiceStroke = [number, number][];
