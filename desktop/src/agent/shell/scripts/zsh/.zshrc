# Nạp .zshrc của người dùng, rồi cài dấu lệnh vô hình: A đầu dấu nhắc, B cuối dấu nhắc, E dòng lệnh, C bắt đầu chạy,
# D mã thoát, P thư mục hiện tại. Mỗi dấu mang nonce của tab, nên chương trình in ra chuỗi giả cũng không đánh lừa được.
if [[ -f "$__sx_udir/.zshrc" ]]; then
  ZDOTDIR=$__sx_udir
  builtin source "$__sx_udir/.zshrc"
  ZDOTDIR=$SYNCHRO_ZDOTDIR
fi

# /etc/zshrc của macOS đặt HISTFILE theo ZDOTDIR lúc nó chạy (thư mục của Synchro): trả về tệp lịch sử thật.
if [[ "$HISTFILE" == "$SYNCHRO_ZDOTDIR"/* ]]; then
  HISTFILE="$__sx_udir/.zsh_history"
fi

typeset -g __sx_nonce="$SYNCHRO_NONCE"
typeset -g __sx_ran=0
typeset -g __sx_code=0

__sx_osc() {
  builtin printf '\e]633;%s;%s%s\a' "$1" "$__sx_nonce" "${2:+;$2}"
}
__sx_esc() {
  local v=${1//\\/\\\\}
  v=${v//;/\\x3b}
  v=${v//$'\n'/\\x0a}
  builtin print -rn -- "$v"
}
# Chạy đầu tiên trong precmd: $? lúc này còn là mã thoát của lệnh người dùng.
__sx_status() {
  __sx_code=$?
}
# Chạy cuối cùng trong precmd: theme (powerlevel10k…) đã dựng xong PS1, chỉ bọc thêm dấu vô hình.
# P trước D: lúc Synchro nhận mã thoát thì đã biết thư mục mới (lệnh vừa chạy có thể là cd).
__sx_precmd() {
  __sx_osc P "Cwd=$(__sx_esc "$PWD")"
  if (( __sx_ran )); then
    __sx_osc D "$__sx_code"
  fi
  __sx_ran=0
  if [[ "$PS1" != *$'\e]633;A'* ]]; then
    PS1="%{$(__sx_osc A)%}$PS1%{$(__sx_osc B)%}"
  fi
}
__sx_preexec() {
  __sx_ran=1
  __sx_osc E "$(__sx_esc "$1")"
  __sx_osc C
}
autoload -Uz add-zsh-hook
add-zsh-hook precmd __sx_precmd
add-zsh-hook preexec __sx_preexec
precmd_functions=(__sx_status ${precmd_functions:#__sx_status})

# Trả ZDOTDIR về đúng như trước khi Synchro chạm vào: zsh đọc tiếp .zlogin của người dùng từ đó, và chương trình con
# thấy môi trường như trong Terminal.
if [[ -n "$SYNCHRO_USER_ZDOTDIR" ]]; then
  ZDOTDIR=$SYNCHRO_USER_ZDOTDIR
else
  unset ZDOTDIR
fi
unset SYNCHRO_NONCE SYNCHRO_USER_ZDOTDIR SYNCHRO_ZDOTDIR
