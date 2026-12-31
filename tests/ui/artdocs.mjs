// Tài liệu, sơ đồ, biểu đồ trong khung artifact: xem trước và mọi bản tải về (Word, trang in / PDF, SVG, PNG), khung
// theo giao diện của Synchro, nút Toàn màn hình ở trang Artifacts. Thành phần giao diện THẬT đóng gói bằng webpack
// (tests/lib/uibundle.mjs), chạy trong Chrome ẩn; tệp Word do chính server/mddocx.ts dựng rồi mở ra đọc lại. Không cần
// máy chủ Synchro.
// Chạy tay: node tests/ui/artdocs.mjs   SHOTS=<thư mục>: giữ ảnh và các tệp đã tải về để xem bằng mắt.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { loadTs } from "../lib/ts.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

const R = createRequire(path.join(process.cwd(), "package.json"));
const JSZip = R("jszip"),
  sharp = R("sharp");
const { "server/mddocx": M } = await loadTs(["server/mddocx"]);
let pass = 0,
  fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(
    c ? "  ✓" : "  ✗",
    n,
    c
      ? ""
      : String(typeof x === "string" ? x : JSON.stringify(x))
          .replace(/\s*\n\s*/g, " ⏎ ")
          .slice(0, 400),
  );
};
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const keep = (name, data) => {
  if (SHOTS) fs.writeFileSync(path.join(SHOTS, name), data);
};

// ---------------------------------------------------------------- mẫu
const CHART = JSON.stringify({
  type: "bar",
  title: "Doanh thu theo quý",
  unit: "tỷ",
  x: "quy",
  y: ["Bắc", "Nam"],
  data: [
    { quy: "Q1", Bắc: 12, Nam: 9 },
    { quy: "Q2", Bắc: 15, Nam: 14 },
  ],
});
const MM = "graph LR\n  A[Nhận đơn<br/>qua web] --> B{Kiểm tra}\n  B -->|đạt| C[Giao hàng]";
const D2 = "kho -> cửa hàng: giao";
const DOC = [
  "# Báo cáo quý",
  "",
  "| Quý | **Doanh thu** |",
  "|---|---:|",
  "| Q1 | 1.200 |",
  "",
  "- [x] Chốt số liệu",
  "  - Gửi kế toán",
  "- [ ] Duyệt ngân sách",
  "- Mục thường",
  "",
  "Năng lượng $E=mc^2$ ở đây.",
  "",
  "$$\\int_0^1 x^2 dx = \\frac{1}{3}$$",
  "",
  "```chart",
  CHART,
  "```",
  "",
  "```mermaid",
  MM,
  "```",
  "",
  "```d2",
  D2,
  "```",
  "",
  "```widget",
  "<p>KHUNG TƯƠNG TÁC</p>",
  "```",
  "",
  "```js",
  "const a = 1;",
  "```",
  "",
  "Hết.",
].join("\n");
// Mỗi loại công thức một dòng: tên thẻ Word phải có trong tệp.
const MATH = [
  [String.raw`\sum_{i=1}^{n} i = \frac{n(n+1)}{2}`, "m:nary"],
  [String.raw`\lim_{x \to 0} \frac{\sin x}{x} = 1`, "m:limLow"],
  [String.raw`\left(\frac{a}{b}\right)^2 = \sqrt[3]{y} + \sqrt{z}`, "m:rad"],
  [String.raw`f(x) = \begin{cases} x & x > 0 \\ -x & \text{còn lại} \end{cases}`, "m:d"],
  [String.raw`\begin{pmatrix} a & b \\ c & d \end{pmatrix} \vec{v} = \hat{x} + \overline{AB}`, "m:m"],
  [String.raw`\begin{aligned} a &= b + c \\ &= d \end{aligned}`, "m:cGp"],
  [String.raw`\underbrace{a + b}_{n} \in \mathbb{R}, \binom{n}{k}, \boxed{x_1^2}`, "m:borderBox"],
];
const REACT = `import { useState } from "react";
export default function App() {
  const [n, setN] = useState(0);
  const probe = () => parent.postMessage({ probe: { n, color: getComputedStyle(document.body).color,
    dark: matchMedia("(prefers-color-scheme: dark)").matches } }, "*");
  window.__n = n;
  window.onmessage = (e) => { if (e.data === "probe") probe(); if (e.data === "add") setN((x) => x + 1); };
  return <main style={{ padding: 24 }}><h1>Danh sách việc</h1>
    <input defaultValue="Mua sữa" /><button>Thêm</button></main>;
}`;
const d2Svg = (dark) => `<?xml version="1.0" encoding="utf-8"?><svg xmlns="http://www.w3.org/2000/svg" 
viewBox="0 0 300 120"><rect width="300" height="120" fill="${dark ? "#1E1E2E" : "#FFFFFF"}"/>
<rect x="20" y="30" width="90" height="60" fill="#0D32B2"/>
<text x="40" y="65" fill="#ffffff">kho</text></svg>`;

// ---------------------------------------------------------------- máy chủ tĩnh + API đóng vai
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { ArtifactPanel, ArtifactsGallery } from "./ui/artifactui";
import { ShareView } from "./ui/shareview";
import { AppCtx } from "./ui/store";
const say = (m) => window.__say.push(m);
function Panel({ art }) {
  const [i, setI] = useState(0), [full, setFull] = useState(false);
  return <div className="main has-art" style={{ "--art-w": "900px", position: "relative", height: "100vh" }}>
    <ArtifactPanel versions={[art]} index={i} setIndex={setI} ai={false} onClose={() => {}}
      expanded={full} setExpanded={setFull} say={say} /></div>;
}
let root;
window.mount = (kind, p) => {
  window.__say = []; window.__dl = []; window.__printed = "";
  root?.unmount(); root = createRoot(document.getElementById("app"));
  root.render(kind === "panel" ? <Panel {...p} /> : kind === "share" ? <ShareView {...p} />
    : <AppCtx.Provider value={{ confirm: (t, x, o, f) => f() }}>
        <ArtifactsGallery q="" ai={false} say={say} onOpenChat={() => true} /></AppCtx.Provider>);
};
// Tệp tải về: giữ lại nội dung thay vì ghi ra đĩa. Khung in: giữ lại trang thay vì mở hộp thoại in.
const blobs = new Map(), mk = URL.createObjectURL.bind(URL);
URL.createObjectURL = (b) => { const u = mk(b); blobs.set(u, b); return u; };
HTMLAnchorElement.prototype.click = function () {
  const b = blobs.get(this.href), name = this.download;
  if (!b) return;
  const f = new FileReader();
  f.onload = () => window.__dl.push({ name, data: String(f.result).split(",")[1] });
  f.readAsDataURL(b);
};
const add = document.body.appendChild.bind(document.body);
document.body.appendChild = (n) => {
  const r = add(n);
  if (n.tagName === "IFRAME" && n.contentWindow) setTimeout(() => {
    const root = n.contentDocument.documentElement;
    n.contentWindow.print = () => { window.__printed = "<!doctype html>" + root.outerHTML; };
  }, 60);
  return r;
};
window.ready = true;
`);
const CSS = [
  "app/_shell/tokens.css",
  "app/_shell/globals.css",
  "app/_shell/glass.css",
  "app/_shell/synchro-ds.css",
  "app/_shell/features.css",
  "ui/styles/vendor/katex.css",
]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, ""))
  .join("\n");
const pages = new Map();
const MIME = { ".js": "text/javascript", ".css": "text/css" };
const art = (type, content, title = "Báo cáo") => ({ ident: "a", title, type, lang: null, content, complete: true });
const server = http.createServer(async (q, r) => {
  const p = new URL(q.url, "http://x").pathname;
  const send = (code, type, body) => {
    r.writeHead(code, { "content-type": type, "access-control-allow-origin": "*" });
    r.end(body);
  };
  let body = "";
  for await (const c of q) body += c;
  if (p === "/")
    return send(
      200,
      "text/html; charset=utf-8",
      `<!doctype html><html lang="vi" data-theme="light"><head>
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`,
    );
  if (pages.has(p)) return send(200, "text/html; charset=utf-8", pages.get(p));
  if (p.startsWith("/b/") || p.startsWith("/vendor/")) {
    const f = path.join(p.startsWith("/b/") ? bundle.dir : "public/vendor", path.basename(p));
    return fs.existsSync(f)
      ? send(200, MIME[path.extname(f)] ?? "application/octet-stream", fs.readFileSync(f))
      : send(404, "text/plain", "");
  }
  if (p === "/api/mddocx") {
    const j = JSON.parse(body);
    return send(200, "application/octet-stream", await M.blocksToDocx(j.blocks, j.title));
  }
  if (p === "/api/d2") return send(200, "application/json", JSON.stringify({ svg: d2Svg(JSON.parse(body).dark) }));
  if (p === "/api/artifacts")
    return send(
      200,
      "application/json",
      JSON.stringify({
        artifacts: [
          {
            id: "x1",
            conv: "1",
            ident: "a",
            title: "Ghi chú",
            type: "markdown",
            lang: null,
            updated_at: 1_800_000_000_000,
            count: 1,
            preview: "# Ghi chú",
          },
        ],
      }),
    );
  if (p === "/api/artifacts/x1")
    return send(
      200,
      "application/json",
      JSON.stringify({
        artifact: {
          conv: "1",
          ident: "a",
          title: "Ghi chú",
          type: "markdown",
          lang: null,
          versions: [{ content: "# Ghi chú", at: 1 }],
        },
      }),
    );
  return send(404, "application/json", "{}");
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;

const CDP = Number(process.env.CDP_PORT ?? 9300 + (process.pid % 500));
// Máy giả để giao diện tối, Synchro để sáng: đúng cảnh khung xem từng chạy theo máy thay vì theo Synchro.
const t = await openChrome({
  port: CDP,
  name: `artdocs-${process.pid}`,
  shots: SHOTS,
  args: ["--blink-settings=preferredColorScheme=0"],
});
const home = async (theme = "light") => {
  await t.P("Page.navigate", { url: `${B}/?${Math.random()}` });
  if (!(await t.until("window.ready === true", 20000)))
    throw new Error("gói giao diện không chạy: " + t.logs.join(" | "));
  await t.ev(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}; 1`);
};
const mount = (kind, props) => t.ev(`window.mount(${JSON.stringify(kind)}, ${JSON.stringify(props)}); 1`);
const menu = async (label) => {
  await t.ev(`window.__dl = []; window.__say = []; window.__printed = "";
    document.querySelector(".art-dl .icon-btn").click(); 1`);
  await t.until(`!!document.querySelector(".art-dl-menu")`, 3000);
  await t.ev(`[...document.querySelectorAll(".art-dl-menu .menu-item")]
    .find((b) => b.querySelector("b").textContent === ${JSON.stringify(label)}).click(); 1`);
};
const download = async (label, ms = 30000) => {
  await menu(label);
  await t.until(`window.__dl.length > 0 || window.__say.some((x) => /Không xuất/.test(x))`, ms);
  const d = await t.ev("window.__dl[0] ?? null");
  if (!d) {
    ok(false, `tải ${label}`, await t.ev("window.__say.join(' | ')"));
    return null;
  }
  const data = Buffer.from(d.data, "base64");
  keep(d.name, data);
  return data;
};
const times = (s, x) => s.split(x).length - 1;
// Ảnh có nét khác nền rõ rệt: tỉ lệ điểm ảnh lệch màu nền (điểm góc trên trái).
const ink = async (png) => {
  const { data, info } = await sharp(png).flatten({ background: "#fff" }).raw().toBuffer({ resolveWithObject: true });
  const bg = [data[0], data[1], data[2]];
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels)
    if (Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > 150) n++;
  return { bg, share: n / (info.width * info.height), w: info.width, h: info.height };
};

try {
  await t.size(1280, 900);
  for (const theme of ["light", "dark"]) {
    console.log(`1. Tài liệu Markdown, giao diện ${theme}`);
    await home(theme);
    await mount("panel", { art: art("markdown", DOC) });
    const drawn = [".art-mermaid svg", ".art-d2 img", ".vz svg", ".katex"].map((x) => `.art-md ${x}`).join();
    await t.until(`document.querySelectorAll("${drawn}").length >= 5`, 25000);
    const seen = await t.ev(`({ chart: !!document.querySelector(".art-md .vz svg"),
      mm: !!document.querySelector(".art-md .art-mermaid svg"), d2: !!document.querySelector(".art-md .art-d2 img"),
      pre: [...document.querySelectorAll(".art-md pre")].map((p) => p.textContent) })`);
    ok(seen.chart && seen.mm && seen.d2, "xem trước vẽ biểu đồ, Mermaid, D2", seen);
    ok(seen.pre.length === 1 && seen.pre[0].includes("const a"), "chỉ khối mã thường còn là mã", seen.pre);
    await t.shot(`doc-${theme}`);

    const word = await download("Word (.docx)");
    if (word) {
      const z = await JSZip.loadAsync(word);
      const xml = await z.file("word/document.xml").async("string");
      const text = (s) =>
        s
          .replace(/<\/w:p>/g, "\n")
          .replace(/<[^>]+>/g, "")
          .replace(/&amp;/g, "&");
      const table = /<w:tbl>[\s\S]*?<\/w:tbl>/.exec(xml)?.[0] ?? "";
      const cells = [...table.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((m) => text(m[0]).trim());
      ok(
        cells.join("|") === "Quý|Doanh thu|Q1|1.200",
        "Word: tiêu đề cột giữ nguyên chữ, không có mũi tên sắp xếp",
        cells,
      );
      const all = text(xml);
      ok(
        /☑ Chốt số liệu/.test(all) && /☐ Duyệt ngân sách/.test(all) && !/[☑☐] Mục thường/.test(all),
        "Word: phân biệt việc đã xong và chưa xong",
        all,
      );
      ok(/Gửi kế toán/.test(all), "Word: danh sách con của việc cần làm không mất", all);
      ok(
        /Năng lượng E=mc2 ở đây\./.test(all) && /<m:oMath><m:r>[\s\S]*?<m:sSup><m:e>/.test(xml),
        "Word: công thức trong dòng là phương trình Word, có số mũ",
        all,
      );
      const eq = /<m:oMathPara>[\s\S]*?<\/m:oMathPara>/.exec(xml)?.[0] ?? "";
      ok(
        /<m:chr m:val="∫"\/>/.test(eq) && /<m:sub>[\s\S]*?0[\s\S]*?<\/m:sub><m:sup>/.test(eq) &&
          /<m:f><m:num>[\s\S]*?1[\s\S]*?<\/m:num><m:den>[\s\S]*?3/.test(eq) && !/\\(int|frac)/.test(xml),
        "Word: tích phân có hai cận, phân số có tử và mẫu, không còn mã LaTeX",
        eq || all,
      );
      ok(
        xml
          .split("</w:p>")
          .filter((x) => /[☑☐]/.test(x))
          .every((x) => !/<w:numPr>/.test(x)),
        "Word: ô việc cần làm không kèm thêm dấu chấm đầu dòng",
      );
      const pics = Object.keys(z.files)
        .filter((n) => /^word\/media\/.+\.png$/.test(n))
        .sort();
      ok(pics.length === 3, "Word: biểu đồ, Mermaid, D2 là ba ảnh", pics);
      ok(
        !/graph LR|"type"|kho -&gt;/.test(all) && /Doanh thu theo quý/.test(all),
        "Word: không còn mã nguồn của hình, còn tên biểu đồ",
        all,
      );
      ok(/Hình tương tác/.test(all) && !/KHUNG TƯƠNG TÁC/.test(all), "Word: hình tương tác có dòng ghi chú", all);
      for (const [i, n] of pics.entries()) {
        const b = await z.file(n).async("nodebuffer"),
          s = await ink(b);
        keep(`word-${theme}-${i}.png`, b);
        ok(
          s.share > 0.004 && s.w > 100 && s.bg.every((x) => x > 240),
          `Word: ảnh ${i + 1} có nét vẽ, nền sáng hợp trang giấy`,
          s,
        );
      }
      const ext = [...xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g)].map((m) => [+m[1] / 9525, +m[2] / 9525]);
      ok(
        ext.every(([w, h]) => w <= 601 && h <= 900) && ext.some(([w]) => w < 400),
        "Word: hình vừa trang, hình nhỏ không bị phóng to",
        ext,
      );
    }

    await menu("PDF");
    await t.until("!!window.__printed", 30000);
    const html = await t.ev("window.__printed");
    ok(!!html, "PDF: trang in được dựng", await t.ev("window.__say.join(' | ')"));
    if (html) {
      keep(`print-${theme}.html`, html);
      pages.set("/print", html);
      await t.P("Page.navigate", { url: `${B}/print` });
      await t.until("document.readyState === 'complete'", 10000);
      await sleep(300);
      const p = await t.ev(`({ th: [...document.querySelectorAll("th")].map((x) => x.textContent),
        task: [...document.querySelectorAll("li.task")].map((x) => x.innerText),
        math: document.querySelectorAll("math").length, tex: /\\\\int|annotation/.test(document.body.innerHTML),
        eq: document.querySelector("math").getBoundingClientRect().width,
        katex: document.querySelectorAll(".katex-html").length, btn: document.querySelectorAll("button,iframe").length,
        draws: [...document.querySelectorAll("svg,img")].map((x) => Math.round(x.getBoundingClientRect().width)),
        text: document.body.innerText,
        ink: [...document.querySelectorAll("svg text, svg tspan")].map((x) => getComputedStyle(x).fill) })`);
      ok(p.th.join("|") === "Quý|Doanh thu", "PDF: tiêu đề cột giữ nguyên chữ", p.th);
      ok(
        /^☑ Chốt số liệu/.test(p.task[0]) && p.task[1] === "☐ Duyệt ngân sách",
        "PDF: ô đã xong / chưa xong cùng dòng với chữ",
        p.task,
      );
      ok(p.math === 2 && !p.katex && !p.tex && p.eq > 20, "PDF: mỗi công thức một bản, trình duyệt tự vẽ", p);
      ok(p.draws.length === 3 && p.draws.every((w) => w > 60) && !p.btn, "PDF: ba hình, không còn nút hay khung", p);
      // Chữ của biểu đồ và sơ đồ phải đọc được trên giấy trắng, kể cả khi Synchro đang tối.
      const lum = (c) => {
        const m = /(\d+), (\d+), (\d+)/.exec(c);
        return m ? (+m[1] + +m[2] + +m[3]) / 3 : 0;
      };
      ok(p.ink.length > 6 && p.ink.every((c) => lum(c) < 150), "PDF: chữ trong hình tối trên nền trắng", p.ink);
      ok(/Bắc/.test(p.text) && /Nam/.test(p.text), "PDF: chú giải của biểu đồ nhiều cột còn nguyên", p.text);
      await t.shot(`print-${theme}`);
      const { data } = await t.P("Page.printToPDF", { printBackground: true });
      keep(`print-${theme}.pdf`, Buffer.from(data, "base64"));
      const pdfjs = await import(path.join(process.cwd(), "node_modules/pdfjs-dist/legacy/build/pdf.mjs"));
      const doc = await pdfjs.getDocument({ data: new Uint8Array(Buffer.from(data, "base64")), verbosity: 0 }).promise;
      let txt = "";
      for (let i = 1; i <= doc.numPages; i++) {
        const { items } = await (await doc.getPage(i)).getTextContent();
        txt += items.map((x) => x.str).join(" ");
      }
      txt = txt.normalize("NFKC").replace(/\s+/g, " ");
      ok(
        /Quý/.test(txt) && /Doanh thu/.test(txt) && /Duyệt ngân sách/.test(txt),
        "PDF: mở tệp PDF đọc lại được tiêu đề cột và việc",
        txt,
      );
    }
  }

  console.log("1b. Công thức nhiều loại và trích dẫn trong tệp Word");
  await home();
  const table = "| Đại lượng |\n|---|\n| $x_1$ |";
  const formulas = [...MATH.map(([f]) => `$$${f}$$`), "> Trích một câu.", table].join("\n\n");
  await mount("panel", { art: art("markdown", formulas) });
  await t.until(`document.querySelectorAll(".art-md .katex").length >= ${MATH.length + 1}`, 25000);
  const eqs = await download("Word (.docx)");
  if (eqs) {
    const xml = await (await JSZip.loadAsync(eqs)).file("word/document.xml").async("string");
    const parts = xml.split("<m:oMathPara>").slice(1);
    ok(parts.length === MATH.length && !/\\[a-z]+/.test(xml), "Word: đủ công thức, không còn mã LaTeX", parts.length);
    for (const [i, one] of parts.entries())
      ok(new RegExp(`<${MATH[i][1]}[ >]`).test(one), `Word: ${MATH[i][0].slice(0, 40)}`, one);
    ok(/còn\slại/.test(xml), "Word: chữ Việt trong công thức còn đủ dấu", /<m:t[^>]*>c[^<]*/.exec(xml)?.[0]);
    ok(/<w:tc>[\s\S]*<m:sSub>[\s\S]*<\/w:tc>/.test(xml), "Word: công thức trong ô bảng");
    ok(/<w:pBdr><w:left [\s\S]*Trích một câu/.test(xml), "Word: trích dẫn có vạch bên trái");
    const bad = await t.ev(`new DOMParser().parseFromString(${JSON.stringify(xml)}, "text/xml")
      .querySelector("parsererror")?.textContent ?? ""`);
    ok(!bad, "Word: XML hợp lệ", bad);
    keep("cong-thuc.docx", eqs);
  }

  console.log("2. Sơ đồ Mermaid: PNG và SVG");
  // Sơ đồ không có nhãn xuống dòng: SVG vẫn là XML đúng, chỉ còn nhãn HTML (foreignObject) — Chrome thật chặn đọc lại
  // canvas vẽ từ nguồn blob:, đây là đường tải PNG hỏng với câu báo tiếng Anh.
  await home();
  await mount("panel", { art: art("mermaid", "graph LR\n  A[Nhận đơn] --> B[Giao hàng]", "Hai bước") });
  await t.until(`!!document.querySelector(".art-mermaid svg foreignObject")`, 25000);
  const one = await download("PNG");
  if (one) ok((await ink(one)).share > 0.004, "sơ đồ nhãn HTML: PNG tải được, có nét vẽ");
  // Trình duyệt không cho đọc lại canvas nào: người dùng thấy câu tiếng Việt chỉ cách khác, không phải câu kỹ thuật.
  await t.ev(`(() => {
    const C = HTMLCanvasElement.prototype, real = C.toBlob;
    C.toBlob = function () { throw new DOMException("Tainted canvases may not be exported.", "SecurityError"); };
    window.__undo = () => { C.toBlob = real; };
  })(); 1`);
  await menu("PNG");
  await t.until(`window.__say.some((x) => /Không xuất/.test(x))`, 30000);
  const msg = await t.ev("window.__say.join(' | ')");
  ok(/hãy tải SVG/.test(msg) && !/Tainted|toBlob/.test(msg), "không đổi được sang PNG: câu báo dễ hiểu", msg);
  await t.ev("window.__undo(); 1");
  await home();
  await mount("panel", { art: art("mermaid", MM, "Quy trình") });
  await t.until(`!!document.querySelector(".art-mermaid svg")`, 25000);
  const png = await download("PNG");
  if (png) {
    const s = await ink(png);
    ok(s.share > 0.004 && s.w > 400 && s.h < s.w * 2, "PNG có sơ đồ, đúng tỉ lệ", s);
  }
  const svg = await download("SVG");
  if (svg) {
    const bad = await t.ev(`new DOMParser().parseFromString(${JSON.stringify(svg.toString())}, "image/svg+xml")
      .querySelector("parsererror")?.textContent ?? ""`);
    ok(!bad, "SVG là XML hợp lệ", bad);
    const f = path.join(os.tmpdir(), `synchro-artdocs-${process.pid}.svg`);
    fs.writeFileSync(f, svg);
    let lint = "";
    try {
      execFileSync("xmllint", ["--noout", f], { stdio: "pipe" });
    } catch (e) {
      lint = e.code === "ENOENT" ? "" : String(e.stderr);
    }
    fs.rmSync(f);
    ok(!lint, "xmllint không báo lỗi", lint);
    ok(/Nhận đơn/.test(svg.toString()) && /qua web/.test(svg.toString()), "SVG còn nhãn hai dòng");
  }
  // Trình duyệt không cho đọc lại canvas có nhãn HTML (Safari): phải tự vẽ bản nhãn chữ thường rồi xuất.
  await t.ev(`(() => {
    const C = HTMLCanvasElement.prototype, X = CanvasRenderingContext2D.prototype, real = C.toBlob, draw = X.drawImage;
    X.drawImage = function (img, ...a) {
      if (decodeURIComponent(img.src ?? "").includes("<foreignObject")) this.canvas.__bad = 1;
      return draw.call(this, img, ...a);
    };
    C.toBlob = function (...a) {
      if (this.__bad) throw new DOMException("Tainted canvases may not be exported.", "SecurityError");
      return real.apply(this, a);
    };
  })(); 1`);
  const png2 = await download("PNG");
  if (png2) {
    const s = await ink(png2);
    ok(s.share > 0.004, "trình duyệt chặn nhãn HTML: vẫn ra PNG nhờ bản nhãn chữ thường", s);
    keep("mermaid-plain.png", png2);
  }

  console.log("3. Khung chạy theo giao diện của Synchro, máy đang để tối");
  const probe = async () => {
    await t.ev(`window.__p = null;
      window.addEventListener("message", (e) => { if (e.data?.probe) window.__p = e.data.probe; }); 1`);
    const ask = `document.querySelector(".art-frame")?.contentWindow.postMessage("probe", "*")`;
    await t.until(`(${ask}, !!window.__p)`, 30000);
    return t.ev("window.__p");
  };
  for (const theme of ["light", "dark"]) {
    await home(theme);
    ok(await t.ev(`matchMedia("(prefers-color-scheme: dark)").matches`), "máy giả đang để giao diện tối");
    await mount("panel", { art: art("react", REACT, "Việc") });
    const a = await probe(),
      want = theme === "dark" ? "rgb(255, 255, 255)" : "rgb(0, 0, 0)";
    ok(a?.color === want && a.dark === (theme === "dark"), `Synchro ${theme}: khung theo Synchro`, a);
    await t.shot(`react-${theme}`);
    const shot = await download("PNG");
    if (shot) {
      const s = await ink(shot),
        dark = (s.bg[0] + s.bg[1] + s.bg[2]) / 3 < 100;
      ok(dark === (theme === "dark") && s.share > 0.0008, `Synchro ${theme}: PNG cùng nền với khung, chữ nhìn thấy`, s);
    }
    await t.ev(`document.querySelector(".art-frame").contentWindow.postMessage("add", "*"); 1`);
    await sleep(200);
    await t.ev(`document.documentElement.dataset.theme = ${JSON.stringify(theme === "dark" ? "light" : "dark")}; 1`);
    await sleep(500);
    const b = await probe();
    ok(
      b?.color !== want && b.n === 1,
      "đổi giao diện: khung đổi theo ngay, ứng dụng đang chạy không mất trạng thái",
      b,
    );
  }

  console.log("4. Trang chia sẻ");
  await home();
  await mount("share", {
    at: 1_800_000_000_000,
    token: "x".repeat(24),
    snap: {
      title: "Chia sẻ",
      msgs: [{ r: "a", segs: [{ k: "art", title: "Báo cáo", type: "markdown", lang: null, content: DOC }] }],
    },
  });
  const shared = await t.until(
    `[".vz svg", ".art-mermaid svg", ".art-d2 img"]
    .every((x) => document.querySelector(".sh-doc " + x))`,
    20000,
  );
  const raw = await t.ev(`[...document.querySelectorAll(".sh-doc pre")].map((p) => p.textContent).join("|")`);
  ok(shared, "tài liệu trong bản chia sẻ cũng vẽ biểu đồ và sơ đồ", raw);

  console.log("5. Trang Artifacts: Toàn màn hình");
  await home();
  await mount("gallery", {});
  await t.until(`!!document.querySelector(".art-tile-open")`, 10000);
  await t.ev(`document.querySelector(".art-tile-open").click(); 1`);
  await t.until(`!!document.querySelector(".art-modal .art-panel")`, 10000);
  const box = () =>
    t.ev(`(() => {
    const r = document.querySelector(".art-modal .art-panel")?.getBoundingClientRect();
    return r ? [r.left, r.top, r.width, r.height].map(Math.round) : null;
  })()`);
  // Máy bận (QA chạy cả bộ) thì 400 ms sau khi mở, khung có thể chưa về cỡ cuối: mốc "trước" đo sai, Esc
  // thu nhỏ đúng mà phép so vẫn hỏng. Chờ hai lần đo liền nhau như nhau rồi mới lấy mốc.
  const settled = async (ms = 5000) => {
    let last = await box();
    for (const t0 = Date.now(); Date.now() - t0 < ms; ) {
      await sleep(250);
      const now = await box();
      if (now && now.join() === last?.join()) return now;
      last = now;
    }
    return last;
  };
  const before = await settled();
  // Phím Esc lọt ra ngoài thì ứng dụng đóng cả hộp (homehooks.ts nghe ở window).
  await t.ev(`window.__esc = 0; addEventListener("keydown", (e) => { if (e.key === "Escape") window.__esc++; });
    document.querySelector(".art-modal [aria-label='Toàn màn hình']").click(); 1`);
  const full = await settled();
  ok(full?.join() === "0,0,1280,900", "bấm Toàn màn hình: khung phủ cả màn", { before, full });
  await t.shot("gallery-full");
  await t.key("Escape", "Escape", 27);
  const small = await settled();
  ok(
    small?.join() === before?.join() && (await t.ev("window.__esc")) === 0,
    "Esc lần đầu chỉ thu nhỏ, hộp vẫn mở",
    { before, box: small, esc: await t.ev("window.__esc") },
  );
  await t.key("Escape", "Escape", 27);
  await sleep(100);
  ok((await t.ev("window.__esc")) === 1, "Esc lần hai tới ứng dụng để đóng hộp");
  ok(!t.logs.length, "không có lỗi JavaScript", t.logs.join(" | "));
} catch (e) {
  ok(false, "lỗi khi chạy kiểm thử", e.stack);
}
t.close();
server.close();
bundle.remove();
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
