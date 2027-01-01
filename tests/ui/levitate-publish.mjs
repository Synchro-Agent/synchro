// Ba phần Đưa lên web, Chia sẻ phiên, Dữ liệu chạy trong trang /code thật của dev:mock, rồi mở bằng trình duyệt của một
// khách chưa đăng nhập: chính sách nội dung của /code cho khung xem trước hiện, trang công khai chạy được script và CSS
// của nó nhưng không đọc được cookie hay API của Synchro, gỡ xuống là đường dẫn chết ngay. Mọi lối vào: cuối lượt, menu
// ⋮, bảng lệnh, xóa phiên. Phần từng màn hình ở tests/ui/levitate-ship.mjs.
// Chạy: SYNCHRO_URL=http://localhost:3200 node tests/ui/levitate-publish.mjs   SHOTS=<thư mục>: giữ ảnh.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200", J = JSON.stringify, SID = Date.now();
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : J(x ?? null).slice(0, 700));
};
const u = await tempUser(B, "lev-ship", { verified: true });
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9674), name: `levship-${process.pid}`,
  shots: process.env.SHOTS });
const { P, ev } = t;
const shot = (n) => (process.env.SHOTS ? t.shot(`live-${n}`) : null);
const tid = (id) => `document.querySelector('[data-testid="${id}"]')`;
const need = async (expr, what, ms = 60000) => {
  if (!(await t.until(expr, ms))) throw new Error("quá giờ: " + what);
};
const click = async (id) => {
  await need(`!!${tid(id)}?.offsetWidth`, id);
  const [x, y] = await ev(`(() => { const e = ${tid(id)}; e.scrollIntoView({ block: "nearest", inline: "nearest" });
    const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  await t.click(x, y);
  await sleep(300);
};
const menu = async (k) => { await click("cs-head-more"); await click(`cs-head-${k}`); };
const esc = async () => { await t.key("Escape", "Escape", 27); await sleep(300); };
const csp = [];
t.on("Log.entryAdded", ({ entry }) => {
  if (/Content Security Policy/.test(entry.text)) csp.push(entry.text.slice(0, 260));
});
await P("Log.enable");
// Lỗi vẽ trang: khung chung của Synchro thay cả trang bằng lời báo, nguyên nhân chỉ có ở console.
t.on("Runtime.consoleAPICalled", (p) => { if (p.type === "error") {
  t.logs.push(p.args.map((a) => a.description ?? a.value ?? "").join(" ").slice(0, 700));
} });
// Trang đã đưa lên web nhắn cho trang mẹ những gì nó làm được; bài thử đọc lời nhắn này.
await P("Page.addScriptToEvaluateOnNewDocument", { source:
  `if (self === top) { window.told = [];
    addEventListener("message", (e) => e.data?.site && window.told.push(e.data)); }` });
const cookie = (on) => (on ? P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B })
  : P("Network.clearBrowserCookies"));
const go = async (p) => {
  await P("Page.navigate", { url: "about:blank" });
  await P("Page.navigate", { url: B + p });
};
const told = async () => {
  await need("window.told?.length > 0", "trang nhắn về");
  return ev("window.told.at(-1)");
};
// Tấm che chỉ gỡ khi lớp giao diện đã vẽ xong; bấm trước lúc đó là bấm vào trang dở dang.
const opened = async () => {
  await need(`!!${tid("cs-turn-ship")}?.offsetWidth && !document.querySelector(".cs-cover")`, "phiên mở xong", 180000);
  await sleep(1500);
};
// Hộp thoại phải che được chữ phía sau nó.
const solid = () => ev(`(() => { const s = getComputedStyle(document.querySelector(".cs-dialog"));
  const a = s.backgroundColor.match(/^rgba?\\([^)]*?,\\s*([\\d.]+)\\)$/)?.[1];
  return { nen: s.backgroundColor, hinh: s.backgroundImage.slice(0, 60), duc: s.backgroundImage !== "none" ||
    (s.backgroundColor.startsWith("rgba") ? +a > 0.7 : true) }; })()`);
const visit = async (p) => { await cookie(false); await go(p); };
const status = async (p) => (await fetch(B + p, { redirect: "manual" })).status;

const PAGE = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Quán Cà Phê Sáng</title>
<link rel="stylesheet" href="/trang.css"></head><body><h1>Quán Cà Phê Sáng</h1><p>Mở cửa từ 6 giờ.</p>
<script type="module" src="/app.js"></script></body></html>`;
const APP = `const say = (o) => parent.postMessage({ site: 1, ...o }, "*");
let cookie = "", store = "", api = "", up = "";
try { cookie = document.cookie; } catch (e) { cookie = "chặn " + e.name; }
try { localStorage.setItem("a", "1"); store = localStorage.getItem("a"); } catch (e) { store = "chặn " + e.name; }
try { api = "vào được " + (await fetch(${J(B)} + "/api/auth/me", { credentials: "include" })).status; }
catch { api = "chặn"; }
try { up = parent.document.title; } catch { up = "chặn"; }
const ready = () => say({ cookie, store, api, up, origin: String(self.origin),
  mau: getComputedStyle(document.body).backgroundColor, chu: document.querySelector("h1").textContent });
document.readyState === "complete" ? ready() : addEventListener("load", ready);`;
const write = async (p, content) => {
  const r = await u.api("POST", "/api/ws", { op: "write", sid: SID, path: p, content });
  if (r.s !== 200) throw new Error(`ghi ${p}: ${r.s} ${J(r.j)}`);
};
const step = (id, p) => ({ k: "tool", id, name: "write_file", input: { path: p }, output: "Đã ghi", ok: true,
  done: true, diff: { path: p, add: 5, del: 0, patch: "" } });

try {
  await write("index.html", PAGE);
  await write("trang.css", "body{background:rgb(250, 240, 220);font:18px system-ui;padding:40px}");
  await write("app.js", APP);
  await write(".env", "API_TOKEN=k9Qz7Lm2Xc4Vb8Nn1Rt5Yp0\n");
  const file = path.join(os.tmpdir(), `lev-publish-${process.pid}.db`);
  execFileSync("python3", ["-c", `import sqlite3,sys
c=sqlite3.connect(sys.argv[1])
c.execute("CREATE TABLE khach(id INTEGER PRIMARY KEY, ten TEXT)")
c.executemany("INSERT INTO khach(ten) VALUES(?)", [("Đặng An",),("Lê Bình",)])
c.commit()`, file]);
  const form = new FormData();
  for (const [k, v] of Object.entries({ sid: String(SID), dir: ".", name: "quan.db" })) form.append(k, v);
  form.append("file", new Blob([fs.readFileSync(file)]), "quan.db");
  const up = await fetch(`${B}/api/ws/upload`, { method: "POST", body: form, headers: { origin: B, cookie: u.cookie } });
  fs.rmSync(file);
  if (!up.ok) throw new Error(`tải tệp lên: ${up.status} ${await up.text()}`);
  const put = await u.api("PUT", "/api/code/sessions", { id: SID, title: "Trang quán cà phê", data: { sel: {}, nodes: [
    { id: 1, parent: 0, done: true, atts: [], mode: "code", time: SID,
      user: "Làm trang cho quán cà phê", ai: "Trang đã xong, mã thử là k9Qz7Lm2Xc4Vb8Nn1Rt5Yp0.",
      steps: [step("a", "index.html"), step("b", "trang.css"), step("c", "app.js"),
        { k: "text", text: "Trang đã xong, mã thử là k9Qz7Lm2Xc4Vb8Nn1Rt5Yp0." }] }] } });
  if (put.s !== 200) throw new Error("lưu phiên: " + J(put));

  console.log("1. Đưa lên web từ cuối lượt");
  await cookie(true);
  await t.size(1440, 900);
  await go(`/code#s=${SID}`);
  await opened();
  await shot("cuoi-luot");
  await click("cs-turn-ship");
  await need(`!!${tid("cs-ship-pick")} || !!${tid("cs-ship-go")}`, "danh sách trang");
  if (await ev(`!!${tid("cs-ship-pick")}`)) await click("cs-ship-pick");
  await need(`!!${tid("cs-ship-go")}`, "bản xem trước");
  let m = await told();
  ok(m.chu === "Quán Cà Phê Sáng" && m.mau === "rgb(250, 240, 220)",
    "khung xem trước trong /code chạy đúng CSS và script của trang", { m, csp });
  const box = await solid();
  ok(box.duc, "hộp thoại có nền đục", box);
  await sleep(600);
  await shot("xem-truoc");
  await click("cs-ship-go");
  await need(`!!${tid("cs-ship-url")}`, "địa chỉ");
  const url = new URL(await ev(`${tid("cs-ship-url")}.value`)).pathname;
  ok(/^\/apps\/[\w-]+$/.test(url), "có địa chỉ riêng", url);
  await shot("da-len");
  await esc();
  ok(await t.until(`!!${tid("cs-ship-chip")}?.offsetWidth`, 15000), "dưới ô soạn có dấu Đã lên web");

  console.log("2. Khách mở trang");
  await visit(url);
  m = await told();
  ok(m.chu === "Quán Cà Phê Sáng" && m.mau === "rgb(250, 240, 220)", "khách không có tài khoản vẫn mở được", m);
  ok(m.origin === "null" && !/synchro/.test(m.cookie) && m.api === "chặn" && m.up === "chặn",
    "mã của trang không đọc được cookie, API hay trang mẹ", m);
  ok(m.store === "1", "localStorage vẫn dùng được trong lúc mở", m.store);
  ok(await ev(`document.querySelector(".site-line").innerText.includes("Synchro")`), "có dòng nói ai làm trang");
  await shot("khach-xem");
  await t.size(390, 844, true);
  ok(await ev("document.documentElement.scrollWidth <= innerWidth"), "390: không tràn ngang");
  await shot("khach-xem-390");
  await t.size(1440, 900);
  const h = await fetch(B + url, { headers: { "user-agent": "bot" } });
  ok(/noindex/.test(await h.text() + (h.headers.get("x-robots-tag") ?? "")), "không vào công cụ tìm kiếm");

  console.log("3. Chia sẻ phiên từ menu của phiên");
  await cookie(true);
  await go(`/code#s=${SID}`);
  await opened();
  await menu("share");
  await need(`!!${tid("cs-share-view")} && !${tid("cs-share-go")}?.disabled`, "bản xem trước");
  ok(!(await ev(`${tid("cs-share")}.innerText`)).includes("k9Qz7Lm2"), "khóa trong .env bị che khỏi bản chia sẻ");
  await sleep(500);
  await shot("chia-se");
  await click("cs-share-go");
  await need(`!!${tid("cs-share-url")}`, "đường dẫn chia sẻ");
  const share = new URL(await ev(`${tid("cs-share-url")}.value`)).pathname;
  await esc();
  csp.length = 0;
  await visit(share);
  await need(`!!document.querySelector(".cv-thread")`, "trang chia sẻ");
  const body = await ev("document.body.innerText");
  ok(body.includes("Làm trang cho quán cà phê") && !body.includes("k9Qz7Lm2"),
    "khách đọc được hội thoại, không có khóa",
    body.slice(0, 400));
  await ev("document.fonts.ready.then(() => 1)");
  ok(await ev(`getComputedStyle(document.querySelector(".cv-page")).fontFamily
    .startsWith('"Google Sans Flex"') && document.fonts.check('350 14px "Google Sans Flex"')`) && !csp.length,
    "đúng phông, không gì bị chặn", csp);
  // Màu bong bóng phủ lên nền trắng phải lệch nền đủ để thấy; màu nhạt của trang chat từng chìm hẳn ở đây.
  const lech = await ev(`(() => { const x = Object.assign(document.createElement("canvas"), { width: 1, height: 1 })
      .getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, 1, 1);
    x.fillStyle = getComputedStyle(document.querySelector(".cv-user")).backgroundColor; x.fillRect(0, 0, 1, 1);
    return 255 - x.getImageData(0, 0, 1, 1).data[1]; })()`);
  ok(lech >= 12, "bong bóng câu hỏi thấy được trên nền trang", lech);
  await sleep(500);
  await shot("khach-doc");

  console.log("4. Khung Dữ liệu, bảng lệnh, gỡ, xóa phiên");
  await cookie(true);
  await go(`/code#s=${SID}`);
  await opened();
  await menu("data");
  await click("dg-table");
  ok(await t.until(`${tid("dg-grid")}?.innerText.includes("Đặng An")`, 30000),
    "bảng của dự án hiện trong khung Dữ liệu",
    await ev(`${tid("dg")}?.innerText ?? ""`));
  await shot("du-lieu");
  await t.key("k", "KeyK", 75, 4);
  await sleep(500);
  const pal = await ev("document.body.innerText");
  ok(pal.includes("Cho sản phẩm một địa chỉ riêng") && pal.includes("Đường dẫn chỉ đọc"), "bảng lệnh có hai lệnh");
  await esc();
  await click("cs-ship-chip");
  await click("cs-ship-down");
  await click("cs-ship-down-ok");
  await t.until(`!${tid("cs-ship")}`, 20000);
  ok(await status(url) === 404, "gỡ xuống: đường dẫn chết ngay", await status(url));
  const del = await u.api("DELETE", `/api/code/sessions?id=${SID}`);
  ok(del.s === 200 && await status(share) === 404, "xóa phiên: đường dẫn chia sẻ cũng chết", { s: del.s, j: del.j });
} catch (e) {
  ok(false, "bài thử dừng giữa chừng", [e.message, csp.slice(0, 3), t.logs.slice(-3)]);
  await shot("loi");
} finally {
  t.close();
  await u.remove?.();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
