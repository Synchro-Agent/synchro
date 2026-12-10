"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của không gian Runo với Obsidian Prism, xem ui/codespace/README.md)
// Nạp giao diện Obsidian Prism cho không gian Code (/code). Các tệp của Prism nằm nguyên vẹn trong
// public/code-space/prism/ (GPL-3.0-only, xem NOTICE và public/code-space/README.md): ở đây chỉ nạp chúng theo đúng thứ
// tự Prism cần, đưa cấu hình vào và nối các kênh Prism hỏi trang chủ (cài đặt của Prism Dock, nội dung diff). Không
// sửa, không ghép lại tệp nào của Prism.
import { gitOp } from "../wsclient";
import { ls } from "../userscope";

const BASE = "/code-space/prism/";
// Thứ tự lõi giống thứ tự Prism tự nạp (các mô-đun phụ trước, ui-runtime.js cuối cùng).
const RUNTIME = [
  "src/runtime/dom-bus.js", "src/runtime/reduced-motion-guard.js", "src/runtime/font-customizer.js",
  "src/runtime/titlebar-overlay.js", "src/runtime/holiday-snow-enhancer.js", "src/runtime/ripple-worker.js",
  "src/runtime/strict-input-focus.js", "src/runtime/battery-power-guard.js", "i18n-core.js", "i18n-locales.js",
  "animated-icons.js", "motion-engine.js", "ripple-core.js", "conv-aura.js", "smooth-caret.js", "home-ripple-host.js",
  "model-glyph-crystal.js", "stream-choreography.js", "prism-rim-canvas.js",
  // Bộ làm đẹp khung làm việc (thanh bên, cuộn giữa) phải có sẵn trước khi ui-runtime.js tự gắn nó.
  "src/runtime/host-style-index.js", "src/runtime/sidebar-motion.js", "src/runtime/middle-autoscroll.js",
  "host-workbench-enhancer.js", "vendor/inline-diff/inline-diff-client.js", "ui-runtime.js",
];
const DOCK_CSS = ["dock-tokens.css", "dock-layout.css", "dock-components.css"].map((f) => "vendor/prism-dock/" + f);
const DOCK_JS = [
  ...["dock-i18n-cjk", "dock-i18n-latin", "dock-i18n-v2-cjk", "dock-i18n-v2-latin", "dock-bridges", "dock-store",
    "dock-ui-kit", "dock-tab-appearance", "dock-tab-wallpaper-optics", "dock-tab-wallpaper", "dock-tab-workspace",
    "dock-tab-mascot", "dock-tab-ai-profiles", "dock-tab-ai", "dock-tab-system-modules", "dock-tab-system-about",
    "dock-tab-system"].map((f) => `vendor/prism-dock/${f}.js`),
  "src/runtime/theme-toggle.js", "vendor/prism-dock/dock-host-trigger.js", "vendor/prism-dock/dock-shell.js",
];

/** Bốn giao diện của Prism: hai nền tối (palette) và hai nền sáng (lightPreset). */
export type PrismTheme = "obsidian" | "warm" | "crystal" | "alabaster";
export const THEMES: { k: PrismTheme; label: string; dark: boolean }[] = [
  { k: "obsidian", label: "Obsidian Dark", dark: true },
  { k: "warm", label: "Warm Charcoal", dark: true },
  { k: "crystal", label: "Daylight Crystal", dark: false },
  { k: "alabaster", label: "Warm Alabaster", dark: false },
];
export function themeCfg(t: PrismTheme): Record<string, string> {
  if (t === "crystal" || t === "alabaster") return { themeOverride: "light", lightPreset: t };
  return { themeOverride: "dark", palette: t };
}

// Cấu hình mặc định: tắt các phần Prism cần ứng dụng gốc mới chạy được (thanh nỗ lực, bảng chọn model định kỳ, thanh
// bên studio, dịch giao diện ứng dụng gốc) và linh vật. Ngôn ngữ của Prism là tiếng Anh vì Prism chưa có tiếng Việt.
const DEFAULTS: Record<string, unknown> = {
  language: "en", palette: "obsidian", themeOverride: "dark", lightPreset: "crystal", motionLevel: "ultra",
  performanceMode: "balanced", homeLayout: "studio", telemetryModule: "off", effortSliderModule: "off",
  periodicModelPicker: "off", mascot: "off", omniModule: "off", sidebarStudio: "off", hostLocalization: "off",
  accentTone: "follow", cornerStyle: "balanced", hiddenDockTabs: "wallpaper,mascot,ai",
};
// Cài đặt Prism Dock lưu trong vùng dữ liệu của tài khoản. Không giữ khóa, mật khẩu hay proxy: Synchro không dùng
// chúng.
const KEY = "codePrism";
const SECRET = /key|token|secret|password|proxy/i;
type Cfg = Record<string, unknown>;
let cfg: Cfg | null = null;
function config(): Cfg {
  if (cfg) return cfg;
  let saved: Cfg = {};
  try { saved = JSON.parse(ls.get(KEY) ?? "{}") as Cfg; }
  catch (e) { console.warn("[code-space] cài đặt Prism hỏng, dùng mặc định", e); }
  cfg = { ...DEFAULTS, ...saved };
  return cfg;
}
function patch(p: Cfg) {
  const clean = Object.fromEntries(Object.entries(p).filter(([k]) => !SECRET.test(k)));
  cfg = { ...config(), ...clean };
  const keep = Object.fromEntries(Object.entries(cfg).filter(([k, v]) => DEFAULTS[k] !== v));
  ls.set(KEY, JSON.stringify(keep));
  return cfg;
}
export const prismTheme = (): PrismTheme => {
  const c = config();
  if (c.themeOverride === "light") return c.lightPreset === "alabaster" ? "alabaster" : "crystal";
  return c.palette === "warm" ? "warm" : "obsidian";
};

type PrismApi = { sync?: (p?: Cfg) => void; syncAbsorbed?: () => void; destroy?: () => void };
type Win = Window & {
  __agCsUiMain?: (c: Cfg) => void; __agPrism?: PrismApi; __agPrismDockCssText?: string;
  __agPrismDockCall?: (raw: string) => Promise<unknown>;
  __agPrismInlineDiffCall?: (raw: string) => void; __agPrismInlineDiffResolve?: (id: number, r: unknown) => void;
};
const win = () => window as Win;
/** Đổi giao diện ngay (và nhớ lại cho lần mở sau). */
export function setPrismTheme(t: PrismTheme) { win().__agPrism?.sync?.(patch(themeCfg(t))); }
/** Báo Prism vẽ lại phần trang vừa đổi (React vừa thêm lượt, mở bảng chọn…). */
export const prismSync = () => {
  try { win().__agPrism?.sync?.(); } catch (e) { console.warn("[code-space] Prism sync", e); }
};

const script = (src: string) => new Promise<void>((ok, no) => {
  const s = document.createElement("script");
  s.src = BASE + src; s.async = false;
  s.onload = () => ok(); s.onerror = () => no(new Error("Không tải được " + src));
  document.head.appendChild(s);
});
const css = (href: string, id: string) => {
  if (document.getElementById(id)) return;
  const l = document.createElement("link");
  l.rel = "stylesheet"; l.href = href; l.id = id;
  document.head.appendChild(l);
};

// Diff của một tệp cho khung xem diff ngay trong lượt (inline-diff-client.js hỏi qua __agPrismInlineDiffCall).
let diffSid: number | null = null;
export const setDiffSession = (sid: number | null) => { diffSid = sid; };
type Line = { kind: "hunk" | "add" | "del" | "ctx"; ln: string; sign: string; text: string };
function lines(diff: string): Line[] {
  const out: Line[] = [];
  let o = 1, n = 1;
  for (const l of diff.replace(/\r\n/g, "\n").split("\n")) {
    if (/^(diff --git|index |--- |\+\+\+ |\\ No newline)/.test(l)) continue;
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(l);
    if (h) { o = +h[1]; n = +h[2]; out.push({ kind: "hunk", ln: "", sign: "@@", text: l }); continue; }
    if (l.startsWith("+")) out.push({ kind: "add", ln: String(n++), sign: "+", text: l.slice(1) });
    else if (l.startsWith("-")) out.push({ kind: "del", ln: String(o++), sign: "-", text: l.slice(1) });
    else if (out.length) { out.push({ kind: "ctx", ln: String(n++), sign: " ", text: l.slice(1) }); o++; }
  }
  while (out.length && out[out.length - 1].kind === "ctx" && !out[out.length - 1].text) out.pop();
  return out;
}
function diffCall(raw: string) {
  const w = win();
  let q: { id?: number; action?: string; uri?: string } = {};
  try { q = JSON.parse(raw); } catch (e) { console.warn("[code-space] yêu cầu diff hỏng", e); return; }
  const done = (r: unknown) => w.__agPrismInlineDiffResolve?.(q.id ?? 0, r);
  if (q.action !== "readInlineDiff" || !q.uri || diffSid === null) { done({ ok: false, error: "not_found" }); return; }
  gitOp(diffSid, "diff", { path: q.uri })
    .then((r) => {
      const d = lines(String((r as unknown as { diff?: string }).diff ?? ""));
      done(d.length ? { ok: true, mode: "git-diff", lines: d } : { ok: false, error: "not_found" });
    })
    .catch((e: unknown) => {
      console.warn("[code-space] không đọc được diff", e);
      done({ ok: false, error: "not_found" });
    });
}
// Prism Dock đọc / ghi cài đặt qua kênh này. Chỉ có cài đặt giao diện; các việc cần ứng dụng gốc (gói mở rộng, ảnh nền
// động, cấu hình AI riêng) báo không hỗ trợ để Dock tự hiện trạng thái ngoại tuyến.
function dockCall(raw: string): Promise<unknown> {
  let q: { action?: string; payload?: { entries?: Cfg } } = {};
  try { q = JSON.parse(raw); } catch (e) { console.warn("[code-space] yêu cầu Dock hỏng", e); }
  if (q.action === "get-state") return Promise.resolve({ ok: true, config: config() });
  if (q.action === "config-patch") {
    const next = patch(q.payload?.entries ?? {});
    return Promise.resolve({ ok: true, config: next });
  }
  return Promise.resolve({ ok: false, error: "unsupported" });
}

let booted: Promise<void> | null = null;
/** Nạp Prism một lần cho trang. Lỗi tải tệp thì trả về lỗi để trang báo, khung Code vẫn dùng được (chỉ thiếu lớp
 *  áo). */
export function bootPrism(): Promise<void> {
  if (booted) return booted;
  booted = (async () => {
    const w = win();
    w.__agPrismInlineDiffCall = diffCall;
    w.__agPrismDockCall = dockCall;
    // Chữ theo đúng phông và độ đậm của Prism (chủ dự án chọn giữ nguyên). style.css chỉ gọi tên phông, không kèm
    // tệp: fonts.css khai báo đúng các tên đó trỏ vào bản tự lưu trữ, để không trang nào phải gọi máy chủ phông ngoài.
    css("/code-space/fonts/fonts.css", "syn-prism-fonts");
    css(BASE + "style.css", "syn-prism-css");
    for (const f of RUNTIME) await script(f);
    w.__agCsUiMain?.(config());
    const dock = await Promise.all(DOCK_CSS.map((f) => fetch(BASE + f).then((r) => r.text())));
    w.__agPrismDockCssText = dock.join("\n");
    for (const f of DOCK_JS) await script(f);
    prismSync();
  })();
  return booted;
}

/** CSS của Prism Dock (ba tệp gốc, nguyên văn) cho trang Cài đặt của Runo, vẽ trong shadow root như Dock. Prism chưa
 *  nạp xong thì chờ; nạp hỏng thì tự đọc ba tệp để Cài đặt vẫn đúng kiểu của Dock. */
export async function dockCss(): Promise<string> {
  try { await bootPrism(); }
  catch (e) { console.warn("[code-space] Prism chưa nạp được, đọc riêng CSS của Dock", e); }
  const have = win().__agPrismDockCssText;
  if (have) return have;
  const t = await Promise.all(DOCK_CSS.map((f) => fetch(BASE + f).then((r) => r.text())));
  return t.join("\n");
}
