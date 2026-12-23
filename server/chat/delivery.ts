// Kiểm việc giao hàng khi model định kết thúc lượt: artifact viết dở hay trống, câu "đã tạo tệp X" mà không có tệp nào.
// Người dùng chỉ thấy chữ "đã xong" rồi tìm mãi không ra tệp. Synchro nhắc model làm nốt đúng một lần; vẫn thiếu thì
// câu trả lời kèm lời báo thật (gap) thay vì im lặng. Tệp thuần, không đọc cơ sở dữ liệu, để kiểm thử gọi thẳng được.
import "server-only";
import { hasArtifacts, splitArtifacts } from "../../shared/artifacts";
import { sandboxFile } from "../../shared/mdparse";
import { KEEP } from "../../shared/turnfold";
import type { Gap } from "../../shared/gap";

const EXT = "docx?|xlsx?|pptx?|pdf|csv|zip|mp4|mov|webm|gif|mp3|wav|png|jpe?g|epub|psd|ics";
const NAME = new RegExp(`[\\p{L}\\p{N}][\\p{L}\\p{N}_().-]*\\.(?:${EXT})(?![\\p{L}\\p{N}_/-])`, "giu");
export const isDeliverable = (name: string) => new RegExp(`\\.(?:${EXT})$`, "i").test(name);
// Bản trình bày, tài liệu trong artifact tải về được ở các dạng này từ khung xem, không cần tệp riêng.
const FROM_ART = /\.(?:pptx?|pdf|docx?|png|jpe?g)$/i;

const VERB = "tạo|xuất|lưu|dựng|ghi|viết|làm|soạn|chuẩn bị|hoàn thành|hoàn thiện|đóng gói|kết xuất|render|gửi|đính kèm"
  + "|tải lên|sửa|chỉnh|cập nhật|chuyển|gộp|tách|nén";
const MADE = new RegExp(`(?<!\\p{L})(?:đã|vừa)\\s+(?:\\p{L}+\\s+)?(?:${VERB})(?!\\p{L})`
  + "|(?<!\\p{L})(?:tệp|file|bản)\\s.*(?:sẵn sàng|đính kèm|ở dưới|bên dưới)"
  + "|\\b(?:I|we)(?:'ve|\\s+have)?\\s+(?:just\\s+|also\\s+)?(?:created|made|saved|generated|exported|built"
  + "|written|wrote|prepared|attached|updated|converted|rendered)\\b"
  + "|\\b(?:is|are)\\s+(?:now\\s+)?(?:ready|attached|available)\\b"
  + "|\\b(?:has|have)\\s+been\\s+(?:created|saved|generated|exported|attached)\\b"
  + "|\\bhere(?:'s|\\s+is|\\s+are)\\s+(?:the|your)\\b", "iu");
// Câu phủ định, điều kiện, hay kể việc người dùng đã làm: không phải lời báo giao tệp.
const NOT = new RegExp("(?<!\\p{L})(?:chưa|không|nếu|khi|hãy|ví dụ|chẳng hạn|(?:bạn|anh|chị)\\s+(?:đã|vừa))(?!\\p{L})"
  + "|\\b(?:not|if|when|once|after|you(?:'ve|\\s+have)?|e\\.g)\\b|n't\\b", "iu");
// "Đã tạo xong file Word, bạn tải ở bên dưới": không nêu tên tệp nhưng mời tải về.
const KIND = /(?<!\p{L})(?:tệp|file|bản|bảng tính|tài liệu)\s+(?:word|excel|powerpoint|pdf|csv|zip|video|mp3|mp4)\b/iu;
const FETCH = /(?<!\p{L})(?:tải\s+(?:về|xuống|ngay|ở|tại)|đính kèm|bên dưới|ở dưới|download|attached)(?!\p{L})/iu;

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase()
  .replace(/[\s_]+/g, "-");
/** Tên trong câu có thể chỉ là phần cuối của tên tệp có dấu cách ("Báo cáo quý.docx" đọc ra "quý.docx"). */
const sameFile = (said: string, real: string) => {
  const a = fold(said), b = fold(real);
  return b === a || b.endsWith(`-${a}`);
};
const LINK = /\]\(\s*<?([^)>]+?)>?\s*\)/g;
const FENCE = /```[\s\S]*?(?:```|$)/g;

export type DeliveryCtx = {
  /** Tệp lượt này đã giao, kể cả thẻ "chưa giao được" (người dùng đã được báo). */
  outs: { name: string }[];
  /** Tệp cùng tên còn trong tài khoản (lượt trước đã giao). */
  had?: (name: string) => boolean;
  /** Tệp người dùng gửi kèm. */
  attached?: string[];
  /** Lượt đã ghi qua connector, máy Mac, trình duyệt: tệp có thể nằm ở đó, Synchro không thấy. */
  outside?: boolean;
};

/** Artifact mở mà chưa đóng ở cuối chữ: vị trí thẻ mở, để nối phần viết tiếp vào đúng chỗ. */
function openArt(text: string): { at: number; ident: string; title: string } | null {
  const last = splitArtifacts(text).at(-1);
  if (last?.kind !== "art" || last.art.complete) return null;
  const { ident, title } = last.art;
  return { at: text.toLowerCase().lastIndexOf("<artifact"), ident, title: title || ident };
}

/** Artifact người dùng sẽ thấy là dở hay trống ở bản cuối cùng của nó. */
function badArt(text: string): string | null {
  const bad = new Map<string, string>();
  for (const g of splitArtifacts(text)) {
    if (g.kind !== "art") continue;
    const a = g.art;
    if (!a.complete || (!a.patch && !a.content.trim())) bad.set(a.ident, a.title || bad.get(a.ident) || a.ident);
    else if (!a.patch) bad.delete(a.ident);
  }
  return [...bad.values()].at(-1) ?? null;
}

/** Tên các tệp câu trả lời nói là đã giao mà không có thật. */
function missingFiles(text: string, c: DeliveryCtx): string[] {
  const segs = splitArtifacts(text), arts = segs.some((g) => g.kind === "art");
  const plain = segs.map((g) => (g.kind === "text" ? g.text : "\n")).join("");
  // Tên tệp nằm trong mã hay trong tệp người dùng gửi là thứ đang được nói tới, không phải tệp đem giao.
  const code = (plain.match(FENCE) ?? []).map(fold).join("\n"), prose = plain.replace(FENCE, "\n");
  const real = (n: string) => c.outs.some((o) => sameFile(n, o.name)) || (c.attached ?? []).some((a) => sameFile(n, a))
    || code.includes(fold(n)) || !!c.had?.(n) || (arts && FROM_ART.test(n));
  const out = new Set<string>();
  // Link tới tệp trong hộp cát (sandbox:/mnt/data/x.docx): bấm không được gì nếu tệp đó chưa được giao.
  for (const m of prose.matchAll(LINK)) {
    const n = sandboxFile(m[1]);
    if (n && isDeliverable(n) && !real(n)) out.add(n);
  }
  if (c.outside) return [...out];
  const lines = prose.replace(LINK, "]").replace(/https?:\/\/\S+/g, " ").split(/\n+|(?<=[.!?…])\s+/)
    .filter((l) => !/^\s*>/.test(l));
  for (const l of lines) {
    const names = [...l.matchAll(NAME)], end = names.at(-1);
    if (!end || !MADE.test(l) || NOT.test(l.slice(0, end.index + end[0].length))) continue;
    for (const m of names) if (!real(m[0])) out.add(m[0]);
  }
  if (!out.size && !c.outs.length && !arts && FETCH.test(prose)) {
    const l = lines.find((s) => MADE.test(s) && KIND.test(s) && !NOT.test(s));
    if (l) out.add(KIND.exec(l)![0]);
  }
  return [...out].slice(0, 6);
}

/** Câu trả lời cuối còn thiếu gì so với điều nó nói; null khi đủ. */
export function deliveryGap(text: string, c: DeliveryCtx): Gap | null {
  const art = badArt(text), files = missingFiles(text, c);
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
  + " không lỗi. Tạo tệp ngay bằng công cụ đang có rồi trả lời lại. Không tạo được thì nói thẳng là chưa tạo được và vì"
  + ` sao. Nếu câu đó không nói về tệp bạn giao cho người dùng thì chỉ trả lời ${KEEP}.`);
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
/** Nối phần viết tiếp vào phần đã viết. Dán bằng một dòng trống như hai đoạn văn thì hỏng HTML bị cắt giữa thẻ. */
export function joinCont(lead: string, more: string): string {
  const o = openArt(lead);
  let t = more;
  if (o) {
    // Model viết lại artifact từ đầu thay vì viết tiếp: bản mới thay bản dở, không lồng vào nhau.
    if (splitArtifacts(t).some((g) => g.kind === "art" && g.art.ident === o.ident)) return lead.slice(0, o.at) + t;
    const fence = /^\s*```[\w-]*\n/.exec(t);
    if (fence) t = t.slice(fence[0].length).replace(/\n```\s*(?=<\/artifact>|$)/, "\n");
  }
  const start = t.slice(0, OVERLAP), once = lead.indexOf(start) === lead.lastIndexOf(start);
  for (let n = once ? Math.min(lead.length, t.length, 400) : 0; n >= OVERLAP; n--) {
    if (lead.endsWith(t.slice(0, n))) return lead + t.slice(n);
  }
  // Câu văn bị cắt ngay sau dấu câu: model viết tiếp không kèm dấu cách.
  return !o && /[.,;:!?…]$/.test(lead) && /^\p{L}/u.test(t) ? `${lead} ${t}` : lead + t;
}

// Câu trả lời dài hơn mốc này là nội dung người dùng cần, dù câu nói về tệp trong đó sai: giữ, lời sau nối vào dưới.
const LONG = 400;
const BLOCK = /<artifact\b[^>]*>[\s\S]*?(?:<\/artifact>|$)/gi;
/** Câu trả lời cuối sau lời nhắc về tệp. claim: câu đã viết trước lời nhắc; ok: model nói câu đó không báo giao tệp. */
export function settleClaim(claim: string, text: string): { text: string; ok: boolean } {
  const t = text.trim(), ok = t.replace(/\s/g, "") === KEEP;
  if (!t || ok) return { text: claim, ok };
  if (claim.length <= LONG && !hasArtifacts(claim)) return { text, ok };
  // Artifact trống vừa được viết lại: bỏ bản trống, không thành hai phiên bản.
  const redone = new Set(splitArtifacts(t).flatMap((g) => (g.kind === "art" && !g.art.patch ? [g.art.ident] : [])));
  const kept = claim.replace(BLOCK, (b) => (splitArtifacts(b).some((g) => g.kind === "art" && redone.has(g.art.ident))
    ? "" : b)).trim();
  return { text: kept ? `${kept}\n\n${t}` : t, ok };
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
