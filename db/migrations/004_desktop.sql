-- Synchro Desktop: máy Mac đã ghép nối với tài khoản (khóa công khai Ed25519 của máy, máy chủ không giữ khóa riêng)
-- và lượt đăng nhập qua trình duyệt hệ thống (kiểu PKCE: chỉ giữ băm của verifier và của mã một lần).
CREATE TABLE IF NOT EXISTS desktop_devices (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, pubkey TEXT NOT NULL,
  name TEXT NOT NULL, os TEXT, arch TEXT, app_version TEXT, remote INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, last_seen INTEGER, revoked_at INTEGER);
CREATE INDEX IF NOT EXISTS desktop_devices_user ON desktop_devices(user_id);
CREATE TABLE IF NOT EXISTS desktop_signin (id TEXT PRIMARY KEY, challenge TEXT NOT NULL, user_id TEXT,
  code_hash TEXT, device_name TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
