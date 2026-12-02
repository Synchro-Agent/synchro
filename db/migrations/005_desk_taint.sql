-- Synchro Desktop: đoạn chat đã đọc nội dung bên ngoài (trang web, thư, tệp tải về, kết quả connector). Nội dung đó còn
-- trong lịch sử ở mọi lượt sau, nên máy Mac hỏi lại cả việc đã cho phép trong phiên cho tới hết đoạn chat.
CREATE TABLE IF NOT EXISTS conv_desk_taint (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conv TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, conv));
