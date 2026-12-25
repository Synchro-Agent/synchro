// Tùy chọn của app (Cài đặt → Chung): lưu ở userData/prefs.json. Tệp do người dùng sửa tay được, nên mọi giá trị đọc
// vào đều được kiểm lại; giá trị hỏng thì về mặc định thay vì làm app không mở được.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Theme = "system" | "light" | "dark";
export type Prefs = {
  lang: "vi" | "en" | null;
  theme: Theme;
  openAtLogin: boolean;
  hideDock: boolean;
  hotkeys: { quick: string; pause: string };
  panelWidth: number;
  // Bề ngang riêng của khung nào có khai (PanelSpec.width), theo mã khung.
  panelWidths: Record<string, number>;
  // Máy chủ tự chọn (dev, thử nghiệm). null: máy chủ mặc định.
  server: string | null;
  // Dấu xác nhận máy chủ tự chọn: origin mã hóa bằng khóa Keychain của chính app (safeStorage). Bản đóng gói chỉ dùng
  // server khi dấu khớp, nên lệnh ghi thẳng vào prefs.json không lặng lẽ đưa app sang máy chủ khác.
  serverSeal: string | null;
  channel: "stable" | "beta";
  welcomeDone: boolean;
  // Thư mục chọn gần đây: chỉ để mở hộp chọn đúng chỗ, không cấp quyền (quyền chỉ sinh từ hộp chọn).
  recentFolders: string[];
  window: { width: number; height: number; x?: number; y?: number } | null;
};

export const PANEL_MIN = 320;
export const PANEL_MAX = 900;
const MOD = "(?:Command|Cmd|Control|Ctrl|CommandOrControl|CmdOrCtrl|Alt|Option|Shift|Super|Meta)";
const HOTKEY_RE = new RegExp(`^(?:${MOD}\\+){0,4}[\\w=,./;'[\\]\\\\\`-]{1,12}$`);

export const DEFAULT_PREFS: Prefs = {
  lang: null,
  theme: "system",
  openAtLogin: false,
  hideDock: false,
  hotkeys: { quick: "Alt+Space", pause: "Alt+Command+P" },
  panelWidth: 440,
  panelWidths: {},
  server: null,
  serverSeal: null,
  channel: "stable",
  welcomeDone: false,
  recentFolders: [],
  window: null,
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : undefined;

export function validHotkey(s: unknown): s is string {
  return typeof s === "string" && HOTKEY_RE.test(s);
}

/** Đọc tùy chọn từ dữ liệu bất kỳ (JSON đã parse); trường nào sai kiểu thì lấy mặc định của trường đó. */
export function parsePrefs(raw: unknown): Prefs {
  const d = DEFAULT_PREFS;
  if (!isObj(raw)) return { ...d, hotkeys: { ...d.hotkeys }, recentFolders: [] };
  const hk = isObj(raw.hotkeys) ? raw.hotkeys : {};
  const win = isObj(raw.window) ? raw.window : null;
  const width = win ? num(win.width, 760, 10000) : undefined;
  const height = win ? num(win.height, 520, 10000) : undefined;
  return {
    lang: raw.lang === "vi" || raw.lang === "en" ? raw.lang : null,
    theme: raw.theme === "light" || raw.theme === "dark" ? raw.theme : "system",
    openAtLogin: raw.openAtLogin === true,
    hideDock: raw.hideDock === true,
    hotkeys: {
      quick: validHotkey(hk.quick) ? hk.quick : d.hotkeys.quick,
      pause: validHotkey(hk.pause) ? hk.pause : d.hotkeys.pause,
    },
    panelWidth: num(raw.panelWidth, PANEL_MIN, PANEL_MAX) ?? d.panelWidth,
    panelWidths: Object.fromEntries(Object.entries(isObj(raw.panelWidths) ? raw.panelWidths : {}).slice(0, 20)
      .flatMap(([k, v]) => {
        const w = num(v, PANEL_MIN, PANEL_MAX);
        return w ? [[k, w]] : [];
      })),
    server: typeof raw.server === "string" && raw.server.length <= 200 ? raw.server : null,
    serverSeal: typeof raw.serverSeal === "string" && /^[A-Za-z0-9+/=]{1,1024}$/.test(raw.serverSeal)
      ? raw.serverSeal : null,
    channel: raw.channel === "beta" ? "beta" : "stable",
    welcomeDone: raw.welcomeDone === true,
    recentFolders: Array.isArray(raw.recentFolders)
      ? raw.recentFolders.filter((p): p is string => typeof p === "string" && p.startsWith("/")
        && p.length < 1024).slice(0, 8)
      : [],
    window: width && height
      ? { width, height, x: num(win?.x, -20000, 20000), y: num(win?.y, -20000, 20000) }
      : null,
  };
}

export class PrefStore {
  private cur: Prefs;
  private subs = new Set<(p: Prefs, prev: Prefs) => void>();

  constructor(private dir: string) {
    this.cur = parsePrefs(this.read());
  }

  private read(): unknown {
    try {
      return JSON.parse(readFileSync(join(this.dir, "prefs.json"), "utf8"));
    } catch (e) {
      // Lần chạy đầu chưa có tệp là bình thường; tệp hỏng thì báo rồi dùng mặc định.
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.warn("[prefs] prefs.json hỏng, dùng mặc định:", e);
      return null;
    }
  }

  get(): Prefs {
    return this.cur;
  }

  set(patch: Partial<Prefs>): Prefs {
    const prev = this.cur;
    this.cur = parsePrefs({ ...prev, ...patch });
    const file = join(this.dir, "prefs.json");
    // Ghi tệp tạm rồi đổi tên: tắt máy giữa chừng không để lại prefs.json dở dang.
    try {
      writeFileSync(file + ".tmp", JSON.stringify(this.cur, null, 2));
      renameSync(file + ".tmp", file);
    } catch (e) {
      console.error("[prefs] không ghi được prefs.json:", e);
    }
    for (const f of this.subs) f(this.cur, prev);
    return this.cur;
  }

  onChange(f: (p: Prefs, prev: Prefs) => void): () => void {
    this.subs.add(f);
    return () => this.subs.delete(f);
  }
}
