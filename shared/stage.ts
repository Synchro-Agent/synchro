// Giai đoạn chờ của một lượt chat trước khi có chữ: máy chủ phát ngay khi biết (server/runs/live.ts stage), không lưu
// vào nhật ký lượt; trình duyệt đổi thành dòng trạng thái cạnh vòng chờ (ui/llm.ts).
/** prep: chọn model, tìm skill, dựng lời nhắc; start: CLI đang khởi động; sent: hãng đã nhận yêu cầu; think: model đang
 *  suy nghĩ. who: tên hãng (gói subscription). n: số token suy nghĩ do chính hãng báo, không phải số Synchro đoán. */
export type Stage = { p: "prep" | "start" | "sent" | "think"; who?: string; n?: number };

/** Câu hiện cho người dùng (tiếng Việt, giao diện tự dịch). Trùng từng chữ với dòng subs.ts ghi sau 8 giây, để dòng đó
 *  tới sau không làm chữ trên màn hình nhảy. */
export function stageText(s: Stage): string {
  if (s.p === "prep") return "Đang chuẩn bị câu trả lời";
  if (s.p === "start") return `Đang khởi động ${s.who ?? "model"}`;
  if (s.p === "sent") return s.who ? `${s.who} đã nhận yêu cầu, đang chờ model phản hồi` : "Đang chờ model phản hồi";
  return s.who ? `${s.who} đang suy nghĩ, chưa viết chữ nào` : "Đang suy nghĩ…";
}
