-- Từ điển phát âm nằm chung một tài khoản ElevenLabs của máy chủ: ghi ai tạo để người khác không thấy, không sửa.
CREATE TABLE IF NOT EXISTS speech_dict_owner (dict_id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL);
-- Khoản credit tạm giữ của phiên nói trực tiếp (chép lời, cuộc gọi): trình duyệt nối thẳng tới hãng nên lúc mở chưa
-- biết dài bao lâu. Đóng phiên thì tính lại theo thời lượng thật.
CREATE TABLE IF NOT EXISTS speech_holds (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id)
  ON DELETE CASCADE, day TEXT NOT NULL, credits INTEGER NOT NULL, per_min REAL NOT NULL, at INTEGER NOT NULL,
  done INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS speech_holds_user ON speech_holds (user_id, day);
