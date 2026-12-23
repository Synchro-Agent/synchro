// Bộ mảnh giao diện cho các trang cục bộ của mcpcu (khung Màn hình, viền điều khiển). Cùng tên biến màu, bán kính,
// cỡ chữ với web (globals.css, synchro-ds.css, tokens.css); giá
// trị dự phòng nằm trong lớp CSS thấp nhất nên token thật của bộ thành phần cục bộ luôn thắng khi có.
import { NAMES, PH } from "../../../../ui/phosphor-data";
import { VI2EN } from "../../i18n/mcpcu";


export function lang(): "vi" | "en" {
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "vi" || q === "en") return q;
  const fromApp = window.synchroLocal?.lang?.();
  if (fromApp) return fromApp;
  return navigator.language.toLowerCase().startsWith("vi") ? "vi" : "en";
}

/** Chuỗi gốc tiếng Việt → ngôn ngữ đang dùng, có chèn {biến}. */
export function t(s: string, vars?: Record<string, string | number>): string {
  let out = lang() === "en" ? (VI2EN[s] ?? s) : s;
  for (const [k, v] of Object.entries(vars ?? {})) out = out.split(`{${k}}`).join(String(v));
  return out;
}

export function invoke<T = unknown>(channel: string, payload?: unknown): Promise<T> {
  const b = window.synchroLocal;
  if (!b) return Promise.reject(new Error("Trang này chỉ chạy trong Synchro Desktop"));
  return b.invoke(channel, payload) as Promise<T>;
}

export function on(channel: string, cb: (payload: unknown) => void): () => void {
  return window.synchroLocal?.on(channel, cb) ?? (() => undefined);
}

type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;
type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Child[]) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === "function") n.addEventListener(k.replace(/^on/, "").toLowerCase(), v);
    else if (v === true) n.setAttribute(k, "");
    else n.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) n.append(c);
  return n;
}

/** Thay toàn bộ con của một phần tử; bỏ qua null / false như el(). */
export function fill(n: HTMLElement, ...kids: Child[]): void {
  n.replaceChildren();
  for (const c of kids) if (c !== null && c !== undefined && c !== false) n.append(c);
}

const SVG = "http://www.w3.org/2000/svg";

export function icon(name: keyof typeof NAMES, size = 16): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 256 256");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  for (const [tag, a] of PH[NAMES[name]] ?? []) {
    const node = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(a)) node.setAttribute(k, v);
    svg.append(node);
  }
  return svg;
}

type ButtonOpts = { kind?: "primary" | "ghost" | "danger"; icon?: keyof typeof NAMES };

export function button(label: string, onClick: () => void, o: ButtonOpts = {}) {
  return el(
    "button",
    { class: `k-btn ${o.kind ?? "ghost"}`, type: "button", onclick: onClick },
    o.icon ? icon(o.icon) : null,
    el("span", {}, label),
  );
}

export function toggle(on: boolean, label: string, onChange: (v: boolean) => void) {
  const input = el("input", { type: "checkbox", role: "switch", "aria-label": label }) as HTMLInputElement;
  input.checked = on;
  input.addEventListener("change", () => onChange(input.checked));
  return el("label", { class: "k-switch" }, input, el("span", { class: "k-track", "aria-hidden": "true" }));
}

export function badge(text: string, tone: "ok" | "warn" | "bad" | "muted" = "muted") {
  return el("span", { class: `k-badge ${tone}` }, text);
}

let toastTimer: number | undefined;
export function toast(text: string, tone: "ok" | "bad" = "ok") {
  document.querySelector(".k-toast")?.remove();
  const n = el("div", { class: `k-toast ${tone}`, role: "status" }, text);
  document.body.append(n);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => n.remove(), 4000);
}

/** Bọc lời gọi từ nút: lỗi hiện thành thông báo thay vì im lặng. */
export async function guard<T>(p: Promise<T>): Promise<T | undefined> {
  try {
    return await p;
  } catch (e) {
    toast((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ""), "bad");
    return undefined;
  }
}

const CSS = `
@layer mcpcu-base, mcpcu;
@layer mcpcu-base {
  :root, [data-theme="light"] {
    --bg: #EDEDED; --card: #F7F7F7; --border: #E5E5E5; --border-strong: #D6D6D6; --hover: #EBEBEB;
    --text: #111111; --text-2: #4A4A4A; --text-3: #6B6B6B; --input: #FAFAFA;
    --btn-dark: #111111; --btn-dark-text: #EDEDED; --toggle-on: #111111;
    --ds-plate: #F7F7F7; --ds-line: #E3E3E3; --ds-ok: #2A7048; --ds-warn: #8F5208; --ds-bad: #B8412F;
    --shadow: 0 4px 24px rgba(0,0,0,.08), 0 0 0 .5px rgba(0,0,0,.09);
    --font-sans: "Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", sans-serif;
    --font-mono: ui-monospace, SFMono-Regular, Menlo, monospace;
    --fs-1: 12px; --fs-2: 13px; --fs-3: 14px; --fs-4: 16px; --fs-5: 20px;
    --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-5: 20px; --space-6: 24px;
    --r-key: 5px; --r-plate: 12px; --r-card: 16px; --r-pill: 999px;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #111111; --card: #1C1C1C; --border: #2B2B2B; --border-strong: #363636; --hover: #212121;
      --text: #EDEDED; --text-2: #BBBBBB; --text-3: #8F8F8F; --input: #1B1B1B;
      --btn-dark: #EDEDED; --btn-dark-text: #111111; --toggle-on: #EDEDED;
      --ds-plate: #1B1B1B; --ds-line: #2B2B2B; --ds-ok: #6FBF8E; --ds-warn: #E0A256; --ds-bad: #F08472;
      --shadow: 0 4px 24px rgba(0,0,0,.5), 0 0 0 .5px rgba(255,255,255,.09);
    }
  }
  [data-theme="dark"] {
    --bg: #111111; --card: #1C1C1C; --border: #2B2B2B; --border-strong: #363636; --hover: #212121;
    --text: #EDEDED; --text-2: #BBBBBB; --text-3: #8F8F8F; --input: #1B1B1B;
    --btn-dark: #EDEDED; --btn-dark-text: #111111; --toggle-on: #EDEDED;
    --ds-plate: #1B1B1B; --ds-line: #2B2B2B; --ds-ok: #6FBF8E; --ds-warn: #E0A256; --ds-bad: #F08472;
    --shadow: 0 4px 24px rgba(0,0,0,.5), 0 0 0 .5px rgba(255,255,255,.09);
  }
}
@layer mcpcu {
  * { box-sizing: border-box; }
  html, body { margin: 0; background: var(--bg); color: var(--text); font: 400 var(--fs-3)/1.5 var(--font-sans);
    -webkit-font-smoothing: antialiased; }
  html:has(body.transparent), body.transparent { background: transparent; }
  main { max-width: 760px; margin: 0 auto; padding: var(--space-6) var(--space-5); }
  h1 { font-size: var(--fs-5); font-weight: 560; margin: 0 0 var(--space-1); letter-spacing: -.01em; }
  h2 { font-size: var(--fs-3); font-weight: 560; margin: var(--space-6) 0 var(--space-2); }
  p.lead { color: var(--text-2); margin: 0 0 var(--space-5); }
  .muted { color: var(--text-3); font-size: var(--fs-2); }
  .k-card { background: var(--ds-plate); border: 1px solid var(--ds-line); border-radius: var(--r-card);
    padding: var(--space-4); margin-bottom: var(--space-3); }
  .k-row { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
  .k-row .grow { flex: 1 1 240px; min-width: 0; }
  ul.k-list .grow { flex: 1 1 200px; min-width: 0; }
  ul.k-list li.k-pair { display: grid; grid-template-columns: 140px 1fr; align-items: baseline; }
  .k-title { font-weight: 540; overflow-wrap: anywhere; }
  .k-actions { display: flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-3); }
  .k-btn { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 14px;
    border-radius: var(--r-pill);
    border: 1px solid var(--border-strong); background: transparent; color: var(--text); font: inherit;
    font-size: var(--fs-2); font-weight: 460; cursor: pointer; }
  .k-btn:hover { background: var(--hover); }
  .k-btn:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible {
    outline: 2px solid var(--text); outline-offset: 2px; }
  .k-btn.primary { background: var(--btn-dark); color: var(--btn-dark-text); border-color: transparent; }
  .k-btn.primary:hover { opacity: .9; }
  .k-btn.danger { color: var(--ds-bad); }
  .k-btn[disabled] { opacity: .5; cursor: default; }
  .k-badge { display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: var(--r-pill);
    font-size: var(--fs-1); font-weight: 480; background: var(--hover); color: var(--text-2); white-space: nowrap; }
  .k-badge.ok { color: var(--ds-ok); } .k-badge.warn { color: var(--ds-warn); } .k-badge.bad { color: var(--ds-bad); }
  .k-switch { position: relative; display: inline-flex; width: 36px; height: 22px; flex: none; cursor: pointer; }
  .k-switch input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
  .k-track { width: 100%; height: 100%; border-radius: var(--r-pill); background: var(--border-strong);
    transition: background .15s; }
  .k-track::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%;
    background: var(--card); box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: transform .15s; }
  .k-switch input:checked + .k-track { background: var(--toggle-on); }
  .k-switch input:checked + .k-track::after { transform: translateX(14px); background: var(--bg); }
  .k-switch input:focus-visible + .k-track { outline: 2px solid var(--text); outline-offset: 2px; }
  label.k-field, div.k-field { display: grid; gap: 4px; margin-bottom: var(--space-3); font-size: var(--fs-2);
    color: var(--text-2); }
  input[type=text], input[type=password], input[type=number], textarea, select { font: inherit; color: var(--text);
    background: var(--input); border: 1px solid var(--border-strong); border-radius: var(--r-plate); padding: 8px 10px;
    width: 100%; }
  textarea { min-height: 72px; resize: vertical; font-family: var(--font-mono); font-size: var(--fs-2); }
  pre.k-log { background: var(--input); border: 1px solid var(--ds-line); border-radius: var(--r-plate); padding: 10px;
    font: var(--fs-1)/1.5 var(--font-mono); max-height: 240px; overflow: auto; white-space: pre-wrap; margin: 8px 0 0; }
  .k-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--text-3); flex: none; }
  .k-dot.ok { background: var(--ds-ok); }
  .k-dot.warn { background: var(--ds-warn); }
  .k-dot.bad { background: var(--ds-bad); }
  .k-toast { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%);
    max-width: min(560px, calc(100vw - 32px));
    background: var(--btn-dark); color: var(--btn-dark-text); padding: 10px 16px; border-radius: var(--r-plate);
    box-shadow: var(--shadow); font-size: var(--fs-2); z-index: 1100; }
  .k-toast.bad { background: var(--ds-bad); color: #fff; }
  .k-empty { color: var(--text-3); text-align: center; padding: var(--space-6) var(--space-4);
    border: 1px dashed var(--ds-line); display: grid; justify-items: center; gap: 8px;
    border-radius: var(--r-card); }
  ul.k-list { list-style: none; margin: 0; padding: 0; }
  ul.k-list li { display: flex; align-items: center; gap: var(--space-2); padding: 6px 0;
    border-top: 1px solid var(--ds-line); flex-wrap: wrap;
    font-size: var(--fs-2); }
  ul.k-list li:first-child { border-top: 0; }
  code, .mono { font-family: var(--font-mono); font-size: var(--fs-1); overflow-wrap: anywhere; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  @media (max-width: 480px) { main { padding: var(--space-4); } }
}`;

export function mount(title: string): HTMLElement {
  document.title = title;
  const born = lang();
  document.documentElement.lang = born;
  // Trang dịch chữ một lần lúc vẽ: đổi ngôn ngữ thì tải lại với ngôn ngữ mới.
  window.synchroLocal?.on("shell:look", (l) => {
    if ((l === "vi" || l === "en") && l !== born) location.search = `?lang=${l}`;
  });
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  const root = el("main", { id: "root" });
  document.body.append(root);
  return root;
}
