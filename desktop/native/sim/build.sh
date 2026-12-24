#!/bin/bash
# Dựng synchro-sim bằng clang (Command Line Tools là đủ, không cần mạng, không liên kết khung riêng nào của Xcode).
# ARCH=arm64 | x64 | universal (mặc định: kiến trúc của máy). Kết quả: build/synchro-sim (+ build/<arch>/).
set -euo pipefail
cd "$(dirname "$0")"
ARCH="${ARCH:-$(uname -m)}"
[ "$ARCH" = "x86_64" ] && ARCH=x64
MIN=12.3
build_one() {
  local a="$1" t
  if [ "$a" = "x64" ]; then t="x86_64-apple-macos$MIN"; else t="arm64-apple-macos$MIN"; fi
  mkdir -p "build/$a"
  clang -O2 -fobjc-arc -fmodules -fmodules-cache-path=build/modules -Wall -Wextra -Werror -target "$t" \
    -framework AppKit -framework CoreMedia -framework CoreVideo -framework ImageIO -framework IOSurface \
    -framework VideoToolbox Sources/*.m -o "build/$a/synchro-sim"
  # Trình liên kết chỉ tự ký bản arm64. Bản x64 chưa ký thì bước ký cả app dừng giữa chừng.
  codesign --force --sign - "build/$a/synchro-sim" 2>/dev/null
}
case "$ARCH" in
  arm64|x64) build_one "$ARCH"; cp "build/$ARCH/synchro-sim" build/synchro-sim ;;
  universal)
    build_one arm64
    build_one x64
    lipo -create build/arm64/synchro-sim build/x64/synchro-sim -output build/synchro-sim ;;
  *) echo "ARCH không hợp lệ: $ARCH (arm64 | x64 | universal)" >&2; exit 2 ;;
esac
# Ký ad-hoc để chạy được trên Apple Silicon; electron-builder ký lại bằng Developer ID khi có chứng chỉ.
codesign --force --sign - build/synchro-sim >/dev/null
echo "build/synchro-sim ($ARCH)"
