# Shell đăng nhập: nạp .zprofile của người dùng (macOS đặt PATH qua /etc/zprofile trước tệp này).
if [[ -f "$__sx_udir/.zprofile" ]]; then
  ZDOTDIR=$__sx_udir
  builtin source "$__sx_udir/.zprofile"
  ZDOTDIR=$SYNCHRO_ZDOTDIR
fi
