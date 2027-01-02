// Đọc Postgres, MySQL từ trong workspace bằng thư viện mà chính dự án đã cài (Node: pg, postgres, mysql2; Python:
// psycopg, psycopg2, pymysql, mysqlclient): không cài thêm gì. Mã tự đọc mật khẩu ở tệp cấu hình của dự án, mở kết nối,
// đọc rồi đóng; thứ in ra chỉ có dữ liệu bảng và mã lỗi, không bao giờ có địa chỉ hay mật khẩu. Mọi lượt nằm trong giao
// dịch chỉ đọc, năm giây, một câu lệnh, kết thúc bằng ROLLBACK.

/** Phần Python, chạy khi dự án không có thư viện Node nào hợp: cùng yêu cầu và cùng dạng trả lời. */
const PY = String.raw`
import json, os, sys
q = json.loads(sys.stdin.read()); c = json.loads(os.environ.pop("SYNCHRO_DATA_CONN"))
def cell(v):
    if v is None or isinstance(v, (bool, float)) or (isinstance(v, int) and abs(v) <= 9007199254740991):
        return v
    if isinstance(v, (bytes, memoryview)): return {"blob": len(v)}
    s = json.dumps(v, ensure_ascii=False, default=str) if isinstance(v, (dict, list)) else str(v)
    return s if len(s) <= 2000 else {"text": s[:2000], "size": len(s)}
def done(o): print(json.dumps(o, default=str)); sys.exit(0)
pg, k, name = c["kind"] == "postgres", None, ""
for name in (["psycopg", "psycopg2"] if pg else ["pymysql", "MySQLdb"]):
    try: m = __import__(name); break
    except ImportError: m = None
if not m: done({"error": "nodriver"})
try:
    if pg: k = m.connect(host=c["host"], port=c["port"], user=c["user"], password=c["pass"], dbname=c["db"],
        connect_timeout=6, sslmode="require" if c["ssl"] else "prefer")
    else: k = m.connect(host=c["host"], port=c["port"], user=c["user"], password=c["pass"],
        database=c["db"], connect_timeout=6)
except Exception as e:
    t = str(e).lower()
    done({"error": "auth" if "password" in t or "denied" in t or "authentication" in t else "refused"})
cur = k.cursor()
try:
    if pg:
        cur.execute("SET default_transaction_read_only=on"); k.commit()
        cur.execute("SET TRANSACTION READ ONLY"); cur.execute("SET LOCAL statement_timeout=5000")
    else:
        try: cur.execute("SET SESSION max_execution_time=5000")
        except Exception: cur.execute("SET SESSION max_statement_time=5")
        cur.execute("START TRANSACTION READ ONLY")
    many = {"prepare": True} if name == "psycopg" else {}
    out = []
    for s in q["steps"]:
        # psycopg2 và mysqlclient gửi được nhiều câu trong một lần: có dấu chấm phẩy ở câu tự viết thì từ chối.
        if s.get("own") and name in ("psycopg2", "MySQLdb") and ";" in s["sql"]: done({"error": "one"})
        cur.execute(s["sql"], s["args"], **many) if s["args"] else cur.execute(s["sql"], **many)
        rows = [] if cur.description is None else [[cell(x) for x in r] for r in cur.fetchmany(s["max"])]
        out.append({"cols": [d[0] for d in cur.description or []], "rows": rows})
    k.rollback(); done({"out": out})
except Exception as e:
    t = str(e); l = t.lower()
    done({"error": "slow" if "timeout" in l or "execution time" in l or "interrupted" in l
        else "denied" if "read-only" in l or "read only" in l else "one" if "multiple commands" in l else "sql",
        "detail": t.split("\n")[0][:300]})
`;

export const DRIVER_JS = String.raw`"use strict";
const path = require("path"), fs = require("fs"), { spawnSync } = require("child_process");
const PY = ${JSON.stringify(PY)};
const box = { exports: {} };
new Function("module", "exports", "require", "process", process.argv[2])(box, box.exports, require, { argv: [] });
const root = fs.realpathSync(process.cwd());
let said = false;
const say = (o) => { if (!said) { said = true; fs.writeSync(1, JSON.stringify(o)); process.exit(0); } };
class Bad extends Error { constructor(code, detail) { super(code); this.code2 = code; this.detail = detail; } }
const BUDGET = 1400000;

const cell = (v) => {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) return v;
  if (typeof v === "bigint") return v.toString();
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { blob: v.length };
  const s = v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
  return s.length <= 2000 ? s : { text: s.slice(0, 2000), size: s.length };
};
// Nơi có thể đã cài thư viện: thư mục của tệp cấu hình, các thư mục cha tới gốc, và các gói nằm ngay dưới gốc.
function places(file) {
  const out = [];
  for (let d = path.dirname(path.join(root, file)); d.startsWith(root); d = path.dirname(d)) out.push(d);
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (e.isDirectory() && fs.existsSync(path.join(root, e.name, "node_modules"))) out.push(path.join(root, e.name));
  }
  return [...new Set(out)];
}
function driver(names, dirs) {
  for (const n of names) for (const d of dirs) {
    // Chỉ nhận gói nằm trong dự án, không lấy của máy.
    const at = path.join(d, "node_modules", n);
    if (fs.existsSync(path.join(at, "package.json"))) return [n, require(at)];
  }
  return null;
}
const wrong = (e) => {
  if (e instanceof Bad) return e;
  const m = String((e && e.message) || e), l = m.toLowerCase(), c = String((e && e.code) || "");
  const is = (code, text) => code.test(c) || text.test(l);
  if (is(/28p01|28000|er_access_denied/i, /password authentication|access denied|no password/)) return new Bad("auth");
  if (is(/econnrefused|enotfound|etimedout|ehostunreach|econnreset|connect_timeout|eai_again/i,
    /connection terminated|connect etimedout|timeout expired/)) return new Bad("refused");
  if (is(/57014|er_query_timeout/i, /statement (?:timeout|execution time)|max_statement_time|query read timeout/)) {
    return new Bad("slow");
  }
  if (/25006|er_cant_execute_in_read_only/i.test(c) || /read-only|read only/i.test(l)) return new Bad("denied");
  if (/multiple commands/i.test(l)) return new Bad("one");
  return new Bad("sql", m.split("\n")[0].slice(0, 300));
};

/** Mở kết nối; trả run(sql, args, max) → { cols, rows } và close(). */
async function openPg(c, dirs) {
  const d = driver(["pg", "postgres"], dirs);
  if (!d) return null;
  const ssl = { rejectUnauthorized: false };
  if (d[0] === "pg") {
    const { Client } = d[1];
    const NUM = new Set([20, 21, 23, 700, 701]);
    const types = { getTypeParser: (oid) => (v) => (v === null ? null : oid === 16 ? v === "t" || v === true
      : oid === 17 ? { blob: Math.max(0, (String(v).length - 2) / 2) }
      : NUM.has(oid) && Number.isSafeInteger(Number(v)) || oid === 701 || oid === 700 ? Number(v) : v) };
    const start = async (s) => {
      const k = new Client({ host: c.host, port: c.port, user: c.user, password: c.pass, database: c.db, types,
        connectionTimeoutMillis: 6000, query_timeout: 8000, ...(s ? { ssl } : {}) });
      k.on("error", () => {});
      await k.connect();
      return k;
    };
    // Máy chủ chỉ nhận kết nối mã hóa mà địa chỉ không ghi: thử lại có mã hóa.
    const needs = (e) => !c.ssl && /ssl|encryption|encrypted/i.test(String(e.message));
    const k = await start(c.ssl).catch((e) => (needs(e) ? start(true) : Promise.reject(e)));
    return {
      // rows: gửi theo giao thức mở rộng, máy chủ tự từ chối khi có hơn một câu lệnh.
      run: async (text, values) => {
        const r = await k.query({ text, values, rowMode: "array", rows: 5000 });
        const rows = (r.rows || []).map((x) => (Array.isArray(x) ? x : Object.values(x)));
        return { cols: (r.fields || []).map((f) => f.name), rows };
      },
      close: () => k.end(),
    };
  }
  const make = d[1].default || d[1];
  const k = make({ host: c.host, port: c.port, user: c.user, password: c.pass, database: c.db, max: 1,
    connect_timeout: 6, prepare: false, fetch_types: false, onnotice: () => {}, ...(c.ssl ? { ssl } : {}) });
  return {
    run: async (text, values) => {
      const r = await k.unsafe(text, values, { simple: false }).values();
      return { cols: (r.columns || []).map((f) => f.name), rows: [...r] };
    },
    close: () => k.end({ timeout: 2 }),
  };
}
async function openMy(c, dirs) {
  const d = driver(["mysql2"], dirs);
  if (!d) return null;
  const k = d[1].createConnection({ host: c.host, port: c.port, user: c.user, password: c.pass, database: c.db,
    multipleStatements: false, connectTimeout: 6000, dateStrings: true, supportBigNumbers: true,
    ...(c.ssl ? { ssl: { rejectUnauthorized: false } } : {}) });
  k.on("error", () => {});
  await new Promise((ok, no) => k.connect((e) => (e ? no(e) : ok())));
  return {
    // Đọc từng dòng và cắt kết nối khi đủ: câu không có LIMIT không kéo cả bảng về bộ nhớ.
    run: (sql, values, max = 5000) => new Promise((ok, no) => {
      const rows = [];
      let cols = [], full = false;
      const q = k.query({ sql, values, rowsAsArray: true });
      q.on("fields", (f) => { cols = (f || []).map((x) => x.name); });
      q.on("result", (r) => {
        if (full || !Array.isArray(r)) return;
        rows.push(r);
        if (rows.length >= max) { full = true; k.destroy(); ok({ cols, rows }); }
      });
      q.on("error", (e) => { if (!full) no(e); });
      q.on("end", () => { if (!full) ok({ cols, rows }); });
    }),
    close: () => k.destroy(),
  };
}
/** Python: gom các câu đã biết trước thành một lượt, vì mỗi lượt là một tiến trình. */
function openPy(c) {
  const bins = [".venv/bin/python", "venv/bin/python", "env/bin/python"].map((b) => path.join(root, b))
    .filter((b) => fs.existsSync(b));
  const steps = (list) => {
    let last = { error: "nodriver" };
    for (const bin of [...bins, "python3"]) {
      const r = spawnSync(bin, ["-c", PY], { cwd: root, input: JSON.stringify({ steps: list }), encoding: "utf8",
        timeout: 20000, maxBuffer: 64e6, env: { ...process.env, SYNCHRO_DATA_CONN: JSON.stringify(c) } });
      try { last = JSON.parse(r.stdout.trim().split("\n").pop()); }
      catch { last = { error: r.error ? "slow" : "nodriver" }; }
      if (last.error !== "nodriver") break;
    }
    if (last.error) throw new Bad(last.error, last.detail);
    return last.out;
  };
  const run = async (sql, args, max = 5000, own = false) => steps([{ sql, args: args || [], max, own }])[0];
  return { run, close() {}, py: true };
}

async function main() {
  const q = JSON.parse(fs.readFileSync(0, "utf8"));
  const c = box.exports.connOf(root, q.conn);
  if (!c) throw new Bad("gone");
  const pub = box.exports.sources(root).conns.find((x) => x.id === q.conn);
  if (pub && pub.place === "private" && !q.lan) throw new Bad("private");
  const pg = c.kind === "postgres", dirs = places(c.file);
  const k = (await (pg ? openPg(c, dirs) : openMy(c, dirs))) || openPy(c);
  const id = pg ? (s) => '"' + s.replace(/"/g, '""') + '"'
    : (s) => "\x60" + s.replace(/\x60/g, "\x60\x60") + "\x60";
  // Tham số: Postgres $1, MySQL ?, thư viện Python %s (dấu % trong câu của mình phải viết đôi).
  const ph = (n) => (k.py ? "%s" : pg ? "$" + n : "?");
  try {
    if (!k.py) {
      if (pg) {
        await k.run("SET default_transaction_read_only=on", []);
        await k.run("BEGIN READ ONLY", []);
        await k.run("SET LOCAL statement_timeout=5000", []);
      } else {
        await k.run("SET SESSION max_execution_time=5000", [])
          .catch(() => k.run("SET SESSION max_statement_time=5", []));
        await k.run("START TRANSACTION READ ONLY", []);
      }
    }
    const t0 = Date.now();
    const trim = (r, limit, skip = 0) => {
      const rows = [];
      let size = 0, cut = false;
      for (const x of r.rows.slice(skip)) {
        if (rows.length >= limit) break;
        const v = x.map(cell);
        size += JSON.stringify(v).length;
        if (size > BUDGET && rows.length) { cut = true; break; }
        rows.push(v);
      }
      return { rows, more: r.rows.length - skip > rows.length, cut, ms: Date.now() - t0 };
    };
    if (q.op === "query") {
      const sql = q.sql.trim().replace(/;\s*$/, ""), skip = q.offset || 0, want = skip + q.limit + 1;
      // Chú thích có dấu ! vẫn được MySQL chạy như lệnh, nên từ chối cả câu. Ghi ra tệp thì xét cả câu nguyên văn lẫn
      // câu đã bỏ chú thích: dấu mở chú thích nằm trong chuỗi '/*' giấu được phần sau nó.
      const file = /\binto\s+(?:out|dump)file\b/i;
      if (/\/\*M?!/i.test(sql) || file.test(sql) || file.test(sql.replace(/\/\*[^]*?\*\//g, " "))) {
        throw new Bad("denied");
      }
      let r;
      if (pg && /^(?:select|with|values|table)\b/i.test(sql) && !k.py) {
        await k.run("DECLARE synchro_c NO SCROLL CURSOR FOR " + sql, []);
        r = await k.run("FETCH " + want + " FROM synchro_c", []);
      } else r = await k.run(sql, [], want, true);
      const cols = r.cols.map((name) => ({ name, type: "", pk: false, nn: false, fk: null }));
      return { columns: cols, ...trim(r, q.limit, skip) };
    }
    const own = pg ? "table_schema NOT IN ('pg_catalog','information_schema')" : "table_schema = DATABASE()";
    const list = (await k.run("SELECT table_schema, table_name, table_type FROM information_schema.tables WHERE " + own
      + " ORDER BY table_schema, table_name LIMIT 2000", [])).rows
      .map(([s, t, ty]) => ({ s, t, name: !pg || s === "public" ? t : s + "." + t, view: /view/i.test(ty) }));
    if (q.op === "tables") return { tables: list.map(({ name, view }) => ({ name, view })) };
    const at = list.find((x) => x.name === q.table);
    if (!at) throw new Bad("notable");
    const cr = await k.run("SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE"
      + " table_schema = " + ph(1) + " AND table_name = " + ph(2) + " ORDER BY ordinal_position", [at.s, at.t]);
    const kr = await k.run(pg
      ? "SELECT u.column_name, c.constraint_type, r.table_name, r.column_name"
        + " FROM information_schema.table_constraints c JOIN information_schema.key_column_usage u"
        + " ON u.constraint_name = c.constraint_name AND u.table_schema = c.table_schema"
        + " AND u.table_name = c.table_name"
        + " LEFT JOIN information_schema.constraint_column_usage r ON c.constraint_type = 'FOREIGN KEY'"
        + " AND r.constraint_name = c.constraint_name AND r.constraint_schema = c.constraint_schema"
        + " WHERE c.table_schema = " + ph(1) + " AND c.table_name = " + ph(2)
      : "SELECT column_name, constraint_name, referenced_table_name, referenced_column_name"
        + " FROM information_schema.key_column_usage WHERE table_schema = " + ph(1) + " AND table_name = " + ph(2),
    [at.s, at.t]);
    const cols = cr.rows.map(([name, type, nul]) => {
      const mine = kr.rows.filter((x) => x[0] === name), f = mine.find((x) => x[2] && !/^PRIMARY/.test(x[1]));
      return { name, type: String(type), nn: nul === "NO", pk: mine.some((x) => /^PRIMARY/.test(x[1])),
        fk: f ? { table: f[2], col: f[3] } : null };
    });
    if (q.op === "columns") return { columns: cols };
    const known = new Set(cols.map((x) => x.name)), args = [], parts = [];
    const text = (n) => (pg ? "CAST(" + n + " AS TEXT)" : "CAST(" + n + " AS CHAR)");
    for (const f of q.filters || []) {
      if (!known.has(f.col)) throw new Bad("nocol");
      const n = id(f.col);
      if (f.op === "empty") { parts.push("(" + n + " IS NULL OR " + text(n) + " = '')"); continue; }
      args.push(f.value);
      const p = ph(args.length);
      const has = pg ? "position(lower(" + p + ") in lower(" + text(n) + ")) > 0"
        : "LOCATE(LOWER(" + p + "), LOWER(" + text(n) + ")) > 0";
      parts.push(f.op === "has" ? has : f.op === "eq" ? text(n) + " = " + p : n + (f.op === "gt" ? " > " : " < ") + p);
    }
    if (q.sort && !known.has(q.sort)) throw new Bad("nocol");
    const where = parts.length ? " WHERE " + parts.join(" AND ") : "";
    const from = " FROM " + (pg ? id(at.s) + "." : "") + id(at.t) + where;
    const order = q.sort ? " ORDER BY " + id(q.sort) + (q.dir === "desc" ? " DESC" : " ASC") : "";
    const r = await k.run("SELECT " + cols.map((x) => id(x.name)).join(", ") + from + order
      + " LIMIT " + (Math.floor(q.limit) + 1) + " OFFSET " + Math.floor(q.offset || 0), args, q.limit + 1);
    const page = { columns: cols, ...trim(r, q.limit) };
    if (q.count) {
      // Đếm quá lâu thì lưới chỉ không hiện tổng số dòng.
      page.total = await k.run("SELECT count(*) FROM (SELECT 1" + from + " LIMIT 100001) synchro_n", args)
        .then((x) => Number(x.rows[0][0]), () => null);
    }
    return page;
  } finally {
    await Promise.resolve(k.py ? 0 : k.run("ROLLBACK", [])).catch(() => {});
    await Promise.resolve(k.close()).catch(() => {});
  }
}
setTimeout(() => say({ error: "slow" }), 25000).unref();
process.on("uncaughtException", (e) => { const b = wrong(e); say({ error: b.code2, detail: b.detail }); });
main().then(say, (e) => { const b = wrong(e); say({ error: b.code2, detail: b.detail || "" }); });
`;
