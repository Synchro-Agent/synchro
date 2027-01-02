// "Xem dữ liệu", phần đọc: mã chạy trong workspace được chạy thật trên đĩa với tệp SQLite thật và thư viện Postgres,
// MySQL giả của một dự án mẫu. Trọng tâm: không câu nào ghi được, không đường nào ra ngoài dự án, mật khẩu không lộ.
// Chạy: node tests/api/codedata-read.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadTs } from "../lib/ts.mjs";

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 900));
};
const src = (p, name) => {
  const t = fs.readFileSync(p, "utf8").replace(/^import "server-only";$/m, "").replace(/^export /gm, "");
  return new Function(`${t}\nreturn ${name};`)();
};
const PY = src("server/codedata-sqlite.py.ts", "SQLITE_PY"), DRV = src("shared/datadriver.ts", "DRIVER_JS");
const FIND = fs.readFileSync("shared/datawalk.cjs", "utf8");
const m = await loadTs(["shared/datagrid/types", "shared/datagrid/csv"]);
const T = m["shared/datagrid/types"], C = m["shared/datagrid/csv"];
const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "codedata-")));
process.on("exit", () => fs.rmSync(ROOT, { recursive: true, force: true }));
const P = path.join(ROOT, "du-an");
fs.mkdirSync(P);
const sh = (f, sql) => execFileSync("python3", ["-c", "import sqlite3,sys;c=sqlite3.connect(sys.argv[1]);"
  + "c.executescript(sys.stdin.read());c.commit()", path.join(P, f)], { input: sql });
const lite = (b) => {
  const r = spawnSync("python3", ["-I", "-c", PY], { cwd: P, input: JSON.stringify({ limit: 100, ...b }),
    maxBuffer: 1e8 });
  try { return JSON.parse(r.stdout); } catch { return { crash: String(r.stderr).slice(-600) }; }
};
const sha = (f) => createHash("sha256").update(fs.readFileSync(path.join(P, f))).digest("hex");

console.log("1. SQLite: đọc");
sh("shop.db", `CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, password_hash TEXT, big INTEGER,
  pic BLOB);
  CREATE TABLE orders(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), total REAL, note TEXT);
  CREATE VIEW top AS SELECT name FROM users;
  CREATE TABLE "lạ ""tên"" [x]; --" ("cột 1" TEXT, "select" TEXT);
  INSERT INTO "lạ ""tên"" [x]; --" VALUES('a','b');
  INSERT INTO users VALUES(1,'An','h1',9007199254740993,x'0001ff'),(2,'Bình',NULL,5,NULL),(3,'','h3',NULL,NULL);
  INSERT INTO orders VALUES(1,1,10.5,'=1+1'),(2,1,99,'${"d".repeat(5000)}'),(3,2,7,NULL);`);
let r = lite({ op: "tables", file: "shop.db" });
ok(r.tables?.map((t) => t.name + (t.view ? "*" : "")).sort().join("|") === ["users", "orders", "top*",
  'lạ "tên" [x]; --'].sort()
  .join("|"), "bảng, khung nhìn, tên lạ", r);
r = lite({ op: "columns", file: "shop.db", table: "orders" });
ok(r.columns[0].pk && r.columns[1].fk?.table === "users" && r.columns[2].type === "real",
  "khóa chính, khóa ngoại, kiểu", r);
r = lite({ op: "rows", file: "shop.db", table: "users", count: true });
ok(r.total === 3 && r.rows[0][3] === "9007199254740993" && r.rows[0][4].blob === 3 && r.rows[1][1] === "Bình",
  "số lớn giữ đủ chữ số, BLOB là cỡ, tiếng Việt", r);
r = lite({ op: "rows", file: "shop.db", table: 'lạ "tên" [x]; --', sort: "select" });
ok(r.rows?.[0]?.join() === "a,b", "tên bảng có nháy và dấu chấm phẩy", r);
const f = (col, op, value) => lite({ op: "rows", file: "shop.db", table: "users", filters: [{ col, op,
  value }] }).rows?.map((x) => x[0])
  .join();
ok(f("name", "has", "bì") === "2" && f("id", "gt", "1") === "2,3" && f("id", "lt", "2") === "1" && f("big", "eq",
  "5") === "2"
  && f("name", "empty") === "3" && f("password_hash", "empty") === "2", "lọc: chứa, lớn hơn, nhỏ hơn, bằng, trống",
[f("name", "has", "bì"), f("id", "gt", "1"), f("big", "eq", "5")]);
ok(f("name", "has", "BÌ") === "2" && f("name", "has", "aN") === "1", "tìm không phân biệt hoa thường, cả chữ có dấu",
  [f("name", "has", "BÌ")]);
ok(f("name", "has", "' OR 1=1 --") === "", "giá trị lọc là tham số, không thành lệnh");
ok(lite({ op: "rows", file: "shop.db", table: "users", filters: [{ col: "1=1 OR id", op: "eq",
  value: "1" }] }).error === "nocol"
  && lite({ op: "rows", file: "shop.db", table: "users", sort: "id; DROP TABLE users" }).error === "nocol"
  && lite({ op: "rows", file: "shop.db", table: "sqlite_master" }).error === "notable",
    "tên cột, tên bảng phải có thật");
r = lite({ op: "rows", file: "shop.db", table: "orders", sort: "total", dir: "desc", limit: 2 });
ok(r.rows.map((x) => x[0]).join() === "2,1" && r.more && r.rows[0][3].size === 5000
  && r.rows[0][3].text.length === 2000,
  "sắp xếp, còn trang sau, ô dài bị cắt có ghi cỡ", r.rows.map((x) => x[0]));

console.log("2. SQLite: không câu nào ghi được");
const before = sha("shop.db"), names = fs.readdirSync(P).join();
const WRITES = ["INSERT INTO users(name) VALUES('x')", "UPDATE users SET name='x'", "DELETE FROM users",
  "DROP TABLE users",
  "CREATE TABLE z(a)", "ALTER TABLE users ADD b", "REPLACE INTO users(id,name) VALUES(1,'x')", "VACUUM",
    "VACUUM INTO 'ra.db'",
  "ATTACH 'moi.db' AS m", "ATTACH ':memory:' AS m", "DETACH main", "PRAGMA query_only=OFF",
    "PRAGMA journal_mode=DELETE",
  "PRAGMA writable_schema=ON", "PRAGMA user_version=9", "REINDEX", "ANALYZE", "BEGIN", "COMMIT", "SAVEPOINT a",
  "CREATE TEMP TABLE t(a)", "CREATE TRIGGER t AFTER INSERT ON users BEGIN SELECT 1; END",
  "WITH a AS (SELECT 1) INSERT INTO users(name) SELECT 'x' FROM a", "INSERT INTO users(name) VALUES('x') RETURNING id",
  "SELECT load_extension('x')", "SELECT writefile('a','b')", "SELECT readfile('/etc/passwd')", "SELECT edit('x')",
  "SELECT 1; DROP TABLE users", "SELECT fts3_tokenizer('a')"];
for (const sql of WRITES) {
  const x = lite({ op: "query", file: "shop.db", sql });
  ok(x.error && !x.rows, sql, x);
}
ok(sha("shop.db") === before && fs.readdirSync(P).join() === names, "tệp còn nguyên từng byte, không tệp nào mới",
  fs.readdirSync(P));
ok(lite({ op: "query", file: "shop.db", sql: "SELECT name FROM users WHERE id=1" }).rows[0][0] === "An"
  && lite({ op: "query", file: "shop.db", sql: "EXPLAIN QUERY PLAN SELECT * FROM users" }).rows.length > 0,
"câu SELECT, EXPLAIN của người dùng chạy được");

console.log("3. SQLite: đường dẫn và tệp xấu");
fs.copyFileSync(path.join(P, "shop.db"), path.join(ROOT, "ngoai.db"));
fs.symlinkSync(path.join(ROOT, "ngoai.db"), path.join(P, "noi.db"));
fs.symlinkSync(ROOT, path.join(P, "thu-muc"));
for (const bad of ["../ngoai.db", path.join(ROOT, "ngoai.db"), "noi.db", "thu-muc/ngoai.db", "du-an/../../ngoai.db",
  ".", ""]) {
  ok(lite({ op: "tables", file: bad }).error === "gone", `không ra khỏi dự án: ${bad || "(trống)"}`,
    lite({ op: "tables", file: bad }));
}
fs.writeFileSync(path.join(P, "gia.db"), "khong phai sqlite");
fs.writeFileSync(path.join(P, "hong.db"), Buffer.concat([fs.readFileSync(path.join(P, "shop.db")).subarray(0, 100),
  Buffer.alloc(9000, 0xff)]));
ok(lite({ op: "tables", file: "gia.db" }).error === "damaged" && lite({ op: "tables",
  file: "hong.db" }).error === "damaged",
  "tệp giả và tệp hỏng: báo rõ", [lite({ op: "tables", file: "hong.db" })]);
fs.copyFileSync(path.join(P, "shop.db"), path.join(P, "a?mode=rw&b#c%41.db"));
ok(lite({ op: "tables", file: "a?mode=rw&b#c%41.db" }).tables?.length === 4,
  "tên tệp có ký tự của URI không đổi được chế độ mở",
  lite({ op: "tables", file: "a?mode=rw&b#c%41.db" }));

console.log("4. SQLite: tệp WAL, bị khóa, bảng lớn");
{
  // Một tiến trình khác giữ tệp WAL mở với dữ liệu chưa nhập vào tệp chính.
  const hold = spawnSync("python3", ["-c", `
import sqlite3,os,subprocess,sys,hashlib,json
os.chdir(sys.argv[1]);c=sqlite3.connect("wal.db",isolation_level=None)
c.execute("PRAGMA journal_mode=WAL");c.execute("PRAGMA wal_autocheckpoint=0")
def ask(**b): return subprocess.run(["python3","-I","-c",sys.argv[2]],input=json.dumps(b),text=True,capture_output=True)
c.execute("CREATE TABLE t(a)");c.execute("INSERT INTO t VALUES(42)")
h=lambda:[hashlib.sha256(open(f,"rb").read()).hexdigest() for f in ("wal.db","wal.db-wal")]
a=h();r=ask(op="rows",file="wal.db",table="t",limit=5)
l=sqlite3.connect("khoa.db",isolation_level=None);l.execute("CREATE TABLE t(a)");l.execute("BEGIN EXCLUSIVE")
k=ask(op="tables",file="khoa.db")
print(json.dumps({"r":json.loads(r.stdout),"same":a==h(),"k":json.loads(k.stdout)}))`, P, PY], { encoding: "utf8" });
  const x = hold.stdout ? JSON.parse(hold.stdout) : { e: hold.stderr };
  ok(x.r?.rows?.[0]?.[0] === 42 && x.same, "WAL đang mở: đọc được dữ liệu mới nhất, tệp của dự án không đổi", x);
  ok(x.k?.error === "locked", "đang bị khóa: nói là bị khóa", x.k);
  sh("wal2.db", "PRAGMA journal_mode=WAL;CREATE TABLE t(a);INSERT INTO t VALUES(1);");
  const n = fs.readdirSync(P).length;
  ok(lite({ op: "rows", file: "wal2.db", table: "t" }).rows?.length === 1 && fs.readdirSync(P).length === n,
    "WAL đã đóng: không để lại tệp -shm trong dự án", fs.readdirSync(P));
}
{
  sh("lon.db", `CREATE TABLE t(id INTEGER PRIMARY KEY, v TEXT);
    WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x WHERE i<1000000)
    INSERT INTO t SELECT i,'dong '||i FROM x;
    CREATE TABLE nang(v TEXT); WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x WHERE i<900)
    INSERT INTO nang SELECT printf('%.*c', 3000, 'x') FROM x;`);
  let t = Date.now();
  r = lite({ op: "rows", file: "lon.db", table: "t", offset: 900000, limit: 200, count: true });
  ok(r.rows?.length === 200 && r.rows[0][0] === 900001 && r.total === 100001 && Date.now() - t < 5000,
    `một triệu dòng: trang giữa bảng trong ${Date.now() - t} ms, đếm có trần`, [r.total, r.error]);
  t = Date.now();
  r = lite({ op: "query", file: "lon.db", sql: "SELECT count(*) FROM t a, t b" });
  ok(r.error === "slow" && Date.now() - t < 9000, `câu quá nặng bị ngắt sau ${Date.now() - t} ms`, r);
  t = Date.now();
  r = lite({ op: "query", file: "lon.db",
    sql: "WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x) SELECT i FROM x" });
  ok(r.rows?.length === 100 && r.more && Date.now() - t < 3000, "đệ quy vô tận: chỉ lấy đủ một trang", r.error);
  r = lite({ op: "query", file: "lon.db",
    sql: "WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x) SELECT max(i) FROM x" });
  ok(r.error === "slow", "đệ quy vô tận phải tính hết: bị ngắt", r);
  r = lite({ op: "rows", file: "lon.db", table: "nang", limit: 900 });
  ok(r.cut && r.more && JSON.stringify(r).length < 1.6e6, "trang quá nặng thì cắt, còn dưới hạn đầu ra của workspace",
    r.rows?.length);
  ok(lite({ op: "query", file: "lon.db", sql: "SELECT zeroblob(999999999)" }).error === "big",
    "một ô quá lớn bị từ chối");
}

console.log("5. Tìm nguồn dữ liệu");
const SECRET = "bi-mat-9Kx2";
fs.writeFileSync(path.join(P, ".env"),
  `DATABASE_URL="postgres://app:${SECRET}@db.vi.du:6543/kho"\nMYSQL_HOST=127.0.0.1\n`
  + `MYSQL_DATABASE=shop\nMYSQL_USER=root\nMYSQL_PASSWORD=${SECRET}\nLAN_URL=postgres://a:${SECRET}@10.0.0.4/x\n`);
fs.writeFileSync(path.join(P, ".env.example"), "DATABASE_URL=postgres://mau:mau@mau/mau\n");
fs.mkdirSync(path.join(P, "node_modules/x"), { recursive: true });
fs.copyFileSync(path.join(P, "shop.db"), path.join(P, "node_modules/x/trong.db"));
const find = () => JSON.parse(spawnSync("node", ["-e", FIND, "data-run"], { cwd: P }).stdout);
r = find();
ok(r.files.some((x) => x.p === "shop.db") && !r.files.some((x) => /gia\.db|noi\.db|trong\.db|thu-muc/.test(x.p)),
  "tệp SQLite thật của dự án; bỏ tệp giả, liên kết, node_modules", r.files.map((x) => x.p));
ok(r.conns.map((x) => `${x.kind}:${x.host}:${x.port}:${x.place}`).join()
  === "postgres:db.vi.du:6543:public,postgres:10.0.0.4:5432:"
  + "private,mysql:127.0.0.1:3306:local", "kết nối trong .env, bỏ .env.example", r.conns);
ok(!JSON.stringify(r).includes(SECRET), "mật khẩu không có trong danh sách");

console.log("6. Postgres, MySQL qua thư viện của dự án");
// Thư viện giả ghi lại mọi câu nhận được và trả lời như máy chủ thật cho information_schema.
const FAKE = `const fs=require("fs");const LOG=process.cwd()+"/sql.log";
const log=(o)=>fs.appendFileSync(LOG,JSON.stringify(o)+"\\n");
const answer=(sql,v)=>{log({sql,v});const s=sql.toLowerCase();
const f=process.cwd()+"/loi.json",e=fs.existsSync(f)?JSON.parse(fs.readFileSync(f)):null;
if(e&&s.includes(e.at))throw Object.assign(new Error(e.message),{code:e.code});
if(s.includes("information_schema.tables"))
return{f:["s","t","y"],r:[["public","users","BASE TABLE"],["kho","hang","VIEW"]]};
if(s.includes("information_schema.columns"))
return{f:["c","d","n"],r:[["id","integer","NO"],["name","text","YES"],["org","integer","YES"]]};
if(s.includes("key_column_usage"))
return{f:["c","k","t","r"],r:[["id","PRIMARY KEY",null,null],["org","FOREIGN KEY","orgs","id"]]};
if(s.includes("count(*)"))return{f:["n"],r:[["2"]]};
if(/^(select|fetch|show|explain)/.test(s))
return{f:["id","name","org"],r:[[1,"An",new Date(0)],[2,{a:1},Buffer.from("abc")]]};return{f:[],r:[]}};`;
const mod = (n, code) => {
  fs.mkdirSync(path.join(P, "node_modules", n), { recursive: true });
  fs.writeFileSync(path.join(P, "node_modules", n, "package.json"), JSON.stringify({ name: n, main: "index.js" }));
  fs.writeFileSync(path.join(P, "node_modules", n, "index.js"), FAKE + code);
};
const db = (conn, b) => {
  fs.rmSync(path.join(P, "sql.log"), { force: true });
  const x = spawnSync("node", ["-e", DRV, "data-driver", FIND], { cwd: P, input: JSON.stringify({ limit: 100, conn,
    ...b }) });
  const log = fs.existsSync(path.join(P, "sql.log")) ? fs.readFileSync(path.join(P, "sql.log"),
    "utf8").trim().split("\n")
    .map((l) => JSON.parse(l)) : [];
  const raw = String(x.stdout) + String(x.stderr);
  try { return { ...JSON.parse(x.stdout), log, raw }; } catch { return { crash: String(x.stderr), log, raw }; }
};
const PG = ".env#DATABASE_URL", MY = ".env#MYSQL_HOST";
r = db(PG, { op: "tables" });
ok(r.error === "nodriver" || r.error === "refused", "chưa có thư viện: nói chưa có", r);
mod("pg", `exports.Client=class{constructor(o){this.o=o;log({open:{...o,types:0}})}on(){}async connect(){
  if(fs.existsSync(process.cwd()+"/ssl")&&!this.o.ssl)throw new Error("no pg_hba.conf entry for host, no encryption")}
  async query(q){log({ext:q.rows>0&&Array.isArray(q.values)});const a=answer(q.text,q.values);
  return{fields:a.f.map(name=>({name})),rows:a.r}}
  async end(){log({end:1})}}`);
r = db(PG, { op: "tables" });
ok(r.tables?.map((t) => t.name).join() === "users,kho.hang" && r.tables[1].view,
  "bảng của Postgres, có lược đồ khác public", r);
r = db(PG, { op: "rows", table: "kho.hang", sort: "name", dir: "desc", offset: 40, count: true,
  filters: [{ col: "name", op: "has", value: "x' OR 1=1" }, { col: "id", op: "gt", value: "3" }] });
const sqls = (x) => x.log.filter((l) => l.sql).map((l) => l.sql);
ok(/^SET default_transaction_read_only=on$/.test(sqls(r)[0]) && sqls(r)[1] === "BEGIN READ ONLY"
  && sqls(r)[2] === "SET LOCAL statement_timeout=5000" && sqls(r).at(-1) === "ROLLBACK",
    "giao dịch chỉ đọc, 5 giây, ROLLBACK", sqls(r));
const main = r.log.find((l) => l.sql?.includes("LIMIT 101"));
ok(main?.sql === 'SELECT "id", "name", "org" FROM "kho"."hang" WHERE position(lower($1) in lower(CAST("name" AS TEXT)))'
  + ' > 0 AND '
  + '"id" > $2 ORDER BY "name" DESC LIMIT 101 OFFSET 40' && main.v.join("|") === "x' OR 1=1|3",
    "lọc bằng tham số, tên được bao nháy", main);
ok(r.columns[0].pk && r.columns[2].fk.table === "orgs" && r.total === 2 && r.rows[0][2] === "1970-01-01T00:00:00.000Z"
  && r.rows[1][2].blob === 3 && r.rows[1][1] === '{"a":1}', "ngày, JSON, nhị phân thành chữ đọc được", r.rows);
ok(r.log.filter((l) => "ext" in l).every((l) => l.ext),
  "mọi câu đi theo giao thức mở rộng: máy chủ từ chối nhiều câu một lần");
r = db(PG, { op: "query", sql: "SELECT * FROM users;" });
ok(sqls(r).includes("DECLARE synchro_c NO SCROLL CURSOR FOR SELECT * FROM users")
  && sqls(r).includes("FETCH 101 FROM synchro_c"),
  "câu tự viết: lấy qua con trỏ, không kéo cả bảng", sqls(r));
ok(!r.raw.includes(SECRET), "mật khẩu không có trong đầu ra");
fs.writeFileSync(path.join(P, "ssl"), "");
r = db(PG, { op: "tables" });
ok(r.tables && r.log.filter((l) => l.open).length === 2 && r.log.filter((l) => l.open)[1].open.ssl,
  "máy chủ đòi mã hóa: thử lại có mã hóa", r);
fs.rmSync(path.join(P, "ssl"));
const bad = (e, conn = PG, b = { op: "rows", table: "users" }) => {
  fs.writeFileSync(path.join(P, "loi.json"), JSON.stringify(e));
  const x = db(conn, b);
  fs.rmSync(path.join(P, "loi.json"));
  return x;
};
ok(bad({ at: "limit 101", message: "canceling statement due to statement timeout", code: "57014" }).error === "slow",
  "quá 5 giây");
ok(bad({ at: "limit 101", message: "cannot execute INSERT in a read-only transaction",
  code: "25006" }).error === "denied", "máy chủ chặn ghi");
r = bad({ at: "begin", message: `password authentication failed for user "app" postgres://app:${SECRET}@db`,
  code: "28P01" });
ok(r.error === "auth" && !r.raw.includes(SECRET), "sai mật khẩu: nói sai, không kèm địa chỉ", r);
ok(bad({ at: "begin", message: "x", code: "ECONNREFUSED" }).error === "refused", "không kết nối được");
ok(db(".env#LAN_URL", { op: "tables" }).error === "private", "mạng riêng: nói rõ, không thử");
ok(db(".env#KHONG_CO", { op: "tables" }).error === "gone", "kết nối không có trong dự án thì không mở");
mod("mysql2", `const E=require("events");exports.createConnection=(o)=>{
  log({open:o});const k=new E();k.connect=(f)=>f();k.destroy=()=>log({destroy:1});
  k.query=(q)=>{const e=new E();setImmediate(()=>{try{
    const a=answer(q.sql,q.values);e.emit("fields",a.f.map(name=>({name})));
  for(const x of a.r)e.emit("result",x);e.emit("end")}catch(x){e.emit("error",x)}});return e};return k}`);
r = db(MY, { op: "rows", table: "public.users".slice(7), filters: [{ col: "name", op: "has", value: "a" }] });
ok(r.rows?.length === 2 && r.log.find((l) => l.open).open.multipleStatements === false
  && sqls(r).includes("START TRANSACTION READ ONLY")
  && sqls(r)[0].includes("max_execution_time=5000"), "MySQL: chỉ đọc, một câu mỗi lần, 5 giây", r);
ok(sqls(r).some((s) => s.startsWith("SELECT `id`, `name`, `org` FROM `users` WHERE LOCATE(LOWER(?)")),
  "MySQL: tên bao bằng dấu của nó", sqls(r));
r = db(MY, { op: "query", sql: "SELECT 1 INTO OUTFILE '/tmp/x'" });
ok(r.error === "denied" && !sqls(r).some((s) => /outfile/i.test(s)), "INTO OUTFILE không được gửi đi", r);
r = db(MY, { op: "query", sql: "SELECT '/*' INTO OUTFILE '/tmp/x' LINES TERMINATED BY '*/'" });
ok(r.error === "denied" && !sqls(r).some((s) => /outfile/i.test(s)), "dấu chú thích trong chuỗi không giấu được nó", r);
r = db(MY, { op: "query", sql: "SELECT * FROM users", limit: 1 });
ok(r.rows.length === 1 && r.more && r.log.some((l) => l.destroy),
  "MySQL: đủ dòng thì cắt kết nối, không đọc hết bảng", r);

console.log("6b. Mật khẩu viết nguyên dấu lạ trong địa chỉ");
{
  const Q = path.join(ROOT, "mat-khau-la"), at = { cwd: Q, encoding: "utf8" };
  fs.mkdirSync(Q);
  const urls = ["p@ss/w0rdXYZ", "99/w0rdXYZ", "p#w0rdXYZ", "p?w0rdXYZ", "12?w0rdXYZ", "a%2Fw0rdXYZ"];
  fs.writeFileSync(path.join(Q, ".env"), urls
    .map((p, i) => `U${i}=postgres://an:${p}@db${i}.example.com/kho${i}`).join("\n")
    + "\nU9=postgres://db9.example.com/kho9?mail=a@b.c\n");
  const list = spawnSync("node", ["-e", FIND, "data-run"], at).stdout;
  const got = JSON.parse(list).conns;
  const right = (i) => got.find((c) => c.id === `.env#U${i}` && c.host === `db${i}.example.com` && c.db === `kho${i}`);
  ok(urls.every((_, i) => right(i))
    && got.find((c) => c.id === ".env#U9")?.host === "db9.example.com", "máy và tên cơ sở dữ liệu đọc đúng", got);
  ok(!/w0rd|ss\/|XYZ/.test(list), "không khúc mật khẩu nào rơi vào danh sách", list);
  const box = { exports: {} };
  new Function("module", "exports", "require", "process", FIND)(box, box.exports, createRequire(import.meta.url),
    { argv: [] });
  const pass = (id) => box.exports.connOf(Q, id).pass;
  ok(pass(".env#U0") === "p@ss/w0rdXYZ" && pass(".env#U5") === "a/w0rdXYZ",
    "mật khẩu vẫn đọc đúng để mở kết nối");
}

console.log("7. Câu nhắc, CSV");
ok(["SELECT 1", "with a as (select 1) select * from a", "EXPLAIN SELECT 1", "show tables", "-- ghi chú\nselect 1",
  "SELECT 'delete from x'"]
  .every(T.readsOnly), "câu đọc được nhận");
ok(["INSERT INTO a VALUES(1)", "drop table a", "WITH a AS (SELECT 1) DELETE FROM b", "",
  "/* select */ update a set b=1",
  "SELECT 1 INTO OUTFILE 'x'", "COPY a TO '/tmp/x'", "CALL f()", "DO $$ $$"].every((s) => !T.readsOnly(s)),
    "câu ghi bị nhắc sớm");
for (const s of [
  "SELECT '/*', lo_export(1, '/tmp/x'), '*/'", "SELECT '--', lo_export(1, '/tmp/x')",
  "SELECT 1 # lo_export(1, '/tmp/x')",
  "SELECT E'\\'', lo_export(1, '/tmp/x'), ''", "SELECT $$'$$, lo_export(1, '/tmp/x'), $$'$$",
  "SELECT \"lo_export\"/**/(1, '/tmp/x')", "SELECT '/*' INTO OUTFILE '/tmp/p' LINES TERMINATED BY '*/'",
  "SELECT 1--1 INTO OUTFILE '/tmp/p'", "SELECT 'a\\'', 'b' INTO/**/OUTFILE '/tmp/p'",
  "SELECT \"'\", 1 INTO DUMPFILE '/tmp/p' -- '", "SELECT query_to_xml('select lo_export(1,''/x'')', true, true, '')",
  "SELECT * FROM crosstab('select 1')", "SELECT ts_stat('select dblink_exec(1)')", "SELECT load_file('/etc/passwd')",
  "SELECT pg_notify('a', 'b')", "SELECT http_post('http://a.example', 'x', 'y')",
  "SELECT /* /* */ lo_export(1,'x') -- */",
]) ok(!T.readsOnly(s), `hàm ghi ra ngoài giấu sau nháy hay chú thích: ${s}`);
ok(["SELECT 'into outfile' AS a", "# ghi chú\nSELECT 1", "SELECT \"it's\" AS a", "SELECT '#', \"b\" FROM t -- xong",
  "SELECT note FROM t WHERE note = 'gọi lo_export(1)'", "SELECT data #> '{a,b}' FROM t", "SELECT lo_get(5)",
  "SELECT '/* không phải chú thích' FROM t", "SELECT $1$ FROM t"].every((s) => T.readsOnly(s)
    || !console.log("   bị từ chối oan:", s)), "chữ trong nháy vẫn là dữ liệu, chú thích của mỗi loại đều nhận");
ok(C.csvRow(["=1+1", "+a", "-b", "@c", -5, 'a"b', "x,y", null,
  { blob: 3 }]) === `'=1+1,'+a,'-b,'@c,-5,"a""b","x,y",,[3 byte]\r\n`,
  "CSV: chữ giống công thức được vô hiệu, số âm giữ nguyên", C.csvRow(["=1+1", -5]));
ok(["password", "password_hash", "api_key", "accessToken", "SECRET"].every(T.secretColumn)
  && !["passenger", "name", "author", "monkey"].some(T.secretColumn), "nhận ra cột giữ bí mật");
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
