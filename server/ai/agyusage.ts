// Đọc hạn mức gói Google qua Antigravity CLI. Từ bản 1.5.22 có lệnh riêng `agy usage --json`, từ 1.2.15 có
// `agy -p "/usage"`: hai cách đó chạy vài giây, không mở phiên chat, không tốn hạn mức. Bản cũ hơn, hay khi lệnh không
// trả số, thì mở agy trong terminal giả, gõ /usage rồi đọc màn hình. Màn hình nhận theo cấu trúc, không theo câu chữ;
// Synchro không bao giờ bấm phím vào một câu hỏi dành cho người dùng.
import "server-only";
import path from "node:path";
import { AGY_GROUPS } from "../../shared/usagenext";
import { agySignedOut, engineEnvReady, safeScope, status } from "./cli_auth";
import { engineHome, find, makeDir, runCli, spawnCli } from "./cli_runtime";
import { asksUser, screenOf } from "./cli_screen";
import type { PlanStep } from "./planstore";
import type { PlanWindow } from "./subs";

const JSON_MS = 12_000, SCREEN_MS = 20_000, STILL_MS = 5000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- cửa sổ hạn mức
type Kind = PlanWindow["kind"];
const HOURS = /\b(?:five|5)[ -]?h(?:ou)?rs?\b|\b5h\b|\bsession\b/i;
const WEEK = /\bweek(?:ly)?\b|\b(?:seven|7)[ -]?d(?:ays?)?\b/i;
const OTHER_SPAN = /\b(?:daily|monthly|month|(?:24|twenty-four)[ -]?h(?:ou)?rs?)\b/i;
const kindFrom = (s: string): Kind => (WEEK.test(s) ? "weekly" : HOURS.test(s) ? "session" : "other");

/** Nhóm model. Hãng đổi tên nhóm thì hai nhóm chính vẫn nhận ra; model có hạn mức riêng giữ tên hãng đặt. */
function groupOf(name: string, id = ""): { gid: string; group?: string } {
  const clean = name.replace(/[^\p{L}\p{N} .&+/()-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (/^3p\b|third/i.test(id) || /claude|\bgpt|third[ -]?party/i.test(clean)) {
    return { gid: "other", group: AGY_GROUPS.other };
  }
  if (/gemini/i.test(clean) && !/\d/.test(clean)) return { gid: "gemini", group: AGY_GROUPS.gemini };
  if (!clean) return /^gemini-(?:5h|weekly)/i.test(id) ? { gid: "gemini", group: AGY_GROUPS.gemini } : { gid: "all" };
  return { gid: clean.toLowerCase().replace(/[^a-z0-9]+/g, "-"), group: clean };
}
/** used: phần trăm đã dùng, không có khi hãng chỉ báo số lượt còn lại. */
function win(g: { gid: string; group?: string }, span: string, used?: number, resetsAt?: number): PlanWindow {
  const kind = kindFrom(span);
  const pct = used === undefined ? undefined : Math.max(0, Math.min(100, Math.round(used * 100) / 100));
  const own = span.replace(/\b(?:limit|quota|usage|remaining|left|used)\b.*$/i, "").replace(/[^\p{L}\p{N} -]/gu, "")
    .trim().slice(0, 40).replace(/^./, (c) => c.toUpperCase()) || "Limit";
  const base = kind === "weekly" ? "Weekly" : "Current session";
  const month = kind === "other" && /month/i.test(span);
  return {
    window: month ? `${g.gid}:month` : `${g.gid}_${kind === "other" ? own.toLowerCase().replace(/\s+/g, "-") : kind}`,
    label: kind === "other" ? own : base + (g.group ? ` · ${g.group}` : ""), kind, group: g.group, usedPct: pct,
    status: pct === undefined ? "allowed" : pct >= 100 ? "rejected" : pct >= 80 ? "allowed_warning" : "allowed",
    ...(resetsAt ? { resetsAt } : {}),
  };
}

type Json = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown) => (typeof v === "string" ? v : "");
/** Phần trăm đã dùng của một mục, từ bất kỳ cách ghi nào: phần còn lại hay đã dùng, theo tỉ lệ hay phần trăm. */
function usedOf(b: Json): number | undefined {
  const left = num(b.remaining_fraction), used = num(b.used_fraction);
  if (left !== undefined) return (1 - left) * 100;
  if (used !== undefined) return used * 100;
  const leftPct = num(b.remaining_percentage) ?? num(b.remaining_percent);
  if (leftPct !== undefined) return 100 - leftPct;
  return num(b.used_percentage) ?? num(b.used_percent) ?? (num(b.remaining_amount) === 0 ? 100 : undefined);
}
/**
 * Bảng hạn mức dạng JSON: mục nào có phần còn lại, đã dùng hay số lượt còn lại là một cửa sổ, tên của mục cha gần nhất
 * là nhóm model. Không dựa vào đường dẫn cố định: bản mới đổi chỗ bọc ngoài thì vẫn đọc được. null: không phải JSON.
 */
export function agyJson(out: string): PlanWindow[] | null {
  const from = out.indexOf("{"), to = out.lastIndexOf("}");
  let root: unknown;
  try { root = JSON.parse(out.slice(from, to + 1)); } catch { return null; } // chữ thường: bên gọi đọc như màn hình
  const found = new Map<string, PlanWindow>();
  const walk = (v: unknown, key: string, group: string) => {
    if (Array.isArray(v)) { for (const x of v) walk(x, key, group); return; }
    if (!v || typeof v !== "object") return;
    const o = v as Json, id = str(o.id) || key, used = usedOf(o), counted = num(o.remaining_amount) !== undefined;
    if (used !== undefined || counted) {
      if (o.disabled === true) return;
      // Cửa sổ chưa dùng lần nào có thể mang mốc năm 1970: không phải giờ đặt lại.
      const iso = Date.parse(str(o.reset_time)), secs = num(o.reset_in_seconds);
      const reset = iso > Date.UTC(2020, 0) ? iso : secs && secs > 0 ? Date.now() + secs * 1000 : undefined;
      const span = [str(o.window), str(o.name), id.replace(/[-_]/g, " ")].find((s) => kindFrom(s) !== "other"
        || OTHER_SPAN.test(s)) ?? (str(o.name) || str(o.window) || id);
      const w = win(groupOf(group, id), span, used, reset);
      found.set(w.window, w);
      return;
    }
    const inner = str(o.name) && Object.values(o).some(Array.isArray) ? str(o.name) : group;
    for (const [k, x] of Object.entries(o)) walk(x, k, inner);
  };
  walk(root, "", "");
  return [...found.values()];
}

const DUR = /(\d+)\s*(d|days?|h|hrs?|hours?|m|mins?|minutes?)\b/gi;
function duration(s: string): number {
  let ms = 0;
  for (const [, n, u] of s.matchAll(DUR)) {
    ms += Number(n) * (/^d/i.test(u) ? 86_400_000 : /^h/i.test(u) ? 3_600_000 : 60_000);
  }
  return ms;
}
const RESET = /\b(?:refresh|reset|renew)(?:es|s)?\b\s*:?\s*(.*)$/i;
const PCT = /(\d+(?:\.\d+)?)\s*%\s*(used|consumed|left|remaining|available)?/i;
const SAYS_USED = /\b(?:used|consumed)\b/i, SAYS_LEFT = /\b(?:remaining|left|available)\b/i;
const LIMIT_WORD = /\b(?:limit|quota|window|usage|remaining|left|used)\b|%/i;
const NOT_GROUP = /[%,?]|\b(?:quota|usage|account|plan)\b/i;
const HEAD = /gemini|claude|\bgpt|\bmodels?\b|third[ -]?party/i;
/**
 * Bảng hạn mức dạng chữ: tên nhóm model, rồi mỗi cửa sổ một nhãn (phiên 5 giờ, tuần…), một phần trăm và giờ đặt lại,
 * trên một dòng hay vài dòng. Nhận cả "còn lại" lẫn "đã dùng"; không ghi gì thì là phần còn lại, như mọi bản tới nay.
 */
export function agyWindows(text: string): PlanWindow[] {
  const found = new Map<string, PlanWindow>();
  const usedMode = SAYS_USED.test(text) && !SAYS_LEFT.test(text);
  let g: ReturnType<typeof groupOf> = groupOf(""), span = "", last: PlanWindow | null = null, above = "";
  for (const raw of text.split("\n")) {
    const line = raw.replace(/[│┃║▌▐└├╭╰─━═█▓▒░▏▎▍▋▊▉■□▪▫●○•*#[\]]/g, " ").replace(/\s+/g, " ").trim();
    if (!line || /within this group/i.test(line)) continue;
    const reset = RESET.exec(line), main = reset ? line.slice(0, reset.index) : line;
    const at = Math.min(...[HOURS, WEEK, OTHER_SPAN].map((re) => main.search(re)).filter((i) => i >= 0));
    const named = Number.isFinite(at) && (LIMIT_WORD.test(main) || main.length <= 24);
    const head = named ? main.slice(0, at) : main, title = head.length <= 60 && !NOT_GROUP.test(head);
    if (HEAD.test(head) && title) {
      g = groupOf(head);
      span = ""; last = null;
    }
    if (named) {
      span = main.slice(at); last = null;
      // Nhóm mang tên chưa từng thấy: nhãn của nhóm trước lặp lại thì dòng ngay trên nó là tên nhóm mới.
      if (above && found.has(win(g, span).window)) g = groupOf(above);
    }
    above = !named && !reset && title ? main : "";
    if (span && !last) {
      const rest = named ? main.slice(at) : main, m = PCT.exec(rest), n = Number(m?.[1]);
      const says = m?.[2] || (m ? rest.replace(m[0], " ") : "");
      const count = /\b(\d+)\s+(?:requests?\s+)?(?:remaining|left)\b/i.exec(rest);
      const by = [says, span].find((t) => SAYS_LEFT.test(t) || SAYS_USED.test(t));
      const isUsed = by ? !SAYS_LEFT.test(by) : usedMode;
      if (m) last = win(g, span, isUsed ? n : 100 - n);
      else if (/exhausted|limit reached/i.test(rest)) last = win(g, span, 100);
      else if (count) last = win(g, span, count[1] === "0" ? 100 : undefined);
      if (last) found.set(last.window, last);
    }
    if (reset && last && !last.resetsAt) {
      const ms = duration(reset[1]), iso = /\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:?\d\d)?/.exec(reset[1])?.[0];
      const t = ms ? Date.now() + ms : iso ? Date.parse(iso) : 0;
      if (t > Date.UTC(2020, 0)) last.resetsAt = t;
    }
  }
  // Bảng đã chia nhóm thì cửa sổ không thuộc nhóm nào là chữ của thanh trạng thái, không phải hạn mức.
  const all = [...found.values()];
  return all.some((w) => w.group) ? all.filter((w) => w.group) : all;
}

// ---------------------------------------------------------------- màn hình đang chờ gì
const PRESS_KEY =
  /[[(][yn]\/[yn][\])]|\(y\)es|\bupdate now\b|\bpress (?:any key|(?:enter|return|y|n)\b(?! to (?:send|submit)))/i;
const FIRST_RUN = /colou?r scheme|\btheme\b|\bterms\b|privacy|help improve|data use|telemetry|\bconsent\b/i;
const LOADING = /loading|fetching|signing in|connecting|initiali[sz]ing|please wait/i;
// Dòng có dấu nhắc, kèm chữ đứng sau dấu. Một câu hỏi trả lời bằng cách gõ, một mục menu đang chọn và ô chat trông gần
// như nhau: chỉ coi là ô chat khi có bằng chứng (chữ mờ của ô chat, dòng nhắc phím tắt, khung viền quanh ô).
const LINE = /^\s*[│┃║]?\s*[>❯›]\s*(.*?)[\s█▌▏▎_]*[│┃║]?\s*$/;
const CHAT_EMPTY = /^(?:ask anything|type (?:your|a) (?:message|prompt|question|request))\b/i;
const CHAT_HINT = /\? for shortcuts|\/ for commands/i;
const RULE = /^\s*[╭┌┏╔├]?[─━═╌]{3,}[╮┐┓╗┤╯┘┛╝]?\s*$|^\s*[╰└┗╚][─━═╌]{3,}[╯┘┛╝]\s*$/;
// Câu hỏi hay lời dặn gõ ngay trên dấu nhắc. "Type /help to…" là mẹo của ô chat, "Enter to send" là chú thích phím.
const ASKING = /[?:]\s*[│┃║]?\s*$|\b(?:type|enter|press|input)\b.*\bto\b(?! (?:send|submit))/i;
const TIP = /\b(?:type|use|try|run|enter|with)\s+[/@?]/i;
type Input = "chat" | "asked" | "picked" | null;
/** Dòng có dấu nhắc thấp nhất là gì. null: không có, hoặc không đủ bằng chứng để gõ vào. */
function inputOf(rows: string[]): Input {
  const at = rows.findLastIndex((l) => LINE.test(l));
  if (at < 0) return null;
  const text = LINE.exec(rows[at])![1];
  if (CHAT_EMPTY.test(text)) return "chat";
  if (text) return text.startsWith("/") ? null : "picked";
  const above = rows.slice(0, at).filter((l) => !RULE.test(l)).slice(-3);
  if (above.some((l) => ASKING.test(l) && !TIP.test(l))) return "asked";
  const framed = RULE.test(rows[at - 1] ?? "") && RULE.test(rows[at + 1] ?? "");
  return framed || rows.some((l) => CHAT_HINT.test(l)) ? "chat" : null;
}
/** Phiên chat đang mở, ô nhập trống: chỗ duy nhất được gõ lệnh. Menu mở phía trên ô chat thì phím rơi vào menu. */
function chatReady(screen: string[]): boolean {
  const rows = screen.filter((l) => l.trim());
  const picked = rows.slice(-20).some((l) => /[>❯›]\s/.test(l) && inputOf([l]) === "picked");
  return inputOf(rows) === "chat" && !PRESS_KEY.test(rows.slice(-6).join("\n")) && !(picked && asksUser(screen));
}
/** Câu hỏi của người dùng đang hiện, hoặc null. Không chắc thì coi là câu hỏi: thà không đọc được hơn là đáp thay. */
export function waitsFor(screen: string[]): PlanStep | null {
  if (chatReady(screen)) return null;
  const rows = screen.filter((l) => l.trim()), all = rows.slice(-20).join("\n"), input = inputOf(rows);
  const asks = input === "asked" || input === "picked" || PRESS_KEY.test(rows.slice(-6).join("\n"));
  if (!asks && !asksUser(screen)) return null;
  if (/login method|\bsign in with\b|continue with google/i.test(all)) return "signin";
  return /\btrust\b/i.test(all) ? "trust" : FIRST_RUN.test(all) ? "first-run" : "question";
}

// Bản phác màn hình cho nhật ký: chỉ giữ những từ nằm trong danh sách này; mọi từ khác thành "x" kèm số chữ. Số chỉ
// giữ khi là phần trăm, thời lượng hay số lượt; số khác thành "#", các cụm số liền nhau gộp làm một. Email, tên tài
// khoản, đường dẫn, số điện thoại, mã đăng nhập, địa chỉ máy vì vậy không lọt vào nhật ký, kể cả ở màn hình lạ.
const WORDS = new Set((`
  a about accept account agree agy ai all allow always and antigravity any anything api apply argon ask at auth
  authentication authorization auto available back balance browser buckets by cancel card change check choose
  claude cli close cloud code color colors command commands complete config confirm connect connecting connection
  continue could count credit credits current custom daily dark data day days default deny description disabled do
  done down eligible enable enter error esc exceeded exhausted exit expired failed fetching file files finish
  first five flash folder for free from full gemini get google gpt group groups help hour hours id if import
  improve in info initializing input is key keyboard keys later learn left light limit limits link list load
  loading local login make mcp menu message method min minutes mode model models month monthly more mouse name
  navigate need network new next no not notice now of off offline ok on open option options opus or oss out
  overage panel permission plan please policy press privacy pro process project prompt quit quota rate reached
  read refresh refreshes release remaining remaining_amount remaining_fraction remote renews required reset
  reset_time resets restart resume retry return review run scheme screen scroll select send server service session
  set settings setup share shell shortcuts show sign signed signing skip sonnet space start status subscription
  success survey switch tab terminal terms text the theme third this tier timeout tips to toggle token too trust
  try two type ultra unable unavailable unknown up update updates upgrade usage use used using v version wait
  waiting want warning week weekly welcome what will window with within work workspace
  yes you your`).trim().split(/\s+/));
const LETTER = String.raw`[\p{L}\p{N}_]`;
const TOKEN = new RegExp([
  String.raw`(?<!${LETTER}|\d[ .-])(?<kept>\d{1,3}(?:\.\d{1,2})?(?:\s*%|[ -]?(?:d|h|m|s|days?|hrs?|hours?`
    + String.raw`|mins?|minutes?)(?!${LETTER})|\s+(?:remaining|left|used|requests?|credits?)(?!${LETTER})))`,
  String.raw`(?<!${LETTER})(?<digits>\d+(?:[ .-]+\d+)*)(?!${LETTER})`, `${LETTER}+`,
].join("|"), "gu");
export function outline(text: string, max: number): string {
  const rows = text.split("\n").map((l) => l
    .replace(/\S*@\S*|\S*:\/\/\S*|(?:~|\b[A-Za-z]:)?[\\/][^\s"',]*[\\/][^\s"',]*/g, "…")
    .replace(TOKEN, (w, kept?: string, digits?: string) =>
      (kept || WORDS.has(w.toLowerCase()) ? w : digits ? "#" : `x${w.length}`))
    .replace(/([^\p{L}\p{N}\s])\1{2,}/gu, "$1").replace(/\s+/g, " ").trim()).filter(Boolean);
  const all = rows.join(" | ");
  return all.length <= max ? all : `${all.slice(0, Math.floor(max / 3))}…${all.slice(1 + Math.floor(max / 3) - max)}`;
}

// ---------------------------------------------------------------- hai cách đọc
/** at: lúc có số. step: việc CLI chờ người dùng làm. note: vì sao không đọc được, cho nhật ký. */
export type AgyUsage = { windows: PlanWindow[]; step: PlanStep | null; at: number };
type Try = { windows: PlanWindow[]; step: PlanStep | null; note: string; stop?: boolean };
const atLeast = (ver: string | null, want: number[]) => {
  const v = /(\d+)\.(\d+)\.(\d+)/.exec(ver ?? "")?.slice(1).map(Number);
  if (!v) return null;
  const i = want.findIndex((n, k) => n !== v[k]);
  return i < 0 || v[i] > want[i];
};

/** Lệnh đọc hạn mức không mở phiên chat. null: bản này chưa có (gửi "/usage" cho nó sẽ thành một câu hỏi tốn lượt). */
function command(ver: string | null): string[] | null {
  if (atLeast(ver, [1, 5, 22]) !== false) return ["usage", "--json"];
  return atLeast(ver, [1, 2, 15]) ? ["--output-format", "json", "-p", "/usage"] : null;
}
async function byCommand(bin: string, args: string[], env: Record<string, string>, cwd: string): Promise<Try> {
  const r = await runCli(bin, args, { env, cwd, timeoutMs: JSON_MS }), said = `${r.stdout}\n${r.stderr}`;
  const windows = agyJson(r.stdout) ?? agyWindows(r.stdout);
  if (windows.length) return { windows, step: null, note: "" };
  const note = `lệnh: ${r.timedOut ? "quá giờ" : `mã ${r.code}`} "${outline(said, 120)}"`;
  if (agySignedOut(said)) return { windows, step: "signin", note, stop: true };
  // Lệnh chạy xong mà bảng không có số: gói dùng chung của tổ chức chỉ có lời giải thích. Bảng trên màn hình cũng vậy.
  const none = r.code === 0 && !!agyJson(r.stdout);
  return { windows, step: none ? "none" : null, note, stop: none || r.timedOut };
}

/** Màn hình bỏ số và ký hiệu quay vòng: đồng hồ hay vòng chờ chạy mãi không tính là màn hình đang đổi. */
const calm = (screen: string[]) => screen.join("\n").replace(/[\d⠀-⣿◐◓◑◒|/\\-]/g, "").trim();
async function byScreen(bin: string, env: Record<string, string>, cwd: string): Promise<Try> {
  const p = spawnCli(bin, [], { env, cwd, pty: true, timeoutMs: SCREEN_MS + 8000 });
  let raw = "", gone = false, seen = "", since = Date.now(), sent = 0;
  p.child.stdout!.on("data", (d: Buffer) => { raw = (raw + d.toString()).slice(-200_000); });
  void p.done.then(() => { gone = true; });
  const t0 = Date.now(), fail = (note: string, step: PlanStep | null = null): Try => {
    p.kill();
    return { windows: [], step, note: `TUI: ${note} "${outline(screenOf(raw).join("\n"), 280)}"` };
  };
  while (Date.now() - t0 < SCREEN_MS) {
    await sleep(250);
    const screen = screenOf(raw), now = calm(screen);
    if (now !== seen) { seen = now; since = Date.now(); }
    const still = Date.now() - since;
    if (gone) return fail("CLI tự thoát", agySignedOut(now) ? "signin" : null);
    if (sent) {
      const windows = agyWindows(screen.join("\n"));
      if (windows.length && still > 800) {
        // Thoát như người dùng để CLI ghi xong tệp của nó; bên gọi không phải chờ.
        p.write("\x1b"); await sleep(300); p.write("/exit"); await sleep(300); p.write("\r");
        setTimeout(() => p.kill(), 4000).unref();
        return { windows, step: null, note: "" };
      }
    }
    if (still > 700) {
      const step = waitsFor(screen);
      // Danh sách gợi ý lệnh hiện ra sau khi gõ cũng là một menu: chỉ xét câu hỏi trước lúc gõ hoặc khi bảng không ra.
      if (step && (!sent || still > 3000)) return fail("chờ người dùng", step);
    }
    if (!sent && still > 1200 && Date.now() - t0 > 2000 && chatReady(screen) && !agySignedOut(now)) {
      // Gõ lệnh, thấy lệnh hiện trong ô nhập rồi mới Enter: Enter không bao giờ rơi vào một màn hình không nhận chữ.
      p.write("/usage");
      const typed = () => screenOf(raw).some((l) => /(?:[>❯›].*|^[\s│┃║]*)\/usage\b/.test(l));
      for (let i = 0; i < 12 && !typed(); i++) await sleep(150);
      if (!typed()) return fail("ô nhập không nhận chữ");
      await sleep(300);
      p.write("\r");
      await sleep(1200);
      // Enter đầu chỉ chọn gợi ý, lệnh vẫn nằm trong ô nhập: Enter lần nữa để chạy.
      const box = screenOf(raw).filter((l) => l.trim()).findLast((l) => LINE.test(l)) ?? "";
      if (/[>❯›]\s*\/usage\s*[│┃║]?\s*$/.test(box) && !agyWindows(screenOf(raw).join("\n")).length) p.write("\r");
      sent = since = Date.now();
      continue;
    }
    // Chưa in gì là đang khởi động, còn chữ "đang tải" thì chờ lâu hơn; đứng yên mà không nhận ra gì thì thôi ngay.
    if (now && still > (LOADING.test(now) ? 2 * STILL_MS : STILL_MS)) return fail("không nhận ra");
  }
  return fail("quá giờ");
}

let logged = "";
/** Đọc hạn mức gói Google của một tài khoản. Không đọc được thì ghi một dòng nhật ký đủ để biết CLI đang hiện gì. */
export async function agyUsage(scope: string): Promise<AgyUsage> {
  const bin = find("agy"), s = await status("agy", scope, { stale: true });
  if (!bin || !s.loggedIn) return { windows: [], step: null, at: Date.now() };
  const cwd = path.join(engineHome(), "work", safeScope(scope)), args = command(s.version);
  await makeDir(cwd);
  const env = await engineEnvReady("agy", scope), tries: Try[] = [];
  if (args) tries.push(await byCommand(bin, args, env, cwd));
  if (!tries[0] || (!tries[0].windows.length && !tries[0].stop)) tries.push(await byScreen(bin, env, cwd));
  const r = tries.at(-1)!;
  if (!r.windows.length) {
    const ver = /\d+(?:\.\d+){1,3}/.exec(s.version ?? "")?.[0] ?? "?";
    const line = `[agy-usage] chưa đọc được hạn mức: bản ${ver}, `
      + `việc chờ ${r.step ?? "không rõ"}; ${tries.map((x) => x.note).join("; ")}`;
    // Trang tự đọc lại vài phút một lần: cùng một màn hình thì ghi một lần là đủ.
    if (line !== logged) console.warn(logged = line);
  }
  return { windows: r.windows, step: r.step, at: Date.now() };
}
