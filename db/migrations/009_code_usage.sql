-- Token của từng lời gọi model trong một phiên Levitate (/code), gắn với phiên và agent con (thành viên Orchestra).
-- usage_events chỉ có tài khoản và tính năng; bảng này thêm phiên để Home Studio của Prism đọc theo phiên như đọc
-- các cuộc hội thoại của chủ nhà gốc (server/prismls.ts). sub: '' là chính phiên, khác '' là một agent con của phiên.
-- think: token suy nghĩ khi nhà cung cấp tách riêng (đã gồm trong output). plan: 1 khi chạy bằng gói đăng nhập (CLI
-- của hãng, không tính tiền API).
CREATE TABLE IF NOT EXISTS code_usage (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, sid INTEGER NOT NULL,
        sub TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, model TEXT NOT NULL,
        input INTEGER NOT NULL, output INTEGER NOT NULL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL,
        think INTEGER NOT NULL DEFAULT 0, plan INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS code_usage_sid ON code_usage(user_id, sid, at);
