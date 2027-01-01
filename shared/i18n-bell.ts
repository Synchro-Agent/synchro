// Từ điển tiếng Anh của nút chuông và của các thông báo Synchro tự ghép câu (cập nhật CLI, model, bình luận).
// Câu về ElevenLabs nằm ở từ điển của Speech.
export const BELL_VI2EN: Record<string, string> = {
  "Thông báo ‹chuông›": "Notifications", "Chưa đọc ‹chuông›": "Unread",
  "Thông báo, {n} chưa đọc": "Notifications, {n} unread", "Đánh dấu đã đọc hết": "Mark all as read",
  "Chưa tải được thông báo.": "Notifications could not be loaded.", "Chưa có thông báo nào.": "No notifications yet.",
  "Gỡ thông báo này": "Remove this notification", "Mở phần model và gói": "Open models and plans",
  "Kết quả Autopilot": "Autopilot results",
  "CLI của các gói đã là bản mới nhất": "The CLIs are up to date",
  "Kết quả lần cập nhật CLI bạn vừa chạy:": "Result of the CLI update you just ran:",
  "Kết quả lần cập nhật CLI hằng tuần:": "Result of the weekly CLI update:",
  "Synchro tự trả về bản trước vì các lượt chat thật đầu tiên với bản mới bị lỗi. Đăng nhập gói của mọi người vẫn giữ nguyên.":
    "Synchro went back to the previous version because the first real chats on the new one failed. Everyone stays signed in.",
};
type Rule = [RegExp, (m: RegExpMatchArray) => string];
/** Chi tiết cuối dòng của một CLI: câu Synchro viết thì dịch, chữ của CLI giữ nguyên. */
const DETAIL: Record<string, string> = {
  "Đăng nhập sẵn có của quản trị viên vẫn dùng được.": "The administrator's sign-in still works.",
  "Chưa quản trị viên nào đăng nhập gói này: chỉ kiểm tra được --version.":
    "No administrator is signed in to this plan, so only --version was checked.",
  "Bản trước được giữ để trả lại ngay nếu cần.": "The previous version is kept in case it is needed.",
};
const detail = (s: string) => Object.entries(DETAIL).reduce((t, [vi, en]) => t.replace(vi, en), s);
export const BELL_RULES_EN: Rule[] = [
  [/^và (\d+) thay đổi khác$/, (m) => `and ${m[1]} more changes`],
  [/^Đã trả (.+) về bản trước$/, (m) => `${m[1]} went back to the previous version`],
  [/^Đã cập nhật (.+?)(?:; (.+) chưa cập nhật được)?$/, (m) => `Updated ${m[1]}${m[2] ? `; ${m[2]} not updated` : ""}`],
  [/^Chưa cập nhật được (.+)$/, (m) => `${m[1]} could not be updated`],
  [/^Synchro cập nhật Claude Code sớm hơn lịch hằng tuần vì bản đang cài chưa có (.+):$/,
    (m) => `Synchro updated Claude Code ahead of the weekly schedule because the installed version lacks ${m[1]}:`],
  [/^(- .+): đã cập nhật (.+?) → (.+?)\. (.*)$/, (m) => `${m[1]}: updated ${m[2]} → ${m[3]}. ${detail(m[4])}`],
  [/^(- .+): đã là bản mới nhất \((.+)\)\.$/, (m) => `${m[1]}: up to date (${m[2]}).`],
  [/^(- .+): chưa cập nhật được\. (.*)$/, (m) => `${m[1]}: not updated. ${detail(m[2])}`],
  [/^(- .+): bản (.+) không qua kiểm tra, vẫn dùng (.+?)\. (.*)$/,
    (m) => `${m[1]}: ${m[2]} did not pass the check, still on ${m[3]}. ${detail(m[4])}`],
  [/^(- .+): bỏ qua\. (.*)$/, (m) => `${m[1]}: skipped. ${detail(m[2])}`],
  [/^(- .+): đã trả về (.+?) \(bản (.+?) lỗi\)\. (.*)$/,
    (m) => `${m[1]}: back to ${m[2]} (${m[3]} failed). ${detail(m[4])}`],
  [/^(- .+): chưa cài trên máy chủ\.$/, (m) => `${m[1]}: not installed on the server.`],
  [/^Synchro đã thêm model mới: (.+)$/, (m) => `Synchro added new models: ${m[1]}`],
  [/^Model mới chưa dùng được: (.+)$/, (m) => `New models not usable yet: ${m[1]}`],
  [/^(.+) nhắc bạn trong (.+)$/, (m) => `${m[1]} mentioned you in ${m[2]}`],
  [/^(.+) bình luận trong (.+)$/, (m) => `${m[1]} commented in ${m[2]}`],
];
