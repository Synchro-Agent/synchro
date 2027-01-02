// Tìm cơ sở dữ liệu trong một dự án, chạy ngay nơi dự án nằm: tệp SQLite và các địa chỉ kết nối ghi trong tệp cấu hình.
// Một mã cho workspace trên đám mây (máy chủ gửi nguyên tệp này cho node) và cho app trên máy Mac. Mật khẩu chỉ được
// đọc bên trong connOf(), nơi mở kết nối; danh sách trả về không bao giờ có nó. CommonJS thuần, không ghi gì.
"use strict";
const fs = require("fs"), path = require("path");

const SKIP = new Set(["node_modules", ".git", ".next", ".nuxt", ".venv", "venv", "__pycache__", ".cache", ".turbo",
  ".synchro", ".agents", "Pods", "DerivedData"]);
const DB_FILE = /\.(?:db|sqlite|sqlite3|db3)$/i;
const CONF = new RegExp("^(?:\\.env(?:\\.[\\w.-]+)?|schema\\.prisma|drizzle\\.config\\.[cm]?[jt]s|"
  + "(?:docker-)?compose(?:\\.[\\w-]+)?\\.ya?ml)$");
const MAGIC = "SQLite format 3\0";
const slash = (p) => p.split(path.sep).join("/");

function walk(root) {
  const dbs = [], conf = [];
  let seen = 0;
  const go = (d, depth) => {
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } // không đọc được thư mục: bỏ qua nó.
    for (const e of ents.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (++seen > 40000) return;
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 8 && !SKIP.has(e.name)) go(f, depth + 1); continue; }
      if (!e.isFile()) continue;
      if (DB_FILE.test(e.name) && dbs.length < 200 && isSqlite(f)) {
        const s = fs.statSync(f);
        dbs.push({ p: slash(path.relative(root, f)), s: s.size, m: Math.round(s.mtimeMs) });
      } else if (CONF.test(e.name) && conf.length < 60 && !/\.(?:example|sample|template|dist)$/.test(e.name)) {
        conf.push(slash(path.relative(root, f)));
      }
    }
  };
  go(root, 0);
  return { dbs, conf };
}
function isSqlite(f) {
  let fd;
  try {
    fd = fs.openSync(f, "r");
    const b = Buffer.alloc(16);
    return fs.readSync(fd, b, 0, 16, 0) === 16 && b.toString("latin1") === MAGIC;
  } catch { return false; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

const KIND = { "postgres:": "postgres", "postgresql:": "postgres", "mysql:": "mysql", "mariadb:": "mysql" };
const PORT = { postgres: 5432, mysql: 3306 };
// Mật khẩu viết nguyên dấu @ / # ? làm địa chỉ bị cắt sai chỗ: một khúc mật khẩu rơi vào tên máy hay tên cơ sở dữ liệu,
// là những thứ được hiện ra. Mã hóa lại phần trước dấu @ cuối cùng rồi mới đọc.
function parseUrl(v) {
  const read = (s) => { try { return new URL(s); } catch { return null; } }; // không phải địa chỉ.
  const u = read(v);
  if (u && !/@/.test(u.pathname + u.hash) && !/^[^=]*@/.test(u.search)) return u;
  const m = /^([a-z][a-z0-9+.-]*:\/\/)([^:@/?#]*):(.*)@((?:[\w.-]+|\[[\da-f:]+\])(?::\d+)?(?:[/?].*)?)$/i.exec(v);
  return m ? read(m[1] + m[2] + ":" + encodeURIComponent(m[3]).replace(/%25(?=[\da-f]{2})/gi, "%") + "@" + m[4]) : null;
}
function fromUrl(v) {
  const u = parseUrl(v);
  if (!u) return null;
  const kind = KIND[u.protocol];
  if (!kind || !u.hostname) return null;
  const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } }; // dấu % lẻ trong mật khẩu.
  return { kind, host: u.hostname, port: Number(u.port) || PORT[kind], db: dec(u.pathname.slice(1)),
    user: dec(u.username),
    pass: dec(u.password), ssl: /require|verify|true/.test(u.searchParams.get("sslmode") || u.searchParams.get("ssl")
      || "") };
}
const read = (root, p) => {
  try { return fs.readFileSync(path.join(root, p), "utf8").slice(0, 200000); } catch { return ""; } // vừa bị xóa.
};
function envVars(text) {
  const out = {};
  for (const l of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*=\s*(.*?)\s*$/.exec(l);
    if (!m) continue;
    const q = /^(["'])(.*?)\1/.exec(m[2]);
    out[m[1]] = q ? q[2] : m[2].replace(/\s+#.*$/, "");
  }
  // ${TÊN} trong giá trị trỏ tới biến khác cùng tệp.
  for (const k of Object.keys(out)) out[k] = out[k].replace(/\$\{?([A-Za-z_]\w*)\}?/g, (s, n) => out[n] ?? s);
  return out;
}
const PARTS = [["postgres", "POSTGRES_"], ["postgres", "PG"], ["mysql", "MYSQL_"], ["mysql", "MARIADB_"], ["", "DB_"]];
function fromParts(v) {
  const out = [];
  for (const [k, pre] of PARTS) {
    const g = (...n) => n.map((x) => v[pre + x]).find((x) => x);
    const host = g("HOST", "HOSTNAME", "SERVER"), db = g("DB", "DATABASE", "NAME"), user = g("USER", "USERNAME");
    if (!host || !db || /[/$]/.test(host)) continue;
    const hint = `${g("CONNECTION", "DRIVER", "TYPE", "DIALECT") || ""}${g("PORT") || ""}`;
    const kind = k || (/mysql|maria|3306/i.test(hint) ? "mysql" : /pg|postgres|5432/i.test(hint) ? "postgres" : "");
    if (kind) {
      out.push({ name: `${pre}HOST`, kind, host, port: Number(g("PORT")) || PORT[kind], db, user: user || "",
        pass: g("PASSWORD", "PASS") || "", ssl: false });
    }
  }
  return out;
}
/** Dịch vụ Postgres, MySQL khai trong docker-compose: đọc theo thụt dòng, đủ cho dạng thường gặp. */
function fromCompose(text) {
  const out = [];
  let cur = null;
  const flush = () => {
    if (!cur || !cur.kind) return;
    const e = cur.env, pg = cur.kind === "postgres";
    const user = pg ? e.POSTGRES_USER || "postgres" : e.MYSQL_USER || e.MARIADB_USER || "root";
    const plain = (s) => (s || "").replace(/^\$\{\w+:?-?(.*)\}$/, "$1");
    out.push({ name: cur.name, kind: cur.kind, host: "localhost", port: cur.port || PORT[cur.kind], user: plain(user),
      db: plain(pg ? e.POSTGRES_DB || user : e.MYSQL_DATABASE || e.MARIADB_DATABASE), ssl: false,
      pass: plain(pg ? e.POSTGRES_PASSWORD : user === "root" ? e.MYSQL_ROOT_PASSWORD : e.MYSQL_PASSWORD) });
  };
  for (const l of text.split(/\r?\n/)) {
    let m;
    if ((m = /^ {2}([\w.-]+):\s*$/.exec(l))) { flush(); cur = { name: m[1], env: {}, kind: "", port: 0 }; continue; }
    if (!cur) continue;
    if ((m = /^\s+image:\s*["']?([^\s"']+)/.exec(l))) {
      cur.kind = /postg|pgvector|timescale/i.test(m[1]) ? "postgres" : /mysql|mariadb/i.test(m[1]) ? "mysql" : "";
    } else if ((m = /^\s+-?\s*["']?((?:POSTGRES|MYSQL|MARIADB)_\w+)["']?\s*[:=]\s*["']?(.*?)["']?\s*$/.exec(l))) {
      cur.env[m[1]] = m[2];
    } else if ((m = /^\s+-\s*["']?(?:[\d.]+:)?(\d+):(?:5432|3306)\b/.exec(l))) cur.port = Number(m[1]);
  }
  flush();
  return out;
}
/** Mọi kết nối kèm mật khẩu: chỉ dùng bên trong tiến trình này. */
function conns(root, conf) {
  const env = {}, out = [];
  const add = (file, name, c) => {
    if (!c || out.some((x) => x.kind === c.kind && x.host === c.host && x.port === c.port && x.db === c.db)) return;
    out.push({ ...c, id: `${file}#${name}`, file, name });
  };
  const envs = conf.filter((p) => path.posix.basename(p).startsWith(".env"));
  for (const p of envs) {
    const v = envVars(read(root, p));
    for (const [k, x] of Object.entries(v)) { env[k] ??= x; add(p, k, fromUrl(x)); }
    for (const c of fromParts(v)) add(p, c.name, c);
  }
  for (const p of conf) {
    if (envs.includes(p)) continue;
    const t = read(root, p);
    if (/\.ya?ml$/.test(p)) { for (const c of fromCompose(t)) add(p, c.name, c); continue; }
    for (const m of t.matchAll(/["'`]((?:postgres(?:ql)?|mysql|mariadb):\/\/[^"'`\s]+)["'`]/g)) add(p, "url",
      fromUrl(m[1]));
  }
  return out;
}
const PRIVATE = new RegExp("^(?:10\\.|192\\.168\\.|169\\.254\\.|172\\.(?:1[6-9]|2\\d|3[01])\\.|f[cd][0-9a-f]{2}:)"
  + "|\\.(?:internal|local|lan)$|^[\\w-]+$", "i");
const LOCAL = /^(?:localhost|127\.0\.0\.1|\[?::1\]?|0\.0\.0\.0)$/i;
/** Có gì trong dự án: tệp SQLite và các kết nối, không kèm mật khẩu hay chính địa chỉ. */
function sources(root) {
  const { dbs, conf } = walk(root);
  return { files: dbs, conns: conns(root, conf).map(({ id, kind, host, port, db, user, file, name }) => ({ id, kind,
    host, port,
    db, user, file, name, place: LOCAL.test(host) ? "local" : PRIVATE.test(host) ? "private" : "public" })) };
}
function connOf(root, id) {
  return conns(root, walk(root).conf).find((c) => c.id === id) || null;
}
module.exports = { sources, connOf, isSqlite };

if (process.argv[1] === "data-run") {
  let r;
  try { r = sources(fs.realpathSync(process.cwd())); } catch (e) { r = { error: String((e && e.message) || e) }; }
  process.stdout.write(JSON.stringify(r));
}
