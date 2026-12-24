// Đo chữ và icon của mọi phần tử đang hiện trong một trang, và so với bản mẫu: dùng cho tests/ui/levitate-look.mjs
// (trang /code) và desktop/test/levitate/look.test.ts (các khung Mac nằm cạnh Levitate).
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const J = JSON.stringify;
// Chạy trong trang, trả { "loại phần tử": ["kiểu", …] }
const PROBE = "Levitate Ửng hồng 0123 gỡ lỗi";
/** Biểu thức chạy trong trang (evaluate, đợi Promise). */
export const CAPTURE = `(async () => {
  await document.fonts.ready;
  const out = {}, widths = (window.__lookW ??= new Map());
  const cv = document.createElement("span");
  cv.style.cssText = "position:fixed;left:-9999px;top:0;white-space:pre;visibility:hidden";
  cv.textContent = ${J(PROBE)};
  const put = (k, v) => { (out[k] ??= new Set()).add(v); };
  // Lớp và data-testid của phần tử; bỏ lớp trạng thái do thư viện sinh (mã băm, số).
  const name = (el) => {
    const c = typeof el.className === "string" ? el.className : el.className?.baseVal ?? "";
    const cls = c.split(/\\s+/).filter((x) => x && !/\\d{3,}|^css-|^mtk|^ag-cs-/.test(x)).sort();
    return el.tagName.toLowerCase() + (el.dataset?.testid ? "#" + el.dataset.testid : "")
      + (cls.length ? "." + cls.join(".") : "");
  };
  const path = (el, n) => { const a = [];
    for (let e = el; e && e !== document.body && a.length < n; e = e.parentElement) a.unshift(name(e));
    return a.join(" > "); };
  const FONT = ["font-family", "font-size", "font-weight", "letter-spacing", "line-height", "font-style",
    "font-stretch", "font-variation-settings", "font-feature-settings", "font-variant-numeric",
    "font-variant-ligatures", "text-transform", "word-spacing", "-webkit-font-smoothing"];
  // Bề ngang và cao của câu mẫu theo đúng kiểu chữ đó: hai tệp phông khác nhau dưới cùng một tên cho số khác nhau.
  const measure = (cs, sig) => {
    if (widths.has(sig)) return widths.get(sig);
    for (const k of FONT) cv.style.setProperty(k, cs.getPropertyValue(k));
    cv.style.lineHeight = "normal";
    document.body.append(cv);
    const b = cv.getBoundingClientRect(), v = b.width.toFixed(1) + "x" + b.height.toFixed(1);
    cv.remove(); widths.set(sig, v); return v;
  };
  const font = (el, pseudo) => { const cs = getComputedStyle(el, pseudo);
    const sig = FONT.map((k) => cs.getPropertyValue(k)).join("|"); return sig + "|" + measure(cs, sig); };
  const hash = (s) => { let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
  const GEO = ["d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "x2", "y1", "y2", "width", "height", "points",
    "transform"];
  const icon = (el) => { const cs = getComputedStyle(el), b = el.getBoundingClientRect(), g = [];
    for (const k of el.querySelectorAll("*")) { const c = getComputedStyle(k);
      g.push(k.tagName + GEO.map((a) => k.getAttribute(a) ?? "").join(",") + c.strokeWidth + (c.fill === "none")
        + (c.stroke === "none")); }
    return [parseFloat(cs.width).toFixed(1) + "x" + parseFloat(cs.height).toFixed(1), el.getAttribute("viewBox") ?? "",
      hash(g.join(";")),
      ...(cs.stroke === "none" ? ["không viền"] : [cs.strokeWidth, cs.strokeLinejoin, cs.strokeLinecap]),
      // Prism phóng icon khi rê chuột: phần dư lúc hiệu ứng vừa dứt (0.9999) không phải khác biệt.
      cs.transform.replace(/-?[\\d.]+(e-?\\d+)?/g, (n) => String(Math.round(n * 10) / 10 || 0)), cs.scale].join("|"); };
  // Phần của Prism: nó tự gắn vào trang với id hay lớp bắt đầu bằng ag- / prism-. Phần tử do React dựng (Levitate) cũng
  // mang vài tên như vậy để Prism nhận ra, nên phần tử có dấu của React vẫn đo; chữ markdown thì theo ag-code-body.
  const prism = (el) => { const c = typeof el.className === "string" ? el.className : "";
    return (/^(ag|prism)-/.test(el.id || "") || /(^|\\s)(ag-(?!code-body)|prism-)/.test(c))
      && !Object.keys(el).some((k) => k.startsWith("__reactFiber")); };
  const shown = (el) => el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })
    && el.getClientRects().length > 0;
  const walk = (el) => {
    // Dock của Prism: bên trong là mã nguyên văn của nó, nhưng phông thì trang chủ cấp qua phần tử chủ.
    if (el.dataset?.testid === "ag-prism-dock-host") { put("phông Dock của Prism", font(el)); return; }
    if (prism(el) || !shown(el)) { if (prism(el) || getComputedStyle(el).display === "none") return; }
    if (el instanceof SVGSVGElement) { 
      // ph, mph, k-ic chỉ nói icon vẽ bằng bộ nào, không phải một chỗ khác trên màn hình.
      put("icon " + path(el, 4).replace(/(\\.(ph|mph|k-ic))+$/, ""), icon(el)); return; }
    if (/^(SCRIPT|STYLE|TEMPLATE|IFRAME|CANVAS)$/.test(el.tagName) || el.classList.contains("monaco-editor")
      || el.classList.contains("xterm") || el.classList.contains("katex")) return;
    if (shown(el)) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
      if (own) put("chữ " + path(el, 3), font(el));
      if (el.matches("input:not([type=file],[type=checkbox],[type=range]),textarea,select,[contenteditable=true]")) {
        put("ô nhập " + path(el, 3), font(el));
        if (el.placeholder) put("chữ mờ " + path(el, 3), font(el, "::placeholder"));
      }
      for (const p of ["::before", "::after"]) {
        const c = getComputedStyle(el, p).content;
        if (/^"[^"]*\\S[^"]*"/.test(c)) put("chữ " + p + " " + path(el, 3), font(el, p));
      }
      if (el.tagName === "IMG") { const cs = getComputedStyle(el);
        put("ảnh " + path(el, 3), parseFloat(cs.width).toFixed(1) + "x" + parseFloat(cs.height).toFixed(1)); }
    }
    for (const c of el.children) walk(c);
  };
  walk(document.body);
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v].sort()]));
})()`;

/** Gộp kết quả một trạng thái vào bản đo của cả cấu hình: loại phần tử → (kiểu → trạng thái gặp lần cuối). */
export function addState(kinds, got, state) {
  for (const [k, v] of Object.entries(got)) for (const s of v) (kinds[k] ??= new Map()).set(s, state);
}

// Bản mẫu gọn: bảng kiểu dùng chung, rồi loại phần tử → { cấu hình: số thứ tự kiểu }; các cấu hình giống nhau gộp một.
const pack = (all) => {
  const sigs = new Map(), kinds = {};
  const n = (s) => { if (!sigs.has(s)) sigs.set(s, sigs.size); return sigs.get(s); };
  for (const [run, ks] of Object.entries(all)) for (const [k, m] of Object.entries(ks)) {
    const v = [...m.keys()].sort().map(n).join(",");
    const at = ((kinds[k] ??= {})[v] ??= []); at.push(run);
  }
  return { sigs: [...sigs.keys()], kinds: Object.fromEntries(Object.entries(kinds).sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([s, r]) => [r.join(" "), s]))])) };
};
const unpack = (b) => {
  const all = {};
  for (const [k, v] of Object.entries(b.kinds)) for (const [runs, s] of Object.entries(v)) {
    for (const r of runs.split(" ")) (all[r] ??= {})[k] = s.split(",").map((i) => b.sigs[Number(i)]);
  }
  return all;
};
/** Ghi bản mẫu. add: giữ bản đang có, chỉ thêm loại phần tử và kiểu vừa gặp. */
export function saveLook(file, all, add = false) {
  const old = add ? unpack(JSON.parse(readFileSync(file, "utf8"))) : {};
  for (const [run, kinds] of Object.entries(old)) for (const [k, v] of Object.entries(kinds)) for (const s of v) {
    ((all[run] ??= {})[k] ??= new Map()).set(s, "bản mẫu");
  }
  const b = pack(all);
  writeFileSync(file, `{"sigs":[\n${b.sigs.map((s) => J(s)).join(",\n")}\n],"kinds":{\n${
    Object.entries(b.kinds).map(([k, v]) => `${J(k)}:${J(v)}`).join(",\n")}\n}}\n`);
  return `Đã ghi bản mẫu: ${Object.keys(b.kinds).length} loại phần tử, ${b.sigs.length} kiểu.`;
}

/** So từng cấu hình với bản mẫu: { cấu hình: [chỗ khác] }. Loại phần tử mới hay không còn thấy cũng là khác. */
export function diffLook(file, all) {
  if (!existsSync(file)) return { "chưa có bản mẫu": ["chạy lại với UPDATE=1"] };
  const base = unpack(JSON.parse(readFileSync(file, "utf8"))), out = {};
  for (const [run, kinds] of Object.entries(all)) {
    const want = base[run] ?? {}, bad = out[run] = [];
    for (const [k, m] of Object.entries(kinds)) {
      if (!want[k]) { const [s, st] = [...m][0]; bad.push(`mới (${st}): ${k}\n        ${s}`); continue; }
      // Một loại phần tử có vài kiểu theo trạng thái (đang chọn, Prism vừa trang trí xong hay chưa), lượt chạy nhanh
      // chậm khác nhau có thể không gặp đủ: chỉ kiểu chưa từng có trong bản mẫu mới là khác.
      const extra = [...m].filter(([s]) => !want[k].includes(s));
      if (extra.length) bad.push([`khác (${extra[0][1]}): ${k}`, ...want[k].map((s) => `        mẫu ${s}`),
        ...extra.map(([s]) => `        nay ${s}`)].join("\n"));
    }
    for (const k of Object.keys(want)) if (!kinds[k]) bad.push(`không còn thấy: ${k}`);
  }
  return out;
}
