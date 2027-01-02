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
// Hàm có tác dụng ra ngoài giao dịch chỉ đọc: ghi hay đọc tệp trên máy chủ, mở kết nối khác, cắt phiên khác, gửi đi,
// đổi thiết lập. Kèm hàm nhận cả câu SQL trong chuỗi: chúng chạy được các hàm còn lại mà tên chỉ nằm trong dấu nháy.
const REACH = new RegExp("\\b(?:lo_(?!get\\b)\\w+|dblink\\w*|pg_(?:terminate|cancel)_backend|pg_reload_conf"
  + "|pg_rotate_logfile|pg_promote|pg_switch_wal|pg_create_\\w+|pg_file_\\w+|pg_read_\\w*file|pg_ls_\\w+|pg_stat_file"
  + "|pg_stat_\\w*reset\\w*|pg_logical_\\w+|pg_replication_\\w+|pg_drop_\\w+|pg_copy_\\w+|pg_wal_replay_\\w+"
  + "|pg_import_\\w+|pg_notify|set_config|query_to_xml\\w*|cursor_to_xml\\w*|ts_stat|ts_rewrite|crosstab\\w*"
  + "|connectby|xpath_table|http|http_\\w+|query_export_to_s3|table_import_from_s3|load_file|sys_(?:exec|eval))\\s*\\(",
  "i");
// Cùng một câu, mỗi cơ sở dữ liệu thấy chuỗi và chú thích ở chỗ khác nhau: # là chú thích của MySQL mà là phép tính của
// Postgres, "…" là tên hay là chuỗi, \' có khi không đóng chuỗi. Câu chỉ được nhận khi đọc theo cách nào cũng sạch.
type Dialect = { hash: boolean; slash: boolean; text: boolean; nest: boolean; money: boolean };
const PG = { hash: false, text: false, money: true }, MY = { hash: true, nest: false, money: false };
const DIALECTS: Dialect[] = [
  { ...PG, slash: false, nest: true }, { ...PG, slash: true, nest: true },
  { ...PG, slash: false, nest: false, money: false },
  { ...MY, slash: true, text: true }, { ...MY, slash: true, text: false },
  { ...MY, slash: false, text: true }, { ...MY, slash: false, text: false },
];
/** Bỏ chú thích và chữ trong chuỗi, giữ tên (không kèm dấu bao) và từ khóa. */
function bareSql(s: string, d: Dialect): string {
  let out = "", i = 0;
  while (i < s.length) {
    const c = s[i], two = s.slice(i, i + 2);
    // MySQL chỉ coi -- là chú thích khi có khoảng trắng theo sau.
    if ((two === "--" && (!d.hash || /^(?:\s|$)/.test(s.slice(i + 2, i + 3)))) || (d.hash && c === "#")) {
      const end = s.indexOf("\n", i);
      i = end < 0 ? s.length : end;
      out += " ";
    } else if (two === "/*") {
      let deep = 1;
      for (i += 2; i < s.length && deep; i++) {
        const at = s.slice(i, i + 2);
        if (at === "*/") { deep--; i++; } else if (d.nest && at === "/*") { deep++; i++; }
      }
      out += " ";
    } else if (c === "'" || c === "\"" || c === "`") {
      const str = c === "'" || (c === "\"" && d.text);
      // E'…' của Postgres luôn hiểu gạch chéo ngược.
      const esc = str && (d.slash || (c === "'" && /(?:^|[^\w$])e$/i.test(s.slice(Math.max(0, i - 2), i))));
      const from = ++i;
      while (i < s.length && (s[i] !== c || s[i + 1] === c)) i += s[i] === c || (esc && s[i] === "\\") ? 2 : 1;
      out += str ? "''" : s.slice(from, i);
      i++;
    } else {
      const tag = d.money && c === "$" && !/[\w$]/.test(s[i - 1] ?? "")
        ? /^\$(?:[A-Za-z_]\w*)?\$/.exec(s.slice(i, i + 70)) : null;
      if (!tag) { out += c; i++; continue; }
      const end = s.indexOf(tag[0], i + tag[0].length);
      i = end < 0 ? s.length : end + tag[0].length;
      out += "''";
    }
  }
  return out.trim();
}
/** Lỗi đọc dữ liệu đi từ nơi đọc tới lưới: mã và phần chi tiết của cơ sở dữ liệu, chữ do lưới dịch. */
export class DataFail extends Error {
  constructor(public code: string, public detail = "") {
    super(dataError(code, detail));
  }
}
/** Câu tự viết có phải câu đọc không. Việc ghi bảng do giao dịch chỉ đọc chặn; ghi tệp trên máy chủ và gọi ra ngoài thì
 *  giao dịch đó không chặn, nên phải dừng ở đây. */
export function readsOnly(sql: string): boolean {
  if (HIDDEN.test(sql)) return false;
  const views = DIALECTS.map((d) => bareSql(sql, d));
  return views.some((s) => /^(?:select|with|explain|show|describe|desc|values|table)\b/i.test(s))
    && views.every((s) => !/\binto\s+(?:out|dump)file\b/i.test(s) && !REACH.test(s)
      && (!/^with\b/i.test(s) || !/\b(?:insert\s+into|update\s+\S+\s+set|delete\s+from)\b/i.test(s)));
}
/** Cột có tên như thể giữ bí mật: hiện chấm cho tới khi bấm. */
export const secretColumn = (name: string) =>
  /pass(?:word|wd|code|phrase)?$|^pwd|secret|token|hash|salt|api_?key|private_?key|otp|cvv|card_?number/i.test(name);
