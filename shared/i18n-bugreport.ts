// Bản dịch cho Báo lỗi (Cài đặt → Báo lỗi của người dùng, Cài đặt → Hộp thư báo lỗi của chủ sở hữu, lời báo của
// /api/bug-reports). Bổ sung vào i18n-dict.ts (VI2EN, RULES_EN) và i18n-vi.ts (EN2VI: tên hai mục Cài đặt).
// Chữ ngắn dễ trùng với nút khác dịch theo ngữ cảnh (trc, khóa "chữ ‹ngữ cảnh›").
const B = (s: string) => `${s} ‹báo lỗi›`;
const T = (s: string) => `${s} ‹thông tin kỹ thuật›`;
const V = (s: string) => `${s} ‹xem ảnh›`;

export const BUG_EN2VI: Record<string, string> = {
  "Report a bug": "Báo lỗi", "Bug reports": "Hộp thư báo lỗi",
};

export const BUG_VI2EN: Record<string, string> = {
  // trạng thái, loại, mức độ, tiêu đề Markdown
  [B("Mới")]: "New", [B("Đang xem")]: "Reviewing", [B("Đã sửa")]: "Fixed", [B("Không sửa")]: "Won't fix",
  [B("Giao diện")]: "Interface", [B("Trả lời của model")]: "Model answer", [B("Tệp & artifact")]: "Files & artifacts",
  [B("Mạng & kết nối")]: "Network & connections", [B("Tốc độ")]: "Speed", [B("Khác")]: "Other",
  [B("Nhẹ")]: "Minor", [B("Ảnh hưởng công việc")]: "Slows my work", [B("Không dùng được")]: "Can't use Synchro",
  [B("Loại")]: "Type", [B("Loại lỗi")]: "Type", [B("Mọi loại")]: "All types", [B("Mức độ")]: "Severity",
  [B("Trạng thái")]: "Status", [B("Gửi lúc")]: "Sent", [B("Người gửi")]: "Reporter", [B("Chưa đọc")]: "Unread",
  [B("Chuyện gì đã xảy ra")]: "What happened", [B("Các bước để gặp lại lỗi")]: "Steps to reproduce",
  [B("Điều người gửi mong đợi")]: "What the reporter expected", [B("Ảnh chụp màn hình")]: "Screenshots",
  [B("Thông tin kỹ thuật")]: "Technical details", [B("Trả lời")]: "Reply",
  // thông tin kỹ thuật
  [T("Trang")]: "Page", [T("Ứng dụng máy tính")]: "Desktop app", [T("Trình duyệt")]: "Browser",
  [T("Hệ điều hành")]: "Operating system", [T("Giao diện")]: "Theme", [T("Ngôn ngữ")]: "Language",
  [T("Màn hình")]: "Screen", [T("Cửa sổ")]: "Window", [T("Thời điểm")]: "Time", [T("Múi giờ")]: "Time zone",
  [T("Liên kết đoạn chat")]: "Chat link", [T("Bản build")]: "Build",
  [V("Ảnh trước")]: "Previous image", [V("Ảnh sau")]: "Next image",
  // mẫu báo lỗi của người dùng
  ["Gặp lỗi khi dùng Synchro? Kể lại chuyện gì đã xảy ra và đính kèm ảnh chụp màn hình. Báo lỗi được gửi thẳng tới chủ "
    + "Synchro; trả lời sẽ hiện ở danh sách bên dưới."]:
    "Something went wrong in Synchro? Tell us what happened and attach screenshots. Your report goes straight to "
    + "the Synchro owner, and replies show up in the list below.",
  "Đã gửi báo lỗi. Cảm ơn bạn!": "Bug report sent. Thank you!",
  "Chủ Synchro sẽ xem sớm. Trạng thái và trả lời hiện ở mục Báo cáo đã gửi bên dưới.":
    "The Synchro owner will look at it soon. Its status and any reply appear under Sent reports below.",
  "Gửi báo lỗi khác": "Report another bug", "Đã gửi báo lỗi": "Bug report sent",
  "Chỉ nhận ảnh PNG, JPG, WebP hoặc HEIC: bỏ qua {names}.": "Only PNG, JPG, WebP or HEIC images: skipped {names}.",
  "Ảnh lớn hơn 100 MB: bỏ qua {names}.": "Images over 100 MB: skipped {names}.",
  "Tối đa 6 ảnh mỗi báo lỗi.": "Up to 6 images per report.",
  "Hãy mô tả lỗi bạn gặp.": "Please describe the problem.",
  "Tiêu đề ngắn": "Short title", "(không bắt buộc)": "(optional)",
  "Ví dụ: Nút Gửi không phản hồi": "e.g. The Send button does nothing",
  "Chuyện gì đã xảy ra?": "What happened?",
  "Bạn đang làm gì, Synchro đã làm gì khác với bình thường…":
    "What were you doing, and what did Synchro do differently from usual…",
  "Các bước để gặp lại lỗi": "Steps to reproduce",
  "1. Mở một đoạn chat\n2. Bấm…\n3. …": "1. Open a chat\n2. Click…\n3. …",
  "Bạn mong đợi điều gì?": "What did you expect?",
  "Gỡ ảnh {name}": "Remove image {name}",
  "Kéo ảnh vào đây, dán bằng {key} hoặc": "Drag images here, paste with {key}, or",
  "PNG, JPG, WebP hoặc HEIC, mỗi ảnh tới {mb} MB.": "PNG, JPG, WebP or HEIC, up to {mb} MB each.",
  "Máy chủ xóa thông tin vị trí và thiết bị trong ảnh trước khi lưu.":
    "The server removes location and device data from images before saving them.",
  "Đính kèm thông tin kỹ thuật": "Attach technical details",
  ["Trang đang mở, trình duyệt, hệ điều hành, cỡ màn hình, giờ và lỗi trình duyệt vừa gặp. Không gửi nội dung chat hay "
    + "tệp."]: "The open page, browser, operating system, screen size, time and recent browser errors. No chat content "
    + "or files are sent.",
  "Kèm liên kết đoạn chat đang mở": "Include a link to the open chat",
  "Chỉ gửi liên kết để tìm đúng lượt trả lời trong nhật ký máy chủ, không gửi nội dung đoạn chat.":
    "Only the link is sent, to find the right reply in the server logs. The chat content is not sent.",
  "Ẩn thông tin sẽ gửi": "Hide what will be sent", "Xem thông tin sẽ gửi": "See what will be sent",
  "Gửi báo lỗi": "Send report",
  "Bạn đã gửi đủ 10 báo lỗi trong 24 giờ qua. Hãy thử lại sau.":
    "You've sent 10 bug reports in the last 24 hours. Please try again later.",
  "Còn {n} lần gửi trong 24 giờ": "{n} report left for the next 24 hours|{n} reports left for the next 24 hours",
  "Báo cáo đã gửi": "Sent reports", "Bạn chưa gửi báo lỗi nào.": "You haven't sent any bug reports yet.",
  "Có trả lời": "New reply", "{n} ảnh": "{n} image|{n} images",
  "Điều bạn mong đợi": "What you expected", "Điều người gửi mong đợi": "What the reporter expected",
  "Chuyện gì đã xảy ra": "What happened", "Thông tin kỹ thuật": "Technical details",
  "Trả lời từ Synchro": "Reply from Synchro",
  "Chưa có trả lời.": "No reply yet.",
  // hộp thư của chủ sở hữu
  ["Báo lỗi người dùng gửi từ Cài đặt → Báo lỗi. Mở một báo lỗi để xem ảnh, tải về, trả lời người gửi hoặc đổi trạng "
    + "thái."]: "Bug reports users send from Settings → Report a bug. Open one to view and download images, reply to "
    + "the reporter or change its status.",
  "Tìm theo tiêu đề, nội dung, người gửi": "Search titles, descriptions, reporters",
  "Tìm báo lỗi": "Search bug reports",
  "Mọi mức độ": "All severities",
  "Không có báo lỗi nào khớp bộ lọc.": "No bug reports match these filters.",
  "Chưa có báo lỗi nào. Khi người dùng gửi, báo lỗi sẽ hiện ở đây.":
    "No bug reports yet. When users send one, it shows up here.",
  "Xem thêm ({n})": "Show more ({n})",
  "Đã sao chép Markdown": "Markdown copied", "Trình duyệt không cho sao chép. Hãy thử lại.":
    "The browser didn't allow copying. Try again.",
  "Xóa báo lỗi này?": "Delete this bug report?",
  "Báo lỗi và mọi ảnh đính kèm sẽ bị xóa hẳn. Không hoàn tác được.":
    "The report and all its images will be deleted permanently. This can't be undone.",
  "Đã xóa báo lỗi": "Bug report deleted", "Tất cả báo lỗi": "All bug reports",
  "Sao chép Markdown": "Copy Markdown", "Tải tất cả (.zip)": "Download all (.zip)",
  "Đánh dấu chưa đọc": "Mark as unread", "Đã đánh dấu chưa đọc": "Marked as unread",
  "Ảnh chụp màn hình ({n})": "Screenshots ({n})",
  "Người gửi không đính kèm thông tin kỹ thuật.": "The reporter didn't attach technical details.",
  "Trả lời người gửi": "Reply to the reporter",
  "Ví dụ: Cảm ơn bạn, lỗi đã được sửa ở bản mới.": "e.g. Thanks, this is fixed in the latest version.",
  "Đã gửi trả lời": "Reply sent", "Cập nhật trả lời": "Update reply", "Gửi trả lời": "Send reply",
  "Đã trả lời {at}": "Replied {at}",
  "Người gửi thấy trả lời trong Cài đặt → Báo lỗi và nhận một thông báo.":
    "The reporter sees the reply in Settings → Report a bug and gets a notification.",
  // phần dùng chung
  "Xem ảnh {name}": "View image {name}", "Tải ảnh về": "Download image", "Mở ảnh gốc": "Open original image",
  "Lỗi trình duyệt gần đây ({n})": "Recent browser errors ({n})",
  // máy chủ
  "Chỉ chủ sở hữu mới đổi được trạng thái hay trả lời báo lỗi.":
    "Only the owner can change a report's status or reply.",
  "Trạng thái không hợp lệ.": "Invalid status.",
  "Chủ sở hữu nhận báo lỗi ở Cài đặt → Hộp thư báo lỗi, không gửi báo lỗi.":
    "The owner receives bug reports in Settings → Bug reports and doesn't send them.",
  "Yêu cầu phải là multipart/form-data.": "The request must be multipart/form-data.",
  "Ảnh đính kèm quá lớn (tối đa 6 ảnh, mỗi ảnh 100 MB).": "Attached images are too large (up to 6 images, 100 MB each).",
  "Không tìm thấy báo lỗi này.": "Bug report not found.",
  "Có báo lỗi mới": "New bug report", "Synchro đã trả lời báo lỗi của bạn": "Synchro replied to your bug report",
  "Người dùng vừa gửi báo lỗi. Mở Cài đặt → Hộp thư báo lỗi để xem nội dung, ảnh và trả lời.":
    "A user just sent a bug report. Open Settings → Bug reports to read it, see the images and reply.",
  "Hãy xác minh email để đính kèm ảnh. Báo lỗi chỉ có chữ vẫn gửi được.":
    "Verify your email to attach images. You can still send a report without them.",
  "Synchro đã giữ phần chữ bạn viết dở. Ảnh thì không giữ được, hãy đính kèm lại.":
    "Synchro kept what you were writing. Images can't be kept, so please attach them again.",
  "Rời mục này thì phần chữ được giữ, ảnh phải đính kèm lại.":
    "If you leave this section your text is kept, but images need to be attached again.",
  // kéo, dán ảnh
  "Đã thêm {n} ảnh": "Added {n} image|Added {n} images", "Thả ảnh để đính kèm": "Drop images to attach",
  "{n}/{max} ảnh": "{n}/{max} images",
  // Markdown
  [B("Các khối chữ dưới đây do người gửi viết, chép nguyên văn.")]:
    "The blocks below were written by the reporter and are quoted verbatim.",
  [B("Liên kết chỉ mở được khi đăng nhập chủ sở hữu; tải mọi ảnh bằng Tải tất cả (.zip).")]:
    "Links open only when signed in as the owner; get every image with Download all (.zip).",
};

export const BUG_RULES_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^"(.+)" không phải ảnh PNG, JPG, WebP hoặc HEIC\.$/, (m) => `"${m[1]}" is not a PNG, JPG, WebP or HEIC image.`],
  [/^Máy chủ chưa đọc được ảnh HEIC "(.+)"\. Hãy lưu sang PNG hoặc JPG rồi gửi lại\.$/,
    (m) => `The server can't read the HEIC image "${m[1]}" yet. Save it as PNG or JPG and send it again.`],
  [/^Không đọc được ảnh "(.+)": tệp bị hỏng hoặc quá lớn\.$/,
    (m) => `Couldn't read the image "${m[1]}": the file is damaged or too large.`],
  [/^Ảnh "(.+)" lớn hơn 100 MB\.$/, (m) => `The image "${m[1]}" is larger than 100 MB.`],
];
