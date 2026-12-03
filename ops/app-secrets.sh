#!/bin/bash
# Khóa bí mật mà tiến trình Next đọc từ .env.production: tạo TRƯỚC khi bản mới khởi động (server-build.sh gọi ngay sau khi
# chép mã). Trước đây setup.sh thêm DESKTOP_SECRET sau khi app đã khởi động, nên /api/health báo desktop:false tới lần
# deploy sau. Chạy lại nhiều lần vẫn an toàn: khóa đã có thì giữ nguyên (đổi khóa là mọi máy Mac phải kết nối lại).
# Không bao giờ in khóa ra màn hình hay nhật ký deploy.
# bash ops/app-secrets.sh <đường dẫn .env.production>
set -euo pipefail
APPENV="${1:?cần đường dẫn .env.production}"
umask 077
# Tệp mới: chỉ chủ sở hữu đọc được (umask 077); tệp đã có giữ nguyên quyền và chủ (harden của server-build.sh đặt chủ).
[ -f "$APPENV" ] || : > "$APPENV"
if ! grep -q '^DESKTOP_SECRET=' "$APPENV"; then
  # Tệp cũ có thể thiếu dấu xuống dòng ở cuối: thêm một dòng trống để khóa không dính vào biến trước.
  if [ -s "$APPENV" ] && [ "$(tail -c1 "$APPENV" | wc -l)" -eq 0 ]; then echo >> "$APPENV"; fi
  echo "DESKTOP_SECRET=$(openssl rand -hex 32)" >> "$APPENV"
fi
