-- Báo lỗi của người dùng (server/bugreports.ts): người dùng không phải chủ sở hữu gửi từ Cài đặt → Báo lỗi, chủ sở hữu
-- đọc ở Cài đặt → Hộp thư báo lỗi. Ảnh ở DATA_DIR/bug-reports/<user_id>/<report_id>/<image_id>.<đuôi> (không công khai,
-- chỉ chủ sở hữu và người gửi xem được qua /api/bug-reports/…). Cột user_id để xóa tài khoản xóa luôn báo lỗi.
-- status: new | reviewing | fixed | wontfix. owner_seen: chủ sở hữu đã mở. reply_seen: người gửi đã đọc trả lời
-- mới nhất.
CREATE TABLE IF NOT EXISTS bug_reports (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL,
  body TEXT NOT NULL, steps TEXT, expected TEXT, category TEXT NOT NULL, severity TEXT NOT NULL, tech TEXT,
  status TEXT NOT NULL DEFAULT 'new', reply TEXT, reply_at INTEGER, reply_seen INTEGER NOT NULL DEFAULT 1,
  owner_seen INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS bug_reports_user ON bug_reports(user_id, created_at);
CREATE INDEX IF NOT EXISTS bug_reports_status ON bug_reports(status, created_at);
-- Ảnh đính kèm: đã đọc lại và mã hóa lại ở máy chủ (bỏ EXIF / GPS), mime chỉ là image/png | image/jpeg | image/webp.
CREATE TABLE IF NOT EXISTS bug_report_images (id TEXT PRIMARY KEY, report_id TEXT NOT NULL, user_id TEXT NOT NULL,
  name TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL, width INTEGER, height INTEGER, ord INTEGER NOT NULL,
  created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS bug_report_images_report ON bug_report_images(report_id, ord);
