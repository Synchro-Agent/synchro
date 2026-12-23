-- Synchro Desktop: thư mục trên máy Mac kết nối với một đoạn chat. Đi theo đoạn chat (mở lại, tải lại trang vẫn còn),
-- chỉ giữ bản quét tên tệp (đường dẫn tương đối, cỡ, mốc sửa), không giữ nội dung tệp hay băm nội dung. idx: bản quét
-- mới nhất; seen: bản model đã được báo ở lượt trả lời xong gần nhất (phần đổi giữa hai bản là thứ model nhận ở lượt
-- tới).
CREATE TABLE IF NOT EXISTS chat_folders (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conv TEXT NOT NULL, device TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'rw', secrets INTEGER NOT NULL DEFAULT 0, idx TEXT, seen TEXT,
  files INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0, truncated INTEGER NOT NULL DEFAULT 0,
  scanned_at INTEGER, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, conv, device, id));
