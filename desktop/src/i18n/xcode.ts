// Chữ của khung Xcode, thẻ duyệt và câu báo lỗi của phần Xcode: khóa tiếng Việt, giá trị tiếng Anh.
import { SIM_EN, SIM_RULES } from "./sim";

export const XCODE_EN: Record<string, string> = {
  ...SIM_EN,
  "Nối với Xcode": "Connect to Xcode",
  "Nối": "Connect",
  "Ngắt": "Disconnect",
  "Đang nối…": "Connecting…",
  "Đã nối, Synchro dùng được {n} công cụ của Xcode trong đoạn chat này.":
    "Connected. Synchro can use {n} Xcode tools in this chat.",
  "Nối với Xcode đang mở để Synchro xem trước giao diện SwiftUI, tra tài liệu Apple và đọc lỗi của Xcode.":
    "Connect to the open Xcode so Synchro can preview SwiftUI, look up Apple's documentation and read Xcode's issues.",
  "Mở dự án này trong Xcode.": "Open this project in Xcode.",
  "Xcode → Settings → Intelligence: bật Allow External Agents to Use Xcode Tools.":
    "Xcode → Settings → Intelligence: turn on Allow External Agents to Use Xcode Tools.",
  "Bấm Nối, rồi bấm Allow trong hộp hỏi của Xcode.": "Press Connect, then Allow in Xcode's prompt.",
  "Mở Xcode kèm dự án trước, rồi bấm Nối.": "Open Xcode with the project first, then press Connect.",
  "Xcode này chưa có phần nối. Cần Xcode 26.3 trở lên.":
    "This Xcode has no connection yet. Xcode 26.3 or later is needed.",
  "Chỉ dựng": "Build only",
  "Chỉ dựng ({p})": "Build only ({p})",
  "Máy Mac này": "This Mac",
  "Máy Mac này ({p})": "This Mac ({p})",
  "Đang bật": "Running",
  "Dự án": "Project",
  "Cấu hình": "Configuration",
  "Nơi chạy": "Destination",
  "Mở trong Xcode": "Open in Xcode",
  "Mở trong Terminal": "Open in Terminal",
  "Chạy": "Run",
  "Dựng": "Build",
  "Kiểm thử": "Test",
  "Dừng": "Stop",
  "Nhật ký": "Log",
  "Đang đọc dự án…": "Reading the project…",
  "Đang chuẩn bị…": "Getting ready…",
  "Đang dựng": "Building",
  "Đang kiểm thử": "Testing",
  "Đang bật máy": "Starting the device",
  "Đang cài app": "Installing the app",
  "App đang chạy": "App is running",
  "App đã đóng": "App closed",
  "Đạt hết": "All passed",
  "Dựng xong": "Build finished",
  "Có lỗi": "Failed",
  "Đã dừng": "Stopped",
  "{n} giây": "{n} s",
  "{m} phút {s} giây": "{m} min {s} s",
  "{n} đạt": "{n} passed",
  "{n} hỏng": "{n} failed",
  "{n} bỏ qua": "{n} skipped",
  "{n} lỗi": "Problems: {n}",
  "{n} cảnh báo": "Warnings: {n}",
  "Sửa lỗi này": "Fix this",
  "Sửa hết": "Fix all",
  "Đã gửi vào đoạn chat": "Sent to the chat",
  "Xem nhật ký bên dưới để biết lý do.": "See the log below for the reason.",
  "Tệp này nằm ngoài thư mục đã mở nên không xem được ở đây.":
    "This file is outside the open folder, so it can't be shown here.",
  "Dựng hay chạy xong, lỗi và nhật ký hiện ở đây.": "Problems and the log show here after you build or run.",
  "Kiểm tra lại": "Check again",
  "Thử lại": "Try again",
  "Chưa mở thư mục": "No folder open",
  "Mở một thư mục có dự án Xcode trong đoạn chat để dựng ở đây.":
    "Open a folder with an Xcode project in the chat to build it here.",
  "Cần có Xcode": "Xcode is needed",
  "Ứng dụng miễn phí của Apple để làm app iPhone. Cài xong, mở Xcode một lần rồi quay lại đây.":
    "Apple's free app for making iPhone apps. Install it, open it once, then come back here.",
  "Mở App Store": "Open App Store",
  "Mở Xcode một lần": "Open Xcode once",
  "Xcode cần bạn đồng ý giấy phép và cài nốt vài thành phần trước khi dựng được.":
    "Xcode needs you to accept its license and finish installing a few parts before it can build.",
  "Mở Xcode": "Open Xcode",
  "Chưa có dự án Xcode": "No Xcode project yet",
  "Thư mục này chưa có dự án nào. Nhờ Synchro tạo một app mới cũng được.":
    "This folder has no project yet. You can also ask Synchro to make a new app.",
  "Máy chưa tải iOS cho máy giả lập. Bản tải nặng vài GB, tiến độ hiện trong Terminal.":
    "This Mac has no iOS for the simulator yet. It is a download of several GB; progress shows in the Terminal.",
  "Tải iOS": "Get iOS",
  "Xcode cũ hơn bản 16 nên lỗi được đọc từ nhật ký, có thể thiếu.":
    "Xcode is older than 16, so problems are read from the log and may be incomplete.",
  "Xem dự án Xcode": "View the Xcode project",
  // Câu lỗi từ tiến trình chính.
  "Máy này chưa có Xcode.": "This Mac doesn't have Xcode.",
  "Máy này chưa có Xcode. Người dùng cài Xcode từ App Store, mở một lần, rồi thử lại.":
    "This Mac doesn't have Xcode. Install it from the App Store, open it once, then try again.",
  "Xcode chưa sẵn sàng: người dùng cần mở Xcode một lần để đồng ý giấy phép và cài thành phần.":
    "Xcode isn't ready: open it once to accept the license and install its parts.",
  "Dự án này đang dựng dở. Đợi xong hoặc dừng trước đã.": "This project is already building. Wait or stop it first.",
  "Dự án chưa có scheme nào. Mở bằng Xcode một lần để Xcode tạo scheme.":
    "The project has no scheme. Open it in Xcode once so Xcode creates one.",
  "Dự án không còn trong thư mục.": "The project is no longer in the folder.",
  "Kết quả vừa đổi. Xem lại rồi thử lần nữa.": "The result just changed. Take another look and try again.",
  "Gói Swift chỉ chạy được trên máy Mac này: chọn máy Mac làm nơi chạy.":
    "A Swift package can only run on this Mac: choose this Mac as the destination.",
  "Gói này là thư viện, không có chương trình để chạy. Dùng Kiểm thử.":
    "This package is a library with nothing to run. Use Test instead.",
  "Scheme này không dựng ra app nào để chạy.": "This scheme doesn't build an app to run.",
  "App chạy đã quá một ngày, Synchro thôi theo dõi.": "The app has run for over a day; Synchro stopped watching it.",
  "Chưa có nơi nào để chạy dự án này.": "There is nowhere to run this project yet.",
  "Tệp quá lớn để xem ở đây.": "The file is too large to show here.",
};
const GO: Record<string, string> = { "Dựng": "Build", "Chạy": "Run", "Kiểm thử": "Test" };
export const XCODE_RULES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^(Dựng|Chạy|Kiểm thử) (.+) bằng Xcode\?$/, (m) => `${GO[m[1]]} ${m[2]} with Xcode?`],
  [/^Ổ đĩa chỉ còn ([\d.]+) GB trống, cần ít nhất 5 GB để dựng\.$/,
    (m) => `Only ${m[1]} GB free on the disk; building needs at least 5 GB.`],
  [/^App thoát với mã (-?\d+)\. Xem nhật ký\.$/, (m) => `The app quit with code ${m[1]}. See the log.`],
  [/^App dừng đột ngột \((SIG[A-Z]+)\)\. Xem nhật ký\.$/, (m) => `The app crashed (${m[1]}). See the log.`],
  ...SIM_RULES,
  [/^Không cài được app vào máy giả lập: (.*)$/s, (m) => `Couldn't install the app on the simulator: ${m[1]}`],
  [/^Xcode không đọc được dự án: (.*)$/s, (m) => `Xcode couldn't read the project: ${m[1]}`],
  [/^Xcode không đưa ra nơi chạy nào cho (.+): (.*)$/s, (m) => `Xcode offers no destination for ${m[1]}: ${m[2]}`],
  [/^Xcode không mở được tệp: (.*)$/s, (m) => `Xcode couldn't open the file: ${m[1]}`],
  [/^Không mở được Xcode: (.*)$/s, (m) => `Couldn't open Xcode: ${m[1]}`],
  [/^Đã dựng xong nhưng không tìm được app để chạy: (.*)$/s, (m) => `Built, but the app to run wasn't found: ${m[1]}`],
  [/^Gói có nhiều chương trình \((.+)\): chọn scheme cùng tên để chạy\.$/,
    (m) => `The package has several programs (${m[1]}): choose the scheme with that name to run.`],
];
