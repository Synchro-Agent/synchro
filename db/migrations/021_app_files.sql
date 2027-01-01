-- Tệp của trang đã đưa lên web (server/appfiles.ts): mỗi lần cập nhật là một bản (rev) mới, bản cũ giữ thêm mười phút
-- cho người đang mở. owner để xóa tài khoản và tính dung lượng không phải đi qua bảng apps.
CREATE TABLE IF NOT EXISTS app_files (app_id TEXT NOT NULL, rev INTEGER NOT NULL, path TEXT NOT NULL,
  owner TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, sha TEXT NOT NULL, body BLOB NOT NULL,
  PRIMARY KEY (app_id, rev, path)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS app_files_owner ON app_files(owner);
