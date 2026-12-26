// Sửa trực quan: kiểu dữ liệu chung của mọi nơi dùng (Levitate trên web, khung Xem trước của Synchro Desktop,
// artifact). Thư mục này không dùng React và không biết gì về nơi chứa nó.

/** Một tệp nguồn. */
export type Src = { path: string; text: string };
/** Thay đoạn [from, to) của tệp bằng text. */
export type Edit = { path: string; from: number; to: number; text: string };

export type PickNode = { tag: string; id: string; cls: string[]; nth: number; of: number };
/** Phần tử người dùng chỉ vào, đọc từ trang. Trang tự khai nên chỉ là dữ liệu: parsePick (protocol.ts) kiểm và cắt
 *  gọn. */
export type Pick = {
  tag: string; id: string; cls: string[];
  /** data-sx-at: vị trí thẻ trong tệp nguồn (chỉ có ở trang do Synchro dựng). null: phải tự tìm. */
  at: number | null;
  /** Số phần tử mang cùng vị trí nguồn (script của trang nhân bản, danh sách lặp). */
  same: number;
  /** Từng đoạn chữ nằm trực tiếp trong phần tử, như trình duyệt đang hiện (đã gộp khoảng trắng). */
  texts: string[];
  /** Thứ tự con từ body xuống, để tìm lại phần tử sau khi trang nạp lại. */
  path: number[];
  /** Các phần tử bọc ngoài, từ gần tới xa. */
  up: PickNode[];
  /** Chữ của phần tử liền trước và liền sau. */
  prev: string; next: string;
  /** Vị trí trong nhóm anh em, và số anh em. */
  nth: number; of: number;
  attrs: { src?: string; alt?: string; href?: string };
  css: Record<string, string>;
  /** Màu, cỡ… khai bằng biến CSS trong style của chính phần tử (var(--x)). */
  inline: Record<string, string>;
  rect: { x: number; y: number; w: number; h: number };
  html: string;
  /** Đường dẫn trang và bề rộng khung nhìn lúc chọn. */
  url: string; vw: number; dark: boolean;
};

export type StyleProp = (typeof STYLE_PROPS)[number];
export const STYLE_PROPS = [
  "color", "background-color", "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-align",
  "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
  "gap", "border-radius", "opacity",
] as const;

/** all: áp dụng cho mọi phần dùng cùng lớp, không chỉ phần đang chọn. */
export type Op =
  | { k: "text"; i: number; value: string }
  /** imp: trang có !important ở chỗ khác, giá trị mới phải mang theo mới thắng. */
  | { k: "style"; prop: StyleProp; value: string; all?: boolean; imp?: boolean }
  | { k: "attr"; name: "src" | "alt" | "href"; value: string }
  | { k: "move"; to: number }
  | { k: "dup" }
  | { k: "del" };

/** Thay đổi được ghi bằng cách nào: để khung nói rõ với người dùng. */
export type Via = { how: "text" | "attr" | "inline" | "rule" | "tw" | "node"; path: string; line: number;
  /** Bộ chọn CSS hay lớp Tailwind vừa đổi. */
  name?: string;
  /** Số phần trong dự án cùng đổi theo. */
  n?: number;
  /** Một chỗ trong mã sinh ra cả danh sách. */
  list?: boolean };
/** Vì sao không tự ghi được: khung nhờ model làm thay. */
export type Why = "gone" | "many" | "code" | "loop" | "part" | "lang" | "big" | "theme";
export type Plan = { edits: Edit[]; via: Via } | { ask: Why };

/** Những tệp đọc được của dự án. page: tệp của trang đang xem khi trang dựng thẳng từ tệp. more: còn tệp chưa đọc. */
export type Project = { files: Src[]; page?: string; more?: boolean };
