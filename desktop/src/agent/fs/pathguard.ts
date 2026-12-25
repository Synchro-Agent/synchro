// Chốt đường dẫn (R4): công cụ tệp chỉ chạm được vào thư mục người dùng đã cấp và thư mục nháp của đoạn chat.
// - Đường dẫn được chuẩn hóa (bỏ "..") rồi lấy realpath của tổ tiên gần nhất đang tồn tại, nên symlink ở bất kỳ tầng
//   nào trỏ ra ngoài đều lộ ra trước khi so với gốc.
// - Ổ APFS mặc định không phân biệt hoa thường: "/Users/A/Docs" và "/users/a/docs" là một chỗ, nên so theo đúng kiểu ổ.
// - Thành phần cuối mở bằng O_NOFOLLOW: symlink được tạo chen vào giữa lúc kiểm và lúc mở cũng không đi theo được.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type Root = { root: string; mode: "ro" | "rw" };
export class PathError extends Error {}

const realCache = new Map<string, { real: string; ci: boolean }>();

function swapCase(s: string) {
  return [...s].map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())).join("");
}
// Ổ không phân biệt hoa thường khi cùng đường dẫn đổi hoa thường vẫn trỏ đúng inode đó.
function caseInsensitive(real: string) {
  const alt = swapCase(real);
  if (alt === real) return false;
  try {
    const a = fs.statSync(real);
    const b = fs.statSync(alt);
    return a.ino === b.ino && a.dev === b.dev;
  } catch {
    // Đường dẫn đổi hoa thường không tồn tại: ổ phân biệt hoa thường.
    return false;
  }
}
function rootInfo(root: string) {
  const hit = realCache.get(root);
  if (hit) return hit;
  const real = fs.realpathSync.native(root);
  const v = { real, ci: caseInsensitive(real) };
  realCache.set(root, v);
  return v;
}
const norm = (s: string, ci: boolean) => (ci ? s.normalize("NFC").toLowerCase() : s.normalize("NFC"));
export function inside(child: string, parent: string, ci: boolean) {
  const c = norm(child, ci);
  const p = norm(parent, ci);
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}

export const expandHome = (p: string) =>
  p === "~" ? os.homedir() : p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : p;

// realpath của tổ tiên gần nhất đang tồn tại + phần còn lại (chưa tồn tại thì chưa thể là symlink).
export function realish(abs: string) {
  const rest: string[] = [];
  let cur = abs;
  for (;;) {
    try {
      const real = fs.realpathSync.native(cur);
      return rest.length ? path.join(real, ...rest.reverse()) : real;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTDIR") throw new PathError(`Không đọc được đường dẫn ${abs}: ${code}`);
      const up = path.dirname(cur);
      if (up === cur) return abs;
      rest.push(path.basename(cur));
      cur = up;
    }
  }
}

/**
 * Gốc đã cấp chứa đường dẫn thật real (gốc sâu nhất), hoặc null. deny: vùng cấm dù nằm trong gốc đã cấp (dữ liệu của
 * chính app, ~/Library khi người dùng cấp cả thư mục nhà); chỉ mở được khi chính gốc đó nằm trong vùng cấm (thư mục
 * nháp nằm trong dữ liệu app, hay người dùng tự chọn đúng một thư mục con của ~/Library).
 */
export function rootFor(real: string, roots: Root[], deny: string[] = []): Root | null {
  let best: Root | null = null;
  let len = -1;
  for (const r of roots) {
    let info: { real: string; ci: boolean };
    try {
      info = rootInfo(r.root);
    } catch (e) {
      // Thư mục đã cấp bị xóa hay đổi tên ngoài app: bỏ qua gốc đó, các gốc khác vẫn dùng được.
      console.error("[pathguard] gốc không còn:", r.root, (e as Error).message);
      continue;
    }
    if (inside(real, info.real, info.ci) && info.real.length > len) {
      best = r;
      len = info.real.length;
    }
  }
  if (!best) return null;
  const root = best.root;
  if (deny.some((d) => inside(real, d, true) && !inside(root, d, true))) return null;
  return best;
}

/**
 * Đường dẫn thật bên trong một gốc được cấp, đủ quyền need. Ném PathError bằng lời khi ra ngoài.
 * base: thư mục để phân giải đường dẫn tương đối (mặc định gốc đầu tiên). deny: xem rootFor.
 */
export function guard(p: unknown, roots: Root[], need: "ro" | "rw", base?: string, deny: string[] = []): string {
  if (typeof p !== "string" || !p.trim()) throw new PathError("Thiếu đường dẫn.");
  if (p.includes("\0")) throw new PathError("Đường dẫn không hợp lệ.");
  if (!roots.length) throw new PathError("Chưa có thư mục nào được cấp. Nhờ người dùng bấm + → Thêm thư mục.");
  const abs = path.resolve(base ?? roots[0].root, expandHome(p.trim()));
  const real = realish(abs);
  let best: { root: Root; len: number } | null = null;
  for (const r of roots) {
    let info: { real: string; ci: boolean };
    try {
      info = rootInfo(r.root);
    } catch (e) {
      // Thư mục đã cấp bị xóa hay đổi tên ngoài app: bỏ qua gốc đó, các gốc khác vẫn dùng được.
      console.error("[pathguard] gốc không còn:", r.root, (e as Error).message);
      continue;
    }
    if (!inside(real, info.real, info.ci)) continue;
    if (need === "rw" && r.mode !== "rw") {
      best ??= { root: r, len: -1 };
      continue;
    }
    if (!best || info.real.length > best.len) best = { root: r, len: info.real.length };
  }
  if (!best)
    throw new PathError(
      `${p} nằm ngoài các thư mục người dùng đã cấp. Nhờ người dùng thêm thư mục chứa nó (+ → Thêm thư mục).`,
    );
  if (best.len < 0)
    throw new PathError(`${p} nằm trong thư mục chỉ được đọc. Nhờ người dùng cấp quyền ghi cho thư mục này.`);
  const top = best.root.root;
  if (deny.some((d) => inside(real, d, true) && !inside(top, d, true)))
    throw new PathError(`${p} nằm trong vùng Synchro không đụng tới (dữ liệu của app, ~/Library).`);
  return real;
}

/** Mở tệp mà không đi theo symlink ở thành phần cuối (ELOOP nếu ai đó vừa đổi nó thành symlink). */
export function openNoFollow(p: string, flags: number, mode = 0o644) {
  return fs.promises.open(p, flags | fs.constants.O_NOFOLLOW, mode);
}
export async function readNoFollow(p: string, max: number): Promise<Buffer> {
  const fh = await openNoFollow(p, fs.constants.O_RDONLY);
  try {
    const st = await fh.stat();
    if (!st.isFile()) throw new PathError(`${p} không phải tệp.`);
    const n = Math.min(st.size, max);
    const buf = Buffer.alloc(n);
    await fh.read(buf, 0, n, 0);
    return buf;
  } finally {
    await fh.close();
  }
}
/**
 * Ghi vào tệp tạm cùng thư mục (tạo mới, không theo symlink) rồi đổi tên: không bao giờ để lại tệp ghi dở. Giữ quyền
 * của tệp cũ, để script đang chạy được vẫn chạy được.
 */
export async function writeAtomic(p: string, data: Buffer | string) {
  const tmp = path.join(path.dirname(p), `.${path.basename(p)}.synchro-${process.pid}-${Date.now()}.tmp`);
  const old = await fs.promises.stat(p).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  const fh = await openNoFollow(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL);
  try {
    if (old) await fh.chmod(old.mode & 0o7777);
    await fh.writeFile(data);
  } finally {
    await fh.close();
  }
  try {
    await fs.promises.rename(tmp, p);
  } catch (e) {
    await fs.promises.rm(tmp, { force: true });
    throw e;
  }
}

// Đường dẫn chứa khóa, mật khẩu, token, cookie, tin nhắn, lịch sử lệnh: đọc phải hỏi mỗi lần (fs-secret); lệnh shell
// chạm vào là exec-danger. Gồm cả dữ liệu của chính Synchro (kho bí mật, cấu hình MCP có token).
const SECRET_DIRS = [
  ".ssh",
  ".aws",
  ".gnupg",
  ".gpg",
  ".kube",
  ".docker",
  ".azure",
  ".terraform.d",
  ".config/gcloud",
  ".config/gh",
  ".config/glab-cli",
  ".config/op",
  ".password-store",
  ".zsh_sessions",
  "Library/Keychains",
  "Library/Cookies",
  "Library/Messages",
];
// Dữ liệu của chính Synchro (kho bí mật, quyền, cấu hình MCP có token), trừ thư mục nháp của đoạn chat nằm trong đó.
const APP_DATA = "Library/Application Support/Synchro";
const SECRET_NAME = new RegExp(
  "^(?:" +
    [
      "\\.env(?:\\..*)?",
      "\\.netrc",
      "\\.npmrc",
      "\\.pypirc",
      "\\.pgpass",
      "\\.git-credentials",
      "\\.my\\.cnf",
      "id_(?:rsa|dsa|ecdsa|ed25519)(?:\\.pub)?",
      // Tệp tín chỉ của AWS, cargo (~/.cargo/credentials.toml) và nhiều CLI khác.
      "credentials(?:\\.toml)?",
      // Lịch sử lệnh của shell và REPL: hay có mật khẩu, token gõ thẳng trên dòng lệnh.
      "\\.(?:zsh_history|zhistory|bash_history|sh_history|python_history|node_repl_history|psql_history)",
      "\\.(?:mysql_history|sqlite_history|irb_history|lesshst)",
      // Hồ sơ trình duyệt (Chrome, Edge, Brave, Firefox): mật khẩu, cookie, thẻ đã lưu.
      "Login Data(?: For Account)?",
      "Cookies(?:\\.binarycookies)?",
      "Web Data",
      "logins\\.json",
      "key[34]\\.db",
      "cookies\\.sqlite",
    ].join("|") +
    ")$",
  "i",
);
const SECRET_EXT = /\.(?:pem|key|p12|pfx|keychain|keychain-db|kdbx|ovpn)$/i;
export function isSecretPath(p: string) {
  const abs = path.resolve(expandHome(p));
  const home = os.homedir();
  for (const d of SECRET_DIRS) if (inside(abs, path.join(home, d), true)) return true;
  if (/\/Library\/Keychains(\/|$)/i.test(abs)) return true;
  const app = path.join(home, APP_DATA);
  if (inside(abs, app, true) && !inside(abs, path.join(app, "drafts"), true)) return true;
  return SECRET_NAME.test(path.basename(abs)) || SECRET_EXT.test(abs);
}

// Nơi mà tệp được ghi vào sẽ được máy tự chạy: hook và cấu hình của git (core.fsmonitor, core.pager chạy lệnh khi
// "git status"), direnv, tệp khởi động của shell, LaunchAgents, mục đăng nhập, cấu hình của git/curl/editor ở thư mục
// nhà. Tạo tệp mới ở đây cũng như chạy một chương trình nên luôn hỏi mỗi lần (exec-danger).
const AUTOEXEC_PARTS = new Set([".git", ".husky"]);
const AUTOEXEC_NAMES = new Set([".envrc"]);
const HOME_STARTUP = new Set([
  ".zshrc",
  ".zshenv",
  ".zprofile",
  ".zlogin",
  ".zlogout",
  ".bashrc",
  ".bash_profile",
  ".bash_login",
  ".bash_logout",
  ".profile",
  ".login",
  ".cshrc",
  ".tcshrc",
  ".kshrc",
  ".gitconfig",
  ".curlrc",
  ".wgetrc",
  ".vimrc",
  ".gvimrc",
  ".exrc",
  ".emacs",
  ".npmrc",
  ".yarnrc",
  ".yarnrc.yml",
]);
const HOME_STARTUP_DIRS = [
  "Library/LaunchAgents",
  "Library/LaunchDaemons",
  "Library/StartupItems",
  "Library/Preferences",
  "Library/Application Support/com.apple.backgroundtaskmanagementagent",
  "Library/Scripts",
  "Library/Workflows",
  ".config/fish",
  ".config/git",
  ".config/nvim",
  ".config/zsh",
  ".oh-my-zsh",
  ".zsh",
  ".emacs.d",
  ".vim",
];
const SYSTEM_STARTUP = [
  "/Library/LaunchAgents",
  "/Library/LaunchDaemons",
  "/Library/StartupItems",
  "/etc",
  "/private/etc",
];

/** Lý do (tiếng Việt) nếu ghi vào p là cho máy tự chạy chương trình; null nếu không. */
export function autoExecPath(p: string): string | null {
  const abs = path.resolve(expandHome(p));
  const parts = abs.split(path.sep);
  if (parts.some((x) => AUTOEXEC_PARTS.has(x.toLowerCase())))
    return "Thư mục .git / .husky chứa hook và cấu hình mà git tự chạy.";
  if (AUTOEXEC_NAMES.has(path.basename(abs).toLowerCase())) return "direnv tự chạy .envrc khi vào thư mục.";
  const home = os.homedir();
  if (path.dirname(abs).toLowerCase() === home.toLowerCase() && HOME_STARTUP.has(path.basename(abs).toLowerCase()))
    return "Tệp cấu hình mà shell hay chương trình tự đọc và chạy khi mở.";
  for (const d of HOME_STARTUP_DIRS)
    if (inside(abs, path.join(home, d), true)) return "Thư mục mà macOS hay shell tự chạy khi đăng nhập hoặc mở.";
  for (const d of SYSTEM_STARTUP) if (inside(abs, d, true)) return "Cấu hình khởi động của hệ thống.";
  return null;
}

// Nơi chứa nội dung từ bên ngoài (tải về, tệp đính kèm thư, tin nhắn): model đọc xong thì coi như vừa đọc web (taint).
const OUTSIDE_DIRS = [
  "Downloads",
  "Library/Mail",
  "Library/Containers/com.apple.mail",
  "Library/Mail Downloads",
  "Library/Messages",
  "Library/Mobile Documents/com~apple~CloudDocs/Downloads",
];
export function fromOutsideDir(p: string) {
  const home = os.homedir();
  return OUTSIDE_DIRS.some((d) => inside(path.resolve(expandHome(p)), path.join(home, d), true));
}
/** Tệp tải từ mạng hay lưu từ thư: nằm ở thư mục tải về / thư, hoặc mang dấu com.apple.quarantine của macOS. */
export async function fromOutside(p: string): Promise<boolean> {
  if (fromOutsideDir(p)) return true;
  if (process.platform !== "darwin") return false;
  return new Promise((ok) => {
    execFile("/usr/bin/xattr", ["-p", "com.apple.quarantine", p], { timeout: 5000 }, (err) => {
      // xattr thoát 1 khi tệp không có dấu đó: tệp do người dùng tự tạo trên máy.
      ok(!err);
    });
  });
}
