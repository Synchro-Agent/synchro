-- Hạn mức của gói đăng nhập theo người dùng và hãng (server/ai/planstore.ts): khởi động lại hay đổi bản không mất số.
-- at: lúc hãng trả số (NULL: mới biết tên gói). step: việc CLI đang chờ người dùng làm. windows: các cửa sổ đã rút gọn.
CREATE TABLE IF NOT EXISTS plan_limits (user_id TEXT NOT NULL, cli TEXT NOT NULL, at INTEGER, plan TEXT, step TEXT,
  windows TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, cli));
-- Hãng vừa từ chối vì hết hạn mức. scope: '' là cả gói, mã model, hoặc nhóm model riêng của gói Google.
CREATE TABLE IF NOT EXISTS plan_blocks (user_id TEXT NOT NULL, cli TEXT NOT NULL, scope TEXT NOT NULL,
  until INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, cli, scope));
