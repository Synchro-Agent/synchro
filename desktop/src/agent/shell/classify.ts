// Phân loại lệnh shell trước khi chạy. Shell là shell thật của người dùng, không bị nhốt trong thư mục đã cấp; cổng an
// toàn nằm ở đây: lệnh chỉ đọc trong thư mục đã cấp tự chạy, lệnh khác hỏi theo khóa "chương trình [lệnh con]@thư mục",
// lệnh ghi/xóa ra ngoài thư mục đã cấp, ghi vào chỗ máy tự chạy hay chạm vào đường dẫn bí mật là exec-danger, sudo là
// elevated, root shell bị chặn. Lệnh ghép (;, &&, ||, |, $(…), backtick, <(…), >, >>) được tách thành từng phần; mỗi
// chương trình có khóa riêng và lệnh chỉ tự chạy khi mọi phần đều được phép. `cd` được theo dõi để đường dẫn tương đối
// phía sau tính đúng thư mục. Đường dẫn được realpath như công cụ tệp nên symlink trỏ ra ngoài lộ ra trước khi so.
// Không hiểu được thì coi là exec, khóa theo đúng nguyên văn.
// Xóa bằng shell không qua Thùng rác: trong thư mục đã cấp thì bị từ chối kèm lời chỉ sang fs_delete (vào Thùng rác,
// hoàn tác được), ngoài đó (hay hủy tệp, xóa ổ đĩa) là xóa vĩnh viễn, luôn hỏi. Lệnh chạy chữ hay tệp như mã (eval,
// source, ống vào shell, python -c…), gửi dữ liệu ra mạng hay in mật khẩu / token là exec-danger: chế độ Tự động vẫn
// hỏi mỗi lần sau khi model vừa đọc nội dung lạ.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse } from "shell-quote";
import type { PermSpec } from "../../contracts";
import { autoExecPath, expandHome, fromOutsideDir, isSecretPath, realish, type Root, rootFor } from "../fs/pathguard";

/** deny: vùng cấm dù nằm trong thư mục đã cấp (dữ liệu của app, ~/Library khi cấp cả thư mục nhà). */
export type ShellCtx = { cwd: string; roots: Root[]; chat: string; deny?: string[] };
// gone: xóa vĩnh viễn (không qua Thùng rác), luôn hỏi.
type Level = "exec-read" | "exec" | "exec-danger" | "gone" | "elevated" | "blocked";
type Seg = {
  argv: string[];
  writes: string[];
  ins: string[];
  afterPipe: boolean;
  prevProg: string | null;
  cwd: string;
};
// raw: phần này không gắn được với một chương trình cụ thể (đổi trạng thái shell, gán biến): khóa theo nguyên văn.
// trash: lệnh bị chặn vì xóa được bằng fs_delete (vào Thùng rác) thay vì xóa vĩnh viễn.
type Part = { level: Level; why: string; key: string; reads: string[]; net: boolean; raw?: boolean; trash?: boolean };

const READ_ONLY = new Set([
  "ls",
  "cat",
  "head",
  "tail",
  "wc",
  "grep",
  "egrep",
  "fgrep",
  "rg",
  "find",
  "pwd",
  "echo",
  "printf",
  "which",
  "whereis",
  "type",
  "whoami",
  "id",
  "date",
  "cal",
  "file",
  "stat",
  "du",
  "df",
  "tree",
  "uname",
  "hostname",
  "sw_vers",
  "uptime",
  "basename",
  "dirname",
  "realpath",
  "readlink",
  "diff",
  "cmp",
  "md5",
  "shasum",
  "sha256sum",
  "sort",
  "uniq",
  "cut",
  "tr",
  "jq",
  "column",
  "nl",
  "od",
  "xxd",
  "hexdump",
  "strings",
  "true",
  "false",
  "test",
  "[",
  "clear",
  "mdls",
]);
const GIT_READ = new Set([
  "status",
  "log",
  "diff",
  "show",
  "rev-parse",
  "ls-files",
  "describe",
  "blame",
  "shortlog",
  "reflog",
  "grep",
]);
// Tùy chọn của lệnh git đọc mà làm git ghi tệp hay chạy chương trình khác.
const GIT_RUN_OPTS = /^(--output(=|$)|-O|--open-files-in-pager|--ext-diff|--exec(=|$)|--upload-pack|--textconv$)/;
// Tùy chọn toàn cục của git được phép trước lệnh con; còn lại (-c, --config-env, -p, --exec-path, --git-dir…) đổi
// cấu hình hay chương trình git chạy nên không còn là lệnh chỉ đọc.
const GIT_SAFE_GLOBAL = new Set([
  "--no-pager",
  "-P",
  "--no-optional-locks",
  "--literal-pathspecs",
  "--no-replace-objects",
]);
const GIT_GLOBAL_VALUE = new Set(["-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix"]);
const APPLY_READ = /^(--check|--recount|-R|--reverse|[^-].*)$/;
const GIT_NET = new Set(["clone", "fetch", "pull", "ls-remote", "submodule"]);
const SUBCOMMANDS = new Set([
  "npm",
  "npx",
  "pnpm",
  "yarn",
  "brew",
  "pip",
  "pip3",
  "uv",
  "cargo",
  "go",
  "make",
  "xcodebuild",
  "swift",
  "docker",
  "gh",
]);
const WRITERS = new Set([
  "rm",
  "rmdir",
  "mv",
  "cp",
  "mkdir",
  "touch",
  "chmod",
  "chown",
  "chgrp",
  "ln",
  "tee",
  "truncate",
  "unlink",
  "install",
  "rsync",
]);
const DANGER = new Set([
  "dd",
  "launchctl",
  "crontab",
  "osascript",
  "security",
  "shutdown",
  "reboot",
  "halt",
  "csrutil",
  "spctl",
  "nvram",
  "fdesetup",
  "dscl",
  "systemsetup",
  "kextload",
  "kextunload",
  "bless",
  "pmset",
  "tmutil",
  "networksetup",
  "scutil",
  // Chạy phím tắt, quy trình Automator, cài gói, hẹn giờ chạy lệnh: chạy mã không đọc trước được.
  "shortcuts",
  "automator",
  "installer",
  "at",
  "batch",
  // Mật khẩu, token của trình quản lý mật khẩu và dịch vụ đám mây.
  "op",
  "pass",
  // Kênh gửi dữ liệu thẳng ra máy khác.
  "nc",
  "ncat",
  "netcat",
  "socat",
  "telnet",
  "ftp",
  "scp",
  "sftp",
  // Gửi thư.
  "mail",
  "mailx",
  "sendmail",
  "mutt",
  "neomutt",
  "msmtp",
  "swaks",
  // Xóa quyền đã cấp cho mọi ứng dụng.
  "tccutil",
  // Mở phiên trên máy khác mà không thấy trước được lệnh (ssh có phân loại riêng: sshParts).
  "mosh",
  "autossh",
  "sshpass",
]);
// Xóa tệp: trong thư mục đã cấp thì dùng fs_delete (Thùng rác); ngoài đó là xóa vĩnh viễn.
const ERASERS = new Set(["rm", "rmdir", "unlink"]);
// Hủy tệp (ghi đè rồi xóa): không lấy lại được ở đâu cả.
const SHREDDERS = new Set(["shred", "srm", "gshred"]);
export const TRASH_HINT =
  "Lệnh này xóa vĩnh viễn, không qua Thùng rác. Xóa tệp trong thư mục đã cấp bằng fs_delete: tệp vào Thùng rác và " +
  "hoàn tác được.";
// Lệnh in mật khẩu, token hay mọi biến môi trường (thường có khóa API).
const SECRET_PRINT: [string, RegExp][] = [
  ["gh", /^auth (token|status .*(-t|--show-token))/],
  ["glab", /^auth (token|status .*(-t|--show-token))/],
  ["gcloud", /^auth (print-access-token|print-identity-token|application-default print-access-token)/],
  ["aws", /^(configure (get|export-credentials)|sts get-session-token|ecr get-login-password)/],
  ["az", /^account get-access-token/],
  ["heroku", /^auth:token/],
  ["npm", /^token/],
  ["git", /^credential(-\w+)? (fill|get)/],
  ["ssh-add", /^-[lL]/],
  ["printenv", /^/],
];
// Đưa thứ gì đó ra công khai hay lên máy chủ của người khác, gửi rồi không lấy lại được: gói, trang web, gist, ảnh
// Docker. Chạy qua npx, pnpm dlx, yarn dlx, bunx cũng vậy.
const RUNNERS = new Set(["npx", "bunx", "pnpx"]);
const SHARES: [RegExp, RegExp][] = [
  [/^(npm|pnpm|yarn|bun|cargo|poetry|uv|lerna|vsce|ovsx)$/, /^((-\S+|run|npm) )*publish\b/],
  [/^(npm|pnpm|yarn)$/, /^(access|owner|dist-tag|unpublish|deprecate)\b/],
  [/^twine$/, /^upload\b/],
  [/^(gem|docker|podman|pod)$/, /^(push|trunk push|image push)\b/],
  [/^gh$/, /^(gist (create|edit)|release (create|upload|edit)|repo (create|edit|delete|sync))\b/],
  [/^gh$/, /^(secret|variable|ssh-key|gpg-key)\b/],
  [/^gh$/, /^api\b.*(\s-X|\s--method|\s-f|\s-F|\s--field|\s--raw-field|\s--input)/],
  [/^gh$/, /^(issue|pr) (create|comment|edit|close|merge|review|reopen)\b/],
  [/^glab$/, /^(mr|issue|snippet|release|repo) (create|note|merge|upload|delete)\b/],
  [/^(vercel|now)$/, /^(?!.*(--version|--help|\b(ls|list|logs|inspect|whoami|dev|build|pull)\b))/],
  [/^(netlify|wrangler|firebase|fly|flyctl|eas|heroku|sst|serverless|amplify|supabase|pages)$/,
    /\b(deploy|publish|submit|update|push)\b/],
  [/^railway$/, /^up\b/],
  [/^(surge|gh-pages|ngrok|localtunnel|lt|untun)$/, /^/],
  [/^cloudflared$/, /^tunnel\b/],
  [/^(aws)$/, /^(s3 (cp|sync|mv|rm|presign)|s3api put|ses |sns publish)/],
  [/^(gsutil|rclone)$/, /^(-m )?(cp|rsync|mv|copy|sync|move|link)\b/],
];
function sharesOut(prog: string, args: string[]): boolean {
  let p = prog, rest = args;
  const dlx = ["pnpm", "yarn", "npm", "bun"].includes(p) && /^(dlx|exec|x)$/.test(args[0] ?? "");
  if (RUNNERS.has(p) || dlx) {
    rest = (dlx ? args.slice(1) : args).slice();
    while (rest.length && (isOpt(rest[0]) || /^(-p|--package)$/.test(rest[0]))) rest.shift();
    // vercel@latest, @scope/tên: lấy tên chương trình.
    p = (rest.shift() ?? "").replace(/(.)@[^/@]*$/, "$1").split("/").pop() ?? "";
  }
  const said = rest.join(" ");
  return SHARES.some(([name, re]) => name.test(p) && re.test(said));
}
/** git push tới nơi không phải remote đã đặt tên, hay ghi đè, xóa lịch sử ở đó. */
const pushRisk = (rest: string[]) => rest.some((a) => /^(-[a-zA-Z]*[fd]|--force.*|--mirror|--delete|--prune)$/.test(a)
  || /^\+|^:./.test(a)) || /[:/\\$\u0000]/.test(rest.find((a) => !isOpt(a)) ?? "");
// Mở bằng open mà thành chạy mã (tệp lệnh, ứng dụng, quy trình) hay gửi dữ liệu ra ngoài qua liên kết.
const OPEN_RUNS = new RegExp(
  "\\.(command|tool|app|terminal|workflow|action|shortcut|scpt|scptd|applescript|sh|zsh|bash|pkg|mpkg|dmg|" +
    "webloc|inetloc|fileloc)/?$",
  "i",
);
const OPEN_RUNNER_APPS = /terminal|iterm|warp|kitty|alacritty|hyper|ghostty|wezterm|script editor|automator|shortcuts/i;
const SHELLS = new Set([
  "sh",
  "bash",
  "zsh",
  "fish",
  "dash",
  "ksh",
  "tcsh",
  "csh",
  "python",
  "python3",
  "node",
  "perl",
  "ruby",
  "osascript",
]);
const POSIX_SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);
const INLINE: Record<string, RegExp> = {
  python: /^-[a-zA-Z]*c$/,
  python3: /^-[a-zA-Z]*c$/,
  node: /^(-e|--eval|-p|--print)$/,
  perl: /^-[a-zA-Z]*[eE]$/,
  ruby: /^-[a-zA-Z]*e$/,
  php: /^-r$/,
  bun: /^(-e|--eval|-p|--print)$/,
};
// curl gửi dữ liệu đi (thân yêu cầu, biểu mẫu, tải tệp lên, đổi phương thức).
const CURL_SENDS = /^(-[a-zA-Z]*[dFT]|--data.*|--form.*|--upload-file|--json|-X|--request)(=|$|@)/;
// awk chạy được lệnh shell (system(), "cmd" | getline, print | "cmd").
const AWKS = new Set(["awk", "gawk", "nawk", "mawk"]);
const AWK_RUNS = /\bsystem\s*\(|\|\s*getline|print[^;]*\|\s*"/;
// Lệnh git đổi cấu hình mà git sẽ chạy chương trình theo (hook, pager, editor, lệnh ssh, bộ lọc, alias).
const GIT_CONFIG_RUNS = new RegExp(
  "^(core\\.(hookspath|fsmonitor|pager|editor|sshcommand|askpass|attributesfile|excludesfile)|alias\\.|filter\\.|" +
    "diff\\.|merge\\.|sequence\\.editor|credential\\.|include\\.|includeif\\.|gpg\\.|url\\.)",
  "i",
);
// Builtin đổi trạng thái của shell (biến, alias, hàm, tùy chọn) hay chạy chữ như code: lệnh sau đó trong tab không còn
// như người dùng nghĩ, nên không có khóa theo chương trình.
const SHELL_STATE = new Set([
  "export",
  "typeset",
  "declare",
  "local",
  "readonly",
  "set",
  "setopt",
  "unsetopt",
  "unset",
  "alias",
  "unalias",
  "source",
  ".",
  "eval",
  "builtin",
  "function",
  "functions",
  "autoload",
  "trap",
  "hash",
  "zmodload",
  "bindkey",
  "fc",
  "r",
  "emulate",
  "enable",
  "disable",
  "zle",
  "zstyle",
  "ulimit",
  "umask",
  "shopt",
  "compdef",
  "sched",
  "noglob",
  "history",
]);
const WRAPPERS = new Set(["env", "command", "time", "nice", "nohup", "caffeinate", "exec", "timeout", "gtimeout"]);
// Chương trình chỉ đọc mà tham số không phải đường dẫn.
const NO_PATH_ARGS = new Set([
  "echo",
  "printf",
  "which",
  "whereis",
  "type",
  "whoami",
  "id",
  "date",
  "cal",
  "uname",
  "hostname",
  "sw_vers",
  "uptime",
  "true",
  "false",
  "test",
  "[",
  "clear",
  "tr",
]);
// Lấy dữ liệu từ mạng: đầu ra là nội dung bên ngoài (taint).
const NET = new Set([
  "curl",
  "wget",
  "http",
  "https",
  "xh",
  "nc",
  "ncat",
  "telnet",
  "ssh",
  "ftp",
  "sftp",
  "lynx",
  "w3m",
  "links",
  "elinks",
  "aria2c",
  "gh",
  "glab",
  "yt-dlp",
]);
// Biến môi trường mà đặt trước lệnh là đổi chương trình nó chạy (pager, thư viện, cấu hình git, shell khởi động).
const DANGER_VARS = new RegExp(
  `^(${[
    "GIT_\\w*",
    "PAGER|MANPAGER|SYSTEMD_PAGER|LESS\\w*",
    "DYLD_\\w*|LD_\\w*",
    "PERL5?OPT|PERL5LIB|PYTHON(STARTUP|PATH|HOME|INSPECT)|NODE_OPTIONS|NODE_PATH|RUBYOPT|RUBYLIB",
    "BASH_ENV|ENV|ZDOTDIR|PROMPT_COMMAND|PS[1-4]|SHELLOPTS|IFS|CDPATH|FPATH|precmd|preexec|chpwd",
    "EDITOR|VISUAL|BROWSER|PATH|HOME|TMPDIR|XDG_CONFIG_HOME|CURL_HOME|WGETRC|GNUPGHOME|SSH_AUTH_SOCK",
    "\\w*ASKPASS|\\w*_PROXY|\\w*_proxy|NPM_CONFIG_\\w*|npm_config_\\w*",
  ].join("|")})$`,
);
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
// Đường dẫn không biết trước (biến chưa giải, $(…), ~user, {a,b}, thư mục sau `cd -`): luôn coi là ngoài thư mục cấp.
const UNKNOWN = "/\u0000unknown";
// Mẫu glob chưa mở rộng (shell-quote trả về riêng): đánh dấu để mở rộng như shell trước khi so đường dẫn. Ký tự điều
// khiển bị từ chối ở đầu vào nên không trùng chữ thật.
const GLOB = "\u0000G";
const SUBST = "$__SUBST";

const home = () => os.homedir();
const globSync = (fs as unknown as { globSync?: (p: string, o: { cwd: string }) => string[] }).globSync;

/** Ký tự điều khiển trong lệnh (trừ \n, \t): CR, ^O, ^J… làm zsh chạy thêm lệnh; ESC thoát khỏi chế độ dán. */
export function controlChar(s: string): string | null {
  const m = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/.exec(s);
  return m ? `U+${m[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}` : null;
}

function pathOf(a: string, cwd: string): string {
  const x = a.replace(/^\$HOME(?=\/|$)/, home());
  if (x.includes("$") || /^~[^/]/.test(x) || /\{[^}]*(,|\.\.)[^}]*\}/.test(x) || x.startsWith("=")) return UNKNOWN;
  const lex = path.resolve(cwd, expandHome(x));
  if (lex.startsWith(UNKNOWN)) return UNKNOWN;
  try {
    return realish(lex);
  } catch (e) {
    // Không đọc được (EACCES…): không biết đường dẫn thật trỏ đi đâu, coi như ngoài thư mục đã cấp.
    console.error("[classify] không phân giải được", lex, (e as Error).message);
    return UNKNOWN;
  }
}
// Mẫu glob được mở rộng như shell rồi realpath từng tệp: symlink khớp mẫu cũng lộ ra.
function globPaths(pattern: string, cwd: string): string[] {
  const pat = expandHome(pattern.replace(/^\$HOME(?=\/|$)/, home()));
  if (pat.includes("$") || !globSync || (cwd.startsWith(UNKNOWN) && !path.isAbsolute(pat))) return [UNKNOWN];
  let hits: string[];
  try {
    hits = globSync(pat, { cwd });
  } catch (e) {
    console.error("[classify] không mở rộng được mẫu", pat, (e as Error).message);
    return [UNKNOWN];
  }
  if (hits.length > 500) return [UNKNOWN];
  // Không khớp gì: zsh báo "no matches found" và không chạy lệnh; vẫn tính thư mục chứa mẫu.
  if (!hits.length) return [pathOf(path.dirname(pat), cwd)];
  return hits.map((h) => pathOf(h, cwd));
}
const pathsOf = (a: string, cwd: string) =>
  a.startsWith(GLOB) ? globPaths(a.slice(GLOB.length), cwd) : [pathOf(a, cwd)];
const bare = (a: string) => (a.startsWith(GLOB) ? a.slice(GLOB.length) : a);
const looksPath = (a: string) => a.startsWith(GLOB) || /[/~.$]/.test(a);
const isOpt = (a: string) => a.startsWith("-");

const rootOf = (p: string, c: ShellCtx) => (p.startsWith(UNKNOWN) ? null : rootFor(p, c.roots, c.deny));
const inRw = (p: string, c: ShellCtx) => rootOf(p, c)?.mode === "rw";
const inAny = (p: string, c: ShellCtx) => !!rootOf(p, c);

// Ngoặc kép / đơn chưa đóng: shell sẽ chờ dòng tiếp theo, shell-quote vẫn tách được nên phải tự kiểm.
function balanced(cmd: string) {
  let q: string | null = null;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (ch === "\\" && q !== "'") i++;
    else if (q) {
      if (ch === q) q = null;
    } else if (ch === "'" || ch === '"') q = ch;
  }
  return q === null;
}

// "$(…)" trong chuỗi ngoặc kép: shell-quote để nguyên trong chữ, shell vẫn chạy. Lấy phần bên trong ra phân loại.
function quotedSubs(s: string, out: string[]) {
  let i = s.indexOf("$(");
  while (i >= 0) {
    let depth = 0;
    let j = i + 1;
    for (; j < s.length; j++) {
      if (s[j] === "(") depth++;
      else if (s[j] === ")" && --depth === 0) break;
    }
    out.push(s.slice(i + 2, j));
    i = s.indexOf("$(", j);
  }
}

// Thư mục sau một đoạn lệnh: `cd`/`pushd` đổi thư mục cho các đoạn phía sau; không biết đích (cd -, popd) thì UNKNOWN.
function afterCd(s: Seg, cwd: string): string {
  let i = 0;
  while (i < s.argv.length && ASSIGN.test(s.argv[i])) i++;
  if (s.argv[i] === "builtin") i++;
  const prog = s.argv[i];
  if (prog === "popd") return UNKNOWN;
  if (prog !== "cd" && prog !== "pushd" && prog !== "chdir") return cwd;
  const ops = s.argv.slice(i + 1).filter((a) => a === "-" || !/^-[LPqse@]+$/.test(a));
  if (!ops.length) return home();
  if (ops.length > 1 || ops[0] === "-" || /^[+-]\d+$/.test(ops[0])) return UNKNOWN;
  return pathsOf(ops[0], cwd)[0];
}

type Frame = { cur: Seg | null; cwd: string };
// Tách chuỗi lệnh thành từng đoạn; giữ dấu ghi (>, >>, &>) kèm tệp đích, dấu đọc (<) kèm tệp nguồn của từng đoạn.
function segments(cmd: string, cwd0: string): { segs: Seg[]; odd: boolean; subs: string[]; cwd: string } {
  const subs: string[] = [];
  // Backtick là cú pháp cũ của $(…), kể cả trong ngoặc kép: lấy phần bên trong ra phân loại riêng, chỗ của nó trong
  // lệnh là một giá trị không biết trước.
  const src = cmd.replace(/`([^`]*)`/g, (_m, inner: string) => {
    subs.push(inner);
    return ` ${SUBST} `;
  });
  let odd = !balanced(cmd) || (src.match(/`/g)?.length ?? 0) > 0;
  let toks: ReturnType<typeof parse>;
  try {
    toks = parse(src, (k) => `$${k}`);
  } catch (e) {
    // Cú pháp lạ: coi là lệnh không phân loại được, hỏi người dùng với nguyên văn.
    console.error("[classify] không tách được lệnh:", (e as Error).message);
    return { segs: [], odd: true, subs, cwd: cwd0 };
  }
  const segs: Seg[] = [];
  const fresh = (cwd: string, pipe = false, prev: string | null = null): Seg => ({
    argv: [],
    writes: [],
    ins: [],
    afterPipe: pipe,
    prevProg: prev,
    cwd,
  });
  let cwd = cwd0;
  let cur = fresh(cwd);
  const stack: Frame[] = [];
  let redirect: "w" | "dup" | "r" | null = null;
  const close = (pipe: boolean) => {
    const prev = cur.argv.length ? path.basename(bare(cur.argv[0])) : cur.prevProg;
    if (cur.argv.length || cur.writes.length || cur.ins.length) {
      segs.push(cur);
      cwd = afterCd(cur, cwd);
    }
    cur = fresh(cwd, pipe, pipe ? prev : null);
  };
  const openSub = () => {
    // $(…), <(…), >(…), =(…): kết quả là một tham số không biết trước của lệnh đang dựng; bên trong là lệnh riêng.
    cur.argv.push(SUBST);
    stack.push({ cur, cwd });
    cur = fresh(cwd);
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const next = toks[i + 1];
    const nextOpen = typeof next === "object" && next !== null && (next as { op?: string }).op === "(";
    if (typeof t === "string") {
      if (redirect) {
        const dupFd = redirect === "dup" && /^(\d+|-)$/.test(t);
        if (!dupFd && !/^\/dev\/(null|stdout|stderr|tty|fd\/\d+)$/.test(t))
          (redirect === "r" ? cur.ins : cur.writes).push(t);
        redirect = null;
        continue;
      }
      // Nhóm lệnh { …; }: dấu ngoặc nhọn không phải chương trình.
      if ((t === "{" || t === "}") && !cur.argv.length) continue;
      if (nextOpen && (t === "$" || t === "=" || t.endsWith("=$"))) {
        if (t.endsWith("=$")) cur.argv.push(`${t.slice(0, -1)}${SUBST}`);
        else cur.argv.push(SUBST);
        stack.push({ cur, cwd });
        cur = fresh(cwd);
        i++;
        continue;
      }
      if (t.includes("$(")) quotedSubs(t, subs);
      cur.argv.push(t);
      continue;
    }
    if ("comment" in t) continue;
    if ("pattern" in t) {
      cur.argv.push(GLOB + String(t.pattern));
      continue;
    }
    const op = String((t as { op?: unknown }).op ?? "");
    if (op === "<(" || op === ">(") {
      redirect = null;
      openSub();
      continue;
    }
    if (op === "(") {
      if (redirect) {
        redirect = null;
        openSub();
        continue;
      }
      // "(" giữa một lệnh (sau mẫu glob là bộ lọc glob của zsh, có thể chạy code; định nghĩa hàm f() {…}): không tách
      // được chắc chắn.
      if (cur.argv.length) odd = true;
      close(false);
      stack.push({ cur: null, cwd });
      continue;
    }
    if (op === ")") {
      close(false);
      const f = stack.pop();
      if (!f) {
        odd = true;
        continue;
      }
      cwd = f.cwd;
      cur = f.cur ?? fresh(cwd);
      continue;
    }
    if (op === ">" || op === ">>" || op === ">|" || op === "&>" || op === "&>>" || op === "<>") redirect = "w";
    else if (op === ">&") redirect = "dup";
    else if (op === "<") redirect = "r";
    // Nhân bản mô tả tệp (0<&3): không đọc ghi tệp nào.
    else if (op === "<&") redirect = "dup";
    else if (op === "|" || op === "|&") close(true);
    else if (op === "<<" || op === "<<<") odd = true;
    else close(false);
  }
  if (redirect) odd = true;
  close(false);
  if (stack.length) odd = true;
  return { segs, odd, subs, cwd };
}

// Cấu hình kho git mà "git status/log/diff" sẽ chạy chương trình theo: fsmonitor, pager, bộ lọc clean/smudge, diff
// ngoài, textconv, gpg.program, hookspath, include. Kho tải về hay vừa bị sửa có những dòng này thì lệnh git đọc không
// tự chạy. Git nhận cả khóa viết ngay sau tên nhóm, trên cùng một dòng.
const GIT_RUNS = new RegExp(
  [
    "^\\s*\\[\\s*(pager|filter|include|includeif)\\b",
    "^\\s*(?:\\[.*\\]\\s*)?(fsmonitor|hookspath|pager|external|textconv|command|clean|smudge|process|program)\\s*=",
  ].join("|"),
  "im",
);
function gitDirOf(start: string): string | null {
  let d = start;
  for (;;) {
    const g = path.join(d, ".git");
    try {
      const st = fs.statSync(g);
      if (st.isDirectory()) return g;
      const m = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(g, "utf8"));
      return m ? path.resolve(d, m[1].trim()) : g;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") return g;
    }
    // Không có .git nhưng đủ HEAD, objects, refs: git coi chính thư mục này là kho và đọc tệp config trong nó.
    if (["HEAD", "objects", "refs"].every((x) => fs.existsSync(path.join(d, x)))) return d;
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}
function gitConfigRuns(cwd: string): boolean {
  if (cwd.startsWith(UNKNOWN)) return true;
  const g = gitDirOf(cwd);
  if (!g) return false;
  const files = [path.join(g, "config"), path.join(g, "config.worktree")];
  try {
    const common = fs.readFileSync(path.join(g, "commondir"), "utf8").trim();
    files.push(path.join(path.resolve(g, common), "config"));
  } catch (e) {
    // Không có commondir: kho thường, không phải worktree phụ.
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") return true;
  }
  for (const f of files) {
    let text: string;
    try {
      text = fs.readFileSync(f, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
      // Có tệp cấu hình mà không đọc được: không biết git sẽ chạy gì.
      return true;
    }
    if (GIT_RUNS.test(text)) return true;
  }
  return false;
}

function parseGit(args: string[], cwd: string) {
  let i = 0;
  let gitCwd = cwd;
  let global = false;
  while (i < args.length && isOpt(args[i])) {
    const a = args[i];
    if (a === "-C") {
      gitCwd = pathsOf(args[i + 1] ?? "$", gitCwd)[0];
      i += 2;
      continue;
    }
    if (!GIT_SAFE_GLOBAL.has(a)) global = true;
    i += GIT_GLOBAL_VALUE.has(a) ? 2 : 1;
  }
  return { sub: args[i] ?? "", rest: args.slice(i + 1), gitCwd, global };
}
const BRANCH_READ = new RegExp(
  [
    "^(-a|-r|-v|-vv|--list|-l|--show-current|--all|--remotes|--verbose|--no-color|--color)$",
    "^--(sort|format|contains|no-contains|merged|no-merged|points-at)(=|$)",
  ].join("|"),
);

function gitRead(sub: string, rest: string[]) {
  if (rest.some((a) => GIT_RUN_OPTS.test(a))) return false;
  if (sub === "reflog") return !rest.some((a) => a === "expire" || a === "delete");
  if (GIT_READ.has(sub)) return true;
  if (sub === "branch") return rest.every((a) => BRANCH_READ.test(a));
  if (sub === "remote") return rest.every((a) => a === "-v" || a === "--verbose");
  if (sub === "stash") return rest[0] === "list";
  // Thử bản vá mà không ghi gì (nhóm Orchestra). --apply hay --index đi kèm thì git ghi thật, nên chỉ nhận đúng các tùy
  // chọn này.
  if (sub === "apply") return rest.includes("--check") && rest.every((a) => APPLY_READ.test(a));
  return false;
}

function part(level: Level, key: string, why = "", reads: string[] = [], net = false): Part {
  return { level, why, key, reads, net };
}

function classifySeg(s: Seg, c: ShellCtx, depth: number): Part[] {
  let argv = s.argv.filter((a) => a !== "$");
  const assigns: string[] = [];
  let sawEnv = false;
  for (;;) {
    if (argv.length && ASSIGN.test(argv[0])) {
      assigns.push(argv[0].split("=")[0]);
      argv = argv.slice(1);
      continue;
    }
    const w = argv.length ? path.basename(argv[0]) : "";
    if (!WRAPPERS.has(w)) break;
    if (w === "env") sawEnv = true;
    argv = argv.slice(1);
    // Cờ của lệnh bọc (env -i, nice -n 10, time -p, timeout 10): bỏ đi để thấy chương trình thật bên trong.
    while (argv.length && isOpt(argv[0])) {
      const f = argv.shift()!;
      if (w === "env" && /^-[a-zA-Z]*S/.test(f)) return [{ ...part("exec", ""), raw: true }];
      if ((w === "env" && /^-[uCP]$/.test(f)) || (w === "nice" && f === "-n") || (w.endsWith("timeout") && f === "-s"))
        argv.shift();
    }
    if (w.endsWith("timeout") && argv.length) argv = argv.slice(1);
  }
  const root = rootOf(s.cwd, c)?.root ?? s.cwd;
  const P = (a: string) => pathsOf(a, s.cwd);
  const writes = s.writes.flatMap(P);
  const ins = s.ins.flatMap(P);
  const danger = (why: string, key = "") => [part("exec-danger", key, why)];
  const bad = assigns.find((v) => DANGER_VARS.test(v));
  if (bad) return danger(`Biến ${bad} đặt trước lệnh đổi chương trình được chạy (pager, thư viện, cấu hình git).`);
  // env không kèm lệnh in mọi biến môi trường, thường có khóa API và token.
  if (!argv.length && sawEnv) return danger("Lệnh in mọi biến môi trường, thường có khóa API và token.");
  if (!argv.length) {
    // Chỉ gán biến (X=1) hay chỉ có dấu ghi (> tệp).
    if (assigns.length) return [{ ...part("exec", ""), raw: true }];
    return writeLevel(writes, c, [part("exec-read", "", "", ins)]);
  }
  const prog = path.basename(bare(argv[0]));
  const args = argv.slice(1);
  const git = prog === "git" ? parseGit(args, s.cwd) : null;
  const sub = git ? git.sub : SUBCOMMANDS.has(prog) ? (args.find((a) => !isOpt(a)) ?? "") : "";
  const key = `exec:${prog}${sub ? ` ${sub}` : ""}@${root}`;
  const nonOpt = args.filter((a) => !isOpt(a));
  const operands = nonOpt.flatMap(P);
  const paths = nonOpt.filter(looksPath).flatMap(P);
  const lexical = [argv[0], ...nonOpt, ...s.writes, ...s.ins]
    .filter((a) => !a.startsWith(GLOB) && !a.includes("$"))
    .map((a) => path.resolve(s.cwd.startsWith(UNKNOWN) ? "/" : s.cwd, expandHome(a)));
  const net = NET.has(prog) || (!!git && GIT_NET.has(git.sub));
  // Lệnh nào cũng ít nhất là exec khi có gán biến phía trước (X=1 npm test): biến lạ có thể đổi cách chạy.
  const floor = (ps: Part[]) =>
    assigns.length ? ps.map((p) => (p.level === "exec-read" ? { ...p, level: "exec" as Level, key } : p)) : ps;

  if (prog === "cd" || prog === "pushd" || prog === "chdir" || prog === "popd")
    return [part("exec-read", key, "", [afterCd(s, s.cwd)])];
  // Tên chương trình tính lúc chạy ($X, $(…)): không biết sẽ chạy gì.
  if (bare(argv[0]).replace(/^\$HOME(?=\/)/, "").includes("$") || argv[0].startsWith(SUBST))
    return danger("Tên chương trình chỉ biết lúc chạy (biến hay $(…)).", key);
  const gone = (why: string) => [part("gone", key, why)];
  if (SHREDDERS.has(prog) || (prog === "rm" && args.some((a) => /^-[a-zA-Z]*P/.test(a))))
    return gone("Lệnh hủy tệp vĩnh viễn (ghi đè rồi xóa), không lấy lại được.");
  if (ERASERS.has(prog) || (prog === "find" && args.includes("-delete"))) {
    const targets = prog === "find" ? (findRoots(args).length ? findRoots(args) : ["."]).flatMap(P) : operands;
    if (targets.every((p) => inRw(p, c))) return [{ ...part("blocked", key, TRASH_HINT), trash: true }];
    return gone("Lệnh xóa vĩnh viễn ngoài thư mục đã cấp, không qua Thùng rác.");
  }
  if (prog === "dd" && args.some((a) => /^of=\/dev\//.test(a))) return gone("Lệnh ghi đè thẳng lên ổ đĩa.");
  if (prog === "sudo" || prog === "su" || prog === "doas") {
    const rest = args.filter((a) => !isOpt(a));
    const rootShell =
      prog === "su" ||
      args.some((a) => /^-[a-zA-Z]*[is]/.test(a)) ||
      SHELLS.has(path.basename(rest[0] ?? "")) ||
      rest[0] === "su";
    if (rootShell) return [part("blocked", key, "Synchro không mở terminal quyền root (sudo -i, sudo su, sudo -s).")];
    return [part("elevated", `elevated:${rest.join(" ").slice(0, 80)}`, "Lệnh này cần quyền quản trị.")];
  }
  if (DANGER.has(prog)) {
    const net = NET.has(prog);
    return [part("exec-danger", key, `${prog} đổi cấu hình hệ thống, chạy mã hay gửi dữ liệu ra ngoài.`, [], net)];
  }
  if (
    prog.startsWith("mkfs") ||
    (prog === "diskutil" && /erase|partition|zero|secure|delete|reformat/i.test(sub || args.join(" ")))
  ) {
    return gone("Lệnh này xóa hoặc định dạng lại ổ đĩa.");
  }
  const said = args.join(" ");
  if (SECRET_PRINT.some(([p, re]) => p === prog && re.test(said)))
    return danger("Lệnh in mật khẩu, token hay biến môi trường.", key);
  if (prog === "open") {
    const runner = args.some((a, i) => (a === "-a" || a === "-b") && OPEN_RUNNER_APPS.test(args[i + 1] ?? ""));
    const runs = nonOpt.some((a) => OPEN_RUNS.test(bare(a)) || /^[a-z][a-z0-9+.-]*:/i.test(a));
    if (runner || runs) return danger("open chạy tệp lệnh, ứng dụng hay mở liên kết ra ngoài máy.", key);
  }
  if (sharesOut(prog, args)) return [part("exec-danger", key, "Lệnh đưa nội dung ra công khai hay gửi cho nơi khác.",
    [], true)];
  if (git?.sub === "push" && pushRisk(git.rest)) {
    return [part("exec-danger", key, "git push tới một địa chỉ lạ, hay ghi đè, xóa nhánh ở nơi nhận.", [], true)];
  }
  if (prog === "curl" && args.some((a) => CURL_SENDS.test(a))) return danger("Lệnh gửi dữ liệu lên mạng.", key);
  if (prog === "wget" && args.some((a) => /^--(post|body)-(data|file)|^--method/.test(a)))
    return danger("Lệnh gửi dữ liệu lên mạng.", key);
  if (prog === "rsync" && nonOpt.some((a) => /^[^/]*:/.test(a) || a.startsWith("rsync://")))
    return danger("Lệnh chép tệp sang máy khác.", key);
  if (AWKS.has(prog) && args.some((a) => AWK_RUNS.test(a))) return danger("awk chạy lệnh shell.", key);
  if (prog === "xattr" && args.some((a) => /^-[a-zA-Z]*[dc]/.test(a)) && /quarantine|-[a-zA-Z]*c/.test(said))
    return danger("Lệnh gỡ dấu cách ly của macOS: tệp tải về sẽ chạy không qua kiểm tra.", key);
  if (prog === "eval" || prog === "source" || prog === ".") {
    // Chữ được chạy như lệnh: vẫn phân loại phần đọc được (eval "rm -rf …"), và cả lệnh là exec-danger.
    const inner =
      prog === "eval" && depth < 3 ? classifyText(args.join(" "), { ...c, cwd: s.cwd }, depth + 1).parts : [];
    const why = prog === "eval" ? "eval chạy chữ như lệnh." : "Lệnh chạy một tệp như lệnh trong shell.";
    return [...inner, part("exec-danger", key, why)];
  }
  if (prog === "defaults" && /^(write|delete|import|rename)$/.test(args[0] ?? ""))
    return danger("Lệnh này đổi cài đặt của macOS hay của ứng dụng.", key);
  if (s.afterPipe && SHELLS.has(prog) && (s.prevProg === "curl" || s.prevProg === "wget"))
    return danger("Tải script từ mạng rồi chạy ngay.", key);
  // Shell hay trình thông dịch đọc mã từ ống (echo … | base64 -d | sh, cat x | python3 -): chạy chữ không đọc trước.
  const script = nonOpt.find((a) => a !== "-");
  if (s.afterPipe && (POSIX_SHELLS.has(prog) || (SHELLS.has(prog) && !script)))
    return danger("Lệnh chạy chữ đưa vào qua ống như mã.", key);
  if ([...paths, ...operands, ...writes, ...ins, ...lexical].some((p) => isSecretPath(p)))
    return danger("Lệnh chạm vào tệp bí mật (khóa, mật khẩu).", key);
  if (prog === "ssh") {
    const local = writes.length ? writeLevel(writes, c, [part("exec", key)]) : [];
    return floor([...sshParts(args, s, c, depth), ...local]);
  }
  const autoWrite = writes.map(autoExecPath).find(Boolean);
  if (autoWrite) return danger(`Lệnh ghi vào chỗ máy tự chạy. ${autoWrite}`, key);
  if (SHELL_STATE.has(prog)) {
    const exp = args.find((a) => ASSIGN.test(a) && DANGER_VARS.test(a.split("=")[0]));
    if (exp) return danger(`Lệnh đặt biến ${exp.split("=")[0]}, đổi chương trình các lệnh sau sẽ chạy.`, key);
    return [{ ...part("exec", key, "Lệnh đổi trạng thái của shell."), raw: true }];
  }
  if (POSIX_SHELLS.has(prog)) {
    const ci = args.findIndex((a) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(a));
    if (ci >= 0 && args[ci + 1] !== undefined) {
      if (depth >= 3) return [{ ...part("exec", key), raw: true }];
      const inner = classifyText(args[ci + 1], { ...c, cwd: s.cwd }, depth + 1);
      const own = { ...part("exec", `${key}#inline`, "Script viết thẳng trong lệnh."), raw: inner.odd };
      return floor([...inner.parts, own]);
    }
    // sh x.sh, bash script, zsh không tham số: chạy mã trong tệp hay mở shell lồng mà model gõ tiếp vào.
    return danger("Lệnh chạy một tệp script hay mở shell lồng.", key);
  }
  if (INLINE[prog] && args.some((a) => INLINE[prog].test(a)))
    return [part("exec-danger", `${key}#inline`, "Script viết thẳng trong lệnh.")];
  if (prog === "deno" && args[0] === "eval")
    return [part("exec-danger", `${key}#inline`, "Script viết thẳng trong lệnh.")];
  if (prog === "xargs" || prog === "parallel") return xargsParts(args, s, c, depth, key);
  if (prog === "find") {
    const ei = args.findIndex((a) => /^-(exec|execdir|ok|okdir)$/.test(a));
    if (ei >= 0) {
      const end = args.findIndex((a, j) => j > ei && (a === ";" || a === "+"));
      const inner = args.slice(ei + 1, end < 0 ? undefined : end).filter((a) => a !== "{}");
      const iprog = path.basename(bare(inner[0] ?? ""));
      const ip = classifySeg({ ...s, argv: inner, writes: [], ins: [], afterPipe: false }, c, depth + 1);
      if (ERASERS.has(iprog) || SHREDDERS.has(iprog) || ip.some((p) => p.level === "gone"))
        return gone("find xóa vĩnh viễn danh sách tệp không biết trước.");
      if (WRITERS.has(iprog) || SHELLS.has(iprog) || DANGER.has(iprog) || ip.some((p) => p.level !== "exec-read"))
        return danger("find chạy lệnh trên danh sách tệp không biết trước.", key);
      return [part("exec", `exec:find -exec ${iprog}@${root}`, "", [...findRoots(args).flatMap(P), UNKNOWN])];
    }
  }
  if (prog === "watch") {
    const inner = classifyText(nonOpt.join(" "), { ...c, cwd: s.cwd }, depth + 1);
    return [...inner.parts, part("exec", key)];
  }

  if (WRITERS.has(prog) || (prog === "sed" && args.some((a) => /^-[a-zA-Z]*i/.test(a)))) {
    // cp, mv, rsync, ln, install: tham số cuối là đích (ghi); các tham số trước chỉ được đọc.
    const twoSided = ["cp", "mv", "rsync", "ln", "install"].includes(prog);
    const files = prog === "chmod" || prog === "chown" || prog === "chgrp" ? nonOpt.slice(1) : nonOpt;
    const dst = (twoSided ? files.slice(-1) : files).flatMap(P);
    const src = (twoSided ? files.slice(0, -1) : []).flatMap(P);
    const tWrites = [...writes, ...dst];
    const recursive = args.some((a) => /^-[a-zA-Z]*[rR]/.test(a) || a === "--recursive");
    if ((prog === "chmod" || prog === "chown") && recursive && tWrites.some((p) => p === "/" || p === home()))
      return danger("Đổi quyền cả thư mục nhà hay cả ổ đĩa.", key);
    const auto = tWrites.map(autoExecPath).find(Boolean);
    if (auto) return danger(`Lệnh ghi vào chỗ máy tự chạy. ${auto}`, key);
    if (tWrites.some((p) => !inRw(p, c)) || (prog === "mv" && src.some((p) => !inRw(p, c))))
      return danger("Lệnh ghi, xóa hay di chuyển tệp ngoài thư mục đã cấp.", key);
    return floor([part("exec", key, "", [...src, ...ins])]);
  }
  const base = floor([part("exec", key, "", [...paths, ...ins], net)]);
  if (git) {
    if (git.sub === "clean" && !git.rest.some((a) => /^(-[a-zA-Z]*n|--dry-run)$/.test(a)))
      return gone("git clean xóa vĩnh viễn tệp chưa theo dõi, không qua Thùng rác.");
    if (git.sub === "config") {
      const scope = git.rest.some((a) => /^(--global|--system|--file|-f)$/.test(a) || a.startsWith("--file="));
      const runs = git.rest.find((a) => GIT_CONFIG_RUNS.test(a));
      if (scope || runs) return danger("Lệnh đổi cấu hình git làm git chạy chương trình khác hay áp cho mọi kho.", key);
    }
    const reads = [git.gitCwd, ...git.rest.filter((a) => !isOpt(a) && looksPath(a)).flatMap(P), ...ins];
    // git log/diff/show --output=TỆP ghi tệp: đích đi qua writeLevel như dấu ">".
    git.rest.forEach((a, i) => {
      const o = a === "--output" ? git.rest[i + 1] : a.startsWith("--output=") ? a.slice(9) : undefined;
      if (o) writes.push(...P(o));
    });
    if (!git.global && gitRead(git.sub, git.rest)) {
      if (gitConfigRuns(git.gitCwd))
        return floor([part("exec", key, "Cấu hình của kho git này cho git chạy chương trình khác.", reads)]);
      return writeLevel(writes, c, floor([part("exec-read", key, "", reads)]));
    }
    return writeLevel(writes, c, floor([part("exec", key, "", reads, net)]));
  }
  if (READ_ONLY.has(prog)) {
    const extra = readOnlyExtra(prog, args, nonOpt, s.cwd);
    if (extra.exec) return writeLevel([...writes, ...extra.writes], c, base);
    // grep, rg, jq: tham số đầu không có dấu gạch là mẫu tìm / bộ lọc, không phải đường dẫn.
    const ps =
      prog.includes("grep") || prog === "rg" || prog === "jq"
        ? pathsAfterPattern(args, s.cwd)
        : NO_PATH_ARGS.has(prog)
          ? []
          : prog === "find"
            ? findRoots(args).flatMap(P)
            : operands;
    const implicit = ["ls", "find", "du", "tree", "rg", "grep"].includes(prog) && !ps.length && !s.afterPipe;
    return writeLevel(writes, c, floor([part("exec-read", key, "", [...ps, ...ins, ...(implicit ? [s.cwd] : [])])]));
  }
  return writeLevel(writes, c, base);
}

// Tùy chọn của ssh. Có giá trị đi kèm: -p 22, -p22, -Tp 22. Chỉ những tùy chọn dưới đây là chắc không chạy chương trình
// trên máy này, không mở đường hầm và không cho máy chủ dùng khóa của người dùng.
const SSH_VALUE = "BbcDEeFIiJLlmOoPpQRSWw";
const SSH_SAFE = "46CTtnqvxaNybceilmpJ";
const SSH_SAFE_O = new RegExp(
  "^(batchmode|connecttimeout|connectionattempts|serveralive(interval|countmax)|loglevel|requesttty|compression|" +
    "identitiesonly|stricthostkeychecking(=|\\s+)(yes|ask|accept-new)$)",
  "i",
);
// Lệnh xem tình trạng máy chủ, ngoài các lệnh chỉ đọc quen thuộc của máy này.
const REMOTE_READ = new RegExp(
  `^(${[
    "systemctl( --no-pager)? (status|is-active|is-enabled|list-units)( [\\w@.-]+)*",
    "docker( compose)? (ps|images)( -a)?",
    "docker( compose)? logs( --tail[ =]\\d+| -n ?\\d+)*( [\\w][\\w.-]*)?",
    "journalctl( -u [\\w@.-]+| -n ?\\d+| --no-pager)*",
    "ps( aux| -ef)?|free( -[a-z]+)?|nproc|lscpu|lsblk",
  ].join("|")})$`,
);
// Lệnh chạy trên máy chủ chỉ đọc: cả câu chỉ đọc, hay từng lệnh nối bằng && ; | đều chỉ đọc.
function remoteRead(cmd: string, c: ShellCtx, depth: number): boolean {
  const reads = (x: string) => {
    const t = classifyText(x, c, depth);
    return !t.odd && t.parts.length > 0 && t.parts.every((p) => p.level === "exec-read");
  };
  return reads(cmd) || cmd.split(/&&|\|\||;|\|/).every((x) => REMOTE_READ.test(x.trim()) || reads(x));
}
// ssh: cho phép tính theo từng máy chủ, và chỉ lệnh xem mới nhớ được. Lệnh khác trên máy chủ (cài, sửa, khởi động lại)
// hỏi mỗi lần: không có Thùng rác hay bản sao nào ở bên kia để hoàn tác.
function sshParts(args: string[], s: Seg, c: ShellCtx, depth: number): Part[] {
  let host = "";
  let risky = "";
  const seen: string[] = [];
  let i = 0;
  for (; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      if (!host) host = args[++i] ?? "";
      i++;
      break;
    }
    if (!isOpt(a)) {
      // ssh còn nhận tùy chọn đứng sau tên máy; chữ thường tiếp theo mới là lệnh trên máy chủ.
      if (host) break;
      host = a;
      continue;
    }
    for (let j = 1; j < a.length; j++) {
      const f = a[j];
      const value = SSH_VALUE.includes(f) ? a.slice(j + 1) || (args[++i] ?? "") : undefined;
      if (f === "o" ? !SSH_SAFE_O.test(value ?? "") : !SSH_SAFE.includes(f)) risky ||= `-${f}`;
      if ("lpJ".includes(f)) seen.push(`-${f} ${value}`);
      if (value !== undefined) break;
    }
  }
  const remote = args.slice(i).join(" ").trim();
  const key = `exec:ssh ${[host, ...seen].join(" ")}`;
  const danger = (why: string) => [part("exec-danger", key, why, [], true)];
  const unknown = (x: string) => x.includes("$") || x.includes("\u0000");
  if (!host || unknown(host)) return danger("Tên máy chủ chỉ biết lúc chạy.");
  if (risky) return danger(`Tùy chọn ${risky} của ssh mở đường hầm, chạy chương trình hay đổi cách kết nối.`);
  if (!remote) {
    if (s.afterPipe || s.ins.length) return danger(`Lệnh chạy chữ đưa vào như mã trên máy chủ ${host}.`);
    return [part("exec", key, "", [], true)];
  }
  if (depth >= 3 || args.slice(i).some((a) => a.includes("\u0000") || a.includes(SUBST)))
    return danger(`Lệnh trên máy chủ ${host} chỉ biết lúc chạy.`);
  const there = { ...c, cwd: "/", roots: [], deny: [] };
  if (remoteRead(remote, there, depth + 1)) return [part("exec", key, "", [], true)];
  if (classifyText(remote, there, depth + 1).parts.some((p) => p.level === "gone"))
    return [part("gone", key, `Lệnh xóa vĩnh viễn trên máy chủ ${host}.`, [], true)];
  return danger(`Lệnh có thể thay đổi máy chủ ${host}.`);
}

// Lệnh "chỉ đọc" nhưng có tùy chọn ghi tệp hay chạy chương trình khác: không còn tự chạy.
function readOnlyExtra(prog: string, args: string[], nonOpt: string[], cwd: string) {
  const writes: string[] = [];
  let exec = false;
  const valueOf = (i: number, a: string, long: string, short?: string) => {
    if (a === long || (short && a === short)) return args[i + 1];
    if (a.startsWith(`${long}=`)) return a.slice(long.length + 1);
    if (short && a.startsWith(short) && a.length > short.length) return a.slice(short.length);
    return undefined;
  };
  args.forEach((a, i) => {
    if (prog === "rg" && /^(--pre|--pre-glob|-z|--search-zip|--hostname-bin|-L|--follow)(=|$)/.test(a)) exec = true;
    if (prog.includes("grep") && (/^-[a-zA-Z]*[RS]/.test(a) || a === "--dereference-recursive")) exec = true;
    if (prog === "find" && /^-(L|follow)$/.test(a)) exec = true;
    if (prog === "find" && a === "-delete") writes.push(...(findRoots(args).length ? findRoots(args) : ["."]));
    if (prog === "find" && /^-(fprint|fprint0|fprintf|fls)$/.test(a) && args[i + 1]) writes.push(args[i + 1]);
    if (prog === "tree" && (a === "-l" || a === "-R")) exec = true;
    if (prog === "tree") {
      const o = valueOf(i, a, "--output", "-o");
      if (o) writes.push(o);
    }
    if (prog === "sort") {
      const o = valueOf(i, a, "--output", "-o");
      if (o) writes.push(o);
      if (a.startsWith("--compress-program")) exec = true;
    }
    if ((prog === "ls" || prog === "du") && /^-[a-zA-Z]*L/.test(a)) exec = true;
    if (prog === "file" && /^-[a-zA-Z]*C/.test(a)) exec = true;
  });
  // uniq vào ra, xxd vào ra: tham số thứ hai là tệp được ghi.
  if ((prog === "uniq" || prog === "xxd") && nonOpt.length >= 2) writes.push(nonOpt[1]);
  // date hay hostname có tham số (không phải +định dạng): đặt lại giờ / tên máy.
  if (prog === "date" && nonOpt.some((a) => !a.startsWith("+"))) exec = true;
  if (prog === "hostname" && nonOpt.length) exec = true;
  const w = writes.flatMap((p) => pathsOf(p, cwd));
  return { exec: exec || w.length > 0, writes: w };
}
// Gốc tìm của find là các tham số trước biểu thức đầu tiên (-name, (, !).
function findRoots(args: string[]) {
  const out: string[] = [];
  for (const a of args) {
    if (isOpt(a) && /^-[HLP]$/.test(a)) continue;
    if (isOpt(a) || a === "(" || a === "!" || a === ")") break;
    out.push(a);
  }
  return out;
}

function xargsParts(args: string[], s: Seg, c: ShellCtx, depth: number, key: string): Part[] {
  // Bỏ tùy chọn của xargs (một số có giá trị: -I R, -n N, -P N, -L N, -s N, -E x, -d x, -J R) để thấy lệnh bên trong.
  let i = 0;
  while (i < args.length && isOpt(args[i])) i += /^-[InPLsEdJ]$/.test(args[i]) ? 2 : 1;
  const inner = args.slice(i);
  if (!inner.length) return [part("exec", key, "", [UNKNOWN])];
  const prog = path.basename(bare(inner[0]));
  const parts = classifySeg({ ...s, argv: inner, writes: [], ins: [], afterPipe: false }, c, depth + 1);
  if (ERASERS.has(prog) || SHREDDERS.has(prog) || parts.some((p) => p.level === "gone"))
    return [part("gone", key, "xargs xóa vĩnh viễn danh sách tệp không biết trước.")];
  if (WRITERS.has(prog) || SHELLS.has(prog) || DANGER.has(prog) || parts.some((p) => p.level !== "exec-read"))
    return [part("exec-danger", key, "xargs chạy lệnh trên danh sách tệp không biết trước.")];
  return [part("exec", `exec:xargs ${prog}@${rootOf(s.cwd, c)?.root ?? s.cwd}`, "", [UNKNOWN])];
}

function pathsAfterPattern(args: string[], cwd: string) {
  const rest = args.filter((a) => !isOpt(a));
  const hasE = args.some((a) => a === "-e" || a === "--regexp" || a === "-f" || a === "--file");
  return (hasE ? rest : rest.slice(1)).flatMap((a) => pathsOf(a, cwd));
}

// Dấu ghi (> tệp): trong thư mục đã cấp ghi là exec; ngoài đó, tệp bí mật hay chỗ máy tự chạy là exec-danger.
function writeLevel(writes: string[], c: ShellCtx, ps: Part[]): Part[] {
  if (!writes.length) return ps;
  const auto = writes.map(autoExecPath).find(Boolean);
  if (auto) return [part("exec-danger", ps[0]?.key ?? "", `Lệnh ghi vào chỗ máy tự chạy. ${auto}`)];
  if (writes.some((w) => isSecretPath(w) || !inRw(w, c)))
    return [part("exec-danger", ps[0]?.key ?? "", "Lệnh ghi vào tệp ngoài thư mục đã cấp.")];
  return ps.map((p) => (p.level === "exec-read" ? { ...p, level: "exec" as Level } : p));
}

type Text = { parts: Part[]; odd: boolean };
function classifyText(cmd: string, c: ShellCtx, depth: number): Text {
  const lines = cmd.split("\n").filter((l) => l.trim());
  let odd = lines.length > 1;
  const parts: Part[] = [];
  let cwd = c.cwd;
  for (const line of lines) {
    const r = segments(line, cwd);
    odd ||= r.odd || !r.segs.length;
    for (const s of r.segs) parts.push(...classifySeg(s, c, depth));
    for (const sub of r.subs) {
      if (depth >= 3) {
        odd = true;
        continue;
      }
      const t = classifyText(sub, { ...c, cwd }, depth + 1);
      parts.push(...t.parts);
      odd ||= t.odd;
    }
    cwd = r.cwd;
  }
  return { parts, odd };
}

const rawKey = (cmd: string) => `exec-raw:${createHash("sha256").update(cmd).digest("hex").slice(0, 16)}`;

/**
 * Phân loại một lệnh thành các PermSpec: mỗi chương trình (lệnh con) một khóa riêng, cộng một mục cho việc đọc ngoài
 * thư mục đã cấp; lệnh chỉ tự chạy khi mọi mục đều được phép. Ký tự điều khiển (trừ \n, \t) bị từ chối.
 */
export function classifyCommand(cmd: string, c: ShellCtx): PermSpec[] {
  const bad = controlChar(cmd);
  if (bad) throw new Error(`Lệnh có ký tự điều khiển ${bad}; gửi lệnh dạng chữ thường (xuống dòng dùng \\n).`);
  const t = classifyText(cmd, c, 0);
  const label = cmd.length > 160 ? `${cmd.slice(0, 157)}…` : cmd;
  const mk = (cls: PermSpec["cls"], key: string, title: string, detail: string, session: boolean, always: boolean) => ({
    cls,
    target: { kind: "command" as const, id: key, label },
    key,
    title,
    detail,
    session,
    always,
  });
  const block = t.parts.find((p) => p.level === "blocked");
  if (block) {
    const bcls = block.trash ? "fs-delete" : "elevated";
    return [{ ...mk(bcls, block.key || rawKey(cmd), "Lệnh bị chặn", cmd, false, false), blocked: block.why }];
  }
  const out: PermSpec[] = [];
  const gone = t.parts.filter((p) => p.level === "gone");
  if (gone.length) {
    const whys = [...new Set(gone.map((p) => p.why))].join("\n");
    const title = "Xóa vĩnh viễn, không qua Thùng rác?";
    const spec = mk("exec-danger", `gone:${rawKey(cmd)}`, title, `${whys}\n\n${cmd}`, false, false);
    out.push({ ...spec, irreversible: true });
  }
  const elev = t.parts.find((p) => p.level === "elevated");
  if (elev) {
    const title = "Lệnh này cần quyền quản trị. Bạn sẽ tự nhập mật khẩu trong khung Terminal.";
    out.push(mk("elevated", elev.key, title, cmd, false, false));
  }
  const danger = t.parts.filter((p) => p.level === "exec-danger");
  if (danger.length) {
    const whys = [...new Set(danger.map((p) => p.why).filter(Boolean))].join("\n");
    const key = danger[0].key || rawKey(cmd);
    out.push(mk("exec-danger", key, "Chạy lệnh trong Terminal của bạn?", `${whys}\n\n${cmd}`, false, false));
  }
  const title = "Chạy lệnh trong Terminal của bạn?";
  const execs = t.parts.filter((p) => p.level === "exec");
  // Lệnh không tách chắc được (nhiều dòng, heredoc, ngoặc hỏng, đổi trạng thái shell): khóa theo đúng nguyên văn, không
  // cho "luôn".
  if (t.odd || execs.some((p) => p.raw || !p.key)) out.push(mk("exec", rawKey(cmd), title, cmd, true, false));
  if (!t.odd) {
    const seen = new Set<string>();
    for (const p of execs) {
      if (p.raw || !p.key || seen.has(p.key)) continue;
      seen.add(p.key);
      out.push(mk("exec", p.key, title, cmd, true, !p.key.endsWith("#inline")));
    }
  }
  // Đọc ra ngoài thư mục đã cấp (kể cả qua symlink, `cd` ra ngoài): hỏi, cho phép "trong phiên này" (không có "luôn").
  // Lệnh ghi không bao giờ đi đường này: ghi đã thành exec / exec-danger ở trên.
  if (t.parts.some((p) => p.reads.some((r) => !inAny(r, c)))) {
    const key = `exec-read-outside@${c.chat}`;
    out.push(mk("exec", key, "Đọc ngoài thư mục đã cấp?", cmd, true, false));
  }
  if (!out.length) out.push(mk("exec-read", t.parts[0]?.key || "exec-read", "Lệnh chỉ đọc", cmd, true, true));
  return out;
}

/** Lệnh lấy nội dung từ mạng hay đọc tệp tải về / tệp đính kèm thư: kết quả là nội dung bên ngoài (taint). */
export function commandTaints(cmd: string, c: ShellCtx): boolean {
  const t = classifyText(cmd, c, 0);
  return t.parts.some((p) => p.net || p.reads.some((r) => fromOutsideDir(r)));
}
