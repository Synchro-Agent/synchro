# Synchro Desktop mở bash bằng --init-file tệp này: nạp cấu hình như một shell đăng nhập (bash bỏ qua --init-file khi
# chạy với -l), rồi cài dấu lệnh vô hình OSC 633 có nonce của tab.
if [ -r /etc/profile ]; then
  . /etc/profile
fi
for __sx_f in ~/.bash_profile ~/.bash_login ~/.profile; do
  if [ -r "$__sx_f" ]; then
    . "$__sx_f"
    break
  fi
done
unset __sx_f

__sx_nonce="$SYNCHRO_NONCE"
unset SYNCHRO_NONCE
__sx_ran=0
__sx_code=0
__sx_in_prompt=0

__sx_osc() {
  builtin printf '\e]633;%s;%s%s\a' "$1" "$__sx_nonce" "${2:+;$2}"
}
__sx_esc() {
  local v="${1//\\/\\\\}"
  v="${v//;/\\x3b}"
  builtin printf '%s' "$v"
}
# Bẫy DEBUG chạy trước mọi lệnh, kể cả lệnh của PROMPT_COMMAND: chỉ tính lệnh đầu tiên sau khi dấu nhắc hiện.
__sx_preexec() {
  if [ "$__sx_in_prompt" != 1 ]; then
    return
  fi
  __sx_in_prompt=0
  __sx_ran=1
  __sx_osc E "$(__sx_esc "$(HISTTIMEFORMAT= builtin history 1 | sed 's/^ *[0-9]* *//')")"
  __sx_osc C
}
__sx_status() {
  __sx_code=$?
}
# P trước D: lúc Synchro nhận mã thoát thì đã biết thư mục mới (lệnh vừa chạy có thể là cd).
__sx_precmd() {
  __sx_osc P "Cwd=$(__sx_esc "$PWD")"
  if [ "$__sx_ran" = 1 ]; then
    __sx_osc D "$__sx_code"
  fi
  __sx_ran=0
  case "$PS1" in
    *$'\e]633;A'*) ;;
    *) PS1="\[$(__sx_osc A)\]$PS1\[$(__sx_osc B)\]" ;;
  esac
  __sx_in_prompt=1
}
trap '__sx_preexec' DEBUG
PROMPT_COMMAND="__sx_status;${PROMPT_COMMAND:+$PROMPT_COMMAND;}__sx_precmd"
