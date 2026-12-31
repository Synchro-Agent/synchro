// Đọc màn hình đăng nhập của CLI chạy trong terminal giả (cli_auth.ts): dựng lại đúng những gì người ngồi trước
// terminal sẽ thấy, rồi cho biết cần bấm phím gì. CLI chỉ vẽ lại vài ô khi con trỏ đổi dòng, nên nối các chữ đã in ra
// không cho biết mục nào đang được chọn. Nhận menu theo cấu trúc chứ không theo câu chữ: hãng đổi lời ở bản sau vẫn
// đăng nhập được. Toàn hàm thuần, không đụng tiến trình nào.
import "server-only";

const ROWS = 50; // khớp với cli_runtime.ts: stty rows 50
const TOKEN = new RegExp([
  String.raw`\x1b\[([?<=>!]?)([0-9;:]*)[ -/]*([@-~])`,
  String.raw`\x1b[\]P^_X][^\x07\x1b]*(?:\x07|\x1b\\)`,
  String.raw`\x1b[()*+#%][0-9A-Za-z]`, String.raw`\x1b([0-9A-Za-z=>])`,
  // Mã điều khiển đang in dở ở cuối đầu ra: bỏ qua, lần đọc sau sẽ đủ.
  String.raw`\x1b(?:\[[0-9;:?<=>! -/]*|[\]P^_X][^\x07\x1b]*\x1b?|[()*+#%])?$`,
  String.raw`[\x00-\x1f\x7f]`, String.raw`[^\x00-\x1f\x7f]+`,
].join("|"), "g");

/** Các dòng đang hiện trên màn hình sau khi in hết `raw`. Dòng dài không tự gập: link đăng nhập giữ nguyên một dòng. */
export function screenOf(raw: string): string[] {
  let rows: string[][] = [[]], y = 0, x = 0, saved = [0, 0], prev = " ";
  const line = (n = y) => { while (rows.length <= n) rows.push([]); return rows[n]; };
  const fill = (r: string[], from: number, to: number) => { for (let i = from; i < to; i++) r[i] = " "; };
  const down = () => { if (y < ROWS - 1) y++; else { line(); rows.shift(); } };
  const clear = () => { rows = [[]]; };
  const put = (ch: string) => { const r = line(); if (r.length < x) fill(r, r.length, x); r[x++] = prev = ch; };
  const csi = (mark: string, args: string, cmd: string) => {
    if (mark === "?" && /^(?:47|1047|1049)$/.test(args) && (cmd === "h" || cmd === "l")) { clear(); y = x = 0; return; }
    if (mark) return;
    const a = args.split(/[;:]/).map(Number), n = Math.min(Math.max(a[0] || 1, 1), 1000), k = a[0] || 0;
    const row = (v: number) => Math.min(Math.max(v, 0), ROWS - 1);
    if (cmd === "A" || cmd === "F") y = row(y - n);
    if (cmd === "B" || cmd === "E" || cmd === "e") y = row(y + n);
    if (cmd === "E" || cmd === "F") x = 0;
    if (cmd === "C" || cmd === "a") x += n;
    if (cmd === "D") x = Math.max(0, x - n);
    if (cmd === "G" || cmd === "`") x = n - 1;
    if (cmd === "d") y = row(n - 1);
    if (cmd === "H" || cmd === "f") { y = row(n - 1); x = Math.max((a[1] || 1) - 1, 0); }
    if (cmd === "K" && k === 0) line().length = Math.min(line().length, x);
    if (cmd === "K" && k > 0) fill(line(), 0, k === 2 ? line().length : x + 1);
    if (cmd === "J") {
      if (k === 2) clear();
      // 3 chỉ xóa phần đã cuộn khỏi màn hình (CLI làm vậy khi đổi cỡ cửa sổ), chữ đang hiện giữ nguyên.
      else if (k === 3) return;
      else if (k === 1) { for (let i = 0; i < y; i++) rows[i] = []; fill(line(), 0, x + 1); }
      else { line().length = Math.min(line().length, x); rows.length = y + 1; }
    }
    if (cmd === "X") fill(line(), x, x + n);
    if (cmd === "P") line().splice(x, n);
    if (cmd === "@") line().splice(x, 0, ...Array<string>(n).fill(" "));
    if (cmd === "L") {
      line();
      rows.splice(y, 0, ...Array.from({ length: Math.min(n, ROWS) }, () => []));
      rows.length = Math.min(rows.length, ROWS);
    }
    if (cmd === "M") rows.splice(y, n);
    if (cmd === "b") for (let i = 0; i < n; i++) put(prev);
    if (cmd === "s") saved = [y, x];
    if (cmd === "u") [y, x] = saved;
  };
  for (const m of raw.matchAll(TOKEN)) {
    const t = m[0];
    if (m[3]) csi(m[1], m[2], m[3]);
    else if (m[4]) {
      if (m[4] === "7") saved = [y, x];
      if (m[4] === "8") [y, x] = saved;
      if (m[4] === "D" || m[4] === "E") down();
      if (m[4] === "E") x = 0;
      if (m[4] === "M") { if (y) y--; else rows.unshift([]); }
      if (m[4] === "c") { clear(); y = x = 0; }
    } else if (t === "\n") down();
    else if (t === "\r") x = 0;
    else if (t === "\b") x = Math.max(0, x - 1);
    else if (t === "\t") x = (Math.floor(x / 8) + 1) * 8;
    else if (t[0] >= " " && t !== "\x7f") for (const ch of t) put(ch);
  }
  return Array.from(rows, (r) => Array.from(r, (c) => c ?? " ").join("").trimEnd());
}

/** Bỏ viền khung quanh chữ, giữ nguyên cột của chữ. */
const unbox = (l: string) => l.replace(/^(\s*)[│┃║▌]/, "$1 ").replace(/\s*[│┃║▐]\s*$/, "")
  .replace(/^[\s─━═╌╭╮╰╯┌┐└┘├┤]+$/, "");

// ---------------------------------------------------------------- link đăng nhập
const LINK_OSC8 = /\x1b\]8;[^;\x07\x1b]*;(https?:\/\/[^\x07\x1b\s]+)(?:\x07|\x1b\\)/g;
// Dòng đứng một mình không phải phần tiếp theo của link: "Waiting...", "code:", "Cancel", một link khác.
const LINK_PART = /^[\w%&=.~:/?#[\]@!$'()*+,;-]+$/;
const NOT_LINK_PART = /^[A-Z][a-z]{2,}$|[:…]$|\.{2,}$|^https?:|^[-=~*.]+$/;
/**
 * Dòng `next` có phải đoạn tiếp của link kết thúc ở `row`. CLI tự ngắt dòng theo bề rộng của nó, nên mọi đoạn trừ đoạn
 * cuối dài bằng nhau (`width`: cột kết thúc của đoạn trước, 0 khi mới có một đoạn). Mới có một đoạn thì chưa biết bề
 * rộng: chỉ nối khi dòng sau cũng đầy tới cột đó hoặc mang ký hiệu của link; một chữ trần ("or") không phải link.
 */
function continues(row: string, next: string, width: number): boolean {
  const part = next.trim();
  if (!LINK_PART.test(part) || NOT_LINK_PART.test(part)) return false;
  // Không từ nào dài tới 20 chữ mà đứng một mình một dòng: đó là phần đuôi của link (chữ ký của link xác minh).
  if (part.length >= 20) return true;
  // Thư viện terminal hay ngắt sau dấu gạch nối (mã ứng dụng của Google có dấu này): các đoạn khi đó dài ngắn khác nhau.
  if (row.endsWith("-")) return true;
  return width ? row.length === width : next.length === row.length || (next.length < row.length && /[=&%]/.test(part));
}
/**
 * Chữ để tìm link đăng nhập: link nằm trong siêu liên kết của terminal (OSC 8; chữ hiện ra có thể chỉ là "Bấm vào đây"
 * hay link bị cắt bớt) đứng trước, rồi tới màn hình với các link bị ngắt qua nhiều dòng đã nối lại.
 */
export function linkText(raw: string, screen = screenOf(raw)): string {
  const out = [...raw.matchAll(LINK_OSC8)].map((m) => m[1]);
  const rows = screen.map(unbox);
  for (let i = 0; i < rows.length; i++) {
    let link = rows[i];
    if (/https?:\/\/\S{32,}$/.test(link)) {
      for (let width = 0; rows[i + 1] && continues(rows[i], rows[i + 1], width); i++) {
        width = rows[i].length;
        link += rows[i + 1].trim();
      }
    }
    out.push(link);
  }
  return out.join("\n");
}

// ---------------------------------------------------------------- menu
const MARK = "[>❯›▸►▶➜→●◉]";
const FOOTER = new RegExp(String.raw`\benter\b.*\b(?:select|choose|confirm|continue|submit)`
  + String.raw`|\b(?:select|choose|confirm)\b.*\benter\b|↑\s*/?\s*↓`, "i");
const PRESS = new RegExp(String.raw`\bpress\s+(?:the\s+)?(?:enter|return|any key)\b(?:\s+key)?\s+to\s+`
  + String.raw`(?:open|continue|proceed|sign|log|start|launch|begin)`, "i");
// Màn hình nói về đăng nhập. Chữ "google", "browser", "account" trần không tính: câu xin quyền cũng hay có chúng.
const LOGIN = new RegExp(String.raw`\b(?:log|sign)(?:ged|ed|ging|ing)?[ -]?in\b|\bauth(?:enticat\w*|ori[sz]ation)?\b`
  + String.raw`|\baccount type\b|\b(?:type of|(?:choose|select|pick) (?:an?|your)) (?:google )?account\b`, "i");
// Mục tự nó là một cách đăng nhập, dù tựa đề của menu không nói gì.
const LOGIN_OPTION = new RegExp(String.raw`^(?:(?:continue|sign in|log in|login) with|use) (?:an? |your )?`
  + String.raw`(?:personal )?(?:google|email|enterprise sso|sso)\b|^google oauth\b|^(?:personal |your )?google account$`, "i");
// Điều chỉ chính người dùng được trả lời: điều khoản, chia sẻ dữ liệu, tin cậy thư mục, giao diện, ô đánh dấu.
const PERSONAL_CHOICE = new RegExp(String.raw`\bterms\b|privacy|\bpolicy\b|\bagree|\baccept|consent|data use`
  + String.raw`|help improve|telemetry|colou?r scheme|\btheme\b|\btrust\b|licen[cs]e|\[[ xX✓✔]\]`, "i");
// Lời xin phép rộng hơn, chỉ xét trước khi đăng nhập: màn hình chat sau đó có thể có các chữ này trong mẹo sử dụng.
const PERMISSION = new RegExp(String.raw`\ballow|\bshar(?:e|es|ing)\b|\bimprov|\b(?:usage|diagnostic|personal) data\b`
  + String.raw`|\bpermission|\bopt[ -]?(?:in|out)\b|\bcollect`, "i");
// Câu hỏi có / không là câu hỏi ý kiến, không phải menu chọn cách đăng nhập.
const YES_NO = new RegExp(String.raw`^(?:yes|no|allow|deny|accept|agree|decline|i (?:accept|agree|do)|ok|okay`
  + String.raw`|continue|proceed)\b(?! with\b)`, "i");
const PAID = /\bupgrade\b|\bpurchase\b|\bbuy\b|\bsubscribe\b|\bpaid\b|billing|[$€£]\s?\d/i;
const LEAVE = /^(?:exit|quit|cancel|(?:go )?back|no)\b/i;
const NOT_PERSONAL = new RegExp(String.raw`enterprise|\bsso\b|\bsaml\b|workspace|organi[sz]ation|business|\bwork\b`
  + String.raw`|school|cloud|project|vertex|api[ _-]?key|service account|\btoken\b`, "i");

type Menu = { title: string; options: string[]; cur: number; footer: boolean; after: string[] };
type Item = { row: number; text: string; picked: boolean };
const NUMBERED = new RegExp(String.raw`^\s*(${MARK}?)\s*(\d{1,2})[.)]\s+(\S.*)$`);
const MARKED = new RegExp(String.raw`^\s*${MARK}\s+\S`);
const INDENT = new RegExp(String.raw`^\s*(?:${MARK}|[○◯◦])?\s*`);

/** Các mục đánh số 1, 2, 3… của danh sách thấp nhất; giữa hai mục có thể có một hai dòng giải thích. */
function numberedItems(rows: string[]): Item[] {
  const items: Item[] = [], first = rows.findLastIndex((l) => NUMBERED.exec(l)?.[2] === "1");
  for (let i = first; i >= 0 && i < rows.length && i <= (items.at(-1)?.row ?? i) + 3; i++) {
    const m = NUMBERED.exec(rows[i]);
    if (m && Number(m[2]) === items.length + 1) items.push({ row: i, text: m[3].trim(), picked: !!m[1] });
  }
  return items;
}
/** Danh sách không đánh số: các dòng liền nhau thẳng cột với dòng có dấu chọn, phía trên dòng nhắc phím. */
function plainItems(rows: string[]): Item[] {
  const foot = rows.findLastIndex((l) => FOOTER.test(l));
  const mark = rows.findLastIndex((l, i) => i < foot && MARKED.test(l));
  if (mark < 0) return [];
  const col = (l: string) => INDENT.exec(l)![0].length;
  const same = (i: number) => i >= 0 && i < foot && !!rows[i].trim() && col(rows[i]) === col(rows[mark]);
  let from = mark, to = mark;
  while (same(from - 1)) from--;
  while (same(to + 1)) to++;
  return rows.slice(from, to + 1)
    .map((l, i) => ({ row: from + i, text: l.slice(col(l)).trim(), picked: from + i === mark }));
}
/** Menu nằm thấp nhất trên màn hình (menu đã chọn xong có khi vẫn còn hiện ở phía trên). */
function findMenu(rows: string[]): Menu | null {
  const num = numberedItems(rows), plain = plainItems(rows);
  const items = num.length < 2 || (plain.length > 1 && plain[0].row > num.at(-1)!.row) ? plain : num;
  if (items.length < 2) return null;
  const top = items[0].row, end = items.at(-1)!.row, title: string[] = [];
  let up = top - 1;
  while (up > top - 3 && up >= 0 && !rows[up].trim()) up--;
  for (; title.length < 4 && rows[up]?.trim() && !FOOTER.test(rows[up]) && !NUMBERED.test(rows[up]); up--) {
    title.unshift(rows[up].trim());
  }
  const after = rows.slice(end + 1).map((l) => l.trim()).filter(Boolean);
  return {
    title: title.join(" "), options: items.map((x) => x.text), cur: items.findIndex((x) => x.picked),
    footer: after.some((l) => FOOTER.test(l)), after,
  };
}

/** Mục là tài khoản Google cá nhân; không mục nào nói rõ thì mục đầu dùng được. -1: chỉ còn mục trả phí hay thoát. */
export function pickOption(options: string[]): number {
  const usable = options.map((o, i) => ({ o, i })).filter(({ o }) => !PAID.test(o) && !LEAVE.test(o));
  const own = usable.filter(({ o }) => !NOT_PERSONAL.test(o));
  const best = own.find(({ o }) => /google/i.test(o)) ?? own.find(({ o }) => /personal|individual|\bfree\b/i.test(o));
  return (best ?? own[0] ?? usable[0])?.i ?? -1;
}

/** Cả màn hình đang hiện, không chỉ vài dòng sát menu: điều khoản thường cách menu một dòng trống hay dài cả trang. */
const seeksConsent = (rows: string[]) => {
  const all = rows.map((l) => l.trim()).filter(Boolean).join(" ");
  return PERSONAL_CHOICE.test(all) || PERMISSION.test(all);
};
/** Menu chắc chắn đang hỏi cách đăng nhập hay loại tài khoản, không phải một câu hỏi khác có nhắc tới Google. */
const asksHow = (menu: Menu) => !PAID.test(menu.title) && !menu.options.some((o) => YES_NO.test(o))
  && (LOGIN.test(menu.title) || menu.options.some((o) => LOGIN_OPTION.test(o)));

/**
 * Việc cần làm trên màn hình đang chờ trước khi có link đăng nhập.
 * id: màn hình nào (không kể mục đang chọn); at: đúng trạng thái đang hiện; key: phím cần bấm, null là câu hỏi Synchro
 * không được trả lời thay người dùng (hoặc không biết chắc đang chọn mục nào).
 * cur: mục đang chọn; nudge: phím mũi tên dời con trỏ sang mục cạnh, để biết CLI đã đọc bàn phím chưa trước khi Enter.
 */
export type Step = { id: string; at: string; key: string | null; cur?: number; nudge?: string };
export function loginStep(screen: string[]): Step | null {
  const rows = screen.map(unbox), menu = findMenu(rows), consent = seeksConsent(rows);
  let step: Step | null = null;
  if (menu && (menu.footer || menu.cur >= 0)) {
    const id = [menu.title, ...menu.options].join("\n"), at = [id, menu.cur, ...menu.after].join("\n");
    const want = pickOption(menu.options), cur = menu.cur < 0 && want === 0 ? 0 : menu.cur;
    const ours = !consent && asksHow(menu) && want >= 0 && cur >= 0;
    const nudge = menu.cur < 0 ? undefined : cur + 1 < menu.options.length ? "\x1b[B" : "\x1b[A";
    step = { id, at, key: !ours ? null : cur === want ? "\r" : cur < want ? "\x1b[B" : "\x1b[A", cur, nudge };
  }
  // "Press Enter to open the browser" in dưới menu đã chọn xong. Còn phải đổi mục thì dòng đó là chú thích của menu.
  const lines = rows.map((l) => l.trim()).filter(Boolean), tail = lines.slice(-6);
  const press = tail.slice(-3).find((l) => PRESS.test(l));
  if (!press || (step && step.key !== "\r")) return step;
  if (menu && menu.after.findIndex((l) => FOOTER.test(l) || PRESS.test(l)) === menu.after.indexOf(press)) return step;
  const text = tail.join("\n");
  if (consent) return { id: press, at: text, key: null };
  return LOGIN.test(text) ? { id: press, at: text, key: "\r" } : step;
}

/** Màn hình đang hỏi người dùng (làm quen, điều khoản, một menu bất kỳ): không được gõ gì vào đó. */
export function asksUser(screen: string[]): boolean {
  // Link đăng nhập còn trên màn hình có tham số "prompt=consent": đó không phải một câu xin đồng ý.
  const rows = screen.map((l) => unbox(l).replace(/https?:\/\/\S+/g, "")), menu = findMenu(rows);
  return (!!menu && menu.after.length <= 3) || PERSONAL_CHOICE.test(rows.filter((l) => l.trim()).slice(-15).join("\n"));
}

/**
 * Màn hình sau khi dán mã khi hãng đòi chủ tài khoản xác minh trước ("Verification links expire after a few minutes.
 * Select Retry after verifying…"). Trả lời ở trang của hãng là việc của người dùng; ở đây chỉ cần biết con trỏ đang ở
 * mục nào và bấm phím gì để tới mục kiểm tra lại (null: không biết mục nào đang chọn).
 */
export function accountCheck(screen: string[]): { cur: number; key: string | null } | null {
  const rows = screen.map((l) => unbox(l).replace(/https?:\/\/\S+/g, "")), menu = findMenu(rows);
  const want = menu?.footer ? menu.options.findIndex((o) => /^(?:retry|try again|check again)\b/i.test(o)) : -1;
  if (!menu || want < 0 || !/\bverif(?:y|ying|ied|ication)\b/i.test(rows.join(" "))) return null;
  const { cur } = menu;
  return { cur, key: cur < 0 ? null : cur === want ? "\r" : cur < want ? "\x1b[B" : "\x1b[A" };
}

// ---------------------------------------------------------------- câu báo lỗi của hãng
const TROUBLE = new RegExp(String.raw`expired|invalid|denied|declined|fail|error|unable|can(?:no|['’])t|limit`
  + String.raw`|not (?:eligible|supported|available|allowed|found)|timed? ?out`, "i");
const ABOUT_LOGIN = new RegExp(String.raw`\bcode\b|token|account|\b(?:log|sign)[ -]?in|auth|eligible|region|country`
  + String.raw`|quota|limit|network|connect|timed? ?out|request|organi[sz]ation|\bplan\b|subscription`, "i");
// Mã hay khóa lẫn trong câu: chữ trộn với số, hoặc một chuỗi liền quá dài. redact() chỉ biết các dạng khóa có sẵn.
const SECRET_LIKE = new RegExp(String.raw`(?<![\w-])(?!oauth2?\b|\d+-(?:minute|hour|day|week|month)s?\b)`
  + String.raw`(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{4,}|[\w-]{21,}`, "i");
/**
 * Câu lỗi của hãng đọc được ("Device code expired."), hoặc null. Người dùng không bao giờ thấy chữ thô của terminal: có
 * đường dẫn, link, ký hiệu vẽ khung, tên hàm, chỗ đã che, hay có nhiều câu lỗi khác nhau thì coi như không có.
 */
export function vendorSentence(text: string): string | null {
  const hits = new Set<string>();
  for (const l of text.split("\n").map((s) => unbox(s).trim()).filter(Boolean).slice(-12)) {
    const s = l.replace(/^[^\p{L}\p{N}]+/u, "").replace(/\s*Press (?:Enter|any key) to .*$/i, "")
      .replace(/^error:\s*/i, "").split(/(?<=[.!?])\s/)[0].trim();
    if (s.length < 8 || s.length > 200 || !/\s/.test(s) || !TROUBLE.test(s) || !ABOUT_LOGIN.test(s)) continue;
    if (!/^[\p{L}\p{N}\s.,:;'"’“”()%&?!-]+$/u.test(s)) continue;
    if (/\w[.:_]\w|panic|runtime|exception|undefined/i.test(s) || SECRET_LIKE.test(s)) continue;
    hits.add(s[0].toUpperCase() + s.slice(1));
  }
  return hits.size === 1 ? [...hits][0] : null;
}
