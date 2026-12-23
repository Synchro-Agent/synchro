// Kiểm việc giao hàng khi model định kết thúc lượt: artifact viết dở hay trống, câu "đã tạo tệp X" mà không có tệp nào.
// Người dùng chỉ thấy chữ "đã xong" rồi tìm mãi không ra tệp. Synchro nhắc model làm nốt đúng một lần; vẫn thiếu thì
// câu trả lời kèm lời báo thật (gap) thay vì im lặng. Tệp thuần, không đọc cơ sở dữ liệu, để kiểm thử gọi thẳng được.
import "server-only";
import { splitArtifacts, type ArtBlock } from "../../shared/artifacts";
import { KEEP } from "../../shared/turnfold";
import type { Gap } from "../../shared/gap";
import { falseClaims, fold, type DeliveryCtx } from "./claims";

/** Artifact mở mà chưa đóng ở cuối chữ: vị trí thẻ mở, để nối phần viết tiếp vào đúng chỗ. */
function openArt(text: string): { at: number; ident: string; title: string } | null {
  const last = splitArtifacts(text).at(-1);
  if (last?.kind !== "art" || last.art.complete) return null;
  const { ident, title } = last.art;
  return { at: text.toLowerCase().lastIndexOf("<artifact"), ident, title: title || ident };
}

// Đóng thẻ </artifact> rồi mà nội dung bị cụt: trang chưa đóng thân trang, đoạn script hay style, hình SVG viết dở.
// Mảnh HTML không có thẻ <html> thì trình duyệt tự đóng được, không tính.
const openTail = (s: string, tag: string) => {
  const low = s.toLowerCase(), at = low.search(new RegExp(`<${tag}[\\s>]`));
  return at >= 0 && low.lastIndexOf(`<${tag}`) > low.lastIndexOf(`</${tag}`);
};
function torn(a: ArtBlock): boolean {
  if (a.type === "svg") return openTail(a.content, "svg");
  if (a.type !== "html") return false;
  return openTail(a.content, "script") || openTail(a.content, "style")
    || (/<html[\s>]/i.test(a.content) && !/<\/(?:html|body)\s*>/i.test(a.content));
}
/** Artifact người dùng sẽ thấy là dở hay trống ở bản cuối cùng của nó. */
function badArt(text: string): string | null {
  const bad = new Map<string, string>();
  for (const g of splitArtifacts(text)) {
    if (g.kind !== "art") continue;
    const a = g.art;
    const broken = !a.complete || (!a.patch && (!a.content.trim() || torn(a)));
    if (broken) bad.set(a.ident, a.title || bad.get(a.ident) || a.ident);
    else if (!a.patch) bad.delete(a.ident);
  }
  return [...bad.values()].at(-1) ?? null;
}

/** Câu trả lời cuối còn thiếu gì so với điều nó nói; null khi đủ. */
export function deliveryGap(text: string, c: DeliveryCtx): Gap | null {
  const art = badArt(text), files = falseClaims(text, c).files;
  return art || files.length ? { ...(art ? { art } : {}), ...(files.length ? { files } : {}) } : null;
}

const ask = (s: string) => `<synchro_continue>\n${s}\n</synchro_continue>`;
const CONT_ART = (title: string) => ask(`Artifact "${title}" chưa viết xong: chưa có </artifact>. Viết tiếp ngay từ`
  + " ký tự cuối cùng cho tới </artifact>, chữ mới được nối thẳng vào phần đã viết. Không lặp lại, không mở thẻ <artifact>"
  + " mới, không mở khối ```.");
const EMPTY_ART = (title: string) => ask(`Artifact "${title}" đang trống hoặc dở dang nên người dùng không mở được.`
  + " Viết lại trọn artifact đó với cùng identifier, đủ nội dung và có </artifact>, rồi kết thúc câu trả lời.");
const NO_FILE = (names: string[]) => ask(`Câu trả lời vừa rồi nói đã có ${names.join(", ")} nhưng lượt này chưa giao`
  + " tệp nào như vậy: người dùng không có gì để tải. Tệp chỉ tới người dùng khi run_code ghi vào outputs/ và chạy xong"
  + " không lỗi. Tạo tệp ngay bằng công cụ đang có, rồi viết lại đúng câu báo về tệp; phần còn lại của câu trả lời vẫn"
  + " giữ nguyên, không chép lại. Không tạo được thì nói thẳng là chưa tạo được và vì sao. Nếu câu đó không nói về tệp"
  + ` bạn giao cho người dùng thì chỉ trả lời ${KEEP}.`);
const CAPPED = ask("Câu trả lời vừa rồi bị cắt vì chạm giới hạn độ dài đầu ra. Viết tiếp từ chỗ bị cắt, không lặp lại"
  + " phần đã viết. Nội dung dài (báo cáo, dữ liệu, tài liệu) thì ghi ra tệp bằng nhiều lần gọi công cụ nhỏ thay vì viết hết"
  + " trong một câu trả lời.");
/** Câu trả lời đang viết dở kèm lời báo dừng: artifact chưa đóng nuốt mọi chữ đứng sau nó nên lời báo đứng trước. */
export const stopNote = (text: string, note: string) =>
  (!text.trim() ? note : openArt(text) ? `${note}\n\n${text}` : `${text.trimEnd()}\n\n${note}`);
/** Lời nhắc viết tiếp khi chạm trần đầu ra. */
export const cappedNote = (text: string) => { const o = openArt(text); return o ? CONT_ART(o.title) : CAPPED; };

/** Lời nhắc cho chỗ thiếu. open: chữ của lần sau nối thẳng vào câu này (joinCont). */
export function deliveryAsk(text: string, before: string[], c: DeliveryCtx): { note: string; open: boolean } | null {
  const open = openArt(text);
  if (open) return { note: CONT_ART(open.title), open: true };
  const g = deliveryGap([...before, text].join("\n\n"), c);
  if (!g) return null;
  return { note: g.art ? EMPTY_ART(g.art) : NO_FILE(g.files!), open: false };
}

// Model chép lại đoạn cuối trước khi viết tiếp thì bỏ phần trùng. Đoạn đó còn lặp ở chỗ khác (các hàng bảng giống nhau)
// thì không biết là chép lại hay nội dung thật: giữ nguyên.
const OVERLAP = 40;
const DOC_START = /^\s*(?:<!doctype|<html|<\?xml|<svg)/i;
/** Bản mới mở đầu lại từ đầu tài liệu, không phải phần viết tiếp. */
const restarts = (old: string, now: string) => DOC_START.test(now)
  || (now.trim().length >= 12 && old.trimStart().startsWith(now.trimStart().slice(0, 24)));
/** Chỗ cắt nằm giữa đoạn mã, địa chỉ web: thêm dấu cách là làm hỏng. */
const inToken = (s: string) => (s.match(/```/g)?.length ?? 0) % 2 === 1
  || ((s.split("\n").at(-1) ?? "").match(/`/g)?.length ?? 0) % 2 === 1 || /:\/\/\S*$/.test(s);
/** Nối phần viết tiếp vào phần đã viết. Dán bằng một dòng trống như hai đoạn văn thì hỏng HTML bị cắt giữa thẻ. */
export function joinCont(lead: string, more: string): string {
  const o = openArt(lead);
  let t = more;
  if (o) {
    const again = splitArtifacts(t).find((g) => g.kind === "art" && g.art.ident === o.ident);
    if (again?.kind === "art") {
      const tag = t.toLowerCase().indexOf("<artifact"), old = splitArtifacts(lead).at(-1);
      // Viết lại từ đầu: bản mới thay bản dở. Chỉ bọc phần tiếp trong thẻ mới: bỏ thẻ đó rồi nối, không thì mất nửa
      // đầu.
      if (again.art.patch || (old?.kind === "art" && restarts(old.art.content, again.art.content))) {
        return lead.slice(0, o.at) + t;
      }
      t = t.slice(t.indexOf(">", tag) + 1);
    }
    const fence = /^\s*```[\w-]*\n/.exec(t);
    if (fence) t = t.slice(fence[0].length).replace(/\n```\s*(?=<\/artifact>|$)/, "\n");
  }
  const start = t.slice(0, OVERLAP), once = lead.indexOf(start) === lead.lastIndexOf(start);
  for (let n = once ? Math.min(lead.length, t.length, 400) : 0; n >= OVERLAP; n--) {
    if (lead.endsWith(t.slice(0, n))) return lead + t.slice(n);
  }
  // Câu văn bị cắt ngay sau dấu câu: model viết tiếp không kèm dấu cách. Sau dấu chấm mà chữ tiếp theo không viết hoa
  // thì là đang giữa một tên ("bao-cao." + "docx"), không phải câu mới.
  const gap = (/[.!?…]$/.test(lead) && /^\p{Lu}/u.test(t)) || (/[,;:]$/.test(lead) && /^\p{L}/u.test(t));
  return !o && gap && !inToken(lead) ? `${lead} ${t}` : lead + t;
}

/** Câu trả lời đã viết, chờ model đáp lời nhắc về tệp. said: các câu chỉ báo giao tệp trong đó. */
export type Claim = { text: string; said: string[] };
export const claimOf = (text: string, c: DeliveryCtx): Claim => ({ text, said: falseClaims(text, c).said });
const BLOCK = /<artifact\b[^>]*>[\s\S]*?(?:<\/artifact>|$)/gi;
// Model nhận là chưa làm được tệp.
const ADMIT = new RegExp("(?<!\\p{L})(?:chưa|không)\\s+(?:(?:thể|hề|kịp|thực sự|từng)\\s+)*(?:tạo|xuất|lưu"
  + "|dựng|ghi|viết|làm|soạn|gửi|đính kèm|sửa|cập nhật|giao|có\\s+(?:tệp|file)|chạy)(?!\\p{L})"
  + "|\\b(?:could|can|did|have|has|was|were)(?:\\s+not|n['’]t)\\b|\\bunable\\b", "iu");
// Model giải thích câu đó nói về tệp của người khác.
const OTHER = new RegExp("(?<!\\p{L})(?:(?:không|chẳng)\\s+phải\\s+(?:là\\s+)?(?:tệp|file|lời|câu|mình|tôi|do|bản)"
  + "|(?:chỉ\\s+)?(?:nói|nhắc)\\s+(?:về|tới|đến)\\s+(?:tệp|file))(?!\\p{L})|\\brefer(?:s|red|ring)?\\s+to\\b", "iu");
/**
 * Câu trả lời cuối sau lời nhắc về tệp. made: lần nhắc đã giao tệp mới; ok: câu gốc không báo giao tệp. Người dùng
 * không thấy lời nhắc, nên nội dung câu gốc phải còn đủ: chỉ câu báo tệp sai được thay.
 */
export function settleClaim(claim: Claim, text: string, made = false): { text: string; ok: boolean } {
  const t = text.trim();
  if (!t) return { text: claim.text, ok: false };
  if (/<keep\s*\/?>/i.test(t)) return { text: claim.text, ok: true };
  const redone = new Set(splitArtifacts(t).flatMap((g) => (g.kind === "art" && !g.art.patch ? [g.art.ident] : [])));
  const again = falseClaims(t, { outs: [] }).any;
  if (!made && !redone.size && !again && !ADMIT.test(t)) {
    return OTHER.test(t) ? { text: claim.text, ok: true } : { text: `${claim.text.trimEnd()}\n\n${t}`, ok: false };
  }
  // Artifact trống vừa được viết lại: bỏ bản trống, không thành hai phiên bản.
  const old = (b: string) => splitArtifacts(b).some((g) => g.kind === "art" && redone.has(g.art.ident));
  let kept = claim.text.replace(BLOCK, (b) => (old(b) ? "" : b));
  for (const s of claim.said) kept = kept.replace(s, "");
  // Model vẫn chép lại cả câu trả lời: đoạn nào đã có trong lần đáp thì không giữ hai lần.
  const all = fold(t);
  kept = kept.split(/\n{2,}/).filter((p) => p.trim() && !all.includes(fold(p.trim()))).join("\n\n").trim();
  return { text: kept ? `${kept}\n\n${t}` : t, ok: false };
}

/** Tên tệp người dùng gửi kèm trong đoạn chat (thẻ [File: …], <file name="…">, khối tài liệu). */
export function attachedNames(messages: unknown): string[] {
  const out = new Set<string>();
  for (const m of Array.isArray(messages) ? messages : []) {
    const msg = m as { role?: unknown; content?: unknown };
    if (msg?.role !== "user") continue;
    const blocks = Array.isArray(msg.content) ? msg.content : [{ text: msg.content }];
    for (const b of blocks as { text?: unknown; name?: unknown; title?: unknown }[]) {
      for (const n of [b?.name, b?.title]) if (typeof n === "string") out.add(n);
      if (typeof b?.text !== "string") continue;
      for (const f of b.text.matchAll(/^\[File: ([^\]\n]+)|<file name="([^"]+)"/gm)) out.add((f[1] ?? f[2]).trim());
    }
  }
  return [...out];
}
