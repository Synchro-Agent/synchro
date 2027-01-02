// Đọc một tệp SQLite trên máy Mac bằng node:sqlite, cùng luật với bản chạy trên đám mây (server/codedata-sqlite.py.ts):
// mở chỉ đọc, query_only, bộ cấp quyền chỉ cho SELECT / READ / hàm, một câu lệnh. Chạy trong tiến trình riêng
// (data.process.ts); quá giờ thì tiến trình chính dừng cả tiến trình, vì node:sqlite không ngắt giữa câu được.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { constants as C, DatabaseSync } from "node:sqlite";
import { DataFail, type Cell, type Column, type DataFilter, type DataPage } from "../../../shared/datagrid/types";

export type ReadAsk = {
  op: "tables" | "rows" | "count" | "query"; file: string; table?: string; sql?: string; sort?: string;
  dir?: "asc" | "desc"; filters?: DataFilter[]; offset?: number; limit?: number;
};
const BUDGET = 1_400_000, CELL = 2000, WAL_MAX = 200 * 1048576;
const READS = new Set(["table_info", "table_xinfo", "foreign_key_list", "index_list", "index_info"]);
const NOFUNC = new Set(["load_extension", "fts3_tokenizer"]);

function open(p: string, tmp: string): DatabaseSync {
  const head = Buffer.alloc(20), fd = fs.openSync(p, "r");
  try { fs.readSync(fd, head, 0, 20, 0); } finally { fs.closeSync(fd); }
  if (head.toString("latin1", 0, 16) !== "SQLite format 3\0") throw new DataFail("damaged");
  const o = { readOnly: true, allowExtension: false, timeout: 2000 }, wal = `${p}-wal`;
  if (head[18] !== 2) return new DatabaseSync(p, o);
  const size = fs.existsSync(wal) ? fs.statSync(wal).size : 0;
  if (!size) {
    // Tệp WAL đã đóng gọn: mở như không ai ghi, để không tạo tệp -shm trong dự án.
    const u = pathToFileURL(p);
    u.searchParams.set("immutable", "1");
    return new DatabaseSync(u, o);
  }
  // Còn phần chưa nhập: chép cả hai ra chỗ tạm rồi đọc bản chép, không đụng vào tệp của dự án.
  const all = fs.statSync(p).size + size;
  if (all > WAL_MAX) throw new DataFail("walbig");
  const st = fs.statfsSync(tmp);
  if (st.bavail * st.bsize < 2 * all) throw new DataFail("walroom");
  const copy = path.join(tmp, "copy.db");
  fs.copyFileSync(p, copy);
  fs.copyFileSync(wal, `${copy}-wal`);
  const k = new DatabaseSync(copy, { allowExtension: false, timeout: 2000 });
  k.prepare("SELECT count(*) FROM sqlite_master").all();
  return k;
}
function lock(k: DatabaseSync) {
  k.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF");
  k.setAuthorizer((action, a, b) => (action === C.SQLITE_SELECT || action === C.SQLITE_READ
    || action === C.SQLITE_RECURSIVE || (action === C.SQLITE_FUNCTION && !NOFUNC.has((b ?? "").toLowerCase()))
    || (action === C.SQLITE_PRAGMA && READS.has(a ?? "")) ? C.SQLITE_OK : C.SQLITE_DENY));
  // lower() của SQLite chỉ biết A-Z: tìm "đặng" phải thấy cả "Đặng".
  k.function("synchro_low", { deterministic: true }, (s) => (typeof s === "string" ? s.toLowerCase() : s));
}

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
function cell(v: unknown): Cell {
  if (v === null) return null;
  if (typeof v === "bigint") return v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : v.toString();
  if (typeof v === "number") return Number.isFinite(v) ? v : String(v);
  if (v instanceof Uint8Array) return { blob: v.length };
  const s = String(v);
  return s.length <= CELL ? s : { text: s.slice(0, CELL), size: s.length };
}
/** Còn câu lệnh nào sau dấu chấm phẩy đầu tiên không: prepare() lặng lẽ bỏ phần đó, người dùng cần được biết. */
export function hasMore(sql: string): boolean {
  const rest = sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g,
    (m) => (/^(?:--|\/\*)/.test(m) ? " " : "x"));
  return /;\s*[^\s;]/.test(rest);
}
function names(k: DatabaseSync) {
  return (k.prepare("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE "
    + "'sqlite\\_%' ESCAPE '\\' ORDER BY name").all() as { name: string; type: string }[])
    .map((r) => ({ name: r.name, view: r.type === "view" }));
}
function columns(k: DatabaseSync, t: string): Column[] {
  const fk = new Map((k.prepare(`PRAGMA foreign_key_list(${ident(t)})`).all() as
    { from: string; table: string; to: string | null }[]).map((r) => [r.from, { table: r.table, col: r.to }]));
  const r = (k.prepare(`PRAGMA table_xinfo(${ident(t)})`).all() as
    { name: string; type: string; notnull: number; pk: number; hidden: number }[]).filter((x) => x.hidden !== 1)
    .map((x) => ({ name: x.name, type: (x.type ?? "").toLowerCase(), pk: !!x.pk, nn: !!x.notnull,
      fk: fk.get(x.name) ?? null }));
  if (!r.length) throw new DataFail("notable");
  return r;
}
function where(cols: Column[], filters: DataFilter[] = []) {
  const known = new Set(cols.map((c) => c.name)), parts: string[] = [], args: (string | number)[] = [];
  for (const f of filters.slice(0, 20)) {
    if (!known.has(f.col)) throw new DataFail("nocol");
    const n = ident(f.col), v = String(f.value), num = v.trim() && Number.isFinite(Number(v)) ? Number(v) : null;
    if (f.op === "has") {
      const low = /^[\x00-\x7f]*$/.test(v) ? "lower" : "synchro_low";
      parts.push(`instr(${low}(CAST(${n} AS TEXT)), ${low}(?)) > 0`);
      args.push(v);
    }
    else if (f.op === "empty") parts.push(`(${n} IS NULL OR CAST(${n} AS TEXT) = '')`);
    else if (f.op === "eq") {
      parts.push(`(CAST(${n} AS TEXT) = ?${num === null ? "" : ` OR ${n} = ?`})`);
      args.push(v, ...(num === null ? [] : [num]));
    } else { parts.push(`${n} ${f.op === "gt" ? ">" : "<"} ?`); args.push(num ?? v); }
  }
  return { sql: parts.length ? ` WHERE ${parts.join(" AND ")}` : "", args };
}
function take(it: Iterable<unknown[]>, skip: number, limit: number) {
  const rows: Cell[][] = [];
  let size = 0, n = 0, more = false, cut = false;
  for (const r of it) {
    if (n++ < skip) continue;
    if (rows.length >= limit) { more = true; break; }
    const v = r.map(cell);
    size += JSON.stringify(v).length;
    if (size > BUDGET && rows.length) { more = cut = true; break; }
    rows.push(v);
  }
  return { rows, more, cut };
}
function run(k: DatabaseSync, q: ReadAsk): unknown {
  if (q.op === "tables") return { tables: names(k).slice(0, 2000) };
  const start = Date.now(), limit = q.limit ?? 200, offset = q.offset ?? 0;
  const st = (sql: string) => {
    const s = k.prepare(sql);
    s.setReturnArrays(true);
    s.setReadBigInts(true);
    return s;
  };
  if (q.op === "query") {
    if (hasMore(q.sql ?? "")) throw new DataFail("one");
    const s = st(q.sql ?? ""), cols = s.columns();
    if (!cols.length) throw new DataFail("denied");
    const got = take(s.iterate(), offset, limit);
    return { columns: cols.map((c) => ({ name: c.name, type: "", pk: false, nn: false, fk: null })), ...got,
      ms: Date.now() - start } satisfies DataPage;
  }
  const t = q.table ?? "";
  if (!names(k).some((x) => x.name === t)) throw new DataFail("notable");
  const cols = columns(k, t), w = where(cols, q.filters);
  if (q.op === "count") {
    // Đếm có trần: bảng hàng triệu dòng vẫn trả lời ngay.
    const [r] = st(`SELECT count(*) FROM (SELECT 1 FROM ${ident(t)}${w.sql} LIMIT 100001)`).all(...w.args);
    return Number((r as unknown[])[0]);
  }
  if (q.sort && !cols.some((c) => c.name === q.sort)) throw new DataFail("nocol");
  const order = q.sort ? ` ORDER BY ${ident(q.sort)} ${q.dir === "desc" ? "DESC" : "ASC"}` : "";
  const s = st(`SELECT ${cols.map((c) => ident(c.name)).join(", ")} FROM ${ident(t)}${w.sql}${order} LIMIT ? OFFSET ?`);
  return { columns: cols, ...take(s.iterate(...w.args, limit + 1, offset), 0, limit),
    ms: Date.now() - start } satisfies DataPage;
}
/** opened: gọi khi đã mở xong tệp, từ đó mới tính giờ của câu hỏi. tmp: thư mục riêng, dọn sau mỗi lần. */
export function readData(q: ReadAsk, tmp: string, opened: () => void): unknown {
  let k: DatabaseSync | null = null;
  try {
    k = open(q.file, tmp);
    opened();
    lock(k);
    return run(k, q);
  } catch (e) {
    if (e instanceof DataFail) throw e;
    const m = (e as Error).message, has = (...w: string[]) => w.some((x) => m.includes(x));
    const code = (e as NodeJS.ErrnoException).code === "ENOENT" || has("unable to open") ? "gone"
      : has("locked") ? "locked"
      : has("malformed", "not a database", "disk I/O", "unsupported file format") ? "damaged"
      : has("not authorized", "authorization", "prohibited", "readonly") ? "denied"
      : has("too big", "out of memory") ? "big" : "sql";
    throw new DataFail(code, code === "sql" ? m.slice(0, 300) : "");
  } finally {
    k?.close();
    for (const f of ["copy.db", "copy.db-wal", "copy.db-shm"]) fs.rmSync(path.join(tmp, f), { force: true });
  }
}
