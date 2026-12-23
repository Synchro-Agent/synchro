// Ảnh trong yêu cầu gửi API Messages của Claude (chỉ chạy ở máy chủ). Hãng trả 400 cho CẢ yêu cầu khi một ảnh vi phạm,
// kể cả ảnh từ bước rất xa trước đó, nên một ảnh quá cỡ làm hỏng cả một lượt dài. Giới hạn của hãng (trang Vision):
//  - mỗi ảnh tối đa 8000 px mỗi cạnh, 10 MB tính theo base64; nhận JPEG, PNG, GIF, WebP;
//  - yêu cầu có hơn 20 ảnh (đếm cả lịch sử và ảnh nằm trong tool_result): không ảnh nào quá 3000 px mỗi cạnh;
//  - tối đa 600 ảnh mỗi yêu cầu (100 với model ngữ cảnh 200k), cả yêu cầu tối đa 128 MB;
//  - tool_result có is_error chỉ được chứa chữ.
// Không chờ tới ảnh thứ 21 mới thu nhỏ: khi đó lịch sử đã gửi đổi byte, mất bộ đệm prompt và chữ ký khối suy nghĩ không
// còn khớp. Ảnh nào quá cỡ an toàn được thu nhỏ ngay từ lần gửi đầu, và lần nào gửi lại cũng ra đúng các byte đó.
import "server-only";
import { createHash } from "node:crypto";
import { registerMemStat } from "../memstat";
import { imageSize } from "../outputs";
import { visionUnsupported } from "../../shared/modelrules";

type Source = { type?: string; media_type?: string; data?: string };
type Block = {
  type?: string; text?: string; source?: Source; content?: unknown; is_error?: boolean; tool_use_id?: string;
  cache_control?: unknown;
};
type Msg = { role?: string; content?: unknown };
type Body = Record<string, unknown>;

/**
 * Cạnh dài an toàn: đúng cỡ lớn nhất model Claude đời mới xem mà không tự thu nhỏ, và dưới mốc 3000 px của yêu cầu
 * nhiều ảnh. Không đặt thấp hơn: model đọc tọa độ trên ảnh chụp trình duyệt rồi bấm thẳng theo đó, nên ảnh của màn hình
 * 2560×1440 mà bị thu nhỏ ở bước gửi thì bấm lệch vài trăm điểm ảnh. Màn hình rộng hơn nữa: fitShot thu nhỏ trước và
 * cho biết tỉ lệ để đổi tọa độ lại.
 */
export const LONG_EDGE = 2576;
/** Mốc của hãng khi yêu cầu có hơn 20 ảnh: ảnh quá mốc này mà không thu nhỏ được thì không gửi. */
const MANY_EDGE = 3000;
/** Cạnh dài khi hãng vẫn chê ảnh đã gửi: nhỏ hẳn hơn để lần gửi lại duy nhất chắc chắn qua. */
const RESCUE_EDGE = 1500;
/** Trần base64 mỗi ảnh: hãng cho 10 MB, giữ một nửa vì ảnh gửi lại ở mọi bước và cả yêu cầu có trần chung. */
const B64_MAX = 5 * 1048576;
/** Bản PNG thu nhỏ nặng hơn mức này là ảnh chụp chứ không phải chữ hay giao diện: lưu JPEG nhẹ hơn nhiều lần. */
const PNG_MAX = 1.5 * 1048576;
/** Số ảnh mới nhất giữ lại khi hãng báo quá nhiều ảnh (trần thấp nhất của hãng là 100). */
const KEEP_IMAGES = 90;
const MIME: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" };
const NOTE = (why: string) => `[Synchro bỏ một ảnh ở đây: ${why}. Cần xem ảnh này thì tạo hoặc chụp lại bản khác.]`;
const BROKEN = NOTE("ảnh hỏng hoặc hãng không đọc được");
const HUGE = NOTE("ảnh quá lớn và không thu nhỏ được");
const CROWD = NOTE("đoạn chat có quá nhiều ảnh nên chỉ giữ các ảnh mới nhất");
/** Dòng cho model biết ảnh thuộc lời gọi công cụ nào. */
const FROM = (nth: string, who: string) => `Ảnh${nth} đi kèm kết quả lỗi của lời gọi công cụ ${who}:`;

/** Bản gửi đi của một ảnh: null giữ nguyên, chuỗi là ghi chú thay cho ảnh, còn lại là ảnh đã thu nhỏ. */
type Fit = Source | string | null;
// Nhớ hai tầng: theo đối tượng (lịch sử của lượt giữ nguyên đối tượng qua các bước, không phải băm lại vài chục ảnh mỗi
// bước) và theo mã băm nội dung (lượt sau dựng lại lịch sử thành đối tượng mới). Bị đẩy khỏi bộ nhớ thì tính lại ra
// cùng byte, vì sharp mã hóa tất định.
const CACHE_N = 400, CACHE_BYTES = 48 * 1048576;
type G = { __synchroClaudeImgs?: { by: WeakMap<object, Fit>; hash: Map<string, Fit> } };
const mem = ((globalThis as G).__synchroClaudeImgs ??= { by: new WeakMap(), hash: new Map() });
const sizeOf = (f: Fit) => (f && typeof f === "object" ? f.data!.length : 0);
const total = () => { let n = 0; for (const f of mem.hash.values()) n += sizeOf(f); return n; };
registerMemStat("claudeImages", () => ({ n: mem.hash.size, MB: Math.round(total() / 1048576) }));
const keyOf = (s: Source) => createHash("sha256").update(`${s.media_type}\n`).update(s.data!).digest("base64");
function remember(s: Source, key: string, fit: Fit) {
  mem.by.set(s, fit);
  mem.hash.delete(key);
  mem.hash.set(key, fit);
  let bytes = total();
  for (const [k, f] of mem.hash) {
    if (mem.hash.size <= CACHE_N && bytes <= CACHE_BYTES) break;
    mem.hash.delete(k);
    bytes -= sizeOf(f);
  }
}

const loadSharp = () => import("sharp").then((m) => m.default, (e: Error) => {
  console.error(`[claude-img] không nạp được sharp, chỉ kiểm kích thước ảnh: ${e.message}`);
  return null;
});
/** force: mã hóa lại dù ảnh có vẻ ổn (hãng đã từ chối nó), không giải được thì thay bằng ghi chú. */
async function shrink(s: Source, edge: number, force = false): Promise<Fit> {
  const buf = Buffer.from(s.data!, "base64"), sharp = await loadSharp();
  const meta = await sharp?.(buf).metadata().catch((e: Error) => {
    console.warn(`[claude-img] không đọc được ảnh ${s.media_type} ${buf.length} byte: ${e.message.split("\n")[0]}`);
    return null;
  });
  const dim = meta?.width && meta.height ? { w: meta.width, h: meta.height } : imageSize(buf);
  const long = dim ? Math.max(dim.w, dim.h) : 0;
  const mime = meta?.format ? MIME[meta.format] : Object.values(MIME).find((m) => m === s.media_type);
  if (!force && mime && long <= edge && s.data!.length <= B64_MAX) {
    // Loại ảnh khai sai (JPEG lưu tên .png) cũng là 400: khai theo đúng nội dung.
    return mime === s.media_type ? null : { ...s, media_type: mime };
  }
  if (sharp && meta) {
    try {
      // rotate(): xoay theo EXIF trước, vì ảnh mã hóa lại không còn EXIF.
      const pic = sharp(buf, { failOn: "error" }).rotate()
        .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true });
      const png = meta.format === "jpeg" ? null : await pic.clone().png().toBuffer();
      const out = png && png.length <= PNG_MAX ? png
        : await pic.flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer();
      return { ...s, media_type: out === png ? "image/png" : "image/jpeg", data: out.toString("base64") };
    } catch (e) {
      const why = (e as Error).message.split("\n")[0];
      console.warn(`[claude-img] không thu nhỏ được ảnh ${dim?.w}×${dim?.h} ${s.media_type}: ${why}`);
    }
  }
  // Không giải được: chỉ còn kích thước đọc từ đầu tệp. Trong mốc thì vẫn gửi, để hãng tự xét.
  if (force || !mime) return BROKEN;
  return long > MANY_EDGE || s.data!.length > 2 * B64_MAX ? HUGE : null;
}
/**
 * Ảnh chụp trình duyệt (JPEG base64) thu về đúng cỡ model sẽ xem. k: cỡ ảnh trả về chia cỡ trang; tọa độ model đọc trên
 * ảnh chia cho k ra điểm trên trang. page: bề rộng trang trước khi thu nhỏ.
 */
export async function fitShot(data: string): Promise<{ data: string; k: number; page: number; size?: string }> {
  const was = imageSize(Buffer.from(data, "base64")), page = was?.w ?? 0;
  if (!was || Math.max(was.w, was.h) <= LONG_EDGE) return { data, k: 1, page };
  const fit = await shrink({ type: "base64", media_type: "image/jpeg", data }, LONG_EDGE);
  const out = fit && typeof fit === "object" ? fit.data! : null, now = out && imageSize(Buffer.from(out, "base64"));
  if (!out || !now) return { data, k: 1, page };
  return { data: out, k: now.w >= now.h ? now.w / was.w : now.h / was.h, page, size: `${now.w}×${now.h}` };
}
/** Ảnh giải được trọn vẹn không (đầu tệp đọc được mà phần sau cụt thì hãng vẫn từ chối). */
async function decodes(s: Source): Promise<boolean> {
  const sharp = await loadSharp();
  if (!sharp) return true;
  return sharp(Buffer.from(s.data!, "base64"), { failOn: "error" }).raw().toBuffer().then(() => true, (e: Error) => {
    console.warn(`[claude-img] ảnh ${s.media_type} trong lịch sử bị hỏng: ${e.message.split("\n")[0]}`);
    return false;
  });
}
async function fitOf(s: Source): Promise<Fit> {
  const hit = mem.by.get(s);
  if (hit !== undefined) return hit;
  const key = keyOf(s), known = mem.hash.get(key);
  const fit = known !== undefined ? known : await shrink(s, LONG_EDGE);
  remember(s, key, fit);
  return fit;
}

const isImage = (b: Block | null) => b?.type === "image" && b.source?.type === "base64" && !!b.source.data;
const list = (c: unknown): Block[] | null => (Array.isArray(c) ? (c as Block[]) : null);
const msgsOf = (body: Body): Msg[] => (Array.isArray(body.messages) ? (body.messages as Msg[]) : []);
/** Đổi từng ảnh (kể cả ảnh trong tool_result), lần lượt để không giải nhiều ảnh lớn cùng lúc; giữ nguyên phần khác. */
async function mapImages(body: Body, f: (s: Source, at: string) => Promise<Fit>): Promise<Body> {
  let dirty = false;
  const each = async (bs: Block[], at: string): Promise<Block[]> => {
    const out: Block[] = [];
    for (const [i, b] of bs.entries()) {
      const inner = b?.type === "tool_result" ? list(b.content) : null;
      if (inner) {
        const content = await each(inner, `${at}.${i}`);
        out.push(content === inner ? b : { ...b, content });
        continue;
      }
      const fit = isImage(b) ? await f(b.source!, `${at}.${i}`) : null;
      const mark = b?.cache_control ? { cache_control: b.cache_control } : {};
      if (fit) dirty = true;
      out.push(!fit ? b : typeof fit === "string" ? { type: "text", text: fit, ...mark } : { ...b, source: fit });
    }
    return out.some((b, i) => b !== bs[i]) ? out : bs;
  };
  const messages: Msg[] = [];
  for (const [i, m] of msgsOf(body).entries()) {
    const bs = list(m?.content), content = bs && await each(bs, String(i));
    messages.push(content === bs ? m : { ...m, content });
  }
  return dirty ? { ...body, messages } : body;
}
/** Thu nhỏ mọi ảnh quá cỡ của một yêu cầu Messages trước khi gửi. Gọi lại ở bước sau ra đúng các byte đã gửi. */
export const fitClaudeImages = (body: Body): Promise<Body> => mapImages(body, fitOf);

/**
 * Kết quả lỗi kèm ảnh: hãng chỉ nhận chữ trong tool_result có is_error, mà ảnh (trang đang kẹt ở đâu) lại giúp model
 * sửa lỗi. Chuyển ảnh ra sau tool_result cuối cùng của cùng tin nhắn (hãng đòi tool_result đứng đầu), mỗi ảnh có một
 * dòng nói thuộc lời gọi nào.
 */
function liftErrorImages(bs: Block[], name: (id: string) => string = () => ""): Block[] {
  const moved: Block[] = [];
  const kept = bs.map((b) => {
    const inner = b?.type === "tool_result" && b.is_error ? list(b.content) : null;
    if (!inner?.some((x) => x?.type !== "text")) return b;
    const text = inner.filter((x) => x?.type === "text"), rest = inner.filter((x) => x?.type !== "text");
    const id = String(b.tool_use_id), who = [name(id), id].filter(Boolean).join(" ");
    rest.forEach((x, i) => {
      const nth = rest.length > 1 ? ` ${i + 1}/${rest.length}` : "";
      moved.push({ type: "text", text: FROM(nth, who) }, x);
    });
    return { ...b, content: text.length ? text : "Công cụ báo lỗi, xem ảnh đi kèm." };
  });
  if (!moved.length) return bs;
  const at = kept.reduce((k, b, i) => (b?.type === "tool_result" ? i + 1 : k), 0);
  return [...kept.slice(0, at), ...moved, ...kept.slice(at)];
}
type Shot = {
  content: string; is_error?: boolean; image?: string; mime?: string; more?: { data: string; mime: string }[];
};
/** Kết quả các lời gọi công cụ của một bước → tin nhắn user của API Messages. */
export function claudeToolResults(calls: { id: string; name: string }[], res: Shot[]): Msg {
  const pic = (data: string, media_type: string) => ({ type: "image", source: { type: "base64", media_type, data } });
  const blocks: Block[] = calls.map((c, i) => {
    const r = res[i];
    const content = !r.image ? r.content : [
      // Khối chữ rỗng cũng bị hãng từ chối (400).
      ...(r.content.trim() ? [{ type: "text", text: r.content }] : []),
      pic(r.image, r.mime ?? "image/jpeg"), ...(r.more ?? []).map((m) => pic(m.data, m.mime)),
    ];
    return { type: "tool_result", tool_use_id: c.id, is_error: r.is_error, content };
  });
  return { role: "user", content: liftErrorImages(blocks, (id) => calls.find((c) => c.id === id)?.name ?? "") };
}

// ---- Hãng vẫn trả 400 về ảnh ----
const ABOUT_IMAGE = /\bimages?\b|media_type|is_error/i;
const TOO_MANY = /too many images|(?:at most|maximum(?: of)?|more than|up to|limit of) \d+ images/i;
const TOO_BIG = /dimension|pixel|exceed|too (?:large|big)|\bsize\b/i;
/** "messages.42.content.0.tool_result.content.1.image…" → vị trí ảnh như mapImages đánh ("42.0.1"). */
function spot(msg: string): string | null {
  const m = /messages\.(\d+)\.content\.(\d+)(?:\.tool_result)?(?:\.content\.(\d+))?/.exec(msg);
  return m ? m.slice(1).filter((x) => x !== undefined).join(".") : null;
}
/**
 * Lưới an toàn khi hãng từ chối yêu cầu vì ảnh: bản đã sửa để gửi lại MỘT lần, hoặc null khi lỗi không phải về ảnh hay
 * không có gì để sửa. body là yêu cầu gốc (chưa qua fitClaudeImages). keep: gọi khi bản sửa được nhận, để các bước sau
 * của lượt gửi luôn bản đó thay vì bị từ chối lại ở mỗi bước.
 */
export async function repairClaudeImages(body: Body, msg: string): Promise<{ body: Body; keep: () => void } | null> {
  if (!ABOUT_IMAGE.test(msg) || visionUnsupported(msg)) return null;
  if (/is_error/.test(msg)) {
    let moved = false;
    const messages = msgsOf(body).map((m) => {
      const bs = list(m?.content), next = bs && liftErrorImages(bs);
      if (next === bs) return m;
      moved = true;
      return { ...m, content: next };
    });
    return moved ? { body: { ...body, messages }, keep: () => {} } : null;
  }
  const all: string[] = [], at0 = spot(msg);
  let bad: Source | null = null;
  await mapImages(body, async (s, at) => {
    all.push(at);
    if (at === at0) bad = s;
    return null;
  });
  const named = (bad as Source | null)?.data, big = TOO_BIG.test(msg);
  const drop = TOO_MANY.test(msg) ? new Set(all.slice(0, -KEEP_IMAGES)) : null;
  // Hãng chỉ báo ảnh vi phạm đầu tiên mà yêu cầu chỉ được gửi lại một lần: sửa ảnh bị nêu tên, và xét luôn các ảnh khác
  // theo cùng loại lỗi (quá cỡ, hoặc hỏng).
  const better = async (s: Source, at: string, sent: Fit): Promise<Fit> => {
    if (drop) return drop.has(at) ? CROWD : sent;
    if (typeof sent === "string") return sent;
    // Lỗi về cỡ xét trước: ảnh lành đã thu nhỏ một lần vẫn có thể quá mốc hãng vừa hạ, thu nhỏ thêm từ bản gốc.
    if (big) return await shrink(s, RESCUE_EDGE, s.data === named) ?? sent;
    // Ảnh do Synchro mã hóa lại mà hãng vẫn chê: mã hóa lần nữa cũng vậy.
    if (s.data === named) return sent && sent.data !== s.data ? BROKEN : shrink(s, RESCUE_EDGE, true);
    if (!named) return shrink(s, RESCUE_EDGE, true);
    return sent || await decodes(s) ? sent : BROKEN;
  };
  const fixes: [Source, Fit][] = [];
  const fixed = await mapImages(body, async (s, at) => {
    const sent = await fitOf(s), fit = await better(s, at, sent);
    if (fit !== sent) fixes.push([s, fit]);
    return fit;
  });
  if (!fixes.length) return null;
  // Ghi chú thay ảnh chỉ nhớ cho lượt này: lời chê có thể vì các ảnh khác của yêu cầu, cùng ảnh đó ở đoạn chat khác vẫn
  // phải được gửi. Bản thu nhỏ thì nhớ theo nội dung để mọi lượt sau ra đúng các byte đó.
  const keep = () => {
    for (const [s, fit] of fixes) if (typeof fit === "string") mem.by.set(s, fit); else remember(s, keyOf(s), fit);
  };
  return { body: fixed, keep };
}
