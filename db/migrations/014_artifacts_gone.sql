-- Artifact người dùng đã xóa ở trang Artifacts trong khi đoạn chat vẫn còn nó: mở đoạn chat thì máy chủ thêm artifact
-- còn thiếu (server/artsave.ts), nhưng không đưa cái đã xóa trở lại.
CREATE TABLE IF NOT EXISTS artifacts_gone (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conv TEXT NOT NULL, ident TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, conv, ident));
