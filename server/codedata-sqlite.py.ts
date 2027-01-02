// Đọc một tệp SQLite trong workspace: mã Python chạy bằng python3 có sẵn trong image (thư viện chuẩn, không cài gì).
// Chỉ đọc theo bốn lớp độc lập: mở ở chế độ ro, query_only, bộ cấp quyền của SQLite chỉ cho SELECT / READ / hàm (không
// load_extension, không ATTACH), một câu lệnh mỗi lần. Quá năm giây thì ngắt. Lỗi trả về dạng mã, bản dịch ở giao diện.
import "server-only";

export const SQLITE_PY = String.raw`
import json, os, shutil, sqlite3, sys, tempfile, time

BUDGET = 1400000
CELL = 2000
q = json.loads(sys.stdin.read())

class Bad(Exception):
    pass

def out(o):
    sys.stdout.write(json.dumps(o, ensure_ascii=True, allow_nan=False))

def locate(rel):
    root = os.path.realpath(".")
    p = os.path.normpath(os.path.join(root, rel))
    if os.path.isabs(rel) or not p.startswith(root + os.sep) or os.path.realpath(p) != p or not os.path.isfile(p):
        raise Bad("gone")
    with open(p, "rb") as f:
        head = f.read(20)
    if head[:16] != b"SQLite format 3\0":
        raise Bad("damaged")
    return p, len(head) > 19 and head[18] == 2

def uri(p, more):
    return "file:" + p.replace("%", "%25").replace("?", "%3f").replace("#", "%23") + "?mode=ro" + more

def connect(p, wal, tmp):
    # Tệp WAL đã đóng gọn thì mở như không ai ghi: khỏi tạo tệp -shm trong dự án. Còn phần -wal chưa nhập thì chép cả
    # hai ra chỗ tạm rồi đọc bản chép, không đụng vào tệp của dự án.
    w = p + "-wal"
    if wal and os.path.exists(w) and os.path.getsize(w):
        if os.path.getsize(p) + os.path.getsize(w) > 200 * 1048576:
            raise Bad("walbig")
        if shutil.disk_usage(tmp).free < 2 * (os.path.getsize(p) + os.path.getsize(w)):
            raise Bad("walroom")
        c = os.path.join(tmp, "copy.db")
        shutil.copyfile(p, c)
        shutil.copyfile(w, c + "-wal")
        k = sqlite3.connect(c, timeout=2, isolation_level=None)
        k.execute("SELECT count(*) FROM sqlite_master").fetchone()
        return k
    return sqlite3.connect(uri(p, "&immutable=1" if wal else ""), uri=True, timeout=2, isolation_level=None)

SELECT, READ, FUNCTION, RECURSIVE, PRAGMA = 21, 20, 31, 33, 19
READS = {"table_info", "table_xinfo", "foreign_key_list", "index_list", "index_info"}

def guard(k):
    k.execute("PRAGMA query_only=ON")
    k.execute("PRAGMA trusted_schema=OFF")
    if hasattr(k, "setlimit"):
        k.setlimit(0, 20000000)
        k.setlimit(7, 0)
    def may(action, a, b, *_):
        if action in (SELECT, READ, RECURSIVE):
            return sqlite3.SQLITE_OK
        if action == FUNCTION and (b or "").lower() not in ("load_extension", "fts3_tokenizer"):
            return sqlite3.SQLITE_OK
        if action == PRAGMA and a in READS:
            return sqlite3.SQLITE_OK
        return sqlite3.SQLITE_DENY
    k.set_authorizer(may)
    # lower() của SQLite chỉ biết A-Z: tìm "đặng" phải thấy cả "Đặng".
    k.create_function("synchro_low", 1, lambda s: s.lower() if isinstance(s, str) else s, deterministic=True)
    end = time.monotonic() + float(q.get("seconds") or 5)
    k.set_progress_handler(lambda: 1 if time.monotonic() > end else 0, 5000)

def ident(s):
    return '"' + s.replace('"', '""') + '"'

def cell(v):
    if v is None or isinstance(v, bool):
        return v
    if isinstance(v, int):
        return v if abs(v) <= 9007199254740991 else str(v)
    if isinstance(v, float):
        return v if v == v and v not in (float("inf"), float("-inf")) else str(v)
    if isinstance(v, (bytes, memoryview)):
        return {"blob": len(v)}
    s = str(v).encode("utf-8", "replace").decode("utf-8")
    return s if len(s) <= CELL else {"text": s[:CELL], "size": len(s)}

def names(k):
    return [(r[0], r[1]) for r in k.execute("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') "
            "AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name")]

def columns(k, t):
    fk = {r[3]: {"table": r[2], "col": r[4]} for r in k.execute("PRAGMA foreign_key_list(" + ident(t) + ")")}
    r = [{"name": r[1], "type": (r[2] or "").lower(), "pk": bool(r[5]), "nn": bool(r[3]), "fk": fk.get(r[1])}
         for r in k.execute("PRAGMA table_xinfo(" + ident(t) + ")") if r[6] != 1]
    if not r:
        raise Bad("notable")
    return r

def where(cols, filters):
    known, parts, args = {c["name"] for c in cols}, [], []
    for f in (filters or [])[:20]:
        c, op, v = f.get("col"), f.get("op"), f.get("value", "")
        if c not in known:
            raise Bad("nocol")
        n = ident(c)
        try:
            num = float(v) if op in ("eq", "gt", "lt") else None
        except (TypeError, ValueError):
            num = None
        if op == "has":
            low = "lower" if str(v).isascii() else "synchro_low"
            parts.append("instr(" + low + "(CAST(" + n + " AS TEXT)), " + low + "(?)) > 0"); args.append(str(v))
        elif op == "eq":
            parts.append("(CAST(" + n + " AS TEXT) = ?" + (" OR " + n + " = ?)" if num is not None else ")"))
            args += [str(v)] + ([num] if num is not None else [])
        elif op in ("gt", "lt"):
            parts.append(n + (" > ?" if op == "gt" else " < ?")); args.append(num if num is not None else str(v))
        elif op == "empty":
            parts.append("(" + n + " IS NULL OR CAST(" + n + " AS TEXT) = '')")
        else:
            raise Bad("nocol")
    return (" WHERE " + " AND ".join(parts) if parts else ""), args

def take(cur, skip, limit):
    rows, size, more, cut = [], 0, False, False
    for _ in range(skip):
        if cur.fetchone() is None:
            break
    while True:
        r = cur.fetchone()
        if r is None:
            break
        if len(rows) >= limit:
            more = True
            break
        v = [cell(x) for x in r]
        size += len(json.dumps(v, ensure_ascii=True))
        if size > BUDGET and rows:
            more = cut = True
            break
        rows.append(v)
    return rows, more, cut

def main(tmp):
    p, wal = locate(q["file"])
    k = connect(p, wal, tmp)
    k.text_factory = lambda b: b.decode("utf-8", "replace")
    guard(k)
    op, start = q["op"], time.monotonic()
    ms = lambda: int((time.monotonic() - start) * 1000)
    if op == "tables":
        return {"tables": [{"name": n, "view": t == "view"} for n, t in names(k)][:2000]}
    if op == "query":
        cur = k.execute(q["sql"])
        if cur.description is None:
            raise Bad("denied")
        rows, more, cut = take(cur, int(q.get("offset") or 0), int(q["limit"]))
        return {"columns": [{"name": d[0], "type": "", "pk": False, "nn": False, "fk": None} for d in cur.description],
                "rows": rows, "more": more, "cut": cut, "ms": ms()}
    t = q["table"]
    if t not in {n for n, _ in names(k)}:
        raise Bad("notable")
    cols = columns(k, t)
    if op == "columns":
        return {"columns": cols}
    sql, args = where(cols, q.get("filters"))
    order = ""
    if q.get("sort"):
        if q["sort"] not in {c["name"] for c in cols}:
            raise Bad("nocol")
        order = " ORDER BY " + ident(q["sort"]) + (" DESC" if q.get("dir") == "desc" else " ASC")
    pick = ", ".join(ident(c["name"]) for c in cols)
    cur = k.execute("SELECT " + pick + " FROM " + ident(t) + sql + order + " LIMIT ? OFFSET ?",
                    args + [int(q["limit"]) + 1, int(q.get("offset") or 0)])
    rows, more, cut = take(cur, 0, int(q["limit"]))
    r = {"columns": cols, "rows": rows, "more": more, "cut": cut, "ms": ms()}
    if q.get("count"):
        # Đếm có trần: bảng hàng triệu dòng vẫn trả lời ngay.
        try:
            count = "SELECT count(*) FROM (SELECT 1 FROM " + ident(t) + sql + " LIMIT 100001)"
            r["total"] = k.execute(count, args).fetchone()[0]
        except sqlite3.OperationalError:
            r["total"] = None
    return r

tmp = tempfile.mkdtemp(prefix="synchro-data-")
try:
    out(main(tmp))
except Bad as e:
    out({"error": str(e)})
except sqlite3.Warning as e:
    out({"error": "one"})
except sqlite3.Error as e:
    m = str(e)
    has = lambda *w: any(x in m for x in w)
    code = "slow" if has("interrupted") else "locked" if has("locked") \
        else "damaged" if has("malformed", "not a database", "disk I/O", "unsupported file format") \
        else "denied" if has("not authorized", "authorization", "prohibited", "readonly", "query_only") \
        else "one" if has("one statement") else "big" if has("too big") else "sql"
    out({"error": code, "detail": m[:300] if code == "sql" else ""})
except (MemoryError, OverflowError):
    out({"error": "big"})
finally:
    shutil.rmtree(tmp, ignore_errors=True)
`;
