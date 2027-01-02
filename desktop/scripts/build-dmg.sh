#!/usr/bin/env bash
# Dựng Synchro Desktop cho macOS: helper Swift → bundle esbuild → app (electron-builder) → công chứng → dmg và zip.
#   (không cờ)    ký ad-hoc (scripts/after-sign.cjs): dmg và zip để thử, app chạy được trên chính máy này.
#   --sign        ký Developer ID; chưa công chứng nên máy khác vẫn chặn.
#   --notarize    ký, GỬI app lên Apple công chứng, đóng dấu, rồi xếp bản phát hành vào out/release/.
# Thứ tự quan trọng: dmg và zip làm SAU khi app đã đóng dấu, nên người tải và người cập nhật tự động nhận đúng cùng
# một app, mở được cả khi không có mạng. Chỉ bản đã công chứng mới có thư mục out/release/: bản thử không phát nhầm
# được.
# ARCH=arm64 hoặc ARCH=x64 để chỉ dựng một kiến trúc khi thử (nhanh hơn, ít RAM hơn).
set -euo pipefail
cd "$(dirname "$0")/.."

SIGN=""
NOTARIZE=""
for arg in "$@"; do
  case "$arg" in
    --sign) SIGN=1 ;;
    --notarize) SIGN=1; NOTARIZE=1 ;;
    *) echo "Không hiểu cờ $arg (dùng --sign hoặc --notarize)" >&2; exit 2 ;;
  esac
done
ARCHS="${ARCH:-arm64 x64}"
if [ -n "$NOTARIZE" ] && [ -n "${ARCH:-}" ]; then
  echo "Bản phát hành phải có đủ arm64 và x64: bỏ biến ARCH khi dùng --notarize" >&2
  exit 2
fi
VERSION="$(node -p 'require("./package.json").version')"
# Node 22.11 chưa nạp được mô-đun ESM bằng require (@electron/get 5 cần); Node ≥ 22.12 thì cờ này vô hại.
export NODE_OPTIONS="${NODE_OPTIONS:-} --experimental-require-module"

# Chuỗi khóa có nhiều mục trùng tên cho cùng một chứng chỉ, codesign từ chối khi chọn theo tên: chọn theo mã SHA-1,
# lấy lúc chạy. Không tìm thấy thì dừng ngay, trước khi mất vài phút dựng.
CERT=""
TEAM="$(/usr/libexec/PlistBuddy -c "Print :teamID" scripts/notary-export-options.plist)"
if [ -n "$SIGN" ]; then
  CERT="$(security find-identity -v -p codesigning \
    | awk -v team="($TEAM)" '/"Developer ID Application: / && index($0, team) && !n++ { print $2 }')"
  if [ -z "$CERT" ]; then
    echo "Không thấy chứng chỉ Developer ID Application của đội $TEAM trong chuỗi khóa" >&2
    exit 1
  fi
fi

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

# Đường sống tới máy giả lập: build.sh để bản của từng kiến trúc ở build/<arch>/; lần cuối dựng lại cho máy này vì app
# dev và kiểm thử dùng build/synchro-sim.
for a in $ARCHS; do
  ARCH="$a" native/sim/build.sh
done
env -u ARCH native/sim/build.sh

node scripts/bundle.mjs --prod

# Bỏ kết quả của lần dựng trước (electron-builder không tự dọn): mọi bước kiểm sau đây chỉ xét đúng bản của lần này.
rm -rf out/mac out/mac-* out/stapled out/release
rm -f out/*.dmg out/*.zip

FLAGS=()
for a in $ARCHS; do FLAGS+=("--$a"); done
if [ -n "$CERT" ]; then
  # after-sign.cjs đọc biến này: đã ký thật thì không ký ad-hoc đè lên.
  export SYNCHRO_SIGNED=1
  FLAGS+=("-c.mac.identity=$CERT")
else
  export CSC_IDENTITY_AUTO_DISCOVERY=false
  FLAGS+=("-c.mac.identity=null")
fi
npx electron-builder --mac --dir "${FLAGS[@]}" --publish never
# Bản dựng nào còn fuse mặc định của Electron hay chữ ký hỏng sau khi lật fuse thì dừng ở đây, không ra dmg để phát.
node scripts/check-fuses.mjs

built() { if [ "$1" = arm64 ]; then echo out/mac-arm64; else echo out/mac; fi; }
FINAL=out
if [ -n "$NOTARIZE" ]; then FINAL=out/release; fi
mkdir -p "$FINAL"

for a in $ARCHS; do
  app="$(built "$a")/Synchro.app"
  if [ -n "$SIGN" ]; then scripts/check-signing.sh "$app" "$TEAM"; fi
  if [ -n "$NOTARIZE" ]; then
    scripts/notarize.sh "$app" "out/stapled/$a"
    app="out/stapled/$a/Synchro.app"
    # Xcode xuất ra một bản chép mới: kiểm lại fuse và chữ ký trên đúng bản sẽ phát.
    node scripts/check-fuses.mjs "$app"
    scripts/check-signing.sh "$app" "$TEAM"
  fi

  # --prepackaged: chỉ đóng dmg quanh app có sẵn, không ký hay sửa gì trong app.
  npx electron-builder --mac dmg "--$a" --prepackaged "$app" -c.mac.identity=null --publish never
  dmg="$FINAL/Synchro-$VERSION-$a.dmg"
  if [ "$FINAL" != out ]; then mv "out/Synchro-$VERSION-$a.dmg" "$dmg"; fi
  if [ -n "$CERT" ]; then codesign --force --sign "$CERT" --timestamp "$dmg"; fi

  zip="$FINAL/Synchro-$VERSION-$a-mac.zip"
  ditto -c -k --keepParent "$app" "$zip"
  # Bản cập nhật tự động là app giải nén từ zip này: thử giải nén và kiểm chữ ký, liên kết trong framework còn nguyên.
  unzipped="$(mktemp -d)"
  ditto -x -k "$zip" "$unzipped"
  codesign --verify --deep --strict "$unzipped/Synchro.app"
  rm -rf "$unzipped"
done

if [ -n "$NOTARIZE" ]; then
  for a in $ARCHS; do scripts/check-gatekeeper.sh "$FINAL/Synchro-$VERSION-$a.dmg" "$TEAM"; done
  node scripts/release-files.mjs "$FINAL" "$VERSION"
  echo "✓ Bản phát hành $VERSION nằm ở desktop/$FINAL (cách đưa lên máy chủ: README.md)"
fi
ls -lh "$FINAL"/*.dmg "$FINAL"/*.zip
