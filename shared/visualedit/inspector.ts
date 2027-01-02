// Khung chỉnh cạnh trang đang xem: chữ, ảnh, màu, phông, cỡ, khoảng cách, bo góc, thứ tự của phần tử đang chọn, và bộ
// màu chữ chung của dự án. DOM thuần để web Levitate, app và khung artifact dùng chung một bản. Màu và phông lấy từ
// biến --vx-* của nơi chứa (inspector.css). Kéo hay gõ thì xem thử ngay; thả tay hay rời ô mới ghi.
import { like, parseColor, toHex } from "./color";
import type { Look } from "./engine";
import { scale, type Var } from "./theme";
import type { Pick, StyleProp, Via } from "./types";

export type InspectorUi = {
  /** Dịch một câu tiếng Việt sang ngôn ngữ đang dùng. */
  t: (vi: string) => string;
  /** SVG của một icon trong bộ của nơi chứa. */
  icon: (name: IconKey, size: number) => string;
  /** Cho người dùng chọn một ảnh; trả đường dẫn để ghi vào mã. */
  pickImage?: () => Promise<string | null>;
  /** Mở tệp vừa ghi ở đúng dòng. */
  open?: (path: string, line: number) => void;
};
export type IconKey = "earlier" | "later" | "copy" | "trash" | "image" | "send" | "chevron" | "file";
export type InspectorActs = {
  preview: (prop: StyleProp, value: string) => void; style: (prop: StyleProp, value: string) => void;
  typing: (i: number, value: string) => void; text: (i: number, value: string) => void;
  attr: (name: "src" | "alt" | "href", value: string) => void;
  move: (by: number) => void; dup: () => void; del: () => void; up: (n: number) => void; scope: (all: boolean) => void;
  ask: (said: string) => void; tryVars: (vars: Record<string, string>) => void;
  setVars: (list: { v: Var; value: string }[]) => void; askVars: () => void;
};
export type Inspector = {
  show(p: Pick | null): void; shared(s: { name: string; n: number } | null): void; look(l: Look): void;
  note(kind: "" | "ok" | "busy" | "ask" | "bad", text: string, via?: Via): void; destroy(): void;
};

type Kid = Node | string | null | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", attrs: Record<string, string> = {},
  ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids.filter((k): k is Node | string => !!k));
  return e;
}
/** Ba vạch chữ căn trái, giữa, phải, đều. */
const alignIcon = (k: string) => {
  const w = [12, 7, 10], x = (n: number) => (k === "center" ? (12 - n) / 2 : k === "right" ? 12 - n : 0);
  return `<svg width="14" height="14" viewBox="-1 -1 14 14" fill="none" stroke="currentColor" stroke-width="1"
    stroke-linecap="round" aria-hidden="true"><path d="${w.map((n, i) => {
    const l = k === "justify" ? 12 : n;
    return `M${x(l)} ${1.5 + i * 4.5}h${l}`;
  }).join("")}"/></svg>`;
};
const px = (v: string) => Math.round((parseFloat(v) || 0) * 100) / 100;
/** Số người dùng gõ thành giá trị CSS: "16" là 16px, "1.5rem" giữ nguyên. null: không phải độ dài. */
function length(v: string, unit = "px"): string | null {
  const s = v.trim().toLowerCase().replace(",", ".");
  if (s === "auto") return s;
  if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(s)) return `${Number(s)}${unit}`;
  return /^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%|vw|vh|ch|pt)$/.test(s) ? s : null;
}
const WEIGHTS = [300, 400, 500, 600, 700, 800];
const SIDES = ["top", "right", "bottom", "left"] as const;
const SIDE_VI = { top: "trên", right: "phải", bottom: "dưới", left: "trái" } as const;

export function inspector(box: HTMLElement, ui: InspectorUi, act: InspectorActs): Inspector {
  const { t } = ui;
  const btn = (cls: string, html: string, name: string, f: () => void) => {
    const b = el("button", cls, { type: "button", "aria-label": name, title: name });
    b.innerHTML = html;
    b.addEventListener("click", f);
    return b;
  };
  let pick: Pick | null = null, look: Look = { vars: [], fonts: [] };

  // ---- Ô nhập
  type Field = { node: HTMLElement; set: (p: Pick) => void };
  /** Ô số: gõ, mũi tên lên xuống (Shift: 10), hay kéo ngang trên nhãn. */
  const number = (prop: StyleProp, name: string, o: { unit?: string; step?: number; min?: number;
    of?: (p: Pick) => number | string; label?: string; slide?: [number, number]; none?: string } = {}): Field => {
    const { unit = "px", step = 1, min = -Infinity } = o;
    const inp = el("input", "vx-num", { type: "text", inputmode: "decimal", spellcheck: "false", "aria-label": name,
      "data-prop": prop, ...(o.none ? { placeholder: o.none } : {}) });
    const bar = o.slide ? el("input", "vx-slide", { type: "range", min: String(o.slide[0]), max: String(o.slide[1]),
      step: String(step), "aria-label": name, "data-prop": prop }) : null;
    let was = "";
    const read = () => length(inp.value, unit);
    const live = () => { const v = read(); if (v) act.preview(prop, v); if (bar && v) bar.value = String(parseFloat(v));
      fill(); };
    const fill = () => { if (bar && o.slide) bar.style.setProperty("--at",
      `${Math.max(0, Math.min(100, ((Number(bar.value) - o.slide[0]) / (o.slide[1] - o.slide[0])) * 100))}%`); };
    const save = () => {
      const v = read();
      if (!v) { inp.value = was; return; }
      if (inp.value.trim() === was) return;
      was = inp.value.trim();
      act.style(prop, v);
    };
    const nudge = (n: number) => {
      const v = Math.max(min, Math.round(((parseFloat(inp.value) || 0) + n) * 1000) / 1000);
      inp.value = `${v}${/[a-z%]+$/i.exec(inp.value)?.[0] ?? ""}`;
      live();
    };
    inp.addEventListener("input", live);
    inp.addEventListener("change", save);
    inp.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault(); nudge((e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
      } else if (e.key === "Enter") { save(); inp.select(); }
      else if (e.key === "Escape") { inp.value = was; act.preview(prop, ""); e.stopPropagation(); }
    });
    inp.addEventListener("blur", save);
    inp.addEventListener("focus", () => inp.select());
    bar?.addEventListener("input", () => { inp.value = bar.value; live(); });
    bar?.addEventListener("change", save);
    const tag = o.label === "" ? null : el("span", "vx-l", {}, t(o.label ?? name));
    tag?.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); tag.setPointerCapture(e.pointerId);
      let x = e.clientX, moved = false;
      const go = (m: PointerEvent) => {
        const d = Math.trunc((m.clientX - x) / 3);
        if (d) { x += d * 3; moved = true; nudge(d * step); }
      };
      tag.addEventListener("pointermove", go);
      tag.addEventListener("lostpointercapture", () => {
        tag.removeEventListener("pointermove", go);
        if (moved) save(); else inp.focus();
      }, { once: true });
    });
    return { node: el("div", `vx-f${bar ? " vx-wide" : ""}`, {}, tag, bar, inp), set: (p) => {
      if (document.activeElement === inp || document.activeElement === bar) return;
      const v = o.of ? o.of(p) : px(p.css[prop] ?? "");
      was = String(v); inp.value = was;
      if (bar) { bar.value = was; fill(); }
    } };
  };
  /** Màu: ô chọn màu của máy, mã màu, và các màu chung của dự án. */
  const colour = (prop: StyleProp, name: string): Field => {
    const swatch = el("input", "", { type: "color", "aria-label": `${name}: ${t("Chọn màu")}`, "data-prop": prop });
    const well = el("label", "vx-well", {}, swatch);
    const hex = el("input", "vx-hex", { type: "text", spellcheck: "false", "aria-label": name, "data-prop": prop });
    const row = el("div", "vx-sw");
    let was = "";
    const paint = (v: string) => { well.style.setProperty("--c", v); };
    const save = (v: string) => { if (v !== was) { was = v; act.style(prop, v); } };
    swatch.addEventListener("input", () => { hex.value = swatch.value; paint(swatch.value);
      act.preview(prop, swatch.value); });
    swatch.addEventListener("change", () => save(swatch.value));
    const typed = () => {
      const v = hex.value.trim(), full = /^[\da-f]{3}(?:[\da-f]{3}(?:[\da-f]{2})?)?$/i.test(v) ? `#${v}` : v;
      if (!parseColor(full)) { hex.value = was; return; }
      hex.value = full; paint(full); act.preview(prop, full); save(full);
    };
    hex.addEventListener("change", typed);
    hex.addEventListener("focus", () => hex.select());
    return { node: el("div", "vx-col", {}, el("div", "vx-f vx-wide", {}, el("span", "vx-l", {}, name), well, hex), row),
      set: (p) => {
        if (document.activeElement === hex || document.activeElement === swatch) return;
        const c = parseColor(p.css[prop] ?? ""), v = c && c.a > 0 ? toHex(c) : "";
        was = v; hex.value = v; hex.placeholder = t("Mặc định"); paint(v || "transparent");
        swatch.value = v.slice(0, 7) || "#ffffff";
        const seen = new Set<string>(), list = look.vars.filter((x) => x.kind === "color" && x.dark === p.dark
          && !seen.has(x.name) && seen.add(x.name) && !/^\s*[\d.]+(?:deg)?[\s,]/.test(x.value)).slice(0, 14);
        row.replaceChildren(...list.map((x) => {
          const b = btn("vx-dot", "", `${x.name.slice(2)} ${x.value}`, () => {
            const cc = parseColor(x.value);
            was = `var(${x.name})`; paint(x.value); hex.value = cc ? toHex(cc) : x.value;
            act.preview(prop, was); act.style(prop, was);
          });
          b.style.setProperty("--c", x.value);
          return b;
        }));
        row.hidden = !list.length;
      } };
  };
  const seg = (prop: StyleProp, name: string, opts: [string, string, string][], now: (p: Pick) => string): Field => {
    const bs = opts.map(([v, html, tip]) => {
      const b = btn("", html, tip, () => { act.preview(prop, v); act.style(prop, v); mark(v); });
      b.dataset.v = v;
      return b;
    });
    const mark = (v: string) => { for (const b of bs) b.setAttribute("aria-pressed", String(b.dataset.v === v)); };
    return { node: el("div", "vx-f vx-wide", {}, el("span", "vx-l", {}, name), el("div", "vx-seg", { role: "group",
      "aria-label": name, "data-prop": prop }, ...bs)), set: (p) => mark(now(p)) };
  };
  const choice = (prop: StyleProp, name: string, list: (p: Pick) => [string, string][], now: (p: Pick) =>
    string): Field => {
    const s = el("select", "vx-sel", { "aria-label": name, "data-prop": prop });
    s.addEventListener("change", () => { act.preview(prop, s.value); act.style(prop, s.value); });
    return { node: el("div", "vx-f vx-wide", {}, el("span", "vx-l", {}, name), s), set: (p) => {
      if (document.activeElement === s) return;
      const v = now(p), all = list(p);
      if (!all.some(([x]) => x === v)) all.unshift([v, v]);
      s.replaceChildren(...all.map(([x, n]) => el("option", "", { value: x }, n)));
      s.value = v;
    } };
  };
  const family = (v: string) => v.split(",")[0].trim().replace(/^["']|["']$/g, "");
  const fontList = (now: string): [string, string][] => {
    const out: [string, string][] = [], have = new Set<string>();
    for (const v of [now, ...look.fonts, "system-ui, sans-serif", "Georgia, serif", "ui-monospace, monospace"]) {
      const n = family(v);
      if (!n || have.has(n.toLowerCase()) || v.startsWith("var(")) continue;
      have.add(n.toLowerCase()); out.push([v, n]);
    }
    return out;
  };

  // ---- Các nhóm
  const group = (name: string, ...f: (Field | HTMLElement)[]) => {
    const nodes = f.map((x) => (x instanceof HTMLElement ? x : x.node));
    const g = el("section", "vx-g", { "aria-label": name }, el("h4", "", {}, name), ...nodes);
    for (const x of f) if (!(x instanceof HTMLElement)) fields.push(x);
    return g;
  };
  const fields: Field[] = [];
  const texts = el("div", "vx-texts");
  const gText = group(t("Nội dung"), texts);
  // Ảnh và liên kết
  const line = (name: "src" | "alt" | "href", label: string) => {
    const i = el("input", "vx-txt", { type: "text", "aria-label": label, spellcheck: "false", "data-attr": name });
    let was = "";
    const save = () => { if (i.value !== was) { was = i.value; act.attr(name, i.value.trim()); } };
    i.addEventListener("change", save);
    return { i, node: el("label", "vx-stack", {}, el("span", "vx-l", {}, label), i),
      set: (v: string) => { if (document.activeElement !== i) { was = v; i.value = v; } } };
  };
  const src = line("src", t("Địa chỉ ảnh")), alt = line("alt", t("Mô tả ảnh")), href = line("href", t("Liên kết"));
  const choose = ui.pickImage ? btn("vx-btn", `${ui.icon("image", 14)}<span>${t("Chọn ảnh")}</span>`, t("Chọn ảnh"),
    () => {
    ui.pickImage!().then((v) => { if (v) { src.set(v); act.attr("src", v); } },
      (e: unknown) => console.warn("[visualedit] chọn ảnh", e));
  }) : null;
  const gImg = group(t("Ảnh"), src.node, alt.node, ...(choose ? [choose] : []));
  const gLink = group(t("Liên kết"), href.node);
  href.node.firstElementChild?.remove();
  const gType = group(t("Chữ"),
    choice("font-family", t("Phông"), (p) => fontList(p.css["font-family"] ?? ""), (p) => p.css["font-family"] ?? ""),
    number("font-size", t("Cỡ"), { min: 1, slide: [8, 120] }),
    choice("font-weight", t("Độ đậm"), () => WEIGHTS.map((w) => [String(w), String(w)]), (p) => p.css["font-weight"]
      ?? "400"),
    el("div", "vx-two", {}, ...[
      number("line-height", t("Giãn dòng"), { unit: "", step: 0.05, min: 0, none: "–", of: (p) => {
        const h = px(p.css["line-height"] ?? ""), f = px(p.css["font-size"] ?? "") || 16;
        return h ? Math.round((h / f) * 100) / 100 : "";
      } }), number("letter-spacing", t("Giãn chữ"), { step: 0.1 })].map((f) => { fields.push(f); return f.node; })),
    seg("text-align", t("Căn"), [["left", alignIcon("left"), t("Căn trái")], ["center", alignIcon("center"),
      t("Căn giữa")],
      ["right", alignIcon("right"), t("Căn phải")], ["justify", alignIcon("justify"), t("Căn đều")]],
    (p) => ({ start: "left", end: "right" } as Record<string, string>)[p.css["text-align"] ?? ""] ?? p.css["text-align"]
      ?? ""));
  const gColor = group(t("Màu"), colour("color", t("Màu chữ")), colour("background-color", t("Màu nền")),
    number("opacity", t("Độ mờ"), { unit: "", step: 0.05, min: 0, slide: [0, 1] }));
  // Mô hình hộp: khoảng cách ngoài bao khoảng cách trong, mỗi cạnh một ô.
  const ring = (kind: "margin" | "padding", inner: Node) => {
    const name = t(kind === "margin" ? "Ngoài" : "Trong");
    const box = el("div", `vx-ring vx-${kind}`, {}, el("span", "vx-ring-n", {}, name), inner);
    for (const s of SIDES) {
      const f = number(`${kind}-${s}`, `${name} ${t(SIDE_VI[s])}`, { label: "", min: kind === "padding" ? 0
        : -Infinity });
      f.node.classList.add(`vx-${s}`);
      fields.push(f); box.append(f.node);
    }
    return box;
  };
  const core = el("span", "vx-core");
  const gap = number("gap", t("Khe"), { min: 0, slide: [0, 80] });
  const gSpace = group(t("Khoảng cách"), ring("margin", ring("padding", core)), gap);
  const gRound = group(t("Bo góc"), number("border-radius", t("Mọi góc"), { min: 0, slide: [0, 48],
    of: (p) => px(p.css["border-radius"] ?? "") }));
  const prevB = btn("vx-btn", ui.icon("earlier", 14), t("Lên trước"), () => act.move(-1));
  const nextB = btn("vx-btn", ui.icon("later", 14), t("Ra sau"), () => act.move(1));
  const gPlace = group(t("Vị trí"), el("div", "vx-row", {}, prevB, nextB,
    btn("vx-btn", ui.icon("copy", 14), t("Nhân đôi"), act.dup), btn("vx-btn vx-del", ui.icon("trash", 14), t("Xóa"),
      act.del)));

  // ---- Đầu khung, phạm vi, trạng thái, ô hỏi
  const crumbs = el("div", "vx-crumbs", { "aria-label": t("Phần bao ngoài") });
  const scope = el("div", "vx-seg vx-scope", { role: "group" });
  const note = el("div", "vx-note", { role: "status" });
  note.hidden = true;
  const said = el("textarea", "", { rows: "1", placeholder: t("Hỏi Levitate về phần này"),
    "aria-label": t("Hỏi Levitate về phần này") });
  const grow = (x: HTMLTextAreaElement) => { x.style.height = "auto";
    x.style.height = `${Math.min(140, x.scrollHeight + 2)}px`; };
  const sendAsk = () => { const v = said.value.trim(); if (!v) return; said.value = ""; grow(said); act.ask(v); };
  said.addEventListener("input", () => grow(said));
  said.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendAsk(); }
  });
  const askBox = el("div", "vx-ask", {}, said, btn("vx-send", ui.icon("send", 14), t("Gửi"), sendAsk));
  const empty = el("div", "vx-empty", {}, el("p", "", {}, t("Bấm vào một phần trên trang để chỉnh.")),
    el("p", "", {}, t("Bấm đúp để gõ chữ ngay trên trang. Kéo để đổi chỗ trong nhóm.")));
  const body = el("div", "vx-b", {}, gText, gImg, gLink, scope, gType, gColor, gSpace, gRound, gPlace);
  const themeB = el("div", "vx-b vx-theme");
  const tab = (name: string, k: "el" | "theme") => {
    const b = el("button", "", { type: "button", role: "tab", "data-k": k }, name);
    b.addEventListener("click", () => tabs(k));
    return b;
  };
  const tEl = tab(t("Phần tử"), "el"), tTh = tab(t("Giao diện"), "theme");
  let at: "el" | "theme" = "el";
  const tabs = (k: "el" | "theme") => {
    at = k;
    tEl.setAttribute("aria-selected", String(k === "el")); tTh.setAttribute("aria-selected", String(k === "theme"));
    empty.hidden = k !== "el" || !!pick;
    body.hidden = crumbs.hidden = askBox.hidden = k !== "el" || !pick;
    themeB.hidden = k !== "theme";
  };
  const top = el("div", "vx-h", { role: "tablist" }, tEl, tTh);
  const root = el("div", "vx", { "data-testid": "vx", "data-notr": "" }, top, crumbs, empty, body, themeB, note,
    askBox);
  box.append(root);

  // ---- Bộ màu chữ chung
  const varRow = (v: Var) => {
    const name = v.name.slice(2).replace(/^(?:color|font|radius|spacing)-/, "").replace(/-/g, " ");
    const c = parseColor(v.value), i = el("input", "", { type: "color", "aria-label": name, "data-var": v.name });
    const well = el("label", "vx-well", {}, i), val = el("span", "vx-val", {}, c ? toHex(c) : v.value);
    i.value = c ? toHex(c).slice(0, 7) : "#000000";
    well.style.setProperty("--c", c ? toHex(c) : v.value);
    i.addEventListener("input", () => {
      well.style.setProperty("--c", i.value); val.textContent = i.value;
      if (!pick || pick.dark === v.dark) act.tryVars({ [v.name]: like(v.value, i.value) });
    });
    i.addEventListener("change", () => act.setVars([{ v, value: like(v.value, i.value) }]));
    return el("div", "vx-var", { title: `${v.name} · ${v.path}` }, well, el("span", "vx-vn", {}, name), val);
  };
  const factor = (name: string, list: Var[], lo: number, hi: number) => {
    const i = el("input", "vx-slide", { type: "range", min: String(lo), max: String(hi), step: "0.05", value: "1",
      "aria-label": name, "data-var": name }), val = el("span", "vx-val", {}, "100%");
    const now = () => list.map((v) => ({ v, value: scale(v.value, Number(i.value)) }));
    const fill = () => { i.style.setProperty("--at", `${((Number(i.value) - lo) / (hi - lo)) * 100}%`); };
    fill();
    i.addEventListener("input", () => { val.textContent = `${Math.round(Number(i.value) * 100)}%`; fill();
      act.tryVars(Object.fromEntries(now().map((x) => [x.v.name, x.value]))); });
    i.addEventListener("change", () => act.setVars(now()));
    return el("div", "vx-f vx-wide", {}, el("span", "vx-l", {}, name), i, val);
  };
  const drawTheme = () => {
    const uniq = (f: (v: Var) => boolean) => look.vars.filter((v, i, a) => f(v)
      && a.findLastIndex((x) => x.name === v.name
      && x.dark === v.dark) === i);
    const colors = uniq((v) => v.kind === "color"), fontVars = uniq((v) => v.kind === "font");
    const radius = uniq((v) => v.kind === "radius"), space = uniq((v) => v.kind === "space");
    const part = (name: string, ...n: Node[]) => el("section", "vx-g", { "aria-label": name }, el("h4", "", {}, name),
      ...n);
    const out: Node[] = [];
    const light = colors.filter((v) => !v.dark), dark = colors.filter((v) => v.dark);
    if (light.length) out.push(part(dark.length ? t("Nền sáng") : t("Màu"), ...light.map(varRow)));
    if (dark.length) out.push(part(t("Nền tối"), ...dark.map(varRow)));
    if (fontVars.length) out.push(part(t("Phông"), ...fontVars.map((v) => {
      const s = el("select", "vx-sel", { "aria-label": v.name.slice(2), "data-var": v.name });
      s.append(...fontList(v.value).map(([x, n]) => el("option", "", { value: x }, n)));
      s.value = v.value;
      s.addEventListener("change", () => act.setVars([{ v, value: s.value }]));
      return el("div", "vx-f vx-wide", {}, el("span", "vx-l", {}, v.name.slice(2).replace(/^font-/, "").replace(/-/g,
        " ")), s);
    })));
    if (radius.length || space.length) out.push(part(t("Khoảng cách"),
      ...(radius.length ? [factor(t("Bo góc"), radius, 0, 2.5)] : []),
      ...(space.length ? [factor(t("Độ thoáng"), space, 0.5, 1.75)] : [])));
    if (!out.length) out.push(el("div", "vx-empty", {},
      el("p", "", {}, t("Dự án chưa có biến màu và chữ chung, nên chưa đổi được cả bộ ở đây.")),
      btn("vx-btn", `<span>${t("Gom thành biến")}</span>`, t("Gom thành biến"), act.askVars)));
    themeB.replaceChildren(...out);
  };

  const drawTexts = (p: Pick) => {
    const list = p.texts.length || p.of < 0 ? p.texts : [];
    // Đang gõ trong ô thì không dựng lại, con trỏ sẽ mất chỗ.
    const had = [...texts.querySelectorAll("textarea")];
    if (had.length === list.length && had.includes(document.activeElement as HTMLTextAreaElement)) return;
    texts.replaceChildren(...list.map((v, i) => {
      const x = el("textarea", "vx-txt", { rows: "1", "aria-label": t("Nội dung"), "data-text": String(i) });
      x.value = v;
      let was = v;
      const save = () => {
        const now = x.value.replace(/\s+/g, " ").trim();
        if (now === was || !now) { if (!now) { x.value = was; act.typing(i, was); } return; }
        was = now; act.text(i, now);
      };
      x.addEventListener("input", () => { grow(x); act.typing(i, x.value); });
      x.addEventListener("change", save);
      x.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); save(); }
      });
      return x;
    }));
    for (const x of texts.querySelectorAll("textarea")) grow(x);
  };
  tabs("el");
  drawTheme();
  return {
    show(p) {
      const same = pick && p && pick.at === p.at && pick.path.join() === p.path.join();
      pick = p;
      tabs(p ? at : at === "theme" ? "theme" : "el");
      if (!p) return;
      // Từ ngoài vào trong; phần tử đang chọn đứng cuối.
      const up = p.up.filter((u) => u.tag !== "body" && u.tag !== "html").slice(0, 4).reverse();
      const name = (n: { tag: string; id: string; cls: string[] }) => n.tag + (n.cls[0] && n.cls[0].length < 24
        ? `.${n.cls[0]}` : "");
      crumbs.replaceChildren(...up.flatMap((u, i) => {
        const b = el("button", "", { type: "button", title: name(u) }, name(u));
        b.addEventListener("click", () => act.up(up.length - i));
        const s = el("i"); s.innerHTML = ui.icon("chevron", 10);
        return [b, s];
      }), el("b", "", {}, name(p)));
      // Nhiều lớp quá thì cuộn tới cuối: phần đang chọn phải luôn đọc được.
      crumbs.scrollLeft = crumbs.scrollWidth;
      if (!same) { scope.hidden = true; body.scrollTop = 0; note.hidden = note.dataset.k !== "ask"; }
      gText.hidden = !p.texts.length;
      gImg.hidden = p.tag !== "img"; gLink.hidden = p.tag !== "a";
      src.set(p.attrs.src ?? ""); alt.set(p.attrs.alt ?? ""); href.set(p.attrs.href ?? "");
      gType.hidden = p.tag === "img" || p.tag === "hr" || p.tag === "video";
      gap.node.hidden = !/flex|grid/.test(p.css.display ?? "");
      prevB.toggleAttribute("disabled", p.nth <= 0); nextB.toggleAttribute("disabled", p.nth >= p.of - 1);
      core.textContent = `${Math.round(p.rect.w)} × ${Math.round(p.rect.h)}`;
      drawTexts(p);
      for (const f of fields) f.set(p);
    },
    shared(s) {
      scope.hidden = !s;
      if (!s) return;
      const one = btn("", "", t("Chỉ phần này"), () => mark(false));
      const all = btn("", "", t("Mọi {name} ({n})").replace("{name}", s.name).replace("{n}", String(s.n)),
        () => mark(true));
      one.textContent = one.title; all.textContent = all.title;
      const mark = (v: boolean) => {
        one.setAttribute("aria-pressed", String(!v)); all.setAttribute("aria-pressed", String(v));
        act.scope(v);
      };
      scope.replaceChildren(one, all);
      one.setAttribute("aria-pressed", "true"); all.setAttribute("aria-pressed", "false");
    },
    look(l) { look = l; drawTheme(); if (pick) for (const f of fields) f.set(pick); },
    note(kind, text, via) {
      note.dataset.k = kind; note.hidden = !text;
      note.replaceChildren(el("span", "", {}, text));
      if (via && text) {
        const where = `${via.path.split("/").pop()}:${via.line}${via.name && via.how !== "attr" ? ` · ${via.name}`
          : ""}`;
        const b = ui.open ? el("button", "", { type: "button", title: t("Mở tệp") }, where) : el("em", "", {}, where);
        if (ui.open) b.addEventListener("click", () => ui.open!(via.path, via.line));
        note.append(b);
      }
    },
    destroy() { root.remove(); },
  };
}
