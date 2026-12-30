// Khung Xem trước của Levitate (ui/codespace/studio) với route thật và tệp thật trên đĩa, chuột và bàn phím thật:
// - Trang HTML và CSS, trang Tailwind, bộ slide: bấm vào phần nào sửa phần đó, tệp chỉ đổi đúng chỗ đó.
// - Hoàn tác, làm lại; tệp đổi ở nơi khác giữa chừng; hỏi Levitate về một phần; các bản trước và sau.
// - Trang React do máy chủ thử dựng, xem qua trình duyệt của workspace: sửa thẳng vào mã nguồn; dữ liệu trong biến
//   thì nhờ. Lưu trang thành artifact, kèm CSS và hình của nó.
// - Cỡ màn hình, nền tối, toàn màn hình; mọi bề ngang, sáng tối, hai bảng màu, hai ngôn ngữ không tràn, không sót chữ.
// Chạy tay: node tests/ui/levitate-studio.mjs   SHOTS=<thư mục>: giữ ảnh.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { openLev, sleep } from "../lib/levbundle.mjs";
import { siteLab } from "../lib/sitelab.mjs";

const S = await siteLab("studio", { chrome: true }), s = S.session(301), J = JSON.stringify;
const fx = "tests/fixtures/visualedit";
fs.cpSync(`${fx}/plain`, s.at("web"), { recursive: true });
fs.cpSync(`${fx}/tailwind/index.html`, s.at("tw/index.html"));
fs.cpSync(`${fx}/deck/index.html`, s.at("slide/index.html"));
s.put("web/img/quan.svg",
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#c96"/></svg>');
s.put("web/index.html", s.get("web/index.html").replace("img/quan.jpg", "img/quan.svg"));
const app = S.session(302);
fs.cpSync(`${fx}/react`, app.root, { recursive: true });
const dev = spawn(process.execPath, [path.resolve("tests/lib/devserver.mjs")], { cwd: app.root, stdio: ["ignore",
  "pipe", "inherit"] });
process.on("exit", () => dev.kill());
const port = Number(await new Promise((y) => dev.stdout.once("data", (d) => y(String(d)))));
await fetch(`http://localhost:${port}/app.js`);

/** Một PDF một trang có dòng chữ t. */
const pdf = (t) => {
  const draw = `BT /F1 36 Tf 72 700 Td (${t}) Tj ET`, objs = ["<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R"
      + "/Resources<</Font<</F1 5 0 R>>>>>>", `<</Length ${draw.length}>>stream\n${draw}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let out = "%PDF-1.4\n";
  const at = objs.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return n; }), x = out.length;
  return `${out}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`
    + `trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
};
/** Những gì trang gửi đi để lưu thành artifact. */
const arts = [];
const L = await openLev(`
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18n } from "./ui/i18n";
import { usePref } from "./ui/store";
import { IconSetContext } from "./ui/iconset";
import { LEVITATE_ICONS } from "./ui/levitateicons";
import { PreviewPane } from "./ui/codespace/studio/preview";
import { StudioHost } from "./ui/codespace/studio/host";
import { keepArt } from "./ui/codespace/studio/open";
import { useCodeUi } from "./ui/wsclient";
Object.assign(window, { sent: [], said: [], panes: [], useCodeUi, keepArt });
function Page() {
  const [o, set] = useState({ sid: 301, busy: false, turns: [], arg: undefined, w: "100%" });
  [, window.setLang] = usePref("uilang", "vi");
  window.put = (p) => set((x) => ({ ...x, ...p }));
  const c = { sid: o.sid, busy: o.busy, turns: () => o.turns, step: null, folder: null, narrow: false, desk: false,
    send: (text, x) => window.sent.push({ text, ...x }), say: (m) => window.said.push(m), openPane: (k, a) => window.panes.push([k, a]) };
  return <div className="cs-root" style={{ flexDirection: "row", justifyContent: "flex-end" }}><I18n /><StudioHost c={c} />
    <section className="cs-pane" style={{ width: o.w }}><div className="cs-pane-host agy-inset-shell"><div className="cs-pane-b">
      <div className="cs-pane-in" data-testid="cs-pane-in-preview"><PreviewPane sid={o.sid} active say={c.say} arg={o.arg} c={c} hold={false} />
      </div></div></div></section></div>;
}
createRoot(document.getElementById("app")).render(<IconSetContext value={LEVITATE_ICONS}><Page /></IconSetContext>);
window.ready = true;
`, { port: 9660, name: "levstudio", css: ["studio", "machine", "shared/visualedit/inspector.css"],
  args: ["--disable-features=IsolateSandboxedIframes,IsolateOrigins,site-per-process",
    "--disable-site-isolation-trials"],
  api: (method, u, b, raw) => (method === "POST" && u.pathname === "/api/artifacts" ? arts.push(b) && { ids: ["a1"] }
    : u.pathname.startsWith("/api/ws")
    ? S.call(method, u.pathname + u.search, raw?.length ? raw : null, u.pathname.startsWith("/api/ws/site/") ? {}
      : undefined)
    : undefined) });
const { t, ev, until, ok, click } = L, q = (id, n = 0) => `document.querySelectorAll('[data-testid="${id}"]')[${n}]`;
const shot = (n) => (process.env.SHOTS ? t.shot(n) : null);
const wait = async (f, ms = 15000) => { for (const t0 = Date.now(); Date.now() - t0 < ms;
  await sleep(100)) if (await f()) return true; return false; };

// Trang nằm trong khung cô lập: tìm phần tử qua DevTools rồi bấm bằng chuột thật.
await t.P("DOM.enable"); await t.P("CSS.enable");
const inPage = async (sel) => {
  const { root } = await t.P("DOM.getDocument", { depth: -1, pierce: true });
  let hit = null;
  const walk = (n, inside) => {
    if (n.contentDocument) walk(n.contentDocument, true);
    if (inside && n.nodeName.toLowerCase() === "html") hit = n.nodeId;
    for (const c of n.children ?? []) walk(c, inside);
  };
  walk(root, false);
  if (!hit) return null;
  const { nodeId } = await t.P("DOM.querySelector", { nodeId: hit, selector: sel });
  const box = nodeId && await t.P("DOM.getBoxModel", { nodeId }).then((r) => r.model.border, () => null);
  return box ? { x: (box[0] + box[4]) / 2, y: (box[1] + box[5]) / 2, id: nodeId } : null;
};
const press = async (sel, n = 1) => {
  let p = null;
  for (let i = 0; i < 100 && !p; i++) { p = await inPage(sel); if (!p) await sleep(100); }
  if (!p) throw new Error("trang không có " + sel);
  for (let i = 1; i <= n; i++) for (const type of ["mousePressed", "mouseReleased"])
    await t.P("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", buttons: 1, clickCount: i });
  await sleep(200);
};
const field = async (js, v) => {
  await ev(`(() => { const e = ${js}; e.focus(); e.select?.(); })()`);
  await t.P("Input.insertText", { text: v });
  await ev(`${js}.blur()`);
};
const words = `document.querySelector('.vx-texts textarea')`,
  hex = (p) => `document.querySelector('.vx-hex[data-prop="${p}"]')`;
const text = () => ev(`${words}?.value ?? null`);
const btn = (label) =>
  `[...document.querySelectorAll("button,[role^=menuitem]")].find((e) => e.offsetParent && (e.innerText.trim() === ${J(
    label)}
  || e.getAttribute("aria-label") === ${J(label)}))`;
const open = async (p) => { await ev(`window.put({ arg: { path: ${J(p)}, n: Math.random() } })`); await sleep(300); };
const edit = async () => {
  if (await ev(`${q("cs-st-edit")}.getAttribute("aria-pressed") !== "true"`)) await click(q("cs-st-edit"));
  if (!await until(`!!${q("cs-st-side-panel")}?.querySelector(".vx")`)) throw new Error("khung chỉnh không mở");
  await sleep(500);
};
// Ghi xong một thao tác thì nút Hoàn tác mới bật.
const undo = async () => { if (!await until(`!${q("cs-st-undo")}.disabled`)) throw new Error("nút Hoàn tác không bật");
  await click(q("cs-st-undo")); };
const pick = async (sel, want) => { for (let i = 0; i < 8; i++) { await press(sel); if (await wait(async () =>
  await text() === want, 2000)) return true; }
  return false; };

try {
  await t.size(1440, 900);
  const HTML = s.get("web/index.html"), CSS = s.get("web/css/site.css");

  console.log("1. Trang HTML và CSS");
  ok(await until(`${q("cs-st-what")}?.innerText.includes("html")`, 20000), "vào khung là mở luôn trang mới nhất",
    await ev(`${q("cs-studio")}?.innerText`));
  await open("web/index.html");
  ok(await wait(() => inPage("h1.title")), "trang dựng đủ");
  await shot("html-xem-1440");
  await press("h1.title");
  ok(!await ev(`!!document.querySelector(".vx")`), "chưa bật chỉnh thì bấm vào trang không sửa gì");
  await edit();
  ok(await ev(`document.querySelector(".vx-note").offsetHeight === 0`), "chưa có gì để báo thì không có vạch trống");
  ok(await pick(".btn", "Xem thực đơn"), "bấm vào nút: khung chỉnh mở đúng phần đó", await text());
  await shot("html-chinh-1440");
  ok(await ev(`document.querySelector('.vx [data-attr="href"]').value`) === "/menu.html",
    "ô liên kết hiện đúng chữ trong tệp",
    await ev(`document.querySelector('.vx [data-attr="href"]').value`));
  await field(words, "Xem món");
  ok(await wait(() => s.get("web/index.html") === HTML.replace("Xem thực đơn", "Xem món")),
    "chữ vào tệp, mọi ký tự khác giữ nguyên");
  await click(btn("Phần tử"));
  const all = await ev(
    `[...document.querySelectorAll(".vx button")].find((b) => /^Mọi /.test(b.innerText))?.innerText ?? null`);
  ok(/btn \\(2\\)/.test(all ?? "") || /btn \(2\)/.test(all ?? ""), "nói rõ bao nhiêu phần dùng chung", all);
  await click(`[...document.querySelectorAll(".vx button")].find((b) => /^Mọi /.test(b.innerText))`);
  await field(hex("color"), "#ffeecc");
  ok(await wait(() => s.get("web/css/site.css") === CSS.replace("color: #fff; background: var(--accent)",
    "color: #ffeecc; background: var(--accent)")),
    "màu vào đúng luật CSS, giữ nguyên thụt dòng và chú thích", s.get("web/css/site.css"));
  await undo();
  ok(await wait(() => s.get("web/css/site.css") === CSS), "hoàn tác màu");
  await undo();
  ok(await wait(() => s.get("web/index.html") === HTML), "hoàn tác chữ");
  await click(q("cs-st-redo"));
  ok(await wait(() => s.get("web/index.html") === HTML.replace("Xem thực đơn", "Xem món")), "làm lại");
  await sleep(600);

  console.log("1b. Lưu thành artifact");
  await click(q("cs-st-what"));
  await sleep(300);
  await shot("menu-1440");
  await click(q("cs-st-keep"));
  ok(await wait(() => arts.length === 1), "gửi đi lưu");
  const art = arts[0]?.items[0];
  ok(arts[0]?.conv === "code-301" && art.type === "html" && art.content.includes("Xem món")
    && art.content.includes("--accent") && !/<link[^>]+stylesheet/.test(art.content)
    && /<img[^>]+src="data:image\/svg/.test(art.content), "đúng trang đang xem, CSS và hình nằm trong trang", art);
  ok(await until(`window.said.at(-1)?.startsWith("Đã lưu “") && window.said.at(-1).endsWith("vào Artifacts")`),
    "báo đã lưu", await ev("window.said.at(-1)"));
  // Thư mục trên máy Mac: app gửi kèm nội dung, máy chủ không đọc được tệp.
  await ev(`window.keepArt({ path: "trang/a.html", text: '<title>Mẫu</title><link rel="stylesheet" href="../a.css"><img src="x.png">',
    files: [new File(["b{color:red}"], "a.css", { type: "text/css" })] })`);
  ok(await wait(() => arts.length === 2) && arts[1].items[0].title === "Mẫu"
    && arts[1].items[0].content.includes("<style>b{color:red}</style>"), "trang trên máy Mac: dùng tệp app gửi kèm",
  arts[1]);
  ok(await until(`window.said.at(-1) === "Đã lưu “Mẫu” vào Artifacts, thiếu tệp: trang/x.png"`), "nói rõ tệp thiếu",
    await ev("window.said.at(-1)"));

  console.log("2. Đang chỉnh mà tệp đổi ở nơi khác");
  const mine = s.get("web/index.html");
  s.put("web/index.html", mine.replace("Mở cửa từ", "Mở từ"));
  ok(await pick("#last h2", "Trà đào"), "chọn thẻ cuối");
  await field(words, "Trà vải");
  ok(await wait(() => s.get("web/index.html") === mine.replace("Mở cửa từ", "Mở từ").replace("Trà đào", "Trà vải")),
    "giữ cả hai thay đổi, không đè", s.get("web/index.html"));

  console.log("3. Hỏi Levitate về phần này");
  await field(`document.querySelector(".vx-ask textarea, .vx-ask input")`, "Thêm giá khuyến mãi");
  await click(`document.querySelector(".vx-ask button")`);
  ok(await until("window.sent.length === 1", 12000), "tin tới ô chat");
  const m = await ev("window.sent[0]");
  ok(m.text.startsWith("Thêm giá khuyến mãi\n") && /<h2>Trà vải<\/h2>/.test(m.atts[0].text) && /web\/index\.html/.test(
    m.atts[0].text),
    "kèm đúng phần tử và tệp, HTML là bản vừa sửa", m);
  ok(!/api\/ws\/site|data-sx/.test(JSON.stringify(m)), "không lộ địa chỉ tạm của khung xem");
  await click(btn("Xong"));
  ok(await until(`!document.querySelector(".vx")`), "Xong thì khung chỉnh đóng");

  console.log("4. Các bản, chỉ để xem");
  await sleep(1500);
  await click(q("cs-st-vers"));
  ok(await until(`/Bạn chỉnh \\\\d+ chỗ/.test(${q(
    "cs-st-vers-menu")}?.innerText ?? "") || /Bạn chỉnh \\d+ chỗ/.test(${q("cs-st-vers-menu")}?.innerText ?? "")`),
    "lần chỉnh tay có trong danh sách", await ev(`${q("cs-st-vers-menu")}?.innerText`));
  ok(!await ev(`/khôi phục|quay lại bản|restore/i.test(document.body.innerText)`), "không có nút quay lại bản cũ");
  await click(q("cs-st-ver"));
  ok(await until(`document.querySelectorAll(".cs-st-half iframe").length === 2`), "hai trang trước và sau");
  await sleep(1200);
  await shot("so-vach-1440");
  await click(q("cs-st-side"));
  await sleep(500);
  await shot("so-canh-1440");
  await click(q("cs-st-compare-x"));

  console.log("5. Vị trí, và màu chung của cả trang");
  await open("web/index.html"); await edit();
  const page = s.get("web/index.html"), sheet0 = s.get("web/css/site.css"),
    cards = () => s.get("web/index.html").match(/<li /g).length;
  ok(await pick("#last h2", "Trà vải"), "chọn thẻ cuối");
  await click(`[...document.querySelectorAll(".vx-crumbs button")].at(-1)`);
  ok(await until(`/^li/.test(document.querySelector(".vx-crumbs b")?.innerText ?? "")`),
    "bấm tên lớp bao ngoài thì chọn lớp đó");
  /** Chọn lại cả thẻ cuối: trang vừa dựng lại thì phần đang chọn có lúc chưa về. */
  const card = async () => {
    for (let i = 0; i < 6; i++) {
      await pick("#last h2", "Trà vải");
      await ev(`[...document.querySelectorAll(".vx-crumbs button")].at(-1)?.click()`);
      if (await wait(() => ev(`/^li/.test(document.querySelector(".vx-crumbs b")?.innerText ?? "")
        && !!${btn("Lên trước")}`), 1500)) return;
    }
    throw new Error("không chọn lại được thẻ cuối");
  };
  await click(btn("Nhân đôi"));
  ok(await wait(() => cards() === 4), "nhân đôi", cards());
  await undo();
  ok(await wait(() => s.get("web/index.html") === page), "hoàn tác trả lại từng ký tự");
  await sleep(700);
  await card();
  await click(btn("Lên trước"));
  ok(await wait(() => s.get("web/index.html").indexOf('id="last"') < s.get("web/index.html").indexOf("Bạc xỉu")),
    "đưa lên trước");
  await undo();
  await wait(() => s.get("web/index.html") === page);
  await sleep(700);
  await card();
  await click(btn("Xóa"));
  ok(await wait(() => cards() === 2), "xóa", cards());
  await undo();
  ok(await wait(() => s.get("web/index.html") === page), "hoàn tác lần xóa");
  await click(btn("Giao diện"));
  await shot("giao-dien-1440");
  await ev(`(() => { const i = document.querySelector('.vx-theme input[data-var="--accent"]'); i.value = "#2f6f4f";
    i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  ok(await wait(() => s.get("web/css/site.css") !== sheet0 && s.get("web/css/site.css").replace(/#2f6f4f/i,
    "#B5532A") === sheet0),
    "màu chung: chỉ đổi giá trị của biến", s.get("web/css/site.css"));
  await sleep(900);
  ok(await wait(async () => { const p = await inPage(".btn"); if (!p) return false;
    const { computedStyle: c } = await t.P("CSS.getComputedStyleForNode", { nodeId: p.id });
    return c.find((x) => x.name === "background-color").value === "rgb(47, 111, 79)"; }), "trang đổi màu theo");
  await undo();
  ok(await wait(() => s.get("web/css/site.css") === sheet0), "hoàn tác màu chung");

  console.log("5b. Trang Tailwind");
  const TW = s.get("tw/index.html");
  await open("tw/index.html"); await edit();
  ok(await pick("h1", "Bán hàng gọn hơn"), "chọn tiêu đề");
  await field(`document.querySelector('.vx-num[data-prop="font-size"]')`, "52");
  ok(await wait(() => /class="text-\[52px\] font-semibold   tracking-tight md:text-6xl/.test(s.get("tw/index.html"))
    || /md:text-\[52px\]/.test(s.get("tw/index.html"))), "cỡ chữ thành lớp Tailwind đúng mốc màn hình",
      s.get("tw/index.html").split("\n")[7]);
  const line = (x) => x.split("\n").filter((_, i) => i !== 7).join("\n");
  ok(line(s.get("tw/index.html")) === line(TW), "các dòng khác giữ nguyên");

  console.log("6. Bộ slide");
  const DECK = s.get("slide/index.html");
  await open("slide/index.html");
  ok(await until(`${q("cs-st-slide")}?.innerText === "1 / 3"`), "biết có ba slide");
  const seen = await ev(`(() => { const f = document.querySelector(".pv-frame"), b = f.getBoundingClientRect(),
    v = document.querySelector(".cs-st-view").getBoundingClientRect(); return { inner: f.clientWidth, right: b.right, room: v.right }; })()`);
  await t.size(1024, 768); await sleep(400);
  const small = await ev(`(() => { const f = document.querySelector(".pv-frame"), b = f.getBoundingClientRect(),
    v = document.querySelector(".cs-st-view").getBoundingClientRect(); return { inner: f.clientWidth, right: b.right, room: v.right }; })()`);
  await t.size(1440, 900); await sleep(300);
  ok(small.right <= small.room + 1 && small.inner >= 1024, "khung hẹp hơn slide thì thu nhỏ, thấy trọn trang", [seen,
    small]);
  await click(q("cs-st-next"));
  ok(await until(`${q("cs-st-slide")}.innerText === "2 / 3"`), "sang slide hai");
  await edit();
  ok(await pick("section:nth-of-type(2) .big", "12 tỷ"), "chọn con số");
  await press("section:nth-of-type(2) .big", 2);
  await t.key("a", "KeyA", 65, 4);
  await t.type("15 tỷ");
  await t.key("Enter", "Enter", 13);
  ok(await wait(() => s.get("slide/index.html") === DECK.replace("12 tỷ", "15 tỷ")), "gõ ngay trên slide");
  ok(await wait(async () => await text() === "15 tỷ"), "khung chỉnh theo chữ vừa gõ", await text());
  await shot("slide-chinh-1440");
  ok(await ev(`${q("cs-st-slide")}.innerText`) === "2 / 3", "vẫn ở slide hai");

  console.log("6b. PDF và ảnh");
  s.put("in/bao-cao.pdf", pdf("Bao cao quy 4"));
  fs.mkdirSync(s.at("in"), { recursive: true });
  // Tệp nhị phân: chép thẳng, s.put chỉ ghi chữ.
  fs.copyFileSync("public/icon-192.png", s.at("in/anh.png"));
  await open("in/bao-cao.pdf");
  ok(await wait(() => inPage("canvas"), 30000), "PDF dựng được trong khung cô lập");
  ok(!await ev(`!!${q("cs-st-edit")}`), "PDF thì không có nút Chỉnh");
  await sleep(800);
  await shot("pdf-1440");
  await open("in/anh.png");
  ok(await wait(async () => (await inPage("img"))?.x > 0), "ảnh hiện trong khung");
  await sleep(1500);
  await shot("anh-1440");

  console.log("7. Cỡ màn hình, nền tối, toàn màn hình");
  await open("web/index.html");
  await wait(() => inPage("h1.title"));
  await click(q("cs-st-size"));
  await click(btn("Điện thoại") + ` ?? [...document.querySelectorAll("[role^=menuitem]")].find((e) => /390/.test(e.innerText))`);
  await sleep(500);
  ok(await ev(`Math.round(document.querySelector(".pv-frame").clientWidth)`) === 390, "trang rộng đúng 390",
    await ev(`document.querySelector(".pv-frame").clientWidth`));
  await shot("co-390-1440");
  await click(q("cs-st-size")); await click(q("cs-st-dark")); await sleep(400);
  await click(q("cs-st-size")); await click(q("cs-st-full")); await sleep(400);
  ok(await ev(`(() => { const r = ${q(
    "cs-studio")}.getBoundingClientRect(); return r.left <= 0 && r.top <= 0 && r.right >= innerWidth && r.bottom >= innerHeight; })()`),
    "toàn màn hình phủ kín cửa sổ");
  await t.key("Escape", "Escape", 27);
  ok(await until(`!${q("cs-studio")}.dataset.full`), "Esc thoát toàn màn hình");
  await click(q("cs-st-size")); await click(q("cs-st-auto")); await sleep(200);
  await click(q("cs-st-size")); await click(btn("Vừa khung")); await sleep(200);

  console.log("8. Mọi bề ngang, sáng tối, hai bảng màu, hai ngôn ngữ");
  await edit();
  await pick(".btn", "Xem món");
  for (const [w, h, th, world, lang] of [[1440, 900, "dark", "obsidian", "vi"], [1024, 768, "light", "warm", "en"],
    [390, 844, "light", "obsidian", "vi"],
    [390, 844, "dark", "warm", "en"], [1024, 768, "dark", "obsidian", "vi"]]) {
    await t.size(w, h); await L.theme(th, world); await ev(`window.setLang(${J(lang)})`); await sleep(700);
    const bad = await ev(
      `(() => { const bad = [], W = innerWidth; if (document.documentElement.scrollWidth > W) bad.push("trang cuộn ngang");
      for (const e of document.querySelectorAll('[data-testid="cs-studio"] *')) { const b = e.getBoundingClientRect(), cs = getComputedStyle(e);
        if (!b.width || cs.visibility === "hidden" || e.closest("svg,iframe,.vx-b")) continue;
        const who = (e.dataset.testid || String(e.className) || e.tagName) + ": " + e.textContent.slice(0, 30);
        if (/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && (b.right > W + 1 || b.left < -1)) bad.push("ngoài màn " + who);
        if (/^(BUTTON|LABEL)$/.test(e.tagName) && e.innerText.trim() && e.scrollWidth > e.clientWidth + 1 && cs.textOverflow !== "ellipsis") bad.push("chữ tràn " + who);
        if (${lang === "en"} && !e.childElementCount && /[ăâđêôơưạảấầẩậắằặẹẻẽếềểệỉịọỏốồổộớờởợụủứừửựỳỹ]/i.test(e.textContent + (e.getAttribute("aria-label") ?? "") + (e.title ?? "")) && !/Xem món/.test(e.textContent))
          bad.push("còn chữ Việt " + who); }
      return bad.slice(0, 8); })()`);
    ok(!bad.length, `${w} ${th} ${world} ${lang}: không tràn, không sót chữ`, bad);
    await shot(`man-${w}-${th}-${world}-${lang}`);
  }
  const sheet = await (async () => { await t.size(390, 844); await sleep(300); return ev(`(() => { const a = ${q(
    "cs-st-side-panel")}.getBoundingClientRect();
    return { w: a.width, top: a.top / innerHeight, bottom: innerHeight - a.bottom }; })()`); })();
  ok(sheet.w >= 388 && sheet.top > 0.4 && sheet.bottom < 2, "điện thoại: khung chỉnh là tấm dưới cùng", sheet);
  await t.size(1440, 900); await L.theme("light"); await ev(`window.setLang("vi")`);
  await click(q("cs-st-edit"));

  console.log("9. Trang React do máy chủ thử dựng");
  const APP = app.get("src/App.tsx");
  await ev(`window.put({ sid: 302, arg: undefined })`);
  ok(await until(`${q("cs-st-what")}?.innerText.includes("localhost:${port}")`, 40000),
    "tự thấy máy chủ đang chạy của dự án",
    await ev(`${q("cs-studio")}?.innerText`));
  ok(await until(`document.querySelector(".cs-st-live canvas")?.style.visibility === "visible"`, 90000),
    "trang hiện qua trình duyệt của workspace");
  await shot("dev-xem-1440");
  ok(await until(`(() => { const c = document.querySelector(".cs-st-live canvas"), o = document.createElement("canvas"); o.width = 200; o.height = 120;
    const g = o.getContext("2d"); g.drawImage(c, 0, 0, 200, 120); const d = g.getImageData(0, 0, 200, 120).data; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 200) n++; return n > 20; })()`, 1500),
      "hiện ra là thấy trang, không phải màn trắng");
  await edit();
  // Trang là hình trực tiếp: dò điểm bấm theo chữ mà khung chỉnh báo lại.
  const at = async (want) => {
    const b = await ev(`(() => { const b = document.querySelector(".cs-st-live canvas").getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
    for (let y = 20; y < Math.min(b[3], 620); y += 14) for (const x of [0.12, 0.3]) {
      await t.click(b[0] + b[2] * x, b[1] + y);
      if (await wait(async () => await text() === want, 350)) return true;
    }
    return false;
  };
  ok(await at("Đặt hàng trong một phút"), "bấm vào tiêu đề trên hình là chọn đúng phần đó", await text());
  await shot("dev-chinh-1440");
  await field(words, "Đặt hàng trong ba phút");
  ok(await wait(() => app.get("src/App.tsx") === APP.replace("trong một phút", "trong ba phút"), 20000),
    "sửa thẳng mã React, chỗ khác nguyên vẹn");
  await sleep(2500);
  ok(await at("Gói nhỏ"), "chọn chữ lấy từ biến", await text());
  await field(words, "Gói bé");
  ok(await wait(() => app.get("src/data.ts").includes('name: "Gói bé"') || L.ev("window.sent.length > 1"), 20000),
    "chữ từ dữ liệu: sửa đúng nguồn, hay nhờ khi không chắc",
    [app.get("src/data.ts"), await ev("window.sent.length")]);
  ok(app.get("src/App.tsx") === APP.replace("trong một phút", "trong ba phút"), "không sửa nhầm chỗ khác");
  await sleep(2500);
  await click(q("cs-st-edit"));
  await sleep(4000);
  await click(q("cs-st-vers"));
  ok(await until(`!!${q("cs-st-ver")}`, 30000), "lần chỉnh này có ảnh trước và sau",
    await ev(`${q("cs-st-vers-menu")}?.innerText`));
  await click(q("cs-st-ver"));
  ok(await until(`document.querySelectorAll(".cs-st-half img").length === 2`, 20000), "xem được hai ảnh");
  await sleep(400);
  await shot("dev-so-1440");
  ok(!L.t.logs.length, "không có lỗi nào trong trang", L.t.logs);
} catch (e) {
  await shot("luc-hong");
  ok(false, "chạy hết bài", e.stack);
}
dev.kill();
await L.end();
