// Môi trường đăng nhập của người dùng. App mở từ Finder chỉ có PATH tối thiểu của launchd, không thấy brew, nvm, pyenv…
// Đọc một lần `$SHELL -l -i -c 'env -0'` (hạn 5 giây), nhớ lại, làm mới khi người dùng bấm. Dùng cho PtyHost, máy chủ
// MCP và mọi tiến trình con, để Synchro thấy đúng những công cụ người dùng thấy trong Terminal.
import { execFile } from "node:child_process";
import { userShell } from "./shell/integration";

// Biến của riêng phiên shell vừa đọc, không mang sang tiến trình khác.
const DROP = new Set(["PWD", "OLDPWD", "SHLVL", "_", "PS1", "PROMPT", "RPROMPT", "TERM_SESSION_ID", "ZDOTDIR"]);
let cache: { at: number; env: Record<string, string> } | null = null;

export function parseEnv0(out: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const kv of out.split("\0")) {
    const i = kv.indexOf("=");
    if (i <= 0) continue;
    const k = kv.slice(0, i);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) || DROP.has(k)) continue;
    env[k] = kv.slice(i + 1);
  }
  return env;
}

export function loginEnv(refresh = false, shell = userShell()): Promise<Record<string, string>> {
  if (cache && !refresh) return Promise.resolve(cache.env);
  const base = Object.fromEntries(
    Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === "string"),
  );
  return new Promise((ok) => {
    // Dấu đầu và cuối: .zshrc in lời chào ra stdout cũng không lẫn vào phần env.
    const mark = "__SYNCHRO_ENV__";
    const args = ["-l", "-i", "-c", `printf '${mark}'; env -0; printf '${mark}'`];
    execFile(shell, args, { timeout: 5000, maxBuffer: 4 * 1048576, env: { ...base, TERM: "dumb" } }, (e, out) => {
      const s = String(out ?? "");
      const a = s.indexOf(mark);
      const b = s.lastIndexOf(mark);
      if (e || a < 0 || b <= a) {
        // Shell lỗi hay quá 5 giây (cấu hình nặng): dùng môi trường của app, ghi rõ lý do; người dùng bấm làm mới được.
        console.error("[loginenv] không đọc được môi trường đăng nhập:", e?.message ?? "thiếu dấu");
        return ok(base);
      }
      const env = { ...parseEnv0(s.slice(a + mark.length, b)) };
      cache = { at: Date.now(), env };
      ok(env);
    });
  });
}
