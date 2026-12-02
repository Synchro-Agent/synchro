// Từ điển tiếng Anh của mcpcu (MCP cục bộ, tiện ích .mcpb, computer use, ứng dụng): chuỗi gốc tiếng Việt → tiếng Anh.
// Dùng cho trang cục bộ, hộp thoại gốc và thông báo; lời trả cho model giữ tiếng Việt như các công cụ khác.
export const VI2EN: Record<string, string> = {
  // Hộp thoại gốc của Connectors → Nâng cao → Trên máy này
  "Nhập cấu hình MCP": "Import MCP config",
  "Tệp cấu hình quá lớn.": "The config file is too large.",
  "Thêm": "Add",
  "Thêm {n} máy chủ MCP từ tệp này?": "Add {n} MCP servers from this file?",
  "Synchro sẽ chạy các lệnh này trên máy bạn:\n{lines}": "Synchro will run these commands on your Mac:\n{lines}",
  "Chọn tiện ích .mcpb": "Choose a .mcpb extension",
  "Tệp trên máy": "File on this Mac",
  "Trường này không chọn thư mục.": "This field doesn't take a folder.",
  "Phiên cài đặt đã hết hạn; chọn lại tệp.": "The install session expired; choose the file again.",
  "Cài {name} trên máy này?": "Install {name} on this Mac?",
  "Tác giả (gói tự khai): {a} · Nguồn: {s}\nLệnh chạy: {cmd}":
    "Author (as the package states): {a} · Source: {s}\nCommand: {cmd}",
  "Cài": "Install",
  "Hủy": "Cancel",
  "Thay": "Replace",
  "Gỡ": "Remove",
  "Gỡ {name}?": "Remove {name}?",
  "Bật": "Turn on",
  "Cho phép": "Allow",
  "Bật lại {name} trên máy này?": "Turn {name} back on on this Mac?",
  "Cho {name} dùng trong mọi đoạn chat?": "Let {name} work in every chat?",
  "Thay {key} của {name}?": "Replace {key} for {name}?",
  "Từ giờ máy chủ dùng giá trị mới này.": "From now on the server uses this new value.",
  "Máy chủ dừng, tệp cài đặt và bí mật đã lưu của nó bị xóa.":
    "The server stops, and its installed files and saved secrets are deleted.",
  "Chưa có nhật ký.": "No log yet.",
  "Tải tiện ích từ {host}?": "Download an extension from {host}?",
  "Một trang web hay ứng dụng muốn cài tiện ích cho Synchro từ:\n{url}\nChưa có gì được cài.":
    "A website or app wants to install an extension for Synchro from:\n{url}\nNothing has been installed.",
  "Tải về và xem": "Download and review",
  "Thay {old} bằng gói khác cùng tên?": "Replace {old} with a different package of the same name?",
  [
    "Đã cài: tác giả {a}, nguồn {s}.\nGói mới: tác giả {b} (gói tự khai), nguồn {t}.\n" +
    "Bí mật, công tắc theo đoạn chat và quyền đã cấp cho tiện ích đang cài sẽ bị xóa."
  ]:
    "Installed: author {a}, source {s}.\nNew package: author {b} (as the package states), source {t}.\n" +
    "The installed extension's secrets, per-chat switches and granted permissions will be deleted.",
  "Synchro bỏ qua tệp cài đặt bị sửa": "Synchro ignored a modified settings file",
  "Tệp {what} bị sửa ngoài Synchro hoặc chưa kiểm được chữ ký (Keychain khóa), nên chưa được dùng.":
    "The {what} file was changed outside Synchro or its signature couldn't be checked (Keychain locked), " +
    "so it isn't used.",
  "danh sách máy chủ MCP": "MCP server list",
  "danh sách ứng dụng mở khóa": "unblocked apps list",
  "Không cài được tiện ích": "Couldn't install the extension",
  "Đã tắt": "Turned off",

  // Khung Màn hình, viền điều khiển, thông báo
  "Màn hình": "Screen",
  "Đang điều khiển": "Controlling",
  "Rảnh": "Idle",
  "Dừng": "Stop",
  "Đã dừng": "Stopped",
  "Tiếp tục điều khiển": "Resume control",
  "Bạn vừa giành lại chuột hoặc bàn phím, Synchro đã dừng.": "You took back the mouse or keyboard, so Synchro stopped.",
  "Bạn đã bấm ⌃⌘Esc, Synchro đã dừng.": "You pressed ⌃⌘Esc, so Synchro stopped.",
  "Synchro Desktop đang tạm dừng.": "Synchro Desktop is paused.",
  "Bạn đã bấm Dừng.": "You pressed Stop.",
  "Bấm ⌃⌘Esc hoặc di chuột để giành lại quyền.": "Press ⌃⌘Esc or move the mouse to take back control.",
  "Synchro chưa có quyền Ghi màn hình của macOS.": "Synchro doesn't have macOS Screen Recording permission.",
  "Synchro chưa có quyền Trợ năng của macOS.": "Synchro doesn't have macOS Accessibility permission.",
  "Mở Cài đặt": "Open Settings",
  "Ảnh màn hình gần nhất": "Latest screenshot",
  "Synchro chưa chụp màn hình trong phiên này.": "Synchro hasn't taken a screenshot in this session.",
  "Thao tác": "Actions",
  "Chưa có thao tác nào.": "No actions yet.",
  "Synchro đang điều khiển máy · ⌃⌘Esc để dừng": "Synchro is controlling your Mac · ⌃⌘Esc to stop",
  "Synchro đã dừng điều khiển máy": "Synchro stopped controlling your Mac",
  "Bạn vừa giành lại chuột hoặc bàn phím.": "You took back the mouse or keyboard.",
};
