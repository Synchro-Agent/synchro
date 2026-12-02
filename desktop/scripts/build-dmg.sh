#!/usr/bin/env bash
# Dựng Synchro Desktop cho macOS: helper Swift (nếu có) → bundle esbuild → electron-builder (dmg + zip, arm64 và x64).
# Ký theo biến môi trường:
#   CSC_LINK + CSC_KEY_PASSWORD (hoặc CSC_NAME): ký Developer ID.
#   APPLE_API_KEY + APPLE_API_KEY_ID + APPLE_API_ISSUER (hoặc APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD + APPLE_TEAM_ID):
#     công chứng và đóng dấu.
#   Không có gì: ký ad-hoc (scripts/after-sign.cjs); app chạy được trên máy này, máy khác cần chuột phải → Mở.
# ARCH=arm64 hoặc ARCH=x64 để chỉ dựng một kiến trúc (máy 8 GB: nhanh hơn, ít RAM hơn).
set -euo pipefail
cd "$(dirname "$0")/.."

ARCHS="${ARCH:-arm64 x64}"
# Node 22.11 chưa nạp được mô-đun ESM bằng require (@electron/get 5 cần); Node ≥ 22.12 thì cờ này vô hại.
export NODE_OPTIONS="${NODE_OPTIONS:-} --experimental-require-module"

if [ -x native/helper/build.sh ]; then
  # Dựng riêng kiến trúc khác máy này (ARCH=x64 trên Apple Silicon) cũng ghi đè bản app dev đang dùng: giữ một bản để
  # trả lại sau.
  dev_keep=""
  if [ -f native/helper/build/synchro-helper ]; then
    dev_keep="$(mktemp)"
    cp native/helper/build/synchro-helper "$dev_keep"
  fi
  # build.sh ra native/helper/build/synchro-helper; mỗi kiến trúc chép sang thư mục riêng cho extraFiles của
  # electron-builder.
  for a in $ARCHS; do
    ARCH="$a" native/helper/build.sh
    mkdir -p "native/helper/build/$a"
    cp native/helper/build/synchro-helper "native/helper/build/$a/synchro-helper"
  done
  # build/synchro-helper là bản app dev và npm test dùng: dựng cả hai kiến trúc thì nó là bản cuối (x64), trên
  # Apple Silicon không có Rosetta thì spawn lỗi -86 (sai kiến trúc). Trả lại bản của máy này nếu vừa dựng.
  host="$(uname -m)"
  [ "$host" = "x86_64" ] && host=x64
  case " $ARCHS " in
    *" $host "*) cp "native/helper/build/$host/synchro-helper" native/helper/build/synchro-helper ;;
    *) if [ -n "$dev_keep" ]; then cp "$dev_keep" native/helper/build/synchro-helper; fi ;;
  esac
  if [ -n "$dev_keep" ]; then rm -f "$dev_keep"; fi
else
  echo "• chưa có native/helper/build.sh: dựng không kèm trình trợ giúp computer use"
fi

node scripts/bundle.mjs --prod

# Bỏ thư mục .app của lần dựng trước (electron-builder không tự dọn): check-fuses.mjs chỉ xét đúng bản của lần này.
rm -rf out/mac out/mac-*

FLAGS=()
for a in $ARCHS; do FLAGS+=("--$a"); done

if [ -n "${CSC_LINK:-}${CSC_NAME:-}" ]; then
  export SYNCHRO_SIGNED=1
  if [ -n "${APPLE_API_KEY:-}${APPLE_ID:-}" ]; then
    FLAGS+=("-c.mac.notarize=true")
  fi
else
  export CSC_IDENTITY_AUTO_DISCOVERY=false
  FLAGS+=("-c.mac.identity=null")
fi

npx electron-builder --mac "${FLAGS[@]}" --publish never
# Bản dựng nào còn fuse mặc định của Electron hay chữ ký hỏng sau khi lật fuse thì dừng ở đây, không ra dmg để phát.
node scripts/check-fuses.mjs
ls -lh out/*.dmg
