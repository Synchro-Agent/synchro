// Nhịp làm mới hạn mức theo yêu cầu cho thanh đo của Prism. Thanh đo xin { forceRefresh: true } khi người dùng bấm làm
// mới hay khi giờ đặt lại đã qua (quotaRefresh), qua QuotaForceRefreshGuard của daemon upstream: tối đa một lần mỗi
// phút cho một tài khoản. Đọc lại gói có thể mở cả CLI của hãng (Antigravity), nên máy chủ giữ đúng nhịp đó cho từng
// tài khoản kể cả khi trang gọi thẳng: trong vòng một phút sau lần làm mới trước, yêu cầu làm mới nhận số đã đọc như
// yêu cầu thường. Tách riêng (không cơ sở dữ liệu) để kiểm thử được không cần máy chủ.
import "server-only";

/** Khoảng tối thiểu giữa hai lần đọc lại, bằng MIN_QUOTA_FORCE_REFRESH_COOLDOWN_MS của daemon upstream. */
export const FORCE_GAP_MS = 60_000;

/** Cổng làm mới: trả true (và ghi mốc) khi tài khoản xin làm mới và đã qua đủ khoảng kể từ lần làm mới trước. */
export function forceGate(gap = FORCE_GAP_MS) {
  const last = new Map<string, number>();
  return (uid: string, want: boolean, now = Date.now()): boolean => {
    if (!want || now - (last.get(uid) ?? -Infinity) < gap) return false;
    last.set(uid, now);
    return true;
  };
}
