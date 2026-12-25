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
  "Việc này đang chạy rồi": "This automation is already running",
  "Việc này chưa có kết quả nào ở đây": "No results from this automation here yet",
  "Xem mọi việc": "Show all",
  // Dòng ở trang Hoạt động của Bộ não (câu cố định)
  "Viết lại chân dung trong [[Về bạn]]": "Rewrote the portrait in [[Về bạn|About you]]",
  "Tự cập nhật Hướng dẫn cho Synchro từ [[Về bạn]]":
    "Updated Instructions for Synchro from [[Về bạn|About you]]",
  "Tổng hợp lại [[Bộ não]]": "Rebuilt [[Bộ não|Brain]]",
  "Bộ não vừa được tạo và nhận [[Quy tắc hàng đầu]] của người dùng":
    "The Brain was created with your [[Quy tắc hàng đầu|Top rule]]",
  // Thẻ Synchro tự gắn cho ghi chú
  "bo-nao ‹thẻ bộ não›": "brain", "ve-ban ‹thẻ bộ não›": "about-you", "quy-tac ‹thẻ bộ não›": "rule",
  "chu-de ‹thẻ bộ não›": "topic", "ten-rieng ‹thẻ bộ não›": "entity", "ban-do ‹thẻ bộ não›": "map",
  "nhat-ky ‹thẻ bộ não›": "daily", "ghi-chu ‹thẻ bộ não›": "note",
};
export const WORK_RULES_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Học từ (\[\[[^\]]+\]\])(?:: cập nhật (\[\[.+\]\]))?$/,
    (m) => `Learned from ${m[1]}${m[2] ? `: updated ${m[2]}` : ""}`],
  [/^Biên soạn lại (\[\[.+\]\])$/, (m) => `Rewrote ${m[1]}`],
  [/^Gộp “([\s\S]+)” vào (\[\[[^\]]+\]\]) \(cùng một thứ; tên cũ thành tên khác\)$/,
    (m) => `Merged “${m[1]}” into ${m[2]} (same thing; the old name is now an alias)`],
  [/^Tự nối (\d+) chỗ nhắc tên thành liên kết$/,
    (m) => `Turned ${m[1]} mention${m[1] === "1" ? "" : "s"} into ${m[1] === "1" ? "a link" : "links"}`],
  [/^Xếp chủ đề vào (\d+) bản đồ: (\[\[.+\]\])$/,
    (m) => `Sorted topics into ${m[1]} map${m[1] === "1" ? "" : "s"}: ${m[2]}`],
];
