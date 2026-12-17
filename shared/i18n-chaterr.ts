// Bản dịch cho lỗi của một lượt chat và dòng báo Tự động đổi model (server/chat, server/ai, server/stall.ts). Câu nào
// thiếu ở đây thì giao diện tiếng Anh chỉ hiện câu chung "The model reported an error", người dùng không biết làm gì.
export const ERR_VI2EN: Record<string, string> = {
  "Mất kết nối tới model. Synchro đã tự thử lại mà chưa nối được. Hãy bấm Thử lại.":
    "Lost the connection to the model. Synchro retried but couldn't reconnect. Click Try again.",
  "Model trả lời rỗng, kể cả sau khi Synchro nhắc lại. Hãy thử lại hoặc chọn model khác.":
    "The model sent an empty reply, even after Synchro asked again. Try again or pick another model.",
  "Mất kết nối tới model khi đang viết, Synchro đang nối lại":
    "Lost the connection while the model was writing. Synchro is reconnecting",
};
// Lý do Tự động bỏ một model giữa lượt (server/chat/routing.ts).
const WHY: Record<string, string> = {
  "từ chối nội dung này": "declined this content", "trả lời rỗng": "sent an empty reply",
  "không có trong gói của bạn": "isn't included in your plan", "đã hết hạn mức": "hit its limit",
  "đang giới hạn tốc độ": "is rate limiting", "cần đăng nhập lại": "needs you to sign in again",
  "đang chạy lượt khác": "is busy with another reply", "không phản hồi": "didn't respond",
  "đang gặp lỗi": "is having problems",
};
const why = `(${Object.keys(WHY).join("|")})`;
type Rule = [RegExp, (m: RegExpMatchArray) => string];
export const ERR_RULES_EN: Rule[] = [
  [new RegExp(`^(.+) ${why}, chuyển phần còn lại sang (.+)$`),
    (m) => `${m[1]} ${WHY[m[2]]}, handing the rest over to ${m[3]}`],
  [new RegExp(`^(.+) ${why}, chuyển sang (.+)$`), (m) => `${m[1]} ${WHY[m[2]]}, switching to ${m[3]}`],
  [new RegExp(`^(.+) ${why}, nên Synchro đã trả lời bằng (.+)\\.$`),
    (m) => `${m[1]} ${WHY[m[2]]}, so Synchro answered with ${m[3]}.`],
  [/^Antigravity chặn công cụ của Synchro \((.+)\) nên lượt này chưa làm được gì\. Hãy chọn model khác/,
    (m) => `Antigravity blocked Synchro's tools (${m[1]}), so this turn couldn't do anything. Pick another model `
      + "(with Auto, Synchro switches models for you)."],
  [/^Không chuẩn bị được cấu hình công cụ cho (.+?): ([\s\S]+)$/,
    (m) => `Couldn't prepare the tool configuration for ${m[1]}: ${m[2]}`],
  [/^Mất kết nối tới (.+) giữa chừng, Synchro đang nối lại để làm tiếp$/,
    (m) => `Lost the connection to ${m[1]} partway. Synchro is reconnecting to continue`],
  [/^(.+) im lặng quá lâu giữa chừng, Synchro nhắc làm tiếp trong cùng phiên$/,
    (m) => `${m[1]} went quiet partway. Synchro asked it to continue in the same session`],
];
