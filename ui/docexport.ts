"use client";
// Tài liệu Markdown đã hiện trong khung xem → nội dung đem ra ngoài (trang in / PDF, tệp Word): bỏ nút giao diện, giữ
// đúng chữ, công thức, ô việc, biểu đồ và sơ đồ. Tách khỏi artifactui.tsx vì chỉ làm việc trên
// DOM, không phải thành phần React.
import { svgText } from "./htmlblocks";
import { tr } from "./i18n";

const darkNow = () => document.documentElement.dataset.theme === "dark";
const NS = "http://www.w3.org/2000/svg";
const put = (e: Element, a: Record<string, string | number>) => {
  for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v));
};

/** Vẽ Mermaid. plain: nhãn là chữ SVG thường thay cho HTML lồng trong hình; hình nhúng vào tệp khác (Word, ảnh PNG ở
 *  Safari) cần bản này. */
export async function drawMermaid(code: string, o: { dark?: boolean; plain?: boolean } = {}): Promise<string> {
  const mm = (await import("mermaid")).default;
  mm.initialize({ startOnLoad: false, securityLevel: "strict", theme: o.dark ? "dark" : "default",
    ...(o.plain ? { htmlLabels: false, flowchart: { htmlLabels: false } } : {}) });
  return (await mm.render("mm" + Math.random().toString(36).slice(2), code)).svg;
}

/** Cỡ tự nhiên của hình SVG (px). width="100%" của Mermaid không phải một cỡ: lấy theo viewBox. */
export function svgSize(svg: Element): { w: number; h: number } {
  const vb = (svg.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const px = (k: string) => { const v = svg.getAttribute(k) ?? ""; return v.includes("%") ? 0 : parseFloat(v) || 0; };
  const w = px("width"), h = px("height"), ratio = vb[2] && vb[3] ? vb[3] / vb[2] : 0;
  if (w && h) return { w, h };
  if (w && ratio) return { w, h: w * ratio };
  if (h && ratio) return { w: h / ratio, h };
  return { w: vb[2] || 1024, h: vb[3] || 1024 };
}

const parseSvg = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;

/**
 * SVG → PNG (gấp đôi độ phân giải), vẽ qua canvas ngay trong trình duyệt. w: bề rộng tự nhiên của hình, để nơi nhận
 * hiện đúng cỡ.
 * Nguồn ảnh là data:, không phải blob: — Chrome coi canvas có nhãn HTML (foreignObject) nạp từ blob: là không được
 * đọc lại.
 */
export async function svgToPng(svg: string, bg = ""): Promise<{ blob: Blob; w: number }> {
  const doc = parseSvg(svg), size = svgSize(doc);
  let { w, h } = size;
  if (!doc.getAttribute("viewBox")) doc.setAttribute("viewBox", `0 0 ${w} ${h}`);
  if (w < 512) { h = h * 1024 / w; w = 1024; }
  put(doc, { width: w, height: h });
  if (!doc.getAttribute("xmlns")) doc.setAttribute("xmlns", NS);
  const img = new Image();
  await new Promise((ok, no) => {
    img.onload = ok; img.onerror = () => no(new Error(tr("Không vẽ được hình SVG")));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgText(doc));
  });
  // Sơ đồ rất dài: trình duyệt không tạo được canvas có cạnh quá 16.384 px.
  const k = Math.min(2, 16_000 / Math.max(w, h));
  const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const x = c.getContext("2d")!;
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); }
  x.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((ok, no) => {
    try { c.toBlob(ok, "image/png"); } catch (e) {
      // Câu gốc của trình duyệt là tiếng Anh kỹ thuật ("Tainted canvases…"): ghi lại để dò, còn người dùng thấy câu
      // hiểu được.
      console.warn("[docexport] canvas không đọc lại được", e);
      no(new Error(tr("Trình duyệt này không đổi được hình sang PNG, hãy tải SVG")));
    }
  });
  if (!blob) throw new Error(tr("Trình duyệt này không đổi được hình sang PNG, hãy tải SVG"));
  return { blob, w: size.w };
}

/** PNG của một sơ đồ Mermaid đang hiện: giống hệt khung xem; trình duyệt không cho đọc lại nhãn HTML thì vẽ lại bằng
 *  nhãn chữ thường. */
export async function mermaidPng(el: Element, code: string, bg: string): Promise<Blob> {
  try { return (await svgToPng(svgText(el), bg)).blob; } catch (e) {
    console.warn("[docexport] vẽ lại sơ đồ bằng nhãn chữ thường", e);
    return (await svgToPng(await drawMermaid(code, { dark: darkNow(), plain: true }), bg)).blob;
  }
}

// ---------------------------------------------------------------- biểu đồ
const PAINT = ["fill", "stroke", "stroke-width", "opacity", "font-size", "font-family", "font-weight", "text-anchor"];
// Biểu đồ trong trang lấy màu và cỡ chữ từ CSS của Synchro; ra khỏi trang thì thành khối đen. Ghi màu thật vào từng
// nét, và vẽ chú giải (vốn là nút bấm nằm ngoài hình) vào dưới biểu đồ. Giấy in và Word nền trắng:
// đọc màu ở giao diện sáng; đổi rồi trả lại trong cùng một nhịp nên không nháy.
function chartSvg(fig: Element): SVGSVGElement | null {
  const live = fig.querySelector<SVGSVGElement>(".vz-plot svg");
  if (!live) return null;
  const root = document.documentElement, was = root.dataset.theme;
  const out = live.cloneNode(true) as SVGSVGElement;
  const size = svgSize(live), w = size.w;
  let h = size.h;
  try {
    if (was !== "light") root.dataset.theme = "light";
    const from = live.querySelectorAll("*"), to = out.querySelectorAll("*");
    from.forEach((e, i) => {
      const cs = getComputedStyle(e);
      for (const k of PAINT) to[i].setAttribute(k, cs.getPropertyValue(k));
      to[i].removeAttribute("class");
    });
    out.querySelectorAll("rect").forEach((r) => { if (r.getAttribute("fill") === "rgba(0, 0, 0, 0)") r.remove(); });
    // Màu chữ lấy của nhãn trục: màu thừa hưởng từ trang còn đang chuyển dần (transition) nên vẫn là màu giao diện tối.
    const font = getComputedStyle(fig).fontFamily, ink = out.querySelector("text")?.getAttribute("fill") ?? "#444";
    const pen = document.createElement("canvas").getContext("2d")!;
    pen.font = `12px ${font}`;
    let x = 16, y = h + 14;
    const items = [...fig.querySelectorAll(".vz-legend button:not(.off)")];
    for (const b of items) {
      const name = (b.textContent ?? "").trim(), wide = pen.measureText(name).width + 34;
      if (x > 16 && x + wide > w) { x = 16; y += 20; }
      const box = document.createElementNS(NS, "rect"), text = document.createElementNS(NS, "text");
      const color = getComputedStyle(b.querySelector("i") ?? b).color;
      put(box, { x, y: y - 9, width: 10, height: 10, rx: 2, fill: color });
      put(text, { x: x + 16, y, fill: ink, "font-size": 12, "font-family": font });
      text.textContent = name;
      out.append(box, text);
      x += wide;
    }
    if (items.length) h = y + 10;
  } finally { if (was !== undefined && was !== "light") root.dataset.theme = was; }
  put(out, { viewBox: `0 0 ${w} ${h}`, width: w, height: h });
  return out;
}

// ---------------------------------------------------------------- tài liệu
/**
 * Bản sao sạch của tài liệu đang hiện. md: bản Markdown gốc (trả tiêu đề về đúng cấp). to: nơi nhận — Word nhận công
 * thức dạng LaTeX (nối phẳng chữ thì 1/3 thành 13), trang in nhận MathML để trình duyệt tự vẽ.
 */
export function cleanDoc(el: Element, md: string, to: "print" | "word"): Element {
  const c = el.cloneNode(true) as Element;
  const live = [...el.querySelectorAll(".vz")];
  [...c.querySelectorAll(".vz")].forEach((v, i) => {
    const svg = chartSvg(live[i]);
    if (!svg) return; // đang xem dạng bảng: xuất bảng
    v.querySelector(".vz-plot")!.replaceChildren(svg);
    v.querySelectorAll(".vz-legend").forEach((x) => x.remove());
  });
  // Tiêu đề cột nằm trong nút sắp xếp: lấy chữ ra, bỏ mũi tên.
  c.querySelectorAll(".md-th").forEach((b) => {
    b.querySelectorAll(".md-sort").forEach((x) => x.remove());
    b.replaceWith(...b.childNodes);
  });
  // Ô việc là một ô vuông vẽ bằng CSS: thay bằng ký tự, và gỡ khung bọc để chữ nằm cùng dòng, danh sách con còn là
  // danh sách.
  c.querySelectorAll("li.task > .tick").forEach((x) => x.replaceWith(x.classList.contains("on") ? "☑ " : "☐ "));
  c.querySelectorAll("li.task > .task-b").forEach((x) => x.replaceWith(...x.childNodes));
  // KaTeX để ba bản của một công thức cạnh nhau (MathML, LaTeX gốc, bản vẽ bằng HTML): chỉ giữ một.
  c.querySelectorAll(".katex").forEach((k) => {
    const tex = k.querySelector("annotation"), math = k.querySelector("math");
    if (to === "word") { k.replaceWith((tex?.textContent ?? k.textContent ?? "").trim()); return; }
    tex?.remove();
    if (math) k.replaceWith(math);
  });
  // Hình tương tác chạy trong khung riêng, không in ra được: nói rõ thay vì để trống.
  c.querySelectorAll(".viz-widget").forEach((x) => {
    const p = document.createElement("p"), i = document.createElement("em");
    i.textContent = tr("Hình tương tác, chỉ xem được trong Synchro"); p.append(i); x.replaceWith(p);
  });
  c.querySelectorAll("button,iframe,[data-noexport]").forEach((x) => x.remove());
  // Khung in cao 0px không bao giờ tải ảnh "lazy".
  c.querySelectorAll("img[loading]").forEach((x) => x.removeAttribute("loading"));
  [...c.querySelectorAll("span")].reverse().forEach((x) => {
    if (!x.attributes.length || (x.attributes.length === 1 && x.className === "w")) x.replaceWith(...x.childNodes);
  });
  const lv = md.replace(/```[\s\S]*?```/g, "").split("\n").map((l) => /^(#{1,3})\s+\S/.exec(l)?.[1].length)
    .filter((n): n is number => !!n);
  const hs = [...c.querySelectorAll("h3")];
  if (hs.length === lv.length) hs.forEach((h, i) => {
    if (lv[i] === 3) return;
    const n = document.createElement(`h${lv[i]}`);
    n.append(...h.childNodes); h.replaceWith(n);
  });
  c.normalize();
  return c;
}

const drawn = (el: Element) => !el.querySelector(".viz-wait,.art-loading")
  && [...el.querySelectorAll(".viz-card:not(.viz-widget)")]
    .every((x) => x.querySelector(".art-mermaid,.art-d2,.art-err-inline"));
/** Tài liệu đem xuất: chờ các hình vẽ xong, rồi vẽ lại sơ đồ bằng màu sáng (nền giấy trắng);
 *  Mermaid dùng nhãn chữ thường vì Word không đọc nhãn HTML. */
export async function exportDoc(el: Element, md: string, to: "print" | "word"): Promise<Element> {
  for (let i = 0; i < 200 && !drawn(el); i++) await new Promise((ok) => setTimeout(ok, 100));
  if (!drawn(el)) throw new Error(tr("Chưa hiện xong nội dung"));
  const c = cleanDoc(el, md, to);
  for (const box of c.querySelectorAll<HTMLElement>(".art-mermaid[data-mm]")) {
    try { box.innerHTML = await drawMermaid(box.dataset.mm ?? "", { plain: true }); }
    catch (e) { console.warn("[docexport] giữ hình Mermaid đang hiện", e); }
    box.removeAttribute("data-mm");
  }
  for (const box of c.querySelectorAll<HTMLElement>(".art-d2[data-d2]")) {
    const img = box.querySelector("img");
    if (darkNow() && img) try {
      // Synchro đang tối: xin bản màu sáng, không thì sơ đồ là một mảng đen trên trang giấy.
      const r = await fetch("/api/d2", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: box.dataset.d2, dark: false }) });
      const svg = ((await r.json()) as { svg?: string }).svg;
      if (svg) img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    } catch (e) { console.warn("[docexport] giữ hình D2 đang hiện", e); }
    box.removeAttribute("data-d2");
  }
  return c;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const DOC_CSS = `body{font-family:Calibri,"Segoe UI",Arial,sans-serif;font-size:11pt;line-height:1.55;color:#1f1f1f;
max-width:720px;margin:0 auto;padding:24px}
h1{font-size:22pt;margin:0 0 12pt}h2{font-size:16pt;margin:18pt 0 8pt}h3{font-size:13pt;margin:14pt 0 6pt}
table{border-collapse:collapse;margin:8pt 0}td,th{border:1px solid #bbb;padding:5pt 8pt;text-align:left}
th{background:#f2f2f2}code{font-family:Consolas,Menlo,monospace;font-size:10pt}
pre{background:#f6f6f6;padding:10pt;border-radius:6px;white-space:pre-wrap}
blockquote{border-left:3px solid #ccc;margin:8pt 0;padding-left:12pt;color:#555}
img,svg{max-width:100%;height:auto;max-height:235mm}figure,.viz-card{margin:12pt 0;break-inside:avoid}
li.task{list-style:none;margin-left:-1.2em}.md-math{margin:8pt 0}@page{margin:18mm}`;
/** Trang in hoàn chỉnh của một tài liệu. */
export const printPage = (title: string, html: string) => `<!doctype html><html><head><meta charset="utf-8">
<title>${esc(title)}</title><style>${DOC_CSS}</style></head><body>${html}</body></html>`;
