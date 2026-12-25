// Câu trả lời trong chat vẽ bằng mã thật (tests/lib/uibundle.mjs) và CSS thật của app trong Chrome ẩn, không cần máy
// chủ:
// - Sơ đồ Mermaid: nút phóng to không đè lên ô nào; màu trung tính của giao diện ở nền sáng và nền tối; phông của
// trang.
//   Tệp tải về đứng riêng được: XML hợp lệ, có nền, phông có sẵn trên máy, chữ không tràn khung.
// - Trích dẫn: khoảng trống trên và dưới bằng nhau. "> [!TIP]" thành ô lưu ý, không lộ dấu [!TIP].
// - Số tiền theo cách viết số của ngôn ngữ đang dùng.
// Chạy tay: node tests/ui/look-chat.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 600));
};
const F = "```";
const DIAGRAMS = {
  flow: "flowchart LR\n  A[Nhận đơn] -->|qua web| B{Còn hàng?}\n  B -->|có| C[Giao hàng trong ngày]\n"
    + "  B -->|hết| D[(Đặt thêm)]"
    + "\n  subgraph Kho\n    C\n    D\n  end",
  seq: "sequenceDiagram\n  Khách->>Cửa hàng: Đặt món\n  Note over Cửa hàng: Kiểm kho\n  Cửa hàng-->>Khách: Xác nhận",
  pie: "pie title Doanh thu\n  \"Quán\" : 45\n  \"Giao tận nơi\" : 35\n  \"Sỉ\" : 20",
  gantt: "gantt\n  dateFormat YYYY-MM-DD\n  section Chuẩn bị\n  Khảo sát :done, a1, 2026-01-01, 5d\n"
    + "  Thiết kế :active, a2, after a1, 6d"
    + "\n  section Chạy\n  Mở bán :a3, after a2, 4d",
  mind: "mindmap\n  root((Quán))\n    Đồ uống\n      Cà phê\n      Trà\n    Nhân sự\n      Ca sáng",
  state: "stateDiagram-v2\n  [*] --> Chờ\n  Chờ --> Chạy: bấm\n  Chạy --> [*]",
};
const app = await bundleUi(`
import { createRoot } from "react-dom/client";
import { Markdown } from "./ui/md";
import { money } from "./ui/usagecard";
import { I18n, setPageLang } from "./ui/i18n";
import * as files from "./ui/docexport";
let root;
window.show = (text) => { root?.unmount(); root = createRoot(document.getElementById("app"));
  root.render(<div className="ai-msg" id="msg"><Markdown text={text} say={() => {}} viz /></div>); };
// Đổi ngôn ngữ như trang /code: I18n nhận rồi mới có hiệu lực.
createRoot(document.getElementById("i18n")).render(<I18n />);
window.lang = (l) => setPageLang(l);
window.money = money;
window.file = (code) => files.mermaidFile(code);
window.ready = true;
`);
const read = (l) => l.map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const CSS = read(["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css",
  "app/_shell/synchro-ds.css",
  "app/_shell/features.css"]);
const PAGE = `<!doctype html><meta charset="utf-8"><style>${CSS}</style>
<body><div id="app" style="max-width:720px;margin:24px auto;padding:0 16px"></div>
<div id="i18n"></div><script src="/b/main.js"></script>`;
const TYPES = { ".js": "text/javascript", ".woff2": "font/woff2" };
const srv = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname;
  const f = p.startsWith("/b/") ? path.join(app.dir, p.slice(3)) : p.startsWith("/fonts/") ? path.join("public",
    p) : "";
  if (p === "/") { r.writeHead(200, { "content-type": "text/html" }); return r.end(PAGE); }
  if (f && fs.existsSync(f)) {
    r.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "application/octet-stream" });
    return r.end(fs.readFileSync(f));
  }
  r.writeHead(404); r.end();
});
await new Promise((y) => srv.listen(0, "127.0.0.1", y));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: 9764, name: "lookchat", shots: process.env.SHOTS });
const J = JSON.stringify;
// Màu có sắc (không phải xám): ba kênh chênh nhau quá 12.
const TINTED = `(c) => { const m = c.match(/[\\d.]+/g)?.map(Number) ?? []; 
  return m.length >= 3 && (m[3] ?? 1) > 0 && Math.max(m[0], m[1], m[2]) - Math.min(m[0], m[1], m[2]) > 12; }`;
try {
  await t.P("Page.navigate", { url: base + "/" });
  await t.until(`window.ready === true`, 30000);
  await t.ev(`document.fonts.ready.then(() => 1)`);

  console.log("Sơ đồ");
  for (const theme of ["light", "dark"]) {
    await t.theme(theme);
    for (const [name, code] of Object.entries(DIAGRAMS)) {
      await t.ev(`window.show(${J(`${F}mermaid\n${code}\n${F}`)}); 1`);
      const drawn = await t.until(`!!document.querySelector(".viz-mm .art-mermaid svg")`, 30000);
      await sleep(150);
      await t.shot(`mermaid-${name}-${theme}`);
      if (!drawn) { ok(false, `${name} ${theme}: vẽ được`, await t.ev(`document.body.innerText.slice(0, 300)`));
        continue; }
      const r = await t.ev(`(() => {
        const tinted = ${TINTED};
        const svg = document.querySelector(".art-mermaid svg"),
          z = document.querySelector(".viz-zoom").getBoundingClientRect();
        const s = svg.getBoundingClientRect();
        const cover = !(z.right <= s.left || z.left >= s.right || z.bottom <= s.top || z.top >= s.bottom);
        const shapes = [...svg.querySelectorAll("rect,path,circle,polygon,ellipse")]
          .filter((e) => e.getBoundingClientRect().width);
        const color = shapes.map((e) => getComputedStyle(e)).flatMap((c) => [c.fill, c.stroke]).filter(tinted);
        const label = [...svg.querySelectorAll("text,foreignObject span,foreignObject p")]
          .find((e) => e.textContent.trim());
        const task = svg.querySelector(".grid .tick text, .taskText")?.getBoundingClientRect().height;
        return { cover, task, color: [...new Set(color)], font: getComputedStyle(label).fontFamily.split(",")[0],
          page: getComputedStyle(document.body).fontFamily.split(",")[0] }; })()`);
      ok(!r.cover, `${name} ${theme}: nút phóng to không đè lên sơ đồ`);
      if (name === "pie") ok(r.color.length >= 3, `${name} ${theme}: ba phần ba màu khác nhau`, r.color);
      else ok(!r.color.length, `${name} ${theme}: chỉ màu trung tính`, r.color);
      if (name === "gantt") ok(r.task > 9, `${name} ${theme}: chữ đọc được (${Math.round(r.task)}px)`, r.task);
      ok(r.font === r.page, `${name} ${theme}: phông của trang`, r);
    }
  }
  await t.theme("light");
  const file = await t.ev(`window.file(${J(DIAGRAMS.flow)}).then((svg) => {
    const d = new DOMParser().parseFromString(svg, "image/svg+xml");
    return { bad: d.querySelector("parsererror")?.textContent ?? "", bg: d.documentElement.style.background, svg };
  }, (e) => ({ bad: String(e) }))`).catch((e) => ({ bad: String(e) }));
  ok(!file.bad && /rgb|#/.test(file.bg ?? ""), "tệp SVG: XML hợp lệ, có nền", { ...file, svg: undefined });
  ok(!!file.svg && !/Google Sans/.test(file.svg) && /system-ui/.test(file.svg),
    "tệp SVG: chỉ gọi phông có sẵn trên máy");
  if (file.svg) {
    // Mở như một tệp riêng, không có CSS của trang: chữ phải nằm gọn trong khung nhãn.
    await t.P("Page.navigate", { url: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(file.svg) });
    await sleep(500);
    const cut = await t.ev(`[...document.querySelectorAll("foreignObject")].filter((f) => f.textContent.trim())
      .map((f) => { const d = f.firstElementChild.getBoundingClientRect(), b = f.getBoundingClientRect();
        return [f.textContent.trim(), Math.round(d.width - b.width), Math.round(d.height - b.height)]; })
      .filter((x) => x[1] > 1 || x[2] > 1)`);
    ok(!cut.length, "tệp SVG mở riêng: chữ không bị cắt", cut);
    await t.shot("mermaid-file");
    await t.P("Page.navigate", { url: base + "/" });
    await t.until(`window.ready === true`, 30000);
  }

  console.log("Trích dẫn và ô lưu ý");
  await t.ev(`window.show(${J("Mở đầu.\n\n> Câu trích thứ nhất.\n>\n> Câu trích thứ hai.\n\n> [!TIP]\n> Pha bằng nước 92 độ.\n\n> [!WARNING]\n> Không đun lại.\n\nKết.")}); 1`);
  await t.until(`!!document.querySelector("#msg blockquote")`); await sleep(200);
  await t.shot("quote");
  const quote = await t.ev(`(() => { const b = document.querySelector("#msg blockquote"), r = b.getBoundingClientRect();
    const p = b.querySelectorAll("p"), a = p[0].getBoundingClientRect(), z = p[p.length - 1].getBoundingClientRect();
    return [Math.round(a.top - r.top), Math.round(r.bottom - z.bottom)]; })()`);
  ok(quote[0] === quote[1], "trích dẫn: trên và dưới bằng nhau", quote);
  const tip = await t.ev(`({ text: document.querySelector("#msg").innerText,
    n: document.querySelectorAll("#msg .markdown-alert .markdown-alert-title svg").length })`);
  ok(tip.n === 2 && !/\[!/.test(tip.text) && /Mẹo/.test(tip.text) && /92 độ/.test(tip.text),
    "ô lưu ý có icon và tên loại", tip);

  console.log("Số tiền");
  const amounts = async (lang) => {
    await t.ev(`window.lang("${lang}"); 1`); await sleep(1200);
    return t.ev(`[1.5, 0.004, 1234].map((v) => window.money(v)).join(" ")`);
  };
  const vi = await amounts("vi"), en = await amounts("en");
  ok(vi === "$1,50 <$0,01 $1.234" && en === "$1.50 <$0.01 $1,234", "dấu phẩy ở tiếng Việt, dấu chấm ở tiếng Anh", [vi,
    en]);
} catch (e) {
  ok(false, "chạy hết bài thử", e.stack ?? String(e));
} finally {
  await t.close(); srv.close(); app.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
