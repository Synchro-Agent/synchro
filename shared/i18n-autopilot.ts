// Từ điển tiếng Anh của khung Autopilot: đầu trang, danh sách việc, danh mục, chọn nhiều. Phần bên trong
// khung bên phải ở i18n-autopilot-job.ts. Khóa có ‹autopilot› là chữ đã có nghĩa khác ở nơi khác của Synchro.
export const AUTOP_VI2EN: Record<string, string> = {
  // Danh sách việc
  "{s}, lần tới {t}": "{s}, next {t}", "{n} mục chờ bạn quyết": "{n} things need your decision",
  "Chờ bạn từ {t}": "Waiting for you since {t}", "Chờ bạn quyết": "Needs your decision", "Chạy theo lịch": "Run on schedule",
  "Xem kết quả trong danh sách đoạn chat": "Show results in the chat list",
  "Xóa khỏi lịch sử chạy": "Remove from run history", "Đã xóa khỏi lịch sử chạy": "Removed from run history",
  "Lịch sử chạy của việc cũng bị xóa. Đoạn chat kết quả vẫn giữ.":
    "The job's run history is deleted too. Its result chats stay.",
  "{n} việc chờ bạn": "{n} thing needs you|{n} things need you",
  // Dấu trạng thái
  "Cần bạn": "Needs you", "Chờ Chrome ‹autopilot›": "Waiting for Chrome", "Sẽ chạy ‹autopilot›": "Will run",
  "Chưa xong ‹autopilot›": "Did not finish",
  "lần tới {t}": "next run {t}",
  // Danh sách
  "Ngày {d} hằng tháng lúc {t}": "Day {d} of each month at {t}",
  "Cần Chrome của bạn, lúc này chưa kết nối": "Needs your Chrome, not connected right now",
  "Không có gì khớp": "Nothing matches", "Đã chọn {n}": "{n} selected",
  "Thêm ‹autopilot›": "More",
  "Tìm việc ‹autopilot›": "Find a job", "Gỡ ‹autopilot›": "Remove",
  "Chưa đọc ‹autopilot›": "Unread", "Điều khiển trình duyệt": "Browser control", "Chạy code": "Code",
  "Truy cập mạng": "Network access",
  "Đang tắt: {name}": "Turned off: {name}", "Mở Chrome để làm tiếp": "Open Chrome to continue",
  "{title}, chờ từ {t}": "{title}, waiting since {t}", "Đăng nhập lại gói {name}": "Sign in to {name} again",
  "{n} việc đang tạm dừng": "{n} job is paused|{n} jobs are paused",
  "Đã cho phép, công cụ báo lỗi": "Allowed, but the tool failed",
  "Chưa tải được kết quả": "Results could not be loaded", "Chưa tải được danh sách việc": "Jobs could not be loaded",
  "Máy chủ chưa trả lời. Các việc vẫn chạy theo lịch.": "The server did not answer. Jobs still run on schedule.",
  "Kết quả đã quá cũ, không còn lưu": "This result is too old and no longer kept",
  // Bảng việc
  "{n} việc": "{n} job|{n} jobs", "Chọn nhiều việc": "Select jobs", "Việc ‹autopilot›": "Job",
  "Đang bật ‹autopilot›": "On",
  "Đang tạm dừng ‹autopilot›": "Paused", "chờ đăng nhập": "needs sign-in",
  "Gói {name} cần đăng nhập lại": "The {name} plan needs a new sign-in", "Đã tạm dừng ‹autopilot›": "Paused",
  "Đã bật, lần tới {t}": "On, next run {t}", "Đã bật ‹autopilot›": "On",
  "Việc này đang chạy rồi": "This job is already running",
  "Đang chạy, xong sẽ có thông báo": "Running, you will get a notice",
  // Danh mục và phím tắt
  "Mở đoạn chat kết quả": "Open the result chat",
  "Xóa việc này": "Delete this job", "Xóa việc này?": "Delete this job?", "Đã xóa việc này": "Job deleted",
  "Xóa {n} việc?": "Delete {n} job?|Delete {n} jobs?",
  "Đã xóa {n} việc": "{n} job deleted|{n} jobs deleted",
  "Bật lại ‹autopilot›": "Resume", "Xong ‹autopilot›": "Done",
  "Việc mới ‹autopilot›": "New job", "Đã xong ‹autopilot›": "Finished",
  "{i} trên {n}": "{i} of {n}",
};
