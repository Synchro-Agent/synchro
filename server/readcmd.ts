// Nhận ra lệnh chỉ đọc (xem tệp, tìm, git status…) để chế độ quyền của Synchro Code không phải hỏi.
// Liệt kê thứ được phép chứ không liệt kê thứ bị cấm: chương trình, cờ hay cách viết lạ thì hỏi. Danh sách cấm luôn
// sót (env chạy được mọi lệnh, sort -o ghi đè tệp, git branch -D xóa nhánh, chú thích có dấu nháy giấu được dòng sau).
import "server-only";

/** Một từ của lệnh. lead: mở đầu bằng ký tự đại diện, shell có thể đổi nó thành một tên tệp trông như cờ (-o…).
 *  glob: có ký tự đại diện ở bất kỳ đâu. */
type Word = { s: string; lead: boolean; glob: boolean };
export type Parsed = {
  /** Các lệnh nối nhau bằng |, &&, ||, ; hay xuống dòng. null: có cách viết không đọc chắc được (chuyển hướng, biến,
   *  thay thế lệnh, chạy nền…). */
  parts: Word[][] | null;
  /** Có lệnh thứ hai chạy theo. */
  chained: boolean;
};

const trim = (s: string) => s.replace(/^[ \t\n]+|[ \t\n]+$/g, "");
// Ký tự nhìn như khoảng trắng hoặc không nhìn thấy mà shell coi là chữ: "cat⍽a.ts" là tên một chương trình.
const ODD = /[^\S \t\n]|[\u0000-\u0008\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/;
// Chuyển hướng vô hại hay đi kèm lệnh xem.
const QUIET = /^(?:2>&1|[12]?>[ \t]*\/dev\/null)(?=[ \t\n|;]|$)/;

/** Tách lệnh như bash: hiểu nháy đơn, nháy kép, dấu gạch chéo ngược, chú thích. */
export function parseCmd(cmd: string): Parsed {
  const c = trim(cmd), parts: Word[][] = [[]], broken: Parsed = { parts: null, chained: true };
  let w: Word | null = null, sure = true, chained = false, line = false;
  const add = (s: string) => { w ??= { s: "", lead: false, glob: false }; w.s += s; };
  const end = () => { if (w) parts[parts.length - 1].push(w); w = null; };
  const next = () => { end(); parts.push([]); chained = true; line = false; };
  for (let i = 0; i < c.length; i++) {
    const ch = c[i], after = c[i + 1] ?? "";
    if (ch === "'") {
      const j = c.indexOf("'", i + 1);
      if (j < 0) return broken;
      add(c.slice(i + 1, j)); i = j;
    } else if (ch === '"') {
      add("");
      for (i++; c[i] !== '"'; i++) {
        if (i >= c.length) return broken;
        // Gạch chéo rồi xuống dòng biến mất hẳn, ghép hai đầu lại thành thứ khác: "$\⏎(lệnh)".
        if (c[i] === "\\" && c[i + 1] === "\n") return broken;
        if (c[i] === "\\" && /["\\$`]/.test(c[i + 1] ?? "")) { add(c[++i]); continue; }
        // Trong ${…} dấu nháy được hiểu theo luật khác, không đoán tiếp được đâu là hết chuỗi.
        if (c[i] === "$" && /[{[]/.test(c[i + 1] ?? "")) return broken;
        // $? chỉ là mã thoát, một con số.
        if (c[i] === "$" && c[i + 1] === "?") { add("0"); i++; continue; }
        if (c[i] === "`" || (c[i] === "$" && c[i + 1] === "(")) { sure = false; chained = true; }
        // $ trước dấu nháy đóng hay khoảng trắng là chữ thường (mẫu tìm "abc$"); còn lại là biến.
        if (c[i] === "$" && !/["\s|)\\/]/.test(c[i + 1] ?? "")) sure = false;
        add(c[i]);
      }
    } else if (ch === "\\") {
      if (!after || after === "\n") return broken;
      add(after); i++;
    } else if (ch === "#" && !w) {
      while (i + 1 < c.length && c[i + 1] !== "\n") i++;
    } else if (ch === " " || ch === "\t") {
      end();
    } else if (ch === "\n") {
      end();
      // Dòng trống và dòng chỉ có chú thích không phải là lệnh.
      if (parts[parts.length - 1].length) { next(); line = true; }
    } else if (ch === ";") {
      next();
    } else if (ch === "&" || ch === "|") {
      next();
      if (after === ch) i++;
      // Một dấu & là chạy nền, |& là nối cả lỗi.
      else if (ch === "&" || after === "&") sure = false;
    } else if (!w && QUIET.test(c.slice(i))) {
      i += QUIET.exec(c.slice(i))![0].length - 1;
    } else if (ch === ">" || ch === "<") {
      // Đích của chuyển hướng (>&2, >|tệp) không phải lệnh thứ hai; <( và >( thì có chạy lệnh.
      sure = false; end();
      if (after === "(") chained = true;
      if (after === "&" || after === "|") i++;
    } else if (ch === "$" && /['{[]/.test(after)) {
      return broken;
    } else if (ch === "$" && after === "?") {
      add("0"); i++;
    } else if (/[`()$]/.test(ch)) {
      sure = false;
      if (ch !== "$" || after === "(") chained = true;
      add(ch);
    } else {
      // {a,b} nở thành nhiều từ, kể cả thành cờ; HEAD@{1} và HEAD^{commit} của git thì không nở.
      if (ch === "{" && !(/[@^]/.test(c[i - 1] ?? "") && /^\{[\w/-]*\}/.test(c.slice(i)))) sure = false;
      if (ODD.test(ch)) sure = false;
      const g = /[*?[]/.test(ch), first = !w || !(w as Word).s;
      add(ch);
      if (g) { w!.glob = true; if (first) w!.lead = true; }
    }
  }
  end();
  if (line && !parts[parts.length - 1].length) parts.pop();
  return { parts: sure && parts.every((p) => p.length) ? parts : null, chained };
}

/** Cờ được phép: short là các chữ cái gộp được (-la), long là tên đầy đủ (GNU nhận cả tên viết tắt nên phải khớp trọn),
 *  value là cờ viết liền giá trị (-k2,2n). words: số từ không phải cờ tối đa. */
type Flags = { short?: string; long?: string[]; value?: RegExp; words?: number };
const list = (s: string) => s.split(/\s+/).filter(Boolean);
function flagsOk(args: Word[], f: Flags): boolean {
  let words = 0, rest = false;
  for (const { s, lead, glob } of args) {
    // Giới hạn số từ thì a* cũng không được: shell nở nó thành bao nhiêu từ tùy thư mục.
    if (lead || (glob && f.words !== undefined && f.words !== Infinity)) return false;
    if (!s.startsWith("-") || s === "-") { words++; continue; }
    // Sau -- vẫn không nhận từ có gạch đầu: -- có thể đang là giá trị của cờ trước nó (rg -g -- --pre=…).
    if (rest) return false;
    if (s === "--") { rest = true; continue; }
    if (s.startsWith("--")) { if (!f.long?.includes(s.slice(2).split("=")[0])) return false; continue; }
    if (f.value?.test(s)) continue;
    // Số theo sau chữ cái là giá trị của cờ (-n20, -C3).
    if (![...s.slice(1).replace(/\d+/g, "")].every((x) => f.short?.includes(x))) return false;
  }
  return words <= (f.words ?? Infinity);
}

// Chương trình không có cờ nào ghi tệp hay chạy lệnh khác.
const ANY = new Set(list(`
  ls ll pwd cat head tail wc stat du df which type echo whoami grep egrep fgrep cut diff basename dirname realpath
  readlink nl tac tr cmp comm od sha256sum sha1sum md5sum
  cksum true id uname seq nproc uptime free base64 paste join fold expand strings`));
const FLAGS: Record<string, Flags> = {
  file: { short: "bikLNnr0", long: list("brief mime mime-type mime-encoding dereference no-dereference") },
  tree: { short: "adfilLIPpshugDFrtvCnQ", long: list("dirsfirst filelimit noreport prune du gitignore charset sort") },
  sort: {
    short: "bdfghiMnrRuVzcCmskt", value: /^-(k[\d.,bdfghinrMRV]+|t.)$/,
    long: list("numeric-sort reverse unique key human-numeric-sort version-sort check stable"),
  },
  // Từ thứ hai của uniq là tệp kết quả.
  uniq: { short: "cduifsw", long: list("count repeated unique ignore-case skip-fields skip-chars"), words: 1 },
  jq: {
    short: "rcnsSeajRMC",
    long: list("raw-output compact-output null-input slurp sort-keys arg argjson tab indent raw-input version"),
  },
  rg: {
    short: "niNlLcwvFoUHIsSuqpPxegtTABCmjMd0.",
    long: list(`
      files files-with-matches files-without-match glob iglob hidden no-ignore line-number no-line-number count
      count-matches ignore-case smart-case case-sensitive fixed-strings type type-not type-list context
      after-context before-context max-count max-depth max-columns multiline multiline-dotall word-regexp
      only-matching no-heading heading color json sort sortr stats invert-match pcre2 regexp follow trim no-messages
      null replace vimgrep version column pretty no-config`),
  },
  fd: {
    short: "0HIgFasipLEetdu",
    long: list(`
      hidden no-ignore glob fixed-strings absolute-path case-sensitive extension type max-depth min-depth max-results
      full-path exclude follow color size changed-within changed-before`),
  },
};
const FIND = new Set(list(`
  -name -iname -path -ipath -wholename -iwholename -type -maxdepth -mindepth -size -mtime -mmin -atime -amin -ctime
  -cmin -newer -newermt -not -o -or -a -and -print -print0 -printf -empty -prune -regex -iregex -regextype -perm -user
  -group -links -L -P -H -ls -follow -xdev -mount -quit -depth -readable -writable -executable`));

const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GIT: Flags = {
  short: LETTERS, value: /^-L\d+,[+-]?\d+(:[\w./-]+)?$/,
  long: list(`
    stat name-only name-status oneline graph all cached staged numstat shortstat summary dirstat patch no-patch no-color
    color format pretty since until after before author committer grep follow decorate no-decorate first-parent merges
    no-merges reverse abbrev-commit abbrev date word-diff color-words ignore-all-space ignore-space-change
    ignore-blank-lines unified diff-filter find-renames short branch porcelain line-porcelain untracked-files ignored
    show-toplevel abbrev-ref git-dir git-common-dir is-inside-work-tree verify quiet symbolic-full-name others
    exclude-standard modified deleted tags always dirty match long max-count skip check raw text minimal patience
    histogram cherry-pick left-right no-ext-diff no-textconv topo-order date-order show-current list verbose remotes
    contains merged no-merged points-at sort column show-stash merge-base function-context no-renames relative count
    is-ancestor`),
};
const GIT_READ = new Set(list(`
  status diff log show rev-parse ls-files blame describe rev-list ls-tree merge-base shortlog
  show-ref for-each-ref check-ignore`));
// Có một trong các cờ này thì branch và tag chỉ liệt kê, từ đi kèm là mẫu lọc chứ không phải tên cần tạo.
const LISTING = /^--(?:list|contains|merged|no-merged|points-at)(?:=|$)/;
function gitOk(args: Word[]): boolean {
  if (args[0]?.s === "--no-pager") args = args.slice(1);
  const sub = args[0]?.s ?? "", rest = args.slice(1), one = rest[0]?.s ?? "";
  // Định dạng có chữ ký thì git gọi gpg.
  if (rest.some((x) => /%G|signature/.test(x.s))) return false;
  if (sub === "--version") return !rest.length;
  if (GIT_READ.has(sub)) return flagsOk(rest, GIT);
  switch (sub) {
    case "branch": case "tag": {
      const listing = rest.some((x) => LISTING.test(x.s)) || (sub === "tag" && one === "-l");
      return flagsOk(rest, { ...GIT, short: sub === "branch" ? "arvi" : "ln", words: listing ? Infinity : 0 });
    }
    case "remote":
      return !one || (rest.length === 1 && /^(-v|--verbose)$/.test(one))
        || (rest.length === 2 && one === "get-url" && /^\w[\w.-]*$/.test(rest[1].s));
    case "reflog": return flagsOk(rest, { ...GIT, words: 0 });
    case "stash":
      return one === "show" ? flagsOk(rest.slice(1), { ...GIT, words: 1 }) : rest.length === 1 && one === "list";
    case "worktree": return rest.length === 1 && one === "list";
    case "cat-file": return flagsOk(rest, { short: "ptse" });
    case "grep": return flagsOk(rest, { ...GIT, short: "niIwlLcEFGPhHvopqABCWe" });
    // Cấu hình có thể chứa khóa (http.extraheader), chỉ mở các nhóm không có.
    case "config":
      return rest.length === 2 && one === "--get" && /^(user|branch|init|pull|push)\.[\w./-]+$/.test(rest[1].s);
    default: return false;
  }
}

// Tệp chứa khóa hay mật khẩu: đọc cũng phải hỏi vì kết quả được gửi cho model. .env.example là mẫu, không có khóa.
const SECRET_NAME = new RegExp("^(\\.env(?!\\.(?:example|sample|template)$)[\\w.~-]*|\\.netrc|\\.npmrc|\\.pypirc"
  + "|\\.yarnrc\\.yml|\\.htpasswd|\\.git-credentials|\\.pgpass|id_(?:rsa|dsa|ecdsa|ed25519)|\\.?credentials(?:\\.json)?"
  + "|auth\\.json|environ"
  + "|.*\\.(?:pem|key|p12|pfx))$", "i");
const SECRET_DIR = new Set(list(".ssh .aws .gnupg .docker .kube .azure .config proc"));
/** Gộp // và /./ để so đường dẫn. */
const tidy = (s: string) => s.replace(/\/(?:\.?\/)+/g, "/").replace(/\/\.$/, "/");
const UP = /(^|\/)\.\.(\/|$)/;
function secret(w: Word): boolean {
  const s = tidy(w.s), seg = s.split(/[/=:]/);
  if (seg.some((x) => SECRET_NAME.test(x) || SECRET_DIR.has(x.toLowerCase()))) return true;
  // Đi lên từ một chỗ tuyệt đối là để tới một chỗ khác với chỗ trông thấy (/home/../proc).
  if (UP.test(s) && (w.glob || /^[/~]/.test(s))) return true;
  // Ký tự đại diện che tên tệp ẩn (.en?), tên khóa (id_*) hay thư mục gốc (/pro?/…).
  return w.glob && (seg.some((x) => /^(\.(?!\.?$)|id_|auth\.|\.?credential)|\.(pe|ke|p1|pf)[*?[]/i.test(x))
    || /^\/[^/]*[*?[]/.test(s));
}
/** Cả máy hay cả thư mục nhà: có /proc với biến môi trường của mọi tiến trình, có khóa của người dùng. */
const wholeDisk = (s: string) => /^(\/|\/(home|root|Users)(\/[^/]+)?\/?|~[^/]*\/?|(\.\.\/)+\.\.\/?)$/.test(tidy(s));
// Chỉ in tên hay kích thước, không in nội dung.
const NAMES = new Set(list("ls ll find du df tree stat file which type dirname basename realpath readlink fd"));

function partOk([cmd, ...args]: Word[]): boolean {
  const name = cmd.s, one = args[0]?.s ?? "";
  if (cmd.glob || args.some(secret)) return false;
  if (!NAMES.has(name) && args.some((x) => wholeDisk(x.s))) return false;
  switch (name) {
    case "git": return gitOk(args);
    case "find":
      return args.every((x) => !x.lead && (!/^-./.test(x.s) || FIND.has(x.s) || /^-\d+[a-zA-Z]?$/.test(x.s)));
    case "node": case "npm": case "python": case "python3": case "tsc":
      // npm ls thì không: .npmrc của repo chọn được máy chủ và đưa biến môi trường vào địa chỉ của nó.
      return args.length === 1 && /^(--version|-v|-V)$/.test(one);
    // printf -v 'a[$(lệnh)]' chạy lệnh trong chỉ số; %n cũng ghi vào biến.
    case "printf": return !!args.length && !args[0].glob && !/^-|%[^%a-zA-Z]*n/.test(one);
    case "test": return args.length === 2 && /^-[efdsrwx]$/.test(one) && !args[1].glob;
    // Chỉ in dòng: 1,80p hay 12p. Lệnh khác của sed ghi tệp và chạy chương trình được.
    case "sed":
      return args.length > 1 && one === "-n" && args[1].s.split(";").every((x) => /^(\d+|\$)(,(\d+|\$))?p$/.test(x))
        && flagsOk(args.slice(2), {});
    // date 0102… đặt lại giờ máy; chỉ nhận chuỗi định dạng.
    case "date": return args.every((x) => /^\+/.test(x.s) || /^-(u|R|I\w*|-utc|-iso-8601(=\w+)?)$/.test(x.s));
    case "cd": return args.length === 1 && !args[0].glob && !/^-/.test(one) && !UP.test(one)
      && !/^\/[^/]*\/?$/.test(tidy(one));
    // jq đọc được biến môi trường bằng env, $ENV và nạp được mô-đun của repo. .env là một trường của dữ liệu.
    case "jq": if (args.some((x) => /(?<![.\w])env\b|\bENV\b|\b(include|import)\b/.test(x.s))) return false; break;
  }
  return ANY.has(name) || (Object.hasOwn(FLAGS, name) && flagsOk(args, FLAGS[name]));
}

/** Lệnh chắc chắn chỉ đọc. Không chắc thì false (sẽ hỏi). */
export function readOnlyCmd(cmd: string): boolean {
  const { parts } = parseCmd(cmd);
  if (!parts || !parts.every(partOk)) return false;
  const cd = parts.findIndex((p) => p[0].s === "cd");
  // Vào thư mục lạ rồi gọi git: git đọc cấu hình ở đó, và cấu hình chỉ được định chương trình để chạy. Đã đổi chỗ thì
  // cũng không biết ../ là đâu nữa.
  return cd < 0 || parts.slice(cd + 1).every((p) => p[0].s !== "git" && !p.some((x) => UP.test(x.s)));
}

// Chương trình mà cờ và tham số không đổi hẳn việc nó làm. node và python thì có (-e chạy mã bất kỳ), cp và mv thì
// tham số chính là thứ bị ghi đè.
const SHARED = new Set(list("mkdir touch tsc eslint prettier jest vitest pytest ruff mypy"));
const SHARED_SUB: Record<string, Set<string>> = {
  git: new Set(["add", "commit"]), go: new Set(list("test build vet fmt")),
  cargo: new Set(list("test build check fmt clippy")),
  ...Object.fromEntries(["npm", "pnpm", "yarn", "bun"].map((x) => [x, new Set(list("test t install i ci add"))])),
};
// Cờ chọn chương trình hay thư mục khác cho trình quản lý gói, và cờ của go, cargo chỉ định chương trình để chạy.
const REROUTE = new RegExp("^(--(script-shell|shell|node-options|prefix|cwd|dir|userconfig|globalconfig|location"
  + "|global|config)|-[cCg]|--?(exec|toolexec|vettool)\\b)");
/** Khóa "luôn cho phép trong phiên này". Chỉ các chương trình ở trên dùng chung một khóa (vd. mọi lệnh npm test);
 *  còn lại, và mọi lệnh kéo theo lệnh khác, ghi ra tệp bằng > hay có chỗ không đọc chắc được, thì chỉ đúng lệnh đó:
 *  đã cho phép "npm test" không có nghĩa là cho phép "npm test; rm -rf src", "npm test > a.ts" hay "npm run deploy". */
export function cmdKey(cmd: string): string {
  const c = trim(cmd), words = c.split(/[ \t]+/), exact = `bash:=${c}`, [name, sub = "", script = ""] = words;
  const p = parseCmd(c);
  const reroute = name !== "git" && words.some((x) => REROUTE.test(x.replace(/["'\\]/g, "")));
  if (!p.parts || p.chained || reroute) return exact;
  if (SHARED.has(name)) return `bash:${name}`;
  if (Object.hasOwn(SHARED_SUB, name) && SHARED_SUB[name].has(sub)) return `bash:${name} ${sub}`;
  if (name === "npx" && SHARED.has(sub)) return `bash:npx ${sub}`;
  const run = /^(npm|pnpm|yarn|bun)$/.test(name) && sub === "run" && /^\w[\w:.-]*$/.test(script);
  return run ? `bash:${name} run ${script}` : exact;
}

// Chỉ tính khi nó đứng ở chỗ của một lệnh: "grep curl src" chỉ tìm chữ curl.
const FETCH = new RegExp("(?:^|[(`\"'{]|\\b(?:sudo|xargs|time|exec|then|do|else|\\w+=\\S*)\\s)\\s*(?:[\\w./-]*/)?"
  + "(?:curl|wget|https?|xh|lynx|w3m|elinks|aria2c|gh|glab)\\s+\\S");
const HERE = /(?:^|[\s"'=])(?:localhost|[\w-]+\.localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1\])(?=[:/\s"']|$)/i;
/** Lệnh đọc nội dung từ mạng về (curl, wget, gh…): chữ đó do người lạ viết. Gọi máy chủ thử ở localhost thì không tính;
 *  repo của người dùng (git clone, pull) cũng không, vì phiên nào làm việc với repo cũng cần. */
export function fetchesWeb(cmd: string): boolean {
  return cmd.split(/[;&|\n]+/).some((part) => {
    if (!FETCH.test(part)) return false;
    const hosts = [...part.matchAll(/\bhttps?:\/\/(?:[^\s/@"'`]*@)?([^\s/?#"'`]+)/gi)].map((m) => m[1]);
    return hosts.length ? hosts.some((h) => !HERE.test(h)) : !HERE.test(part);
  });
}
