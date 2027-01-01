// Bản dựng của artifact trong Chromium (script ở rendercheck.ts), nhớ theo nội dung và dùng chung cho mọi nơi cần nhìn
// trang: model tự kiểm (check_artifact), bước tự soát bộ slide, vòng so với mẫu, hội đồng phản biện. Trước đây mỗi nơi
// tự dựng lại cùng một bản từ đầu: một lượt làm slide thật mất thêm gần hai phút sau khi câu trả lời đã viết xong.
// - Hai nơi cùng cần một bản thì chỉ dựng một lần. Người chờ bỏ cuộc không làm hỏng việc của người khác; không còn ai
//   chờ thì dừng.
// - Bản sửa đổi vài slide chỉ dựng lại các slide đó, phần còn lại lấy ảnh và số đo của lần trước.
import "server-only";
import { createHash } from "node:crypto";
import { buildDocCore, isDeck } from "../shared/artdoc";
import type { SlideFit } from "../shared/deckfit";
import { deckParts } from "../shared/decknum";
import type { Probe } from "../shared/designrefs";
import { inlineAll } from "./artimg";
import { execRun } from "./coderun";
import { lockedRun } from "./sendlock";
import type { DesignFacts } from "./artcheck";
import { registerMemStat } from "./memstat";
import { CHECK_BRIDGE, CHECK_JS, PIC_AT, type CheckCfg, type CheckIssue, type CheckReport } from "./rendercheck";

/** Artifact cần dựng (một phần của ArtVersion, để hội đồng phản biện dựng được từ chữ trong yêu cầu). */
export type Doc = { ident: string; title: string; type: "html" | "react" | "svg"; content: string };
export type Shot = {
  slide: number; label: string; jpeg: Buffer; issues: CheckIssue[]; errors: string[]; fit: SlideFit | null;
  key: string; mark: string;
};
/** missing: tệp ngoài chưa tải kịp lúc dựng. ran: số slide phải mở lại trong lần dựng này. sheet: ảnh ghép mọi khung.
 * */
export type Render = {
  slides: number; views: string[]; shots: Shot[]; first: Buffer[]; errors: string[]; missing: string[]; ran: number;
  design: { facts: DesignFacts | null; probe: Probe | null } | null; sheet: () => Promise<Buffer | null>;
};

const TTL = 20 * 60_000, MAX_BYTES = 40 * 1048576;
// Bản dựng thiếu ảnh hay phông vì mạng chậm: đủ lâu cho các bước tự soát của cùng lượt, rồi phải thử tải lại.
const SOFT_TTL = 2 * 60_000;
const LOAD_MS = 8000, LOAD_SCRIPT_MS = 20_000;
type Kept = { r: Render; uid: string; at: number };
type Job = { p: Promise<Render>; ctl: AbortController; waiting: number; quiet: boolean };
const g = globalThis as unknown as { __synchroRenders?: Map<string, Kept>; __synchroRenderJobs?: Map<string, Job> };
const kept = (g.__synchroRenders ??= new Map()), jobs = (g.__synchroRenderJobs ??= new Map());

const sha = (...xs: unknown[]) => createHash("sha1").update(JSON.stringify(xs)).digest("base64url");
const keyOf = (uid: string, a: Doc) => sha(uid, a.type, a.title, a.content);
/** Dung lượng đang giữ: slide dùng lại ở nhiều bản chỉ tính một lần. */
function bytes(): number {
  const seen = new Set<Buffer>();
  for (const { r } of kept.values()) for (const b of [...r.first, ...r.shots.map((s: Shot) => s.jpeg)]) seen.add(b);
  return [...seen].reduce((n, b) => n + b.length, 0);
}
registerMemStat("renders", () => ({ n: kept.size, MB: Math.round(bytes() / 1048576) }));
const stale = (k: Kept) => Date.now() - k.at > (k.r.missing.length ? SOFT_TTL : TTL);
function trim() {
  for (const [k, v] of kept) if (stale(v)) kept.delete(k);
  while (kept.size > 1 && bytes() > MAX_BYTES) kept.delete(kept.keys().next().value!);
}
/** Bản dựng đã có của đúng nội dung này, không dựng gì. */
export function renderedOf(uid: string, a: Doc): Render | null {
  const k = keyOf(uid, a), v = kept.get(k);
  if (!v) return null;
  if (stale(v)) { kept.delete(k); return null; }
  kept.delete(k);
  kept.set(k, v);
  return v.r;
}

export type RenderOpts = { origin: string; signal?: AbortSignal; quiet?: boolean };
/**
 * Bản dựng của artifact: lấy bản đã nhớ, chờ chung lần dựng đang chạy, hay dựng mới. signal: người gọi này thôi chờ
 * (ném AbortError). quiet: dựng sớm chưa ai cần, máy chạy code đang bận thì bỏ thay vì xếp hàng.
 */
export async function renderOf(uid: string, a: Doc, o: RenderOpts): Promise<Render> {
  const have = renderedOf(uid, a);
  if (have) return have;
  if (o.signal?.aborted) throw new DOMException("Đã dừng", "AbortError");
  const k = keyOf(uid, a);
  let j = jobs.get(k);
  if (!j) {
    const ctl = new AbortController();
    const job: Job = { ctl, waiting: 0, quiet: !!o.quiet, p: Promise.resolve(null as never) };
    const busy = () => {
      if (!job.quiet) return;
      // Gỡ khỏi sổ ngay: người thật sự cần đến đúng lúc này phải mở lần dựng mới, không nhận lần vừa bị hủy.
      if (jobs.get(k) === job) jobs.delete(k);
      ctl.abort();
    };
    job.p = build(uid, a, o.origin, ctl.signal, busy).then((r) => {
      kept.set(k, { r, uid, at: Date.now() });
      trim();
      return r;
    }).finally(() => { if (jobs.get(k) === job) jobs.delete(k); });
    // Người chờ cuối cùng bỏ đi rồi lần dựng mới báo lỗi: không ai bắt, tiến trình không được chết vì nó.
    job.p.catch(() => {});
    jobs.set(k, (j = job));
  }
  const job = j;
  if (!o.quiet) job.quiet = false;
  job.waiting++;
  let off = () => {};
  try {
    return await Promise.race([job.p, new Promise<never>((_, no) => {
      const stop = () => no(new DOMException("Đã dừng", "AbortError"));
      o.signal?.addEventListener("abort", stop, { once: true });
      off = () => o.signal?.removeEventListener("abort", stop);
    })]);
  } finally {
    off();
    // Lần dựng bị bỏ rời khỏi sổ ngay: ai cần lại bản này thì dựng mới, không nhận kết quả của lần đã hủy.
    if (!--job.waiting && jobs.get(k) === job) { jobs.delete(k); job.ctl.abort(); }
  }
}

/** Trang có script do model viết (không tính dữ liệu JSON): script có thể đổi cả slide không sửa. */
const hasScript = (html: string) => /<script\b(?![^>]*type\s*=\s*["']?application\/(?:ld\+)?json)/i.test(html);
/** Khóa của từng slide: phần chung của trang (kể cả CSS, script nằm trong slide), vị trí, rồi tới chữ của slide đó. */
function slideKeys(uid: string, a: Doc): string[] {
  const { frame, slides } = deckParts(a.content), base = sha(uid, a.type, frame, slides.length);
  return slides.map((s, i) => sha(base, i, s));
}
/** Slide đã dựng ở một bản trước của cùng người dùng, theo khóa. */
function reusable(uid: string): Map<string, Shot> {
  const m = new Map<string, Shot>();
  for (const v of kept.values()) if (v.uid === uid && !stale(v) &&
    !v.r.missing.length) for (const s of v.r.shots) if (s.key) m.set(s.key, s);
  return m;
}

// Ảnh rất lớn (hơn hai lần khung chụp) thu về 1600 px cho lần kiểm; ảnh trong artifact của người dùng giữ nguyên. Ảnh
// nhỏ hơn thì để yên: thu một ảnh 1920 px tốn hơn phần giải mã nó tiết kiệm được.
const PIC_W = 1600, PIC_BIG = 2560, MAX_PICS = 90;
async function lighter(data: Buffer, mime: string): Promise<{ data: Buffer; mime: string }> {
  if (!/^image\/(jpeg|png|webp|avif)$/.test(mime) || data.length < 200_000) return { data, mime };
  try {
    const { default: sharp } = await import("sharp");
    const img = sharp(data), m = await img.metadata();
    if ((m.width ?? 0) <= PIC_BIG || (m.pages ?? 1) > 1) return { data, mime };
    const small = img.rotate().resize({ width: PIC_W });
    return m.hasAlpha ? { data: await small.webp({ quality: 85, effort: 0 }).toBuffer(), mime: "image/webp" }
      : { data: await small.jpeg({ quality: 82 }).toBuffer(), mime: "image/jpeg" };
  } catch (e) {
    // Ảnh lạ sharp không đọc được: trình duyệt vẫn có thể đọc, nên cứ gửi bản gốc.
    console.warn(`[artcheck] không thu nhỏ được một ảnh (${mime}), dùng bản gốc: ${(e as Error).message}`);
    return { data, mime };
  }
}
/** Tách ảnh nhúng (data:) của trang ra tệp riêng. Ảnh nằm trong script giữ nguyên: script có thể đọc nó như chữ. */
async function splitPics(html: string) {
  const pics = new Map<string, { data: Buffer; mime: string }>();
  const content = html.split(/(<script\b[\s\S]*?<\/script>)/i).map((part, i) => (i % 2 ? part
    : part.replace(/data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/=]{2000,})/g, (all, mime: string, b64: string) => {
      const name = `pic-${createHash("sha1").update(b64).digest("hex").slice(0, 20)}`;
      if (!pics.has(name) && pics.size >= MAX_PICS) return all;
      if (!pics.has(name)) pics.set(name, { data: Buffer.from(b64, "base64"), mime });
      return PIC_AT + name;
    }))).join("");
  const list = await Promise.all([...pics].map(async ([name, p]) => ({ name, ...(await lighter(p.data, p.mime)) })));
  return { content, pics: list };
}

// Đứng ngay đầu trang, trước mọi thẻ: script đặt trước <head> cũng không chạy trước nó được.
const NO_SEND = `<meta http-equiv="Content-Security-Policy" content="connect-src data: blob:; form-action 'none'">`;
async function build(uid: string, a: Doc, origin: string, signal: AbortSignal, onQueue: () => void): Promise<Render> {
  const t0 = Date.now(), deck = isDeck(a);
  const keys = deck ? slideKeys(uid, a) : [], old = deck ? reusable(uid) : null;
  const had = keys.map((k) => old?.get(k)), scripted = hasScript(a.content);
  const fresh = keys.flatMap((_, i) => (had[i] ? [] : [i + 1]));
  // Có script riêng: vẫn mở mọi slide để so dấu, chỉ đo và chụp slide thật sự đổi.
  const known = scripted ? Object.fromEntries(had.flatMap((s, i) => (s?.mark ? [[i + 1, s.mark]] : []))) : {};
  // Ảnh từ URL ngoài được nhúng như ở khung xem trước, để kết quả kiểm tra khớp với điều người dùng thấy.
  const { content: full, failed } = await inlineAll(a.content, uid);
  const { content, pics } = a.type === "react" ? { content: full, pics: [] } : await splitPics(full);
  const inlined = Date.now() - t0;
  if (signal.aborted) throw new DOMException("Đã dừng", "AbortError");
  const cfg: CheckCfg = {
    deck, only: deck && !scripted && fresh.length < keys.length ? fresh : null, known, react: a.type === "react",
    loadMs: /<script\b[^>]*\ssrc\s*=/i.test(a.content) ? LOAD_SCRIPT_MS : LOAD_MS,
    gl: /synchro-3d|sx-shader|webgl/i.test(a.content), pics: pics.map(({ name, mime }) => ({ name, mime })),
  };
  const doc = buildDocCore(a.type, content, origin, "check", false, CHECK_BRIDGE,
    deck ? { fixed: null } : undefined, a.title);
  // Trang do model viết chạy ở nơi có mạng: việc Autopilot chưa được tự gửi thì script trong trang không gọi ra ngoài
  // và không nộp biểu mẫu được. Phông chữ, ảnh, thư viện vẫn tải như thường.
  const page = Buffer.from(lockedRun() ? doc.replace(/^\s*(<!doctype[^>]*>)?/i, (h) => h + NO_SEND) : doc);
  let queued = false;
  const t1 = Date.now();
  const r = await execRun({ uid, net: true, web: true, timeout: 150, signal, argv: ["node", "check.js"], files: [
    { path: "page.html", data: page }, { path: "check.js", data: Buffer.from(CHECK_JS) },
    { path: "check.json", data: Buffer.from(JSON.stringify(cfg)) }, ...pics.map((p) => ({ path: p.name,
      data: p.data })),
  ], onQueue: () => { queued = true; onQueue(); } });
  const file = (n: string) => r.files.find((f) => f.path === n)?.data;
  const rep = file("report.json"), bin = file("shots.bin");
  if (!rep || !bin) throw new Error(`trình kiểm tra lỗi: ${(r.stderr || r.stdout).slice(-600)}`);
  const j = JSON.parse(rep.toString("utf8")) as CheckReport;
  const cut = (x: { at: number; len: number }) => Buffer.from(bin.subarray(x.at, x.at + x.len));
  const made = j.shots.filter((s) => !s.same).map((s): Shot => ({
    slide: s.slide, label: s.label, jpeg: cut(s), issues: s.issues, errors: s.errors,
    fit: (s.fit as SlideFit | null | undefined) ?? null, mark: s.mark ?? "",
    // Đếm slide trong mã và trong trang lệch nhau (script tự thêm slide): khóa không chắc đúng slide, không dùng lại.
    key: j.slides === keys.length ? keys[s.slide - 1] ?? "" : "",
  }));
  const ran = new Set(made.map((s) => s.slide));
  const shots = [...made, ...had.flatMap((s, i) => (s && !ran.has(i + 1) ? [s] : []))]
    .sort((x, y) => x.slide - y.slide);
  const first = deck ? shots.slice(0, 2).map((s) => s.jpeg) : j.extra.map(cut);
  const design = (j.design as Render["design"]) ?? (deck ? designOf(uid, keys[0]) : null);
  const t = j.timing, s = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
  // Phần nằm ngoài script (bật container, chờ chỗ, gửi trang) là hiệu số: chỗ chậm của máy chủ thật hiện ra ở đây.
  const mb = (page.length + pics.reduce((n, p) => n + p.data.length, 0)) / 1048576,
    inside = t.launch + t.load + t.measure + t.shots, run = Date.now() - t1;
  console.log(`[artcheck] ${a.ident} dựng ${deck ? `${made.length}/${j.slides} slide` : `${shots.length} khung`} `
    + `trong ${s(Date.now() - t0)}: ảnh ${s(inlined)}, trang ${mb.toFixed(1)} MB, máy ${s(run)}`
    + ` (mở ${s(t.launch)}, tải ${s(t.load)}, đo ${s(t.measure)}, chụp ${s(t.shots)}, ngoài ${s(run - inside)}`
    + `${queued ? ", có xếp hàng" : ""})`);
  let sheet: Promise<Buffer | null> | null = null;
  return {
    slides: j.slides, views: j.views, shots, first, design, errors: j.errors, ran: made.length,
    missing: [...new Set([...failed, ...j.missing])], sheet: () => (sheet ??= sheetOf(shots, deck)),
  };
}
/** Số đo thiết kế của slide đầu khi slide đó không phải dựng lại. */
const designOf = (uid: string, key: string | undefined) => {
  for (const v of [...kept.values()].reverse()) if (v.uid === uid && key &&
    v.r.shots[0]?.key === key) return v.r.design;
  return null;
};

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** Ảnh ghép mọi slide / màn hình trong một ảnh, có nhãn, để model xem một lần. */
async function sheetOf(shots: Shot[], deck: boolean): Promise<Buffer | null> {
  if (shots.length === 1) return shots[0].jpeg;
  if (!shots.length) return null;
  const sharp = await import("sharp").then((m) => m.default, (e: Error) => {
    console.warn(`[artcheck] không nạp được sharp để ghép ảnh: ${e.message}`);
    return null;
  });
  if (!sharp) return shots[0].jpeg;
  const cols = deck ? (shots.length > 9 ? 4 : 3) : 2, w = deck ? 420 : 520, GAP = 12, CAP = 22;
  const cells = await Promise.all(shots.map(async (s) => {
    const { data, info } = await sharp(s.jpeg).resize({ width: w }).jpeg({ quality: 86 }).toBuffer({
      resolveWithObject: true });
    return { data, h: info.height, label: s.label };
  }));
  const layers: { input: Buffer; left: number; top: number }[] = [];
  let y = GAP, labels = "";
  for (let i = 0; i < cells.length; i += cols) {
    const row = cells.slice(i, i + cols);
    row.forEach((c, k) => {
      const left = GAP + k * (w + GAP);
      labels += `<text x="${left}" y="${y + 15}">${xml(c.label)}</text>`
        + `<rect x="${left - 1}" y="${y + CAP - 1}" width="${w + 2}" height="${c.h + 2}" fill="#999"/>`;
      layers.push({ input: c.data, left, top: y + CAP });
    });
    y += CAP + Math.max(...row.map((c) => c.h)) + GAP;
  }
  const width = GAP + Math.min(cols, cells.length) * (w + GAP);
  const text = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${y}"><style>text{font:600 `
    + `14px "Noto Sans",DejaVu Sans,Arial,sans-serif;fill:#111}</style>${labels}</svg>`);
  return sharp({ create: { width, height: y, channels: 3, background: "#d9d9d9" } })
    .composite([{ input: text, left: 0, top: 0 }, ...layers]).jpeg({ quality: 78 }).toBuffer();
}
