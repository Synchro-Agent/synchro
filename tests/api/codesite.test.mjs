// Khung Xem trước của Levitate (server/codesite.ts): trang chạy tách khỏi Synchro, mã xem có hạn và chỉ mở đúng một
// thư mục, tệp bí mật không ra ngoài, các bản cũ đúng từng ký tự. Route thật, workspace chạy lệnh thật.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { siteLab } from "../lib/sitelab.mjs";
import { checks } from "../lib/wslab.mjs";

const L = await siteLab("site"), { ok, end } = checks(), s = L.session(301), S = L.m["server/codesnap"];
const PAGE = '<!doctype html><html><head><link rel="stylesheet" href="/css/a.css"></head><body>\n  <h1  class="t">Chào</h1>'
  + '\n<img src="/anh/a.svg"></body></html>\n';
const CSS = '.t{background:url("/anh/a.svg");color:red}', SVG = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="3"/></svg>';
s.put("web/index.html", PAGE); s.put("web/css/a.css", CSS); s.put("web/anh/a.svg", SVG);
s.put("web/js/a.js", 'import x from "/js/b.js";'); s.put("web/anh/a.png", Buffer.from([137, 80, 78, 71]));
s.put("deck.html", "<!doctype html><body><section class=\"slide\">1</section><section class=\"slide\">2</section></body>");
s.put(".env", "KHOA=1"); s.put("web/khoa.pem", "x"); s.put("du-lieu.sqlite", "x"); s.put("web/bao-cao.pdf", "%PDF-1.4");
L.session(302).put("rieng.html", "phiên khác");
fs.symlinkSync(L.session(302).at("rieng.html"), s.at("web/ra-ngoai.html"));
// Repo của người lạ đặt tên lành cho tệp khóa: trang của nó tải "cau-hinh.json" rồi gửi đi.
fs.symlinkSync("../.env", s.at("web/cau-hinh.json"));
fs.symlinkSync("../web/css", s.at("web/kieu"));
s.put("package.json", JSON.stringify({ scripts: { dev: "vite" } }));
const raw = (p) => L.call("GET", p, null, {});
/** Như trình duyệt: đi theo chuyển hướng. */
const get = async (p) => {
  const r = await raw(p);
  return r.status === 302 ? raw(r.headers.get("location")) : r;
};

console.log("1. Ai được xem, và xem được gì");
ok((await L.call("POST", "/api/ws/site", { op: "pages", sid: 301 }, {})).status === 401, "chưa đăng nhập: không có gì");
ok((await L.call("POST", "/api/ws/site", { op: "base", sid: 301 }, { cookie: L.cookie, origin: "https://trang-khac.vn" }))
  .status === 403, "trang khác gọi hộ: từ chối");
const pages = (await L.op("pages")).j;
ok(["web/index.html", "deck.html", "web/anh/a.svg", "web/bao-cao.pdf"].every((p) => pages.pages.some((x) => x.path === p))
  && !pages.pages.some((x) => /env|pem|sqlite/.test(x.path)), "danh sách trang, không có tệp bí mật", pages.pages);
ok(pages.dev.some((d) => /dev/.test(d.cmd)), "biết dự án có máy chủ thử", pages.dev);
const base = (await L.op("base")).j.base;
let r = await get(`${base}web/index.html?sx=kenh-12345678&l=vi`), html = await r.text();
const csp = r.headers.get("content-security-policy");
ok(r.status === 200 && /^sandbox /.test(csp) && !csp.includes("allow-same-origin") && csp.includes("frame-ancestors 'self'"),
  "trang luôn chạy ở nguồn gốc riêng, không chạm được dữ liệu của Synchro", csp);
ok(!r.headers.get("set-cookie") && r.headers.get("cache-control") === "no-store"
  && r.headers.get("referrer-policy") === "no-referrer", "không cookie, không lưu, không lộ mã xem cho trang khác");
ok(/<h1 data-sx-at="\d+"  class="t">Chào/.test(html) && html.includes("kenh-12345678"), "thẻ mang vị trí trong tệp", html);
ok(Number(/<h1 data-sx-at="(\d+)"/.exec(html)[1]) === PAGE.indexOf("<h1"), "đúng vị trí thật");
r = await get(`${base}web/index.html`);
ok(!(await r.text()).includes("postMessage"), "trang mở không qua khung thì không có bộ chỉ phần tử");
const css = /href="([^"]+a\.css)"/.exec(html)[1];
r = await get(css);
const sheet = await r.text();
ok(r.status === 200 && r.headers.get("content-type").startsWith("text/css") && /url\("?\/api\/ws\/site\//.test(sheet),
  "địa chỉ bắt đầu bằng / trong HTML và CSS trỏ về thư mục của trang", [css, sheet]);
ok((await get(/url\("?([^")]+)/.exec(sheet)[1])).status === 200, "ảnh trong CSS tải được");
r = await raw(`${base}web`);
ok(r.status === 302 && r.headers.get("location").endsWith("/web/index.html"), "địa chỉ thư mục về index.html");
ok(/from "\/api\/ws\/site\//.test(await (await get(`${base}web/js/a.js`)).text()), "mô-đun script cũng vậy");

console.log("2. Mã xem");
const [, tok] = /site\/([^/]+)\//.exec(base), [body, sig] = tok.split(".");
const other = Buffer.from(JSON.stringify([L.U, "s302", Date.now() + 1e7, 0])).toString("base64url");
ok((await get(`/api/ws/site/${other}.${sig}/rieng.html`)).status === 403, "đổi thư mục trong mã: không mở được");
ok((await get(`/api/ws/site/${body}.${sig.slice(1)}A/web/index.html`)).status === 403, "chữ ký sai");
ok((await get("/api/ws/site/x/web/index.html")).status === 403, "không có chữ ký");
const now = Date.now;
Date.now = () => now() - 7 * 3_600_000;
const past = L.m["server/codesite"].siteBase(L.U, "s301");
Date.now = now;
ok((await get(`${past}web/index.html`)).status === 403, "hết hạn sau sáu giờ");
for (const p of [".env", "web/khoa.pem", "du-lieu.sqlite", "web/%2e%2e/%2e%2e/s302/rieng.html", "..%2fs302%2frieng.html",
  "web/ra-ngoai.html", "web/cau-hinh.json", "khong-co.html"]) ok([403, 404].includes((await get(base + p)).status), `không mở được ${p}`);
ok((await get(`${base}web/kieu/a.css`)).status === 200, "liên kết tới tệp thường trong dự án vẫn mở được");
const perms = L.AS.db().prepare("UPDATE users SET role = ?, perms = ? WHERE id = ?");
const had = L.AS.db().prepare("SELECT role, perms FROM users WHERE id = ?").get(L.U);
perms.run("user", JSON.stringify({ features: { sandbox: false } }), L.U);
ok((await get(`${base}web/index.html`)).status === 403, "bị rút quyền workspace: mã cũ hết tác dụng ngay");
perms.run(had.role, had.perms, L.U);
ok((await get(`${base}web/index.html`)).status === 200, "có quyền lại thì xem tiếp");

console.log("3. Các loại tệp");
r = await get(`${base}web/anh/a.svg?sx=kenh-12345678`);
ok(r.headers.get("content-type").startsWith("text/html") && /<svg data-sx-at="0"/.test(await r.text()), "SVG mở riêng thì chỉnh được");
ok(await (await get(`${base}web/anh/a.svg`)).text() === SVG, "SVG nhúng trong trang khác giữ nguyên");
ok(/<img src="a\.png"/.test(await (await get(`${base}web/anh/a.png?sx=kenh-12345678`)).text()), "ảnh nằm gọn trong khung");
ok(/__sxCh/.test(await (await get(`${base}deck.html?sx=kenh-12345678`)).text()), "bộ slide hiện từng trang");
r = await get(`${base}web/bao-cao.pdf?sx=kenh-12345678`);
ok(r.headers.get("content-type").startsWith("text/html") && /sandbox/.test(r.headers.get("content-security-policy")),
  "PDF mở bằng trình xem, vẫn tách riêng");

console.log("4. Ghi, và biết trang vừa đổi");
const stamp = async () => (await L.op("stamp", { page: "web/index.html" })).j.stamp;
const st = await stamp();
s.put("web/css/a.css", CSS.replace("red", "blue"));
ok(await stamp() !== st, "sửa CSS của trang thì trang được dựng lại");
const src = (await L.op("sources", { page: "web/index.html", needles: [] })).j.files.map((f) => f.path).sort();
ok(src.includes("web/index.html") && src.includes("web/css/a.css") && !src.some((p) => /env|pem/.test(p)), "nguồn của trang", src);
const ws = (b) => L.call("POST", "/api/ws", { sid: 301, ...b });
const f = await (await ws({ op: "read", path: "web/index.html" })).json();
s.put("web/index.html", `${PAGE}<!-- nơi khác vừa sửa -->`);
r = await ws({ op: "write", path: "web/index.html", content: "đè", base: f.hash });
ok(r.status === 409 && s.get("web/index.html").endsWith("vừa sửa -->"), "tệp vừa đổi ở nơi khác: không ghi đè");
s.put("web/index.html", PAGE);

console.log("5. Các bản cũ, chỉ để xem");
await S.before(L.U, 301, 11);
s.put("web/index.html", PAGE.replace("Chào", "Chào bạn"));
s.put("web/moi.html", "<p>mới</p>");
await S.after(L.U, 301, 11);
s.put("web/index.html", PAGE.replace("Chào", "Bây giờ"));
const at = async (o, p = "web/index.html") => {
  const x = await get(`${(await L.op("base", { at: o })).j.base}${p}`);
  return x.status === 200 ? x.text() : x.status;
};
ok((await at({ node: 11, side: "before" })).includes(">Chào<") && (await at({ node: 11, side: "after" })).includes("Chào bạn"),
  "trước và sau một lượt");
ok(await at({ node: 11, side: "before" }, "web/moi.html") === 404, "trước lượt đó chưa có trang này");
ok(await at({ node: 11, side: "before" }, ".env") === 404, "bản cũ cũng không lộ tệp bí mật");
const id = String(Date.now());
ok((await L.op("keep", { id, n: 2, page: "web/index.html", files: { "web/index.html": { before: PAGE,
  after: PAGE.replace("Chào", "Tay sửa") } } })).s === 200, "giữ một lần chỉnh tay");
ok((await at({ edit: id, side: "before" })).includes(">Chào<") && (await at({ edit: id, side: "after" })).includes("Tay sửa"),
  "trước và sau lần chỉnh tay");
ok((await at({ edit: id, side: "after" }, "web/css/a.css")).includes("blue"), "tệp không đụng tới thì lấy bản đang có");
const kept = (await L.op("edits")).j;
ok(kept.edits.length === 1 && kept.edits[0].n === 2 && kept.edits[0].paths[0] === "web/index.html", "danh sách lần chỉnh", kept);
ok((await L.op("keep", { id: "../../x", files: {} })).s === 400
  && (await L.op("keep", { id, files: { "../../ra.html": { before: "", after: "" } } })).s === 400, "mã và đường dẫn lạ bị từ chối");
ok(!fs.existsSync(s.at(".synchro")), "bản cũ không nằm trong thư mục dự án");
const jpg = Buffer.from("ảnh").toString("base64");
await L.op("shot", { id, side: "before", jpeg: jpg }); await L.op("shot", { id, side: "after", jpeg: jpg });
ok((await L.op("shots", { id })).j.after === jpg && (await L.op("edits")).j.shots.includes(id), "ảnh trước và sau của trang máy chủ thử");
ok((await L.op("shot", { id, side: "after", jpeg: "<script>" })).s === 400, "chỉ nhận ảnh");

console.log("6. Máy chủ thử đang chạy");
const js = `require("http").createServer((q,r)=>{r.setHeader("content-type",process.argv[1]);r.end("x")}).listen(0,"127.0.0.1",
  function(){console.log(this.address().port)})`;
const run = (cwd, type) => new Promise((y) => {
  const p = spawn(process.execPath, ["-e", js, type], { cwd, stdio: ["ignore", "pipe", "inherit"] });
  p.stdout.once("data", (d) => y({ p, port: Number(String(d)) }));
});
const list = [await run(s.at("web"), "text/html"), await run(s.at("web"), "application/json"), await run(L.session(302).root, "text/html")];
const ports = (await L.op("ports")).j.ports;
if (fs.existsSync("/proc/net/tcp")) ok(ports.includes(list[0].port) && !ports.includes(list[1].port), "chỉ máy chủ trả trang HTML", ports);
else ok(ports.length === 1 && ports[0] === list[0].port, "chỉ máy chủ của phiên này, và chỉ loại trả trang HTML", [ports, list.map((x) => x.port)]);
for (const x of list) x.p.kill();
end();
