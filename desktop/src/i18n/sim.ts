// Chữ của thẻ "Thiết bị", máy giả lập và máy thật: khóa tiếng Việt, giá trị tiếng Anh. Gộp vào xcode.ts.
const TRUST = "On the device: Settings → General → VPN & Device Management, choose the developer account, then Trust.";
export const SIM_EN: Record<string, string> = {
  "Thiết bị": "Devices",
  "Máy": "Device",
  "Máy thật": "Real devices",
  "Khác": "Other",
  "Màn hình chính": "Home",
  "Xoay trái": "Rotate left",
  "Xoay phải": "Rotate right",
  "Giao diện sáng": "Light appearance",
  "Giao diện tối": "Dark appearance",
  "Mở liên kết": "Open a link",
  "Liên kết cần mở": "Link to open",
  "Chụp và vẽ": "Capture and mark up",
  "Quay màn hình": "Record the screen",
  "Dừng quay": "Stop recording",
  "Thêm": "More",
  "Tắt máy": "Shut down",
  "Bật máy": "Start",
  "Mở": "Open",
  "Vẽ lên chỗ cần sửa": "Mark what to fix",
  "Cần sửa gì ở đây?": "What should change here?",
  "Hoàn tác": "Undo",
  "Lưu ảnh": "Save image",
  "Gửi": "Send",
  "Gõ vào máy…": "Type on the device…",
  "Gõ rồi bấm Return": "Type, then press Return",
  "Mở trong Finder": "Show in Finder",
  "Cỡ chữ": "Text size",
  "Nhỏ": "Small",
  "Chuẩn": "Standard",
  "Lớn": "Large",
  "Rất lớn": "Very large",
  "Lớn nhất": "Largest",
  "Tương phản cao": "High contrast",
  "Khóa máy": "Lock",
  "Mở cửa sổ": "Open window",
  "Mở cửa sổ máy giả lập của Xcode": "Open Xcode's simulator window",
  "Màn hình {name}": "{name} screen",
  "Đang tắt…": "Shutting down…",
  "Đang bật máy, có thể mất một phút…": "Starting the device, this can take a minute…",
  "Đang lấy hình…": "Getting the picture…",
  "Đang tìm máy…": "Looking for devices…",
  "Đang chuẩn bị chạm…": "Getting touch ready…",
  "Chuẩn bị chạm lần đầu, khoảng một phút…": "First-time touch setup, about a minute…",
  "Máy đang tắt": "The device is off",
  "Bật lên để xem và chạm app ngay ở đây, không cần mở cửa sổ nào khác.":
    "Start it to see and touch the app right here, with no other window open.",
  "Chưa có máy giả lập": "No simulators yet",
  "Mở Xcode → Settings → Components để tải iOS, rồi quay lại đây.":
    "Open Xcode → Settings → Components to download iOS, then come back here.",
  "Sẵn sàng. App chạy ngay trên máy, màn hình xem trên máy đó.":
    "Ready. The app runs on the device itself; watch it on that screen.",
  "Chạy trên máy này": "Run on this device",
  "Scheme này chưa chạy được trên máy đó. Chọn scheme của app iPhone rồi thử lại.":
    "This scheme can't run on that device. Choose the iPhone app's scheme and try again.",
  "Cắm cáp và mở khóa máy, hoặc bật Wi-Fi chung mạng với máy Mac.":
    "Connect the cable and unlock the device, or join the same Wi-Fi as this Mac.",
  "Mở khóa máy và bấm Tin cậy máy tính này.": "Unlock the device and tap Trust This Computer.",
  "Trên máy: Cài đặt → Quyền riêng tư & Bảo mật → Chế độ nhà phát triển, bật lên rồi khởi động lại.":
    "On the device: Settings → Privacy & Security → Developer Mode, turn it on, then restart.",
  ["Mở dự án trong Xcode, chọn target, thẻ Signing & Capabilities, bật Automatically manage signing và chọn Team "
    + "(tài khoản Apple miễn phí cũng được)."]:
    "Open the project in Xcode, choose the target, Signing & Capabilities, turn on Automatically manage signing and "
    + "pick a Team (a free Apple account works).",
  "Chưa có hồ sơ ký cho máy này. Mở dự án trong Xcode, chọn đúng máy rồi bấm Run một lần để Xcode tự tạo.":
    "There is no signing profile for this device yet. Open the project in Xcode, choose the device and press Run once.",
  "Trên máy: Cài đặt → Cài đặt chung → VPN & Quản lý thiết bị, chọn tài khoản nhà phát triển rồi bấm Tin cậy.": TRUST,
  "Mở khóa màn hình máy rồi chạy lại.": "Unlock the device, then run again.",
  "Tài khoản Apple miễn phí chỉ cài được ba app cùng lúc: xóa bớt app thử trên máy.":
    "A free Apple account can install only three apps at a time: delete a test app from the device.",
  "Cần Xcode 15 trở lên để bấm và gõ vào máy giả lập.":
    "Touching and typing on a simulator needs Xcode 15 or later.",
  "Máy giả lập này không còn. Chọn máy khác.": "This simulator is gone. Choose another one.",
  "Máy giả lập chưa bật.": "The simulator is off.",
  "Máy giả lập không phản hồi.": "The simulator didn't respond.",
  "Trình điều khiển đã tắt.": "Touch control stopped.",
  "Máy giả lập không mở được phần điều khiển: quá thời gian chờ.":
    "The simulator couldn't start touch control in time.",
  "Ảnh chụp của máy giả lập bị hỏng.": "The simulator's screenshot is damaged.",
  "Chưa có ô nhập nào đang chọn trên máy giả lập. Chạm vào ô cần gõ trước.":
    "No text field is selected on the simulator. Tap the field first.",
  "Xcode không có lệnh khóa máy giả lập. Bấm nút khóa ở cửa sổ máy giả lập của Xcode.":
    "Xcode has no command to lock a simulator. Use the lock button in Xcode's simulator window.",
  "Liên kết không hợp lệ. Ví dụ: https://… hoặc tenapp://…":
    "That link isn't valid. For example: https://… or myapp://…",
  "Máy này đang được quay.": "This device is already being recorded.",
  "Không lưu được đoạn quay.": "Couldn't save the recording.",
  "Tệp này không còn.": "This file is gone.",
  "Đã dừng.": "Stopped.",
  "Máy giả lập": "Simulator",
  "Xem danh sách máy giả lập": "See the list of simulators",
};
const TAIL: [string, string][] = [
  ["Không bật được máy giả lập", "Couldn't start the simulator"],
  ["Không tắt được máy giả lập", "Couldn't shut down the simulator"],
  ["Không cài được app vào máy", "Couldn't install the app on the device"],
  ["Không đọc được danh sách máy giả lập", "Couldn't read the list of simulators"],
  ["Không đọc được danh sách app", "Couldn't read the list of apps"],
  ["Không chụp được màn hình", "Couldn't capture the screen"],
  ["Không quay được màn hình", "Couldn't record the screen"],
  ["Không mở được liên kết", "Couldn't open the link"],
  ["Không đổi được giao diện", "Couldn't change the appearance"],
  ["Không đọc được giao diện", "Couldn't read the appearance"],
  ["Không dựng được phần điều khiển máy giả lập", "Couldn't build touch control for the simulator"],
  ["Máy giả lập không mở được phần điều khiển", "The simulator couldn't start touch control"],
  ["Máy giả lập không làm được thao tác này", "The simulator couldn't do that"],
];
const DO: [RegExp, (d: string) => string][] = [
  [/^Bật máy giả lập (.*)\?$/, (d) => `Start the simulator ${d}?`],
  [/^Tắt máy giả lập (.*)\?$/, (d) => `Shut down the simulator ${d}?`],
  [/^Xem màn hình (.+)$/, (d) => `See the screen of ${d}`],
  [/^Chạm vào màn hình (.+)\?$/, (d) => `Tap the screen of ${d}?`],
  [/^Vuốt màn hình (.+)\?$/, (d) => `Swipe the screen of ${d}?`],
  [/^Gõ chữ vào (.+)\?$/, (d) => `Type on ${d}?`],
  [/^Bấm nút trên (.+)\?$/, (d) => `Press a button on ${d}?`],
  [/^Đổi giao diện của (.+)\?$/, (d) => `Change the appearance of ${d}?`],
  [/^Quay màn hình (.+)\?$/, (d) => `Record the screen of ${d}?`],
];
export const SIM_RULES: [RegExp, (m: RegExpMatchArray) => string][] = [
  ...DO.map(([re, f]): [RegExp, (m: RegExpMatchArray) => string] => [re, (m) => f(m[1])]),
  [/^Mở (.+) trên (.+)\?$/, (m) => `Open ${m[1]} on ${m[2]}?`],
  [/^Đọc nhật ký (.+) trên (.+)$/, (m) => `Read the log of ${m[1]} on ${m[2]}`],
  [/^Điểm (\(.+\)) nằm ngoài màn hình (.+)\.$/, (m) => `Point ${m[1]} is outside the ${m[2]} screen.`],
  [/^Không đọc được cỡ màn hình của (.+)\.$/, (m) => `Couldn't read the screen size of ${m[1]}.`],
  ...TAIL.map(([vi, en]): [RegExp, (m: RegExpMatchArray) => string] =>
    [new RegExp(`^${vi}: (.*)$`, "s"), (m) => `${en}: ${m[1]}`]),
];
