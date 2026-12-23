#!/usr/bin/env bash
# Công chứng một .app đã ký Developer ID bằng tài khoản công ty đăng nhập sẵn trong Xcode: không cần hồ sơ notarytool,
# không đụng tới mật khẩu Apple. Xcode chỉ công chứng được .xcarchive, nên gói .app vào một archive tạm.
# Dùng: scripts/notarize.sh <App.app đã ký> <thư mục ra>. Ra: bản .app đã đóng dấu (dùng được cả khi máy không có mạng).
# Lệnh này GỬI app lên Apple. build-dmg.sh chỉ gọi nó khi có cờ --notarize.
set -euo pipefail
APP="$1"
OUT="$2"
HERE="$(cd "$(dirname "$0")" && pwd)"
NAME="$(basename "$APP" .app)"
TEAM="$(/usr/libexec/PlistBuddy -c "Print :teamID" "$HERE/notary-export-options.plist")"

codesign --verify --deep --strict "$APP"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
ARCHIVE="$WORK/$NAME.xcarchive"
mkdir -p "$ARCHIVE/Products/Applications" "$OUT"
ditto "$APP" "$ARCHIVE/Products/Applications/$NAME.app"

INFO="$ARCHIVE/Info.plist"
app_key() { /usr/libexec/PlistBuddy -c "Print :$1" "$APP/Contents/Info.plist"; }
put() { /usr/libexec/PlistBuddy -c "Add :$1" "$INFO"; }
plutil -create xml1 "$INFO"
put "ApplicationProperties dict"
put "ApplicationProperties:ApplicationPath string Applications/$NAME.app"
put "ApplicationProperties:CFBundleIdentifier string $(app_key CFBundleIdentifier)"
put "ApplicationProperties:CFBundleShortVersionString string $(app_key CFBundleShortVersionString)"
put "ApplicationProperties:CFBundleVersion string $(app_key CFBundleVersion)"
put "ApplicationProperties:SigningIdentity string Developer ID Application"
put "ApplicationProperties:Team string $TEAM"
put "ArchiveVersion integer 2"
put "Name string $NAME"
put "SchemeName string $NAME"
plutil -insert CreationDate -date "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$INFO"

echo "• gửi $NAME lên Apple để công chứng"
xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportPath "$WORK/upload" \
  -exportOptionsPlist "$HERE/notary-export-options.plist"

# Apple thường trả lời trong vài phút; chờ tối đa 30 phút.
for _ in $(seq 1 60); do
  if xcodebuild -exportNotarizedApp -archivePath "$ARCHIVE" -exportPath "$WORK/done" >"$WORK/log" 2>&1; then break; fi
  rm -rf "$WORK/done"
  sleep 30
done
if [ ! -d "$WORK/done/$NAME.app" ]; then
  tail -20 "$WORK/log"
  echo "Chưa được công chứng sau 30 phút. Xem lý do trong Xcode → Window → Organizer." >&2
  exit 1
fi
xcrun stapler validate "$WORK/done/$NAME.app"
rm -rf "${OUT:?}/$NAME.app"
ditto "$WORK/done/$NAME.app" "$OUT/$NAME.app"
echo "✓ đã công chứng và đóng dấu: $OUT/$NAME.app"
