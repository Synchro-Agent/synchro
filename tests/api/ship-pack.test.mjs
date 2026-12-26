// "Đưa lên web", phần không cần máy chủ: nhìn dự án thật trên đĩa, chọn được gì, gom tệp, chữa đường dẫn, tìm tệp.
// Chạy: node tests/api/ship-pack.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { loadTs } from "../lib/ts.mjs";

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 700));
};
const W = createRequire(import.meta.url)("../../shared/shipwalk.cjs");
const m = await loadTs(["shared/shippack", "shared/shipcollect", "shared/shipprep", "shared/secretscan"]);
const P = m["shared/shippack"], C = m["shared/shipcollect"], R = m["shared/shipprep"], S = m["shared/secretscan"];
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ship-pack-")));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));
let n = 0;
/** Dự án mẫu: { "đường dẫn": nội dung }, trả gốc và người đọc như máy chủ dùng. */
function project(files) {
  const root = path.join(TMP, `p${++n}`);
  fs.mkdirSync(root, { recursive: true });
  for (const [p, v] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(path.join(root, p), typeof v === "string" || Buffer.isBuffer(v) ? v : JSON.stringify(v));
  }
  const reader = {
    walk: async (d) => W.walk(root, d, true), hash: async (l) => W.hash(root, l),
    read: async (l) => new Map(l.map(({ p }) => [p, new Uint8Array(fs.readFileSync(path.join(root, p)))])),
  };
  return { root, reader, plan: (prefer) => P.planShip(W.look(root), prefer) };
}
const err = async (f) => { try { await f(); return ""; } catch (e) { return `${e.constructor.name}: ${e.message}`; } };
const old = (root, p, ms) => fs.utimesSync(path.join(root, p), new Date(Date.now() - ms), new Date(Date.now() - ms));

console.log("1. Chọn được gì trong dự án");
{
  const p = project({ "index.html": "<title>A</title>", "about.html": "x", "style.css": "a{}" });
  const l = p.plan();
  ok(l.choices[0]?.id === "p:index.html" && l.choices.length === 2 && !l.build && !l.server, "trang HTML thuần", l);
  ok(p.plan("about.html").choices[0].id === "p:about.html", "tệp đang xem đứng đầu");
}
{
  const p = project({ "package.json": { scripts: { build: "tsc && vite build" }, devDependencies: { vite: "7" } },
    "package-lock.json": "{}", "index.html": '<script type="module" src="/src/main.tsx"></script>',
    "src/main.tsx": "import {createBrowserRouter} from 'react-router-dom'" });
  let l = p.plan();
  ok(l.build?.tool === "npm" && l.build.vite && l.build.install && !l.choices.length,
    "Vite chưa dựng: phải dựng, khuôn index.html không phải trang", l);
  ok(l.router?.what === "react-router" && l.router.p === "src/main.tsx", "thấy định tuyến theo đường dẫn", l.router);
  ok(JSON.stringify(P.buildSteps(l.build)) === '[["npm","install"],["npm","run","build","--","--base=./"]]',
    "lệnh dựng: cài, rồi build với đường dẫn tương đối", P.buildSteps(l.build));
  fs.mkdirSync(path.join(p.root, "dist/assets"), { recursive: true });
  fs.writeFileSync(path.join(p.root, "dist/index.html"), "<title>App</title>");
  l = p.plan();
  ok(l.choices[0]?.id === "d:dist" && !l.choices[0].old && !l.build, "đã dựng và còn mới: đưa dist lên", l);
  old(p.root, "dist/index.html", 60_000);
  l = p.plan();
  ok(l.choices[0].old && l.build, "mã nguồn mới hơn bản dựng: nói cũ và cho dựng lại", l);
}
{
  const pkg = (deps, build = "x") => ({ scripts: { build }, dependencies: Object.fromEntries(deps.map((d) => [d,
    "1"])) });
  const one = (files) => project(files).plan();
  ok(one({ "package.json": pkg(["next"]), "next.config.mjs": "export default {}" }).server === "Next.js",
    "Next thường cần máy chủ");
  const exp = one({ "package.json": pkg(["next"]), "next.config.mjs": "export default { output: 'export' }" });
  ok(!exp.server && exp.build && exp.next, "Next output export thì không", exp);
  ok(one({ "package.json": pkg(["express"]) }).server === "Express", "Express");
  ok(one({ "package.json": pkg(["@sveltejs/kit"]) }).server === "SvelteKit"
    && !one({ "package.json": pkg(["@sveltejs/kit", "@sveltejs/adapter-static"]) }).server, "SvelteKit theo adapter");
  ok(one({ "package.json": pkg(["nuxt"], "nuxt build") }).server === "Nuxt"
    && !one({ "package.json": pkg(["nuxt"], "nuxt generate") }).server, "Nuxt theo lệnh dựng");
  ok(one({ "manage.py": "" }).server === "Django" && one({ "requirements.txt": "Flask==3" }).server === "Flask"
    && one({ "index.php": "<?php" }).server === "PHP" && one({ Gemfile: 'gem "rails"' }).server === "Rails",
  "Django, Flask, PHP, Rails");
  ok(!one({ "requirements.txt": "numpy", "chart.html": "x" }).server, "dự án Python không có máy chủ web");
  const mix = one({ "package.json": pkg(["express"]), "demo.html": "<b>x</b>" });
  ok(mix.server === "Express" && mix.choices.some((c) => c.id === "p:demo.html"),
    "có máy chủ nhưng vẫn có trang riêng", mix);
  const mono = one({ "package.json": { name: "goc" }, "web/package.json": pkg(["vite"], "vite build"),
    "api/package.json": pkg(["fastify"], "tsc") });
  ok(mono.build?.dir === "web" && mono.server === "Fastify", "kho nhiều gói: dựng gói tĩnh", mono);
}
{
  const p = project({ "node_modules/x/index.html": "x", "node_modules/x/package.json": "{}", ".git/a.html": "x",
    "a.html": "x" });
  fs.symlinkSync("/etc", path.join(p.root, "etc"));
  fs.symlinkSync("/etc/hosts", path.join(p.root, "hosts.html"));
  ok(p.plan().choices.map((c) => c.id).join() === "p:a.html", "bỏ node_modules, .git, liên kết tượng trưng", p.plan());
}

console.log("2. Gom tệp");
{
  const p = project({ "site/index.html": `<link rel=stylesheet href="css/a.css"><script src='js/a.js'></script>
    <img srcset="img/1.png 1x, img/2.png 2x"><a href="hai.html?x=1#y">2</a><a href="../ngoai.html">n</a>`,
  "site/css/a.css": "@import 'b.css';a{background:url(../img/bg%201.png)}",
    "site/css/b.css": "@font-face{src:url('f.woff2')}",
  "site/css/f.woff2": "f", "site/js/a.js": 'fetch("data/x.json");import("./b.js")', "site/js/b.js": "1",
  "site/data/x.json": "[]", "site/img/1.png": "1", "site/img/2.png": "2", "site/img/bg 1.png": "3",
    "site/hai.html": "2",
  "site/khong-dung.txt": "rieng tu", "site/notes.md": "x", "site/.env": "K=1" });
  let c = await C.collect(p.reader, "p:site/index.html");
  ok(c.items.map((i) => i.p).sort().join() === "css/a.css,css/b.css,css/f.woff2,data/x.json,hai.html,img/1.png,"
    + "img/2.png,img/bg 1.png,index.html,js/a.js,js/b.js", "một trang: đúng các tệp nó dùng, qua nhiều lớp",
      c.items.map((i) => i.p));
  ok(!c.items.some((i) => /khong-dung|notes|env/.test(i.src)), "tệp trang không nhắc tới thì không công khai");
  fs.writeFileSync(path.join(p.root, "ngoai.html"), "x");
  c = await C.collect(p.reader, "p:site/index.html");
  ok(c.entry === "site/index.html" && c.items.some((i) => i.p === "ngoai.html"),
    "dùng tệp ở thư mục trên: gốc chung lùi lên",
    c.entry);
}
{
  const p = project({ "dist/index.html": "x", "dist/.env": "A=1", "dist/.well-known/a.json": "{}",
    "dist/app.js.map": "{}",
    "dist/key.pem": "x", "dist/data.db": "x", "dist/id_rsa": "x", "dist/.DS_Store": "x", "dist/id_card.png": "x" });
  const c = await C.collect(p.reader, "d:dist");
  ok(c.items.map((i) => i.p).sort().join() === ".well-known/a.json,id_card.png,index.html" && c.left.length === 6,
    "thư mục: không bao giờ gói khóa, .env, bản đồ mã, cơ sở dữ liệu, tệp ẩn", [c.items.map((i) => i.p), c.left]);
  fs.symlinkSync("/etc/hosts", path.join(p.root, "dist/hosts.txt"));
  ok(!(await C.collect(p.reader, "d:dist")).items.some((i) => i.p === "hosts.txt"),
    "liên kết tượng trưng không được theo");
  for (const bad of ["d:..", "d:../", "d:/etc", "d:dist/../..", "p:../x.html", "p:/etc/hosts", "p:dist/.env",
    "x:dist", ""]) {
    ok(await err(() => C.collect(p.reader, bad)), `từ chối lựa chọn ${JSON.stringify(bad)}`);
  }
}
{
  const many = Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`dist/a${i}.txt`, "x"]));
  ok(/301|302/.test(await err(() => C.collect(project({ ...many, "dist/index.html": "x" }).reader, "d:dist"))),
    "quá 300 tệp");
  const big = project({ "dist/index.html": "x", "dist/v.mp4": Buffer.alloc(3 * 1048576 + 1) });
  ok(/v\.mp4.*3,0 MB/.test(await err(() => C.collect(big.reader, "d:dist"))), "một tệp quá 3 MB: nói tên và giới hạn");
  const sum = project({ "dist/index.html": "x", ...Object.fromEntries([1, 2, 3].map((i) => [`dist/${i}.bin`,
    Buffer.alloc(2.9e6)])) });
  ok(/8,0 MB/.test(await err(() => C.collect(sum.reader, "d:dist"))), "cả trang quá 8 MB");
}
{
  const a = [{ p: "a", s: 1, h: "1" }, { p: "b", s: 1, h: "2" }];
  ok(P.manifestText("d:x", a) === P.manifestText("d:x", [...a].reverse()), "thứ tự đọc không đổi mã");
  ok(P.manifestText("d:x", a) !== P.manifestText("d:y", a)
    && P.manifestText("d:x", a) !== P.manifestText("d:x", [{ ...a[0], h: "3" }, a[1]]),
      "đổi lựa chọn hay nội dung thì đổi mã");
}

console.log("3. Chữa đường dẫn");
{
  const all = ["index.html", "assets/a.js", "assets/b.css", "about.html", "logo.svg", "_next/x.js"], B = P.BASE_MARK;
  const h = P.fixPaths("index.html", `<a href="/">h</a><a href="/about">a</a><a href="/api/x">x</a><img src=/logo.svg>`
    + `<script src="/assets/a.js"></script><img srcset="/logo.svg 1x, /logo.svg 2x"><a href="//cdn.x/y">c</a>`
    + `<a href="/logo.svgx">z</a>`, all);
  ok(h === `<a href="${B}/">h</a><a href="${B}/about">a</a><a href="/api/x">x</a><img src=${B}/logo.svg>`
    + `<script src="${B}/assets/a.js"></script><img srcset="${B}/logo.svg 1x, ${B}/logo.svg 2x">`
    + `<a href="//cdn.x/y">c</a><a href="/logo.svgx">z</a>`, "HTML: tệp của trang được đổi, đường khác giữ nguyên", h);
  ok(P.fixPaths("a.css", "a{b:url(/assets/x.png)}c{d:url( '/logo.svg')}e{f:url(/khac.png)}", all)
    === `a{b:url(${B}/assets/x.png)}c{d:url( '${B}/logo.svg')}e{f:url(/khac.png)}`, "CSS");
  const js = P.fixPaths("a.js", 'r.p="/";const f=function(e){return"/"+e};x="/assets/b.css";y="/"+z;fetch("/api/me")',
    all);
  ok(js === `r.p="${B}/";const f=function(e){return"${B}/"+e};x="${B}/assets/b.css";y="/"+z;fetch("/api/me")`,
    "JS: gốc của webpack và Vite", js);
  ok(P.fixPaths("a.js", 'a="/a";b=/\\/assets/g', all) === 'a="/a";b=/\\/assets/g', "chữ gần giống không bị đổi");
}

console.log("4. Tìm tệp người xem gõ");
{
  const has = (p) => new Set(["index.html", "a/index.html", "b.html", "tệp x.png"]).has(p);
  const f = (p) => JSON.stringify(P.findFile(has, "index.html", p));
  ok(f("") === '{"p":"index.html"}' && f("a") === '{"go":"a/"}' && f("a/") === '{"p":"a/index.html"}'
    && f("b") === '{"p":"b.html"}' && f(encodeURIComponent("tệp x.png")) === '{"p":"tệp x.png"}',
      "trang chủ, thư mục, đuôi .html");
  for (const bad of ["../index.html", "a/../../x", "%2e%2e/index.html", "%2e%2e%2findex.html", "a%5c..%5cb", "%00",
    "%zz",
    "/etc/passwd", "c", "x".repeat(400), "..%252findex.html"]) ok(f(bad) === "null", `không có: ${bad.slice(0, 40)}`,
      f(bad));
}

console.log("5. Trang đã sẵn sàng");
{
  const enc = (s) => new TextEncoder().encode(s), dec = (b) => new TextDecoder().decode(b);
  const one = (files, entry, env = []) => R.prepare(files.map(([p, t]) => ({ src: `dist/${p}`, p, body: enc(t) })),
    entry, env);
  let r = one([["index.html", "<!doctype html><html><head><title>Tiệm &amp; Bánh</title></head><body>x"]],
    "index.html");
  const html = dec(r.files[0].body);
  ok(/^<!doctype html><html><head><meta name="robots"/.test(html) && r.title === "Tiệm & Bánh",
    "đầu trang đúng chỗ, giữ tên trang",
    html.slice(0, 200));
  r = one([["index.html", "<h1>x"]], "index.html");
  ok(dec(r.files[0].body).startsWith("<!doctype html>"), "trang thiếu doctype được thêm");
  r = one([["a.svg", '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>']], "a.svg");
  ok(r.entry === "index.html" && /<body><svg/.test(dec(r.files[1].body)), "SVG đứng riêng thành một trang", r.entry);
  r = one([["index.html", '<img src="https://img.vi.du/x.png"><link rel="canonical" href="https://a.vn">'
    + '<script src="https://cdn.jsdelivr.net/npm/x"></script>'], ["a.js",
      'fetch("https://api.vi.du/v1");new WebSocket(`wss://ws.vi.du`)']],
  "index.html");
  ok(r.outside.join() === "api.vi.du,img.vi.du,ws.vi.du", "địa chỉ ngoài bị chặn được kể ra", r.outside);
  const env = S.envValues("DB_PASS=Zq8!kfP2mVx9Lr\nVITE_API=https://api.cua.toi/v1/abc");
  r = one([["index.html", "x"], ["a.js", 'a="Zq8!kfP2mVx9Lr";b="https://api.cua.toi/v1/abc"']], "index.html", env);
  ok(r.hits.some((h) => h.level === "block" && h.file === "dist/a.js" && h.line === 1),
    "giá trị của .env trong bản dựng: chặn", r.hits);
  ok(!JSON.stringify(r.hits).includes("Zq8!kfP2mVx9Lr"), "danh sách không chứa chính giá trị đó");
  ok(r.hits.some((h) => h.level === "tick"), "giá trị cố ý công khai: cần đánh dấu", r.hits);
  const u16 = Buffer.from("\ufeffconst k='" + "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8" + "'", "utf16le");
  r = R.prepare([{ src: "index.html", p: "index.html", body: enc("x") }, { src: "k.js", p: "k.js",
    body: new Uint8Array(u16) }],
    "index.html", []);
  ok(r.hits.some((h) => h.file === "k.js" && h.level === "block"), "khóa trong tệp UTF-16 cũng bị thấy", r.hits);
}

console.log("6. Mã đầu trang chạy trong khung cô lập");
{
  const blocked = () => { throw new Error("SecurityError"); };
  const win = { location: { origin: "https://s.vn", href: `https://s.vn${P.BASE_MARK}/index.html` }, on: null };
  Object.defineProperty(win, "localStorage", { configurable: true, get: blocked });
  Object.defineProperty(win, "sessionStorage", { configurable: true, get: blocked });
  const document = {};
  Object.defineProperty(document, "cookie", { configurable: true, get: blocked, set: blocked });
  Object.assign(win, { window: win, document, addEventListener: (_t, f) => { win.on = f; }, Map, Proxy, Array, Object,
    String });
  const code = /<script>([\s\S]*)<\/script>/.exec(P.shipHead(true))[1];
  vm.runInNewContext(`${code};localStorage.setItem("a",1);localStorage.b="2";out=[localStorage.getItem("a"),
    localStorage.b,localStorage.length,localStorage.getItem("c"),sessionStorage.length];localStorage.clear();
    out.push(localStorage.length);document.cookie="x=1; path=/";out.push(document.cookie)`, win);
  ok(JSON.stringify(win.out) === '["1","2",2,null,0,0,"x=1"]', "localStorage, cookie dùng được trong lúc trang mở",
    win.out);
  const click = (href) => {
    const a = { href, target: "", hasAttribute: () => false }, e = { button: 0, target: { closest: () => a },
      stop: false,
      stopImmediatePropagation() { this.stop = true; } };
    win.on(e);
    return [a.target, e.stop];
  };
  ok(click("https://khac.vn/")[0] === "_blank", "liên kết ra ngoài mở thẻ mới");
  const own = click(`https://s.vn${P.BASE_MARK}/b.html`);
  ok(own[0] === "" && own[1], "liên kết trong trang nhiều tệp: tải trang thật, không qua bộ định tuyến", own);
  ok(!click(`https://s.vn${P.BASE_MARK}/index.html#x`)[1], "liên kết tới mục trong trang giữ nguyên");
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
