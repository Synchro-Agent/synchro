// Tiếng Anh của khung "Dữ liệu": trang và app máy Mac cùng nhập từ đây. Từ ngắn có ngữ cảnh ‹bảng› để bộ dịch trang
// không đổi nút trùng chữ ở chỗ khác; trình xem bỏ phần ngữ cảnh khi hiện tiếng Việt.
export const DATA_EN: Record<string, string> = {
  "Dữ liệu của bảng": "Table data", "khóa chính ‹bảng›": "primary key", "trỏ tới {t}": "refers to {t}",
  "Lọc {c}": "Filter {c}", "Cách lọc {c}": "How to filter {c}", "chứa ‹bảng›": "contains", "bằng ‹bảng›": "equals",
  "lớn hơn ‹bảng›": "greater than", "nhỏ hơn ‹bảng›": "less than", "trống ‹bảng›": "empty", "Bấm để hiện": "Click to show",
  "Đã chép hàng": "Rows copied", "Đã chép": "Copied", "Không chép được": "Couldn't copy",
  "Đang tìm cơ sở dữ liệu": "Looking for databases", "Thử lại": "Try again", "Tìm lại ‹bảng›": "Look again",
  "Chưa thấy cơ sở dữ liệu nào trong dự án.": "No database found in this project yet.",
  "Khung này tìm tệp SQLite và địa chỉ Postgres, MySQL trong tệp .env, Prisma, Drizzle, docker-compose.":
    "This pane looks for SQLite files, and for Postgres and MySQL addresses in .env, Prisma, Drizzle and"
    + " docker-compose files.",
  "Cơ sở dữ liệu": "Database", "Tệp SQLite ‹bảng›": "SQLite files", "Máy chủ ‹bảng›": "Server", "Đọc lại ‹bảng›": "Read again",
  "Loại ‹bảng›": "Type", "Tên": "Name", "Người dùng": "User", "Ghi ở ‹bảng›": "Found in", "Kết nối": "Connect",
  "Kết nối sẽ đi tới {h}. Chỉ đọc, không ghi gì.": "This connects to {h}. Read only, nothing is written.",
  "Chỉ đọc, không ghi gì. Mật khẩu ở lại trong dự án.":
    "Read only, nothing is written. The password stays in the project.",
  "Đang đọc danh sách bảng": "Reading the list of tables", "Nhờ Levitate thêm": "Ask Levitate to add it",
  "Thêm thư viện đọc {k} vào dự án này (dùng cho phát triển), không đổi mã đang chạy.":
    "Add a library that reads {k} to this project (for development only), without changing running code.",
  "Cơ sở dữ liệu này chưa có bảng nào.": "This database has no tables yet.", "Tìm bảng ‹bảng›": "Find a table",
  "Câu lệnh của bạn": "Your own query", "Về danh sách bảng": "Back to the tables", "Lọc ‹bảng›": "Filter",
  "Lọc ({n})": "Filter ({n})", "Hỏi Levitate về bảng này": "Ask Levitate about this table", "Tải CSV": "Download CSV",
  "Đã lưu {n} dòng đầu, phần còn lại vượt giới hạn.": "Saved the first {n} rows; the rest is over the limit.",
  "Đã lưu {n} dòng": "Saved {n} row|Saved {n} rows", "Đang đọc bảng": "Reading the table",
  "Không có dòng nào khớp bộ lọc.": "No rows match the filter.", "Bảng này chưa có dòng nào.": "This table is empty.",
  "{n} dòng đầu": "first {n} rows", "hơn {n} dòng": "more than {n} rows", "{n} dòng dữ liệu": "{n} row|{n} rows",
  "Đang xem {n} dòng đầu, hãy lọc để thấy phần sau.": "Showing the first {n} rows; filter to see the rest.",
  "{r} × {c} ô": "{r} × {c} cells", "Chép ‹bảng›": "Copy", "Chép hàng ‹bảng›": "Copy row", "Xem hàng ‹bảng›": "View row",
  "Về bảng {t} trong {d} (các cột: {c}):": "About table {t} in {d} (columns: {c}):",
  "còn {n} ký tự": "{n} more characters",
  "Hàng {n}": "Row {n}", "Đóng": "Close", "Câu lệnh SQL": "SQL query", "Câu đã chạy": "Earlier queries",
  "Chỉ chạy được câu đọc: SELECT, WITH, EXPLAIN.": "Only reading queries run here: SELECT, WITH, EXPLAIN.",
  "Chỉ chạy được câu đọc. An toàn nhất là dùng một người dùng cơ sở dữ liệu chỉ có quyền đọc.":
    "Only reading queries run here. A database user with read-only rights is safest.",
  "Chạy": "Run", "Đang chạy": "Running", "Câu lệnh không trả dòng nào.": "The query returned no rows.",
  // Lời của dataError() (shared/datagrid/types.ts).
  "Không còn tệp này trong dự án.": "This file is no longer in the project.",
  "Tệp này bị hỏng hoặc không phải SQLite.": "This file is damaged or isn't SQLite.",
  "Cơ sở dữ liệu đang bị một tiến trình khác khóa. Thử lại sau ít giây.":
    "Another process has locked the database. Try again in a few seconds.",
  "Câu hỏi chạy quá 5 giây nên đã dừng. Hãy thêm điều kiện lọc.":
    "The query ran for more than 5 seconds and was stopped. Add a filter.",
  "Khung này chỉ đọc, không chạy được lệnh thay đổi dữ liệu.": "This pane is read only; it can't run changes.",
  "Mỗi lần chỉ chạy được một câu lệnh.": "Only one statement can run at a time.",
  "Kết quả quá lớn để hiện ở đây.": "The result is too large to show here.",
  "Câu lệnh có lỗi.": "The query has an error.",
  "Không còn bảng này.": "This table no longer exists.", "Không còn cột này.": "This column no longer exists.",
  "Tệp đang có dữ liệu chưa ghi xong và lớn hơn 200 MB, chưa đọc được. Đóng ứng dụng đang dùng nó rồi thử lại.":
    "The file has unsaved changes and is over 200 MB, so it can't be read yet. "
      + "Close the app that uses it and try again.",
  "Không đủ chỗ trống để đọc bản chép của tệp này.": "There isn't enough space to read a copy of this file.",
  "Không kết nối được tới máy chủ cơ sở dữ liệu.": "Couldn't reach the database server.",
  "Máy chủ cơ sở dữ liệu từ chối tên hoặc mật khẩu.": "The database server refused the user name or password.",
  "Máy chủ này nằm trong mạng riêng nên không gian đám mây không tới được.":
    "This server is on a private network the cloud workspace can't reach.",
  "Dự án chưa có thư viện để đọc cơ sở dữ liệu này.": "The project has no library to read this database yet.",
  "Máy chủ cơ sở dữ liệu cần kết nối mã hóa mà không thiết lập được.":
    "The database server needs an encrypted connection that couldn't be set up.",
  "Không đọc được dữ liệu.": "Couldn't read the data.",
  "Không đọc được dữ liệu trong workspace. Thử lại sau ít giây.":
    "Couldn't read data in the workspace. Try again in a few seconds.",
  "Dữ liệu của phiên này chỉ mở được trên máy Mac.": "This session's data opens only on the Mac.",
};
