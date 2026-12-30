// Bản dịch tiếng Anh của chuỗi tiếng Việt trong phần bridge của tiến trình chính và view cục bộ: thẻ duyệt, khung
// Terminal, khung Tệp, trang cài đặt Tài khoản / Quyền / Thư mục / Hoạt động, thông báo và hộp thoại gốc.
// Chuỗi có giá trị chèn ({n}, {title}) dịch theo khóa; tiêu đề thẻ duyệt có tên tệp, tên chương trình thì dịch bằng
// luật.
import { PREVIEW_EN, PREVIEW_RULES } from "./preview";
import { DATA_EN } from "../../../shared/datagrid/en";
import { XCODE_EN, XCODE_RULES } from "./xcode";

export const VI2EN: Record<string, string> = {
  // Khung Dữ liệu (desktop/ui/panels/data) và gửi tệp của phiên (desktop/src/ship).
  ...DATA_EN,
  "Dữ liệu": "Data",
  "Máy này chưa nối với tài khoản.": "This Mac isn't connected to your account.",
  "Phiên này không có quyền với thư mục đó.": "This session has no access to that folder.",
  // Tấm duyệt: dấu máy chủ thử nghiệm (desktop/ui/approval).
  "Máy chủ thử nghiệm": "Test server",
  // Tiến trình chính (desktop/src/agent/index.ts).
  "Synchro cần bạn duyệt: {title}": "Synchro needs your approval: {title}",
  "Chạy lệnh": "Run command",
  Hủy: "Cancel",
  "Lệnh này cần quyền quản trị. Bạn sẽ tự nhập mật khẩu trong khung Terminal.":
    "This command needs administrator rights. You'll type your password in the Terminal panel yourself.",
  "Chưa đăng nhập được": "Couldn't sign in",
  Terminal: "Terminal",
  Tệp: "Files",
  // Phiên Levitate trên thư mục của máy (desktop/src/code) và khung Thay đổi (desktop/ui/panels/diff).
  "Thay đổi": "Changes",
  "Máy chưa có git. Mở Terminal chạy: xcode-select --install, rồi thử lại.":
    "This Mac doesn't have git. Open Terminal, run: xcode-select --install, then try again.",
  "Thư mục quá lớn: git chạy quá lâu nên đã dừng.": "The folder is too big: git took too long and was stopped.",
  "Thư mục có hơn 40000 tệp nên chưa theo dõi thay đổi được. Mở thư mục con cần làm.":
    "The folder has more than 40000 files, so changes can't be tracked. Open the subfolder you need.",
  "Tệp vừa thay đổi. Xem lại rồi thử lần nữa.": "The file just changed. Look again, then retry.",
  "Điểm khôi phục này không còn.": "This restore point is gone.",
  "Phiên này chưa mở thư mục nào trên máy.": "This session has no folder open on this Mac.",
  "Thư mục này chỉ được đọc nên không trả tệp về được.": "This folder is read-only, so files can't be put back.",
  "Thư mục này chỉ được đọc nên chưa tách bản làm việc riêng được.":
    "This folder is read-only, so it can't have a separate copy.",
  "Thư mục này chưa phải repo git nên chưa tách bản làm việc riêng được.":
    "This folder isn't a git repo, so it can't have a separate copy.",
  "Repo chưa có commit nào. Commit lần đầu rồi thử lại.": "The repo has no commits yet. Make one, then try again.",
  "Thư mục này chưa được commit trong repo. Commit rồi thử lại.":
    "This folder isn't committed in the repo yet. Commit it, then try again.",
  "Nhập {n} tệp về thư mục gốc?": "Bring {n} files back to the original folder?",
  "Thay đổi vào {p} nhưng chưa commit, để bạn xem lại. Bản làm việc riêng sau đó vào Thùng rác.":
    "The changes go into {p} uncommitted, so you can review them. The separate copy then goes to the Trash.",
  "Nhập về": "Bring back",
  "Bỏ bản làm việc riêng?": "Discard the separate copy?",
  "{n} tệp đã đổi trong bản riêng sẽ không vào thư mục gốc. Bản riêng nằm trong Thùng rác nếu bạn cần lại.":
    "{n} files changed in the copy won't reach the original folder. The copy stays in the Trash if you need it.",
  "Bỏ bản riêng": "Discard copy",
  "{n} tệp đã đổi": "{n} files changed",
  "Dòng {n}": "Line {n}",
  Bỏ: "Discard",
  Giữ: "Keep",
  "Bỏ hết": "Discard all",
  "Giữ hết": "Keep all",
  "Đã bỏ một đoạn": "Discarded one part",
  "Đã bỏ thay đổi của một tệp": "Discarded one file's changes",
  "Đã bỏ mọi thay đổi": "Discarded all changes",
  "Đã quay lại": "Went back",
  "Quay lại": "Go back",
  "Quay lại trước đó": "Go back to an earlier point",
  "Trước lượt làm việc": "Before a turn",
  "Trước khi quay lại": "Before going back",
  "Trước khi bỏ mọi thay đổi": "Before discarding all changes",
  "Trước khi nhập về": "Before bringing changes back",
  mới: "new",
  "đã xóa": "deleted",
  "Tệp này không xem được dạng chữ.": "This file can't be shown as text.",
  "Tệp trống hoặc chỉ đổi quyền chạy.": "The file is empty or only its run permission changed.",
  "Chưa mở thư mục": "No folder open",
  "Mở một phiên Levitate rồi chọn thư mục trên máy để xem thay đổi ở đây.":
    "Open a Levitate session and pick a folder on this Mac to see its changes here.",
  "Bản làm việc riêng: {b}": "Separate copy: {b}",
  "Không có thay đổi nào chờ xem": "Nothing to review",
  "Khi Levitate sửa tệp trong thư mục này, từng chỗ đổi sẽ hiện ở đây.":
    "When Levitate edits files in this folder, each change shows up here.",
  Quyền: "Permissions",
  "Thư mục": "Folders",
  "Hoạt động": "Activity",
  // Tiêu đề thẻ duyệt cố định (shell/classify.ts, shell/shelltools.ts, fs/fstools.ts).
  "Chạy lệnh trong Terminal của bạn?": "Run this command in your Terminal?",
  "Đọc ngoài thư mục đã cấp?": "Read outside the folders you granted?",
  "Xóa vĩnh viễn, không qua Thùng rác?": "Delete for good, skipping the Trash?",
  "Dọn sạch Thùng rác? Tệp trong đó mất hẳn.": "Empty the Trash? Files in it will be gone for good.",
  "Xem tệp ngoài thư mục đã cấp trong Finder?": "Show a file outside your added folders in Finder?",
  "Lệnh chỉ đọc": "Read-only command",
  "Lệnh bị chặn": "Command blocked",
  "Gửi phím": "Send keys",
  "Gửi phím vào dòng lệnh trong Terminal?": "Send keys to the command line in the Terminal?",
  "Dừng lệnh": "Stop command",
  "Dừng chương trình": "Stop program",
  "Xem thư mục": "View folder",
  "Đọc tệp": "Read file",
  "Tìm tệp": "Search files",
  // Thẻ duyệt (desktop/ui/approval).
  "{n} việc cần duyệt": "{n} actions need your approval",
  "Synchro giải thích": "Synchro's reason",
  "Nhắn lại cho Synchro (không bắt buộc)": "Reply to Synchro (optional)",
  "Luôn cho phép việc này": "Always allow this",
  "Cho phép tất cả trong phiên này": "Allow all for this session",
  "Cho phép trong phiên này": "Allow for this session",
  "Chỉ lần này": "Only this time",
  "còn {n} thẻ": "{n} more",
  "còn {m} phút": "{m} min left",
  "Synchro vừa đọc nội dung từ web, email hay tệp tải về nên hỏi lại cho chắc.":
    "Synchro just read content from the web, an email or a downloaded file, so it's asking again to be safe.",
  "Gửi từ chối": "Send refusal",
  "Từ chối": "Deny",
  "View này chỉ chạy trong Synchro Desktop.": "This view only runs inside Synchro Desktop.",
  // Khung Terminal và khung Tệp.
  "Tab mới": "New tab",
  "Máy chủ SSH": "SSH server",
  "Tìm, hoặc ten@may-chu": "Search, or user@server",
  "Kết nối {s}": "Connect to {s}",
  "Chưa có máy chủ trong ~/.ssh/config.": "No servers in ~/.ssh/config yet.",
  "Địa chỉ không hợp lệ. Ví dụ: ten@may-chu.com:22": "That address isn't valid. Example: user@server.com:22",
  "Xem danh sách máy chủ SSH": "See your SSH servers",
  "Cho Synchro xem tên các máy chủ SSH của bạn?": "Let Synchro see the names of your SSH servers?",
  "Hiện trong Finder": "Show in Finder",
  "(trống)": "(empty)",
  Lưu: "Save",
  Đóng: "Close",
  "Không còn bản sao này (bản sao giữ 14 ngày).": "That copy is gone (copies are kept for 14 days).",
  "Tìm trong tệp": "Find in file",
  "Nội dung tệp": "File content",
  "Kết quả trước": "Previous match",
  "Kết quả sau": "Next match",
  "Không thấy": "No match",
  "Tệp mới": "New file",
  "Tệp mới trong {name}": "New file in {name}",
  "Tên tệp mới": "New file name",
  "Tên mới": "New name",
  "Tùy chọn cho {name}": "Options for {name}",
  "Mở bằng app": "Open in app",
  "Đổi tên": "Rename",
  "Bỏ vào Thùng rác": "Move to Trash",
  "Danh sách tệp": "File list",
  "Chưa lưu": "Not saved",
  "Còn {n} mục nữa, xem trong Finder.": "{n} more items, see them in Finder.",
  "Chọn một tệp để xem và sửa.": "Pick a file to view and edit.",
  "Tệp vừa đổi ở chỗ khác.": "This file was just changed elsewhere.",
  "Lấy bản mới": "Load new version",
  "Giữ bản này": "Keep mine",
  "Tệp không còn trên đĩa.": "The file is no longer on disk.",
  "Lưu lại": "Save again",
  "Chưa giữ được bản nháp. Hãy lưu tệp trước khi thoát.": "Couldn't keep a draft. Save the file before quitting.",
  "Có chữ chưa lưu ở đây. Lưu trước rồi thử lại.": "There are unsaved changes here. Save them, then retry.",
  "Đoạn chat này không có quyền với chỗ đó.": "This chat has no access to that place.",
  "Thư mục này chỉ được đọc.": "This folder is read-only.",
  "Tệp lớn hơn 2 MB nên không sửa ở đây được.": "The file is over 2 MB, so it can't be edited here.",
  "Tệp này không phải văn bản.": "This file isn't text.",
  "Đã có mục trùng tên.": "Something with that name already exists.",
  "Tên không hợp lệ.": "That name isn't valid.",
  "Máy chưa có app mở được tệp này.": "No app on this Mac can open this file.",
  "Thư mục nháp của đoạn chat": "This chat's draft folder",
  "Bản sao để hoàn tác": "Copies for undo",
  "Thùng rác": "Trash",
  "ghi đè": "overwrite",
  "Hoàn tác": "Undo",
  "Chưa có thư mục nào cho đoạn chat này. Bấm + → Thêm thư mục trong ô soạn tin.":
    "No folders for this chat yet. Click + → Add folder in the message box.",
  // Trạng thái, tài khoản, khung Tệp.
  "Trạng thái": "Status",
  "Tài khoản": "Account",
  "Máy chủ": "Server",
  "Máy này": "This Mac",
  "Kết nối": "Connection",
  "Đăng nhập": "Sign in",
  "Kho bí mật": "Secret store",
  "Chế độ": "Mode",
  Hỏi: "Ask",
  "Tự sửa tệp": "Edit files automatically",
  "Tự động": "Automatic",
  "Cho phép từ thiết bị khác": "Allow from other devices",
  "Luôn cho phép": "Always allowed",
  Xóa: "Delete",
  "đọc ghi": "read and write",
  "chỉ đọc": "read-only",
  "Gỡ quyền": "Remove access",
  // Hộp xác nhận gốc khi trang Synchro nới quyền của máy (Cài đặt → Máy Mac này).
  "Tắt Hỏi trước khi thao tác?": "Turn off Ask before acting?",
  ["Synchro sẽ làm việc trên máy này mà không hỏi lại, trừ ngay sau khi vừa đọc nội dung từ web hay email. Xóa " +
  "tệp vẫn đi vào Thùng rác, xóa vĩnh viễn luôn hỏi trước."]:
    "Synchro will work on this Mac without asking again, except right after reading content from the web or an " +
    "email. Deleted files still go to the Trash, and deleting anything for good always asks first.",
  "Tắt": "Turn off",
  "Cho phép dùng máy này từ thiết bị khác?": "Allow using this Mac from your other devices?",
  ["Đoạn chat mở trên điện thoại hay máy khác của bạn sẽ làm việc trên máy Mac này mà không hỏi lại ở đây. " +
  "Việc nguy hiểm (xóa vĩnh viễn, quyền quản trị, tệp bí mật, gửi thư) vẫn chờ bạn duyệt trên máy Mac này."]:
    "Chats open on your phone or another computer will work on this Mac without asking here. Risky actions " +
    "(deleting for good, admin rights, secret files, sending mail) still wait for your approval on this Mac.",
  "Cho phép": "Allow",
  // Hộp gốc khi trang xin cho thấy tệp bí mật trong thư mục đã kết nối (desktop/src/agent/index.ts).
  "Cho Synchro thấy tệp bí mật trong {name}?": "Let Synchro see secret files in {name}?",
  ["Tệp .env, khóa riêng và tín chỉ trong thư mục này sẽ có trong danh sách tệp của đoạn chat. Mỗi lần đọc "
    + "một tệp như vậy, máy vẫn hỏi bạn trước."]:
    "The .env files, private keys and credentials in this folder will appear in the chat's file list. Your Mac "
    + "still asks you before each one is read.",
};

/** Tiêu đề thẻ duyệt có tên tệp, số tệp, tên chương trình: giữ nguyên phần tên, dịch phần chữ. */
export const RULES_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [
    /^Ghi đè tệp trong ‘(.+)’\? Synchro giữ bản sao để hoàn tác\.$/,
    (m) => `Overwrite a file in ‘${m[1]}’? Synchro keeps a copy so you can undo.`,
  ],
  [
    /^Sửa tệp trong ‘(.+)’\? Synchro giữ bản sao để hoàn tác\.$/,
    (m) => `Edit a file in ‘${m[1]}’? Synchro keeps a copy so you can undo.`,
  ],
  [/^Tạo tệp mới trong ‘(.+)’$/, (m) => `Create a new file in ‘${m[1]}’`],
  [/^Đổi tên (\d+) tệp \(có ghi đè\) trong ‘(.+)’\?$/, (m) => `Rename ${m[1]} files (with overwrite) in ‘${m[2]}’?`],
  [/^Đổi tên (\d+) tệp trong ‘(.+)’\?$/, (m) => `Rename ${m[1]} files in ‘${m[2]}’?`],
  [/^Chuyển (\d+) tệp vào Thùng rác\?$/, (m) => `Move ${m[1]} ${m[1] === "1" ? "file" : "files"} to the Trash?`],
  [/^Đọc tệp bí mật (.+)\?$/, (m) => `Read the secret file ${m[1]}?`],
  [/^Đụng vào tệp bí mật (.+)\?$/, (m) => `Touch the secret file ${m[1]}?`],
  [/^Ghi vào chỗ máy tự chạy ‘(.+)’\?$/, (m) => `Write to ‘${m[1]}’, which your Mac runs automatically?`],
  [/^Cho Synchro đọc tab Terminal ‘(.+)’ của bạn\?$/, (m) => `Let Synchro read your Terminal tab ‘${m[1]}’?`],
  [/^Cho Synchro gõ vào tab Terminal ‘(.+)’ của bạn\?$/, (m) => `Let Synchro type into your Terminal tab ‘${m[1]}’?`],
  [
    /^Cho Synchro chạy lệnh trong tab Terminal ‘(.+)’ của bạn\?$/,
    (m) => `Let Synchro run commands in your Terminal tab ‘${m[1]}’?`,
  ],
  [/^Trước khi bỏ một đoạn trong (.+)$/, (m) => `Before discarding a part of ${m[1]}`],
  [/^Trước khi bỏ (.+)$/, (m) => `Before discarding ${m[1]}`],
  [/^Ghi đè (.+)\?$/, (m) => `Overwrite ${m[1]}?`],
  [/^Tạo (.+)$/, (m) => `Create ${m[1]}`],
  [/^Gõ vào (.+) trong Terminal\?$/, (m) => `Type into ${m[1]} in the Terminal?`],
  [/^Dừng (.+)\?$/, (m) => `Stop ${m[1]}?`],
  [/^Gửi thư hay tin nhắn bằng (.+)\?$/, (m) => `Send mail or a message with ${m[1]}?`],
  [/^Script xóa dữ liệu trong (.+)\?$/, (m) => `Let the script delete data in ${m[1]}?`],
  [/^Script mở trang trong (.+)\?$/, (m) => `Let the script open a page in ${m[1]}?`],
  [/^Tìm "(.+)" trên toàn máy bằng Spotlight\?$/, (m) => `Search the whole Mac for "${m[1]}" with Spotlight?`],
];

/** Dịch một chuỗi gốc tiếng Việt sang tiếng Anh (khóa trước, rồi luật); không có thì giữ nguyên. */
export function bridgeEn(s: string): string {
  if (Object.prototype.hasOwnProperty.call(VI2EN, s)) return VI2EN[s];
  if (Object.prototype.hasOwnProperty.call(XCODE_EN, s)) return XCODE_EN[s];
  if (Object.prototype.hasOwnProperty.call(PREVIEW_EN, s)) return PREVIEW_EN[s];
  for (const [re, f] of [...RULES_EN, ...XCODE_RULES, ...PREVIEW_RULES]) {
    const m = s.match(re);
    if (m) return f(m);
  }
  return s;
}
