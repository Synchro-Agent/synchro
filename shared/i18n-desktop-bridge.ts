// Bản dịch cho phần máy chủ và web của cầu nối Synchro Desktop: đăng nhập qua trình duyệt, ghép nối, Cài đặt → Khả năng
// → Synchro Desktop, lỗi của máy chủ, bước công cụ trên máy Mac trong chat.
// Chuỗi gốc tiếng Việt → tiếng Anh (DESKB_VI2EN, nạp vào i18n-dict.ts) và chuỗi gốc tiếng Anh → tiếng Việt
// (DESKB_EN2VI, nạp vào i18n-vi.ts) cho trang Cài đặt vốn viết bằng tiếng Anh.
export const DESKB_VI2EN: Record<string, string> = {
  // Lỗi của máy chủ (server/desktop/*), hiện ở Synchro Desktop và trang đăng nhập.
  "Không tìm thấy máy này.": "This Mac wasn't found.",
  "Lượt đăng nhập này đã hết hạn. Bấm Đăng nhập lại trong Synchro Desktop.":
    "This sign-in has expired. Click Sign in again in Synchro Desktop.",
  "Khóa của máy không hợp lệ.": "This Mac's key isn't valid.",
  "Máy chủ Synchro này chưa bật Synchro Desktop.": "This Synchro server hasn't turned on Synchro Desktop.",
  "Đồng hồ của máy Mac lệch quá 60 giây so với máy chủ. Bật đặt giờ tự động rồi thử lại.":
    "Your Mac's clock is more than 60 seconds off from the server. Turn on automatic time and try again.",
  "Máy này đã bị gỡ khỏi Synchro. Đăng nhập lại trong Synchro Desktop để nối lại.":
    "This Mac was removed from Synchro. Sign in again in Synchro Desktop to reconnect.",
  "Chữ ký của máy không đúng.": "This Mac's signature is wrong.",
  "Yêu cầu kết nối này đã được dùng.": "This connection request was already used.",
  "Máy này chưa nối với tài khoản đang đăng nhập.": "This Mac isn't linked to the account that's signed in.",
  "Yêu cầu này đã được dùng.": "This request was already used.",
  "Hãy đặt tên cho máy.": "Give this Mac a name.",
  // Phiên Levitate trên thư mục của máy (server/desktop/codeturn.ts, server/agentturn.ts).
  "Quản trị viên chưa cho phép tài khoản của bạn dùng Synchro Code.":
    "Your admin hasn't allowed your account to use Synchro Code.",
  "Synchro Desktop chưa nối được với máy chủ. Đợi vài giây rồi gửi lại.":
    "Synchro Desktop isn't connected to the server yet. Wait a few seconds, then send again.",
  "Phiên trên máy Mac do một model làm, chưa chia cho nhóm được.":
    "Sessions on a Mac run with one model; they can't be split across a team yet.",
  "Mã đăng nhập không đúng hoặc đã hết hạn. Bấm Đăng nhập lại trong Synchro Desktop.":
    "The sign-in code is wrong or has expired. Click Sign in again in Synchro Desktop.",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng Synchro Desktop.":
    "Your administrator hasn't allowed your account to use Synchro Desktop.",
  "Tài khoản không còn dùng được.": "This account can no longer be used.",
  "Thao tác không hợp lệ.": "That action isn't valid.",
  // Thư mục kết nối với đoạn chat (server/desktop/folders.ts, app/api/chats/folders).
  "Bản quét thư mục quá lớn.": "The folder scan is too large.",
  "Máy Mac này chưa kết nối với tài khoản của bạn.": "This Mac isn't connected to your account.",
  "Thư mục này không còn kết nối với đoạn chat.": "This folder is no longer connected to the chat.",
  "Thư mục không hợp lệ.": "That folder isn't valid.",
  "Một đoạn chat kết nối được tối đa 8 thư mục.": "A chat can connect up to 8 folders.",
  "Đoạn chat chưa lưu trên máy chủ.": "This chat isn't saved on the server yet.",
  "Tài khoản đã kết nối quá nhiều thư mục. Hãy ngắt kết nối thư mục ở đoạn chat cũ rồi thử lại.":
    "Your account has connected too many folders. Disconnect folders in older chats and try again.",
  // Cài đặt → Khả năng → Synchro Desktop (ui/desktopdevices.tsx).
  "Ngoại tuyến": "Offline",
  "Máy đang khóa": "Mac is locked",
  "Đã tạm dừng trên máy": "Paused on the Mac",
  "Đã kết nối": "Connected",
  "Đã kết nối · cho phép từ thiết bị khác": "Connected · allowed from other devices",
  "Dừng mọi việc trên máy này": "Stop everything on this Mac",
  "Gỡ máy này": "Remove this Mac",
  "Chưa có máy Mac nào. Cài Synchro Desktop rồi đăng nhập: máy tự nối với tài khoản.":
    "No Macs yet. Install Synchro Desktop and sign in: the Mac connects to your account by itself.",
  "Không kết nối được máy chủ.": "Couldn't reach the server.",
  // Trang /desktop/signin (ui/desktopsignin.tsx).
  "Đăng nhập Synchro Desktop": "Sign in to Synchro Desktop",
  "Đăng nhập Synchro Desktop?": "Sign in to Synchro Desktop?",
  "Không đăng nhập được. Hãy thử lại.": "Couldn't sign in. Please try again.",
  "Synchro Desktop muốn đăng nhập bằng tài khoản của bạn.": "Synchro Desktop wants to sign in with your account.",
  "Chỉ đồng ý nếu bạn vừa bấm Đăng nhập trong Synchro Desktop trên máy của mình.":
    "Only agree if you just clicked Sign in in Synchro Desktop on your own Mac.",
  "Dùng tài khoản khác": "Use another account",
  "Đăng nhập Synchro trong trình duyệt này trước, rồi quay lại đây để cho phép Synchro Desktop.":
    "Sign in to Synchro in this browser first, then come back here to allow Synchro Desktop.",
  "Xong, quay lại Synchro Desktop": "Done, go back to Synchro Desktop",
  "Trình duyệt sẽ mở lại Synchro Desktop. Nếu không thấy, bấm nút bên dưới.":
    "Your browser will reopen Synchro Desktop. If it doesn't, click the button below.",
  "Mở Synchro Desktop": "Open Synchro Desktop",
  "Lượt đăng nhập đã hết hạn": "This sign-in has expired",
  "Chưa kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.":
    "Couldn't reach the server yet. Check your connection and try again.",
  // Trang Cài đặt viết bằng tiếng Anh: khóa tiếng Việt để tìm được theo chữ đang hiện.
  "Máy Mac của bạn": "Your Mac",
};

export const DESKB_EN2VI: Record<string, string> = {
  "Synchro Desktop": "Synchro Desktop",
  "Your Mac": "Máy Mac của bạn",
  "With Synchro Desktop, Synchro works on your Mac: folders you add, your Terminal, apps you allow.":
    "Với Synchro Desktop, Synchro làm việc trên máy Mac của bạn: thư mục bạn thêm, Terminal, ứng dụng bạn cho phép.",
  "Let Synchro work on the person's own Mac through the Synchro Desktop app.":
    "Cho Synchro làm việc trên máy Mac của chính người đó qua ứng dụng Synchro Desktop.",
};

// Bước công cụ trên máy Mac trong chat: "Đang <nhãn> · <tên máy>" (server/chat/tools.ts → describe) và dòng chờ duyệt.
// Nhãn lấy từ manifest của máy (desktop/src/agent/{fs,shell}/*tools.ts); phần sau nhãn là đường dẫn, lệnh: giữ nguyên.
const STEP_EN: Record<string, string> = {
  "xem thư mục": "Viewing folder",
  "đọc tệp": "Reading file",
  "tìm tệp": "Searching files",
  "ghi tệp": "Writing file",
  "sửa tệp": "Editing file",
  "đổi định dạng": "Converting",
  "chạy lệnh": "Running command",
  "đọc Terminal": "Reading the Terminal",
  "gửi phím vào Terminal": "Sending keys to the Terminal",
  "xem các tab Terminal": "Listing Terminal tabs",
  "dừng chương trình trong Terminal": "Stopping the program in the Terminal",
  "đổi tên, di chuyển tệp": "Renaming, moving files",
  "chuyển vào Thùng rác": "Moving to the Trash",
  "xem dự án Xcode": "Viewing the Xcode project",
  "dựng bằng Xcode": "Building with Xcode",
  "chạy bằng Xcode": "Running with Xcode",
  "kiểm thử bằng Xcode": "Testing with Xcode",
};
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const STEP_RE = new RegExp(`^Đang (${Object.keys(STEP_EN).map(esc).join("|")})(.*) · ([^·]+)$`);

export const DESKB_RULES_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Đang chờ bạn duyệt trên (.+?): (.+)$/, (m) => `Waiting for your approval on ${m[1]}: ${m[2]}`],
  [/^Đã dừng mọi việc trên (.+)$/, (m) => `Stopped everything on ${m[1]}`],
  [
    /^Phiên này ở (.+?)\. Mở Synchro Desktop trên máy đó, bật "Cho phép từ thiết bị khác" rồi gửi lại\.$/,
    (m) => `This session is on ${m[1]}. Open Synchro Desktop on that Mac, turn on "Allow from your other devices", `
      + "then send again.",
  ],
  [/^Synchro Desktop trên (.+) đang tạm dừng hoặc máy đang khóa\. Bấm Tiếp tục rồi gửi lại\.$/,
    (m) => `Synchro Desktop on ${m[1]} is paused or the Mac is locked. Click Resume, then send again.`],
  [/^(.+) không còn quyền với thư mục của phiên này\. Chọn lại thư mục rồi gửi lại\.$/,
    (m) => `${m[1]} no longer has access to this session's folder. Pick the folder again, then resend.`],
  [/^Đã gỡ máy (.+)$/, (m) => `Removed ${m[1]}`],
  [
    /^Mỗi tài khoản nối tối đa (\d+) máy\. Gỡ bớt máy cũ ở Cài đặt → Khả năng → Synchro Desktop\.$/,
    (m) =>
      `Each account can connect up to ${m[1]} Macs. Remove an old one in Settings → Capabilities → Synchro Desktop.`,
  ],
  [STEP_RE, (m) => `${STEP_EN[m[1]] ?? m[1]}${m[2]} · ${m[3]}`],
];
