// Đưa lên web, Chia sẻ phiên và Dữ liệu của Levitate: người dùng thật sự bấm, máy chủ thật sự làm trên dự án mẫu.
// - Không có gì được gửi trước khi bấm; nút chỉ có ở lượt làm ra thứ mở được bằng trình duyệt.
// - Từng bước: chọn, dựng, xem đúng bản sẽ công khai, công khai, bản cũ hơn, cập nhật, gỡ, giữ trang khi xóa phiên.
// - Khóa trong tệp thì nút khóa lại, có đường nhờ Levitate sửa.
// - Mỗi màn ở 1440, 1024, 390, sáng, tối, hai bảng màu, hai ngôn ngữ: không tràn, không nút nào ra ngoài.
// Chạy tay: node tests/ui/levitate-ship.mjs   SHOTS=<thư mục>: giữ ảnh.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openShipPage, sleep } from "../lib/shippage.mjs";

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
const P = await openShipPage({ port: 9673 });
const { S, me, ev, ok, got, id, look, t } = P;
// Mỗi bước chạy lệnh thật trong workspace: máy đang bận (build, bài thử khác) thì chậm chứ không sai.
const until = (e, ms = 120000) => P.until(e, ms);
const CS = S.L.m["server/codestore"], SH = S.L.m["server/sharestore"], AP = S.L.m["server/appfiles"];
const J = JSON.stringify, SID = 1001;
const KEY = `sk_${"live"}_${crypto.randomBytes(18).toString("hex")}`;
const css = "body{margin:0;font:16px/1.5 system-ui;background:#f4efe6;color:#2b2118}"
  + "main{padding:48px}h1{font-size:44px}";
const root = S.project(me.id, SID, {
  "package.json": J({ name: "quan-ca-phe", scripts: { build: "node dung.mjs" } }),
  "dung.mjs": "import fs from 'node:fs';fs.mkdirSync('dist',{recursive:true});await new Promise(r=>setTimeout(r,1500));"
    + "console.log('vite build\\n12 modules transformed.');fs.copyFileSync('index.html','dist/index.html');"
    + "fs.copyFileSync('trang.css','dist/trang.css')",
  "node_modules/.package-lock.json": "{}", ".npmrc": "offline=true\n",
  "index.html": '<!doctype html><title>Quán Cà Phê Sáng</title><link rel=stylesheet href=trang.css>'
    + "<main><h1>Quán Cà Phê Sáng</h1><p>Mở cửa từ 6 giờ, mỗi ngày.</p></main>",
  "trang.css": css, "menu.html": "<!doctype html><title>Thực đơn</title><p>Cà phê sữa đá",
});
const step = () => ev(`${id("cs-ship")}?.dataset.step ?? ${id("cs-share")}?.dataset.step ?? ""`);
// Kiểm tra tệp chạy lệnh thật trong workspace: máy đang bận thì lâu hơn hẳn.
const at = (k, ms = 60000) => until(`(${id("cs-ship")} ?? ${id("cs-share")})?.dataset.step === "${k}"`, ms);
const click = (k, n) => P.click(id(k, n));
const text = (k) => ev(`${id(k)}?.innerText ?? ""`);
const button = (label) => P.click(`[...document.querySelectorAll('[role="dialog"] button')]
  .find((b) => b.innerText.trim() === ${J(label)})`);
/** Một màn ở mọi cỡ, sáng tối, bảng màu và ngôn ngữ. */
const SIZES = [[1440, 900, "light", "vi", "obsidian"], [1024, 768, "dark", "en", "warm"], [390, 844, "light", "en",
  "warm"],
  [390, 844, "dark", "vi", "obsidian"], [1440, 900, "dark", "vi", "obsidian"]];
async function shots(name, ready) {
  const bad = [];
  for (const [w, h, th, lang, world] of SIZES) {
    for (const x of await look(`${name}-${w}-${th}-${lang}`, w, h, th, lang, world,
      ready)) bad.push(`${w} ${lang} ${x}`);
  }
  await look(`${name}-end`, 1440, 900, "light", "vi", "obsidian", ready);
  ok(!bad.length, `${name}: không tràn, không cắt chữ ở 1440, 1024, 390`, [...new Set(bad)].slice(0, 8));
}

try {
  await t.size(1440, 900);
  console.log("1. Đưa lên web");
  await ev(`window.put({ turn: ["src/a.py"] })`);
  await sleep(200);
  ok(!await ev(id("cs-turn-ship")), "lượt chỉ sửa mã Python: không có nút Đưa lên web");
  await ev(`window.put({ turn: ["index.html", "trang.css"] })`);
  ok(await until(`!!${id("cs-turn-ship")}`), "lượt làm ra trang: có nút");
  ok(got.every((x) => x.body?.op === "status"), "chưa bấm: chỉ hỏi trạng thái, không đọc dự án",
    got.map((x) => x.body));
  await click("cs-turn-ship");
  ok(await at("pick") && (await text("cs-ship")).includes("npm run build")
    && (await text("cs-ship")).includes("menu.html"),
    "dự án có lệnh build: mời dựng, trang riêng vẫn chọn được", await text("cs-ship"));
  await shots("ship-chon");
  await click("cs-ship-build");
  ok(await at("build"), "dựng: hiện nhật ký");
  await until(`${id("cs-ship")}.innerText.includes("12 modules")`, 8000);
  await t.shot("ship-dung");
  ok(await at("pick", 30000) && (await text("cs-ship-pick")).includes("dist"), "dựng xong: bản vừa dựng đứng đầu",
    await text("cs-ship"));
  await click("cs-ship-pick");
  ok(await at("review"), "kiểm tra xong: xem trước", await text("cs-ship"));
  const frame = await ev(`${id("cs-ship-frame")}.src`);
  ok(/\/api\/apps\/.+\/f\//.test(frame)
    && (await (await S.raw(new URL(frame).pathname)).text()).includes("Quán Cà Phê"),
    "khung xem trước là đúng trang sẽ công khai", frame);
  let css1 = false;
  for (let i = 0; i < 100 && !css1; i++) { await sleep(100); css1 = got.some((x) => /\/trang\.css$/.test(x.url)); }
  ok(css1, "khung nạp được CSS của trang");
  ok(await ev(`${id("cs-ship-title")}.value`) === "Quán Cà Phê Sáng" && !AP.siteOf(me.id, SID)?.rev,
    "tên lấy từ trang; chưa bấm thì chưa có gì công khai");
  await sleep(500);
  await shots("ship-xem");
  await click("cs-ship-go");
  ok(await at("live"), "bấm một nút là lên web", await text("cs-ship"));
  const url = await ev(`${id("cs-ship-url")}.value`), site = AP.siteOf(me.id, SID);
  ok(new URL(url).pathname === `/apps/${site.id}` && AP.siteFor(site.id, null), "địa chỉ thật, khách mở được", url);
  ok(await until(`!!${id("cs-ship-chip")}`), "dưới ô soạn có dấu Đã lên web");
  await sleep(600);
  ok(!await ev(id("cs-ship-update")), "vừa đưa lên: không báo bản cũ hơn");
  await shots("ship-live");
  await click("cs-ship-aud-private");
  ok(await until(`window.said.length > 0`) && AP.siteFor(site.id, null) === null,
    "đổi thành chỉ mình tôi: khách hết mở được",
    await ev("window.said"));
  await click("cs-ship-aud-link");
  await t.key("Escape", "Escape", 27);
  ok(await until(`!${id("cs-ship")}`), "Esc đóng hộp thoại");

  fs.writeFileSync(path.join(root, "dist/trang.css"), `${css}/* ${KEY} */`);
  await click("cs-ship-chip");
  ok(await until(`!!${id("cs-ship-update")}`), "dự án đổi: báo bản trên web cũ hơn");
  await t.shot("ship-cu-hon");
  await click("cs-ship-update");
  await at("review");
  ok(await ev(`${id("cs-ship-go")}.disabled`) && (await text("cs-ship")).includes("dist/trang.css")
    && !(await text("cs-ship")).includes(KEY), "có khóa: nút bị khóa, chỉ đúng tệp, khóa được che",
      await text("cs-ship"));
  await shots("ship-khoa");
  await click("cs-ship-fixkey");
  ok((await ev("window.seeded"))[0]?.includes("trang.css:1") && !await ev(id("cs-ship")),
    "nhờ Levitate: câu điền sẵn vào ô soạn, hộp thoại đóng", await ev("window.seeded"));
  fs.writeFileSync(path.join(root, "dist/trang.css"), css);
  await ev("window.openShip()");
  await click2("cs-ship-other");
  await at("pick");
  await click("cs-ship-pick");
  await at("review");
  fs.writeFileSync(path.join(root, "dist/index.html"), "<!doctype html><title>Bản mới</title><h1>Bản mới</h1>");
  await click("cs-ship-go");
  ok(await until(`/đã thay đổi/.test(${id("cs-ship")}?.innerText ?? "")`) && await step() === "review",
    "tệp đổi sau khi xem: dừng lại, cho xem bản mới", await text("cs-ship"));
  await click("cs-ship-go");
  ok(await at("live") && AP.siteOf(me.id, SID).id === site.id, "bấm lần nữa: lên bản mới, địa chỉ cũ",
    await text("cs-ship"));
  await t.key("Escape", "Escape", 27);

  await ev(`window.put({ view: "delete" })`);
  ok(await until(`!!${id("cs-row-delete-page")}`), "xóa phiên có trang trên web: hỏi về trang");
  await shots("ship-xoa");
  await P.click(`${id("cs-row-delete-page")}.querySelector("input")`);
  await click("cs-row-delete-ok");
  ok(await until("window.deleted.length === 1") && AP.siteFor(site.id, null) && !AP.siteOf(me.id, SID),
    "bỏ chọn: phiên xóa, trang ở lại");

  S.project(me.id, 1002, { "package.json": J({ name: "may-chu", dependencies: { express: "4" },
    scripts: { start: "node s.js" } }), "s.js": "require('express')()" });
  await ev(`window.put({ sid: 1002, turn: [] })`);
  await ev("window.openShip()");
  ok(await until(`!!${id("cs-ship-static")}`), "dự án cần máy chủ: nói rõ và có đường đi tiếp", await text("cs-ship"));
  await shots("ship-maychu");
  await ev(`window.put({ sid: 1003 })`);
  ok(await until(`!${id("cs-ship")}`), "đổi phiên: hộp thoại của phiên cũ đóng");
  S.project(me.id, 1003, { "index.html": `<script>const k="${KEY}"</script>` });
  await ev(`window.openShip({ block: { lang: "html", text: "<title>Trong câu trả lời</title><h1>Chào</h1>" } })`);
  await at("review");
  await click("cs-ship-go");
  await at("live");
  await click("cs-ship-down");
  await t.shot("ship-go");
  await click("cs-ship-down-ok");
  ok(await until(`!${id("cs-ship")}`) && !AP.siteOf(me.id, 1003).entry && !await ev(id("cs-ship-chip")),
    "gỡ xuống: hộp thoại đóng, dấu biến mất", AP.siteOf(me.id, 1003));

  console.log("2. Chia sẻ phiên");
  S.project(me.id, 1004, { "a.js": "let a = 1\n" });
  const SN = S.L.m["server/codesnap"], dir = path.join(S.L.tmp, "ws", me.id, "s1004");
  await SN.before(me.id, 1004, 1);
  fs.writeFileSync(path.join(dir, "a.js"), "let a = 2\nlet ten = 'Quán Cà Phê Sáng'\n");
  await SN.after(me.id, 1004, 1);
  CS.putSession(me.id, 1004, { title: "Đổi tên quán trên trang", data: { sel: {}, nodes: [{ id: 1, parent: 0,
    done: true,
    user: `Đổi tên quán giúp tôi, khóa thử là ${KEY}`, atts: [{ name: "ghi-chu.txt", text: "gạch đầu dòng" }],
    ai: "", plan: [{ content: "Đọc trang", status: "completed" }, { content: "Đổi tên", status: "completed" }],
    steps: [{ k: "text", text: "Tôi đọc trang rồi đổi tên quán ở phần đầu." },
      { k: "tool", name: "read_file", input: { path: "a.js" }, ok: true, done: true },
      { k: "tool", name: "bash", input: { command: "npm test -- --run" }, ok: true, done: true },
      { k: "tool", name: "edit_file", input: { path: "a.js" }, ok: true, done: true,
        diff: { path: "a.js", add: 2, del: 1 } },
      { k: "text", text: "Đã đổi tên quán. **Quán Cà Phê Sáng** giờ có ở đầu trang.\n\n```js\nlet a = 2\n```\n\n"
        + "<img src=x onerror=\"window.hacked=1\"> [bấm](javascript:window.hacked=1)" }] }] } });
  await ev(`window.put({ sid: 1004 })`);
  got.length = 0;
  await ev("window.openShare()");
  ok(await until(`!!${id("cs-share-view")}`), "bản xem trước hiện ra", await text("cs-share"));
  ok((await text("cs-share-view")).includes("khóa đã ẩn") && !(await text("cs-share")).includes(KEY)
    && /1/.test(await text("cs-share-hidden")), "khóa bị che và được đếm", await text("cs-share-hidden"));
  ok(!SH.shareOfConv(me.id, "code-1004"), "chưa bấm: chưa có đường dẫn nào");
  await shots("share-xem");
  await click("cs-share-code");
  ok(await until(`!${id("cs-share-view")}.innerText.includes("a.js") && !${id("cs-share-view")}.dataset.busy`),
    "bỏ code đã đổi: bản xem trước đổi theo", await text("cs-share-view"));
  await click("cs-share-code");
  await until(`${id("cs-share-view")}.innerText.includes("a.js") && !${id("cs-share-view")}.dataset.busy`);
  await click("cs-share-att");
  ok(await until(`${id("cs-share-view")}.innerText.includes("ghi-chu.txt")`),
    "chọn tệp gửi kèm: có trong bản xem trước");
  await until(`!${id("cs-share-go")}.disabled`);
  await click("cs-share-days-1");
  await click("cs-share-go");
  ok(await at("live"), "tạo đường dẫn", await text("cs-share"));
  const share = SH.shareOfConv(me.id, "code-1004");
  ok(new URL(await ev(`${id("cs-share-url")}.value`)).pathname === `/share/${share.token}`
    && Math.abs(share.expiresAt - Date.now() - 86_400_000) < 120_000, "đúng địa chỉ, đúng hạn đã chọn", share);
  await shots("share-live");
  const pub = SH.publicShare(share.token);
  await t.key("Escape", "Escape", 27);
  await ev(`window.put({ sid: 1005 })`);
  await ev(`localStorage.setItem("codeS:1005", ${J(J({ nodes: [], sel: {} }))})`);
  await ev("window.openShare()");
  ok(await until(`!!${id("cs-share-local")}`), "phiên không đồng bộ: hỏi trước khi gửi lên", await text("cs-share"));
  await t.shot("share-tat-dong-bo");
  await t.key("Escape", "Escape", 27);

  console.log("3. Trang người khác xem");
  await ev(`window.put({ view: "share", share: ${J({ ...pub, token: share.token })} })`);
  await until(`!!document.querySelector(".cv-thread")`);
  ok(await ev(`window.hacked === undefined
    && ![...document.querySelectorAll('.cv-page a')].some((a) => /^javascript/i.test(a.href))`),
    "chữ của model không chạy được mã trên trang công khai");
  await P.click(`document.querySelector(".cv-file button")`);
  ok(await until(`document.querySelector(".cv-diff")?.innerText.includes("+let a = 2")`), "mở được code đã đổi");
  await shots("share-trang");
  await P.click(`[...document.querySelectorAll(".cv-foot button")].at(-1)`);
  await P.click(`document.querySelector(".cv-form input")`);
  await t.type("nội dung xấu");
  await P.click(`document.querySelector(".cv-form button")`);
  ok(await until(`document.querySelector(".cv-foot")?.innerText.includes("Cảm ơn")`) && SH.shareReports()
    .some((x) => x.token === share.token), "báo cáo được");
  const mail = path.join(S.L.tmp, "mail");
  for (let i = 0; i < 50 && !fs.existsSync(mail); i++) await sleep(100);
  ok(fs.existsSync(mail) && fs.readdirSync(mail).length === 1, "thư báo quản trị viên chỉ ghi ra tệp của bài thử");
  await ev(`window.put({ view: "", sid: 1004 })`);
  await ev("window.openShare()");
  await at("live");
  await click("cs-share-stop");
  await click("cs-share-stop-ok");
  ok(await until(`!${id("cs-share")}`) && !SH.publicShare(share.token), "ngừng chia sẻ");

  console.log("4. Dữ liệu");
  const PASS = crypto.randomBytes(12).toString("hex");
  const db = S.project(me.id, 1006, { "package.json": "{}",
    ".env": `DATABASE_URL=postgres://app:${PASS}@db.test:5432/quan\n` });
  execFileSync("python3", ["-c", `import sqlite3
c=sqlite3.connect("quan.db")
c.execute("CREATE TABLE khach(id INTEGER PRIMARY KEY, ten TEXT, email TEXT, password_hash TEXT, diem REAL,"
  " ghi_chu TEXT)")
c.execute("CREATE TABLE don_hang(id INTEGER PRIMARY KEY, khach_id INTEGER REFERENCES khach(id), tong REAL)")
c.execute("CREATE TABLE trong(a TEXT)")
ten=["Nguyễn Văn An","Trần Thị Bình","Lê Minh Châu","Phạm Dung"]
c.executemany("INSERT INTO khach VALUES(?,?,?,?,?,?)", ((i, ten[i%4], "khach%d@vi-du.vn"%i, "h%032d"%i, i*0.25,
  None if i%3 else "Khách quen, thích bàn cạnh cửa sổ") for i in range(1,300001)))
c.executemany("INSERT INTO don_hang VALUES(?,?,?)", ((i, i%50+1, i*12000.0) for i in range(1,501)))
c.commit()`], { cwd: db });
  await ev(`window.put({ sid: 1006, view: "data" })`);
  ok(await until(`document.querySelectorAll('[data-testid="dg-table"]').length === 3`), "thấy ba bảng",
    await text("dg"));
  // Đổi ngôn ngữ thì trình xem dựng lại từ danh sách bảng: mở lại đúng chỗ rồi mới chụp.
  const table = async () => {
    if (await ev(`!!${id("dg-grid")}?.offsetWidth`)) return;
    const row = `[...document.querySelectorAll('[data-testid="dg-table"]')].find((x) => x.innerText.includes("khach"))`;
    await until(`!!${row}`);
    // Bấm theo tọa độ: danh sách bảng còn đang xếp chỗ thì cú bấm đầu có thể rơi vào bảng bên trên.
    for (let i = 0; i < 3; i++) {
      await P.click(row);
      if (await until(`!!${id("dg-grid")}?.innerText.includes("Trần Thị Bình")`, 4000)) break;
    }
  };
  const query = async (sql) => {
    if (!await ev(`!!${id("dg-sql")}?.offsetWidth`)) {
      await until(`!!${id("dg-open-sql")}`);
      await click("dg-open-sql");
      await until(`!!${id("dg-sql")}`);
    }
    await ev(`(${id("dg-sql")}.focus(), ${id("dg-sql")}.select())`);
    await t.type(sql);
    await click("dg-run");
  };
  await table();
  ok(await until(`${id("dg-grid")}?.innerText.includes("Trần Thị Bình")`), "mở bảng khách", await text("dg"));
  ok(!(await text("dg-grid")).includes("h0000"), "cột mật khẩu hiện chấm");
  ok(await ev(`${id("dg-grid")}.querySelectorAll(".dg-c").length`) < 1500, "bảng 300.000 dòng: chỉ vẽ phần nhìn thấy");
  await t.size(390, 844);
  await sleep(400);
  const [gx, gy] = await ev(`(() => { const b = ${id("dg-grid")}.getBoundingClientRect();
    return [b.x + 120, b.y + 60]; })()`);
  await t.click(gx, gy);
  // Chân bảng trượt vào: đo khi đã nằm yên.
  await until(`${id("dg-row")}?.getBoundingClientRect().right <= 384`);
  const edge = await ev(`${id("dg-row")}?.getBoundingClientRect().right ?? 999`);
  ok(edge <= 384, "390: chọn một ô, đủ ba nút ở chân bảng trong màn", edge);
  await t.shot("data-chon-390");
  await t.size(1440, 900);
  await shots("data-bang", table);
  await query("DELETE FROM khach");
  ok(await until(`/chỉ/i.test(document.querySelector(".dg-out")?.innerText ?? "")`), "câu xóa bị từ chối, nói rõ",
    await text("dg"));
  const four = async () => {
    await query("SELECT ten, count(*) AS so FROM khach GROUP BY ten");
    return until(`/75[.,]?000/.test(document.querySelector(".dg-out")?.innerText ?? "")`);
  };
  ok(await four(),
    "câu đọc chạy được", await text("dg"));
  await shots("data-cau", four);
  const pg = () => ev(`(() => { const s = ${id("dg-src")};
    s.value = [...s.options].find((o) => /env|DATABASE/.test(o.text + o.value)).value;
    s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await pg();
  ok(await until(`!!${id("dg-connect")}`), "Postgres trong .env: đợi người dùng bấm Kết nối", await text("dg"));
  ok(!(await ev("document.body.innerText")).includes(PASS), "mật khẩu không hiện ở đâu");
  await click("dg-connect");
  ok(await until(`!!${id("dg-lib")}`), "thiếu thư viện: mời nhờ Levitate thêm", await text("dg"));
  S.slow = "tables";
  await ev(`(() => { const s = ${id("dg-src")}; s.value = [...s.options].find((o) => /quan\\.db/.test(o.text)).value;
    s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await sleep(100);
  await pg();
  for (let i = 0; i < 600 && !S.late; i++) await sleep(100);
  await sleep(400);
  S.slow = "";
  ok(S.late === 1 && await ev(`!!${id("dg-connect")} && !${id("dg-table")}`),
    "đổi nguồn lúc tệp cũ còn đang đọc: bảng của tệp cũ không hiện dưới tên nguồn mới", await text("dg"));
  await shots("data-ketnoi", async () => {
    await until(`!!${id("dg-src")} || !!${id("dg-lib")}`);
    if (await ev(`!!${id("dg-lib")}`)) return;
    await pg();
    await until(`!!${id("dg-connect")}`);
    await click("dg-connect");
    await until(`!!${id("dg-lib")}`);
  });
} catch (e) {
  ok(false, "bài thử dừng giữa chừng", [e.message, await text("cs-ship").catch(() => ""), t.logs.slice(-5)]);
  await t.shot("loi");
}
await P.end();
async function click2(k) { await until(`!!${id(k)}`); await click(k); }
