// Tích hợp shell kiểu VS Code: biết lệnh nào xong, mã thoát, thư mục hiện tại mà không đổi dấu nhắc của người dùng.
// zsh dùng ZDOTDIR trỏ vào scripts/zsh, bash dùng --init-file, fish dùng --init-command. Shell khác chạy ở chế độ dự
// phòng: cuối lệnh của model có thêm một dòng đánh dấu (người dùng thấy dòng đó trong khung Terminal).
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";

export type Launch = {
  file: string;
  args: string[];
  env: Record<string, string>;
  mode: "osc" | "fallback";
  nonce: string;
};
export type Mark =
  | { k: "A" }
  | { k: "B" }
  | { k: "C" }
  | { k: "D"; code: number }
  | { k: "E"; cmd: string }
  | { k: "P"; cwd: string };

/** Shell đăng nhập của người dùng (os.userInfo().shell), dự phòng /bin/zsh. */
export function userShell(): string {
  try {
    const s = os.userInfo().shell;
    if (s && path.isAbsolute(s)) return s;
  } catch (e) {
    console.error("[shell] không đọc được shell của người dùng:", (e as Error).message);
  }
  return "/bin/zsh";
}

export function launch(shell: string, scripts: string, base: Record<string, string>): Launch {
  const nonce = crypto.randomBytes(12).toString("hex");
  const name = path.basename(shell);
  const env: Record<string, string> = {
    ...base,
    TERM: "xterm-256color",
    COLORTERM: "truecolor",
    TERM_PROGRAM: "SynchroDesktop",
    SYNCHRO_NONCE: nonce,
  };
  delete env.TERM_PROGRAM_VERSION;
  if (name === "zsh") {
    if (base.ZDOTDIR) env.SYNCHRO_USER_ZDOTDIR = base.ZDOTDIR;
    else delete env.SYNCHRO_USER_ZDOTDIR;
    env.ZDOTDIR = path.join(scripts, "zsh");
    return { file: shell, args: ["-l"], env, mode: "osc", nonce };
  }
  if (name === "bash")
    return { file: shell, args: ["--init-file", path.join(scripts, "bash.sh"), "-i"], env, mode: "osc", nonce };
  if (name === "fish") {
    const cmd = `source ${JSON.stringify(path.join(scripts, "fish.fish"))}`;
    return { file: shell, args: ["-l", "--init-command", cmd], env, mode: "osc", nonce };
  }
  delete env.SYNCHRO_NONCE;
  return { file: shell, args: ["-l"], env, mode: "fallback", nonce };
}

const unesc = (s: string) =>
  s.replace(/\\x([0-9a-fA-F]{2})|\\\\/g, (m, h) => (h ? String.fromCharCode(parseInt(h, 16)) : "\\"));
const OSC = /\x1b\]633;([A-EP]);([0-9a-f]+)(?:;([^\x07\x1b]*))?(?:\x07|\x1b\\)/g;

/**
 * Tách dấu OSC 633 khỏi luồng PTY. Dấu có nonce đúng thì thành Mark; dấu giả (sai nonce) bị bỏ đi, không có tác dụng.
 * Chuỗi thoát bị cắt ngang giữa hai khúc dữ liệu được giữ lại chờ khúc sau.
 */
export class OscParser {
  private carry = "";
  constructor(private nonce: string) {}
  push(chunk: string): { text: string; parts: (string | Mark)[] } {
    let s = this.carry + chunk;
    this.carry = "";
    // Khúc kết thúc giữa chừng một chuỗi ESC ] 633…: giữ phần đó lại.
    const cut = s.lastIndexOf("\x1b]633;");
    if (cut >= 0 && !/\x07|\x1b\\/.test(s.slice(cut)) && s.length - cut < 4096) {
      this.carry = s.slice(cut);
      s = s.slice(0, cut);
    } else if (s.endsWith("\x1b") || s.endsWith("\x1b]") || /\x1b\]6?3?3?$/.test(s)) {
      const m = /\x1b(\]6?3?3?)?$/.exec(s);
      if (m) {
        this.carry = m[0];
        s = s.slice(0, m.index);
      }
    }
    const parts: (string | Mark)[] = [];
    let text = "";
    let last = 0;
    for (const m of s.matchAll(OSC)) {
      const before = s.slice(last, m.index);
      if (before) {
        parts.push(before);
        text += before;
      }
      last = m.index + m[0].length;
      if (m[2] !== this.nonce) continue;
      const mark = toMark(m[1], m[3] ?? "");
      if (mark) parts.push(mark);
    }
    const rest = s.slice(last);
    if (rest) {
      parts.push(rest);
      text += rest;
    }
    return { text, parts };
  }
}
function toMark(k: string, arg: string): Mark | null {
  if (k === "A" || k === "B" || k === "C") return { k };
  if (k === "D") return { k: "D", code: Number.parseInt(arg, 10) || 0 };
  if (k === "E") return { k: "E", cmd: unesc(arg) };
  if (k === "P" && arg.startsWith("Cwd=")) return { k: "P", cwd: unesc(arg.slice(4)) };
  return null;
}

/** Bỏ mã ANSI và dựng lại dòng như người dùng thấy (\r ghi đè dòng, \b lùi), để trả chữ sạch cho model. */
export function plain(s: string): string {
  const noAnsi = s
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b[()][0-9A-Za-z]/g, "")
    .replace(/\x1b[=>78DEHMNOc]/g, "")
    .replace(/[\x00-\x07\x0b\x0c\x0e-\x1f\x7f]/g, "");
  return noAnsi
    .split(/\r?\n/)
    .map((line) => {
      const segs = line.split("\r");
      let out = "";
      for (const seg of segs) out = seg + out.slice(seg.length);
      while (out.includes("\x08")) out = out.replace(/[^\x08]\x08/, "").replace(/^\x08+/, "");
      return out.replace(/\s+$/, "");
    })
    .join("\n");
}

export const PASSWORD_PROMPT = /(password|passphrase|mật khẩu)[^\n]*:?\s*$/i;
