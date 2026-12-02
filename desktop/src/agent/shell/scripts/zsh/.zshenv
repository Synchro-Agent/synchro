# Synchro Desktop mở zsh với ZDOTDIR trỏ vào thư mục này để cài dấu lệnh vô hình (OSC 633). Mỗi tệp ở đây nạp đúng tệp
# cùng tên của người dùng, với ZDOTDIR gốc, để cấu hình riêng (oh-my-zsh, powerlevel10k, PATH) chạy y như Terminal.
SYNCHRO_ZDOTDIR=$ZDOTDIR
__sx_udir=${SYNCHRO_USER_ZDOTDIR:-$HOME}
if [[ -f "$__sx_udir/.zshenv" ]]; then
  ZDOTDIR=$__sx_udir
  builtin source "$__sx_udir/.zshenv"
  # .zshenv của người dùng có thể tự đặt ZDOTDIR: các tệp sau phải nạp từ chỗ đó.
  if [[ "$ZDOTDIR" != "$__sx_udir" ]]; then
    SYNCHRO_USER_ZDOTDIR=$ZDOTDIR
    __sx_udir=$ZDOTDIR
  fi
  ZDOTDIR=$SYNCHRO_ZDOTDIR
fi
