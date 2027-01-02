// Nhìn và đọc một dự án để đưa lên web hay xem dữ liệu: chạy ngay nơi dự án nằm. Một mã cho hai nơi: trong workspace
// trên đám mây máy chủ gửi nguyên tệp này cho node (server/codeship.ts), trên máy Mac app nhập nó (desktop/src/ship/).
// CommonJS thuần, chỉ dùng node:fs, node:path, node:crypto. Mọi hàm nhận gốc dự án (đã là đường dẫn thật) và trả dữ
// liệu thường; không theo liên kết tượng trưng, không ra khỏi gốc, không ghi gì.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");

// Thư mục không bao giờ là sản phẩm và rất nhiều tệp.
const SKIP = new Set(["node_modules", ".git", ".next", ".nuxt", ".svelte-kit", ".venv", "venv", "__pycache__", ".cache",
  ".turbo", ".synchro", ".agents", ".parcel-cache", ".angular", "coverage", ".idea", ".vscode", "Pods", "DerivedData"]);
// Nơi công cụ dựng trang để kết quả.
const OUT = ["dist", "build", "out", ".output/public", "_site", "public"];
const MAX = 6000, DEPTH = 7;
const slash = (p) => p.split(path.sep).join("/");

/** Đường tương đối → đường thật nằm trong gốc, hoặc ném lỗi. Mọi đoạn đường phải là thư mục / tệp thật. */
function inside(root, rel) {
  if (typeof rel !== "string" || rel.includes("\0") || path.isAbsolute(rel)) throw new Error("bad path");
  const p = path.resolve(root, rel);
  if (p !== root && !p.startsWith(root + path.sep)) throw new Error("outside");
  let cur = root;
  for (const seg of path.relative(root, p).split(path.sep)) {
    if (!seg) continue;
    cur = path.join(cur, seg);
    if (fs.lstatSync(cur).isSymbolicLink()) throw new Error("symlink");
  }
  return p;
}
/** Mọi tệp dưới một thư mục: đường tương đối với gốc, cỡ, giờ sửa. all: không bỏ thư mục nào (kết quả dựng sẵn). */
function walk(root, dir, all) {
  const out = [];
  let more = false;
  const go = (d, depth) => {
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } // không đọc được thư mục: bỏ qua nó.
    for (const e of ents.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (out.length >= MAX) { more = true; return; }
      const f = path.join(d, e.name);
      if (e.isDirectory()) {
        const skip = all ? e.name === "node_modules" || e.name === ".git" : SKIP.has(e.name);
        if (!skip && depth < DEPTH + (all ? 5 : 0)) go(f, depth + 1);
      } else if (e.isFile()) {
        let s;
        try { s = fs.lstatSync(f); } catch { continue; } // vừa bị xóa.
        out.push({ p: slash(path.relative(root, f)), s: s.size, m: Math.round(s.mtimeMs) });
      }
    }
  };
  go(inside(root, dir), 0);
  return { files: out, more };
}
const readText = (root, rel, max) => {
  try {
    const f = inside(root, rel), s = fs.statSync(f);
    return s.isFile() && s.size <= max ? fs.readFileSync(f, "utf8") : null;
  } catch { return null; } // không có tệp đó.
};

// Định tuyến theo đường dẫn: trong khung cô lập trình duyệt không cho đổi đường dẫn.
const ROUTER = [["react-router", /\b(?:BrowserRouter|createBrowserRouter)\b/],
  ["vue-router", /\bcreateWebHistory\s*\(/],
  ["angular", /\bprovideRouter\s*\(|RouterModule\.forRoot\(/], ["wouter", /from\s+["']wouter["']/],
  ["tanstack", /from\s+["']@tanstack\/react-router["']/]];
const HASHED = new RegExp("createHashRouter|HashRouter|createWebHashHistory|withHashLocation|useHashLocation|"
  + "useHash\\s*:\\s*true|createHashHistory");
// Dấu hiệu cần máy chủ của ngôn ngữ khác, theo tên tệp; tệp khai gói thì đọc cả chữ để biết khung nào.
const SIGN = new RegExp("(?:^|/)(?:manage\\.py|requirements\\.txt|pyproject\\.toml|Pipfile|Gemfile|composer\\.json|"
  + "artisan|go\\.mod|pom\\.xml|Cargo\\.toml|[\\w-]+\\.php)$");
const SIGN_TEXT = /\.(?:txt|toml)$|Pipfile$|Gemfile$|composer\.json$/;
const SRC = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/;
const CONFIG = /^(?:next|nuxt|svelte|astro|vite|vue|angular|gatsby-config|remix)\.?(?:config)?\.(?:[cm]?[jt]s|json)$/;

/** Dự án có gì: tệp, các gói (package.json), thư mục kết quả, dấu hiệu cần máy chủ. Không trả nội dung tệp nào ngoài
 *  package.json và tệp cấu hình của công cụ dựng trang. */
function look(root) {
  const { files, more } = walk(root, ".", false);
  const dirOf = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ".");
  const has = new Set(files.map((f) => f.p));
  const at = (d, n) => (d === "." ? n : `${d}/${n}`);
  const isOut = (p) => OUT.some((o) => p === o || p.startsWith(`${o}/`) || p.includes(`/${o}/`));
  const projects = [];
  for (const f of files) {
    if (path.posix.basename(f.p) !== "package.json" || projects.length >= 20 || isOut(f.p)) continue;
    let j;
    // package.json hỏng: không dựng được, bỏ qua.
    try { j = JSON.parse(readText(root, f.p, 200000) ?? ""); } catch { continue; }
    const dir = dirOf(f.p), under = (p) => dir === "." || p.startsWith(`${dir}/`);
    const src = files.filter((x) => under(x.p) && !isOut(dir === "." ? x.p : x.p.slice(dir.length + 1)));
    const router = [];
    let hashed = false, seen = 0;
    for (const x of src) {
      if (!SRC.test(x.p) || x.s > 300000 || ++seen > 400) continue;
      const t = readText(root, x.p, 300000) ?? "";
      if (HASHED.test(t)) hashed = true;
      for (const [what, re] of ROUTER) {
        const m = re.exec(t);
        if (m) router.push({ p: x.p, line: t.slice(0, m.index).split("\n").length, what });
      }
    }
    const config = {};
    for (const x of src) {
      const n = path.posix.basename(x.p);
      if (dirOf(x.p) === dir && CONFIG.test(n)) config[n] = readText(root, x.p, 30000) ?? "";
    }
    const lock = [["bun.lockb", "bun"], ["bun.lock", "bun"], ["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"],
      ["package-lock.json", "npm"]].find(([n]) => has.has(at(dir, n)));
    projects.push({ dir, name: typeof j.name === "string" ? j.name.slice(0, 80) : "",
      build: typeof j.scripts?.build === "string" ? j.scripts.build.slice(0, 400) : "",
      deps: Object.keys({ ...j.dependencies, ...j.devDependencies }).slice(0, 400), lock: lock ? lock[1] : "",
      modules: fs.existsSync(path.join(root, dir, "node_modules")), config,
      srcAt: Math.max(0, ...src.map((x) => x.m)), router: hashed ? [] : router.slice(0, 5) });
  }
  const outs = [];
  for (const f of files) {
    if (path.posix.basename(f.p) !== "index.html" || outs.length >= 20) continue;
    const d = dirOf(f.p), o = OUT.find((x) => d === x || d.endsWith(`/${x}`));
    if (!o) continue;
    const base = d === o ? "." : d.slice(0, -o.length - 1);
    const w = walk(root, d, true);
    const bytes = w.files.reduce((n, x) => n + x.s, 0);
    outs.push({ dir: d, base, at: f.m, files: w.files.length, bytes, more: w.more });
  }
  const sign = files.filter((f) => !isOut(f.p) && SIGN.test(f.p)).slice(0, 30)
    .map((f) => ({ p: f.p, text: SIGN_TEXT.test(f.p) ? readText(root, f.p, 60000) ?? "" : "" }));
  const env = files.filter((f) => /(?:^|\/)\.env(?:\.[\w.-]+)?$/.test(f.p)
    && !/\.(?:example|sample|template|dist)$/.test(f.p));
  const pages = files.filter((f) => /\.(?:html?|svg)$/i.test(f.p) && !isOut(f.p)).slice(0, 200);
  return { files: files.length, more, projects, outs, pages, sign, env: env.map((f) => f.p).slice(0, 20) };
}

/** Mã băm của từng tệp trong danh sách đường dẫn (hay của cả thư mục). */
function hash(root, rels) {
  return rels.map((p) => {
    try {
      const f = inside(root, p), s = fs.lstatSync(f);
      if (!s.isFile()) return null;
      return { p, s: s.size, h: crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex") };
    } catch { return null; } // tệp vừa bị xóa: danh sách khác đi, bên gọi tự thấy.
  }).filter(Boolean);
}
/** Từng khúc tệp dạng base64: [{ p, o, n }]. */
function chunks(root, items) {
  return items.map(({ p, o, n }) => {
    let fd;
    try {
      fd = fs.openSync(inside(root, p), fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
      const b = Buffer.alloc(n), got = fs.readSync(fd, b, 0, n, o);
      return b.subarray(0, got).toString("base64");
    } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
  });
}
module.exports = { look, walk, hash, chunks, inside, OUT };

// Trong workspace: node -e "<tệp này>" < {"op": …}; một dòng JSON ra stdout.
if (process.argv[1] === "ship-run") {
  let s = "";
  process.stdin.setEncoding("utf8").on("data", (c) => { s += c; }).on("end", () => {
    let r;
    try {
      const b = JSON.parse(s), root = fs.realpathSync(process.cwd());
      r = b.op === "look" ? look(root) : b.op === "walk" ? walk(root, b.dir, true)
        : b.op === "hash" ? hash(root, b.paths) : b.op === "read" ? chunks(root, b.items) : { error: "op" };
    } catch (e) { r = { error: String((e && e.message) || e) }; }
    process.stdout.write(JSON.stringify(r));
  });
}
