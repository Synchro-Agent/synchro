-- Chrome của người dùng theo từng nơi dùng Synchro (surface: 'web' | 'desktop'). off: đoạn chat ở nơi đó không dùng
-- Chrome của họ. mine: có làm mặc định trên Chrome của họ không; NULL là theo lựa chọn chung của tài khoản (user_caps).
-- Không để trong JSON của user_caps vì bản cũ ghi lại JSON đó chỉ với các khóa nó biết.
CREATE TABLE IF NOT EXISTS browser_surface (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  surface TEXT NOT NULL,
  off INTEGER NOT NULL DEFAULT 0,
  mine INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, surface)
);
