// Tiếng Anh cho Levitate: khung Thay đổi, khung Tệp, lịch sử phiên, bản nháp và hàng chờ.
export const LEV_SOLID_VI2EN: Record<string, string> = {
  // Khóa đã ẩn
  "{files} cần khóa đã ẩn. Điền khóa thật vào tệp trong workspace?":
    "{files} needs a hidden key. Put the real key into the file in the workspace?",
  "Điền khóa": "Fill in key",
  "Để trống": "Leave blank",
  "Đã điền khóa vào tệp": "The key is in the file",
  "Đã để trống chỗ của khóa": "The place for the key is left blank",
  "Khóa đã ẩn trong {files} không còn giữ ở trang này nên chỗ đó đang để trống. Hãy tự điền.":
    "The hidden key in {files} is no longer kept on this page, so its place is blank. Please fill it in yourself.",
  // Chấp nhận code block
  "{name} đã đúng như bản này": "{name} already matches this version",
  "{name} trong workspace khác bản vừa so sánh.": "{name} in the workspace differs from the version compared here.",
  "Đã ghi {name}": "{name} saved",
  "Ghi đè": "Overwrite",
  "Đã bỏ bản này, tệp giữ nguyên": "Version dropped, the file is unchanged",
  "Áp dụng bản sửa này vào tệp {name}": "Apply this edit to {name}",
  "Đã nhờ Levitate áp dụng vào {name}": "Levitate was asked to apply it to {name}",
  "Chưa gửi được. Hãy thử lại.": "Could not send. Please try again.",
  // Phiên
  "Làm gọn phiên": "Compact session",
  "Phiên còn ngắn, chưa cần làm gọn ({n} lượt gần nhất luôn được gửi nguyên văn).":
    "The session is still short, no need to compact it (the last {n} turns are always sent in full).",
  "Đã làm gọn phiên. Các lượt cũ vẫn xem lại được ở trên.":
    "Session compacted. The earlier turns are still there above.",
  "Chưa làm gọn được phiên. Hãy thử lại.": "Could not compact the session. Please try again.",
  "{name}: chỉ gửi {a} trên {b} dòng vì hết chỗ": "{name}: only {a} of {b} lines are sent, there is no more room",
  "Tệp {names} của tin chờ không còn sau khi tải lại trang. Hãy đính kèm lại nếu cần.":
    "The file {names} of a waiting message was lost when the page reloaded. Attach it again if needed.",
  "Phiên này đã bị xóa ở nơi khác.": "This session was deleted somewhere else.",
  "Đã xóa ở đây. Máy chủ chưa nhận được, Levitate sẽ tự xóa nốt khi có mạng.":
    "Deleted here. The server has not received it yet, Levitate finishes when you are online.",
  "Đang tìm trong hội thoại…": "Searching conversations…",
  "Chưa tìm được trong hội thoại trên máy chủ, mới tìm ở máy này.":
    "Could not search conversations on the server, only this device was searched.",
  "Còn phiên cũ hơn chưa tìm tới. Gõ rõ hơn để thu hẹp.": "Older sessions were not searched. Type more to narrow it down.",
};
