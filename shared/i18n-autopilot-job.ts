// Từ điển tiếng Anh của phần một việc trong Autopilot (ui/autopilot: kết quả, cần quyết, tờ việc, việc mới). Phần khung
// và danh sách ở i18n-autopilot.ts.
export const AUTOJOB_VI2EN: Record<string, string> = {
  // Giờ và khoảng thời gian
  "Ngày mai ‹autopilot›": "Tomorrow", "ngày mai ‹autopilot›": "tomorrow", "hôm qua ‹autopilot›": "yesterday",
  "vài giây ‹autopilot›": "a few seconds",
  "còn {t}": "in {t}", "{n} lần": "{n} run|{n} runs", "Nay ‹autopilot›": "Today",
  // Một lần chạy
  "Hỏi tiếp ‹autopilot›": "Ask more", "Mở việc ‹autopilot›": "Open job", "xong sau {t}": "finished in {t}",
  "dừng sau {t}": "stopped after {t}", "bạn đã dừng sau {t}": "you stopped it after {t}",
  "Bạn đã dừng việc này, phần đã làm vẫn còn.": "You stopped this run. What it had done is kept.",
  "Lần chạy này đang chờ bạn quyết": "This run is waiting for your decision",
  "bắt đầu {t}": "started {t}", "đã chạy {t}": "running for {t}", "thường mất khoảng {t}": "usually takes about {t}",
  // Đã dùng gì
  "{n} lệnh": "{n} command|{n} commands",
  "tìm web {n} lần": "{n} web search|{n} web searches", "đọc {n} trang": "read {n} page|read {n} pages",
  "làm {n} ảnh": "made {n} image|made {n} images", "trình duyệt của Synchro": "Synchro's browser",
  "chạy code ‹autopilot›": "ran code", "đọc và sửa tệp": "read and edited files", "bộ não ‹autopilot›": "the brain",
  "làm sản phẩm": "made an artifact", "công cụ khác": "other tools", "Không dùng công cụ nào": "Used no tools",
  "Xem nhật ký": "Show log",
  // Chưa xong
  "Đổi model ‹autopilot›": "Change model", "Đã tự thử lại": "Tried again", "{n} lần thử": "{n} try|{n} tries",
  "Đã làm ra bên ngoài": "Done outside Synchro", "Chưa gửi hay sửa gì": "Nothing was sent or changed",
  "Synchro không tự chạy lại để tránh làm hai lần.":
    "Synchro does not run it again by itself, so nothing is done twice.",
  "Lần tới theo lịch": "Next scheduled run", "vẫn chạy như thường": "runs as usual",
  "Xem nguyên văn lỗi": "Show original error", "Ẩn nguyên văn lỗi": "Hide original error",
  "Thông báo của Synchro": "Notice from Synchro",
  // Cần quyết
  "đề xuất lúc {t}": "proposed at {t}", "xin phép lúc {t}": "asked at {t}",
  "Chỉ làm đúng lần này, đúng như dưới đây.": "Only this once, exactly as below.",
  "Đồng ý thì mọi việc của bạn mở được trang này từ lần chạy tới.":
    "If you allow it, all your jobs can open this site from the next run.",
  "Công cụ này đang để chế độ hỏi trước mỗi lần dùng.": "This tool is set to ask before each use.",
  "Đã cho phép, Synchro đang làm": "Allowed, Synchro is doing it", "Đã cho phép trang này": "Site allowed",
  "Synchro đang làm": "Synchro is working on it",
  "Đã cho phép nhưng công cụ báo lỗi": "Allowed, but the tool failed",
  "Đã cho phép nhưng công cụ báo lỗi: {error}": "Allowed, but the tool failed: {error}",
  "Nguồn ‹autopilot›": "Source", "Công cụ ‹autopilot›": "Tool", "Trang web ‹autopilot›": "Site",
  "Tệp kèm theo": "Extra files", "Ai dùng được": "Who can use it", "Mọi người ‹autopilot›": "Everyone",
  "Xem SKILL.md ‹autopilot›": "View SKILL.md", "Xem việc Synchro đã nhận": "View what Synchro was asked to do",
  "Chờ Chrome của bạn": "Waiting for your Chrome",
  "Đến giờ lúc {t} nhưng Chrome của bạn đang tắt": "Due at {t}, but your Chrome is closed",
  "Mở Chrome có cài tiện ích Synchro, việc này tự chạy ngay. Bạn không phải bấm gì thêm.":
    "Open Chrome with the Synchro extension and this job starts by itself. Nothing else to press.",
  "Đã chờ {t}": "Waited {t}", "{t} thì chạy bằng trình duyệt của Synchro": "At {t} it runs in Synchro's browser",
  "Chạy luôn, không cần Chrome": "Run now without Chrome", "Bỏ lần này": "Skip this run",
  "Cài đặt Chrome": "Chrome settings",
  "Hãng đã từ chối phiên đăng nhập hai lần liền": "The provider refused the sign-in twice in a row",
  "Đăng nhập lại là việc này tự chạy tiếp theo lịch. Hoặc đổi sang Tự động để Synchro dùng gói khác của bạn.":
    "Sign in again and this job resumes on schedule. Or switch it to Auto so Synchro uses another plan you have.",
  "Đăng nhập lại là các việc này tự chạy tiếp theo lịch. Hoặc đổi sang Tự động để Synchro dùng gói khác của bạn.":
    "Sign in again and these jobs resume on schedule. Or switch them to Auto so Synchro uses another plan you have.",
  "Đổi sang Tự động": "Switch to Auto", "Đã đổi sang Tự động": "Switched to Auto",
  // Tờ việc
  "Tên việc ‹autopilot›": "Job name", "Làm gì ‹autopilot›": "Task", "Khi nào ‹autopilot›": "When",
  "Bằng gì ‹autopilot›": "Using", "Trí nhớ ‹autopilot›": "Memory",
  "Khi xong ‹autopilot›": "When done", "Hỏi bạn trước": "Asks you first", "Cần có ‹autopilot›": "Needs",
  "Viết việc cần làm ở đây": "Write what to do here", "nỗ lực {e}": "{e} effort",
  "Trang mới và công cụ để “hỏi trước” cũng dừng lại hỏi bạn.":
    "New sites and tools set to “ask first” also stop and ask you.",
  "Quản trị viên chưa cho phép dùng Chrome của bạn, việc này chạy bằng trình duyệt của Synchro.":
    "Your administrator has not allowed your Chrome, so this job runs in Synchro's browser.",
  "Nhớ các lần trước": "Remember earlier runs",
  "So với lần trước, không báo lại điều đã có": "Compares with last time and does not repeat itself",
  "Gửi thêm email": "Also send an email",
  "Trong Synchro lúc nào cũng có thông báo": "You always get a notice in Synchro",
  "Tự chọn trình duyệt": "Choose the browser for me",
  "Trình duyệt của Synchro, chỉ dùng Chrome của bạn khi cần tài khoản đã đăng nhập":
    "Synchro's browser, and your Chrome only when a signed-in account is needed",
  "Chạy trên máy chủ, không đụng tới Chrome của bạn": "Runs on the server and never touches your Chrome",
  "Dùng tài khoản đã đăng nhập. Chrome tắt thì chờ tối đa 12 giờ":
    "Uses your signed-in accounts. Waits up to 12 hours if Chrome is closed",
  "Workspace riêng giữ lại giữa các lần chạy: tệp, lệnh, git, pull request":
    "Its own workspace kept between runs: files, commands, git, pull requests",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng": "Your administrator has not allowed this for your account",
  "Chọn model hợp với việc, lỗi thì chuyển model khác": "Picks a model that fits the job, and switches if one fails",
  "Ngay bây giờ": "Right now", "Ngày làm việc": "Weekdays", "Việt Nam ‹autopilot›": "Vietnam",
  "Biểu thức ‹autopilot›": "Expression",
  "Phút, giờ, ngày, tháng, thứ. Mỗi giờ chạy tối đa một lần.":
    "Minute, hour, day, month, weekday. At most one run per hour.",
  // Một việc
  "Lần tới {t}": "Next run {t}",
  "Tạm dừng, chờ đăng nhập lại gói {name}": "Paused until you sign in to the {name} plan again",
  "Đang tạm dừng, chưa hẹn lần nào": "Paused, no runs scheduled", "Đang chạy từ {t}": "Running since {t}",
  "Chờ Chrome của bạn từ {t}": "Waiting for your Chrome since {t}", "Đã chạy xong": "Finished",
  "{a} trên {n} lần gần nhất xong": "{a} of the last {n} runs finished", ", mỗi lần khoảng {t}": ", about {t} each",
  "Các lần chạy": "Runs", "Chưa chạy lần nào": "No runs yet", "Xem cả {n} lần": "Show all {n} runs",
  "Lưu thay đổi": "Save changes", "Xem đang làm gì": "See what it is doing", "Kết quả gần nhất": "Latest result",
  "Đã lưu, dùng từ lần chạy tới": "Saved, used from the next run",
  "Đã lưu, Synchro bắt đầu trong vòng một phút": "Saved, Synchro starts within a minute",
  // Việc mới
  "Repo GitHub hay thành skill": "Great GitHub repos to skills",
  "8h30 sáng các ngày làm việc, tra giá FPT và VNM, nêu xu hướng rồi gợi ý mua bán kèm lý do và rủi ro":
    "Weekdays at 8:30 am, look up FPT and VNM prices, describe the trend and suggest a trade with reasons and risks",
  "7h sáng mỗi ngày, tóm tắt 5 tin công nghệ và AI quan trọng nhất trong 24 giờ qua, kèm nguồn":
    "Every day at 7 am, sum up the 5 most important tech and AI stories of the last 24 hours, with sources",
  "7h15 sáng mỗi ngày, tìm repo GitHub mới đáng chú ý, chuyển repo hay nhất thành skill, hỏi trước khi tạo":
    "Every day at 7:15 am, find notable new GitHub repos and turn the best one into a skill, asking me first",
  "Mỗi 6 giờ kiểm tra giá iPhone 17 Pro 256GB ở các nhà bán lẻ lớn tại Việt Nam, báo nơi rẻ nhất":
    "Every 6 hours, check the iPhone 17 Pro 256GB price at the big retailers in Vietnam and tell me the cheapest",
  "Viết như nhắn cho một người trợ lý: làm gì và khi nào":
    "Write it like a message to an assistant: what to do and when",
  "Ví dụ: 8h30 sáng các ngày làm việc, tra giá cổ phiếu FPT rồi gợi ý mua bán":
    "For example: on weekdays at 8:30, look up FPT shares and suggest what to do",
  "Tự điền từng mục": "Fill in myself", "Đang đọc yêu cầu": "Reading your request",
  "Hoặc bắt đầu từ một việc mẫu": "Or start from an example",
  "Giao một việc, Synchro tự làm đúng giờ": "Give Synchro a job, it runs on time",
  "Kể cả khi bạn tắt tab hay gập máy. Việc cần quyết, Synchro hỏi bạn trước.":
    "Even with the tab closed or the lid down. When a decision is needed, Synchro asks you first.",
  "Chưa chạy gì cả. Chỗ nào chưa đúng ý, bấm vào để sửa.":
    "Nothing has run yet. Press any line that is not right to change it.",
  "Chưa model nào trả lời. Lịch này là phỏng đoán từ câu bạn viết, xem lại trước khi tạo.":
    "No model answered. This schedule is a guess from your sentence, check it before you create the job.",
  "Điền việc cần làm và lịch chạy, rồi tạo.": "Fill in what to do and when, then create it.",
  "Việc chưa đặt tên": "Untitled job", "Tạo và chạy thử": "Create and test", "Viết lại ‹autopilot›": "Rewrite",
  "Đã lên lịch, lần đầu {t}": "Scheduled, first run {t}", "Lần đầu {t}": "First run {t}",
  "Chạy ngay khi bạn bấm": "Runs as soon as you press", "Đang tính lịch": "Working out the schedule",
  "Trong 7 ngày tới chưa có lần nào": "No runs in the next 7 days",
  "Mục này đã xử lý xong": "This has already been dealt with",
  "Việc này không còn": "This job no longer exists",
  "Việc có thể đã bị xóa ở máy khác.": "It may have been deleted on another device.",
  "Kết quả có thể đã được gỡ khỏi danh sách.": "It may have been removed from the list.",
  "Kết quả này không còn trong Autopilot": "This result is no longer in Autopilot",
};
