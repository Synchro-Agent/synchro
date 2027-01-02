// Máy và trình duyệt của một lượt Levitate: dùng trình duyệt nào, máy Mac góp công cụ gì khi phiên không mở thư mục,
// và lượt có đang ở Toàn quyền không.
// Toàn quyền đến từ đúng một chỗ cho mỗi nơi. Trong app Mac: chỉ từ máy Mac (manifest máy tự khai, người dùng bật trên
// thẻ trong cửa sổ của app), phần trang gửi lên không tính. Trên web, điện thoại: từ menu quyền của phiên, chỉ gồm
// Chrome và connector của người dùng, không bao giờ tới máy Mac. Việc không có người theo dõi: không bao giờ.
import "server-only";
import type { Lane } from "../shared/surface";
import type { AgentEvent, ExtraTool } from "./agentcore";
import type { Gate } from "./agentgate";
import { codeTainted } from "./agentpowers";
import type { Ask, Perm } from "./approvals";
import type { UserRow } from "./authstore";
import { getPrefs, isPermMode, type PermMode } from "./codestore";
import { chromeReady, surfacePrefs } from "./browserext";
import { browserTargetOf, isBrowserTool, type BrowserCtx, type BrowserTarget } from "./browsertools";
import { browserDefault, capsState } from "./caps";
import { macTools, type MacTarget } from "./desktop/codeturn";

/**
 * Chế độ quyền thật của lượt. mac: máy Mac của lượt này (chỉ có khi máy đang nối). Từ app Mac, "full" trong phần gửi
 * lên bị bỏ qua: chỉ lời của máy Mac tính. Tắt "cho phép chế độ Tự động" thì công cụ ở đám mây hạ xuống Tự sửa tệp.
 */
export function effectivePerm(
  uid: string, p: unknown, at: { surface: Lane; mac?: Pick<MacTarget, "desk"> | null },
): { mode: PermMode; allow: string[] } {
  const prefs = getPrefs(uid);
  const o = (p && typeof p === "object" ? p : {}) as { mode?: unknown; allow?: unknown };
  let mode: PermMode = isPermMode(o.mode) ? o.mode : prefs.permMode;
  if (at.surface === "desktop") mode = at.mac?.desk.full ? "full" : mode === "full" ? "auto" : mode;
  if ((mode === "auto" || mode === "full") && !prefs.allowBypass) mode = "edits";
  const allow = (Array.isArray(o.allow) ? o.allow : [])
    .filter((x): x is string => typeof x === "string" && x.length < 200).slice(0, 100);
  return { mode, allow };
}

export type MachineAsk = "connector-write" | "send" | "destroy" | "git" | "chrome";
/** Phiên đã đọc nội dung ngoài: việc loại này có phải hỏi lại không. Gửi đi và xóa thì hỏi ở mọi chế độ. */
export const asksAfterReading = (full: boolean, kind: MachineAsk) => !full || kind === "send" || kind === "destroy";

// Chỉ xem, không đổi gì trên trang và không gửi gì đi.
const LOOK = new Set(["browser_read", "browser_text", "browser_find", "browser_screenshot", "browser_scroll",
  "browser_wait", "browser_console", "browser_hover"]);
const looks = (name: string, input: Record<string, unknown>) =>
  LOOK.has(name) || (name === "browser_tabs" && ["list", "switch"].includes(String(input.op ?? "list")));

const CHROME_FIRST = "- Trình duyệt của lượt này là Chrome của người dùng (browser=\"user\"), có sẵn tài khoản họ đã"
  + " đăng nhập; bỏ trống tham số browser là dùng Chrome. Trang dev của workspace (http://localhost:…) thì mở bằng"
  + " browser=\"synchro\": Chrome của họ không thấy được workspace.";
const CLOUD_FIRST = "- Trình duyệt của lượt này là trình duyệt của Synchro trên đám mây (browser=\"synchro\"). Việc cần"
  + " tài khoản người dùng đã đăng nhập thì dùng Chrome của họ: browser=\"user\".";
const CLOUD_ONLY = "- Trình duyệt browser_* là trình duyệt của Synchro trên đám mây.";
const NO_LOCAL = " Nó không mở được localhost của máy Mac.";

export function machineFor(o: {
  user: UserRow; sid: string | number; surface: Lane; mac?: MacTarget | null; perm: Perm;
  /** Có người đang theo dõi lượt và trả lời được câu hỏi. */
  attended: boolean;
  emit: (e: AgentEvent) => void; signal: AbortSignal;
}) {
  const uid = o.user.id, st = capsState(o.user);
  // Đọc lại mỗi lần: người dùng hạ quyền giữa lượt thì câu hỏi quay lại ngay.
  const full = () => o.attended && o.perm.mode === "full";
  const asks = (kind: MachineAsk) => codeTainted(uid, o.sid) && asksAfterReading(full(), kind);
  // Phiên mở thư mục trên máy: agentturn.ts dùng thẳng macTools thay cho bộ công cụ của workspace.
  const side = o.attended && o.mac && !o.mac.root ? macTools(o.user, o.mac, o.emit, o.signal) : null;
  const pref = o.surface === "task" ? null : surfacePrefs(uid)[o.surface];
  const canChrome = o.attended && st.paired && !!pref && !pref.off;
  let first: BrowserTarget = "synchro";
  return {
    full, asks,
    /** Chrome của người dùng dùng được trong lượt này. */
    chrome: canChrome,
    defs: side?.defs ?? [],
    extra: side?.extra ?? ([] as ExtraTool[]),
    gate: (base: Gate): Gate => (side ? side.gate(base) : base),
    /** Trình duyệt dùng khi model không nói rõ, như ở khung chat; Toàn quyền thì Chrome trước nếu nó đang nối. */
    browser: async (): Promise<Pick<BrowserCtx, "def" | "target" | "synchro" | "user">> => {
      // Việc không ai theo dõi: không tự vào Chrome của người dùng.
      if (!o.attended || !pref) return { def: "synchro", target: "synchro" };
      first = browserDefault(st, pref);
      if (first === "synchro" && full() && canChrome && await chromeReady(uid, true, o.surface)) first = "user";
      return { def: first, synchro: !st.locks.browse, user: st.locks.mine !== "admin" };
    },
    /** Thao tác trên Chrome của người dùng sau khi phiên đã đọc nội dung ngoài: hỏi một lần trong lượt. */
    chromeGate: (name: string, input: Record<string, unknown>, ctx?: BrowserCtx): Omit<Ask, "id"> | null =>
      (isBrowserTool(name) && browserTargetOf(input, ctx) === "user" && !looks(name, input) && asks("chrome") ? {
        kind: "site", tool: "browser", key: "outside:user-chrome", host: "", detail: "",
        title: "Thao tác trong Chrome của bạn, sau khi phiên này đã đọc nội dung từ bên ngoài",
      } : null),
    /** Lời dặn về trình duyệt và máy Mac; gọi sau browser(). */
    prompt: (): string => {
      const cloud = canChrome ? CLOUD_FIRST : CLOUD_ONLY;
      const web = first === "user" ? CHROME_FIRST : o.mac ? cloud + NO_LOCAL : cloud;
      return [`<browser_choice>\n${web}\n</browser_choice>`, side && o.mac ? MAC_BESIDE + o.mac.desk.rules : ""]
        .filter(Boolean).join("\n\n");
    },
  };
}
export type Machine = ReturnType<typeof machineFor>;

const MAC_BESIDE = "Phiên này viết mã ở workspace đám mây: bash, read_file, write_file, edit_file, list_files, grep,"
  + " git_push chạy ở đó. Các công cụ nói trong khối <desktop> dưới đây (shell_*, fs_*, mac_*, computer…) chạy trên máy"
  + " Mac thật của người dùng. Hai nơi không chung tệp: việc trên máy của họ thì dùng công cụ của máy, việc của dự án"
  + " thì ở workspace.\n\n";
