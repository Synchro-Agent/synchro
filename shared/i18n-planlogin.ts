// Bản dịch các lời báo khi đăng nhập một gói không xong (server/ai/cli_auth.ts): Cài đặt → Providers.
const BAD_CODE = "The code is wrong, has expired or belongs to an earlier sign-in. Click Sign in to get a new link, "
  + "then paste the code from that page.";
const NOT_SAVED = "Antigravity couldn't save the sign-in. Check the code and try again.";
export const PLANLOGIN_VI2EN: Record<string, string> = {
  ["Mã không đúng, đã hết hạn hoặc là mã của một lần đăng nhập trước. Bấm Đăng nhập để lấy link mới rồi dán mã của "
    + "đúng trang đó."]: BAD_CODE,
  "Antigravity chưa lưu được phiên đăng nhập. Kiểm tra mã rồi thử lại.": NOT_SAVED,
  ["Antigravity đang hỏi một điều cần chính bạn trả lời (như điều khoản hay gói trả phí) nên Synchro không chọn thay. "
    + "Hãy mở Antigravity trên máy của bạn, trả lời bằng cùng tài khoản Google rồi bấm Đăng nhập lại ở đây."]:
    "Antigravity is asking something only you can answer (such as its terms or a paid plan), so Synchro didn't answer "
      + "for you. Open Antigravity on your computer, answer it with the same Google account, then click Sign in here "
      + "again.",
};
type Rule = [RegExp, (m: RegExpMatchArray) => string];
const VIA = "(Claude Code|Codex|Antigravity|Grok)";
const FAILED = `(?:${VIA} không đưa ra link đăng nhập|Đăng nhập ${VIA} không thành công)`;
const failed = (m: RegExpMatchArray) => (m[1] ? `${m[1]} didn't give a sign-in link` : `${m[2]} sign-in failed`);
export const PLANLOGIN_RULES_EN: Rule[] = [
  [new RegExp(`^${FAILED}\\. ${VIA} báo: “(.+)” Bấm Đăng nhập để thử lại\\.$`),
    (m) => `${failed(m)}. ${m[3]} says: “${m[4]}” Click Sign in to try again.`],
  [new RegExp(`^${FAILED}\\. Bấm Đăng nhập để thử lại; nếu vẫn vậy, hãy báo quản trị viên kiểm tra `),
    (m) => `${failed(m)}. Click Sign in to try again; if it keeps happening, ask an administrator to check `
      + `${m[1] ?? m[2]} on the server.`],
  [new RegExp(`^Mã không đúng, đã hết hạn hoặc là mã .+ ${VIA} báo: “(.+)”$`),
    (m) => `${BAD_CODE} ${m[1]} says: “${m[2]}”`],
  [/^Antigravity chưa lưu được phiên đăng nhập\..+ Antigravity báo: “(.+)”$/,
    (m) => `${NOT_SAVED} Antigravity says: “${m[1]}”`],
];
