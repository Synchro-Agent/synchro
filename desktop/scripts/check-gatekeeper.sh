#!/usr/bin/env bash
# Thử dmg như máy của người tải về: gắn dmg, chép app ra ngoài, gắn cờ quarantine mà trình duyệt gắn cho tệp tải, rồi
# hỏi Gatekeeper có cho mở không. Không mở app, không cài gì.
# Dùng: scripts/check-gatekeeper.sh <tệp.dmg> [mã đội]. Thoát 0 chỉ khi mọi bước đạt.
set -euo pipefail
DMG="$1"
TEAM="${2:-}"
WORK="$(cd "$(mktemp -d)" && pwd -P)"
MNT="$WORK/mnt"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
cleanup() {
  if mount | grep -qF " $MNT_REAL "; then hdiutil detach "$MNT" -quiet || hdiutil detach "$MNT" -force -quiet; fi
  rm -rf "$WORK"
  # Hỏi Gatekeeper xong, vài giây sau macOS mới ghi nhận bản chép tạm là một nơi mở liên kết synchro://. Đợi rồi gỡ để
  # liên kết vẫn về app đang cài; chưa kịp ghi nhận thì lệnh báo lỗi, bỏ qua được.
  sleep 4
  "$LSREGISTER" -u "$WORK/Synchro.app" >/dev/null 2>&1 || true
}
mkdir -p "$MNT"
MNT_REAL="$(cd "$MNT" && pwd -P)"
trap cleanup EXIT

bad=0
step() {
  local name="$1" out
  shift
  if out="$("$@" 2>&1)"; then
    echo "✓ $name"
  else
    bad=1
    echo "✗ $name" >&2
    sed 's/^/    /' <<<"$out" | head -12 >&2
  fi
}
notarized() {
  local out
  out="$(spctl -a -vv -t exec "$1" 2>&1)" || { echo "$out"; return 1; }
  echo "$out"
  grep -q '^source=Notarized Developer ID' <<<"$out"
}
team() { codesign -dvv "$1" 2>&1 | grep "^TeamIdentifier=$TEAM$"; }

QUARANTINE="0081;$(printf '%x' "$(date +%s)");Safari;$(uuidgen)"
cp "$DMG" "$WORK/tai-ve.dmg"
xattr -w com.apple.quarantine "$QUARANTINE" "$WORK/tai-ve.dmg"
step "dmg nguyên vẹn" hdiutil verify -quiet "$WORK/tai-ve.dmg"
step "dmg có chữ ký hợp lệ" codesign --verify --strict "$WORK/tai-ve.dmg"
hdiutil attach "$WORK/tai-ve.dmg" -readonly -nobrowse -noautoopen -mountpoint "$MNT" -quiet
step "dmg có Synchro.app và lối tắt Applications" test -d "$MNT/Synchro.app" -a -L "$MNT/Applications"
APP="$WORK/Synchro.app"
ditto "$MNT/Synchro.app" "$APP"
xattr -r -w com.apple.quarantine "$QUARANTINE" "$APP"
step "chữ ký của app còn nguyên sau khi chép" codesign --verify --deep --strict "$APP"
step "app có dấu công chứng kèm theo (mở được khi không có mạng)" xcrun stapler validate "$APP"
step "Gatekeeper cho mở app có cờ quarantine" notarized "$APP"
if [ -n "$TEAM" ]; then
  step "app do đúng đội $TEAM ký" team "$APP"
  step "dmg do đúng đội $TEAM ký" team "$WORK/tai-ve.dmg"
fi
exit "$bad"
