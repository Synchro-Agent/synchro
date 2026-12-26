// Bản dịch cho Autopilot, Dự án, Bộ não và Bộ nhớ (ui/tasksui.tsx, ui/projects.tsx, ui/brainui.tsx, server/tasks.ts,
// server/brain.ts), bổ sung vào i18n-dict.ts.
export const WORK_VI2EN: Record<string, string> = {
  // Lỗi khi tạo, sửa việc tự động (server/tasks.ts)
  "Synchro không có model này. Hãy chọn lại model cho việc.":
    "Synchro doesn't have this model. Pick another model for the automation.",
  "Hãy xác minh email của tài khoản trước, rồi mới bật được gửi email khi xong.":
    "Verify your account's email first, then you can turn on email when done.",
  "Lịch chạy không hợp lệ. Hãy chọn lại lịch.": "This schedule isn't valid. Pick it again.",
  "Múi giờ không hợp lệ. Hãy chọn lại múi giờ.": "This time zone isn't valid. Pick it again.",
  // Gói phải đăng nhập lại
  "Autopilot cần bạn đăng nhập lại gói Claude": "Autopilot needs you to sign in to Claude again",
  "Autopilot cần bạn đăng nhập lại gói ChatGPT": "Autopilot needs you to sign in to ChatGPT again",
  "Autopilot cần bạn đăng nhập lại gói Gemini": "Autopilot needs you to sign in to Gemini again",
  "Autopilot cần bạn đăng nhập lại gói Grok": "Autopilot needs you to sign in to Grok again",
  ["Hãng đã từ chối phiên đăng nhập của gói này hai lần liền, nên các việc tự động dùng gói tạm dừng. "
    + "Đăng nhập lại là chúng tự chạy tiếp theo lịch. Hoặc sửa việc và chọn model Tự động để Synchro dùng gói khác."]:
    "The provider rejected this plan's sign-in twice in a row, so automations that use it are paused. Sign in again "
      + "and they resume on schedule. Or edit the automation and choose Auto so Synchro uses another plan.",
  "tạm dừng: gói {name} cần đăng nhập lại": "paused: sign in to {name} again",
  // Form việc và danh sách kết quả
  "Ngoài thông báo trong Synchro, gửi tóm tắt kết quả tới email của bạn (tối đa 48 thư mỗi ngày).":
    "Besides the notification in Synchro, send a summary of the result to your email (up to 48 emails a day).",
  "Email của bạn chưa xác minh nên chưa gửi thư được.": "Your email isn't verified, so Synchro can't email you yet.",
  "Gửi thư xác minh": "Send verification",
  "Đã gửi thư xác minh. Hãy mở hộp thư của bạn.": "Verification email sent. Check your inbox.",
  "Chưa gửi được thư xác minh. Thử lại sau.": "Couldn't send the verification email. Try again later.",
  "Đã mở lại phần bạn đang gõ dở.": "Restored what you were typing.",
  "Bỏ phần này": "Discard",
  "lần chạy ‹một lần›": "run",
  "Làm được {ok}/{all} mục. Phần còn lại: {why}": "Done for {ok} of {all}. The rest: {why}",
  "Việc này đang chạy rồi": "This automation is already running",
  "Việc này chưa có kết quả nào ở đây": "No results from this automation here yet",
  "Xem mọi việc": "Show all",
  // Bộ nhớ
  "Mục bộ nhớ quá ngắn. Hãy viết rõ hơn, hoặc xóa mục này.": "This memory is too short. Add more detail, or delete it.",
  "Đã có một mục bộ nhớ giống vậy.": "There's already a memory like this.",
  "Mục này không còn trong bộ nhớ.": "This memory is no longer stored.",
  "Đã xóa mục này": "Memory deleted", "Sửa mục bộ nhớ": "Edit memory", "Xóa mục bộ nhớ": "Delete memory",
  // Dự án
  "Đã thêm {n}/{all} tệp. Phần còn lại không vừa dung lượng dự án.":
    "Added {n} of {all} files. The rest didn't fit in this project.",
  // Thẻ Synchro tự gắn cho ghi chú
  "bo-nao ‹thẻ bộ não›": "brain", "ve-ban ‹thẻ bộ não›": "about-you", "quy-tac ‹thẻ bộ não›": "rule",
  "chu-de ‹thẻ bộ não›": "topic", "ten-rieng ‹thẻ bộ não›": "entity", "ban-do ‹thẻ bộ não›": "map",
  "nhat-ky ‹thẻ bộ não›": "daily", "ghi-chu ‹thẻ bộ não›": "note",
};
