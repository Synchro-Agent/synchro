// Model thật mà mỗi tên gọi tắt của Claude Code (fable, opus, sonnet, haiku) chạy với bản CLI đang cài. CLI tự đổi tên
// gọi tắt thành mã model ngay trong tệp chạy của nó, nên bản cài cũ vẫn chạy Opus 5.5 dù khóa API đã thấy Opus 5.6: lấy
// tên từ danh sách của khóa API là nói sai với người dùng. Tệp chạy nhúng sẵn mọi mã model nó biết; đọc một lần cho mỗi
// bản CLI (khoảng 340 MB, từng khúc, không chặn máy chủ) rồi nhớ theo số phiên bản trong bảng settings.
import "server-only";
import fs from "node:fs";
import { getSetting, setSetting } from "../authstore";
import { compareModels } from "../../shared/modelrules";

export const CLAUDE_LINES = ["fable", "opus", "sonnet", "haiku"] as const;
export type ClaudeLine = (typeof CLAUDE_LINES)[number];
/** Mã model mới nhất mỗi dòng mà bản CLI biết ("opus" → "claude-opus-5-5"). */
export type ClaudeIds = Partial<Record<ClaudeLine, string>>;

/** "claude-opus-5-5" → "Claude Opus 5.5", "claude-opus-6" → "Claude Opus 6". */
export const claudeName = (id: string) => id.replace(/\[1m\]$/i, "").replace(/-(\d+)-(\d+)(-\d{8})?$/, " $1.$2")
  .split(/[- ]/).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

const MARK = Buffer.from("claude-");
// Dài hơn mọi mã model: mã bị cắt ở ranh giới hai khúc được đọc lại trọn vẹn ở khúc sau.
const SPAN = 64;
// Trong tệp chạy, các chuỗi nằm sát nhau ("claude-opus-5-5us.anthropic…"), nên mã kết thúc ở chữ số cuối của phiên bản;
// ngày của bản chụp ("-20250514") không phải số phiên bản.
const ID = new RegExp(`^claude-(${CLAUDE_LINES.join("|")})-(\\d{1,2})(?:-(\\d{1,2}))?(?!\\d)`);

/** Đọc các mã model Claude nhúng trong một tệp chạy. Không thấy mã nào thì null. Lỗi đọc tệp thì ném lỗi. */
export async function scanClaudeIds(file: string, chunk = 1 << 20): Promise<ClaudeIds | null> {
  const seen = new Map<string, number>();
  let buf: Buffer = Buffer.alloc(0);
  const read = (end: number) => {
    for (let i = buf.indexOf(MARK); i >= 0 && i < end; i = buf.indexOf(MARK, i + 1)) {
      const m = ID.exec(buf.toString("latin1", i, i + SPAN));
      if (m) seen.set(m[0], (seen.get(m[0]) ?? 0) + 1);
    }
  };
  for await (const part of fs.createReadStream(file, { highWaterMark: chunk })) {
    buf = buf.length ? Buffer.concat([buf, part as Buffer]) : part as Buffer;
    const end = Math.max(0, buf.length - SPAN);
    read(end);
    buf = buf.subarray(end);
  }
  read(buf.length);
  const out: ClaudeIds = {};
  for (const line of CLAUDE_LINES) {
    const ids = [...seen.keys()].filter((id) => id.startsWith(`claude-${line}-`));
    // Mã thật xuất hiện nhiều lần (bảng model, bảng giá, mã của từng đám mây). Mã chỉ thấy một lần có thể là một mã và
    // chữ số của chuỗi kế bên dính vào: chỉ dùng khi dòng đó không có mã nào chắc hơn.
    const sure = ids.filter((id) => seen.get(id)! > 1);
    const best = (sure.length ? sure : ids).sort((a, b) => compareModels(b, a))[0];
    if (best) out[line] = best;
  }
  return Object.keys(out).length ? out : null;
}

const KEY = "claude_cli_ids", KEEP = 4, RETRY_MS = 10 * 60_000;
type Saved = Record<string, ClaudeIds>;
function saved(): Saved {
  try { return JSON.parse(getSetting(KEY, "{}")) as Saved; } catch (e) {
    console.warn("[cli-models] bản đã nhớ không đọc được, đọc lại từ tệp chạy:", (e as Error).message);
    return {};
  }
}
// Toàn cục vì mỗi route của Next được đóng gói riêng: hai route cùng hỏi thì vẫn chỉ đọc tệp một lần.
type Job = { at: number; p: Promise<ClaudeIds | null>; failed?: boolean };
const g = globalThis as { __synchroCliIds?: Map<string, Job> };
const jobs = (g.__synchroCliIds ??= new Map());

/** Đã nhớ thì trả ngay, không đọc tệp; chưa thì undefined. */
export const knownClaudeIds = (ver: string): ClaudeIds | undefined => saved()[ver];
/** Mã model của bản CLI ver, tệp chạy là file. Đọc không được thì null (thử lại sau RETRY_MS), không ném lỗi. */
export function claudeIdsOf(file: string, ver: string): Promise<ClaudeIds | null> {
  const hit = knownClaudeIds(ver);
  if (hit) return Promise.resolve(hit);
  const run = jobs.get(ver);
  if (run && !(run.failed && Date.now() - run.at > RETRY_MS)) return run.p;
  const job: Job = { at: Date.now(), p: Promise.resolve(null) };
  const t0 = Date.now();
  const failed = (why: string) => {
    job.failed = true;
    console.warn(`[cli-models] Claude Code ${ver}: ${why}`);
    return null;
  };
  job.p = scanClaudeIds(file).then((ids) => {
    if (!ids) return failed("không thấy mã model nào trong tệp chạy");
    const all = Object.entries({ ...saved(), [ver]: ids }).slice(-KEEP);
    setSetting(KEY, JSON.stringify(Object.fromEntries(all)));
    console.log(`[cli-models] Claude Code ${ver}: ${Object.values(ids).join(", ")} (${Date.now() - t0} ms)`);
    jobs.delete(ver);
    return ids;
  }).catch((e) => failed((e as Error).message));
  jobs.set(ver, job);
  return job.p;
}
