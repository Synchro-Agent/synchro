// Câu đầu của một kết quả Autopilot: dòng kết quả mở đầu bằng điều tìm được, không phải tên việc. Bỏ tiêu đề, bảng,
// khối mã, artifact, lời chào và câu dẫn ("Dưới đây là…:"); chỉ có những thứ đó thì lấy tiêu đề đầu tiên.
// Hàm thuần, dùng chung cho máy chủ, giao diện và kiểm thử.
const GREET = new RegExp("^(?:(?:xin )?chào(?! (?:cờ|giá|hàng|bán))|dạ|vâng|được rồi|dưới đây|sau đây|đây là|"
  + "hi\\b(?!-)|hello\\b|sure\\b|okay\\b|ok\\b|here(?:'s| is| are)\\b|"
  + "below (?:is|are)\\b|i(?:'ve| have) (?:completed|finished))", "i");
// "Mình đã tổng hợp tin hôm nay." chỉ báo xong; có số hay thêm một vế ("…12 trang, không có gì đổi") thì là kết quả.
const DID = new RegExp("^(?:mình|tôi|em) đã (?:hoàn|làm|tổng|xong|tìm|tra|chuẩn bị|soạn|viết|tạo|đọc|xem|rà|kiểm|lập|"
  + "dựng|chạy)(?:[^,;:\\d]*|.*(?:đây là|dưới đây|sau đây|như sau).*)$", "i");
// Lời chào đứng chung dòng với kết quả: "Chào bạn! Hôm nay có 5 thư."
const HEY = new RegExp("^(?:(?:xin )?chào(?: (?:bạn|anh|chị|em|cả nhà|mọi người|quý|buổi|sếp)[^.!?,:]{0,25})?|"
  + "(?:hi|hello|hey)(?: (?:there|everyone|all))?|dạ|vâng|sure|ok|okay)[.!,]+\\s+(?=\\S)", "i");
// Nhãn đứng trước kết luận: "Tóm tắt: giá tăng" chỉ còn "Giá tăng".
const LABEL = /^(?:tóm tắt|kết luận|kết quả|điều chính|điểm chính|tl;?dr|summary|conclusion|key point|result)\s*[:：-]\s*/i;

/** Chữ thuần của một dòng Markdown. */
const plain = (s: string) => s
  .replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]+>/g, "")
  .replace(/(\*\*|__|~~|`)/g, "").replace(/(^|\s)[*_](\S[^*_]*)[*_](?=[\s.,;:!?)]|$)/g, "$1$2")
  .replace(/^\s*(?:>+|[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "").replace(/\s+/g, " ").trim();
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Lời kể việc sắp làm hay đang làm ("Mình sẽ tìm…", "Để mình đọc…", "Let me check…"): có CLI gộp mọi câu model nói
// giữa các lần gọi công cụ vào đầu câu trả lời, không có dấu nào tách chúng với kết quả. Chỉ nhận ra bằng chữ, nên kể
// rõ từng động từ tra cứu, làm việc: câu không chắc thì coi là kết quả ("Mình sẽ nhắc bạn lúc 8 giờ").
const END = "(?=[\\s,.:;!?…)]|$)";
// "Chúng ta cần chuẩn bị tài liệu" là điều rút ra cho cả nhóm, không phải bước model sắp làm.
const ME = "(?:mình|tôi|em|chúng ta(?! (?:cần|phải) ))";
const DO = "(?:tìm|tra|kiểm|xem|đọc|mở|tải|lấy|chạy|phân tích|tổng hợp|so sánh|đối chiếu|viết|tạo|dùng|sử dụng|gọi|thử|"
  + "bắt đầu|chuẩn bị|rà|xác minh|truy cập|thu thập|lọc|tính|soạn|dựng|khám phá|nghiên cứu|khảo sát|quét|nạp|"
  + "kết nối|vào|ghé|liệt kê|lập|lên|tham khảo|cập nhật|làm(?! việc)|thực hiện|trích|xử lý|dò|nhìn|điều tra|tóm tắt|"
  + `sắp xếp|bổ sung|xây dựng|thiết kế|vẽ|ghi|lưu|đi sâu)${END}(?! (?:thấy|được|ra|xong)${END})`;
const HOW = "(?:(?:sẽ|đang|cần|phải|muốn|xin|sắp|định|cùng|cũng|tiếp tục|tiến hành|lần lượt|nhanh chóng|nhanh|"
  + "đồng thời|trực tiếp|song song|giờ|ngay|đi|thử) )";
// Chữ nối đứng trước: "Trước hết, mình…", "Để có số mới nhất, mình…".
const THEN = "(?:trước (?:hết|tiên)|đầu tiên|tiếp (?:theo|đến|tục)|sau đó|bây giờ|giờ|hiện tại|rồi|nên|vậy|"
  + "vì (?:vậy|thế)|do đó|cuối cùng|ngoài ra|đồng thời|song song)";
const ASIDE = "(?:(?:được rồi|ok|okay|dạ|vâng|tốt|tuyệt vời|chắc chắn rồi|(?:để|nhằm|theo|dựa|với|sau khi|trước khi) "
  + `[^,]{1,120}|${THEN})(?:[,:!.] ?| ))`;
const MINE = `(?:${ME} ${HOW}{1,4}${DO}|để ${ME} ${HOW}{0,3}${DO})`;
const VI = new RegExp(`^${ASIDE}{0,3}(?:${MINE}|đang ${DO}(?!:| \\d))|^${ASIDE}{0,2}${THEN},? ${ME} ${DO}|`
  + `^${ME} (?!đã ).*[,;] ?(?:${THEN},? ){0,2}${MINE}|[,;] ?${THEN},? ${MINE}`);
const WORK = "(?:search|look|check|read(?!y)|find|fetch|open|gather|collect|analy|review|compar|verify|explor|"
  + "brows|us(?:e|ing)\\b|start|begin|try|run|see\\b|scan|pull|query|examin|inspect|load|writ|creat|build|draft|"
  + "prepar|compil|summari|get|tak|visit|access|dig|continu|proceed|investigat|research|retriev|calculat|consult|"
  + "cross|doubl|go(?:ing)? through|put(?:ting)? together)(?!ing forward)";
const I_DO = "(?:(?:i'll|i will|i'm|i am|i need to|i should|i want to|i'd like to|let me|let's) "
  + `(?:(?:going to|now|first|also|then|next|just|quickly|be|need to|start by) ){0,3}${WORK})`;
const EN_THEN = "(?:first(?: of all)?|now|next|then|so|and|finally|also|okay|ok|sure|great|alright|(?:to|based on|"
  + "before|after|since) [^,]{1,120})";
const EN = new RegExp(`^(?:${EN_THEN}[,:!.]? ){0,3}(?:${I_DO})|^(?:first|now|next|then),? i ${WORK}|`
  + `^i .*[,;] ?(?:${EN_THEN},? ){0,2}${I_DO}|[,;] ?(?:so|now|next|then),? ${I_DO}`);
// Việc hẹn cho lúc khác hay chờ người đọc là nội dung của kết quả: "Mình sẽ kiểm tra lại vào sáng mai".
// Số liệu hay cả một vế sau dấu hai chấm cũng vậy ("Mình xin tóm tắt: giá tăng 2%"), và câu hỏi, câu đang kể chuyện.
const LATER = new RegExp("(?:vào|lúc|từ) (?:\\d{1,2} ?(?:h|:|giờ)|[^,.]{0,20}(?:mai|sau|tới)"
  + `${END})|vào (?:thứ|tháng|chủ nhật)|lần (?:sau|tới)${END}|khi có |(?:khi|nếu) (?:bạn|anh|chị) |`
  + `mỗi (?:khi|ngày|sáng|tối|tuần|giờ)${END}|`
  + "\\b(?:tomorrow|next (?:week|month|time|run)|every (?:day|morning|week|hour)|when you|if you|"
  + "at \\d+|on (?:mon|tues|wednes|thurs|fri|satur|sun)day)\\b|: .*(?:\\d|.{40})|\\?[)\"”]*$|đang [^,]* thì ");
const HELLO = new RegExp("^(?:(?:xin )?chào|dạ|vâng|được rồi|chắc chắn|tất nhiên|tuyệt vời|hi|hello|hey|sure|ok|okay|"
  + "of course|great)(?=[\\s,.!…]|$)");
const narrates = (s: string) => (VI.test(s) || EN.test(s)) && !LATER.test(s);
// Hết câu, trừ dấu chấm của số thứ tự đầu dòng và của chữ viết tắt.
const STOP = /[.!?…]+[*_)"”]*(?=\s|$)/g;
const SHORT = /^\s*\d+$|(?:^|\s)(?:tp|ths|ts|pgs|gs|bs|mr|mrs|dr|vs|v\.v|e\.g|i\.e|no)$/i;
// Lời kể là vài câu ngắn: dòng dài hơn nữa (dữ liệu dán thẳng) chỉ xét chừng này chữ.
const LINE = 2000;

// Dấu chấm trong mã hay liên kết không kết thúc câu: che đi, giữ nguyên độ dài để vị trí không lệch.
const veil = (s: string) => s.replace(/`[^`]*`|\]\([^)]*\)/g, (m) => "x".repeat(m.length));

/** Lời kể của model dẫn đầu một kết quả dài tới đâu (số ký tự), 0 khi không có. Dừng ở câu đầu tiên không phải lời
 *  kể, ở tiêu đề, bảng, khối mã hay artifact. Cả bài chỉ có lời kể thì cũng là 0: đó là tất cả những gì có để đọc. */
export function leadEnd(text: string): number {
  let end = 0, at = 0;
  scan: for (const row of text.split("\n")) {
    // Sản phẩm có thể mở ngay sau câu kể, cùng dòng: lời kể hết ở đó, thẻ mở không được rời phần còn lại.
    const from = at, art = row.indexOf("<artifact"), raw = row.slice(0, art < 0 ? LINE : Math.min(art, LINE));
    at += row.length + 1;
    if (!raw.trim()) continue;
    // Đường kẻ giữa lời kể và kết quả đi theo lời kể, không đứng trơ ở đầu bài.
    if (end && /^\s*(?:[-*_]\s*){3,}$/.test(raw)) { end = at; continue; }
    if (/^\s*(?:#{1,6}\s|[|<]|```|~~~|(?:[-*_=]\s*){3,}$)/.test(raw)) break;
    const stops = [...veil(raw).matchAll(STOP)]
      .filter((m) => !SHORT.test(raw.slice(Math.max(0, m.index - 12), m.index)))
      .map((m) => m.index + m[0].length);
    let a = 0;
    for (const b of [...stops, raw.length]) {
      const s = plain(raw.slice(a, b)).normalize("NFC").toLowerCase().replace(/’/g, "'")
        .replace(/^[^\p{L}\p{N}]+/u, "");
      if (!s) continue;
      // Câu bị cắt ở giới hạn, hay chỗ cắt nằm giữa một cụm in đậm: không chắc thì để nguyên.
      if (b === LINE || (raw.slice(0, b).match(/\*\*/g)?.length ?? 0) % 2) break scan;
      if (narrates(s)) end = b >= row.trimEnd().length ? at : from + b;
      else if (s.length > 40 || !HELLO.test(s)) break scan;
      a = b;
    }
    if (art >= 0) break;
  }
  return end && lineOf(text.slice(end), 160) ? Math.min(end, text.length) : 0;
}

/** Câu đầu của kết quả, sau lời kể của model. */
export const firstLine = (text: string, max = 160) => lineOf(text.slice(leadEnd(text)), max);

function lineOf(text: string, max: number): string {
  const body = text.replace(/<artifact[\s\S]*?(?:<\/artifact>|$)/g, "\n")
    .replace(/^(```|~~~)[\s\S]*?(?:^\1.*$|$(?![\s\S]))/gm, "");
  let head = "", intro = "";
  for (const raw of body.split("\n")) {
    const s = raw.trim();
    if (!s || /^\|/.test(s) || /^(?:[-*_=]\s*){3,}$/.test(s)) continue;
    const t = plain(s.replace(/^#{1,6}\s+/, "").replace(/\s+#+$/, ""));
    if (!t) continue;
    if (/^#{1,6}\s/.test(s)) { head ||= t; continue; }
    const said = t.replace(HEY, "");
    if (/[:：]$/.test(t) || GREET.test(said) || DID.test(said)) { intro ||= t; continue; }
    const line = upper(said.replace(LABEL, ""));
    if (line.length <= max) return line;
    // Đoạn dài: đủ câu đầu thì dừng ở đó, một câu quá dài thì cắt ở ranh giới từ.
    const one = /^.{12,}?[.!?…](?=\s)/.exec(line)?.[0];
    return one && one.length <= max ? one : `${line.slice(0, max).replace(/\s+\S*$/, "")}…`;
  }
  return (head || intro).slice(0, max);
}

/** Chữ còn lại khi câu đầu (firstLine) đã đứng làm tiêu đề: bỏ đúng câu đó, giữ nguyên phần khác kể cả định dạng.
 *  Câu bị cắt bớt (…), nằm trong danh sách, bảng hay trích dẫn thì giữ trọn chữ: cắt vào đó là hỏng phần còn lại. */
export function afterLine(text: string, line: string): string {
  if (!line || line.endsWith("…")) return text;
  const said = (s: string) => upper(plain(s.trim().replace(/^#{1,6}\s+/, "").replace(/\s+#+$/, ""))
    .replace(HEY, "").replace(LABEL, ""));
  const rows = text.split("\n"), i = rows.findIndex((r) => said(r).startsWith(line));
  if (i < 0 || /^\s*(?:[|>]|[-*+]\s|\d+[.)]\s)/.test(rows[i])) return text;
  // Lời chào đứng trước câu đó không có trong tiêu đề: để lại.
  const hey = HEY.exec(rows[i])?.[0] ?? "", row = rows[i].slice(hey.length);
  let rest = "";
  if (said(row) !== line) {
    // Câu đầu chỉ là phần đầu của đoạn: cắt ở chỗ ngắn nhất mà chữ thuần đã đủ câu đó.
    const end = [...row.matchAll(/[.!?…*_`)\]]+(?=\s)/g)].map((m) => m.index + m[0].length)
      .find((n) => said(row.slice(0, n)) === line);
    if (end === undefined) return text;
    rest = row.slice(end).trim();
  }
  return [...rows.slice(0, i), hey + rest, ...rows.slice(i + 1)].join("\n").replace(/^\s*\n/, "").trimEnd();
}
