// Câu nào trong câu trả lời báo là đã giao tệp cho người dùng. Bắt sót thì người dùng tìm mãi không ra tệp; bắt nhầm
// thì tốn một lần gọi model, có khi hiện lời báo sai. Nên phải biết AI làm việc đó: "mình đã tạo", "đã xuất", "tệp đã
// được lưu" là model; "anh Nam đã gửi", "lệnh trên đã ghi" là người khác, vật khác. Tệp thuần, không đọc cơ sở dữ liệu.
import "server-only";
import { splitArtifacts } from "../../shared/artifacts";
import { sandboxFile } from "../../shared/mdparse";

// Tệp chỉ tới người dùng khi Synchro giao; tệp chữ, mã nguồn thì nội dung nằm trong khung mã cũng coi như đã giao.
const HARD = "docx?|xlsx?|pptx?|pdf|csv|zip|mp4|mov|webm|gif|mp3|wav|png|jpe?g|epub|psd|ics";
const SOFT = "html?|json|txt|md|svg|py|xml|ya?ml|sql|srt|rtf|webp";
const NAME = new RegExp(`(?<![\\p{L}\\p{N}])[\\p{L}\\p{N}][\\p{L}\\p{N}_().-]{0,120}\\.`
  + `(?:${HARD}|${SOFT})(?![\\p{L}\\p{N}_/-])`, "giu");
export const isDeliverable = (name: string) => new RegExp(`\\.(?:${HARD})$`, "i").test(name);
const isSoft = (name: string) => new RegExp(`\\.(?:${SOFT})$`, "i").test(name);
// Bản trình bày, tài liệu trong artifact tải về được ở các dạng này từ khung xem, không cần tệp riêng.
const FROM_ART = /\.(?:pptx?|pdf|docx?|png|jpe?g)$/i;

export type DeliveryCtx = {
  /** Tệp lượt này đã giao, kể cả thẻ "chưa giao được" (người dùng đã được báo). */
  outs: { name: string }[];
  /** Tệp cùng tên đã giao ở lượt trước của đoạn chat này, còn trong tài khoản. */
  had?: (name: string) => boolean;
  /** Tệp người dùng gửi kèm. */
  attached?: string[];
  /** Lượt đã ghi qua connector, máy Mac, trình duyệt: tệp có thể nằm ở đó, Synchro không thấy. */
  outside?: boolean;
};

const word = (s: string) => `(?<!\\p{L})(?:${s})(?!\\p{L})`;
const re = (s: string, flags = "iu") => new RegExp(s, flags);
const EDIT = "sửa|chỉnh|cập nhật|bổ sung|thêm|điền|gộp|tách|nén|chuyển|lưu|xuất|viết lại|làm lại|tạo lại|dịch"
  + "|updated|edited|revised|modified|converted|saved|exported";
const VERB = "tạo|xuất|lưu|dựng|ghi|viết|làm|soạn|chuẩn bị|hoàn thành|hoàn thiện|đóng gói|kết xuất|render|gửi|đính kèm"
  + `|tải lên|${EDIT.split("|updated")[0]}`;
const DONE_EN = "created|made|saved|generated|exported|built|written|wrote|prepared|attached|updated|converted|rendered"
  + "|edited|revised|modified|put\\s+together";
// "đã phân tích số liệu và lưu vào": động từ giao tệp đứng sau chữ "và".
const MADE = re(`${word("đã|vừa")}\\s+(?:[^.]{0,60}?${word("và")}\\s+(?:đã\\s+)?)?(?:\\p{L}+\\s+)?(${word(VERB)})`);
const MADE_EN = re("\\b(?:I|we)(?:['’]ve|\\s+have)?\\s+(?:[^.]{0,60}?\\band\\s+)?(?:(?:just|also|now|\\w+ly)\\s+)*"
  + `(${DONE_EN})\\b`);
const PASSIVE = re(`${word("đã|vừa")}\\s+được\\s+(?:\\p{L}+\\s+)?(${word(VERB.replace("|gửi", ""))})`
  + `|\\b(?:has|have)\\s+been\\s+(?:\\w+ly\\s+)?(${DONE_EN})\\b`);
const DONE = re(word("tệp|file|bản|báo cáo|tài liệu|video|bảng tính|slide|ảnh|kết quả") + "(?:\\s+\\p{L}+){0,3}\\s+"
  + word("đã|vừa") + `\\s+${word("hoàn thành|hoàn tất|hoàn thiện|xong")}`);
const FINISH = re(`(${word(VERB)})\\s+xong(?!\\p{L})`);
const ME = re(`${word("mình|tôi|em|tớ|chúng tôi|chúng mình|synchro")}(?:\\s+(?:cũng|đều|hiện))?\\s*$`);
const LEAD = new Set(("xong ok okay vâng dạ rồi được và cũng hiện nhé nha ạ đây hoàn tất các những tệp file files"
  + " như bạn yêu cầu theo").split(" "));
// \u0001…\u0002: chỗ của tên tệp trong câu (named), để dấu chấm, dấu ngoặc trong tên không cắt câu.
const GLUE = "[\\s:*_`\"“[]*";
const HERE = re(`${word("đây(?:\\s+là)?|gửi bạn|gửi anh|gửi chị")}${GLUE}`
  + `(?:${word("tệp|file|bản|link|word|excel|powerpoint|pdf|csv|zip|video|kết quả|báo cáo"
    + "|hoàn chỉnh|mới")}${GLUE})*\\u0001`
  + "|\\bhere(?:['’]s|\\s+is|\\s+are)\\s+(?:the|your)\\s+(?:(?!of\\b|in\\b|from\\b)\\w+\\s+){0,3}\\u0001");
const READY = re(`${word("sẵn sàng|đính kèm|(?:ở|bên|ngay|phía) dưới|tại đây")}`
  + "|\\b(?:is|are)\\s+(?:now\\s+)?(?:ready|attached|available)\\b|\\bdownload\\b.*\\b(?:below|here)\\b");
// Phủ định, điều kiện, việc của người dùng: không phải lời báo giao tệp. Chỉ xét trong vế câu có động từ, vì "sau khi
// phân tích, mình đã tạo…" vẫn là lời báo.
const NOT = re(word("chưa|không|nếu|khi|hãy|sẽ|ví dụ|chẳng hạn|bởi"
  + "|(?<!của\\s+)(?:bạn|anh|chị)\\s+(?:(?:đã|vừa)|(?:gửi|đưa|tải lên|cung cấp|chia sẻ))")
  + "|\\b(?:not|if|when|once|after|e\\.g)\\b"
  + "|\\byou(?:['’]ve|\\s+have)?\\s+(?:sent|shared|uploaded|attached|provided|saved)\\b"
  + "|n['’]t\\b");
// "Thư có tệp a.docx đính kèm", "bạn nhớ đính kèm cv.pdf": nói về tệp ở nơi khác, không phải mời tải về.
const AWAY = re(word("có(?!\\s+thể)|nhớ|cần|phải|nên|thư|mail|email"));
// "Email từ Lan: đã gửi hop-dong.pdf": lời của người khác được thuật lại.
const QUOTE = re(word("thư|mail|email|tin nhắn|từ|nhắn|nói|viết|báo"));
const PAST = re(word("(?:lượt|lần|hôm|phần|câu)\\s+trước|trước đó|lúc nãy|ban nãy|hôm qua")
  + "|\\b(?:earlier|previously|yesterday)\\b");
const FILES = re(word("tệp|file|files|tài liệu|bản|documents?"));
// Không nêu tên tệp: nêu loại tệp là đủ. "Video", "bảng tính" có thể nằm ngay trong câu trả lời nên phải mời tải về.
const KIND = re(word("(?:tệp|file|bản)\\s+(?:word|excel|powerpoint|pdf|csv|zip|video|mp3|mp4)"
  + "|(?:word|excel|powerpoint|pdf|csv|zip)\\s+(?:file|document|report|deck)"));
const LOOSE = re(word("video|bộ slide|bài thuyết trình|bảng tính|tài liệu|báo cáo|tệp|file"));
const FETCH = re(word("tải\\s+(?:về|xuống|ngay|ở|tại|bản)|đính kèm|download|attached"));
const PICK_UP = re(word("tải\\s+(?:về|xuống|ngay|ở|tại)|download"));
const FRESH = re(word("bản\\s+(?:mới|đã sửa|cập nhật)"));
// Tên đứng sau các chữ này là nguồn để làm, không phải tệp làm ra; "chuyển a.docx sang b.pdf" cũng vậy.
const FROM = re(word("từ|theo|dựa trên|của|đọc|from|based on|of") + "\\s+(?:(?:tệp|file)\\s+)?$");
const INTO = re(`^\\s*${word("sang|thành|to|into")}`);
const CUT = re(`[,;:—–()]|\\s-\\s|[.!?…]\\s|${word("nhưng|nên|sau đó|rồi|but")}`, "giu");

const LINK = /\]\(\s*<?([^)>]+?)>?\s*\)/g, WEB_LINK = /\[[^\]\n]*\]\(\s*<?https?:[^)]*\)|https?:\/\/\S+/g;
const FENCE = /```[\s\S]*?(?:```|$)/g;
const ITEM = /^\s*(?:[-*•+]|\d{1,2}[.)])\s+/;
// Hết dòng, hoặc hết câu (dấu chấm sau số thứ tự của danh sách không phải hết câu).
const UNIT = /\n+|(?<!^[ \t]*\d{1,2}\.)(?<=[.!?…])\s+/m;

export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase()
  .replace(/[\s_]+/g, "-");
/** Tên trong câu có thể chỉ là phần cuối của tên tệp có dấu cách ("Báo cáo quý.docx" đọc ra "quý.docx"). */
const sameFile = (said: string, real: string) => {
  const a = fold(said), b = fold(real);
  return b === a || b.endsWith(`-${a}`);
};
const plain = (s: string) => s.replace(/\u0001\d+\u0002/g, " ")
  .replace(/[*_`#>|"“”[\]]|\p{Extended_Pictographic}/gu, " ");
const onlyLead = (s: string) => plain(s).replace(ME, " ").split(/[^\p{L}\p{N}]+/u)
  .every((w) => !w || LEAD.has(w.toLowerCase()));

// Một câu dài hơn mốc này là dữ liệu dán vào, không phải lời báo.
const UNIT_MAX = 2000;
type Said = { names: { name: string; edit: boolean }[]; claims: boolean; pure: boolean };
/** Một câu: tên các tệp nó báo đã giao; pure: cả câu chỉ có lời báo đó, bỏ đi không mất nội dung nào khác. */
function readUnit(raw: string): Said {
  const none: Said = { names: [], claims: false, pure: false };
  const web = /https?:/i.test(raw), all: string[] = [];
  const s = raw.replace(WEB_LINK, " ").replace(LINK, "]").replace(ITEM, "")
    .replace(NAME, (n) => { all.push(n); return `\u0001${all.length - 1}\u0002`; })
    // "Báo cáo đã hoàn thành: bao-cao.docx": tên sau dấu hai chấm thuộc về vế đứng trước.
    .replace(/:([\s*_`"“]*\u0001)/g, " $1");
  if (s.length > UNIT_MAX || /\?\s*$/.test(s) || /^\s*>/.test(raw) || PAST.test(s)) return none;
  const out: Said = { ...none, names: [] };
  const take = (part: string, edit: boolean) => {
    for (const m of part.matchAll(/\u0001(\d+)\u0002/g)) {
      const source = FROM.test(plain(part.slice(0, m.index))) || INTO.test(part.slice(m.index + m[0].length));
      if (!source) out.names.push({ name: all[Number(m[1])], edit });
    }
  };
  let at = 0, edit = false, prev = "";
  for (const part of s.split(CUT)) {
    const from = s.indexOf(part, at), has = part.includes("\u0001");
    const told = s[from - 1] === ":" && QUOTE.test(prev);
    at = from + part.length;
    prev = plain(part);
    const act = MADE.exec(part), en = MADE_EN.exec(part), pas = PASSIVE.exec(part);
    const who = act ?? FINISH.exec(part), subject = who ? part.slice(0, who.index) : "";
    const mine = !!who && (ME.test(plain(subject)) || (!told && onlyLead(subject)));
    const hit = mine ? who : en ?? pas;
    // Người khác, vật khác làm: "bên dưới", "đính kèm" trong vế đó cũng không phải lời mời tải về của model.
    const invite = !hit && !act && ((has && HERE.test(part))
      || (!web && (has || KIND.test(part)) && READY.test(part) && !AWAY.test(plain(part))));
    const done = DONE.test(plain(part));
    const upto = has ? part.slice(0, part.lastIndexOf("\u0001")) : part;
    if ((hit || invite || done) && !NOT.test(plain(upto))) {
      const verb = hit ? hit[1] ?? hit[2] ?? "" : "";
      edit = re(`^(?:${EDIT})$`).test(verb.trim()) || FRESH.test(s);
      const tail = hit ? part.slice(hit.index + hit[0].length) : part;
      take(tail.includes("\u0001") ? tail : part, edit);
      if (!out.claims) out.pure = onlyLead(s.slice(0, from + (hit?.index ?? 0)));
      out.claims = true;
    } else if (out.claims && has && plain(part).trim().length <= 25 && !NOT.test(plain(part))) take(part, edit);
  }
  const rest = plain(s).replace(/\d+\s+(?:tệp|file)/gi, " ").trim();
  out.pure &&= rest.length <= 110 && !/\d/.test(rest);
  return out;
}
/** Dòng danh sách mở đầu bằng tên tệp, hoặc "Nhãn: tên tệp". */
function itemName(raw: string): string | null {
  if (!ITEM.test(raw)) return null;
  const s = raw.replace(ITEM, "").replace(WEB_LINK, " ").replace(LINK, "]").replace(/^[^\p{L}\p{N}]+/u, "");
  const m = [...s.matchAll(NAME)][0];
  return m && (m.index === 0 || (m.index <= 40 && /[:–—-]\W*$/.test(s.slice(0, m.index)))) ? m[0] : null;
}

/** Tệp câu trả lời nói là đã giao mà không có thật, kèm nguyên văn các câu chỉ nói điều đó (said). */
export function falseClaims(text: string, c: DeliveryCtx): { files: string[]; said: string[]; any: boolean } {
  const segs = splitArtifacts(text), arts = segs.some((g) => g.kind === "art");
  const whole = segs.map((g) => (g.kind === "text" ? g.text : "\n")).join("").normalize("NFC");
  const code = (whole.match(FENCE) ?? []).map(fold).join("\n"), prose = whole.replace(FENCE, "\n");
  const known = (n: string) => (c.attached ?? []).some((a) => sameFile(n, a)) || !!c.had?.(n);
  // Tệp gửi kèm, tệp cũ: nói đã sửa thì phải có bản mới, trừ khi bản sửa viết trọn ngay trong câu trả lời.
  const inline = arts || !!code || (prose.length > 500 && !FETCH.test(prose));
  const real = (n: string, edit: boolean) => c.outs.some((o) => sameFile(n, o.name)) || code.includes(fold(n))
    || (arts && FROM_ART.test(n)) || (isSoft(n) && (arts || !!code))
    || (known(n) && (!edit || !!c.outs.length || inline));
  const files = new Set<string>(), said = new Set<string>();
  // Link tới tệp trong hộp cát (sandbox:/mnt/data/x.docx): bấm không được gì nếu tệp đó chưa được giao.
  const units = prose.split(UNIT);
  for (const u of units) {
    for (const m of u.matchAll(LINK)) {
      const n = sandboxFile(m[1]);
      if (!n || !(isDeliverable(n) || isSoft(n)) || real(n, false)) continue;
      files.add(n);
      const rest = plain(u.replace(LINK, "]").replace(NAME, " ")).trim();
      if (rest.length <= 60 && !/\d/.test(rest)) said.add(u.trim());
    }
  }
  if (c.outside) return { files: [...files].slice(0, 6), said: [...said], any: files.size > 0 };
  const read = units.map(readUnit);
  read.forEach((r, i) => {
    if (!r.claims) return;
    const bad = r.names.filter((n) => !real(n.name, n.edit)), list: string[] = [];
    // "Mình đã tạo 2 tệp:" rồi tới danh sách tên tệp.
    if (!r.names.length && (FILES.test(units[i]) || /:\W*$/.test(units[i]))) {
      for (let k = i + 1; k < units.length; k++) {
        const n = itemName(units[k]);
        if (n && !real(n, false)) { files.add(n); list.push(units[k].trim()); }
        else if (!ITEM.test(units[k]) && units[k].trim()) break;
      }
    }
    for (const n of bad) files.add(n.name);
    if (r.pure && (bad.length || list.length)) for (const u of [units[i].trim(), ...list]) said.add(u);
  });
  if (!files.size && !c.outs.length && !arts && !prose.match(NAME)) {
    const near = (i: number) => PICK_UP.test(`${units[i]} ${units[i + 1] ?? ""}`);
    const k = read.findIndex((r, i) => r.claims
      && ((!code && KIND.test(units[i])) || (LOOSE.test(units[i]) && near(i))));
    if (k >= 0) {
      files.add((KIND.exec(units[k]) ?? LOOSE.exec(units[k]))![0]);
      if (read[k].pure) said.add(units[k].trim());
    }
  }
  return { files: [...files].slice(0, 6), said: [...said], any: read.some((r) => r.claims) };
}
