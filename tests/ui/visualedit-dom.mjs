// Bộ đọc mã nguồn và bộ chỉ phần tử so với trang thật trong Chrome: mỗi thẻ của mỗi tệp HTML phải nằm đúng chỗ trình
// duyệt đặt nó, với đúng những đoạn chữ đó; rồi bấm, gõ, kéo bằng chuột thật và xem tệp nhận đúng thay đổi.
// Không cần máy chủ. Chạy tay: node tests/ui/visualedit-dom.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { loadTs } from "../lib/ts.mjs";
import { memory, MODS, project, short } from "../lib/visualedit.mjs";
import { pagePicker } from "../../shared/visualedit/picker.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 900));
};
const V = short(await loadTs([...MODS, "shared/visualedit/types"]));
const { STYLE_PROPS } = (await loadTs(["shared/visualedit/types"]))["shared/visualedit/types"];
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9660), name: "vedom" });
await t.P("DOM.enable");
const { frameTree: { frame } } = await t.P("Page.getFrameTree");
const load = async (html) => { await t.P("Page.setDocumentContent", { frameId: frame.id, html }); await sleep(60); };

console.log("— cây đọc từ mã so với DOM của Chrome");
{
  const list = [...execFileSync("git", ["ls-files", "*.html"], { encoding: "utf8" }).trim().split("\n"),
    ...["plain", "tailwind", "deck"].map((n) => `tests/fixtures/visualedit/${n}/index.html`)]
    .map((p) => ({ path: p, text: readFileSync(p, "utf8") }));
  // Viết thiếu thẻ đóng, bảng, định nghĩa, thẻ lồng sai thứ tự: những kiểu mã hay gặp mà vẫn chạy.
  list.push({ path: "thiếu thẻ đóng", text: "<ul><li>a<li>b<ul><li>c</ul><li>d</ul><p>một<p>hai<div>ba</div>"
    + "<dl><dt>x<dd>y<dt>z"
    + "</dl><table><tr><td>1<td>2<tr><td>3</table><select><option>o1<option>o2</select><p>x <b>đậm</b> y<br>z" });
  list.push({ path: "chữ lạ", text: "<p>1 < 2 && 3 > 2</p><p title='a > b'>&lt;b&gt; &#7879; &hellip;</p>"
    + "<textarea><p>x</p></textarea>" });
  let n = 0, bad = 0;
  for (const f of new Map(list.map((x) => [x.path, x])).values()) {
    // Bỏ script: chỉ so phần do bộ đọc HTML quyết định.
    const page = V.page.pageHtml(f.text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (m) => " ".repeat(m.length)));
    await load(page);
    const dom = await t.ev(`[...document.querySelectorAll("[data-sx-at]")].map((e) => ({ at: Number(e.dataset.sxAt),
      tag: e.localName,
      up: Number(e.parentElement?.closest("[data-sx-at]")?.dataset.sxAt ?? -1),
      texts: e.localName === "textarea" ? [] : [...e.childNodes].filter((x) => x.nodeType === 3)
        .map((x) => x.data.replace(/[ \\t\\n\\r\\f]+/g, " ").trim()).filter(Boolean) }))`);
    const tree = V.source.treeOf({ path: `${f.path}.html`, text: f.text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, 
      (m) => " ".repeat(m.length)) });
    const PLAIN = /^(?:html|head|meta|link|base|script|style|title|noscript)$/i;
    const all = tree.all.filter((e) => !PLAIN.test(e.name) && !(e.up && /^(?:noscript|template)$/i.test(e.up.name)));
    for (const e of all) {
      n++;
      const d = dom.find((x) => x.at === e.at), up = e.up && !PLAIN.test(e.up.name) ? e.up.at : -1;
      const texts = e.name === "textarea" ? []
        : V.tree.seen(tree.src.text, e).map((b) => V.tree.bitText(tree.src.text, b));
      if (!d || d.tag.toLowerCase() !== e.name.toLowerCase() || JSON.stringify(d.texts) !== JSON.stringify(texts)
        // Chrome tự chèn <tbody>; phần tử bọc ngoài gần nhất có trong mã vẫn phải trùng.
        || d.up !== up) {
        bad++;
        if (bad < 6) console.log("   ", f.path, e.name, e.at, { up, texts }, d);
      }
    }
  }
  ok(n > 300 && !bad, `${n} thẻ khớp cả vị trí, phần tử bọc ngoài và chữ`, { n, bad });
}

console.log("— bấm, gõ, kéo thật trên trang");
{
  const files = project("plain").filter((f) => f.path === "index.html" || f.path.endsWith(".css"));
  const m = memory(files, { page: "index.html" }), eng = new V.engine.Engine(m.store), got = [];
  await t.P("Runtime.addBinding", { name: "sxOut" });
  t.on("Runtime.bindingCalled", (p) => {
    if (p.name === "sxOut") got.push(V.protocol.parseMsg(JSON.parse(p.payload)));
  });
  const css = () => m.at.get("css/site.css");
  const open = async () => {
    const src = m.at.get("index.html");
    await load(V.page.pageHtml(src).replace(/<link rel="stylesheet"[^>]*>/, `<style>${css()}</style>`));
    eng.frame(V.engine.sum(src));
    await t.ev(`window.__pick = (${pagePicker})((m) => sxOut(JSON.stringify(m)),
      { props: ${JSON.stringify(STYLE_PROPS)} }); __pick({ t: "on", on: true })`);
  };
  const box = (sel, i = 0) => t.ev(`(() => {
    const r = document.querySelectorAll(${JSON.stringify(sel)})[${i}].getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const wait = async (k) => {
    for (let i = 0; i < 60; i++) {
      const x = got.findLast((g) => g?.t === k);
      if (x) return x;
      await sleep(50);
    }
    return null;
  };
  const pick = async (sel, i = 0, dx = 8, dy = 8) => {
    got.length = 0;
    const r = await box(sel, i);
    await t.click(r.x + dx, r.y + dy);
    return (await wait("pick"))?.pick;
  };
  await open();
  // Trang nghe chuột cũng không được chạy theo khi đang chỉnh.
  await t.ev(`window.__hit = 0; document.querySelector(".btn").addEventListener("click", () => window.__hit++);
    document.querySelector(".btn").onmousedown = () => window.__hit++`);
  let p = await pick("a.btn");
  ok(p?.tag === "a" && p.texts[0] === "Xem thực đơn" && p.css["background-color"] === "rgb(181, 83, 42)"
    && p.up[0].tag === "header" && await t.ev("window.__hit") === 0 && await t.ev("location.href") === "about:blank",
  "bấm chọn được phần tử, liên kết không chạy", p);
  p = await pick(".cards .card h2", 1);
  ok(p?.texts[0] === "Bạc xỉu" && p.at === files.find((f) => f.path === "index.html").text.indexOf("<h2>Bạc"),
    "vị trí trong mã đúng", p);
  // Xem thử rồi ghi: màu hiện ngay, tệp nhận đúng màu đó, nạp lại trang vẫn vậy.
  await t.ev("__pick({ t: 'style', prop: 'color', value: '#aa0055' })");
  ok(await t.ev("getComputedStyle(document.querySelectorAll('.card h2')[1]).color") === "rgb(170, 0, 85)",
    "xem thử hiện ngay");
  let r = await eng.apply(p, { k: "style", prop: "color", value: "#aa0055" });
  await open();
  ok(r.ok && await t.ev("getComputedStyle(document.querySelectorAll('.card h2')[1]).color") === "rgb(170, 0, 85)"
    && await t.ev("getComputedStyle(document.querySelectorAll('.card h2')[0]).color") !== "rgb(170, 0, 85)",
  "ghi rồi nạp lại: đúng phần đó đổi, phần khác không", r);
  // Chỗ khác có !important: phải báo để tệp cũng ghi như vậy.
  p = await pick("#last", 0, 4, 4);
  got.length = 0;
  await t.ev("__pick({ t: 'style', prop: 'margin-left', value: '30px' })");
  const did = await wait("did");
  ok(did?.imp === true && did.value === "30px", "trang có !important: xem thử vẫn thấy, và báo lại", did);
  await t.ev("__pick({ t: 'back' })");
  ok(await t.ev("document.querySelector('#last').getAttribute('style')") === null,
    "bỏ xem thử: phần tử về nguyên trạng");
  // Gõ chữ ngay trên trang.
  got.length = 0;
  p = await pick("h1");
  const hb = await box("h1");
  for (let c = 1; c <= 2; c++) for (const type of ["mousePressed", "mouseReleased"])
    await t.P("Input.dispatchMouseEvent", { type, x: hb.x + 30, y: hb.y + 20, button: "left", clickCount: c });
  await t.type("Quán Mộc <3");
  await t.key("Enter", "Enter", 13);
  const typed = await wait("text");
  ok(typed?.value === "Quán Mộc <3", "bấm đúp rồi gõ", typed);
  r = await eng.apply(p, { k: "text", i: 0, value: typed?.value ?? "" });
  await open();
  ok(await t.ev("document.querySelector('h1').textContent") === "Quán Mộc <3" && r.ok,
    "chữ gõ trên trang vào đúng tệp", r);
  // Kéo đổi chỗ.
  p = await pick(".cards .card", 2, 200, 6);
  const from = await box(".cards .card", 2), to = await box(".cards .card", 0);
  got.length = 0;
  const mouse = (type, y, o) => t.P("Input.dispatchMouseEvent", { type, x: from.x + 200, y, button: "left", ...o });
  await mouse("mousePressed", from.y + 6, { clickCount: 1 });
  for (const y of [from.y - 10, to.y + 30, to.y + 4]) await mouse("mouseMoved", y, { buttons: 1 });
  await mouse("mouseReleased", to.y + 4, { clickCount: 1 });
  const mv = await wait("move");
  r = mv ? await eng.apply(p, { k: "move", to: mv.to }) : null;
  await open();
  ok(mv?.to === 0 && r?.ok && await t.ev("[...document.querySelectorAll('.card h2')].map((e) => e.textContent).join()")
    === "Trà đào,Đen đá,Bạc xỉu",
    "kéo thẻ cuối lên đầu", { mv, r });
  // Trang tự bắn sự kiện giả: không được tính là người dùng.
  got.length = 0;
  await t.ev(`document.querySelector("h1").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }))`);
  await sleep(200);
  ok(!got.length, "sự kiện do mã của trang tạo ra bị bỏ qua", got);
  // Mật khẩu và chữ đã gõ trong ô nhập không lọt ra ngoài.
  await t.ev(`document.querySelector(".hero").insertAdjacentHTML("beforeend",
    "<form id=f><input type=password value=bimat></form>"); document.querySelector("#f input").value = "bimat2"`);
  p = await pick("#f input", 0, 10, 8);
  ok(p && !/bimat/.test(JSON.stringify(p)), "giá trị ô nhập không nằm trong lời nhắn", p);
  while (eng.canUndo) await eng.undo();
  ok(files.every((f) => m.at.get(f.path) === f.text), "hoàn tác hết: tệp về đúng từng byte");
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
t.close();
process.exit(fail ? 1 : 0);
