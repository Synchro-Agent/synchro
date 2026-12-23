// Bộ thành phần cục bộ của Synchro Desktop: DOM thuần (không React) cho các view nhỏ, cùng tên biến màu, bán kính, cỡ
// chữ và bộ icon Phosphor với web (ui/phosphor-data.ts). Mọi chuỗi đi qua tr() để có tiếng Việt và tiếng Anh.
import { NAMES, PH, type IconName } from "../../../ui/phosphor-data";
import { setLang, t, type Lang } from "../../src/i18n";
import type { SynchroLocal } from "../../src/preload/localapi";
import type { ShellState } from "../../src/shellstate";

export type { IconName };

type Local = SynchroLocal;

/** Cầu nối tới tiến trình chính (preload cục bộ). Không có khi trang mở ngoài app (xem thử trong trình duyệt). */
export const local: Local = window.synchroLocal ?? {
  invoke: () => Promise.reject(new Error("Không chạy trong Synchro Desktop")),
  on: () => () => {},
  openPort: () => {
    throw new Error("Không chạy trong Synchro Desktop");
  },
  platform: "darwin",
  lang: () => (navigator.language.startsWith("vi") ? "vi" : "en"),
  theme: () => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
};

export const tr = (s: string, vars?: Record<string, string | number>): string => t(s, vars);

type Child = Node | string | number | false | null | undefined;
type Props = {
  class?: string;
  text?: string;
  title?: string;
  role?: string;
  aria?: Record<string, string>;
  data?: Record<string, string>;
  style?: Partial<CSSStyleDeclaration>;
  on?: Partial<{ [K in keyof HTMLElementEventMap]: (e: HTMLElementEventMap[K]) => void }>;
  attrs?: Record<string, string>;
};

/** Tạo phần tử: h("div", { class: "x" }, con…). Chữ đưa vào bằng textContent, không bao giờ innerHTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, p: Props = {},
  ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (p.class) el.className = p.class;
  if (p.text !== undefined) el.textContent = p.text;
  if (p.title) el.title = p.title;
  if (p.role) el.setAttribute("role", p.role);
  for (const [k, v] of Object.entries(p.aria ?? {})) el.setAttribute(`aria-${k}`, v);
  for (const [k, v] of Object.entries(p.data ?? {})) el.dataset[k] = v;
  for (const [k, v] of Object.entries(p.attrs ?? {})) el.setAttribute(k, v);
  if (p.style) Object.assign(el.style, p.style);
  for (const [k, fn] of Object.entries(p.on ?? {})) el.addEventListener(k, fn as EventListener);
  for (const c of kids) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === "object" ? c : String(c));
  }
  return el;
}

const SVG = "http://www.w3.org/2000/svg";

export function icon(name: IconName, size = 16): SVGSVGElement {
  const s = document.createElementNS(SVG, "svg");
  s.setAttribute("viewBox", "0 0 256 256");
  s.setAttribute("width", String(size));
  s.setAttribute("height", String(size));
  s.style.setProperty("--ic", String(size));
  s.setAttribute("aria-hidden", "true");
  s.classList.add("ph");
  for (const [tag, attrs] of PH[NAMES[name]] ?? []) {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    s.append(e);
  }
  return s;
}

type BtnOpts = {
  label: string;
  icon?: IconName;
  kind?: "primary" | "ghost" | "danger" | "plain";
  small?: boolean;
  onClick?: () => void;
};

export function button(o: BtnOpts): HTMLButtonElement {
  const cls = ["k-btn", o.kind ?? "plain", o.small ? "sm" : ""].filter(Boolean).join(" ");
  return h("button", { class: cls, attrs: { type: "button" }, on: { click: () => o.onClick?.() } },
    o.icon ? icon(o.icon, 16) : null, h("span", { text: tr(o.label) }));
}

type IconBtnOpts = { icon: IconName; label: string; on?: boolean; badge?: number; onClick?: () => void };

export function iconButton(o: IconBtnOpts): HTMLButtonElement {
  const b = h("button", {
    class: `k-icon-btn${o.on ? " on" : ""}`,
    title: tr(o.label),
    aria: { label: tr(o.label), pressed: o.on ? "true" : "false" },
    attrs: { type: "button" },
    on: { click: () => o.onClick?.() },
  }, icon(o.icon, 16));
  if (o.badge) b.append(h("span", { class: "k-dot-badge", text: String(o.badge) }));
  return b;
}

export function toggle(o: { checked: boolean; label: string; onChange: (v: boolean) => void }): HTMLButtonElement {
  const b = h("button", {
    class: `k-switch${o.checked ? " on" : ""}`,
    role: "switch",
    aria: { checked: String(o.checked), label: tr(o.label) },
    attrs: { type: "button" },
  });
  b.addEventListener("click", () => {
    const v = b.getAttribute("aria-checked") !== "true";
    b.setAttribute("aria-checked", String(v));
    b.classList.toggle("on", v);
    o.onChange(v);
  });
  return b;
}

export function badge(text: string, tone: "plain" | "ok" | "warn" | "bad" = "plain"): HTMLSpanElement {
  return h("span", { class: `k-badge ${tone}`, text: tr(text) });
}

export function card(...kids: Child[]): HTMLDivElement {
  return h("div", { class: "k-card" }, ...kids);
}

/** Bộ chọn dạng nút liền nhau (giao diện Sáng / Tối / Theo hệ thống…). */
export function segmented<T extends string>(o: { value: T; options: [T,
  string][]; label: string; onChange: (v: T) => void }): HTMLDivElement {
  const wrap = h("div", { class: "k-seg", role: "radiogroup", aria: { label: tr(o.label) } });
  const draw = (cur: T) => {
    wrap.replaceChildren(...o.options.map(([v, l]) => h("button", {
      class: v === cur ? "on" : "",
      role: "radio",
      aria: { checked: String(v === cur) },
      attrs: { type: "button" },
      text: tr(l),
      on: {
        click: () => {
          draw(v);
          o.onChange(v);
        },
      },
    })));
  };
  draw(o.value);
  return wrap;
}

/** Hàng cài đặt: nhãn + mô tả bên trái, điều khiển bên phải. */
export function row(label: string, desc: string | null, control: Node): HTMLDivElement {
  return h("div", { class: "k-row" },
    h("div", { class: "k-row-t" }, h("div", { class: "k-row-l", text: tr(label) }), desc ? h("div",
      { class: "k-row-d", text: tr(desc) }) : null),
    h("div", { class: "k-row-c" }, control));
}

let toastT: number | undefined;
export function toast(text: string, tone: "plain" | "bad" = "plain"): void {
  let el = document.querySelector<HTMLDivElement>(".k-toast");
  if (!el) {
    el = h("div", { class: "k-toast", role: "status", aria: { live: "polite" } });
    document.body.append(el);
  }
  el.textContent = tr(text);
  el.dataset.tone = tone;
  el.classList.add("show");
  window.clearTimeout(toastT);
  toastT = window.setTimeout(() => el?.classList.remove("show"), 2600);
}

/**
 * Giao diện sáng / tối: theo trạng thái tiến trình chính gửi (nativeTheme đã theo lựa chọn của người dùng); trước khi
 * có trạng thái thì theo prefers-color-scheme để lần vẽ đầu không nháy sai màu.
 */
let themeFromState = false;
function watchTheme(): void {
  const mq = matchMedia("(prefers-color-scheme: dark)");
  const apply = () => {
    if (!themeFromState) document.documentElement.dataset.theme = mq.matches ? "dark" : "light";
  };
  apply();
  mq.addEventListener("change", apply);
}

/**
 * Khởi động một view của shell: theme, ngôn ngữ, và vẽ lại mỗi khi trạng thái đổi. render nhận trạng thái mới nhất;
 * ngôn ngữ đổi thì vẽ lại toàn bộ (chuỗi đã dịch nằm trong DOM).
 */
export function boot(render: (s: ShellState) => void): void {
  watchTheme();
  let last: ShellState | null = null;
  const apply = (s: ShellState) => {
    last = s;
    themeFromState = true;
    document.documentElement.dataset.theme = s.dark ? "dark" : "light";
    setLang(s.lang);
    document.documentElement.lang = s.lang;
    render(s);
  };
  local.on("shell:state", (s) => apply(s as ShellState));
  local.invoke("shell:state").then((s) => apply(s as ShellState)).catch((e: unknown) => {
    console.error("[kit] không lấy được trạng thái:", e);
    if (!last) render(fallbackState());
  });
}

export function fallbackState(): ShellState {
  return {
    lang: (navigator.language.startsWith("vi") ? "vi" : "en") as Lang,
    dark: matchMedia("(prefers-color-scheme: dark)").matches,
    phase: "signed-out",
    server: "",
    testServer: false,
    panels: [],
    panel: null,
    hotkeys: { quick: "Alt+Space", pause: "Alt+Command+P", quickOk: true, pauseOk: true },
  };
}

/** Phím tắt kiểu Electron ("Alt+Command+P") sang ký hiệu macOS ("⌥⌘P"). */
export function keyLabel(accel: string): string {
  const map: Record<string, string> = {
    Command: "⌘", Cmd: "⌘", CommandOrControl: "⌘", CmdOrCtrl: "⌘", Control: "⌃", Ctrl: "⌃",
    Alt: "⌥", Option: "⌥", Shift: "⇧", Space: "Space", Escape: "Esc",
  };
  return accel.split("+").map((k) => map[k] ?? k.toUpperCase()).join("");
}

/** Mở MessagePort tới tiến trình chính qua preload (xem openPort trong preload cục bộ). */
export function openPort(channel: string, payload?: unknown): Promise<MessagePort> {
  return new Promise((resolve, reject) => {
    let token = "";
    const onMsg = (e: MessageEvent) => {
      if (e.source !== window || !e.data || e.data.synchroPort !== token || !e.ports[0]) return;
      window.removeEventListener("message", onMsg);
      resolve(e.ports[0]);
    };
    window.addEventListener("message", onMsg);
    try {
      token = local.openPort(channel, payload);
    } catch (e) {
      window.removeEventListener("message", onMsg);
      reject(e);
    }
  });
}
