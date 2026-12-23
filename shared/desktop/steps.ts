// Tên việc của công cụ trên máy Mac bằng tiếng Anh. Nhãn gốc nằm ở từng công cụ (desktop/src/**: label), chỗ {tham số}
// được máy chủ điền giá trị thật. Ở đây chỉ dịch phần đứng trước tham số đầu tiên, đường dẫn và lệnh giữ nguyên.
// desktop/test/agent/labels.test.ts báo khi có công cụ thiếu tên tiếng Anh.
const HEAD_EN: Record<string, string> = {
  "Xem thư mục": "Viewing folder",
  "Đọc tệp": "Reading file",
  "Tìm tệp": "Searching files",
  "Ghi tệp": "Writing file",
  "Sửa tệp": "Editing file",
  "Đổi định dạng": "Converting",
  "Chạy lệnh": "Running command",
  "Đọc Terminal": "Reading the Terminal",
  "Gửi phím vào Terminal": "Sending keys to the Terminal",
  "Xem các tab Terminal": "Listing Terminal tabs",
  "Dừng chương trình trong Terminal": "Stopping the program in the Terminal",
  "Xem danh sách máy chủ SSH": "Listing your SSH servers",
  "Đổi tên, di chuyển tệp": "Renaming, moving files",
  "Chuyển vào Thùng rác": "Moving to the Trash",
  "Xem dự án Xcode": "Viewing the Xcode project",
  "Dựng bằng Xcode": "Building with Xcode",
  "Chạy bằng Xcode": "Running with Xcode",
  "Kiểm thử bằng Xcode": "Testing with Xcode",
  "Xem máy giả lập": "Listing simulators",
  "Bật máy giả lập": "Starting the simulator",
  "Mở app": "Opening app",
  "Xem màn hình máy giả lập": "Viewing the simulator screen",
  "Chạm màn hình máy giả lập": "Tapping the simulator screen",
  "Vuốt màn hình máy giả lập": "Swiping the simulator screen",
  "Gõ vào máy giả lập": "Typing in the simulator",
  "Bấm nút máy giả lập": "Pressing a simulator button",
  "Mở liên kết trên máy giả lập": "Opening a link in the simulator",
  "Đổi giao diện máy giả lập": "Changing the simulator's appearance",
  "Quay màn hình máy giả lập": "Recording the simulator screen",
  "Đọc nhật ký": "Reading the log of",
  "Mở trang xem trước": "Opening the preview page",
  "Xem trang": "Viewing the page",
  "Bấm trên trang": "Clicking on the page",
  "Gõ trên trang": "Typing on the page",
  "Cuộn trang": "Scrolling the page",
  "Thao tác máy tính:": "Using the computer:",
  "Giao diện ứng dụng:": "App interface:",
  "Ứng dụng:": "Apps:",
  "Bộ nhớ tạm:": "Clipboard:",
  "Thông báo:": "Notification:",
  "Chạy AppleScript với": "Running AppleScript with",
  "Tìm công cụ MCP:": "Finding MCP tools:",
  "Công cụ MCP:": "MCP tool:",
  "Ghi chú:": "Notes:",
  "Lịch:": "Calendar:",
  "Lời nhắc:": "Reminders:",
  "Mail:": "Mail:",
  "Ảnh:": "Photos:",
  "Nhạc:": "Music:",
  "Trình duyệt:": "Browser:",
  "Finder:": "Finder:",
  "Tìm bằng Spotlight:": "Searching with Spotlight:",
};
const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const LOW_EN = Object.fromEntries(Object.entries(HEAD_EN).map(([k, v]) => [low(k), v]));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Nhãn dài đứng trước: "Xem màn hình…" không bị hiểu là một nhãn ngắn hơn cùng đầu.
const any = (o: Record<string, string>) => Object.keys(o).sort((a, b) => b.length - a.length).map(esc).join("|");
const LABEL_RE = new RegExp(`^(${any(HEAD_EN)})(?= |$)([\\s\\S]*)$`);

/** Nhãn đứng một mình ("Đọc tệp a.ts") sang tiếng Anh; không phải nhãn của công cụ trên máy thì null. */
export function deskLabelEn(label: string): string | null {
  const m = LABEL_RE.exec(label);
  return m && `${HEAD_EN[m[1]]}${m[2]}`;
}

/** Dòng "Đang đọc tệp a.ts · Mac của Tùng" trong chat (server/chat/tools.ts → describe). */
export const DESK_STEP_RULE: [RegExp, (m: RegExpMatchArray) => string] = [
  new RegExp(`^Đang (${any(LOW_EN)})(?= )(.*) · ([^·]+)$`), (m) => `${LOW_EN[m[1]]}${m[2]} · ${m[3]}`];
