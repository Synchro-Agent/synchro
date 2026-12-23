#!/bin/bash
# Khóa bí mật mà tiến trình Next đọc từ .env.production: tạo TRƯỚC khi bản mới khởi động (server-build.sh gọi ngay
# sau khi chép mã). Trước đây setup.sh thêm các khóa này sau khi app đã khởi động, nên trên máy chủ mới /api/health
# báo desktop:false tới lần deploy sau (Synchro Desktop cần cả DESKTOP_SECRET lẫn WS_AGENT_URL / WS_AGENT_SECRET).
# Chạy lại nhiều lần vẫn an toàn: khóa đã có thì giữ nguyên (đổi khóa là mọi máy Mac phải kết nối lại, dịch vụ
# workspace phải khởi động lại). Không bao giờ in khóa ra màn hình hay nhật ký deploy.
# Dùng: bash ops/app-secrets.sh <đường dẫn .env.production> [tệp khóa của dịch vụ workspace, mặc định
# /etc/synchro-ws.env; "" là không nối vào dịch vụ workspace]
set -euo pipefail
APPENV="${1:?cần đường dẫn .env.production}"
WSENV="${2-/etc/synchro-ws.env}"
umask 077
# Tệp mới: chỉ chủ sở hữu đọc được (umask 077); tệp đã có giữ nguyên quyền và chủ (harden của server-build.sh đặt chủ).
[ -f "$APPENV" ] || : > "$APPENV"
# Thêm một dòng vào cuối tệp; tệp cũ có thể thiếu dấu xuống dòng ở cuối: thêm một dòng trống để khóa không dính vào
# biến trước.
add() {
  if [ -s "$APPENV" ] && [ "$(tail -c1 "$APPENV" | wc -l)" -eq 0 ]; then echo >> "$APPENV"; fi
  echo "$1" >> "$APPENV"
}
# Khóa dùng chung giữa máy chủ Next và dịch vụ workspace: tệp của dịch vụ là bản gốc (setup.sh đọc lại để gọi dịch
# vụ), .env.production nhận một bản sao.
if [ -n "$WSENV" ]; then
  if [ ! -f "$WSENV" ]; then
    echo "WS_AGENT_SECRET=$(openssl rand -hex 32)" > "$WSENV"
  fi
  if ! grep -q '^WS_AGENT_SECRET=' "$APPENV"; then
    # Tệp của dịch vụ có mà không có khóa: dừng deploy và nói rõ. Ghi tiếp thì app chạy với một nửa cấu hình.
    line="$(grep -m1 '^WS_AGENT_SECRET=.' "$WSENV" || true)"
    [ -n "$line" ] || { echo "LỖI: $WSENV thiếu dòng WS_AGENT_SECRET=<khóa>" >&2; exit 1; }
    grep -q '^WS_AGENT_URL=' "$APPENV" || add "WS_AGENT_URL=http://127.0.0.1:3555"
    add "$line"
  fi
fi
# Khóa ký callKey của Synchro Desktop (chỉ máy chủ Next dùng).
if ! grep -q '^DESKTOP_SECRET=' "$APPENV"; then
  add "DESKTOP_SECRET=$(openssl rand -hex 32)"
fi
