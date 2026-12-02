# Synchro Desktop chạy tệp này bằng --init-command sau cấu hình của người dùng: dấu lệnh vô hình OSC 633 có nonce.
set -g __sx_nonce $SYNCHRO_NONCE
set -e SYNCHRO_NONCE

function __sx_osc
    if test (count $argv) -gt 1
        printf '\e]633;%s;%s;%s\a' $argv[1] $__sx_nonce $argv[2]
    else
        printf '\e]633;%s;%s\a' $argv[1] $__sx_nonce
    end
end
function __sx_preexec --on-event fish_preexec
    __sx_osc E (string replace -a ';' '\x3b' -- $argv[1])
    __sx_osc C
end
function __sx_postexec --on-event fish_postexec
    set -l code $status
    __sx_osc P "Cwd="(string replace -a ';' '\x3b' -- $PWD)
    __sx_osc D $code
end
function __sx_prompt --on-event fish_prompt
    __sx_osc P "Cwd="(string replace -a ';' '\x3b' -- $PWD)
end
if functions -q fish_prompt
    functions -c fish_prompt __sx_user_prompt
    function fish_prompt
        __sx_osc A
        __sx_user_prompt
        __sx_osc B
    end
end
