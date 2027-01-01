// Bộ icon của Synchro: Phosphor Regular (MIT, @phosphor-icons/core) — outline, lưới 256; ui/phicon.tsx viền thêm theo cỡ cho nét dày bằng
// 1,1 lần thân chữ đứng cạnh. Chọn hình tròn trịa, đầy khung (ngang bằng dọc), tránh hình hẹp hay có chi tiết li ti: người dùng nhìn chúng ở
// cỡ 16–20. Cùng nghĩa thì cùng hình. Script này đọc SVG của các icon Synchro dùng và ghi ui/phosphor-data.ts (các phần tử SVG gốc, giữ nguyên toạ độ) để vẽ icon tĩnh sắc nét; icon cần biến hình được morphicons đọc từ
// cùng dữ liệu (ui/morph.tsx). Thêm / đổi icon: sửa NAMES rồi chạy lại: node tools/phosphor-icons.mjs
import fs from "node:fs";

// Tên trong app (I.Search…) → tên Phosphor. Thêm cả icon đích của các chuyển động biến hình (thanh bên…). Một hình
// cho một nghĩa, một tên cho một hình: nét ngoài, đầu nét tròn; ở cỡ 18 tránh hình nhiều chi tiết (tia, lỗ, nhiều
// đầu người, ghim, bản đồ). Cỡ: 20 ở thanh điều hướng, 18 trong menu, 16 cạnh chữ và trên nút,
// 14 trên chip.
export const NAMES = {
  Plus: "plus", Minus: "minus", Merge: "git-merge", Calendar: "calendar-blank", Panel: "sidebar-simple",
  Layers: "stack", Shapes: "shapes", Scroll: "scroll", Connectors: "plug", Plugins: "puzzle-piece", Code: "code",
  Brief: "briefcase", Pencil: "pencil-simple", Grad: "graduation-cap", Bulb: "lightbulb",
  Mic: "microphone", Wave: "waveform", Chevron: "caret-down", ChevronR: "caret-right", Check: "check", X: "x",
  Search: "magnifying-glass", Sliders: "sliders-horizontal", Grid: "squares-four", Connect: "link-simple",
  Ghost: "ghost", Clip: "paperclip", Camera: "camera", Globe: "globe-simple", History: "clock-counter-clockwise",
  Palette: "palette", Package: "package", Wrench: "wrench", Gear: "gear-six", User: "user-circle", Shield: "shield",
  Lock: "lock-simple", Admin: "users-three", Moon: "moon", Sun: "sun", Monitor: "monitor",
  Copy: "copy", Speaker: "speaker-high", ThumbUp: "thumbs-up", ThumbDown: "thumbs-down", Retry: "arrow-clockwise",
  Stop: "stop", Arrow: "arrow-up", Sort: "arrows-down-up", List: "list-bullets", Brain: "brain", Clock: "clock",
  Pin: "push-pin", PinOff: "push-pin-slash", Folder: "folder-simple", Trash: "trash", Help: "question", Out: "sign-out",
  AppsPlus: "storefront", InfoCircle: "info", Alert: "warning-circle", Enter: "arrow-elbow-down-left", Image: "image-square",
  Eye: "eye", Download: "download-simple", Terminal: "terminal-window", Dots: "dots-three-vertical",
  Branch: "git-branch", External: "arrow-square-out", Back: "arrow-left", File: "file", GitHub: "github-logo",
  Inbox: "tray", Pointer: "cursor", Compare: "columns", Rocket: "rocket", Users: "users", FileUp: "file-arrow-up",
  Sparkles: "magic-wand", Library: "book-bookmark", Expand: "arrows-out-simple", Collapse: "arrows-in-simple",
  Speech: "user-sound", Play: "play", Pause: "pause", Upload: "upload-simple", Heart: "heart", Bars: "equalizer",
  Chat2: "chat-circle", Key: "key", Gauge: "gauge", Sparkle: "sparkle", Pulse: "pulse", Swap: "arrows-left-right",
  Subtitle: "subtitles", Book: "book-open", VoicePlus: "user-plus", Film: "video-camera", ShieldCheck: "shield-check",
  SetAccount: "user-circle", SetPrivacy: "lock-simple", SetCapabilities: "toolbox", Keyboard: "keyboard",
  // Hộp duyệt thao tác và ô nhập nhanh của Synchro Desktop (desktop/ui): ghi tệp, thông báo, gửi đi.
  NotePencil: "note-pencil", Bell: "bell", ArrowUpRight: "arrow-up-right",
  // Đích của chuyển động biến hình khi rê chuột ở thanh bên.
  FolderOpen: "folder-open", Cube: "cube",
  // Thêm cho tiện ích Chrome / chỗ khác.
  ArrowRight: "arrow-right", AppWindow: "browser", Archive: "archive", TextIn: "text-align-left", FileText: "file-text",
  Flow: "flow-arrow", FileDoc: "file-text", CheckCircle: "check-circle", CircleDashed: "circle-dashed",
  // Autopilot ở thanh bên: máy bay tự bay, nhẹ hơn tên lửa (tên lửa đã là icon của đề xuất "việc cần làm").
  Autopilot: "airplane-tilt",
  // Giao diện "Instrument": lối tắt ở trang chủ, sân khấu Artifacts, tab của trang dự án.
  Slides: "presentation", PenNib: "pen-nib", Article: "article", ChevronL: "caret-left",
  // Chọn hàng loạt: nút vào chế độ chọn, các thao tác trên thanh hàng loạt.
  ListChecks: "list-checks", Power: "power", Restore: "arrow-counter-clockwise", FolderPlus: "folder-simple-plus",
  // Thẻ (tag) của đoạn chat; nút Sửa tham số trên thẻ duyệt công cụ.
  Tag: "tag", BracesCode: "brackets-curly",
  // Mục Dịch vụ tài chính và Ẩm thực của Kho kỹ năng (shared/plugindir.ts); nút Chia sẻ thu gọn trên điện thoại.
  Card: "credit-card", Coffee: "coffee", Share: "export",
  // Khung của máy Mac trên thanh công cụ (ui/workbar.tsx): hình khác Terminal / Tệp của workspace trên đám mây (Code).
  MacTerminal: "terminal", MacFolder: "folder-user",
  // Trang chủ Speech ở bảng bên (đích biến hình của Grid, như thẻ Trang chủ trong trang Speech); lệnh gạch chéo.
  Home: "house-simple", Slash: "slash-key", Cloud: "cloud",
  // Trang đăng nhập, đặt lại mật khẩu, xác minh email.
  Mail: "envelope-simple", EyeOff: "eye-slash", Smile: "smiley", Laptop: "laptop",
  // Khung máy giả lập của Synchro Desktop: xoay máy, chọn máy, quay màn hình.
  Rotate: "device-rotate", Phone: "device-mobile", Tablet: "device-tablet", Record: "record",
};

// Hình Phosphor không có: vẽ cùng kiểu (đường viền dày 16 đơn vị trên lưới 256, đầu tròn) để đứng cạnh các icon khác.
// slash-key: phím có dấu "/" (lệnh gạch chéo); khung lấy đúng hình "square" của Phosphor.
const CUSTOM = {
  "slash-key": [["path", { d: "M208,32H48A16,16,0,0,0,32,48V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V48"
    + "A16,16,0,0,0,208,32Zm0,176H48V48H208V208ZM157.37,79.12l-44,104a8,8,0,0,1-14.74-6.24l44-104"
    + "a8,8,0,0,1,14.74,6.24Z" }]],
};

// Icon chỉ dùng theo tên Phosphor (công cụ Speech: ui/speech/tabs.ts).
export const EXTRA = [
  "text-aa", "chats-circle", "headset", "waveform", "text-align-left", "magic-wand", "sparkle",
  "user-sound", "users", "speaker-simple-high", "funnel-simple", "translate",
  "book-open", "music-notes", "vinyl-record", "book-bookmark", "browser",
  // Bàn nghe của Speech: lặp, mở rộng trình phát, menu của bản nghe; quay về một giọng; video.
  "repeat", "caret-up", "dots-three", "user", "film-strip", "phone", "phone-x", "microphone-slash",
];

const DIR = "node_modules/@phosphor-icons/core/assets/regular";
const TAGS = new Set(["path", "circle", "rect", "line", "polyline", "polygon", "ellipse"]);
const data = {};
// Các phần tử SVG của một icon Phosphor Regular (bỏ khung bao trong suốt, bỏ fill để tô bằng currentColor).
function read(ph) {
  if (CUSTOM[ph]) return CUSTOM[ph];
  const svg = fs.readFileSync(`${DIR}/${ph}.svg`, "utf8");
  const els = [];
  for (const m of svg.matchAll(/<(path|circle|rect|line|polyline|polygon|ellipse)\b([^>]*?)\/?>/g)) {
    if (!TAGS.has(m[1])) continue;
    const attrs = {};
    for (const a of m[2].matchAll(/([a-zA-Z-:]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    if (attrs.fill === "none" && !attrs.stroke) continue; // khung bao trong suốt
    delete attrs.fill;
    els.push([m[1], attrs]);
  }
  if (!els.length) throw new Error(`Không đọc được ${ph}`);
  return els;
}
for (const ph of [...Object.values(NAMES), ...EXTRA]) data[ph] ??= read(ph);
const out = `// Sinh bởi tools/phosphor-icons.mjs từ @phosphor-icons/core (Phosphor Regular, MIT) — đừng sửa tay.
// NAMES: tên icon trong app → tên Phosphor; PH: các phần tử SVG gốc (lưới 256, tô bằng currentColor).
export const NAMES = ${JSON.stringify(NAMES)} as const;
export type IconName = keyof typeof NAMES;
export const PH: Record<string, [string, Record<string, string>][]> = ${JSON.stringify(data)};
`;
fs.writeFileSync("ui/phosphor-data.ts", out);

// Tiện ích Chrome (cửa sổ extension/popup.js, dải điều khiển trong trang extension/overlay.js): cùng bộ icon, chỉ những icon nó dùng.
export const EXT = { arrow: "arrow-right", open: "arrow-square-out", leave: "sign-out", tab: "browser", tabs: "browsers", group: "folder-simple", alert: "warning-circle",
  globe: "globe-simple", link: "link-simple", pause: "pause", play: "play", stop: "stop", check: "check",
  // Hai mục kết nối: Web (globe) và Desktop (monitor); Autopilot chỉ hiện khi đang làm.
  monitor: "monitor", autopilot: NAMES.Autopilot ?? "robot" };
const ext = Object.fromEntries(Object.entries(EXT).map(([k, ph]) => [k, data[ph] ?? read(ph)]));
fs.writeFileSync("extension/phosphor.js", `// Sinh bởi tools/phosphor-icons.mjs từ @phosphor-icons/core (Phosphor Regular, MIT) — đừng sửa tay.\n// Icon của cửa sổ tiện ích: các phần tử SVG gốc trên lưới 256 (tô bằng currentColor, viền thêm ở popup.css, overlay.js).\nexport const PH = ${JSON.stringify(ext)};\n`);
console.log(`Đã ghi ${Object.keys(data).length} icon Phosphor Regular vào ui/phosphor-data.ts (${(out.length / 1024).toFixed(0)} KB)`);
