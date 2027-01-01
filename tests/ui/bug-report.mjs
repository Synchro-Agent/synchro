// Báo lỗi trên giao diện thật (npm run dev:mock, Chrome ẩn; BASE=… đổi máy, SHOTS=<thư mục> chụp ảnh):
// - Người dùng (không phải chủ sở hữu): mục "Báo lỗi" trong Cài đặt (tìm được bằng "góp ý"); ô ảnh nằm ngay dưới mô
//   tả, thấy được không cần cuộn; chọn ảnh bằng hộp chọn tệp, dán ảnh (báo "Đã thêm", cuộn tới ô ảnh), kéo ảnh vào
//   cửa sổ (lớp phủ "Thả ảnh để đính kèm" trên cả phần thân), gỡ ảnh, ảnh SVG bị từ chối kèm lời báo; xem trước thông
//   tin kỹ thuật; gửi xong hiện lời cảm ơn và báo lỗi nằm trong "Báo cáo đã gửi"; kéo thả không lọt sang khung chat.
// - Chủ sở hữu: không có mẫu gửi, có mục "Hộp thư báo lỗi" với chấm số chưa đọc; lọc, tìm, mở báo lỗi, xem ảnh cỡ thật
//   (← → chuyển ảnh, Esc chỉ đóng khung ảnh), tải ảnh / ZIP, sao chép Markdown, đổi trạng thái, trả lời, xóa.
// - Người dùng thấy trả lời kèm chấm "Có trả lời", mở ra thì hết chấm; thông báo trả lời hiện tiếng Anh khi giao
//   diện tiếng Anh. Màu: trạng thái Mới và chấm số không đỏ (đỏ chỉ cho lỗi "Không dùng được").
// - Sáng / tối, tiếng Việt / tiếng Anh, máy tính 1440px và điện thoại 390px: không tràn ngang, không chữ bị cắt mép.
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { login, openChrome, sleep } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.BASE ?? "http://localhost:3200";
const SHOTS = process.env.SHOTS ?? path.join(os.tmpdir(), "synchro-ui", "bug-report");
mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const owner = await login(B);
const user = await tempUser(B, "bug-ui", { name: "Lan Báo Lỗi", verified: true });
const ownerApi = async (method, p, body) => {
  const r = await fetch(B + p, { method, headers: { "content-type": "application/json", origin: B,
      cookie: owner.cookie },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
// Ảnh thử: hai ảnh chụp màn hình giả (PNG), một ảnh SVG phải bị từ chối.
const tmp = path.join(os.tmpdir(), "synchro-ui", "bug-report-files");
mkdirSync(tmp, { recursive: true });
const shotPng = (w, h, bg, bar) => sharp({ create: { width: w, height: h, channels: 3, background: bg } })
  .composite([{ input: { create: { width: w, height: Math.round(h / 8), channels: 3, background: bar } }, top: 0,
      left: 0 }])
  .png().toBuffer();
const files = [path.join(tmp, "man-hinh-chat.png"), path.join(tmp, "loi-artifact.png")];
writeFileSync(files[0], await shotPng(1280, 800, "#f4f2ec", "#2f3a4a"));
writeFileSync(files[1], await shotPng(900, 1200, "#20211d", "#b8412f"));
const PASTE_B64 = (await shotPng(640, 400, "#e9e6dc", "#2a7048")).toString("base64");

const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9397), name: "bug-report", shots: SHOTS });
const { P, ev, until, size, shot } = t;
await P("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"], origin: B })
  .catch((e) => console.log("  · không cấp được quyền clipboard:", e.message));
const as = async (who) => {
  await P("Network.clearBrowserCookies");
  await P("Network.setCookie", { name: "synchro_session", value: who.split("=")[1], url: B });
  // Đổi tài khoản phải tải lại trang: từ /#s=A sang /#s=B chỉ là đổi hash, trang cũ vẫn giữ người dùng trước.
  await P("Page.navigate", { url: "about:blank" });
  await until(`location.href === "about:blank"`, 10000);
};
const lang = (l) => ev(`localStorage.setItem("p:uilang", ${JSON.stringify(JSON.stringify(l))}); true`);
const open = async (tab, sel) => {
  await P("Page.navigate", { url: `${B}/#s=${encodeURIComponent(tab)}` });
  if (!(await until(`!!document.querySelector(${JSON.stringify(sel)})`,
      60000))) throw new Error(`không mở được ${tab}`);
  await sleep(500);
};
const text = (sel) => ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => e.textContent.trim())`);
const clickSel = (sel, i = 0) => ev(`(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${i}];
  if (!e) return false; e.click(); return true; })()`);
const clickText = (sel, s) => ev(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})]
  .find((x) => x.textContent.trim().includes(${JSON.stringify(s)}));
  if (!e) return false; e.click(); return true; })()`);
/** Màu nền tính ra của phần tử đầu tiên khớp sel, và màu của một biến CSS (để so "có phải đỏ không"). */
const bg = (sel) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).backgroundColor`);
const tokenColor = (v) => ev(`(() => { const e = document.createElement("i"); e.style.background = "var(${v})";
  document.querySelector(".sy-settings").append(e); const c = getComputedStyle(e).backgroundColor; e.remove();
  return c; })()`);
const toast = (re) => until(`[...document.querySelectorAll(".toast")].some((x) => ${re}.test(x.textContent))`, 4000);
const inView = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false;
  const r = e.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 40; })()`);
// Không tràn ngang, không phần tử nào của mục Báo lỗi vượt ra ngoài thân Cài đặt.
const FIT = `(() => { const b = document.querySelector(".s-body"), r = b.getBoundingClientRect();
  const out = [...b.querySelectorAll(".br *")].filter((e) => { const x = e.getBoundingClientRect();
    return x.width && x.height && (x.left < r.left - 1 || x.right > r.right + 1)
        && !e.closest(".br-errs,.br-tech dd"); })
    .map((e) => e.className || e.tagName).slice(0, 5);
  return { page: document.scrollingElement.scrollWidth <= innerWidth, body: b.scrollWidth <= b.clientWidth + 1,
      out }; })()`;
const fits = async (tag) => { const f = await ev(FIT); ok(f.page && f.body && !f.out.length,
    `${tag}: không tràn ngang`, f); };
// Tệp đưa vào trang bằng DataTransfer (dán, kéo thả) như trình duyệt làm.
const DT = (name, b64,
    type) => `(() => { const b = Uint8Array.from(atob(${JSON.stringify(b64)}), (c) => c.charCodeAt(0));
  const dt = new DataTransfer(); dt.items.add(new File([b], ${JSON.stringify(name)},
      { type: ${JSON.stringify(type)} }));
  return dt; })()`;
const notices = [];

try {
  console.log("1. Người dùng: mục Báo lỗi");
  await as(user.cookie);
  await size(1440, 900);
  await t.theme("light");
  await P("Page.navigate", { url: B + "/" });
  await until(`!!document.querySelector(".composer textarea")`, 60000);
  await lang("vi");
  await open("Report a bug", ".br-form");
  const nav = await text(".s-item .s-lbl");
  ok(nav.includes("Báo lỗi") && !nav.includes("Hộp thư báo lỗi"),
      "thanh mục: có Báo lỗi, không có hộp thư của chủ sở hữu", nav);
  ok(await ev(`!!document.querySelector(".s-item.on .br-navic svg")`), "icon con bọ ở mục đang chọn");
  ok((await text(".sy-sbody-h h2"))[0] === "Báo lỗi", "tiêu đề mục: Báo lỗi");
  ok(await inView(".br-drop-in .btn"), "ô ảnh nằm ngay dưới mô tả, thấy được ở 1440×900 không cần cuộn");
  await shot("01-nguoi-dung-trong");
  await fits("mẫu trống 1440");

  await ev(`document.querySelector(".br-form input.field").focus()`);
  await t.type("Không gửi được tin nhắn có ảnh");
  await ev(`document.querySelector(".br-form textarea").focus()`);
  await t.type("Bấm Gửi sau khi đính kèm ảnh thì vòng quay chạy mãi, tin nhắn không đi.");
  ok(await clickText(".br-chips button", "Tệp & artifact"), "chọn loại lỗi");
  ok(await clickText(".br-chips button", "Ảnh hưởng công việc"), "chọn mức độ");
  ok(await ev(`[...document.querySelectorAll(".br-chips button[aria-checked=true]")].length === 2`),
      "hai lựa chọn được đánh dấu");

  // Hộp chọn tệp
  const { root } = await P("DOM.getDocument", { depth: 0 });
  const { nodeId } = await P("DOM.querySelector", { nodeId: root.nodeId, selector: ".br-form input[type=file]" });
  await P("DOM.setFileInputFiles", { nodeId, files });
  ok(await until(`document.querySelectorAll(".br-pick").length === 2`, 5000), "chọn 2 ảnh bằng hộp chọn tệp");
  // Dán ảnh khi ô ảnh đang ở ngoài màn hình (đã cuộn xuống cuối): báo một dòng và cuộn ô ảnh vào tầm nhìn.
  await ev(`(() => { const b = document.querySelector(".s-body"); b.scrollTop = b.scrollHeight; return true; })()`);
  await sleep(200);
  ok(!(await inView(".br-drop")), "đã cuộn: ô ảnh nằm ngoài màn hình");
  await ev(`document.querySelector(".br-form textarea").dispatchEvent(new ClipboardEvent("paste", { bubbles: true,
    cancelable: true, clipboardData: ${DT("dan-tu-clipboard.png", PASTE_B64, "image/png")} })); true`);
  ok(await until(`document.querySelectorAll(".br-pick").length === 3`, 5000), "dán ảnh từ clipboard");
  ok(await toast("/Đã thêm 1 ảnh/"), "dán xong: báo Đã thêm 1 ảnh");
  ok(await until(`(() => { const r = document.querySelector(".br-drop").getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight; })()`, 3000), "dán xong: ô ảnh được cuộn vào tầm nhìn");
  // Kéo thả: kéo vào bất kỳ đâu trong cửa sổ (ở đây là phần giới thiệu trên cùng, ô ảnh có thể đang khuất) thì lớp
  // phủ "Thả ảnh để đính kèm" che cả phần thân Cài đặt; thả xong ảnh vào mẫu, không vào ô soạn tin phía sau.
  await ev(`(() => { document.querySelector(".s-body").scrollTop = 0; return true; })()`);
  await sleep(250);
  await ev(`window.__dt = ${DT("keo-tha.png", PASTE_B64, "image/png")};
    document.querySelector(".br-intro").dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true,
      dataTransfer: window.__dt })); true`);
  ok(await until(`!!document.querySelector(".br-dropov") && !!document.querySelector(".br-drop.on")`, 2000),
    "kéo vào: lớp phủ thả ảnh hiện");
  const cover = await ev(`(() => { const o = document.querySelector(".br-dropov").getBoundingClientRect(),
    b = document.querySelector(".s-body").getBoundingClientRect();
    return [Math.round(o.top - b.top), Math.round(o.height - b.height), getComputedStyle(document
      .querySelector(".br-dropov")).visibility, document.querySelector(".br-dropov b").textContent]; })()`);
  ok(cover[0] === 0 && cover[1] === 0 && cover[2] === "visible" && cover[3] === "Thả ảnh để đính kèm",
    "lớp phủ che đúng phần thân Cài đặt, nói rõ thả để đính kèm", cover);
  await sleep(250);
  await shot("02-dang-keo-anh");
  ok(!(await ev(`!!document.querySelector(".drop")`)), "khung thả tệp của chat không hiện");
  await ev(`document.querySelector(".br-drop").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true,
    dataTransfer: window.__dt })); true`);
  ok(await until(`document.querySelectorAll(".br-pick").length === 4 && !document.querySelector(".br-drop.on")
    && !document.querySelector(".br-dropov")`, 5000), "thả ảnh vào mẫu, lớp phủ biến mất");
  ok(!(await ev(`!!document.querySelector(".composer .att, .composer .chip-file, .attach-strip .as-item")`)),
    "tệp thả không bị đính vào ô soạn tin");
  await ev(`document.querySelector(".br-drop").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true,
    dataTransfer: ${DT("x.svg", btoa("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/svg+xml")} })); true`);
  ok(await until(`/PNG, JPG, WebP/.test(document.querySelector(".br-note")?.textContent ?? "")`, 3000)
    && await ev(`document.querySelectorAll(".br-pick").length === 4`), "SVG bị từ chối kèm lời báo");
  ok(await ev(`[...document.querySelectorAll(".br-pick img")]
    .every((i) => i.src.startsWith("blob:") && i.naturalWidth > 0)`),
    "ảnh xem trước hiện được");
  await clickSel(".br-pick-x", 3);
  ok(await until(`document.querySelectorAll(".br-pick").length === 3`, 3000), "gỡ một ảnh");
  // Thông tin kỹ thuật
  ok(await ev(`document.querySelector(".br-techbox [role=switch]")?.getAttribute("aria-checked") === "true"`),
    "thông tin kỹ thuật: bật sẵn");
  await clickSel(".br-peek");
  const tech = await text(".br-tech dt");
  ok(["Trang", "Trình duyệt", "Hệ điều hành", "Màn hình", "Bản build"].every((x) => tech.includes(x)),
    "xem trước đúng các dòng sẽ gửi", tech);
  await shot("03-mau-da-dien");
  await fits("mẫu đã điền 1440");

  await clickSel(".br-foot .btn.dark");
  ok(await until(`!!document.querySelector(".br-done")`, 30000), "gửi xong: lời cảm ơn");
  const sent = await text(".br-item-t");
  ok(sent[0] === "Không gửi được tin nhắn có ảnh", "báo lỗi nằm đầu danh sách đã gửi", sent);
  ok((await text(".br-item .br-pill"))[0] === "Mới", "trạng thái Mới");
  const newDot = await bg(".br-item .br-pill.st-new i"), red = await tokenColor("--ds-bad");
  ok(newDot !== red && newDot === await tokenColor("--ds-ink"), "chấm trạng thái Mới màu mực, không đỏ",
    [newDot, red]);
  await shot("04-da-gui");
  const mine = (await user.api("GET", "/api/bug-reports")).j;
  const rep = mine.reports[0];
  ok(rep.images.length === 3 && rep.category === "files" && rep.severity === "work" && rep.tech?.browser,
    "máy chủ nhận đủ: 3 ảnh, loại, mức độ, thông tin kỹ thuật", rep);

  console.log("1b. Ô tìm của Cài đặt tìm ra mục Báo lỗi");
  for (const q of ["góp ý", "feedback", "ảnh chụp màn hình"]) {
    await ev(`(() => { const i = document.querySelector(".s-nav .s-search input"); const set = Object
      .getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(i, ${JSON.stringify(q)});
      i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    ok(await until(`[...document.querySelectorAll(".s-nav .s-item .s-lbl")].some((x) => x.textContent === "Báo lỗi")`,
      3000), `tìm "${q}": ra mục Báo lỗi`, await text(".s-nav .s-item .s-lbl"));
  }
  await ev(`(() => { const i = document.querySelector(".s-nav .s-search input"); const set = Object
    .getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(i, "");
    i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);

  console.log("2. Người dùng: điện thoại, tối, tiếng Anh");
  await clickSel(".br-done .btn");
  await size(390, 844, true);
  await P("Page.reload");
  await until(`!!document.querySelector(".br-form")`, 60000);
  await sleep(600);
  await shot("05-dien-thoai-sang");
  await fits("điện thoại 390");
  await t.theme("dark");
  await sleep(400);
  await shot("06-dien-thoai-toi");
  await ev(`document.querySelector(".br-list")?.scrollIntoView(); true`);
  await clickSel(".br-item-h");
  await sleep(500);
  await shot("07-dien-thoai-toi-mo-bao-loi");
  await fits("điện thoại 390, mở báo lỗi");
  await size(1440, 900);
  await lang("en");
  await P("Page.reload");
  await until(`!!document.querySelector(".br-form")`, 60000);
  await sleep(1200);
  ok((await text(".br-foot .btn.dark"))[0] === "Send report" && (await text(".sy-sbody-h h2"))[0] === "Report a bug",
    "tiếng Anh: nút Send report, tiêu đề Report a bug", await text(".br-foot .btn.dark"));
  ok((await text(".br-chips button")).includes("Network & connections"), "tiếng Anh: nhãn loại lỗi theo ngữ cảnh",
    await text(".br-chips button"));
  await shot("08-tieng-anh-toi");
  await lang("vi");
  await t.theme("light");

  console.log("3. Chủ sở hữu: hộp thư");
  await as(owner.cookie);
  await open("Bug reports", ".bi-list");
  const onav = await text(".s-item .s-lbl");
  ok(onav.includes("Hộp thư báo lỗi") && !onav.includes("Báo lỗi"),
    "chủ sở hữu: có Hộp thư báo lỗi, không có mẫu gửi", onav);
  ok(await until(`Number(document.querySelector(".s-item .br-dot")?.textContent) >= 1`, 5000), "chấm số chưa đọc");
  ok((await text(".bi-row .bi-t")).includes("Không gửi được tin nhắn có ảnh"), "báo lỗi mới có trong hộp thư");
  ok(await ev(`!!document.querySelector(".bi-row.unread")`), "dòng chưa đọc in đậm, có chấm");
  await shot("10-chu-so-huu-hop-thu");
  await fits("hộp thư 1440");
  await ev(`(() => { const i = document.querySelector(".bi-bar input"); const set = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype, "value").set; set.call(i, "tin nhắn có ảnh"); i.dispatchEvent(new Event("input",
    { bubbles: true })); return true; })()`);
  ok(await until(`document.querySelectorAll(".bi-row").length >= 1 && [...document.querySelectorAll(".bi-t")]
    .every((x) => /tin nhắn có ảnh/i.test(x.textContent))`, 5000), "tìm theo tiêu đề");
  ok(await until(`Number(document.querySelector(".bi-tabs button i").textContent)
    === document.querySelectorAll(".bi-row").length`, 3000), "số trên thẻ Tất cả khớp danh sách đang tìm",
  [await text(".bi-tabs button i"), await ev(`document.querySelectorAll(".bi-row").length`)]);
  await clickText(".bi-tabs button", "Đã sửa");
  ok(await until(`!document.querySelector(".bi-row") && !!document.querySelector(".bi-empty")`, 5000),
    "lọc Đã sửa: trống, có lời báo");
  ok(await ev(`[...document.querySelectorAll(".bi-tabs button")].find((b) => b.textContent.startsWith("Đã sửa"))
    .querySelector("i").textContent === "0"`), "thẻ Đã sửa ghi 0, khớp danh sách trống");
  await clickText(".bi-tabs button", "Mới");
  ok(await until(`document.querySelectorAll(".bi-row").length >= 1`, 5000), "lọc Mới: có báo lỗi");
  await ev(`[...document.querySelectorAll(".bi-row")]
    .find((r) => r.textContent.includes("Không gửi được tin nhắn có ảnh")).click(); true`);
  ok(await until(`document.querySelectorAll(".bi-d .br-thumb").length === 3`, 10000), "chi tiết: 3 ảnh");
  ok((await text(".bi-who span"))[1] === user.email, "chi tiết: email người gửi");
  ok(await until(`!document.querySelector(".s-item .br-dot")
    || Number(document.querySelector(".s-item .br-dot").textContent) < 99`, 3000), "chấm số cập nhật sau khi mở");
  const gap = await ev(`Math.round(document.querySelector(".bi-head h3").getBoundingClientRect().top
    - document.querySelector(".bi-back").getBoundingClientRect().bottom)`);
  ok(gap >= 8 && gap <= 18, "tiêu đề báo lỗi nằm sát nút quay lại (8–18 px)", gap);
  const unreadDot = await ev(`getComputedStyle(document.querySelector(".s-item .br-dot") ?? document.body)
    .backgroundColor`);
  ok(unreadDot !== await tokenColor("--ds-bad"), "chấm số ở thanh mục không đỏ", unreadDot);
  ok(await until(`[...document.querySelectorAll(".bi-d .br-thumb img")]
    .every((i) => i.complete && i.naturalWidth > 0)`, 8000), "chi tiết: ảnh thu nhỏ tải xong");
  await shot("11-chu-so-huu-chi-tiet");
  await fits("chi tiết 1440");
  // Khung xem ảnh
  await clickSel(".bi-d .br-thumb", 0);
  ok(await until(`!!document.querySelector(".br-lb img") && document.querySelector(".br-lb img").naturalWidth === 1280`,
    8000), "khung xem ảnh: ảnh cỡ thật");
  await sleep(300);
  await shot("12-xem-anh-co-that");
  await t.key("ArrowRight", "ArrowRight", 39);
  ok(await until(`/2\\/3/.test(document.querySelector(".br-lb-meta")?.textContent ?? "")`, 3000), "→: ảnh sau");
  const dlHref = await ev(`document.querySelector(".br-lb-bar a[download]").getAttribute("href")`);
  const dl = await ev(`fetch(${JSON.stringify(dlHref)}).then((r) => [r.status, r.headers.get("content-disposition"),
    r.headers.get("content-type")])`);
  ok(dl[0] === 200 && /^attachment/.test(dl[1]) && dl[2] === "image/png", "tải một ảnh: attachment, đúng loại", dl);
  ok(await ev(`!!document.querySelector(".br-lb-bar a[target=_blank]")`), "trên web: có nút mở ảnh gốc");
  await t.key("Escape", "Escape", 27);
  ok(await until(`!document.querySelector(".br-lb") && !!document.querySelector(".sy-settings")`, 3000),
    "Esc: đóng khung ảnh, Cài đặt vẫn mở");
  // Synchro Desktop mở target=_blank bằng trình duyệt của máy (không có phiên đăng nhập): khung ảnh không có nút đó.
  await ev(`window.synchroDesktop = { api: 1 }; true`);
  await clickSel(".bi-d .br-thumb", 0);
  ok(await until(`!!document.querySelector(".br-lb img")`, 5000)
    && await ev(`!document.querySelector(".br-lb-bar a[target=_blank]")
      && !!document.querySelector(".br-lb-bar a[download]")`), "trong Synchro Desktop: chỉ còn nút tải về");
  await t.key("Escape", "Escape", 27);
  await until(`!document.querySelector(".br-lb")`, 3000);
  await ev(`delete window.synchroDesktop; true`);
  const zip = await ev(`fetch(document.querySelector(".bi-acts a[download]").getAttribute("href")).then((r) =>
    [r.status, r.headers.get("content-type")])`);
  ok(zip[0] === 200 && zip[1] === "application/zip", "Tải tất cả: ZIP", zip);
  await clickText(".bi-acts .btn", "Sao chép Markdown");
  const md = await until(`navigator.clipboard.readText()
    .then((s) => s.startsWith("## Không gửi được tin nhắn có ảnh"))`, 4000);
  ok(md, "Sao chép Markdown vào clipboard");
  // Đổi trạng thái bằng ô chọn
  await ev(`document.querySelector(".bi-acts button[aria-haspopup=listbox]").click(); true`);
  ok(await until(`!!document.querySelector(".dd-list [role=option]")`, 3000), "mở ô chọn trạng thái");
  await clickText(".dd-list [role=option]", "Đã sửa");
  ok(await until(`/Đã sửa/.test(document.querySelector(".bi-acts button[aria-haspopup=listbox]").textContent)`, 5000),
    "đổi trạng thái: Đã sửa");
  // Trả lời
  await ev(`document.querySelector(".bi-d textarea").focus()`);
  await t.type("Cảm ơn bạn! Lỗi đã được sửa ở bản mới nhất.");
  await clickText(".bi-d .br-foot .btn", "Gửi trả lời");
  ok(await until(`/Cập nhật trả lời/.test(document.querySelector(".bi-d .br-foot .btn").textContent)`, 8000),
      "đã gửi trả lời");
  await shot("13-chu-so-huu-da-tra-loi");
  const after = (await ownerApi("GET", `/api/bug-reports/${rep.id}`)).j.report;
  ok(after.status === "fixed" && after.reply.startsWith("Cảm ơn bạn!"), "máy chủ lưu trạng thái và trả lời", after);
  await size(390, 844, true);
  await sleep(500);
  await shot("14-chu-so-huu-chi-tiet-dien-thoai");
  await fits("chi tiết điện thoại 390");
  await t.theme("dark");
  await clickSel(".bi-back");
  await until(`!!document.querySelector(".bi-list")`, 5000);
  await sleep(400);
  await shot("15-chu-so-huu-hop-thu-dien-thoai-toi");
  await fits("hộp thư điện thoại 390");
  await size(1440, 900);
  await sleep(300);
  await shot("16-chu-so-huu-hop-thu-toi");
  await t.theme("light");

  console.log("4. Người dùng thấy trả lời");
  await as(user.cookie);
  await open("Report a bug", ".br-list");
  ok(await until(`!!document.querySelector(".s-item .br-dot")`, 5000), "chấm trả lời chưa đọc ở thanh mục");
  ok((await text(".br-item .br-new")).length === 1 && (await text(".br-item .br-pill"))[0] === "Đã sửa",
    "dòng báo lỗi: Có trả lời, Đã sửa");
  ok(await bg(".s-item .br-dot") !== await tokenColor("--ds-bad"), "chấm trả lời màu mực, không đỏ (tin vui)");
  ok(/Lỗi đã được sửa/.test((await text(".br-reply-peek"))[0] ?? ""), "dòng báo lỗi có đoạn đầu của trả lời");
  await ev(`document.querySelector(".br-sent").scrollIntoView({ block: "start" }); true`);
  await sleep(300);
  await shot("17-nguoi-dung-co-tra-loi");
  await clickSel(".br-item-h");
  ok(await until(`/Lỗi đã được sửa/.test(document.querySelector(".br-reply")?.textContent ?? "")`, 5000),
      "đọc trả lời");
  ok(await until(`!document.querySelector(".s-item .br-dot") && !document.querySelector(".br-new")`, 5000),
    "mở ra: hết chấm");
  await ev(`document.querySelector(".br-item.open").scrollIntoView({ block: "start" }); true`);
  await sleep(300);
  await shot("17b-nguoi-dung-doc-tra-loi");
  // Thông báo "Synchro đã trả lời…" ở nút chuông: máy chủ lưu chữ tiếng Việt, giao diện tiếng Anh hiện tiếng Anh.
  await lang("en");
  // Tải lại để trang đọc ngôn ngữ mới, đóng Cài đặt rồi mở chuông.
  await P("Page.reload");
  await until(`!!document.querySelector(".sy-settings .close")`, 60000);
  await clickSel(".sy-settings .close");
  await until(`!document.querySelector(".sy-settings")`, 5000);
  await until(`!!document.querySelector(".side-bell>button")`, 60000);
  await clickSel(".side-bell>button");
  ok(await until(`[...document.querySelectorAll(".bell-row>span")]
    .some((b) => b.textContent === "Synchro replied to your bug report")`, 60000),
  "chuông tiếng Anh: tiêu đề thông báo trả lời bằng tiếng Anh", await text(".bell-row>span"));
  await sleep(400);
  await shot("17c-chuong-tieng-anh");
  await lang("vi");

  console.log("5. Chủ sở hữu xóa báo lỗi");
  await as(owner.cookie);
  await open("Bug reports", ".bi-list");
  await ev(`[...document.querySelectorAll(".bi-row")]
    .find((r) => r.textContent.includes("Không gửi được tin nhắn có ảnh")).click(); true`);
  await until(`!!document.querySelector(".bi-del")`, 8000);
  await clickSel(".bi-del");
  // Hộp xác nhận nằm trên hộp Cài đặt (cũng là .overlay .modal): tìm đúng lớp cf-top của hộp xác nhận.
  ok(await until(`!!document.querySelector(".overlay.cf-top [role=alertdialog]")`, 5000), "hỏi lại trước khi xóa");
  await sleep(300);
  await shot("18-hoi-xoa");
  await ev(`[...document.querySelectorAll(".overlay.cf-top .modal-foot button")]
    .find((b) => b.textContent.trim() === "Xóa").click(); true`);
  ok(await until(`!!document.querySelector(".bi-list, .bi-empty") && ![...document.querySelectorAll(".bi-t")]
    .some((x) => x.textContent.includes("Không gửi được tin nhắn có ảnh"))`, 8000),
    "xóa xong: về hộp thư, không còn dòng đó");
  ok((await ownerApi("GET", `/api/bug-reports/${rep.id}`)).s === 404, "máy chủ: báo lỗi đã xóa");
  ok(!t.logs.length, "không có lỗi JavaScript", t.logs);
} catch (e) {
  fail++;
  console.log("  ✗ lỗi giữa chừng:", e.message);
  await shot("zz-loi").catch((x) => console.log("  · không chụp được ảnh lỗi:", x.message));
} finally {
  t.close();
  // Dọn: báo lỗi còn lại của người dùng tạm (xóa tài khoản xóa luôn), thông báo "Có báo lỗi mới" vừa tạo cho
  // chủ sở hữu.
  await user.remove();
  try {
    const d = user.db();
    notices.push(...d.prepare("SELECT id FROM notices WHERE owner = ? AND link = 'settings:Bug reports' AND read = 0")
      .all(owner.uid));
    d.prepare("DELETE FROM notices WHERE owner = ? AND link = 'settings:Bug reports' AND read = 0").run(owner.uid);
    d.close();
  } catch (e) { console.log("  · không dọn được thông báo:", e.message); }
}
console.log(`\nẢnh: ${SHOTS}\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
