#!/usr/bin/env bash
# Kiểm bản đã ký TRƯỚC khi gửi lên Apple: máy công chứng từ chối cả gói nếu một tệp chạy được bên trong thiếu chữ ký
# Developer ID, thiếu hardened runtime hay thiếu dấu thời gian, và chỉ báo sau vài phút chờ.
# Dùng: scripts/check-signing.sh <App.app> <mã đội>
set -euo pipefail
APP="$1"
TEAM="$2"
bad=0
n=0
while IFS= read -r -d '' f; do
  file -b "$f" | grep -q '^Mach-O' || continue
  n=$((n + 1))
  info="$(codesign -dvv "$f" 2>&1 || true)"
  miss=""
  grep -q "^TeamIdentifier=$TEAM$" <<<"$info" || miss="$miss chữ-ký-của-đội"
  grep -q '^Authority=Developer ID Application' <<<"$info" || miss="$miss Developer-ID"
  grep -q '^Timestamp=' <<<"$info" || miss="$miss dấu-thời-gian"
  # Thư viện (.dylib, .node) không cần hardened runtime; tệp chạy được thì cần.
  if file -b "$f" | grep -q 'executable'; then
    grep -Eq '^CodeDirectory .*flags=.*runtime' <<<"$info" || miss="$miss hardened-runtime"
  fi
  # Đường sống tới máy giả lập không được mang quyền nào của app: thừa quyền là nạp được thư viện lạ.
  if [ "$(basename "$f")" = synchro-sim ] &&
    codesign -d --entitlements - --xml "$f" 2>/dev/null | grep -q 'com\.apple\.security'; then
    miss="$miss danh-sách-quyền-rỗng"
  fi
  if [ -n "$miss" ]; then
    bad=$((bad + 1))
    echo "✗ ${f#"$APP"/}: thiếu$miss" >&2
  fi
done < <(find "$APP" -type f -print0)
[ "$n" -gt 0 ] || { echo "Không thấy tệp chạy được nào trong $APP" >&2; exit 1; }
[ "$bad" = 0 ] || { echo "$bad/$n tệp chưa đạt" >&2; exit 1; }
echo "✓ $n tệp chạy được đều ký Developer ID ($TEAM), có dấu thời gian"
