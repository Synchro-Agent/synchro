// "Đưa lên web" từ đầu tới cuối trên dự án thật: xem dự án, kiểm tra, công khai, đổi người xem, cập nhật, gỡ. Phần tấn
// công: khóa trong tệp, đường dẫn lắt léo, tài khoản khác, địa chỉ giả, model gọi công cụ dành cho người dùng.
// Chạy: node tests/api/codeship.test.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { counter, openShip, wait } from "../lib/shiplab.mjs";

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
const { ok, end } = counter();
const S = await openShip(), U = "/api/codeship";
const an = S.as("an@synchro.test"), binh = S.as("binh@synchro.test"), moi = S.as("moi@synchro.test",
  { verified: false });
const boss = S.as("lab@synchro.test");
const SID = 1001;
const go = (who, op, more = {}, sid = SID) => who.post(U, { op, sid, ...more });
const KEY = `sk_${"live"}_${crypto.randomBytes(18).toString("hex")}`;

const root = S.project(an.id, SID, {
  "package.json": JSON.stringify({ name: "quan-ca-phe", scripts: { build: "node dung.mjs" },
    devDependencies: { vite: "6.0.0" } }),
  "vite.config.js": "export default {}",
  // Đã có node_modules nên không có bước cài gói; .npmrc chặn npm ra mạng nếu có gì sai.
  "node_modules/vite/package.json": '{"name":"vite"}', ".npmrc": "offline=true\n",
  "dung.mjs": "import fs from 'node:fs';console.log('đang dựng');fs.mkdirSync('dist/assets',{recursive:true});"
    + "fs.writeFileSync('dist/index.html','<!doctype html><title>Quán Cà Phê</title>"
    + "<script type=module src=\"/assets/app.js\"></script><link rel=stylesheet href=\"/assets/app.css\">"
    + "<img src=\"/assets/logo.svg\">');"
    + "fs.writeFileSync('dist/assets/app.js','document.title');"
    + "fs.writeFileSync('dist/assets/app.css','body{background:url(/assets/logo.svg)}');"
    + "fs.writeFileSync('dist/assets/logo.svg','<svg xmlns=\"http://www.w3.org/2000/svg\"/>');",
  "index.html": "<script type=module src=/src/main.js></script>", "src/main.js": "console.log(1)",
  "demo/trang.html": '<!doctype html><title>Trang thử</title><link rel="stylesheet" href="a.css"><p>Chào</p>',
  "demo/a.css": "p{color:teal}", "demo/khong-dung.txt": "không ai gọi tới",
  ".env": `API_TOKEN=${crypto.randomBytes(16).toString("hex")}\n`, "ghi-chu.md": "riêng tư",
});

console.log("1. Xem dự án, dựng, kiểm tra");
let r = await go(an, "plan");
ok(r.s === 200 && r.j.site === null && r.j.plan.build && r.j.plan.choices.some((c) => c.path === "demo/trang.html"),
  "thấy dự án cần dựng và trang riêng lẻ", r.j);
r = await go(an, "build");
ok(r.s === 200 && r.j.state === "run", "bắt đầu dựng", r.j);
for (let i = 0; i < 200 && r.j.state === "run"; i++) {
  await new Promise((f) => setTimeout(f, 100));
  r = await go(an, "buildlog");
}
ok(r.j.state === "ok" && r.j.log.includes("đang dựng") && fs.existsSync(path.join(root, "dist/index.html")),
  "dựng xong, có nhật ký", r.j);
r = await go(an, "plan");
ok(r.j.plan.choices[0]?.id === "d:dist" && !r.j.plan.choices[0].old, "bản vừa dựng đứng đầu", r.j.plan);
r = await go(an, "check", { choice: "d:dist" });
const seen = r.j;
ok(r.s === 200 && seen.title === "Quán Cà Phê" && seen.files === 4 && !seen.hits.length, "kiểm tra: tên, số tệp", r.j);
let f = await S.file(seen.preview);
ok(f.s === 200 && f.t.includes(`${seen.preview.replace(/\/index\.html$/, "")}/assets/app.js`),
  "xem trước chạy trước khi công khai, đường dẫn gốc / được chữa", f.t);
ok((await S.L.m["server/appfiles"].siteFor(seen.id, null)) === null, "chưa công khai thì không ai mở được");

console.log("2. Công khai, người xem, cập nhật, gỡ");
const pub = (who, c, more = {}, sid = SID) => go(who, "publish",
  { choice: c.choice, hash: c.hash, title: "Quán", visibility: "link", ticks: [], ...more }, sid);
r = await pub(an, seen);
const site = r.j.site, A = S.L.m["server/appfiles"];
ok(r.s === 200 && site.path === `/apps/${site.id}` && site.visibility === "link", "công khai", r.j);
ok(A.siteFor(site.id, null)?.entry === "index.html", "khách mở được");
const urlOf = () => `${A.filesBase(A.siteById(site.id), A.siteById(site.id).rev)}/index.html`;
const live = urlOf();
f = await S.file(live);
const csp = f.h.get("content-security-policy") ?? "";
ok(f.s === 200 && /^sandbox /.test(csp) && !csp.includes("allow-same-origin") && csp.includes("form-action 'none'")
  && csp.includes("default-src 'none'") && !f.h.get("set-cookie"), "tệp luôn tự nhốt: gốc rỗng, không gửi biểu mẫu",
    csp);
ok((await S.file(live, { "sec-fetch-dest": "document" })).s === 302, "mở thẳng tệp thì về trang có dòng báo cáo");
r = await go(an, "visibility", { visibility: "org" });
ok(r.j.site.visibility === "org" && A.siteFor(site.id, null) === "in" && A.siteFor(site.id, binh.id)?.id === site.id,
  "chỉ người có tài khoản: khách phải đăng nhập");
ok((await S.file(live)).s === 404, "đổi người xem thì địa chỉ tệp cũ hết hiệu lực");
await go(an, "visibility", { visibility: "private" });
ok(A.siteFor(site.id, binh.id) === null && A.siteFor(site.id, an.id)?.id === site.id, "chỉ mình tôi");
await go(an, "visibility", { visibility: "link" });
ok((await go(an, "stale")).j.stale === false, "chưa đổi gì: không báo cũ");
fs.appendFileSync(path.join(root, "dist/assets/app.js"), ";alert(2)");
ok((await go(an, "stale")).j.stale === true, "dự án đổi: báo bản trên web cũ hơn");
r = await pub(an, seen);
ok(r.s === 409, "không công khai lại bản xem trước đã dùng", r.j);
r = await go(an, "check", { choice: "d:dist" });
fs.appendFileSync(path.join(root, "dist/assets/app.js"), ";alert(3)");
ok((await pub(an, r.j)).s === 409, "tệp đổi sau khi xem trước: dừng, bắt xem lại");
r = await go(an, "check", { choice: "d:dist" });
r = await pub(an, r.j);
ok(r.s === 200 && r.j.site.id === site.id && r.j.site.path === site.path, "cập nhật giữ nguyên đường dẫn", r.j);
ok((await S.file(`${urlOf().replace("index.html", "assets/app.js")}`)).t.includes("alert(3)"), "nội dung mới");
r = await go(an, "check", { choice: "p:demo/trang.html" });
ok(r.j.files === 2 && r.j.list.join() === "demo/a.css,demo/trang.html" && r.j.title === "Trang thử",
  "một trang: chỉ kèm tệp nó gọi tới", r.j);

console.log("3. Khóa và mật khẩu");
fs.writeFileSync(path.join(root, "demo/a.css"), `/* ${KEY} */`);
r = await go(an, "check", { choice: "p:demo/trang.html" });
ok(r.j.hits.some((h) => h.level === "block" && h.file === "demo/a.css") && !JSON.stringify(r.j).includes(KEY),
  "thấy khóa, chỉ đúng tệp, không chép lại khóa", r.j.hits);
const bad = await pub(an, r.j);
ok(bad.s === 422 && !JSON.stringify(bad.j).includes(KEY), "bấm công khai vẫn bị chặn ở máy chủ", bad.j);
const env = fs.readFileSync(path.join(root, ".env"), "utf8").split("=")[1].trim();
fs.writeFileSync(path.join(root, "demo/a.css"), `p:after{content:"${env}"}`);
r = await go(an, "check", { choice: "p:demo/trang.html" });
ok(r.j.hits.some((h) => h.what === "env:API_TOKEN"), "giá trị của .env nằm trong trang cũng bị bắt", r.j.hits);
const open = crypto.randomBytes(12).toString("hex");
fs.appendFileSync(path.join(root, ".env"), `VITE_MAP_ID=${open}\n`);
fs.writeFileSync(path.join(root, "demo/a.css"), `/* ${open} lan@quan-ca-phe.vn */`);
r = await go(an, "check", { choice: "p:demo/trang.html" });
const tick = r.j.hits.filter((h) => h.level === "tick").map((h) => `${h.file}:${h.line}:${h.what}`);
ok(tick.length === 1 && (await pub(an, r.j)).s === 422, "giá trị .env dành cho trình duyệt: phải đánh dấu đồng ý",
  r.j.hits);
ok((await pub(an, r.j, { ticks: tick })).s === 200, "đã đánh dấu thì đưa lên được");

console.log("4. Đường dẫn lắt léo");
fs.writeFileSync(path.join(S.L.tmp, "ngoai.html"), "bí mật ngoài dự án");
fs.symlinkSync(path.join(S.L.tmp, "ngoai.html"), path.join(root, "demo/noi.html"));
fs.symlinkSync(S.L.tmp, path.join(root, "loi-ra"));
fs.writeFileSync(path.join(root, "demo/trang.html"),
  '<script src="../../../../etc/passwd"></script><img src="noi.html">'
  + '<img src="/loi-ra/ngoai.html"><img src="../.env"><img src="%2e%2e/%2e%2e/.env"><p>x</p>');
r = await go(an, "check", { choice: "p:demo/trang.html" });
ok(r.s === 200 && r.j.list.join() === "demo/trang.html", "trang trỏ ra ngoài hay tới .env: không tệp nào đi theo", r.j);
for (const choice of ["p:../ngoai.html", "p:/etc/hosts", "p:demo/noi.html", "p:loi-ra/ngoai.html", "p:.env", "d:..",
  "d:/etc", "d:loi-ra", "d:demo/../..", "x:dist", "", "p:", "d:"]) {
  const x = await go(an, "check", { choice });
  ok(x.s >= 400 && x.s < 500, `không nhận lựa chọn ${choice || "(trống)"}`, x);
}
const base = urlOf().replace(/\/[^/]*$/, "");
for (const p of ["../../../etc/passwd", "..%2f..%2f.env", ".env", "%00", "khong-co.js"]) {
  ok((await S.file(`${base}/${encodeURIComponent(p)}`)).s === 404, `tệp không có trong trang: ${p}`);
}

console.log("5. Người khác, khách, địa chỉ giả");
r = await go(binh, "status");
ok(r.s === 200 && r.j.site === null, "người khác không thấy trang của phiên cùng số");
ok((await go(binh, "visibility", { visibility: "org" })).s === 404 && (await go(binh, "down")).j.ok === false
  && A.siteFor(site.id, null)?.id === site.id, "người khác không đổi, không gỡ được");
ok((await pub(binh, seen)).s >= 400, "không công khai bằng mã của người khác");
ok((await S.post("", U, { op: "status", sid: SID })).s === 401, "chưa đăng nhập: 401");
const cross = await an.post(U, { op: "down", sid: SID }, { origin: "https://ke-xau.test" });
ok(cross.s === 403, "trang khác gọi thay: 403", cross);
ok((await an.post(U, { op: "down", sid: SID }, { origin: "null" })).s === 403,
  "chính trang đã đưa lên web (gốc rỗng) cũng không gọi được");
const [rev, exp, sig] = urlOf().split("/")[5].split(".");
for (const tag of [`${rev}.${exp}.${"A".repeat(32)}`, `${rev}.${Number(exp) + 3600}.${sig}`,
  `${Number(rev) + 1}.${exp}.${sig}`,
  "1.1.x", "x"]) {
  ok((await S.file(`/api/apps/${site.id}/f/${tag}/index.html`)).s === 404,
    `chữ ký giả bị từ chối: ${tag.slice(0, 24)}`);
}
S.project(moi.id, 5, { "a.html": "<p>x</p>" });
r = await go(moi, "check", { choice: "p:a.html" }, 5);
ok((await pub(moi, r.j, {}, 5)).s === 403, "tài khoản chưa xác minh không đưa lên cho người khác xem được", r);
for (const v of ["public", "", null, 1]) ok((await pub(an, seen, { visibility: v })).s === 400, `người xem lạ: ${v}`);
for (const sid of [0, -1, "1e99", "../1", null]) ok((await go(an, "status", {}, sid)).s === 400, `số phiên lạ: ${sid}`);

console.log("6. Báo cáo, quản trị viên gỡ, xóa phiên");
r = await S.post("", "/api/share/report", { app: site.id, reason: "lừa đảo" });
ok(r.s === 200 && S.L.m["server/sharestore"].shareReports().some((x) => x.token === site.id), "khách báo cáo được", r);
A.blockSite(site.id);
ok(A.siteFor(site.id, an.id) === null && (await S.file(urlOf())).s === 404, "bị gỡ: cả chủ trang cũng không mở được");
r = await go(an, "check", { choice: "d:dist" });
ok(r.s === 403 && (await go(an, "status")).j.site?.blocked, "không tự đưa lên lại được", r.j);
S.project(an.id, 1002, { "index.html": "<title>Hai</title>" });
r = await go(an, "check", { choice: "p:index.html" }, 1002);
const two = (await pub(an, r.j, {}, 1002)).j.site;
const del = (sid) => S.L.m["app/api/code/sessions/route"].DELETE(new Request(
  `http://localhost/api/code/sessions?id=${sid}`, { method: "DELETE", headers: { host: "localhost",
    origin: "http://localhost", cookie: an.cookie } }));
await del(1002);
ok(A.siteFor(two.id, an.id) === null, "xóa phiên thì trang của nó cũng xuống");
S.project(an.id, 1003, { "index.html": "<title>Ba</title>" });
r = await go(an, "check", { choice: "p:index.html" }, 1003);
const three = (await pub(an, r.j, {}, 1003)).j.site;
ok((await go(an, "detach", {}, 1003)).j.ok === true, "tách trang khỏi phiên");
await del(1003);
ok(A.siteFor(three.id, null)?.id === three.id, "đã chọn giữ trang thì xóa phiên trang vẫn còn");
r = await go(an, "check", { lang: "html", text: "<title>Trong câu trả lời</title><p>x" }, 1004);
ok(r.s === 200 && (await pub(an, r.j, {}, 1004)).s === 200, "trang nằm trong câu trả lời cũng đưa lên được", r.j);
ok((await go(an, "check", { lang: "html", text: `<p>${KEY}</p>` }, 1005)).j.hits.some((h) => h.level === "block"),
  "và cũng được quét khóa");
const gone = await go(an, "down", {}, 1004);
ok(gone.j.ok && (await go(an, "status", {}, 1004)).j.site === null, "gỡ xuống");

console.log("7. Thư mục trên máy Mac");
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ship-mac-")));
process.on("exit", () => fs.rmSync(home, { recursive: true, force: true }));
fs.writeFileSync(path.join(home, "index.html"), '<title>Trên máy</title><script src="a.js"></script>');
fs.writeFileSync(path.join(home, "a.js"), "console.log('may')");
const M = 2001, mac = S.mac;
await S.pair(boss, M, home);
r = await go(boss, "plan", {}, M);
ok(r.s === 200 && r.j.plan.choices.some((c) => c.id === "p:index.html") && !mac.asked.length,
  "xem dự án trên máy: không hỏi", r.j);
r = await wait(boss, U, M, await go(boss, "check", { choice: "p:index.html" }, M));
ok(r.s === 200 && r.j.title === "Trên máy" && r.j.files === 2 && mac.asked.length === 1, "gửi tệp: hỏi một lần", r.j);
r = await pub(boss, r.j, {}, M);
ok(r.s === 200 && (await S.file(`${A.filesBase(A.siteById(r.j.site.id), A.siteById(r.j.site.id).rev)}/a.js`)).t
  .includes("may"), "công khai bản từ máy Mac", r.j);
mac.say = () => false;
r = await wait(boss, U, M, await go(boss, "check", { choice: "p:index.html" }, M));
ok(r.s === 409 && /từ chối/.test(r.j.error), "người dùng từ chối trên máy: nói rõ, không có gì được gửi", r);
mac.say = () => true;
fs.writeFileSync(path.join(home, "a.js"), `const k="${KEY}"`);
r = await wait(boss, U, M, await go(boss, "check", { choice: "p:index.html" }, M));
ok(r.s === 200 && r.j.hits.some((h) => h.level === "block") && !r.j.hash, "có khóa: tệp không rời máy", r.j);
ok((await pub(boss, r.j, {}, M)).s >= 400, "và không công khai được");
fs.writeFileSync(path.join(home, "a.js"), "1");
const bend = async (g, name) => {
  let hit = null;
  mac.bend = (b) => { const x = g({ ...b }); hit = x; return x; };
  const x = await wait(boss, U, M, await go(boss, "check", { choice: "p:index.html" }, M));
  mac.bend = null;
  ok(x.s >= 400 && hit, name, x);
};
await bend((b) => ({ ...b, data: Buffer.from("{}").toString("base64") }), "gói bị sửa giữa đường: chữ ký không khớp");
await bend((b) => ({ ...b, ticket: "B".repeat(32) }), "vé khác: không nhận");
await bend((b) => ({ ...b, part: 5 }), "khúc sai thứ tự");
await bend((b) => ({ ...b, sig: "AAAA" }), "chữ ký giả");
ok((await S.post("", "/api/codeship/upload", {})).s >= 400, "gói không có gì");

console.log("8. Model không tới được");
const before = mac.calls.length;
const input = { root: home, ticket: "C".repeat(32), choice: "p:index.html" };
const seq = ["ship_pack", "ship_look", "ship_diff", "codeship"].map((tool) => ({ tool, args: input }));
const turn = await S.L.call("POST", "/api/agent", { sid: String(M), system: "", model: "anthropic/claude-fable-5-1",
  perm: { mode: "auto", allow: [] }, node: { id: 1, user: "x" }, desktop: { device: mac.id },
  messages: [{ role: "user", content: `Đưa trang này lên web giúp tôi #seq=${JSON.stringify(seq)}` }] });
const said = await turn.text();
ok(turn.status === 200 && said.includes("ship_pack"), "lượt chạy, model có gọi", said.slice(-600));
ok(mac.calls.slice(before).every((e) => !e.tool.startsWith("ship_")), "máy Mac không nhận lời gọi nào của model",
  mac.calls.slice(before).map((e) => e.tool));

console.log("9. Tải dữ liệu, xóa tài khoản");
const chi = S.as("chi@synchro.test"), C = 5001, PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUg==", "base64");
S.project(chi.id, C, { "index.html": "<!doctype html><title>Của Chi</title><img src=anh.png><p>Xin chào Chi</p>",
  "anh.png": PNG });
r = await wait(chi, U, C, await go(chi, "check", { choice: "p:index.html" }, C));
r = await pub(chi, r.j, {}, C);
const chiSite = r.j.site?.id;
const dump = async (w) => JSON.parse(await (await S.answer(w.cookie, "/api/auth/account/export", null, "GET")).text());
let mine = (await dump(chi)).publishedFiles;
ok(mine.length === 2 && mine.every((x) => x.app === chiSite)
  && mine.find((x) => x.path === "index.html")?.text.includes("Xin chào Chi")
  && mine.find((x) => x.path === "anh.png")?.base64 === PNG.toString("base64"),
"tải dữ liệu tài khoản: đủ tệp của trang đang trên web", mine);
ok(!JSON.stringify((await dump(binh)).publishedFiles).includes("Của Chi"), "người khác không thấy tệp này");
const filesOf = (id) => S.L.m.authstore.db().prepare("SELECT COUNT(*) AS n FROM app_files WHERE owner = ?").get(id).n;
ok(filesOf(chi.id) > 0 && !!A.siteById(chiSite), "trước khi xóa: tệp có trong kho");
await S.L.m["server/purge"].purgeUser(chi.id);
ok(filesOf(chi.id) === 0 && !A.siteById(chiSite), "xóa tài khoản: trang và mọi tệp của nó mất", filesOf(chi.id));
end();
