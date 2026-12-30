// "Xem dữ liệu" qua route thật và workspace chạy lệnh thật: tìm cơ sở dữ liệu, đọc bảng, câu tự viết, CSV, bảng một
// triệu dòng, người khác và khách. Phần đọc từng loại cơ sở dữ liệu ở codedata-read.test.mjs.
// Chạy: node tests/api/codedata.test.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { counter, openShip } from "../lib/shiplab.mjs";

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
const { ok, end } = counter();
const S = await openShip(), U = "/api/codedata";
const an = S.as("an@synchro.test"), binh = S.as("binh@synchro.test"), boss = S.as("lab@synchro.test");
const SID = 1001, PASS = crypto.randomBytes(12).toString("hex");
const go = (who, op, more = {}, sid = SID) => who.post(U, { op, sid, ...more });
const root = S.project(an.id, SID, { "package.json": "{}",
  ".env": `DATABASE_URL=postgres://app:${PASS}@db.vi-du.test:5432/quan\n` });
execFileSync("python3", ["-c", `import sqlite3
c=sqlite3.connect("quan.db")
c.executescript("CREATE TABLE lon(id INTEGER PRIMARY KEY, ten TEXT, gia REAL);CREATE TABLE nho(id INTEGER, ghi TEXT);")
c.executemany("INSERT INTO lon VALUES(?,?,?)", ((i, "Ly số %d" % i, i * 1.5) for i in range(1, 1000001)))
c.execute("INSERT INTO nho VALUES(1, '=HYPERLINK(1)')")
c.commit()`], { cwd: root });
const hash = () => crypto.createHash("sha256").update(fs.readFileSync(path.join(root, "quan.db"))).digest("hex");
const was = hash(), db = { file: "quan.db" };

console.log("1. Tìm và đọc");
let r = await go(an, "sources");
ok(r.s === 200 && JSON.stringify(r.j).includes("quan.db") && JSON.stringify(r.j).includes(".env#DATABASE_URL"),
  "thấy tệp SQLite và kết nối trong .env", r.j);
ok(!JSON.stringify(r.j).includes(PASS), "mật khẩu không rời workspace");
r = await go(an, "tables", db);
ok(r.j.tables?.map((t) => t.name).sort().join() === "lon,nho", "danh sách bảng", r.j);
r = await go(an, "columns", { ...db, table: "lon" });
ok(r.j.columns?.length === 3 && r.j.columns[0].pk, "cột của bảng", r.j);

console.log("2. Một triệu dòng");
const timed = async (n, more) => {
  const t = Date.now(), x = await go(an, n, { ...db, ...more });
  return [x, Date.now() - t];
};
let [x, ms] = await timed("rows", { table: "lon", limit: 100, count: true });
ok(x.s === 200 && x.j.rows.length === 100 && x.j.total === 100_001 && x.j.more && ms < 6000,
  "trang đầu; đếm tới 100.000 rồi thôi",
  [ms, x.j.total ?? x.j]);
[x, ms] = await timed("rows", { table: "lon", limit: 100, offset: 999_950 });
ok(x.j.rows?.length === 50 && !x.j.more && x.j.rows[49][0] === 1_000_000 && ms < 6000, "trang cuối", [ms, x.j]);
[x] = await timed("rows", { table: "lon", limit: 1e9 });
ok(x.j.rows?.length === 200, "đòi cả bảng một lần: chỉ nhận một trang", x.j.rows?.length);
[x, ms] = await timed("query", { sql: "SELECT count(*) FROM lon a, lon b, lon c" });
ok(x.s === 422 && x.j.data.code === "slow" && ms < 12_000, "câu chạy mãi bị dừng sau vài giây", [ms, x]);
[x] = await timed("query", { sql: "SELECT * FROM lon" });
ok(x.j.rows?.length === 200 && x.j.more, "câu tự viết cũng theo trang", x.j.rows?.length);
[x] = await timed("csv", { table: "lon" });
ok(x.j.rows === 10_000 && x.j.cut && x.j.text.startsWith("\ufeffid,ten,gia\r\n"), "CSV dừng ở 10.000 dòng và nói rõ",
  [x.s, x.j.rows, x.j.cut]);
[x] = await timed("csv", { table: "nho" });
ok(x.j.text.includes("1,'=HYPERLINK(1)\r\n"), "CSV: ô giống công thức bị vô hiệu", x.j);

console.log("3. Không ghi được, không ra ngoài");
for (const sql of ["DELETE FROM lon", "UPDATE lon SET ten=''", "DROP TABLE nho", "SELECT 1; DROP TABLE nho",
  "WITH a AS (SELECT 1) DELETE FROM lon", "PRAGMA journal_mode=DELETE", "ATTACH 'moi.db' AS m", "VACUUM",
  "SELECT 1 /*!50000 INTO OUTFILE '/tmp/x' */", "SELECT 1 /*M! INTO DUMPFILE '/tmp/x' */",
  "SELECT pg_read_file('/etc/passwd')", 'SELECT "pg_read_file"(\'/etc/passwd\')', "SELECT pg_read_file/**/('/x')",
  'SELECT U&"pg\\005fread_file"(\'/etc/passwd\')', "SELECT * FROM dblink('host=x','select 1') AS t(a int)",
  "SELECT lo_export(1,'/tmp/x')", "SELECT pg_terminate_backend(1)", "SELECT load_extension('x')", "", "x"]) {
  const y = await go(an, "query", { ...db, sql });
  ok(y.s === 422 && !y.j.rows, `từ chối: ${sql || "(trống)"}`, y);
}
ok(hash() === was && fs.readdirSync(root).sort().join() === ".env,package.json,quan.db", "tệp còn nguyên từng byte");
S.project(binh.id, SID, { "cua-binh.txt": "x" });
fs.copyFileSync(path.join(root, "quan.db"), path.join(S.L.tmp, "ws", binh.id, `s${SID}`, "binh.db"));
for (const file of [`../../${binh.id}/s${SID}/binh.db`, path.join(S.L.tmp, "ws", binh.id, `s${SID}`, "binh.db"),
  "../x.db",
  ".env", "."]) {
  const y = await go(an, "tables", { file });
  ok(y.s === 422 && !y.j.tables, `không mở: ${file.slice(0, 40)}`, y);
}
r = await go(an, "tables", { conn: ".env#DATABASE_URL" });
ok(r.s === 422 && r.j.data.code === "nodriver" && !JSON.stringify(r.j).includes(PASS),
  "dự án chưa cài thư viện: nói rõ để mời thêm", r);
r = await go(an, "tables", { conn: `postgres://a:b@localhost/x` });
ok(r.s === 422 && r.j.data.code === "gone", "địa chỉ tự gõ không được nhận, chỉ kết nối có trong dự án", r);

console.log("4. Người khác, khách");
ok((await go(binh, "tables", db)).s === 422, "phiên cùng số của người khác là dự án khác");
ok((await S.post("", U, { op: "sources", sid: SID })).s === 401, "chưa đăng nhập");
ok((await an.post(U, { op: "sources", sid: SID }, { origin: "https://ke-xau.test" })).s === 403, "trang khác gọi thay");
for (const sid of ["../1", 0, -4, 1.5, null]) ok((await go(an, "sources", {}, sid)).s === 400, `số phiên lạ: ${sid}`);
ok((await go(an, "xoa", db)).s === 400 && (await go(an, "tables")).s === 400, "thao tác lạ, thiếu nguồn");
S.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(binh.id);
ok((await go(binh, "sources")).s >= 401, "tài khoản bị khóa");
await S.pair(boss, 2001, root);
ok((await go(boss, "sources", {}, 2001)).s === 409 && !S.mac.calls.length,
  "phiên trên máy Mac: dữ liệu không đi qua máy chủ");
end();
