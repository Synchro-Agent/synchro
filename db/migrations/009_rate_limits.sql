-- Giới hạn số lần thử của luồng tài khoản (server/ratelimit.ts limitKept): đăng nhập, đăng ký, đặt lại mật khẩu, mã xác minh.
-- key: băm của khóa giới hạn (khóa gốc có email, địa chỉ IP). until: hết cửa sổ đếm (mili giây).
CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS rate_limits_until ON rate_limits(until);
