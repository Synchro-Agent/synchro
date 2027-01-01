// Vì sao một lệnh phải hỏi (desktop/src/agent/shell/classify.ts), bằng tiếng Anh: dòng đầu của thẻ duyệt lệnh.
export const SHELL_EN: Record<string, string> = {
  "Lệnh in mọi biến môi trường, thường có khóa API và token.":
    "Prints every environment variable, which often holds API keys and tokens.",
  "Tên chương trình chỉ biết lúc chạy (biến hay $(…)).":
    "The program name is only known at run time (a variable or $(…)).",
  "Lệnh hủy tệp vĩnh viễn (ghi đè rồi xóa), không lấy lại được.":
    "Destroys files for good (overwrites, then deletes); they can't be recovered.",
  "Lệnh xóa vĩnh viễn ngoài thư mục đã cấp, không qua Thùng rác.":
    "Deletes for good outside the folders you allowed, skipping the Trash.",
  "Lệnh ghi đè thẳng lên ổ đĩa.": "Writes straight over a disk.",
  "Lệnh này cần quyền quản trị.": "This command needs administrator rights.",
  "Lệnh này xóa hoặc định dạng lại ổ đĩa.": "Erases or reformats a disk.",
  "Lệnh in mật khẩu, token hay biến môi trường.": "Prints passwords, tokens or environment variables.",
  "open chạy tệp lệnh, ứng dụng hay mở liên kết ra ngoài máy.":
    "open runs a command file or an app, or opens a link outside this Mac.",
  "Lệnh gửi dữ liệu lên mạng.": "Sends data over the network.",
  "Lệnh đưa nội dung ra công khai hay gửi cho nơi khác.": "Makes something public or sends it somewhere else.",
  "git push tới một địa chỉ lạ, hay ghi đè, xóa nhánh ở nơi nhận.":
    "git push to an unfamiliar address, or one that overwrites or deletes branches there.",
  "Lệnh chép tệp sang máy khác.": "Copies files to another computer.",
  "awk chạy lệnh shell.": "awk runs shell commands.",
  "Lệnh gỡ dấu cách ly của macOS: tệp tải về sẽ chạy không qua kiểm tra.":
    "Removes the macOS quarantine mark: downloaded files will run unchecked.",
  "eval chạy chữ như lệnh.": "eval runs text as a command.",
  "Lệnh chạy một tệp như lệnh trong shell.": "Runs a file as shell commands.",
  "Lệnh này đổi cài đặt của macOS hay của ứng dụng.": "Changes settings of macOS or of an app.",
  "Tải script từ mạng rồi chạy ngay.": "Downloads a script and runs it right away.",
  "Lệnh chạy chữ đưa vào qua ống như mã.": "Runs piped-in text as code.",
  "Lệnh chạm vào tệp bí mật (khóa, mật khẩu).": "Touches secret files (keys, passwords).",
  "Lệnh chạy một tệp script hay mở shell lồng.": "Runs a script file or opens a nested shell.",
  "Script viết thẳng trong lệnh.": "The script is written inside the command.",
  "find xóa vĩnh viễn danh sách tệp không biết trước.": "find deletes files for good; the list isn't known in advance.",
  "find chạy lệnh trên danh sách tệp không biết trước.": "find runs a command on files not known in advance.",
  "xargs xóa vĩnh viễn danh sách tệp không biết trước.":
    "xargs deletes files for good; the list isn't known in advance.",
  "xargs chạy lệnh trên danh sách tệp không biết trước.": "xargs runs a command on files not known in advance.",
  "Đổi quyền cả thư mục nhà hay cả ổ đĩa.": "Changes permissions of your whole home folder or disk.",
  "Lệnh ghi, xóa hay di chuyển tệp ngoài thư mục đã cấp.":
    "Writes, deletes or moves files outside the folders you allowed.",
  "Lệnh ghi vào tệp ngoài thư mục đã cấp.": "Writes to a file outside the folders you allowed.",
  "git clean xóa vĩnh viễn tệp chưa theo dõi, không qua Thùng rác.":
    "git clean deletes untracked files for good, skipping the Trash.",
  "Lệnh đổi cấu hình git làm git chạy chương trình khác hay áp cho mọi kho.":
    "Changes git settings so git runs another program, or for every repository.",
  "Cấu hình của kho git này cho git chạy chương trình khác.":
    "This repository's settings make git run another program.",
  "Tên máy chủ chỉ biết lúc chạy.": "The server name is only known at run time.",
};
export const SHELL_RULES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Biến (\S+) đặt trước lệnh đổi chương trình được chạy \(pager, thư viện, cấu hình git\)\.$/,
    (m) => `The variable ${m[1]} set before the command changes which program runs (pager, library, git settings).`],
  [/^(\S+) đổi cấu hình hệ thống, chạy mã hay gửi dữ liệu ra ngoài\.$/,
    (m) => `${m[1]} changes system settings, runs code or sends data out.`],
  [/^Lệnh đặt biến (\S+), đổi chương trình các lệnh sau sẽ chạy\.$/,
    (m) => `Sets the variable ${m[1]}, which changes the programs later commands run.`],
  [/^Tùy chọn (\S+) của ssh mở đường hầm, chạy chương trình hay đổi cách kết nối\.$/,
    (m) => `The ssh option ${m[1]} opens a tunnel, runs a program or changes how it connects.`],
  [/^Lệnh chạy chữ đưa vào như mã trên máy chủ (\S+)\.$/, (m) => `Runs piped-in text as code on the server ${m[1]}.`],
  [/^Lệnh trên máy chủ (\S+) chỉ biết lúc chạy\.$/,
    (m) => `The command on the server ${m[1]} is only known at run time.`],
  [/^Lệnh xóa vĩnh viễn trên máy chủ (\S+)\.$/, (m) => `Deletes for good on the server ${m[1]}.`],
  [/^Lệnh có thể thay đổi máy chủ (\S+)\.$/, (m) => `May change the server ${m[1]}.`],
];

/** Phần chữ của thẻ duyệt lệnh: dịch từng dòng lý do, các dòng còn lại (chính là lệnh) giữ nguyên. */
export const whyEn = (detail: string) => detail.split("\n").map((l) => {
  if (Object.prototype.hasOwnProperty.call(SHELL_EN, l)) return SHELL_EN[l];
  for (const [re, f] of SHELL_RULES) {
    const m = re.exec(l);
    if (m) return f(m);
  }
  return l;
}).join("\n");
