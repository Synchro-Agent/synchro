// Đồ dùng cho bài thử khung Dữ liệu trên máy Mac: dự án mẫu với tệp SQLite thật, và tiến trình đọc chạy bằng chính
// Electron của app (node:sqlite có bộ cấp quyền từ bản Node của Electron, bản chạy bài thử thì chưa).
import { execFileSync, fork, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { LocalData, type DataPort } from "../../src/ship/data";
import type { Root } from "../../src/agent/fs/pathguard";
import { tmpDir } from "../agent/helpers";

const ROOT = process.env.SYNCHRO_DESKTOP_ROOT!;
const ELECTRON = path.join(ROOT, "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron");
export const noElectron = fs.existsSync(ELECTRON) ? false : "không có Electron";

export function port(): DataPort {
  const p = fork(path.join(process.env.SYNCHRO_TEST_OUT!, "data.process.js"), [],
    { execPath: ELECTRON, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
  return { send: (m) => p.send(m), onMessage: (f) => p.on("message", (m) => f(m as never)),
    onExit: (f) => p.on("exit", f), kill: () => p.kill("SIGKILL") };
}
export const sqlite = (file: string, sql: string) => execFileSync("/usr/bin/sqlite3", [file], { input: sql });

export const CHAT = "code-7";
export function dataRig(o: { ms?: number; env?: Record<string, string>; roots?: Root[] } = {}) {
  const dir = tmpDir("data"), root = path.join(dir, "du-an");
  fs.mkdirSync(root);
  sqlite(path.join(root, "shop.db"), `CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, password TEXT,
      big INTEGER, pic BLOB);
    CREATE TABLE orders(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), total REAL, note TEXT);
    CREATE VIEW top AS SELECT name FROM users;
    INSERT INTO users VALUES(1,'An','h1',9007199254740993,x'0001ff'),(2,'Bình',NULL,5,NULL),(3,'','h3',NULL,NULL);
    INSERT INTO orders VALUES(1,1,10.5,'=1+1'),(2,1,99,'${"d".repeat(5000)}'),(3,2,7,NULL);`);
  const roots = o.roots ?? [{ root, mode: "ro" }];
  let ports = 0;
  const data = new LocalData({ spawn: () => { ports++; return port(); }, tmp: path.join(dir, "tmp"), ms: o.ms,
    finder: () => fs.readFileSync(path.join(ROOT, "../shared/datawalk.cjs"), "utf8"),
    env: async () => o.env ?? { PATH: process.env.PATH ?? "" }, deny: [], roots: () => roots });
  return { dir, root, data, ports: () => ports, close: () => {
    data.reader.close();
    fs.rmSync(dir, { recursive: true, force: true });
  } };
}
/** Một chương trình khác đang mở tệp ở chế độ WAL, dữ liệu mới nhất còn nằm ở tệp -wal. */
export async function walWriter(file: string) {
  const p = spawn("/usr/bin/sqlite3", [file], { stdio: ["pipe", "pipe", "inherit"] });
  p.stdin.write("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE t(a); INSERT INTO t VALUES(42);\n"
    + "SELECT 'xong';\n");
  await new Promise<void>((ok) => p.stdout.on("data", (b: Buffer) => { if (/xong/.test(String(b))) ok(); }));
  return () => p.kill();
}
