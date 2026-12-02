#!/bin/bash
# Dựng synchro-helper bằng swiftc (Command Line Tools là đủ, không cần mạng).
# ARCH=arm64 | x64 | universal (mặc định: kiến trúc của máy). Kết quả: build/synchro-helper (+ build/<arch>/).
set -euo pipefail
cd "$(dirname "$0")"
ARCH="${ARCH:-$(uname -m)}"
[ "$ARCH" = "x86_64" ] && ARCH=x64
MIN=12.3
build_one() {
  local a="$1" t
  if [ "$a" = "x64" ]; then t="x86_64-apple-macos$MIN"; else t="arm64-apple-macos$MIN"; fi
  mkdir -p "build/$a"
  swiftc -O -swift-version 5 -target "$t" \
    -framework AppKit -framework ScreenCaptureKit -framework ApplicationServices -framework Carbon \
    -framework CoreImage -framework CoreMedia -framework OSAKit \
    Sources/*.swift -o "build/$a/synchro-helper"
}
case "$ARCH" in
  arm64|x64) build_one "$ARCH"; cp "build/$ARCH/synchro-helper" build/synchro-helper ;;
  universal)
    build_one arm64
    build_one x64
    lipo -create build/arm64/synchro-helper build/x64/synchro-helper -output build/synchro-helper ;;
  *) echo "ARCH không hợp lệ: $ARCH (arm64 | x64 | universal)" >&2; exit 2 ;;
esac
# Ký ad-hoc để chạy được trên Apple Silicon; electron-builder ký lại bằng Developer ID khi có chứng chỉ.
codesign --force --sign - build/synchro-helper >/dev/null
echo "build/synchro-helper ($ARCH)"
