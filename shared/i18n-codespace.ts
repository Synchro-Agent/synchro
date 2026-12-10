// Tiếng Anh cho không gian lập trình Runo (/code, ui/codespace/): thanh bên phiên, ô soạn tin, bộ chọn model và quyền,
// thẻ duyệt, Cài đặt và ghi công Obsidian Prism. Tên không gian là một khóa duy nhất (codeSpace.name).
export const CODESPACE_VI2EN: Record<string, string> = {
  "Runo ‹codeSpace.name›": "Runo",
  "Mở {name}: phiên code, agent và workspace của bạn": "Open {name}: your code sessions, agent and workspace",
  "Thoát {name}": "Exit {name}",
  "Về khung chat của Synchro": "Back to Synchro chat",
  "Hôm nay bạn muốn xây gì?": "What do you want to build today?",
  "{name} làm việc trong workspace riêng của bạn: đọc, sửa tệp và chạy lệnh.":
    "{name} works in your own workspace: it reads and edits files and runs commands.",
  "Giao việc cho {name}…": "Give {name} a task…",
  "Nhắn thêm vào việc đang làm…": "Add to the task in progress…",
  "Nhắn thêm ‹codeSpace›": "Send to the running task",
  "Bạn nhắn thêm": "You added",
  "Tìm phiên ‹codeSpace›": "Search sessions",
  "Tìm phiên… ‹codeSpace›": "Search sessions…",
  "Thu gọn thanh bên": "Collapse sidebar",
  "Mở thanh bên": "Open sidebar",
  "Phiên mới": "New session",
  "Phiên code": "Code session",
  "Phiên đang dùng": "Active sessions",
  "Chưa có phiên Code nào": "No Code sessions yet",
  "Chưa lưu trữ phiên nào": "No archived sessions",
  "Không có phiên nào khớp": "No matching sessions",
  "Gần đây": "Recent",
  "Cần bạn": "Needs you",
  "Bấm lần nữa để xóa hẳn": "Press again to delete for good",
  "Giấy phép & ghi công": "License & credits",
  "Cùng các dự án gốc mà Prism ghi công trong NOTICE và THIRD_PARTY_NOTICES.md.":
    "Together with the upstream projects Prism credits in NOTICE and THIRD_PARTY_NOTICES.md.",
  "Trả lời không có workspace: chưa sửa tệp nào của bạn.":
    "Answered without a workspace: none of your files were changed.",
  "Chưa làm gì trong repo của bạn.": "Nothing was done in your repo yet.",
  "Trả lời không cần workspace": "Answer without a workspace",
  "Đã bảo vệ {n} thông tin nhạy cảm tại trình duyệt":
    "Protected {n} sensitive value in your browser|Protected {n} sensitive values in your browser",
  "Mở Prism Dock (mọi cài đặt giao diện)": "Open Prism Dock (all appearance settings)",
  "Giao diện của Runo dùng Obsidian Prism của RMvdesi, giấy phép GPL-3.0, không chỉnh sửa.":
    "Runo's look uses Obsidian Prism by RMvdesi, GPL-3.0 licensed, unmodified.",
  "Không tải được giao diện Prism. Khung Code vẫn dùng được.": "Couldn't load the Prism look. Code still works.",
  "Ưu tiên agent và model viết code: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất":
    "Coding agents and models first: quick models for easy tasks, the strongest fitting model for hard ones",
  "Mức nỗ lực": "Effort",
  "Giao diện ‹codeSpace›": "Appearance",
  "Synchro đang làm…": "Synchro is working…",
  "{n} tệp đã đổi": "{n} file changed|{n} files changed",
  "Cập nhật danh sách việc": "Update task list",
  "Đã trả lời": "Answered",
  "Không còn chờ": "No longer waiting",
  "Phiên này đang chạy ở tab hoặc thiết bị khác. Synchro nối vào lượt đó.":
    "This session is running in another tab or device. Synchro joined that run.",
  "Không gửi được tin nhắn thêm. Thử lại sau khi lượt này xong.":
    "Couldn't send the extra message. Try again after this run finishes.",
  "Workspace chưa sẵn sàng.": "The workspace isn't ready yet.",
  // Ô soạn: đính kèm, menu, bảng lệnh, bảng ngữ cảnh / mức dùng, tin chờ.
  "Thư mục \"{name}\" trống": "Folder \"{name}\" is empty",
  "Không nén được thư mục \"{name}\"": "Couldn't zip folder \"{name}\"",
  "{n} dòng": "{n} lines",
  "Bỏ {name}": "Remove {name}",
  "Mọi loại tệp: tài liệu, hình ảnh, bảng tính, mã nguồn, .zip":
    "Any file type: documents, images, spreadsheets, source code, .zip",
  "Đang chuyển {name}…": "Converting {name}…",
  "Luôn cho phép trong phiên này": "Always allowed in this session",
  "Bỏ {n} quyền \"luôn cho phép\"": "Clear {n} \"always allow\" permissions",
  "Chuyển chế độ": "Switch mode",
  "Đổi luật ‹codeSpace›": "Change rules",
  "Đã áp dụng: {name}": "Applied: {name}",
  "Giao việc cho {name}… gõ @ để chọn tệp, / để chọn lệnh": "Give {name} a task… type @ for files, / for commands",
  "↵ ghép vào việc đang làm · ⌘↵ gửi sau khi xong": "↵ add to the running task · ⌘↵ send after it finishes",
  "Gửi · ⌘↵ chỉ trả về code": "Send · ⌘↵ code only",
  "Thêm tệp và ngữ cảnh": "Add files and context",
  "Gõ lệnh: đổi chế độ, đổi luật, tìm lịch sử, xuất .md…":
    "Type a command: switch mode, change rules, search history, export .md…",
  "Không có lệnh nào khớp": "No matching commands",
  "Ngữ cảnh: {pct}% đã dùng": "Context: {pct}% used",
  "{pct}% đã dùng": "{pct}% used",
  "Bật/tắt {name}": "Toggle {name}",
  "Còn {n} trước khi đầy": "{n} left before full",
  "gói ‹codeSpace›": "plan",
  "Hạn mức gọi": "Rate limit",
  "Số dư API": "API balance",
  "Tin chờ gửi": "Queued messages",
  "Gửi sau ‹codeSpace›": "Send later",
  "Bỏ tin này": "Remove this message",
};
// Tên riêng giữ nguyên ở cả hai ngôn ngữ: tên bốn giao diện của Prism và dòng ghi công.
export const CODESPACE_SAME = [
  "Obsidian Dark", "Warm Charcoal", "Daylight Crystal", "Warm Alabaster", "Obsidian Prism · RMvdesi ·",
];
