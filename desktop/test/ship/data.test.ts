// "Xem dữ liệu" trên máy Mac: chỉ đọc thật, chỉ trong thư mục đã cấp, câu nặng bị dừng mà app vẫn chạy.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { DataFail } from "../../../shared/datagrid/types";
import { CHAT, dataRig, noElectron, sqlite, walWriter } from "./datarig";

const code = (c: string) => (e: unknown) => {
  assert.equal((e as DataFail).code, c, String(e));
  return true;
};
const S = { file: "shop.db" };
const sha = (f: string) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const o = { skip: noElectron, timeout: 120_000 };

test("đọc: nguồn, bảng, kiểu ô, lọc, sắp xếp, đếm", o, async () => {
  const r = dataRig();
  try {
    fs.writeFileSync(path.join(r.root, ".env"), "DATABASE_URL=postgres://a:mat-khau-x@db.vi.du/kho\n");
    const s = await r.data.sources(CHAT);
    assert.deepEqual(s.files.map((f) => f.p), ["shop.db"]);
    assert.equal(s.conns[0].host, "db.vi.du");
    assert.ok(!JSON.stringify(s).includes("mat-khau-x"), "mật khẩu không ra khỏi tiến trình đọc");
    const { tables } = await r.data.tables(CHAT, S);
    assert.deepEqual(tables, [{ name: "orders", view: false }, { name: "top", view: true },
      { name: "users", view: false }]);
    const p = await r.data.rows(CHAT, S, { table: "users", offset: 0, limit: 200, count: true });
    assert.equal(p.total, 3);
    assert.deepEqual(p.rows[0], [1, "An", "h1", "9007199254740993", { blob: 3 }]);
    assert.ok(p.columns[0].pk && p.columns[1].nn);
    const q = await r.data.rows(CHAT, S, { table: "orders", offset: 0, limit: 2, sort: "total", dir: "desc" });
    assert.deepEqual(q.rows.map((x) => x[0]), [2, 1]);
    assert.deepEqual(q.columns[1].fk, { table: "users", col: "id" });
    assert.ok(q.more && (q.rows[0][3] as { size: number }).size === 5000);
    const f = async (col: string, op: "has" | "eq" | "gt" | "lt" | "empty", value = "") =>
      (await r.data.rows(CHAT, S, { table: "users", offset: 0, limit: 9, filters: [{ col, op, value }] }))
        .rows.map((x) => x[0]).join();
    assert.equal(await f("name", "has", "nh"), "2");
    assert.equal(await f("name", "has", "BÌ"), "2", "chữ có dấu cũng không phân biệt hoa thường");
    assert.equal(await f("id", "gt", "1"), "2,3");
    assert.equal(await f("big", "eq", "5"), "2");
    assert.equal(await f("name", "empty"), "3");
    assert.equal(await f("name", "has", "' OR 1=1 --"), "");
    await assert.rejects(f("1=1 OR id", "eq", "1"), code("nocol"));
    await assert.rejects(r.data.rows(CHAT, S, { table: "sqlite_master", offset: 0, limit: 9 }), code("notable"));
    const sum = "SELECT name, count(*) n FROM users GROUP BY 1 ORDER BY 1 DESC";
    assert.deepEqual((await r.data.query(CHAT, S, sum, 0, 1)).rows, [["Bình", 1]]);
    assert.equal(r.ports(), 1, "một tiến trình cho mọi câu hỏi");
  } finally { r.close(); }
});

test("không câu nào ghi được, kể cả khi vượt qua lớp nhắc sớm", o, async () => {
  const r = dataRig();
  try {
    const file = path.join(r.root, "shop.db"), before = sha(file), names = fs.readdirSync(r.root).join();
    for (const sql of ["INSERT INTO users(name) VALUES('x')", "UPDATE users SET name='x'", "DELETE FROM users",
      "DROP TABLE users", "CREATE TABLE z(a)", "CREATE TEMP TABLE z(a)", "VACUUM", "VACUUM INTO 'ra.db'",
      "ATTACH 'moi.db' AS m", "PRAGMA query_only=OFF", "PRAGMA journal_mode=WAL", "PRAGMA writable_schema=ON",
      "PRAGMA user_version=9", "REINDEX", "BEGIN", "WITH a AS (SELECT 1) INSERT INTO users(name) SELECT 'x' FROM a",
      "SELECT load_extension('x')", "SELECT writefile('a','b')", "SELECT fts3_tokenizer('a')",
      "SELECT 1; DROP TABLE users", "SELECT ';' ; DELETE FROM users", "SELECT 1 /* ; */ ; SELECT 2"]) {
      // Hỏi thẳng tiến trình đọc: đây là lớp cuối cùng, không dựa vào readsOnly() của tiến trình chính.
      await assert.rejects(r.data.reader.ask({ op: "query", file, sql, limit: 9 }), (e: DataFail) => {
        assert.ok(["denied", "one", "sql"].includes(e.code), `${sql}: ${e.code}`);
        return true;
      }, sql);
    }
    assert.equal(sha(file), before);
    assert.equal(fs.readdirSync(r.root).join(), names);
    await assert.rejects(r.data.query(CHAT, S, "DELETE FROM users", 0), code("denied"));
    assert.equal((await r.data.query(CHAT, S, "SELECT ';' AS a -- hết; thật\n;", 0)).rows[0][0], ";");
  } finally { r.close(); }
});

test("chỉ trong thư mục đã cấp, không đọc tệp bí mật", o, async () => {
  const r = dataRig();
  try {
    const out = path.join(r.dir, "ngoai.db");
    fs.copyFileSync(path.join(r.root, "shop.db"), out);
    fs.symlinkSync(out, path.join(r.root, "noi.db"));
    fs.symlinkSync(r.dir, path.join(r.root, "tm"));
    fs.copyFileSync(out, path.join(r.root, "cookies.sqlite"));
    for (const file of ["../ngoai.db", out, "noi.db", "tm/ngoai.db", "cookies.sqlite", ".", "", "khong-co.db"]) {
      await assert.rejects(async () => r.data.tables(CHAT, { file }), code("gone"), file);
    }
    const s = await r.data.sources(CHAT);
    assert.deepEqual(s.files.map((f) => f.p), ["shop.db"]);
    fs.writeFileSync(path.join(r.root, "gia.db"), "khong phai sqlite chut nao");
    await assert.rejects(r.data.tables(CHAT, { file: "gia.db" }), code("damaged"));
  } finally { r.close(); }
  const none = dataRig({ roots: [] });
  try {
    await assert.rejects(none.data.sources(CHAT), /chưa mở thư mục/);
  } finally { none.close(); }
});

test("WAL đang mở: thấy dữ liệu mới nhất, dự án không thêm hay đổi tệp nào", o, async () => {
  const r = dataRig();
  const file = path.join(r.root, "wal.db"), stop = await walWriter(file);
  try {
    const look = () => fs.readdirSync(r.root).map((f) => `${f}:${f.endsWith("-shm") ? "" : sha(path.join(r.root, f))}`);
    const before = look();
    assert.equal((await r.data.rows(CHAT, { file: "wal.db" }, { table: "t", offset: 0, limit: 5 })).rows[0][0], 42);
    assert.deepEqual(look(), before);
    assert.deepEqual(fs.readdirSync(path.join(r.dir, "tmp")), [], "bản chép tạm đã dọn");
  } finally { stop(); r.close(); }
});

test("câu chạy mãi bị dừng, câu sau vẫn trả lời; bảng triệu dòng lật được", o, async () => {
  const r = dataRig({ ms: 1500 });
  try {
    sqlite(path.join(r.root, "lon.db"), `CREATE TABLE t(id INTEGER PRIMARY KEY, v TEXT);
      WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x WHERE i<1000000)
      INSERT INTO t SELECT i,'d'||i FROM x;`);
    const L = { file: "lon.db" };
    const loop = "WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x) SELECT max(i) FROM x";
    await assert.rejects(r.data.query(CHAT, L, loop, 0), code("slow"));
    assert.equal((await r.data.tables(CHAT, L)).tables.length, 1, "tiến trình mới thay tiến trình bị dừng");
    assert.equal(r.ports(), 2);
    const endless = await r.data.query(CHAT, L, loop.replace("max(i)", "i"), 0, 100);
    assert.ok(endless.rows.length === 100 && endless.more);
    const p = await r.data.rows(CHAT, L, { table: "t", offset: 900_000, limit: 200, count: true });
    assert.equal(p.rows[0][0], 900_001);
    assert.equal(p.total, 100_001);
    const csv = await r.data.csv(CHAT, L, { table: "t" });
    assert.ok(csv.rows === 10_000 && csv.cut);
    const back = await r.data.csv(CHAT, S, { table: "orders" });
    assert.match(back.text, /^\ufeffid,user_id,total,note\r\n1,1,10.5,'=1\+1\r\n/);
  } finally { r.close(); }
});

test("Postgres của dự án: chạy bằng node của người dùng, thiếu node hay thư viện thì nói rõ", o, async () => {
  const r = dataRig();
  try {
    fs.writeFileSync(path.join(r.root, ".env"), "DATABASE_URL=postgres://a:mat-khau-x@127.0.0.1:1/kho\n");
    const conn = ".env#DATABASE_URL";
    await assert.rejects(r.data.tables(CHAT, { conn }), code("nodriver"));
    fs.mkdirSync(path.join(r.root, "node_modules/pg"), { recursive: true });
    fs.writeFileSync(path.join(r.root, "node_modules/pg/package.json"), '{"name":"pg"}');
    fs.writeFileSync(path.join(r.root, "node_modules/pg/index.js"), `exports.Client=class{on(){}async connect(){}
      async query(q){return /information_schema.tables/i.test(q.text)
        ?{fields:[{name:"s"},{name:"t"},{name:"y"}],rows:[["public","users","BASE TABLE"]]}:{fields:[],rows:[]}}
      async end(){}}`);
    assert.deepEqual((await r.data.tables(CHAT, { conn })).tables.map((t) => t.name), ["users"]);
  } finally { r.close(); }
  const none = dataRig({ env: { PATH: "/khong-co" } });
  try {
    await assert.rejects(none.data.tables(CHAT, { conn: ".env#A" }), code("nodriver"));
  } finally { none.close(); }
});
