// Chữ khung của Bộ não bằng tiếng Anh. Máy chủ viết các trang tự động bằng tiếng Việt (server/brain.ts), không biết
// người xem dùng ngôn ngữ nào; giao diện tiếng Anh dịch phần khung lúc hiện, phần nội dung học được từ người dùng giữ
// nguyên. Từng dòng một: đề mục, nhãn đầu dòng, câu dẫn. Dòng không phải của khung thì trả về như cũ.
const HEAD: Record<string, string> = {
  "Điểm chính": "Key points", "Đã quyết định": "Decisions", "Còn dang dở": "Still open", "Liên kết": "Links",
  "Ghi chú của bạn": "Your notes", "Điều đã biết": "Known facts", "Liên quan": "Related", "Chủ đề": "Topics",
  "Model đã dùng": "Models used", "Hồ sơ": "Profile", "Ký ức dài hạn": "Long-term memory", "Tổng quan": "Overview",
  "Đang theo đuổi": "Current focus", "Các bán cầu": "Hemispheres", "Lối vào": "Start here", "Bản đồ": "Maps",
  "Chủ đề khác": "Other topics", "Chủ đề lớn": "Main topics", "Gần đây": "Recent", "Tên riêng": "Entities",
  "Đoạn chat gần đây": "Recent chats", "Đoạn chat": "Chats", "Chủ đề đã chạm tới": "Topics touched",
  "Bạn là ai": "Who you are", "Công việc & chuyên môn": "Work & expertise",
  "Thói quen & cách làm việc": "Habits & ways of working", "Mối quan tâm": "Interests",
  "Cách bạn muốn được trả lời": "How you like answers",
};
// Nhãn đứng đầu một dòng danh sách, theo sau là phần nội dung.
const LABEL: Record<string, string> = {
  "Chủ đề": "Topics", "Nhắc tới": "Mentions", "Liên quan": "Related", "Bán cầu": "Hemispheres", "Thuộc": "Part of",
  "Skill đã dùng": "Skills used", "Connector đã dùng": "Connectors used", "Ngày": "Day", "Tên": "Name",
  "Lĩnh vực chọn lúc tạo tài khoản": "Field chosen at sign-up",
};
const s = (n: string, one: string, many: string) => `${n} ${n === "1" ? one : many}`;
const LINES: [RegExp, (m: RegExpMatchArray, why: (s: string) => string) => string][] = [
  // Trang Hoạt động
  [/^((?:- \d\d:\d\d · )?)Học từ (\[\[[^\]]+\]\])(?:: cập nhật (\[\[.+\]\]))?$/,
    (m) => `${m[1]}Learned from ${m[2]}${m[3] ? `: updated ${m[3]}` : ""}`],
  [/^((?:- \d\d:\d\d · )?)Biên soạn lại (\[\[.+\]\])$/, (m) => `${m[1]}Rewrote ${m[2]}`],
  [/^((?:- \d\d:\d\d · )?)Gộp “(.+)” vào (\[\[[^\]]+\]\]) \(cùng một thứ; tên cũ thành tên khác\)$/,
    (m) => `${m[1]}Merged “${m[2]}” into ${m[3]} (same thing; the old name is now an alias)`],
  [/^((?:- \d\d:\d\d · )?)Tự nối (\d+) chỗ nhắc tên thành liên kết$/,
    (m) => `${m[1]}Linked ${s(m[2], "mention", "mentions")}`],
  [/^((?:- \d\d:\d\d · )?)Xếp chủ đề vào (\d+) bản đồ: (\[\[.+\]\])$/,
    (m) => `${m[1]}Sorted topics into ${s(m[2], "map", "maps")}: ${m[3]}`],
  [/^((?:- \d\d:\d\d · )?)Viết lại chân dung trong (\[\[.+\]\])$/, (m) => `${m[1]}Rewrote your portrait in ${m[2]}`],
  [/^((?:- \d\d:\d\d · )?)Tự cập nhật Hướng dẫn cho Synchro từ (\[\[.+\]\])$/,
    (m) => `${m[1]}Updated Instructions for Synchro from ${m[2]}`],
  [/^((?:- \d\d:\d\d · )?)Tổng hợp lại (\[\[.+\]\])$/, (m) => `${m[1]}Rebuilt ${m[2]}`],
  [/^((?:- \d\d:\d\d · )?)Bộ não vừa được tạo và nhận (\[\[.+\]\]) của người dùng$/,
    (m) => `${m[1]}The Brain was created with your ${m[2]}`],
  [/^((?:- \d\d:\d\d · )?)Chưa học được một đoạn chat: (.*)$/,
    (m, why) => `${m[1]}Couldn't learn from a chat: ${why(m[2])}`],
  [/^Những gì (\[\[.+\]\]) đã tự học, sắp xếp và cập nhật, mới nhất trước\.$/,
    (m) => `What the ${m[1]} learned, sorted and updated, newest first.`],
  // Trang trung tâm, bán cầu, mục lục, nhật ký, bản đồ
  [/^Trung tâm của mọi thứ Synchro biết về bạn: .+ đều nối về đây\.$/,
    () => "The center of everything Synchro knows about you: every chat, topic, entity, model, skill and connector "
      + "links back here."],
  [/^(\[\[.+\]\]): các hãng model dùng chung bộ não này\.$/, (m) => `${m[1]}: these model families share this Brain.`],
  [/^- (\[\[.+\]\]): điều Synchro luôn làm theo trước mọi thứ khác$/, (m) => `- ${m[1]}: what Synchro always follows first`],
  [/^- (\[\[.+\]\]): chân dung và thói quen của bạn$/, (m) => `- ${m[1]}: your portrait and habits`],
  [/^- (\[\[.+\]\]): danh mục mọi trang$/, (m) => `- ${m[1]}: a list of every page`],
  [/^- (\[\[.+\]\]): những gì bộ não vừa học$/, (m) => `- ${m[1]}: what the Brain just learned`],
  [/^- (\[\[.+\]\]) · (\d+) liên kết$/, (m) => `- ${m[1]} · ${s(m[2], "link", "links")}`],
  [/^- (.+) · (\d+) lượt$/, (m) => `- ${m[1]} · ${s(m[2], "turn", "turns")}`],
  [/^Bán cầu \*\*(.+?)\*\* của (\[\[.+?\]\]): các đoạn chat .+ thì các model khác cũng biết\.$/,
    (m) => `The **${m[1]}** hemisphere of the ${m[2]}: chats where ${m[1]} thought things through with you. `
      + `Hemispheres share one Brain, so what ${m[1]} learns, the other models know too.`],
  [/^Danh mục mọi trang trong (\[\[.+\]\]), mỗi trang một dòng\. Bắt đầu từ đây để tìm điều đã biết về bạn\.$/,
    (m) => `Every page in the ${m[1]}, one line each. Start here to find what is known about you.`],
  [/^Những gì bạn đã cùng Synchro làm ngày (\d+)\/(\d+)\/(\d+)\. Thuộc (\[\[.+\]\])\.$/,
    (m) => `What you and Synchro did on ${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}. Part of the ${m[4]}.`],
  [/^Những điều (\[\[.+\]\]) biết về bạn, rút ra từ hồ sơ và các đoạn chat\.$/,
    (m) => `What the ${m[1]} knows about you, drawn from your profile and chats.`],
  [/^(- \[[ x]\] .+) \(từ (\[\[.+\]\])\)$/, (m) => `${m[1]} (from ${m[2]})`],
  [/^Bản đồ gom các chủ đề cùng một lĩnh vực\.$/, () => "A map that groups topics from the same field."],
  [/^Chủ đề \*\*(.+)\*\*\.$/, (m) => `Topic **${m[1]}**.`],
  [/^Thuộc (\[\[.+\]\])\.$/, (m) => `Part of ${m[1]}.`],
  [/^\*\*Tóm tắt:\*\* (.*)$/, (m) => `**Summary:** ${m[1]}`],
  [/^_Synchro đang chưng cất đoạn chat này…_$/, () => "_Synchro is distilling this chat…_"],
];
/** Một dòng Markdown của trang tự động, bản tiếng Anh. why: cách dịch lý do lỗi nằm trong dòng. */
export function brainFrameEn(line: string, why: (s: string) => string): string {
  const h = /^(#{1,6}\s+)(.+)$/.exec(line);
  if (h) return h[1] + (HEAD[h[2].trim()] ?? h[2]);
  for (const [re, f] of LINES) { const m = line.match(re); if (m) return f(m, why); }
  const l = /^- ([^:[\]]+): (.+)$/.exec(line);
  return l && LABEL[l[1]] ? `- ${LABEL[l[1]]}: ${l[2]}` : line;
}
