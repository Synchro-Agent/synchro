// Dữ liệu của khung "Dữ liệu": một dạng cho SQLite, Postgres, MySQL, trên đám mây (server/codedata.ts) và trong app
// máy Mac (desktop/src/ship/data.ts); lưới (shared/datagrid/grid.ts) chỉ biết dạng này.
export type Cell = null | boolean | number | string | { blob: number } | { text: string; size: number };
export type Column = {
  name: string; type: string; pk: boolean; nn: boolean; fk: { table: string; col: string | null } | null;
};
export type DataFilter = { col: string; op: "has" | "eq" | "gt" | "lt" | "empty"; value: string };
export type RowsAsk = {
  table: string; sort?: string; dir?: "asc" | "desc"; filters?: DataFilter[]; offset: number; limit: number;
  count?: boolean;
};
export type DataPage = {
  columns: Column[]; rows: Cell[][]; more: boolean;
  /** Dừng sớm vì trang đã quá nặng, không phải vì hết dòng. */
  cut: boolean; ms: number;
  /** Số dòng khớp, tối đa 100001 (nghĩa là "hơn 100.000"); null khi đếm quá lâu. */
  total?: number | null;
};
export type TableName = { name: string; view: boolean };
export type DataFile = { p: string; s: number; m: number };
export type DataConn = {
  id: string; kind: "postgres" | "mysql"; host: string; port: number; db: string; user: string; file: string;
  name: string; place: "local" | "private" | "public";
};
export type DataSources = { files: DataFile[]; conns: DataConn[] };
/** Mã lỗi của nơi đọc; câu cho người dùng ở dataError(). */
export type DataErr = "gone" | "damaged" | "locked" | "slow" | "denied" | "one" | "big" | "sql" | "notable" | "nocol"
  | "walbig" | "walroom" | "refused" | "auth" | "private" | "nodriver" | "ssl";
export const DATA_LIMITS = { page: 200, csvRows: 10_000, csvBytes: 5 * 1048576, sql: 20_000 };

const WORDS: Record<DataErr, string> = {
  gone: "Không còn tệp này trong dự án.", damaged: "Tệp này bị hỏng hoặc không phải SQLite.",
  locked: "Cơ sở dữ liệu đang bị một tiến trình khác khóa. Thử lại sau ít giây.",
  slow: "Câu hỏi chạy quá 5 giây nên đã dừng. Hãy thêm điều kiện lọc.",
  denied: "Khung này chỉ đọc, không chạy được lệnh thay đổi dữ liệu.", one: "Mỗi lần chỉ chạy được một câu lệnh.",
  big: "Kết quả quá lớn để hiện ở đây.", sql: "Câu lệnh có lỗi.", notable: "Không còn bảng này.",
  nocol: "Không còn cột này.",
  walbig: "Tệp đang có dữ liệu chưa ghi xong và lớn hơn 200 MB, chưa đọc được. Đóng ứng dụng đang dùng nó rồi thử lại.",
  walroom: "Không đủ chỗ trống để đọc bản chép của tệp này.", refused: "Không kết nối được tới máy chủ cơ sở dữ liệu.",
  auth: "Máy chủ cơ sở dữ liệu từ chối tên hoặc mật khẩu.",
  private: "Máy chủ này nằm trong mạng riêng nên không gian đám mây không tới được.",
  nodriver: "Dự án chưa có thư viện để đọc cơ sở dữ liệu này.",
  ssl: "Máy chủ cơ sở dữ liệu cần kết nối mã hóa mà không thiết lập được.",
};
export const dataError = (code: string, detail = "") => {
  const w = WORDS[code as DataErr] ?? "Không đọc được dữ liệu.";
  return detail ? `${w} ${detail}` : w;
};

// Chú thích mà MySQL, MariaDB vẫn chạy như lệnh: /*! … */ và /*M! … */. Tên viết bằng mã U&"…" của Postgres
// giấu được tên hàm khỏi danh sách dưới đây.
const HIDDEN = /\/\*M?!|\bu&"/i;
// Hàm của Postgres có tác dụng ra ngoài giao dịch chỉ đọc: ghi tệp trên máy chủ, mở kết nối khác, cắt phiên khác.
const REACH = new RegExp("\\b(?:lo_export|lo_import|dblink\\w*|pg_(?:terminate|cancel)_backend|pg_reload_conf"
  + "|pg_rotate_logfile|pg_promote|pg_switch_wal|pg_create_\\w+|pg_file_\\w+|pg_read_\\w*file|pg_ls_\\w+)\\s*\\(", "i");
/** Lỗi đọc dữ liệu đi từ nơi đọc tới lưới: mã và phần chi tiết của cơ sở dữ liệu, chữ do lưới dịch. */
export class DataFail extends Error {
  constructor(public code: string, public detail = "") {
    super(dataError(code, detail));
  }
}
/** Báo sớm khi câu tự viết không phải câu đọc. Chỉ để có lời nhắc tốt: lớp chặn thật nằm ở phía cơ sở dữ liệu. */
export function readsOnly(sql: string): boolean {
  if (HIDDEN.test(sql)) return false;
  const s = sql.replace(/\/\*[\s\S]*?\*\/|--[^\n]*|#[^\n]*/g, " ").trim();
  if (!/^(?:select|with|explain|show|describe|desc|values|table)\b/i.test(s)) return false;
  // Chữ trong nháy là dữ liệu, không phải lệnh.
  const bare = s.replace(/'[^']*'/g, "''");
  return !/\binto\s+(?:out|dump)file\b/i.test(bare) && !REACH.test(bare.replace(/"/g, ""))
    && (!/^with\b/i.test(s) || !/\b(?:insert\s+into|update\s+\S+\s+set|delete\s+from)\b/i.test(bare));
}
/** Cột có tên như thể giữ bí mật: hiện chấm cho tới khi bấm. */
export const secretColumn = (name: string) =>
  /pass(?:word|wd|code|phrase)?$|^pwd|secret|token|hash|salt|api_?key|private_?key|otp|cvv|card_?number/i.test(name);
