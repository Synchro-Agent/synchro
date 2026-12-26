// Bản dịch cho lỗi của một lượt chat và dòng báo Tự động đổi model (server/chat, server/ai, server/stall.ts). Câu nào
// thiếu ở đây thì giao diện tiếng Anh chỉ hiện câu chung "The model reported an error", người dùng không biết làm gì.
export const ERR_VI2EN: Record<string, string> = {
  "Mất kết nối tới model. Synchro đã tự thử lại mà chưa nối được. Hãy bấm Thử lại.":
    "Lost the connection to the model. Synchro retried but couldn't reconnect. Click Try again.",
  "Model trả lời rỗng, kể cả sau khi Synchro nhắc lại. Hãy thử lại hoặc chọn model khác.":
    "The model sent an empty reply, even after Synchro asked again. Try again or pick another model.",
  "Mất kết nối tới model khi đang viết, Synchro đang nối lại":
    "Lost the connection while the model was writing. Synchro is reconnecting",
  ["Model này từ chối yêu cầu theo chính sách nội dung của hãng, kết nối vẫn bình thường. "
    + "Hãy chọn model khác hoặc viết lại yêu cầu."]: "This model declined the request under its provider's content "
    + "policy. Your connection is fine. Pick another model or reword the request.",
  "Hãng của model này đang quá tải. Hãy thử lại sau ít phút hoặc chọn model khác.":
    "This model's provider is overloaded. Try again in a few minutes or pick another model.",
  "Hãng của model này đang giới hạn lượt gọi hoặc đã hết hạn mức. Hãy thử lại sau ít phút hoặc chọn model khác.":
    "This model's provider is rate limiting calls or its quota has run out. Try again in a few minutes or pick another "
    + "model.",
  ["Khóa API của hãng này bị từ chối. Quản trị viên cần kiểm tra khóa ở Cài đặt → Providers. "
    + "Trong lúc chờ, hãy chọn model khác."]: "This provider rejected the API key. An admin needs to check the key in "
    + "Settings → Providers. Meanwhile, pick another model.",
  "Khóa API của hãng này đã hết số dư, quản trị viên cần nạp thêm. Trong lúc chờ, hãy chọn model khác.":
    "This provider's API key is out of credit, and an admin needs to top it up. Meanwhile, pick another model.",
  "Không tìm thấy model này ở địa chỉ API của hãng. Hãy chọn model khác.":
    "This model wasn't found at the provider's API address. Pick another model.",
  "Hãng không còn cung cấp model này. Hãy chọn model khác.":
    "The provider no longer offers this model. Pick another model.",
  "Hãng trả về danh sách model trống nên Synchro giữ danh sách cũ.":
    "The provider returned an empty model list, so Synchro kept the previous one.",
  "Hãng của model này đang gặp sự cố. Hãy thử lại sau ít phút hoặc chọn model khác.":
    "This model's provider is having problems. Try again in a few minutes or pick another model.",
  "Máy chủ vừa khởi động lại, Synchro đang chạy lại lượt này":
    "The server just restarted. Synchro is running this turn again",
  "Synchro đang làm việc đã duyệt, kết quả vào Autopilot.":
    "Synchro is working on the approved action. The result will be in Autopilot.",
};
// Lý do Tự động bỏ một model giữa lượt (server/chat/routing.ts).
const WHY: Record<string, string> = {
  "từ chối nội dung này": "declined this content", "trả lời rỗng": "sent an empty reply",
  "không có trong gói của bạn": "isn't included in your plan", "đã hết hạn mức": "hit its limit",
  "đang giới hạn tốc độ": "is rate limiting", "cần đăng nhập lại": "needs you to sign in again",
  "đang chạy lượt khác": "is busy with another reply", "không phản hồi": "didn't respond",
  "đang gặp lỗi": "is having problems", "không còn được hãng cung cấp": "is no longer offered by its provider",
  "cần bản CLI mới hơn": "needs a newer CLI version",
  "hiện không chạy được bằng gói của bạn": "can't run on your plan right now",
};
const why = `(${Object.keys(WHY).join("|")})`;
type Rule = [RegExp, (m: RegExpMatchArray) => string];
export const ERR_RULES_EN: Rule[] = [
  [/^Hãng không nhận yêu cầu này \(mã (\d+)\)\. Hãy chọn model khác hoặc mở đoạn chat mới\.$/,
    (m) => `The provider didn't accept this request (code ${m[1]}). Pick another model or start a new chat.`],
  // Câu của bản trước, còn trong các đoạn chat đã lưu.
  [/^Hãng không nhận yêu cầu này \(mã (\d+)\)\. Hãy chọn model khác hoặc mở đoạn chat mới; nội dung lỗi nằm ở phần /,
    (m) => `The provider didn't accept this request (code ${m[1]}). Pick another model or start a new chat. `
      + "The error is in the details."],
  // Ghi chú của một lần chạy Autopilot (server/tasks.ts).
  [/^Lần này đã bắt đầu: (.+)\. Synchro không tự chạy lại để tránh làm hai lần\.$/,
    (m) => `This run had already started: ${m[1]}. Synchro won't rerun it by itself, to avoid doing it twice.`],
  [/^Model nói đã có (.+) nhưng Synchro không nhận được tệp đó\. Nhắn “tạo lại tệp” hoặc đổi model\.$/,
    (m) => `The model says ${m[1]} is ready, but Synchro received no such file. Reply “create the file again” or switch `
      + "models."],
  [/^“(.+)” chưa viết xong\. Nhắn “làm nốt” để model hoàn thành\.$/,
    (m) => `“${m[1]}” isn't finished. Reply “finish it” and the model will complete it.`],
  [/^Hãng đã gỡ (.+), lần này Tự động chọn model\.$/,
    (m) => `The provider removed ${m[1]}, so Auto picked the model this time.`],
  [/^Hãng đã gỡ (.+), lần này chạy bằng (.+)\.$/,
    (m) => `The provider removed ${m[1]}, so this run used ${m[2]}.`],
  [/^Gói của bạn chưa chạy được (.+), lần này Tự động chọn model\.$/,
    (m) => `Your plan can't run ${m[1]} yet, so Auto picked the model this time.`],
  [/^Gói của bạn chưa chạy được (.+), lần này chạy bằng (.+)\.$/,
    (m) => `Your plan can't run ${m[1]} yet, so this run used ${m[2]}.`],
  [new RegExp(`^(.+) ${why}, chuyển phần còn lại sang (.+)$`),
    (m) => `${m[1]} ${WHY[m[2]]}, handing the rest over to ${m[3]}`],
  [new RegExp(`^(.+) ${why}, chuyển sang (.+)$`), (m) => `${m[1]} ${WHY[m[2]]}, switching to ${m[3]}`],
  [new RegExp(`^(.+) ${why}, nên Synchro đã trả lời bằng (.+)\\.$`),
    (m) => `${m[1]} ${WHY[m[2]]}, so Synchro answered with ${m[3]}.`],
  [/^Model này cần bản CLI (.+) mới hơn bản đang cài\. Synchro sẽ tự cập nhật CLI, trong lúc chờ hãy chọn model khác/,
    (m) => `This model needs a newer ${m[1]} CLI than the one installed. Synchro will update the CLI by itself; pick `
      + "another model in the meantime."],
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
