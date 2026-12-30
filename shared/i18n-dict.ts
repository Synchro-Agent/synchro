import { SPEECH_RULES_EN, SPEECH_VI2EN } from "./speech/i18n";
import { FOLLOW_RULES_EN, FOLLOW_VI2EN } from "./speech/i18n-follow";
import { DIRECTORY } from "./connectordir";
import { UX_RULES_EN, UX_VI2EN } from "./i18n-ux";
import { OPS_RULES_EN, OPS_VI2EN } from "./i18n-ops";
import { DESIGN_VI2EN } from "./i18n-design";
import { MODELS_RULES_EN, MODELS_VI2EN } from "./i18n-models";
import { EXT_VI2EN } from "./i18n-ext";
import { AUTH_VI2EN } from "./i18n-auth";
import { FX_VI2EN } from "./i18n-features";
import { ORCH_RULES_EN, ORCH_VI2EN } from "./i18n-orchestra";
import { BUG_RULES_EN, BUG_VI2EN } from "./i18n-bugreport";
import { CODESPACE_RULES_EN, CODESPACE_SAME, CODESPACE_VI2EN } from "./i18n-codespace";
import { ERR_RULES_EN, ERR_VI2EN } from "./i18n-chaterr";
import { PLANLOGIN_RULES_EN, PLANLOGIN_VI2EN } from "./i18n-planlogin";
import { WORK_VI2EN } from "./i18n-work";
import { CONN_RULES_EN, CONN_VI2EN } from "./i18n-connect";
import { CX_VI2EN, cxActEn } from "./cxactions";
export { cxActEn };
import { DESK_VI2EN } from "./i18n-desktop";
import { DESKB_RULES_EN, DESKB_VI2EN } from "./i18n-desktop-bridge";
/** Thời gian chờ "2 giờ 5 phút" / "45 phút" / "3 ngày" (limitmsg.ts waitVi) sang tiếng Anh. */
const limitDurEn = (s: string) => s.replace(/(\d+) ngày/, (_, n: string) => `${n} ${n === "1" ? "day" : "days"}`).replace(/(\d+) giờ/, "$1 h").replace(/(\d+) phút/, "$1 min");
// Từ điển tiếng Anh: chuỗi gốc tiếng Việt → tiếng Anh. Chiều ngược lại (chuỗi gốc tiếng Anh → tiếng Việt) nằm ở i18n-vi.ts: trình duyệt chỉ tải từ điển của ngôn ngữ đang dùng (i18n.tsx).
export const VI2EN: Record<string, string> = {
  "Hiện thêm": "Show",
  "Quyền": "Access",
  "Trình duyệt đang chặn nhận dạng giọng nói": "The browser is blocking speech recognition",
  "Không tìm thấy micro trên máy này": "No microphone was found on this device",
  "Nhận dạng giọng nói của trình duyệt cần kết nối mạng": "The browser's speech recognition needs a network connection",
  "Trình duyệt chưa nhận dạng được ngôn ngữ này": "The browser can't recognize this language yet",
  "Không mở được nhận dạng giọng nói, hãy thử lại": "Couldn't start speech recognition. Please try again",
  "Câu trả lời này chỉ có sản phẩm, không có chữ để đọc": "This answer only contains a product, so there is no text to read",
  "Trình duyệt chưa đọc được đoạn này. Hãy kiểm tra giọng đọc của máy": "The browser couldn't read this aloud. Check the voices on your device",
  "Xóa phiên code?": "Delete code session?",
  "Phiên code và lịch sử của nó sẽ bị xóa, kể cả trên máy chủ nếu đang bật đồng bộ. Không hoàn tác được.": "The code session and its history will be deleted, including on the server if syncing is on. This can't be undone.",
  "mục ngữ cảnh?": "context items?",
  "Synchro sẽ không dùng nội dung này trong dự án nữa. Không hoàn tác được.": "Synchro will no longer use this content in the project. This can't be undone.",
  "Dự án đã đầy dung lượng ngữ cảnh. Hãy xóa bớt tệp hoặc tạo dự án mới": "This project's context is full. Delete some files or create a new project",
  "không được thêm: dự án đã đầy dung lượng ngữ cảnh": "was not added: this project's context is full",
  "Tệp và văn bản trong dự án được dùng làm ngữ cảnh cho mọi đoạn chat. Mỗi dự án chứa tối đa 2 triệu ký tự.": "Files and text in the project are used as context for every chat. Each project holds up to 2 million characters.",
  "Việc tự động có đề xuất cần bạn duyệt.": "A scheduled task has a proposal for you to review.",
  "Đã có kết quả trong Autopilot.": "A result is ready in Autopilot.",
  "Ảnh dựng nền đã xong và đã thay vào artifact.": "The background image is ready and is now in the artifact.",
  "Không dựng được ảnh nền; artifact vẫn giữ khung giữ chỗ.": "The background image couldn't be made, so the artifact keeps the placeholder.",
  "Không dựng được ảnh này; artifact vẫn giữ khung giữ chỗ.": "This image couldn't be made, so the artifact keeps the placeholder.",
  "Ảnh đang được dựng, sẽ tự hiện khi xong": "The image is still being made and will appear when it's ready",
  "Xem kết quả cũ hơn": "Show older results",
  "Trình duyệt chưa đọc được bằng giọng nói. Câu trả lời đầy đủ có trong khung chat": "The browser can't read aloud. The full answer is in the chat",
  "Ngôn ngữ trình duyệt dùng để nghe bạn nói": "The language your browser listens for",
  "Kết quả này đã quá cũ nên không còn lưu.": "This result is too old and is no longer stored.",
  "Kết quả đã quá cũ, không còn lưu": "Result too old, no longer stored",
  "Lần chạy này không hoàn thành nhưng không ghi lại lý do. Hãy chạy lại.": "This run didn't finish and no reason was recorded. Run it again.",
  "Không tải được Bộ não.": "Couldn't load the Brain.",
  "Không tải được": "Couldn't load",
  "Xem tất cả": "Show all",
  "(bản trên thiết bị này)": "(copy from this device)",
  "Đoạn chat đang tải từ máy chủ, hãy thử lại sau giây lát": "This chat is loading from the server. Try again in a moment.",
  "Trình duyệt đã hết chỗ và máy chủ chưa nhận được bản mới nhất của": "Your browser is out of storage and the server has not received the latest version of",
  "mục. Đừng đóng trang trước khi xuất dữ liệu.": "items. Don't close this page before exporting your data.",
  "Xuất dữ liệu": "Export data",
  "Đang tải đoạn chat từ máy chủ…": "Loading this chat from the server…",
  "Đang mở đoạn chat…": "Opening this chat…",
  "Đang mở đoạn chat, hãy thử lại sau giây lát": "This chat is still opening. Try again in a moment.",
  "Đoạn chat sẽ bị xóa khỏi mọi thiết bị, cùng với lịch sử phiên của model, ghi chú trong Bộ não, liên kết chia sẻ, và tệp chỉ đoạn chat này dùng. Bản đã có trong sao lưu của máy chủ mất đi theo vòng xoay, tối đa khoảng 5 tuần. Không hoàn tác được.": "The chat will be deleted from every device, along with the model's session history, its Brain notes, its share link and files only this chat uses. Copies already in server backups disappear as they rotate, within about 5 weeks. This can't be undone.",
  "Sẽ bị xóa khỏi mọi thiết bị, cùng với ghi chú trong Bộ não và liên kết chia sẻ. Không hoàn tác được.":
    "They will be deleted from all your devices, along with their Brain notes and share links. This can't be undone.",
  "Các đoạn chat đã chọn sẽ bị xóa khỏi mọi thiết bị, cùng với ghi chú trong Bộ não và liên kết chia sẻ. Không hoàn tác được.": "The selected chats will be deleted from all your devices, along with their notes in the Brain and any share links. This can't be undone.",
  "Bạn đang chia sẻ quá nhiều đoạn chat. Hãy dừng bớt trong Cài đặt → Quyền riêng tư.": "You are sharing too many chats. Stop some in Settings → Privacy.",
  "Liên kết chia sẻ": "Share link",
  "Đoạn chat ẩn danh không chia sẻ được.": "Incognito chats can't be shared.",
  "Bất kỳ ai có liên kết đều xem được bản chụp này, không cần đăng nhập. Tin nhắn sau thời điểm chụp không tự thêm vào.": "Anyone with the link can view this snapshot without signing in. Messages after the snapshot are not added automatically.",
  "Bản chụp lúc": "Snapshot taken",
  "Đoạn chat này đang riêng tư. Tạo liên kết sẽ lưu một bản chụp trên máy chủ: chữ và artifact bản mới nhất. Tệp đính kèm, công cụ đã dùng và thông tin tài khoản của bạn không đi kèm.": "This chat is private. Creating a link stores a snapshot on the server: the text and the latest version of each artifact. Attachments, tools used and your account details are not included.",
  "Dừng chia sẻ": "Stop sharing",
  "Cập nhật bản chụp": "Update snapshot",
  "Tạo liên kết": "Create link",
  "Đã tạo liên kết và sao chép": "Link created and copied",
  "Đã tạo liên kết": "Link created",
  "Đã cập nhật bản chia sẻ": "Shared copy updated",
  "Không sao chép được, hãy chép tay": "Couldn't copy. Please copy it by hand.",
  "Dừng chia sẻ?": "Stop sharing?",
  "Liên kết sẽ hết hiệu lực ngay và bản chụp trên máy chủ bị xóa.": "The link stops working right away and the snapshot on the server is deleted.",
  "{n} quy tắc định dạng có điều kiện chưa hiện được trong bản xem trước; tệp vẫn đủ, mở bằng Excel để thấy.": "{n} conditional formatting rule(s) can't be shown in this preview. The file still has them; open it in Excel to see them.",
  "Chưa giao được: vượt giới hạn dung lượng hoặc số tệp": "Not delivered: over the size or file count limit",
  "Phần này tự chuyển sang một trang khác nên Synchro đã dừng hiển thị.": "This part tried to move to another page, so Synchro stopped showing it.",
  "Bản chia sẻ chỉ đọc": "Read-only shared copy",
  "Người dùng": "User",
  "Phiên bản cũ của": "Older version of",
  "bản mới nhất ở phía dưới.": "the latest version is further down.",
  "tệp đính kèm": "attached files",
  "tệp đã tạo": "generated files",
  "không có trong bản chia sẻ.": "not included in this shared copy.",
  "Nội dung do người chia sẻ chọn đăng và có thể chứa lỗi của AI.": "Shared by the person who chose to publish it. It may contain AI mistakes.",
  "Đoạn chat không hợp lệ.": "Invalid chat.",
  "Đoạn chat chưa có nội dung để chia sẻ.": "This chat has nothing to share yet.",
  "Đoạn chat quá lớn để chia sẻ.": "This chat is too large to share.",
  "Các bản chia sẻ đã dùng hết dung lượng. Hãy dừng bớt trong Cài đặt → Quyền riêng tư.": "Shared copies have used all their storage. Stop some in Settings → Privacy.",
  "Synchro: chat với mọi model AI, viết code, giọng nói và tự động hoá công việc, tất cả đồng bộ một nhịp.": "Synchro: chat with any AI model, write code, use your voice and automate your work, all in sync.",
  "Chat với mọi model AI, viết code, giọng nói và tự động hoá công việc, tất cả đồng bộ một nhịp.": "Chat with any AI model, write code, use your voice and automate your work, all in sync.",
  "Đặt tên tự động": "Name automatically", "Chưa đặt được tên tự động. Thử lại sau.": "Couldn't name the chat automatically. Try again later.",
  // Khung xem trước tệp (ui/officeview.ts)
  "Không tải được thư viện xem tệp. Kiểm tra kết nối mạng.": "Couldn't load the file viewer library. Check your connection.", "Không đọc được tệp: {n}": "Couldn't read the file: {n}", "Không đọc được tệp Word: {n}": "Couldn't read the Word file: {n}", "Không đọc được tệp PDF: {n}": "Couldn't read the PDF file: {n}", "Không đọc được tệp PowerPoint: {n}": "Couldn't read the PowerPoint file: {n}",
  "Tệp này lớn ({n} MB), mở xem trước có thể làm trình duyệt chậm vài chục giây. Tải tệp về để mở bằng Excel sẽ nhanh hơn.": "This file is large ({n} MB). Previewing it may slow your browser for tens of seconds. Downloading it and opening it in Excel will be faster.", "Vẫn mở xem trước": "Preview anyway",
  "Đang hiện {n} / {m} trang đầu. Tải tệp về để xem đủ.": "Showing the first {n} of {m} pages. Download the file to see them all.", "Trang tính này trống.": "This sheet is empty.", "Công thức chưa có giá trị tính sẵn; mở bằng Excel sẽ tự tính.": "This formula has no stored value; Excel will calculate it when you open the file.",
  "Đang hiện {n} / {m} dòng đầu của trang tính này. Tải tệp về để xem đủ.": "Showing the first {n} of {m} rows of this sheet. Download the file to see them all.", "Đang hiện {n} / {m} cột đầu.": "Showing the first {n} of {m} columns.", "{n} ô công thức chưa có giá trị tính sẵn nên hiện công thức; mở bằng Excel sẽ tự tính.": "{n} formula cells have no stored value, so the formula is shown; Excel will calculate them when you open the file.",
  "Công thức trong tệp chưa được tính (đang hiện 0); mở bằng Excel sẽ tự tính.": "The formulas in this file haven't been calculated (showing 0); Excel will calculate them when you open the file.", "Biểu đồ": "Chart", "Biểu đồ / đối tượng": "Chart / object", "thiếu presentation.xml": "presentation.xml is missing", "Tài liệu dài: đang hiện {n} khối đầu. Tải tệp về để xem đủ.": "Long document: showing the first {n} blocks. Download the file to see it all.",
  "Tài liệu quá lớn để xuất Word.": "This document is too large to export to Word.", "Thiếu nội dung tài liệu.": "The document content is missing.",
  // Synchro Code: workspace, agent, GitHub
  "Phiên code mới": "New code session",
  "Phiên mới": "New session",
  "Luật dự án": "Project rules",
  // Giao diện riêng của Synchro: trang dự án, hộp tạo dự án
  "Mục ghi nhớ": "Memories", "Cập nhật gần nhất": "Last updated",
  "Tên dự án": "Project name", "Tên ngắn để tìm lại dự án ở thanh bên và trang Dự án.": "A short name to find the project in the sidebar and on the Projects page.",
  "Ví dụ: Ra mắt Synchro bản di động": "e.g. Launch Synchro on mobile", "Mục tiêu và bối cảnh": "Goal and context",
  "Synchro đọc phần này trước mỗi đoạn chat trong dự án.": "Synchro reads this before every chat in the project.",
  "Dự án nhằm đạt điều gì, cho ai, đang ở giai đoạn nào…": "What the project is for, who it serves, what stage it is at…",
  "Xuất cuộc trò chuyện (.md)": "Export conversation (.md)",
  "Trình duyệt": "Browser",
  "File": "Files",
  "Đóng khung": "Close pane",
  "Terminal mới": "New terminal",
  "Kết nối lại": "Reconnect",
  "Đang bật workspace…": "Starting workspace…",
  "Đang bật trình duyệt của workspace…": "Starting the workspace browser…",
  "Đã ngắt kết nối trình duyệt.": "Browser disconnected.",
  "File nhị phân": "Binary file",
  "Không hiển thị được dạng văn bản.": "Cannot be shown as text.",
  "Lọc file": "Filter files",
  "Thư mục trống. Kết nối repo GitHub hoặc nhờ agent tạo file.": "Empty folder. Connect a GitHub repo or ask the agent to create files.",
  "Phiên làm việc": "Session",
  "Môi trường": "Environment",
  "Thay đổi": "Changes",
  "Workspace Linux": "Linux workspace",
  "đang chạy": "running",
  "đang tắt": "stopped",
  "Dừng workspace": "Stop workspace",
  "Đang kiểm tra…": "Checking…",
  "Chưa có workspace cho phiên này.": "No workspace for this session yet.",
  "Thư mục chưa dùng git.": "This folder is not a git repo.",
  "Khởi tạo git": "Initialize git",
  "Không có thay đổi chưa commit.": "No uncommitted changes.",
  "Nội dung commit": "Commit message",
  "Nhánh mới": "New branch",
  "Workspace đang tắt. Thay đổi sẽ hiện khi nó chạy.": "The workspace is off. Changes show up when it runs.", "Chưa đọc được trạng thái git.": "Couldn't read the git status.",
  "Tạo PR": "Create PR", "Tạo nhánh": "Create branch", "Xem ảnh": "Image viewer", "Ảnh đang xem": "Image being viewed",
  "Đang viết câu trả lời": "Writing the reply",
  "Thêm thông tin cho việc đang làm…": "Add details to the task in progress…",
  "Thêm thông tin cho việc đang làm": "Add details to the task in progress",
  "Thêm vào việc": "Add to task",
  "Việc này vừa chạy xong nên tin chưa được thêm. Hãy mở đoạn chat để hỏi tiếp.":
    "This task just finished, so your message wasn't added. Open the chat to follow up.",
  "Đã nhận tin nhắn thêm, model đọc ngay khi công cụ đang chạy xong":
    "Follow-up received; the model reads it as soon as the running tool finishes",
  "Một lời gọi công cụ quá dài bị cắt, Synchro nhắc model chia nhỏ":
    "A tool call was too long and got cut off; Synchro asked the model to split it up",
  "Đang sửa lại bản sửa artifact cho khớp": "Reworking the artifact edit so it fits",
  "Đã xong mọi việc": "All tasks done",
  "Đang làm…": "Working…",
  "Dán log lỗi / stack trace": "Paste error log / stack trace",
  "Đính kèm": "Attach",
  "Repo GitHub": "GitHub repo",
  "Clone repo vào workspace của phiên này để agent đọc, sửa, chạy và kiểm tra code.": "Clone a repo into this session's workspace so the agent can read, edit, run and test the code.",
  "Kết nối GitHub": "Connect GitHub",
  "Đang chờ GitHub…": "Waiting for GitHub…",
  "Kết nối tài khoản GitHub để clone repo riêng tư và push code.": "Connect your GitHub account to clone private repos and push code.",
  "Máy chủ chưa bật đăng nhập GitHub nên chỉ clone được repo công khai.": "GitHub sign-in isn't enabled on the server, so only public repos can be cloned.",
  "Ngắt kết nối": "Disconnect",
  "Tìm repo của bạn": "Search your repos",
  "Đang tải danh sách repo…": "Loading repos…",
  "Không có repo nào.": "No repos.",
  "Đang clone…": "Cloning…",
  "Mở trên GitHub": "Open on GitHub",
  "Mỗi phiên gắn với một repo. Muốn làm repo khác, hãy tạo phiên mới.": "Each session is tied to one repo. Start a new session to work on another repo.",
  "Ngữ cảnh phiên chat": "Session context",
  "Chạy lệnh": "Run command",
  "Đẩy code lên GitHub": "Push code to GitHub",
  "Trang đang mở": "Open page",
  "Gõ vào trang": "Type into the page",
  "Mở pull request trên GitHub": "Open a pull request on GitHub",
  "Quy tắc hàng đầu": "Top rule",
  "Đọc": "Read",
  "Tạo / ghi": "Write",
  "Sửa": "Edit",
  "Liệt kê file": "List files",
  "Tìm": "Search",
  "Mở trang": "Open page",
  "Đọc trang": "Read page",
  "Chụp màn hình": "Screenshot",
  "Gõ": "Type",
  "Nhấn phím": "Press key",
  "Cuộn trang": "Scroll",
  "Xem console": "Read console",
  "Mở khung": "Open pane",
  "Đang chạy lệnh…": "Running a command…",
  "Đang ghi file…": "Writing a file…",
  "Đang sửa file…": "Editing a file…",
  "Đang mở trang…": "Opening page…",
  "Đang chụp màn hình…": "Taking a screenshot…",
  "Chọn tệp và chuyển thành markdown": "Choose a file and convert to markdown",
  "Không tải được ảnh. Tệp có thể đã hết hạn (tự xóa sau 30 ngày).": "Couldn't load the image. The file may have expired (files are removed after 30 days).",
  // Đổi phong cách artifact (tên phong cách của bộ thiết kế, shared/designpresets.ts)
  "Đổi phong cách": "Change style", "Phong cách": "Style", "Đang dùng": "Current", "Giữ phong cách này": "Keep this style", "Bỏ": "Discard",
  "Đã đổi phong cách sang": "Style changed to",
  "Lưới Thụy Sĩ": "Swiss grid", "Công nghệ đêm": "Midnight tech", "Bento mềm": "Soft bento", "Tạp chí": "Editorial", "Điều hành": "Executive",
  "Tân thô mộc": "Neo-brutalist", "Kính cực quang": "Aurora glass", "Bảng số": "Data terminal",
  "Xem trước": "Preview", "Tải về": "Download", "Sao chép nội dung": "Copy content", "Lỗi": "Error",
  "Tệp này không có nội dung văn bản để sao chép": "This file has no text content to copy", "Đã sao chép nội dung": "Content copied",
  "Hãy xem các tệp đính kèm.": "Please look at the attached files.",
  "Không chuyển được tệp": "Could not convert the file",
  "Hỗ trợ PDF, Word, Excel, PowerPoint, HTML, CSV, JSON, ảnh, âm thanh, EPUB, ZIP… (MarkItDown)": "Supports PDF, Word, Excel, PowerPoint, HTML, CSV, JSON, images, audio, EPUB, ZIP… (MarkItDown)",
  "Không lấy được nội dung tệp": "Could not get the file content",
  "Hướng dẫn sử dụng Levitate": "Levitate user guide",
  "Bắt đầu nhanh": "Quick start",
  "Chế độ làm việc": "Work modes",
  "Bôi chọn văn bản": "Text selection",
  "Bảo mật & tiện ích": "Security & utilities",
  "Luật dự án & ngữ cảnh": "Project rules & context",
  "Code block & xem trước": "Code blocks & preview",
  "Gửi tin nhắn": "Send message",
  "Vẽ sơ đồ": "Render diagram",
  "Kiểm tra gói": "Check packages",
  "Chấp nhận": "Accept",
  "Lệnh nhanh": "Command palette",
  "Báo lỗi dòng này": "Report error on this line",
  "Giải thích": "Explain",
  "Viết lại (Inline Edit)": "Rewrite (Inline Edit)",
  "Chạy trên sandbox server": "Run on sandbox server",
  "Đang tải Monaco…": "Loading Monaco…",
  "Đang chạy…": "Running…",
  "Đang tải tài liệu…": "Loading docs…",
  "Bung đoạn code bị ẩn": "Expand hidden code",
  "Đọc văn bản": "Text to Speech", "Chép lời": "Speech to Text", "Giọng nói": "Voices", "Âm thanh": "Audio", "Lồng tiếng & Studio": "Dubbing & Studio",
  "Mới": "New", "Dự án": "Projects", "Tùy chỉnh": "Customize", "Đoạn chat và tác vụ": "Chats and tasks", "Chưa có đoạn chat nào": "No chats yet",
  "Gói Free ·": "Free plan ·", "Nâng cấp": "Upgrade", "Đoạn chat": "Chat", "Trung bình": "Medium", "Thấp": "Low", "Cao": "High", "Cao hơn": "Extra high", "Tối đa": "Max",
  "Viết": "Write", "Học tập": "Learn", "Lập trình": "Code", "Cuộc sống": "Life stuff", "Lựa chọn của Synchro": "Synchro's choice",
  "Đóng thanh bên": "Close sidebar", "Mở thanh bên": "Open sidebar", "Dự án mới": "New project", "Tìm kiếm": "Search", "Ẩn danh": "Incognito",
  "Hôm nay tôi có thể giúp gì cho bạn?": "How can I help you today?", "Thêm": "Add", "Nhập bằng giọng nói": "Dictate", "Chọn micro": "Choose microphone", "Chế độ giọng nói": "Voice mode",
  "Chưa có dự án nào": "No projects yet", "Dự án giúp bạn sắp xếp các đoạn chat và tệp liên quan.": "Projects help you organize related chats and files.",
  "Tất cả": "All", "Của bạn": "Yours", "Được chia sẻ với bạn": "Shared with you", "Tạo thứ gì đó mới": "Create something new",
  "Của Synchro": "By Synchro", "Trang trình bày": "Slides", "Thiết kế": "Design",
  "Tài liệu mà nhóm của bạn đọc, bình luận và chỉnh sửa trực tiếp, trong khi Synchro giữ cho tài liệu luôn cập nhật.": "Documents your team reads, comments on and edits live, while Synchro keeps them up to date.",
  "Bộ trang chiếu mà bạn có thể trình chiếu, đổi kiểu dáng bằng hệ thống thiết kế và tải về dạng PowerPoint hoặc PDF.": "Slide decks you can present, restyle with a design system and download as PowerPoint or PDF.",
  "Màn hình, luồng và đồ họa dựng bằng mã, bố trí thành các bảng vẽ trên cùng một khung vẽ mà bạn có thể tự chỉnh sửa. Ảnh chụp hay tranh được tạo bằng AI qua gói đã đăng nhập.": "Screens, flows and graphics built with code, laid out as artboards on one canvas you can edit yourself. Photos and paintings are made with AI through your signed-in plan.",
  "Các artifact của bạn nằm ở đây": "Your artifacts live here",
  "Bắt đầu từ một mẫu ở trên, hoặc yêu cầu Synchro tạo thứ gì đó trong bất kỳ đoạn chat nào.": "Start from a template above, or ask Synchro to create something in any chat.",
  "Synchro understands your codebase and helps you build, debug, and ship faster. Nâng cấp gói của bạn để bắt đầu.": "Synchro understands your codebase and helps you build, debug, and ship faster. Upgrade your plan to get started.",
  "Nâng cấp lên Max hoặc Pro ↗": "Upgrade to Max or Pro ↗",
  "Tải lên hoặc thêm tệp": "Upload or add files", "Chụp ảnh màn hình": "Take a screenshot", "Thêm vào dự án": "Add to project",
  "Hệ thống thiết kế": "Design system", "Thêm plugin": "Add plugins", "Tìm kiếm trên web": "Web search", "Bộ nhớ": "Memory", "Mức độ nỗ lực": "Effort",
  "Cài đặt": "Settings", "Ngôn ngữ": "Language", "Trợ giúp": "Help", "Nâng cấp gói": "Upgrade plan", "Tải ứng dụng và tiện ích mở rộng": "Get apps and extensions", "Tìm hiểu thêm": "Learn more", "Đăng xuất": "Log out",
  "Chọn ngôn ngữ của bạn": "Choose your language", "Tìm ngôn ngữ": "Search languages",
  "Đóng": "Close", "Xóa": "Delete", "Hủy": "Cancel", "Lưu": "Save", "Gửi": "Send", "Sao chép": "Copy", "Chia sẻ": "Share", "Đổi tên": "Rename", "Thử lại": "Retry",
  "Ghim": "Pin", "Bỏ ghim": "Unpin", "Công khai": "Public", "Riêng tư": "Private", "Chuyển vào nhóm": "Move to group", "Gần đây": "Recent", "Kết quả": "Results",
  "Tìm kiếm đoạn chat": "Search chats", "Tìm kiếm đoạn chat...": "Search chats...", "Tìm dự án": "Search projects", "Không tìm thấy kết quả": "No results found", "Không tìm thấy dự án": "Project not found",
  "Đoạn chat mới": "New chat", "Đoạn chat ẩn danh": "Incognito chat", "Đoạn chat ẩn danh sẽ không được lưu vào lịch sử": "Incognito chats won't be saved to your history",
  "Chế độ ẩn danh: không lưu vào lịch sử, không vào Bộ não": "Incognito mode: not saved to history or the Brain",
  "Viết tin nhắn...": "Write a message...", "Trò chuyện trong dự án này...": "Chat in this project...", "Trò chuyện trên web, iOS, Android và máy tính": "Chat on web, iOS, Android and desktop",
  "Synchro là AI và có thể mắc lỗi. Vui lòng kiểm tra kỹ các câu trả lời.": "Synchro is AI and can make mistakes. Please double-check responses.",
  "Đang suy nghĩ…": "Thinking…", "Đang dùng skill": "Using skill", "Cuộn xuống cuối": "Scroll to bottom", "Xem tệp đính kèm": "View attachment", "Đã sao chép": "Copied", "Đã chép": "Copied",
  "Tạo dự án": "Create project", "Đặt tên cho dự án": "Name your project", "Mô tả dự án, mục tiêu, chủ đề, v.v.": "Describe your project, goals, subject, etc.", "← Tất cả dự án": "← All projects",
  "Xóa dự án": "Delete project", "Xóa dự án?": "Delete project?", "Dự án sẽ bị xóa. Các đoạn chat bên trong vẫn được giữ lại.": "The project will be deleted. Chats inside it will be kept.",
  "Xóa đoạn chat?": "Delete chat?", "Bạn có chắc chắn muốn xóa đoạn chat này không?": "Are you sure you want to delete this chat?",
  "Đăng xuất?": "Log out?", "Bạn có chắc chắn muốn đăng xuất không?": "Are you sure you want to log out?",
  // Hộp đăng xuất: xóa dữ liệu trên thiết bị (modals.tsx LogoutConfirm)
  "Dữ liệu của tài khoản này vẫn được giữ trên thiết bị cho lần đăng nhập sau.": "This account's data is kept on this device for the next time you sign in.",
  "Xóa dữ liệu trên thiết bị này": "Clear data on this device",
  "Đoạn chat, dự án và bản nháp của tài khoản này được xóa khỏi trình duyệt. Đăng nhập lại thì tải về từ máy chủ.": "This account's chats, projects and drafts are removed from this browser. Sign in again to download them from the server.",
  "Phiên Code chỉ lưu trên thiết bị này (chưa bật Đồng bộ phiên ở Cài đặt của Levitate) cũng sẽ bị xóa.":
    "Code sessions saved only on this device (session sync is off in Levitate Settings) will be deleted too.",
  "Một số đoạn chat hoặc phiên Code chưa lên được máy chủ (mất mạng hoặc máy chủ lỗi). Xóa bây giờ sẽ mất phần đó. Bỏ chọn ô trên để giữ lại trên thiết bị này.": "Some chats or Code sessions haven't reached the server yet (no connection or a server error). Clearing now will lose them. Uncheck the box above to keep them on this device.",
  "Đang lưu lên máy chủ…": "Saving to the server…",
  "Vẫn xóa và đăng xuất": "Clear anyway and log out",
  "Chia sẻ đoạn chat": "Share chat", "Chỉ bạn mới có quyền truy cập": "Only you have access", "Bất kỳ ai có liên kết đều có thể xem": "Anyone with the link can view", "Sao chép liên kết": "Copy link",
  "Phím tắt": "Keyboard shortcuts", "Mở cài đặt": "Open settings", "Mở/đóng thanh bên": "Toggle sidebar", "Tìm kiếm đoạn chat ": "Search chats",
  "Xuống dòng trong tin nhắn": "New line in message", "Đóng hộp thoại / menu": "Close dialog / menu",
  "Chọn gói phù hợp với bạn": "Choose the plan that fits you", "Gói hiện tại": "Current plan", "Nâng cấp lên Max": "Upgrade to Max", "Nâng cấp lên Pro": "Upgrade to Pro",
  "Gấp 5–20 lần Pro, truy cập sớm tính năng mới": "5–20× more than Pro, early access to new features", "Nhiều lượt dùng hơn, Levitate, Projects, nghiên cứu": "More usage, Levitate, Projects, research",
  "Mạnh nhất cho việc phức tạp": "Most capable for complex work", "Cân bằng tốc độ và chất lượng": "Balances speed and quality", "Nhanh nhất cho việc đơn giản": "Fastest for simple tasks",
  "Đã bật bộ nhớ": "Memory on", "Đã tắt bộ nhớ": "Memory off", "Đã bật tìm kiếm web": "Web search on", "Đã tắt tìm kiếm web": "Web search off",
  "Đã tạo dự án": "Project created", "Đã xóa dự án": "Project deleted", "Đã xóa đoạn chat": "Chat deleted", "Đã đăng xuất": "Logged out", "Đã ghim": "Pinned", "Đã xuất dữ liệu": "Data exported", "Đã xuất dữ liệu, nhưng tệp thiếu nội dung của {n} đoạn chat (chưa đọc được trên thiết bị này). Tải lại trang rồi xuất lại.": "Data exported, but the file is missing the content of {n} chat(s) that couldn't be read on this device. Reload the page and export again.",
  "Đã sao chép liên kết": "Link copied", "Đã sao chép mã": "Code copied", "Đã dừng chia sẻ": "Sharing stopped", "Đã chụp ảnh màn hình": "Screenshot captured",
  "Cảm ơn phản hồi của bạn": "Thanks for your feedback", "Câu trả lời đã hoàn tất.": "The answer is complete.", "Tính năng này sẽ sớm ra mắt": "This feature is coming soon",
  "Nhóm đoạn chat sẽ sớm ra mắt": "Chat groups are coming soon", "Hãy tạo dự án trước ở mục Dự án": "Create a project first under Projects",
  "Bạn sẽ nhận thông báo khi câu trả lời hoàn tất.": "You'll be notified when the answer is ready.", "Đã bật thông báo khi hoàn tất": "Completion notifications on",
  "Quyền thông báo bị từ chối trong trình duyệt": "Notification permission was denied in the browser", "Trình duyệt không hỗ trợ thông báo": "This browser doesn't support notifications",
  "Trình duyệt không hỗ trợ đọc to": "This browser doesn't support read aloud", "Trình duyệt này không hỗ trợ nhập bằng giọng nói": "This browser doesn't support voice input",
  "Trình duyệt không cho phép truy cập micro": "The browser blocked microphone access", "Không thể truy cập micro. Hãy cấp quyền cho trình duyệt": "Can't access the microphone. Please grant permission in your browser",
  "Đang tìm micro...": "Looking for microphones...", "Đã chọn micro:": "Microphone selected:", "Dùng chế độ giọng nói": "Use voice mode",
  "Đang trong giờ yên tĩnh bạn đã đặt — hãy cân nhắc nghỉ ngơi": "It's within the quiet hours you set — consider taking a break",
  "Khuya rồi, bạn chưa ngủ à?": "Burning the midnight oil?", "Tối rồi, mọi thứ thế nào?": "Evening — how's everything going?",
  "bây giờ": "just now",
  "Chính sách quyền riêng tư ↗": "Privacy policy ↗", "Chính sách sử dụng ↗": "Usage policy ↗", "Điều khoản dịch vụ ↗": "Terms of service ↗", "Giới thiệu về Anthropic ↗": "About Anthropic ↗",
  "Lựa chọn quyền riêng tư của bạn": "Your privacy choices", "Được đề xuất": "Suggested",
  "Sắp xếp A → Z": "Sort A → Z", "Sắp xếp Z → A": "Sort Z → A", "Mới nhất trước": "Newest first", "Cũ nhất trước": "Oldest first", "Thứ tự mặc định": "Default order",
  "Chưa có đoạn chat nào trong dự án này.": "No chats in this project yet.", "Chưa có hệ thống thiết kế nào": "No design systems yet",
  "Hệ thống thiết kế: chưa có hệ thống nào được thiết lập": "Design system: none set up yet",
  "Tài liệu này nên nói về chủ đề gì?": "What should this document be about?", "Bộ trang chiếu này nên nói về chủ đề gì?": "What should this slide deck be about?", "Bản thiết kế này nên thể hiện điều gì?": "What should this design show?",
  "Bạn đang làm việc gì?": "What are you working on?", "Bạn đang muốn đạt được điều gì?": "What are you trying to achieve?",
  "tài liệu": "document", "bản trình bày": "presentation", "thiết kế": "design",
  "Tôi tạo một bộ slide trong trình chỉnh sửa riêng. Mỗi slide là một tệp dữ liệu nhỏ, bạn có thể tự sửa tiêu đề hay chữ mà không cần nhờ tôi, và có thể tải về dạng PowerPoint hoặc PDF.": "I'm creating a slide deck in a dedicated editor. Each slide is a small data file, so you can edit titles and text yourself without asking me, and download it as PowerPoint or PDF.",
  "Tôi tạo một thiết kế trực quan như màn hình ứng dụng, poster, landing page hay mockup, dựng bằng mã; ảnh chụp hay tranh trong thiết kế thì tạo bằng AI qua gói đã đăng nhập. Nó hiện trên canvas để bạn xem, chỉnh và chia sẻ.": "I create a visual design such as an app screen, poster, landing page or mockup, built with code; photos and paintings in the design are made with AI through your signed-in plan. It appears on a canvas for you to view, adjust and share.",
  "Tôi tạo một tài liệu soạn thảo bằng công cụ Docs, gồm tiêu đề và nội dung các phần. Tài liệu này có thể xuất ra Word, PDF hoặc Markdown.": "I'm creating a document with the Docs tool, made up of a title and section content. It can be exported to Word, PDF or Markdown.",
  "Kéo tệp hoặc ảnh vào đây": "Drag files or images here", "Tài liệu, hình ảnh, bảng tính và tệp mã": "Documents, images, spreadsheets and code files", "Chọn tệp": "Choose files", "Thả tệp vào đây": "Drop files here",
  "Tải ảnh đại diện": "Upload profile photo", "Kéo ảnh vào đây": "Drag an image here", "Chỉ hỗ trợ ảnh JPG hoặc PNG, tối đa 10MB": "JPG or PNG only, up to 10MB", "Chỉ hỗ trợ một ảnh JPG hoặc PNG.": "Only a single JPG or PNG image is supported.",
  "Chọn ảnh": "Choose image", "Chọn ảnh khác": "Choose another image", "Xóa ảnh hiện tại": "Remove current photo", "Căn chỉnh ảnh đại diện": "Adjust profile photo", "Đổi ảnh đại diện": "Change profile photo",
  "Thả ảnh vào đây": "Drop the image here", "Ảnh quá lớn (tối đa 10MB).": "Image is too large (max 10MB).", "Không đọc được ảnh này.": "Couldn't read this image.",
  "Giúp tôi viết một email xin nghỉ phép": "Help me write a leave-request email", "Soạn bài đăng LinkedIn về thành tựu mới": "Draft a LinkedIn post about a new achievement", "Viết lời mở đầu hấp dẫn cho bài blog": "Write a catchy intro for a blog post", "Chỉnh sửa đoạn văn này cho mạch lạc hơn": "Edit this paragraph to flow better",
  "Giải thích khái niệm blockchain đơn giản": "Explain blockchain in simple terms", "Tạo bộ thẻ ghi nhớ cho từ vựng tiếng Anh": "Make flashcards for English vocabulary", "Lập kế hoạch học lập trình trong 30 ngày": "Plan a 30-day learn-to-code schedule", "Giúp tôi hiểu đạo hàm là gì": "Help me understand what a derivative is",
  "Viết hàm Python sắp xếp danh sách từ điển": "Write a Python function to sort a list of dicts", "Tìm bug trong đoạn code React này": "Find the bug in this React code", "Giải thích cách hoạt động của async/await": "Explain how async/await works", "Tối ưu truy vấn SQL chậm": "Optimize a slow SQL query",
  "Gợi ý thực đơn tuần cho người bận rộn": "Suggest a weekly menu for busy people", "Lên kế hoạch du lịch Đà Nẵng 3 ngày": "Plan a 3-day trip to Da Nang", "Cách xây dựng thói quen dậy sớm": "How to build an early-rising habit", "Gợi ý quà sinh nhật cho bố mẹ": "Birthday gift ideas for my parents",
  "Kể cho tôi một sự thật thú vị về vũ trụ": "Tell me a fun fact about the universe", "Cho tôi một câu đố logic": "Give me a logic puzzle", "Giới thiệu một cuốn sách đáng đọc": "Recommend a book worth reading", "Hãy thử thách tôi bằng một câu hỏi triết học": "Challenge me with a philosophy question",
  "Tiếng Việt": "Vietnamese",
  "Dự án đã lưu trữ": "Archived projects",
  "Tìm kiếm dự án...": "Search projects...",
  "Sắp xếp": "Sort",
  "Cập nhật lần cuối": "Last updated",
  "Ngày tạo": "Date created",
  "Theo bảng chữ cái": "Alphabetical",
  "Nhóm theo loại": "Group by type",
  "Chưa có dự án nào được lưu trữ": "No archived projects",
  "Bạn muốn bắt đầu một dự án?": "Want to start a project?",
  "Tải tài liệu lên, thiết lập hướng dẫn tùy chỉnh và sắp xếp các cuộc trò chuyện ở cùng một nơi.": "Upload documents, set custom instructions and organize your conversations in one place.",
  "Dự án của bạn": "Your projects",
  "← Quay lại dự án": "← Back to projects",
  "Chỉnh sửa thông tin chi tiết": "Edit details",
  "Lưu trữ": "Archive",
  "Bỏ lưu trữ": "Unarchive",
  "Đã bỏ ghim dự án": "Project unpinned",
  "Đã ghim dự án": "Project pinned",
  "Đã lưu trữ dự án": "Project archived",
  "Đã bỏ lưu trữ dự án": "Project unarchived",
  "Bỏ ghim dự án": "Unpin project",
  "Ghim dự án": "Pin project",
  "Tùy chọn": "Options",
  "Đặt hướng dẫn cho dự án": "Set project instructions",
  "Cung cấp cho Synchro hướng dẫn và thông tin liên quan cho các đoạn chat trong dự án này. Hướng dẫn này sẽ áp dụng cùng với": "Give Synchro instructions and relevant information for chats in this project. These apply alongside your",
  "hướng dẫn trong hồ sơ": "profile instructions",
  "của bạn và phong cách được chọn trong đoạn chat.": "and the style selected in the chat.",
  "Hãy suy nghĩ từng bước và trình bày lập luận cho các vấn đề phức tạp. Sử dụng ví dụ cụ thể.": "Think step by step and show your reasoning for complex problems. Use specific examples.",
  "Lưu hướng dẫn": "Save instructions",
  "Đã lưu hướng dẫn": "Instructions saved",
  "Thêm nội dung văn bản": "Add text content",
  "Tiêu đề": "Title",
  "Nội dung": "Content",
  "Ví dụ: Ghi chú cuộc họp": "E.g. Meeting notes",
  "Dán hoặc nhập nội dung bạn muốn Synchro tham khảo": "Paste or type content for Synchro to reference",
  "Nội dung văn bản": "Text content",
  "Đã thêm nội dung văn bản": "Text content added",
  "Nhập / để dùng Skills": "Type / to use Skills",
  "Synchro sử dụng cùng một nguồn kiến thức mỗi khi bạn trò chuyện với Synchro trong dự án này.": "Synchro uses the same knowledge base every time you chat with Synchro in this project.",
  "Hướng dẫn": "Instructions",
  "Chỉnh sửa hướng dẫn": "Edit instructions",
  "Đặt hướng dẫn": "Set instructions",
  "Thêm hướng dẫn để điều chỉnh câu trả lời của Synchro": "Add instructions to tailor Synchro's responses",
  "Chỉ bạn": "Only you",
  "Xem bộ nhớ": "View memory",
  "Bộ nhớ dự án sẽ hiển thị ở đây sau vài đoạn chat.": "Project memory will show up here after a few chats.",
  "Bộ nhớ dự án sẽ hiển thị sau vài đoạn chat": "Project memory will show up after a few chats",
  "Ngữ cảnh": "Context",
  "Thêm ngữ cảnh": "Add context",
  "Tải lên từ thiết bị": "Upload from device",
  "Kết nối GitHub chưa khả dụng trong bản demo": "GitHub connection isn't available in the demo",
  "Thêm tệp PDF, tài liệu hoặc văn bản khác để tham khảo trong dự án này.": "Add PDFs, documents or other text to reference in this project.",
  "Chỉnh sửa dự án": "Edit project",
  "Đã cập nhật dự án": "Project updated",
  "vừa xong": "just now",
  "Thu gọn": "Collapse",
  "Mở rộng": "Expand",
  "Gỡ khỏi dự án": "Remove from project",
  "Đã gỡ khỏi dự án": "Removed from project",
  "Bộ nhớ dự án": "Project memory",
  "Synchro tự ghi nhớ thông tin bền vững từ các đoạn chat trong dự án này. Bạn có thể xóa bất kỳ mục nào.": "Synchro automatically remembers lasting details from chats in this project. You can delete any item.",
  "Xong": "Done",
  "Không thể kết nối tới model. Vui lòng thử lại.": "Couldn't reach the model. Please try again.",
  "Đã áp dụng ngữ cảnh dự án": "Project context applied",
  "Đã áp dụng hướng dẫn cá nhân": "Personal instructions applied",
  "hướng dẫn": "instructions",
  "bộ nhớ": "memory",
  "Tìm kiếm tệp": "Search files",
  "Tìm kiếm tệp...": "Search files...",
  "Không tìm thấy tệp": "No files found",
  "Đang tải": "Uploading",
  "Xóa mục đã chọn": "Delete selected",
  "Bỏ chọn": "Deselect",
  "Chọn": "Select",
  "Tệp và văn bản trong dự án được dùng làm ngữ cảnh cho mọi đoạn chat": "Files and text in the project are used as context for every chat",
  // Thông báo từ máy chủ xác thực
  "Mật khẩu quá dài.": "Password is too long.",
  "Mật khẩu này quá dễ đoán. Hãy chọn mật khẩu khác.": "This password is too easy to guess. Choose another one.",
  "Email không hợp lệ.": "Invalid email.",
  "Yêu cầu không hợp lệ.": "Invalid request.",
  "Yêu cầu phải là application/json.": "The request must be application/json.",
  "Bạn đã thử quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.": "Too many attempts. Please wait a few minutes and try again.",
  "Bạn cần đăng nhập.": "You need to sign in.",
  "Chỉ quản trị viên mới có quyền này.": "Only administrators can do this.",
  "Chỉ chủ sở hữu (Owner) mới có quyền này.": "Only the Owner can do this.",
  "Vai trò không hợp lệ.": "Invalid role.",
  "Chỉ cấp quyền quản trị cho tài khoản đã xác minh email và đang hoạt động.": "Only active accounts with a verified email can be made administrators.",
  "Email hoặc mật khẩu không đúng.": "Incorrect email or password.",
  "Tài khoản này đã bị khóa. Hãy liên hệ quản trị viên.": "This account has been suspended. Contact the administrator.",
  "Email này được dành riêng. Hãy đăng nhập bằng Google hoặc liên hệ quản trị viên.": "This email is reserved. Sign in with Google or contact the administrator.",
  "Synchro hiện tạm ngừng nhận đăng ký mới.": "Synchro isn't accepting new sign-ups right now.",
  "Email này đã có tài khoản. Hãy đăng nhập.": "This email already has an account. Please sign in.",
  "Tài khoản này chưa có email đã xác minh, không thể dùng để đăng nhập.": "This account has no verified email, so it can't be used to sign in.",
  "Mật khẩu hiện tại không đúng.": "Current password is incorrect.",
  "Không thể tự xóa tài khoản quản trị viên.": "The administrator account can't delete itself.",
  "Mật khẩu không đúng.": "Incorrect password.",
  "Không tìm thấy người dùng.": "User not found.",
  "Không thể thao tác trên tài khoản quản trị viên.": "Administrator accounts can't be changed.",
  "Thao tác không hợp lệ.": "Invalid action.",
  "Email xác nhận không khớp.": "The confirmation email doesn't match.",
  "Lỗi máy chủ. Vui lòng thử lại.": "Server error. Please try again.",
  "Bạn đã hủy đăng nhập.": "You cancelled sign-in.",
  "Nhà cung cấp đăng nhập báo lỗi. Vui lòng thử lại.": "The sign-in provider returned an error. Please try again.",
  "Phiên đăng nhập đã hết hạn. Vui lòng thử lại.": "The sign-in attempt expired. Please try again.",
  "Không xác thực được với nhà cung cấp đăng nhập. Vui lòng thử lại.": "Couldn't verify with the sign-in provider. Please try again.",
  "Phản hồi từ Apple không hợp lệ.": "Invalid response from Apple.",
  "Không hỗ trợ cách đăng nhập này.": "This sign-in method isn't supported.",
  // Hồ sơ
  "Họ và tên cần từ 2 đến 80 ký tự.": "Full name must be 2 to 80 characters.",
  "Tên gọi tối đa 40 ký tự.": "Nickname can be at most 40 characters.",
  "Ngày sinh không hợp lệ.": "Invalid date of birth.",
  "Bạn cần từ 13 tuổi trở lên để dùng Synchro.": "You need to be 13 or older to use Synchro.",
  "Công việc tối đa 60 ký tự.": "Occupation can be at most 60 characters.",
  "Hãy điền họ tên và ngày sinh.": "Please fill in your full name and date of birth.",
  // Quyền truy cập
  "Quản trị viên chưa cho phép tài khoản của bạn dùng tính năng này.": "The administrator hasn't allowed your account to use this feature.",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng Levitate.": "The administrator hasn't allowed your account to use Levitate.",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng model này": "The administrator hasn't allowed your account to use this model",
  "Ảnh đại diện không hợp lệ hoặc quá lớn.": "The profile photo is invalid or too large.",
  "Mã dự án không hợp lệ": "Invalid project id",
  "Đang bật cho mọi đoạn chat": "On for every chat",
  "Chỉ bật trong dự án này": "On in this project only",
  "Đang tắt": "Off",
  "Mọi nơi": "Everywhere",
  "Chưa có skill nào. Tải lên trong Kho kỹ năng.": "No skills yet. Upload one in the Skill Hub.",
  "Không lưu được thay đổi": "Couldn't save the change",
  "Đang tải…": "Loading…",
  // Skills
  "Không tìm thấy SKILL.md trong file nén": "No SKILL.md found in the archive",
  "Chỉ hỗ trợ link từ github.com": "Only github.com links are supported",
  "Link GitHub thiếu tên chủ sở hữu hoặc repo": "The GitHub link is missing the owner or repository",
  "Không tìm thấy repo hoặc nhánh trên GitHub (chỉ hỗ trợ repo công khai)": "Repository or branch not found on GitHub (only public repositories are supported)",
  "Máy chủ chưa bật chạy script của skill. Hãy làm theo hướng dẫn mà không chạy script.": "Running skill scripts isn't enabled on the server. Follow the instructions without running scripts.",
};


// Danh mục skill của Claude trong Skill Hub (claudedirui.tsx) và mục ngành nghề (plugindir.ts).
Object.assign(VI2EN, {
  "Chỉ quản trị viên mới cài hàng loạt cho cả tổ chức.": "Only administrators can bulk-install for the whole organization.",
  "Tên thư viện đã được dùng.": "That library name is already taken.",
  "Số này gồm cả skill Synchro tự nhận diện trong các thư viện đã cài: skill của bạn, thư viện chọn lọc và danh mục skill của Claude.": "This number includes skills Synchro detected automatically in your installed libraries: your own skills, curated libraries and Claude's skill directory.",
  "Xem và tìm skill của mục này": "See and search the skills in this category", "Không có skill nào khớp": "No matching skills",
  "Tìm skill hoặc thư viện": "Search skills or libraries", "Không có skill hoặc thư viện nào khớp": "No skill or library matches",
});

Object.assign(VI2EN, { "Model báo lỗi nên lượt này chưa xong. Hãy thử lại hoặc chọn model khác; nội dung lỗi nằm ở phần chi tiết.": "The model reported an error, so this turn didn't finish. Try again or pick another model; the error is in the details.", "Thu phóng ảnh": "Zoom image", "Luật riêng": "Custom rules" });

// Khung xem Excel / CSV (officeview.ts): nút thu bảng cho vừa khung.
Object.assign(VI2EN, { "Vừa chiều rộng": "Fit width", "Kích thước thật": "Actual size" });
// Chữ còn sót tiếng Việt trong giao diện tiếng Anh (blueprint B1): lỗi khung chụp ảnh artifact, nhãn gói ở Mức dùng, tên việc phụ Quét skill rác.
Object.assign(VI2EN, { "Quét skill rác": "Scan for junk skills", "Không tải được thư viện chụp ảnh": "Couldn't load the screenshot library", "Gói subscription": "Subscription plan" });
// Sơ đồ Mermaid trong câu trả lời (md.tsx MermaidCard).
Object.assign(VI2EN, { "Phóng to sơ đồ": "Enlarge diagram" });

const CODEX_STOP_WHY: Record<string, string> = {
  "đăng nhập đổi": "the sign-in changed", "công cụ trên máy chủ": "it tried to use a tool on the server", "thiếu bộ nhớ": "the server is low on memory",
  "không dừng được lượt": "the reply could not be stopped", "rảnh lâu": "it was idle too long", "hết tuổi": "it reached its time limit", "nhường chỗ": "it made room for another account",
  "nhường chỗ cho lượt khác": "it made room for another reply", "tắt": "the server is shutting down", "đổi bản CLI": "the CLI was updated",
  "thread cần cấu hình khác": "the conversation needed different settings", "lượt không bắt đầu được": "the reply could not start",
  "thread chạy lượt bằng codex exec": "the conversation continued another way", "app-server đã tắt": "the app-server has shut down",
};
function codexStopWhy(r: string): string {
  const exit = /^app-server thoát \(mã (.+)\)$/.exec(r);
  if (exit) return `the app-server exited (code ${exit[1]})`;
  const slow = /^(.+): quá (\d+) giây$/.exec(r);
  if (slow) return `${slow[1]} took more than ${slow[2]} seconds`;
  return CODEX_STOP_WHY[r] ?? r;
}
export const RULES_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Model này từ chối làm tiếp yêu cầu \(bộ lọc an toàn của hãng: ([\s\S]*)\)\. Hãy chọn model khác hoặc diễn đạt lại\.$/,
    (m) => `This model declined to continue (the provider's safety filter: ${m[1]}). Pick another model or rephrase.`],
  [/^(.+) không phản hồi sau (.+)\. Hãy thử lại hoặc chọn model khác\.$/, (m) => `${m[1]} did not respond within ${m[2].replace("giây", "seconds").replace("phút", "minutes")}. Try again or pick another model.`],
  [/^(.+) không có tiến triển trong (.+)\. Hãy nhắn "tiếp tục" hoặc chọn model khác\.$/, (m) => `${m[1]} made no progress for ${m[2].replace("giây", "seconds").replace("phút", "minutes")}. Send "continue" or pick another model.`],
  [/^(.+) đang giới hạn tốc độ hoặc quá tải\. Hãy thử lại sau (.+) hoặc chọn model khác\.$/, (m) => `${m[1]} is rate limiting or overloaded. Try again in ${m[2].replace("ít phút", "a few minutes").replace("giây", "seconds").replace("phút", "minutes")} or pick another model.`],
  [/^Đang chờ lượt (.+) khác của tài khoản này xong$/, (m) => `Waiting for another ${m[1]} reply on this account to finish`],
  [/^Đang chờ lượt (.+) khác của tài khoản này xong, đã (\d+) giây$/, (m) => `Waiting for another ${m[1]} reply on this account to finish, ${m[2]} seconds so far`],
  [/^Một lượt (.+) khác của tài khoản này đang chạy lâu nên lượt này chưa bắt đầu được\. Hãy thử lại sau khi lượt đó xong hoặc chọn model khác\.$/, (m) => `Another ${m[1]} reply on this account is taking a long time, so this one could not start. Try again when it finishes, or pick another model.`],
  [/^Claude đang thử lại sau lỗi tạm thời(?: \(lần (\d+)(?:\/(\d+))?\))?$/, (m) => `Claude is retrying after a temporary error${m[1] ? ` (attempt ${m[1]}${m[2] ? ` of ${m[2]}` : ""})` : ""}`],
  [/^(.+) đã hết hạn mức\. Các model khác của gói (.+) vẫn dùng được\.$/, (m) => `${m[1]} has hit its limit. Other ${m[2]} plan models still work.`],
  [/^CLI (.+) chưa được cài trên máy chủ\.$/, (m) => `The ${m[1]} CLI isn't installed on the server.`],
  [/^CLI (.+) thoát với mã (.+)\.$/, (m) => `The ${m[1]} CLI exited with code ${m[2]}.`],
  // Lỗi của app-server Codex giữa lượt (server/ai/codex_server.ts): lý do là chuỗi nội bộ ngắn.
  [/^Codex dừng giữa lượt: ([\s\S]+)$/, (m) => `Codex stopped mid-reply: ${codexStopWhy(m[1])}`],
  [/^Không chuyển được (hướng dẫn|tin nhắn) cho (.+): ([\s\S]+)$/, (m) => `Couldn't pass the ${m[1] === "tin nhắn" ? "message" : "instructions"} to ${m[2]}: ${m[3]}`],
  [/^Claude từ chối đăng nhập \((.+?)\): ([\s\S]+)\. Đăng nhập lại trong Cài đặt → Providers\.$/, (m) => `Claude rejected the sign-in (${m[1]}): ${m[2] === "phiên đăng nhập không còn hợp lệ" ? "the session is no longer valid" : m[2]}. Sign in again in Settings → Providers.`],
  [/^Gói (.+) hiện không có model này\. Hãy chọn model khác\.$/, (m) => `Your ${m[1]} plan doesn't include this model right now. Pick another model.`],
  [new RegExp(String.raw`^(.+) từ chối yêu cầu này theo chính sách nội dung của hãng\. Tài khoản vẫn kết nối bình `
    + String.raw`thường\. Hãy chọn model khác hoặc viết lại yêu cầu\.$`),
    (m) => `${m[1]} declined this request under its content policy. Your account is still connected. `
      + "Pick another model or rewrite the request."],
  [/^Mất kết nối tới (.+)\. Hãy thử lại sau ít phút\.$/, (m) => `Lost the connection to ${m[1]}. Try again in a few minutes.`],
  [/^(.+) đang gặp sự cố phía hãng\. Hãy thử lại sau ít phút hoặc chọn model khác\.$/, (m) => `${m[1]} is having a problem on its side. Try again in a few minutes or pick another model.`],
  [/^CLI không có hoạt động nào trong (\d+) phút \(có thể đã treo\) nên Synchro dừng lượt này\. Nhắn "tiếp tục" để làm tiếp từ chỗ đang dở\.$/, (m) => `The CLI showed no activity for ${m[1]} minutes (it may have hung), so Synchro stopped this turn. Send "continue" to pick up where it left off.`],
  [/^Lượt này đã chạy ([\d.]+) giờ \(mức tối đa mỗi lượt\) nên đã dừng\. Nhắn "tiếp tục" để làm tiếp từ chỗ đang dở\.$/, (m) => `This turn ran for ${m[1]} hours (the per-turn maximum) and was stopped. Send "continue" to pick up where it left off.`],
  [/^Đã thêm (.+) vào thư viện cho mọi người$/, (m) => `Added ${m[1]} to the Library for everyone`],
  [/^Đã tạo skill (.+) và thêm vào thư viện cho mọi người\.$/, (m) => `Created skill ${m[1]} and added it to the Library for everyone.`],
  [/^([\d.,]+) skill, gồm ([\d.,]+) skill Synchro tự nhận diện$/, (m) => `${m[1]} skills, including ${m[2]} Synchro detected automatically`],
  [/^Thư viện cho mọi người đã đủ (\d+) mục\.$/, (m) => `The Library for everyone already has ${m[1]} items.`],
  // Antigravity vẫn tự chặn công cụ sau khi đã nhắc (server/chatengine.ts, server/agentcore.ts)
  [/^Antigravity tự chặn công cụ \((.+)\) nên lượt này chưa làm được gì\. Hãy gửi lại yêu cầu hoặc chọn model khác( \(để Tự động thì Synchro tự chuyển model\))?\.$/, (m) => `Antigravity blocked its tools (${m[1]}), so this turn couldn't do anything. Send the request again or pick another model${m[2] ? " (on Auto, Synchro switches models for you)" : ""}.`],
  // Skill tự viết từ repo không có SKILL.md (server/skillgen.ts) và tải repo git (server/repofetch.ts)
  [/^Repo không có SKILL\.md: Synchro đã đọc toàn bộ (\d+) tệp của repo( và nhờ model viết SKILL\.md)?\. Hãy đọc lại nội dung bên dưới trước khi thêm$/, (m) => `This repository has no SKILL.md: Synchro read all ${m[1]} files in it${m[2] ? " and had a model write SKILL.md" : ""}. Review the content below before adding it`],
  [/^(\d+) tệp nhị phân \(ảnh, tệp nén…\) chỉ có tên trong references\/repo-tree\.md, không đóng gói$/, (m) => `${m[1]} binary files (images, archives…) are only listed in references/repo-tree.md, not bundled`],
  [/^(\d+) tệp văn bản quá lớn hoặc vượt giới hạn (\d+) tệp \/ (\d+)MB nên chỉ có tên trong references\/repo-tree\.md$/, (m) => `${m[1]} text files are too large or over the ${m[2]}-file / ${m[3]}MB limit, so they are only listed in references/repo-tree.md`],
  [/^(\d+) tệp lớn hơn 30MB được bỏ qua$/, (m) => `${m[1]} files larger than 30MB were skipped`],
  [/^Model chưa viết được SKILL\.md \((.*)\), nên Synchro dựng skill từ README của repo$/, (m) => `The model couldn't write SKILL.md (${m[1]}), so Synchro built the skill from the repository's README`],
  [/^Chưa có model nào để viết SKILL\.md \(chưa đăng nhập gói hoặc chưa có khóa API\), nên Synchro dựng skill từ README của repo$/, () => "No model is connected to write SKILL.md (no plan signed in and no API key), so Synchro built the skill from the repository's README"],
  [/^Không tải được repo: (.+)$/, (m) => `Couldn't download the repository: ${m[1]}`],
  [/^Không kết nối được tới (.+)$/, (m) => `Couldn't connect to ${m[1]}`],
  [/^Không có mẫu (.+)$/, (m) => `No template named ${m[1]}`],
  [/^Thiếu trường (.+) của poster\.$/, (m) => `The poster is missing the ${m[1]} field.`],
  [/^Trường (\S+) dài (\d+) ký tự, tối đa (\d+) để chữ không tràn khung 1200×630\.$/, (m) => `The ${m[1]} field is ${m[2]} characters long; the maximum is ${m[3]} so the text fits the 1200×630 frame.`],
  [/^Không tìm thấy máy chủ (.+)$/, (m) => `Server ${m[1]} not found`],
  [/^Repo quá lớn để đọc \(>(\d+)MB\)$/, (m) => `The repository is too large to read (>${m[1]}MB)`],
  [/^Repo quá lớn để tải \(hơn (\d+)MB\)\. Hãy dán link tới đúng thư mục skill trong repo, hoặc tải thư mục skill thành zip rồi tải lên\.$/, (m) => `The repository is too large to download (over ${m[1]}MB). Paste a link to the skill's own folder in the repository, or zip the skill folder and upload it.`],
  [/^(Thư viện chung của tổ chức|Tài khoản của bạn) đã có (\d+) plugin, mức tối đa là (\d+)\. Gỡ bớt plugin không dùng trong Kho kỹ năng \(⋯ › Gỡ\) rồi cài lại\.$/, (m) => `${m[1] === "Tài khoản của bạn" ? "Your account" : "Your organization's shared library"} already has ${m[2]} plugins, the maximum is ${m[3]}. Remove plugins you don't use in the Skill Hub (⋯ › Remove), then install again.`],
  [/^(Thư viện chung của tổ chức|Tài khoản của bạn) đã dùng ([\d.]+)GB cho plugin, cài thêm gói này \((\d+)MB\) sẽ vượt mức (\d+)GB\. Gỡ bớt plugin không dùng trong Kho kỹ năng \(⋯ › Gỡ\) rồi cài lại\.$/, (m) => `${m[1] === "Tài khoản của bạn" ? "Your account" : "Your organization's shared library"} already uses ${m[2]}GB for plugins; adding this package (${m[3]}MB) would exceed ${m[4]}GB. Remove plugins you don't use in the Skill Hub (⋯ › Remove), then install again.`],
  [/^Gói có (\d+) skill\. Hãy chọn skill muốn thêm\.$/, (m) => `This package has ${m[1]} skills. Choose which to add.`],
  [/^Bỏ qua (\d+) file có định dạng không hỗ trợ: (.+)$/, (m) => `Skipped ${m[1]} unsupported files: ${m[2]}`],
  [/^Đã thêm (\d+) skill$/, (m) => `Added ${m[1]} skills`],
  [/^Đã khôi phục (.+) về v(\d+)$/, (m) => `Restored ${m[1]} to v${m[2]}`],
  [/^Đã bật (.+) trong dự án$/, (m) => `Turned on ${m[1]} for this project`],
  [/^Đã tắt (.+) trong dự án$/, (m) => `Turned off ${m[1]} for this project`],
  [/^Bật (.+) trong dự án$/, (m) => `Turn on ${m[1]} for this project`],
  [/^Quản trị viên chưa cho phép tài khoản của bạn dùng model (.+)\.$/, (m) => `The administrator hasn't allowed your account to use the ${m[1]} model.`],
  [/^Đăng nhập bằng (Google|GitHub|Apple) chưa được cấu hình trên máy chủ\.$/, (m) => `${m[1]} sign-in isn't set up on the server yet.`],
  [/^Đang chuyển (.+)… \(tệp quét sẽ qua OCR, có thể mất ~1 phút\)$/, (m) => `Converting ${m[1]}… (scans go through OCR, may take ~1 min)`],
  [/^Lỗi — (.+)$/, (m) => `Error — ${m[1]}`],
  [/^"(.+)" vượt quá giới hạn (\d+)MB$/, (m) => `"${m[1]}" exceeds the ${m[2]}MB limit`],
  [/^Không tải được "(.+)" lên server$/, (m) => `Could not upload "${m[1]}" to the server`],
  [/^Tối đa (\d+) tệp mỗi tin nhắn$/, (m) => `At most ${m[1]} files per message`],
  [/^"(.+)" là tệp nhị phân \((.+)\) mà Synchro chưa đọc được\.$/, (m) => `"${m[1]}" is a binary file (${m[2]}) that Synchro cannot read yet.`],
  [/^Chào buổi sáng(?:, (.+))?$/, (m) => "Good morning" + (m[1] ? ", " + m[1] : "")],
  [/^Chào buổi trưa(?:, (.+))?$/, (m) => "Good midday" + (m[1] ? ", " + m[1] : "")],
  [/^Chiều tốt lành(?:, (.+))?$/, (m) => "Good afternoon" + (m[1] ? ", " + m[1] : "")],
  [/^([\d.,]+) ký tự$/, (m) => `${m[1]} chars`],
  [/^Không đọc được nội dung văn bản từ "(.+)"$/, (m) => `Couldn't read text from "${m[1]}"`],
  [/^Đã dùng (\d+)% dung lượng dự án$/, (m) => `${m[1]}% of project capacity used`],
  [/^Đã chọn (\d+)$/, (m) => `${m[1]} selected`],
  [/^Xóa (\d+) mục đã chọn$/, (m) => `Delete ${m[1]} selected`],
  // Nhãn thời gian ("Cập nhật" đơn lẻ là động từ trên nút, ở đây là "đã cập nhật").
  [/^Cập nhật (vừa xong|\d+ (?:phút|giờ|ngày) trước)$/, (m) => `Updated ${m[1] === "vừa xong" ? "just now" : m[1].replace(/^(\d+) (phút|giờ|ngày) trước$/, (_, n, u) => `${n}${u === "phút" ? "m" : u === "giờ" ? "h" : "d"} ago`)}`],
  [/^Cập nhật (.+)$/, (m) => "Updated " + m[1]],
  [/^(\d+) giờ trước$/, (m) => `${m[1]}h ago`],
  [/^(\d+) ngày trước$/, (m) => `${m[1]}d ago`],
  [/^Xem dự án đã lưu trữ \((\d+)\)$/, (m) => `View archived projects (${m[1]})`],
  [/^(\d+) phút trước$/, (m) => `${m[1]} min ago`],
  [/^Đã thêm (\d+) tệp$/, (m) => `Added ${m[1]} file${m[1] === "1" ? "" : "s"}`],
  [/^Đã thêm vào "(.+)"$/, (m) => `Added to "${m[1]}"`],
  [/^Đã chọn micro: (.+)$/, (m) => `Microphone selected: ${m[1]}`],
  [/^Đã kết nối (.+)$/, (m) => `Connected ${m[1]}`],
  [/^Đã ngắt kết nối (.+)$/, (m) => `Disconnected ${m[1]}`],
  [/^Đã gỡ (.+)$/, (m) => `Removed ${m[1]}`],
  [/^Đã tải lên (.+)$/, (m) => `Uploaded ${m[1]}`],
  [/^Đã thêm (.+)$/, (m) => `Added ${m[1]}`],
  [/^(.+) đã được cài đặt$/, (m) => `${m[1]} installed`],
  [/^Xóa (tài liệu|bản trình bày|thiết kế)$/, (m) => `Delete ${({ "tài liệu": "document", "bản trình bày": "presentation", "thiết kế": "design" } as Record<string, string>)[m[1]]}`],
  [/^Bạn đã dùng Synchro một lúc rồi — nghỉ giải lao (\d+(?:\.\d+)?) (giờ|phút) nhé$/, (m) => `You've been using Synchro for a while — take a ${m[1]} ${m[2] === "giờ" ? "hour" : "minute"} break`],
  [/^Hãy thử kỹ năng "(.+)" với một ví dụ nhỏ\.$/, (m) => `Try the "${m[1]}" skill on a small example.`],
  [/^Hãy thử plugin "(.+)" giúp tôi\.$/, (m) => `Try the "${m[1]}" plugin for me.`],
  [/^Hãy giúp tôi tạo một (.+) mới\.$/, (m) => `Help me create a new ${m[1]}.`],
  [/^Hướng dẫn tôi tạo một (.+) từ đầu\.$/, (m) => `Walk me through creating a ${m[1]} from scratch.`],
  [/^(\d+) (giờ|phút)$/, (m) => `${m[1]} ${m[2] === "giờ" ? "hr" : "min"}`],
];

// Mục Speech: chỉ thêm chuỗi chưa có, không ghi đè bản dịch sẵn có.
for (const [k, v] of Object.entries(SPEECH_VI2EN)) if (!Object.prototype.hasOwnProperty.call(VI2EN, k)) VI2EN[k] = v;
RULES_EN.push(...SPEECH_RULES_EN);
for (const [k, v] of Object.entries(FOLLOW_VI2EN)) VI2EN[k] ??= v;
RULES_EN.push(...FOLLOW_RULES_EN);
RULES_EN.push(...DESKB_RULES_EN);

// Bổ sung sau lượt quét toàn web (giao diện tiếng Anh).
Object.assign(VI2EN, {
  "Mở công cụ Speech": "Show Speech tools", "Thu gọn công cụ Speech": "Hide Speech tools", "Đọc chính tả": "Dictate",
  "Máy chủ chưa bật workspace.": "The workspace isn't enabled on the server.", "Đọc to": "Read aloud", "Hữu ích": "Helpful", "Không hữu ích": "Not helpful",
  "Đang kết nối…": "Connecting…", "Đang mở kết nối giọng nói…": "Opening the voice connection…", "Ngôn ngữ nhận dạng": "Recognition language",
  "Mất kết nối tới máy chủ giọng nói": "Lost connection to the voice server", "Lỗi kết nối giọng nói": "Voice connection error",
  "Bạn đã mở quá nhiều phiên giọng nói. Hãy thử lại sau.": "You've opened too many voice sessions. Please try again later.",
  "(Câu hỏi bằng giọng nói)": "(Spoken question)", "Tệp": "File",
});
RULES_EN.push([/^Ngữ cảnh: (.+) token \((\d+)%\)$/, (m) => `Context: ${m[1]} tokens (${m[2]}%)`]);
// Đợt 4 (tệp tải lên, skill, giọng nói, bwrap): câu có tên tệp / số.
RULES_EN.push(
  [/^\[cli\] (.+) \(SYNCHRO_REQUIRE_BWRAP=1 nên chặn khởi động\)$/, (m) => `[cli] ${m[1]} (SYNCHRO_REQUIRE_BWRAP=1, so startup is blocked)`],
  [/^Thư viện "(.+)" chưa ghim commit cụ thể nên không cài \(không cài theo nhánh HEAD\)\. Chạy lại đồng bộ danh mục để ghim commit, rồi thử lại\.$/, (m) => `The library "${m[1]}" isn't pinned to a specific commit, so it wasn't installed (Synchro never installs from a moving HEAD). Re-run the catalog sync to pin a commit, then try again.`],
  [/^Ảnh "(.+)" quá lớn hoặc bị hỏng nên không xử lý được \(giới hạn ~40 triệu điểm ảnh\)\.$/, (m) => `The image "${m[1]}" is too large or damaged to process (limit about 40 million pixels).`],
  [/^Ảnh "(.+)" quá lớn \((.+)×(.+) điểm ảnh\)\. Giới hạn ~40 triệu điểm ảnh — hãy thu nhỏ rồi tải lại\.$/, (m) => `The image "${m[1]}" is too large (${m[2]}×${m[3]} pixels). The limit is about 40 million pixels. Shrink it and upload again.`],
  [/^Ảnh HEIC "(.+)" bị hỏng, không đọc được\.$/, (m) => `The HEIC image "${m[1]}" is damaged and can't be read.`],
  [/^Không đọc được ảnh HEIC "(.+)": máy chủ chưa cài bộ giải mã\. Hãy lưu sang JPEG \/ PNG rồi tải lại\.$/,
    (m) => `Couldn't read the HEIC image "${m[1]}": no HEIC decoder on the server. Save as JPEG / PNG and re-upload.`],
  [/^Giải mã ảnh HEIC "(.+)" quá lâu \(quá (\d+) giây\)\. Hãy lưu sang JPEG \/ PNG rồi tải lại\.$/,
    (m) => `Decoding the HEIC image "${m[1]}" took over ${m[2]} seconds. Save it as JPEG / PNG and upload again.`],
  [/^Không đọc được ảnh HEIC "(.+)" \(tệp có thể bị hỏng\)\. Hãy lưu sang JPEG \/ PNG rồi tải lại\.$/,
    (m) => `Couldn't read the HEIC image "${m[1]}" (the file may be damaged). Save it as JPEG / PNG and upload again.`],
  [/^Ảnh "(.+)" quá lớn sau khi giải mã\.$/, (m) => `The image "${m[1]}" is too large once decoded.`],
  [/^Đã có thẻ "(.+)" khác nội dung nên tệp mới thành "(.+)"\. Nếu "\1" là bản trước khi sửa, hãy bỏ thẻ đó\.$/,
    (m) => `A different "${m[1]}" is already attached, so the new file was added as "${m[2]}". `
      + `If "${m[1]}" is the version before your edit, remove it.`],
  [/^"(.*)" là tệp Office đời cũ mà máy chủ chưa chuyển được\. Hãy lưu thành \.docx\/\.xlsx\/\.pptx\.$/,
    (m) => `"${m[1]}" is a legacy Office file this server can't convert yet. Save it as .docx/.xlsx/.pptx.`],
  [/^Ảnh "(.+)" bị hỏng, không xử lý được\.$/, (m) => `The image "${m[1]}" is damaged and can't be processed.`],
  [/^"(.*)" là tệp RTF\. Hãy lưu lại thành \.docx rồi tải lên\.$/,
    (m) => `"${m[1]}" is an RTF file. Save it as .docx, then upload it.`],
  [/^"(.*)" là tệp RTF mà máy chủ chưa chuyển được\. Hãy lưu thành \.docx\.$/,
    (m) => `"${m[1]}" is an RTF file this server can't convert yet. Save it as .docx.`],
  [/^Không chuyển được tệp RTF "(.+)"\. Hãy lưu lại thành \.docx rồi tải lên\.$/,
    (m) => `Couldn't convert the RTF file "${m[1]}". Save it as .docx and upload it.`],
  [/^Không chuyển được tệp Office cũ "(.+)"\. Hãy lưu lại thành \.docx\/\.xlsx\/\.pptx rồi tải lên\.$/, (m) => `Couldn't convert the old Office file "${m[1]}". Save it as .docx/.xlsx/.pptx and upload it.`],
  [/^Chưa bật phiên âm giọng nói nên Synchro chưa đọc được tệp âm thanh \/ video "(.+)"\. Hãy kết nối ElevenLabs trong Cài đặt rồi tải lại\.$/, (m) => `Speech transcription isn't set up, so Synchro can't read the audio / video file "${m[1]}" yet. Connect ElevenLabs in Settings and upload it again.`],
  [/^Tệp âm thanh \/ video "(.+)" lớn hơn (.+)MB nên chưa phiên âm được\. Hãy cắt ngắn rồi tải lên lại\.$/, (m) => `The audio / video file "${m[1]}" is over ${m[2]} MB, so it can't be transcribed. Trim it and upload again.`],
  [/^Không phiên âm được tệp âm thanh \/ video "(.+)"\. Hãy thử lại\.$/, (m) => `Couldn't transcribe the audio / video file "${m[1]}". Try again.`],
  [/^Hạn mức giọng AI của bạn hôm nay: còn (.+) \/ (.+) credit(.*)$/, (m) => `Your AI voice allowance today: ${m[1]} / ${m[2]} credits left${m[3].replace(" · đặt lại lúc nửa đêm (giờ UTC)", " · resets at midnight (UTC)")}`],
  [/^(.+) credit hôm nay$/, (m) => `${m[1]} credits today`],
);
Object.assign(VI2EN, {
  "Dùng Chrome của bạn khi lượt này có nội dung chưa kiểm chứng":
    "Use your Chrome while this turn contains unverified content",
  "Nhà cung cấp dự phòng": "Backup provider",
  "Synchro đang chuyển sang phiên bản mới. Lượt này sẽ được gửi lại sau vài giây.": "Synchro is switching to a new version. This turn will be sent again in a few seconds.",
  "Workspace ngắt kết nối giữa chừng.": "The workspace disconnected midway.",
  "credit hôm nay": "credits today",
});

// Bộ chọn model và lỗi từ máy chủ khi gọi model (giao diện tiếng Anh).
Object.assign(VI2EN, {
  "Chưa có model": "No model", "Chọn model": "Choose a model", "Chưa kết nối model nào": "No models connected",
  "Nhập khóa API của Claude, ChatGPT hoặc Gemini để bắt đầu.": "Add a Claude, ChatGPT or Gemini API key to get started.",
  "Quản trị viên cần nhập khóa API để Synchro dùng được model.": "An administrator needs to add an API key before Synchro can use a model.",
  "Mở Cài đặt → Providers": "Open Settings → Providers",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng model này": "The administrator hasn't allowed your account to use this model",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng model này.": "The administrator hasn't allowed your account to use this model.",
  // Quy tắc khóa API chung cho tài khoản thường (server/auth/sharedkey.ts).
  "Quản trị viên chưa cho tài khoản của bạn dùng khóa API chung của máy chủ. Model của gói bạn tự đăng nhập (Cài đặt → Providers) vẫn dùng được.": "The administrator hasn't allowed your account to use the server's shared API key. Models from a plan you sign in to yourself (Settings → Providers) still work.",
  "Model này chỉ chạy được bằng gói bạn tự đăng nhập: trên khóa API chung của máy chủ, quản trị viên chưa cho tài khoản thường dùng model hạng này. Hãy chọn Tự động hoặc một model nhẹ hơn.": "This model only runs on a plan you sign in to yourself: on the server's shared API key, the administrator hasn't allowed regular accounts to use models of this tier. Choose Auto or a lighter model.",
  "Synchro chưa được kết nối với model nào. Quản trị viên cần nhập khóa API ở Cài đặt → Providers.": "Synchro isn't connected to any model yet. An administrator needs to add an API key in Settings → Providers.",
  "Model này không còn dùng được (khóa API của nhà cung cấp đã bị gỡ). Hãy chọn model khác.": "This model is no longer available (the provider's API key was removed). Please choose another model.",
  "Tương thích OpenAI": "OpenAI-compatible", "Biến môi trường máy chủ": "Server environment", "Máy chủ (biến môi trường)": "Server (environment)", "Synchro (thử nghiệm)": "Synchro (test)",
  "Không tìm thấy khóa này.": "Key not found.", "Không tìm thấy nhà cung cấp này.": "Provider not found.", "Hãy đặt tên cho nhà cung cấp.": "Give the provider a name.",
  "Hãy nhập địa chỉ API (Base URL), ví dụ https://openrouter.ai/api/v1.": "Enter the API address (Base URL), e.g. https://openrouter.ai/api/v1.",
  "Địa chỉ API phải bắt đầu bằng https:// hoặc http://": "The API address must start with https:// or http://",
  "Hãy dán khóa API.": "Paste an API key.", "Khóa API không hợp lệ (có khoảng trắng hoặc quá dài).": "This API key isn't valid (it has spaces or is too long).",
  "Khóa hợp lệ nhưng không thấy model chat nào được phép dùng.": "The key is valid, but no chat models are available to it.",
  "Chưa có khóa cho nhà cung cấp này.": "There's no key for this provider yet.",
  "Máy chủ trả về dữ liệu không đọc được (có đúng địa chỉ API không?)": "The server returned data that couldn't be read (is the API address right?)",
  "Không tìm thấy model này. Hãy làm mới danh sách model.": "Model not found. Refresh the model list.",
  "Câu trả lời trên bị ngắt giữa chừng vì lỗi của model; chưa hoàn chỉnh.": "The reply above was cut off by a model error and is incomplete.",
  "Tiếp tục từ chỗ đang dở": "Continue from where it stopped", "Nguồn": "Sources", "Dùng Tự động": "Use Auto",
  "Model đã làm một phần việc nên Synchro không tự chạy lại, để tránh làm hai lần.": "The model already did part of the work, so Synchro won't rerun it automatically, to avoid doing it twice.",
  "Lượt đăng nhập này không còn (máy chủ vừa khởi động lại hoặc đã hết hạn). Hãy bấm Đăng nhập lại.": "This sign-in is no longer active (the server restarted or it expired). Click Sign in again.",
  "ChatGPT đang kết nối lại": "ChatGPT is reconnecting", "Antigravity đang viết, chữ sẽ hiện một lần khi xong": "Antigravity is writing; the text appears all at once when it's done",
  "Đoạn chat đã quá dài với model này. Hãy nén đoạn chat, mở đoạn chat mới hoặc chọn model có ngữ cảnh lớn hơn.": "This chat is too long for this model. Compact it, start a new chat, or pick a model with a larger context.",
  "Tin nhắn quá dài để gửi cho model này. Hãy rút gọn hoặc mở đoạn chat mới.": "This message is too long for this model. Shorten it or start a new chat.",
  "(Model không trả lời nội dung nào)": "(The model returned no content)", "Model không phản hồi sau 60 giây.": "The model didn't respond within 60 seconds.",
});
Object.assign(VI2EN, {
  "Khóa này dùng được cho nhiều workspace. Hãy chọn workspace để chạy và tính phí.": "This key works across several workspaces. Choose the workspace to run and bill in.",
  "Khóa này dùng được cho nhiều workspace nên cần biết chạy ở workspace nào. Hãy dán ID workspace ở mục Nâng cao, hoặc tạo khóa gắn với một workspace.": "This key works across several workspaces, so Synchro needs to know which one to use. Paste the workspace ID under Advanced, or create a key tied to one workspace.",
  "ID workspace có dạng wrkspc_…, lấy ở trang Workspaces của Claude Console.": "A workspace ID looks like wrkspc_…. You'll find it on the Workspaces page in Claude Console.",
});
Object.assign(VI2EN, { "máy chủ đang bận": "the server is busy" });
RULES_EN.push(
  [/^([\s\S]+) Hãy thử lại sau ít phút\.$/, (m) => `${m[1]} Try again in a few minutes.`],
  [/^Không tìm thấy workspace (\S+), hoặc khóa này không có quyền vào workspace đó\.$/, (m) => `Workspace ${m[1]} wasn't found, or this key doesn't have access to it.`],
  [/^Khóa không hợp lệ hoặc không có quyền \((\d+)\): ([\s\S]+)$/, (m) => `Invalid key or missing permission (${m[1]}): ${m[2]}`],
  [/^Khóa API bị từ chối \((\d+)\): ([\s\S]+)$/, (m) => `API key rejected (${m[1]}): ${m[2]}`],
  [/^Không tìm thấy model hoặc địa chỉ API \(404\): ([\s\S]+)$/, (m) => `Model or API address not found (404): ${m[1]}`],
  [/^Nhà cung cấp đang giới hạn lượt gọi hoặc hết hạn mức \(429\): ([\s\S]+)$/, (m) => `The provider is rate-limiting requests or the quota has run out (429): ${m[1]}`],
  [/^Skill từ link này đã có: "(.+)" trong (Skill của bạn|Thư viện của bạn|Thư viện cho mọi người)\. Synchro không thêm skill trùng\.$/, (m) => `A skill from this link already exists: "${m[1]}" in ${({ "Skill của bạn": "Your skills", "Thư viện của bạn": "Your libraries", "Thư viện cho mọi người": "Libraries for everyone" } as Record<string, string>)[m[2]]}. Synchro doesn't add duplicate skills.`],
  [/^Khóa API đã hết số dư, cần nạp thêm ở trang của nhà cung cấp \(402\): ([\s\S]+)$/, (m) => `The API key is out of balance. Top it up on the provider's site (402): ${m[1]}`],
  [/^Không kết nối được tới (\S+): ([\s\S]+)$/, (m) => `Couldn't connect to ${m[1]}: ${m[2]}`],
  [/^Lỗi (\d+): ([\s\S]+)$/, (m) => `Error ${m[1]}: ${m[2]}`],
);

// Menu tài khoản, trang tải ứng dụng, giới hạn mức nỗ lực (giao diện tiếng Anh).
Object.assign(VI2EN, {
  "Tải ứng dụng": "Get apps", "Máy tính": "Desktop", "Điện thoại": "Mobile", "Mở Synchro": "Open Synchro", "Bản xem trước": "Preview",
  "Synchro trên máy tính của bạn": "Synchro on your desktop",
  "Luôn sẵn sàng khi bạn cần: mở Synchro bằng một phím tắt từ bất kỳ đâu, kéo tệp trên máy vào cuộc trò chuyện, không phải chuyển qua lại giữa các tab.": "Always there when you need it: open Synchro with a shortcut from anywhere and drag files from your computer into the chat. No tab-hopping required.",
  "Synchro trong túi bạn": "Synchro in your pocket",
  "Cuộc trò chuyện đi theo bạn. Bắt đầu trên máy tính, hỏi tiếp trên điện thoại, mọi thứ đều được đồng bộ.": "Conversations follow you. Start on your computer, continue on your phone, and everything stays in sync.",
  "Tải về trên": "Download on the", "iOS 17 trở lên · Android 10 trở lên": "iOS 17 or later · Android 10 or later",
  "Gọi nhanh ở mọi nơi": "Quick access anywhere", "Nhấn": "Press", "để hỏi Synchro mà không rời ứng dụng đang dùng.": "to ask Synchro without leaving the app you're in.",
  "Làm việc với tệp trên máy": "Work with your files", "Kéo tài liệu, ảnh và mã nguồn vào cuộc trò chuyện, Synchro đọc ngay tại chỗ.": "Drag documents, images and code into the chat and Synchro reads them right away.",
  "Nói chuyện bằng giọng nói": "Talk with your voice", "Hỏi bằng giọng nói khi đang bận tay, nghe câu trả lời ngay trên máy tính hay điện thoại.": "Ask out loud when your hands are busy and hear the answer on your computer or phone.",
  "Quyền riêng tư": "Privacy", "Điều khoản sử dụng": "Terms of use", "Về trang chủ": "Back to home",
  "Lịch trình Đà Lạt 3 ngày": "3-day Da Lat itinerary", "Tóm tắt báo cáo quý III": "Q3 report summary", "Ý tưởng tên thương hiệu": "Brand name ideas",
  "Gợi ý cho tôi lịch trình 3 ngày ở Đà Lạt": "Suggest a 3-day itinerary in Da Lat", "Ngày 1:": "Day 1:", "Ngày 2:": "Day 2:",
  "Hồ Xuân Hương, chợ Đà Lạt và đồi chè Cầu Đất lúc hoàng hôn.": "Xuan Huong Lake, Da Lat market and the Cau Dat tea hills at sunset.",
  "Thung lũng Tình Yêu, cà phê bên hồ Tuyền Lâm.": "Valley of Love, then coffee by Tuyen Lam Lake.", "Trả lời Synchro…": "Reply to Synchro…",
  "Quản trị viên đã khóa mức này": "Locked by your administrator",
});
RULES_EN.push(
  [/^Tải cho (.+)$/, (m) => `Download for ${m[1]}`],
  [/^Ứng dụng cho (.+) đang được phát triển, sẽ sớm ra mắt\.$/, (m) => `The ${m[1]} app is in development and coming soon.`],
);
Object.assign(VI2EN, {
  "Đã dùng": "Used", "Cho phép dùng công cụ": "Allow tool use", "Công cụ này có thể tạo, sửa hoặc xóa dữ liệu trong ứng dụng của bạn.": "This tool can create, change or delete data in your app.",
  "Xem dữ liệu gửi đi": "View data being sent", "Từ chối": "Deny", "Cho phép một lần": "Allow once", "Luôn cho phép": "Always allow",
  "Không tìm thấy connector này.": "Connector not found.", "Connector đã bị gỡ.": "This connector was removed.", "Không tìm thấy connector này trong danh mục.": "This connector isn't in the directory.",
  "Hãy đặt tên cho connector.": "Give the connector a name.", "Tên connector tối đa 60 ký tự.": "Connector names can be at most 60 characters.", "Hãy nhập địa chỉ máy chủ MCP.": "Enter the MCP server URL.",
  "Địa chỉ quá dài.": "The URL is too long.", "Địa chỉ không hợp lệ.": "The URL isn't valid.", "Client ID hoặc Client Secret quá dài.": "Client ID or Client Secret is too long.",
  "Bạn đã thêm một connector với địa chỉ này rồi.": "You've already added a connector with this URL.", "Tên connector phải từ 1 đến 60 ký tự.": "Connector names must be 1 to 60 characters.",
  "Thiếu tham số state, kết nối bị hủy.": "The state parameter is missing, so the connection was cancelled.", "Phiên đăng nhập đã hết hạn hoặc đã dùng. Hãy bấm kết nối lại.": "This sign-in has expired or was already used. Click Connect again.",
  "Phiên đăng nhập đã hết hạn. Hãy bấm kết nối lại.": "This sign-in has expired. Click Connect again.", "Hãy đăng nhập Synchro bằng tài khoản đã bấm kết nối rồi thử lại.": "Sign in to Synchro with the account that started connecting, then try again.",
  "Máy chủ đăng nhập trả về không khớp, kết nối bị hủy để bảo vệ tài khoản.": "The sign-in server's response didn't match, so the connection was cancelled to protect your account.",
  "Bạn đã từ chối cấp quyền cho Synchro.": "You declined to give Synchro access.", "Máy chủ đăng nhập không trả về mã xác nhận.": "The sign-in server didn't return an authorization code.",
  "Connector cần thêm quyền để làm việc này. Hãy kết nối lại.": "The connector needs more permissions for this. Reconnect it.", "Phiên đăng nhập của connector đã hết hạn. Hãy kết nối lại.": "The connector's sign-in has expired. Reconnect it.",
  "Connector này cần đăng nhập.": "This connector requires signing in.", "Máy chủ trả về dữ liệu quá lớn.": "The server returned too much data.", "Luồng dữ liệu từ máy chủ quá lớn.": "The server's data stream is too large.",
  "Máy chủ không gửi địa chỉ endpoint.": "The server didn't send its endpoint.", "Endpoint của máy chủ không cùng tên miền.": "The server's endpoint is on a different domain.", "Máy chủ đã đóng kết nối.": "The server closed the connection.",
  "Máy chủ không bắt tay được.": "The server's handshake failed.", "Máy chủ phản hồi quá lâu.": "The server took too long to respond.",
  "Địa chỉ này không phải máy chủ MCP, hoặc máy chủ không phản hồi đúng chuẩn MCP.": "This URL isn't an MCP server, or the server doesn't follow the MCP standard.",
  "Máy chủ MCP không trả lời.": "The MCP server didn't respond.", "Máy chủ MCP báo lỗi.": "The MCP server reported an error.",
  "Công cụ cần thêm thông tin trực tiếp từ bạn, Synchro chưa hỗ trợ kiểu này.": "The tool needs more input directly from you, which Synchro doesn't support yet.",
  "Không tìm thấy máy chủ đăng nhập (OAuth) của connector này.": "Couldn't find this connector's sign-in (OAuth) server.",
  "Máy chủ đăng nhập của connector không hỗ trợ PKCE S256 nên không an toàn để kết nối.": "The connector's sign-in server doesn't support PKCE S256, so connecting isn't safe.",
  "Connector này không cho ứng dụng tự đăng ký. Hãy xóa rồi thêm lại bằng \"Thêm connector tùy chỉnh\" và nhập OAuth Client ID ở phần Cài đặt nâng cao.": "This connector doesn't let apps register themselves. Remove it, then add it again with \"Add custom connector\" and enter an OAuth Client ID under Advanced settings.",
  "Địa chỉ không được chứa tên đăng nhập hay mật khẩu.": "The URL can't contain a username or password.", "Địa chỉ phải bắt đầu bằng https://": "The URL must start with https://",
  "Không kết nối được tới địa chỉ nội bộ.": "Can't connect to internal addresses.", "Máy chủ chuyển hướng quá nhiều lần.": "The server redirected too many times.",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng connector.": "Your administrator hasn't allowed your account to use connectors.",
  "Yêu cầu chờ duyệt đã hết hạn. Hãy gửi lại tin nhắn.": "The approval request expired. Send your message again.",
});
RULES_EN.push(
  [/^Cho phép Synchro dùng "(.+)"\?$/, (m) => `Allow Synchro to use "${m[1]}"?`],
  [/^Công cụ của (.+)$/, (m) => `A tool from ${m[1]}`],
  [/^Mỗi tài khoản có tối đa (\d+) connector\.$/, (m) => `Each account can have at most ${m[1]} connectors.`],
  [/^Đăng nhập không thành công: ([\s\S]+)$/, (m) => `Sign-in failed: ${m[1]}`],
  [/^Không lấy được mã truy cập: ([\s\S]+)$/, (m) => `Couldn't get an access token: ${m[1]}`],
  [/^Đã đăng nhập nhưng chưa lấy được danh sách công cụ: ([\s\S]+)$/, (m) => `Signed in, but couldn't load the tool list: ${m[1]}`],
  [/^Máy chủ trả về lỗi (\d+) khi bắt tay\.$/, (m) => `The server returned error ${m[1]} during the handshake.`],
  [/^Máy chủ (?:MCP )?trả về lỗi (\d+)\.$/, (m) => `The server returned error ${m[1]}.`],
  [/^Máy chủ trả về kiểu kết quả chưa hỗ trợ \((.+)\)\.$/, (m) => `The server returned an unsupported result type (${m[1]}).`],
  [/^Máy chủ đăng nhập từ chối đăng ký Synchro(?:: | \(lỗi )(.+?)\)?\.$/, (m) => `The sign-in server refused to register Synchro: ${m[1]}.`],
  [/^Lỗi (\d+) khi lấy mã truy cập\.$/, (m) => `Error ${m[1]} while getting an access token.`],
  [/^Không tìm thấy địa chỉ (.+)\. Hãy kiểm tra lại chính tả\.$/,
    (m) => `Address ${m[1]} not found. Check the spelling.`],
  [/^Không kết nối được tới ([^:]+)\.$/, (m) => `Couldn't connect to ${m[1]}.`],
  [/^Không gọi được (.+?): ([\s\S]+)$/, (m) => `Couldn't call ${m[1]}: ${m[2]}`],
);
Object.assign(VI2EN, {
  "Cho phép trong cuộc trò chuyện này": "Allow for this chat",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng connector này.": "Your administrator hasn't allowed your account to use this connector.",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng connector tùy chỉnh.": "Your administrator hasn't allowed your account to use custom connectors.",
  "Quản trị viên chưa cho phép tài khoản của bạn thêm connector tùy chỉnh.": "Your administrator hasn't allowed your account to add custom connectors.",
});
Object.assign(VI2EN, {
  "Đang sửa…": "Editing…", "Đã sửa": "Edited", "chỗ": "places", "Bản sửa chưa khớp": "Edit didn't apply in", "Nhờ viết lại toàn bộ": "Ask to rewrite in full",
  "Bản sửa": "The edit to", "không áp được. Hãy viết lại toàn bộ artifact này (không dùng mode=\"patch\"), giữ các thay đổi tôi vừa yêu cầu.": "didn't apply. Please rewrite this whole artifact (without mode=\"patch\"), keeping the changes I just asked for.",
  "Đang tạo…": "Creating…", "Phiên bản": "Version", "phiên bản": "versions", "Nhấn để mở": "Click to open", "Đang mở": "Open", "Mã": "Code",
  "Chạy lại": "Run again", "Toàn màn hình": "Full screen", "Thu nhỏ": "Exit full screen", "Phiên bản trước": "Previous version", "Phiên bản sau": "Next version",
  "Artifact gặp lỗi": "This artifact hit an error", "Nhờ Synchro sửa": "Ask Synchro to fix", "Đã sao chép nội dung artifact": "Artifact copied", "Đã tải": "Downloaded",
  "Trang web": "Web page", "Hình SVG": "SVG image", "Mã nguồn": "Code", "Sơ đồ": "Diagram",
  "Không vẽ được sơ đồ": "Couldn't draw the diagram", "Không vẽ được biểu đồ": "Couldn't draw the chart", "Hình minh họa gặp lỗi": "The visual hit an error",
  "Đang vẽ biểu đồ…": "Drawing chart…", "Đang vẽ sơ đồ…": "Drawing diagram…", "Đang tạo hình minh họa…": "Creating visual…",
  "Xem bảng": "View table", "Xem biểu đồ": "View chart", "Khác": "Other",
  "Không tìm thấy artifact nào": "No artifacts found",
  "Hình tương tác, chỉ xem được trong Synchro": "Interactive visual, only viewable in Synchro",
  "Hình này không đưa vào tệp Word được": "This image couldn't be added to the Word file",
  "Trình duyệt này không đổi được hình sang PNG, hãy tải SVG": "This browser can't convert the image to PNG. Download the SVG instead",
  "Mở cuộc trò chuyện": "Open chat", "Cuộc trò chuyện gốc không còn trên thiết bị này": "The original chat isn't on this device anymore",
  "Đã xóa artifact": "Artifact deleted", "Không mở được artifact": "Couldn't open the artifact", "Xóa artifact": "Delete artifact",
  "Tìm artifact": "Search artifacts", "Artifact của bạn": "Your artifacts",
  "Ảnh": "Image", "Văn bản": "Text", "gặp lỗi": "hit an error", "Hãy sửa lỗi này.": "Please fix it.",
  "Artifact dùng AI đang tắt. Bật trong Cài đặt → Khả năng.": "AI-powered artifacts are off. Turn them on in Settings → Capabilities.",
  "Chạy code đang tắt trong Cài đặt → Khả năng.": "Code execution is off in Settings → Capabilities.",
  "Máy chủ chưa có nơi chạy code.": "This server has no place to run code yet.",
  "Không lưu được cài đặt.": "Couldn't save the setting.", "Không kết nối được máy chủ.": "Couldn't reach the server.",
});
Object.assign(VI2EN, {
  "Ngữ cảnh phiên chat": "Session context",
  "Synchro tính chi phí từ số token thật mà nhà cung cấp trả về sau mỗi lần gọi model.": "Synchro calculates cost from the real token counts the provider returns after every model call.",
});
Object.assign(VI2EN, {
  "Installed": "Installed", "Duplicate of": "Duplicate of", "An update is available": "An update is available", "Already up to date": "Already up to date",
  "Plugin updated": "Plugin updated", "Added": "Added", "Plugin uninstalled": "Plugin uninstalled", "Updated": "Updated",
  "for everyone": "for everyone", "personal": "personal", "every chat": "every chat",
  "Chế độ": "Mode", "Trình bày": "Slides", "Bỏ chế độ": "Remove mode", "Bỏ chế độ, để Synchro tự chọn": "Remove the mode and let Synchro choose", "Đã bỏ chế độ. Synchro sẽ tự chọn thư viện skill phù hợp.": "Mode removed. Synchro will pick the right skill library on its own.", "Landing page": "Landing page", "Trang giới thiệu một sản phẩm hay cửa hàng": "A page for a product or a shop", "Logo": "Logo", "Logo SVG, có bản cho nền tối": "An SVG logo with a dark-background version", "Màn hình ứng dụng": "App screen", "Giao diện điện thoại bấm thử được": "A clickable phone interface", "Poster sự kiện": "Event poster", "Ấn phẩm cho hội thảo, khai trương": "For a conference or a launch", "Pitch deck gọi vốn": "Fundraising pitch deck", "10 slide cho vòng seed": "10 slides for a seed round", "Báo cáo quý": "Quarterly report", "Số liệu, điểm nổi bật, kế hoạch": "Numbers, highlights, plans", "Giới thiệu nhân viên mới": "New hire onboarding", "Văn hóa, phòng ban, tuần đầu": "Culture, teams, first week", "Kế hoạch dự án": "Project plan", "Mục tiêu, mốc thời gian, phân công": "Goals, milestones, owners", "Đề xuất dự án": "Project proposal", "Bối cảnh, mục tiêu, chi phí, lộ trình": "Context, goals, cost, roadmap", "Báo cáo tuần": "Weekly report", "Kết quả, chỉ số, việc tuần tới": "Results, metrics, next week", "Quy trình nội bộ": "Internal process", "Các bước, người duyệt, thời hạn": "Steps, approvers, deadlines", "Thông báo toàn công ty": "Company-wide announcement", "Rõ ràng, giọng văn thân thiện": "Clear and friendly", "Thiết kế landing page cho quán cà phê specialty tên Lumen: phần mở đầu có ảnh lớn, thực đơn nổi bật, giờ mở cửa và nút đặt bàn.": "Design a landing page for a specialty coffee shop called Lumen: a hero with a large photo, featured menu, opening hours and a booking button.", "Thiết kế logo SVG cho thương hiệu Synchro: tối giản, dùng tốt làm icon ứng dụng, kèm phiên bản cho nền tối.": "Design an SVG logo for the Synchro brand: minimal, works as an app icon, with a dark-background version.", "Thiết kế màn hình chính của ứng dụng quản lý chi tiêu trên điện thoại: số dư, biểu đồ chi tiêu trong tuần và danh sách giao dịch gần đây.": "Design the home screen of a mobile expense tracker: balance, a weekly spending chart and recent transactions.", "Thiết kế poster cho hội thảo công nghệ ngày 15/12 tại Hà Nội, phong cách hiện đại, làm nổi bật tên ba diễn giả chính.": "Design a poster for a tech conference on 15 December in Hanoi, modern style, highlighting the three keynote speakers.", "Làm pitch deck 10 slide gọi vốn vòng seed cho startup giao đồ ăn healthy: vấn đề, giải pháp, thị trường, mô hình kinh doanh, đội ngũ và số vốn cần gọi.": "Make a 10-slide seed pitch deck for a healthy food delivery startup: problem, solution, market, business model, team and the raise.", "Làm bản trình bày báo cáo kết quả kinh doanh quý III: doanh thu, tăng trưởng, điểm nổi bật, khó khăn và kế hoạch quý IV.": "Make a Q3 business results presentation: revenue, growth, highlights, challenges and the Q4 plan.", "Làm slide giới thiệu công ty cho nhân viên mới: văn hóa, cơ cấu phòng ban, cách làm việc và những điều cần biết trong tuần đầu.": "Make an onboarding deck for new hires: culture, teams, ways of working and what to know in the first week.", "Làm slide trình bày kế hoạch triển khai dự án trong 3 tháng: mục tiêu, các mốc chính, phân công và rủi ro.": "Make slides for a 3-month project rollout plan: goals, key milestones, owners and risks.", "Viết đề xuất dự án triển khai hệ thống chăm sóc khách hàng mới: bối cảnh, mục tiêu, phạm vi, chi phí và lộ trình.": "Write a proposal for rolling out a new customer support system: context, goals, scope, cost and roadmap.", "Viết báo cáo công việc tuần cho nhóm marketing: kết quả chính, chỉ số, việc đang làm, vướng mắc và kế hoạch tuần tới.": "Write a weekly report for the marketing team: key results, metrics, work in progress, blockers and next week's plan.", "Viết quy trình xin nghỉ phép cho công ty 50 người: các bước, người duyệt, thời hạn và mẫu đơn.": "Write a leave request process for a 50-person company: steps, approvers, deadlines and the form.", "Viết thông báo toàn công ty về việc chuyển văn phòng sang địa điểm mới từ tháng sau, giọng văn thân thiện và rõ ràng.": "Write a company-wide announcement about moving to a new office next month, friendly and clear.",
  "Slide": "Slide", "Trình chiếu": "Present", "Bản trình bày": "Presentation", "Không xuất được": "Couldn't export", "Mỗi slide một trang (chọn Lưu thành PDF)": "One slide per page (choose Save as PDF)", "Synchro tạo tệp chỉnh sửa được": "Synchro builds an editable file", "Trình chiếu bằng trình duyệt": "Present in a browser", "Ảnh slide đang xem": "Image of the current slide", "Trang web chạy được": "A working web page", "Chọn Lưu thành PDF khi in": "Choose Save as PDF when printing", "Ảnh toàn trang": "Full-page image", "Ảnh đúng khung": "Image of the frame", "Sơ đồ D2": "D2 diagram", "Mất kết nối khi vẽ sơ đồ": "Lost connection while drawing the diagram", "3600×1890, chữ nét": "3600×1890, crisp text", "3240×4320, chữ nét": "3240×4320, crisp text", "Mở bằng trình duyệt, không cần cài gì": "Opens in a browser, nothing to install", "Mã nguồn React": "React source code", "Ảnh giao diện": "Image of the interface", "Hình vector": "Vector image", "Ảnh độ phân giải cao": "High-resolution image", "Mở bằng Word, Google Docs": "Opens in Word, Google Docs", "Văn bản thuần": "Plain text", "Sơ đồ dạng vector": "Diagram as vector", "Ảnh sơ đồ": "Diagram image", "Mã nguồn sơ đồ": "Diagram source", "Tệp mã nguồn": "Source file", "Khung xem chưa sẵn sàng": "The preview isn't ready yet", "Quá thời gian chờ": "Timed out", "Chưa hiện xong nội dung": "The content hasn't finished rendering", "Hãy xuất bản trình bày": "Please export the presentation", "thành tệp PowerPoint (.pptx) chỉnh sửa được, giữ nguyên nội dung, thứ tự và bố cục từng slide.": "as an editable PowerPoint (.pptx) file, keeping each slide's content, order and layout.", "Không vẽ được hình SVG": "Couldn't draw the SVG", "Sản phẩm": "Outputs", "Xem trước sản phẩm của đoạn chat": "Preview this chat's outputs", "Sản phẩm trong đoạn chat": "Outputs in this chat", "Sản phẩm của đoạn chat": "This chat's outputs", "Chưa xem trước được loại tệp này": "This file type can't be previewed yet", "Tải về để mở bằng ứng dụng trên máy.": "Download it to open with an app on your computer.", "trang tính": "sheets", "Slide trước": "Previous slide", "Slide sau": "Next slide", "Tệp không còn nữa (tệp được giữ 30 ngày).": "The file is gone (files are kept for 30 days).",
  "Đang mở tệp…": "Opening the file…", "trang": "pages",
  "Thư viện": "Library", "Cài thư viện thiết kế": "Install the design library", "Cài thư viện trình bày": "Install the slides library", "Cài thư viện tài liệu": "Install the docs library",
});
Object.assign(VI2EN, { "Cài": "Install", "Gỡ": "Uninstall", "tệp": "files" });
Object.assign(VI2EN, { "từ": "from" });
// Nhập skill từ link repo git bất kỳ, skill tự viết từ repo không có SKILL.md (server/repofetch.ts, server/skillgen.ts)
Object.assign(VI2EN, {
  "Đọc repo quá lâu. Thử lại sau.": "Reading the repository took too long. Try again later.",
  "Link không hợp lệ. Hãy dán link repo git dạng https://…": "Invalid link. Paste a git repository link like https://…",
  "Chỉ nhận link https tới repo git công khai": "Only https links to public git repositories are accepted",
  "Link không được chứa tên đăng nhập / mật khẩu": "The link must not contain a username or password",
  "Link thiếu tên repo": "The link is missing the repository name", "Tên repo trong link có ký tự không hợp lệ": "The repository name in the link has invalid characters",
  "Không đọc repo ở địa chỉ nội bộ": "Repositories on internal addresses can't be read",
  "Không đọc được repo: link không phải repo git công khai (repo riêng tư cần quyền truy cập)": "Couldn't read the repository: the link isn't a public git repository (private repositories need access)",
  "Repo có quá nhiều tệp để đọc": "The repository has too many files to read", "Repo trống (không có tệp nào)": "The repository is empty (no files)",
  "Repo không có tệp nào để đọc": "The repository has no files to read",
  "đọc tài liệu repo rồi viết hướng dẫn chi tiết": "read the repository docs and write detailed instructions", "phân loại ngắn": "a short classification", "Mục không hợp lệ": "Invalid section", "SKILL.md quá ngắn": "SKILL.md is too short",
  "Đã tạo skill và thêm vào thư viện cho mọi người": "Skill created and added to the Library for everyone",
  "Chỉ quản trị viên thêm được skill vào thư viện cho mọi người.": "Only administrators can add skills to the Library for everyone.",
  "Thư viện cho mọi người đã đủ": "The Library for everyone is full", "Không còn tệp của skill này trên máy chủ.": "This skill's files are no longer on the server.",
  "Đường dẫn không an toàn trong skill.": "Unsafe path in the skill.", "Thêm từ Kho kỹ năng": "Added from the Skill Hub",
});
Object.assign(VI2EN, { "is installed and ready to use": "is installed and ready to use" });
Object.assign(VI2EN, { "Kho kỹ năng": "Skill Hub" });
// Ứng dụng nội bộ (artifact xuất bản)
Object.assign(VI2EN, {
  "Ứng dụng": "Apps", "Ứng dụng nội bộ": "Internal apps", "Ứng dụng đã xuất bản": "Published app", "Xuất bản thành ứng dụng": "Publish as an app",
  "Một địa chỉ riêng để dùng thật: dữ liệu được lưu lại, cả nhóm cùng dùng được.": "A real address to use it: data is saved and your team can use it too.",
  "Tên ứng dụng": "App name", "Cả tổ chức": "Everyone", "Mọi tài khoản trên Synchro này mở được": "Every account on this Synchro can open it", "Chỉ mình tôi": "Only me", "Chỉ bạn mở được": "Only you can open it",
  "Mở ứng dụng": "Open app", "Cập nhật": "Update", "Xuất bản": "Publish", "Đã xuất bản ứng dụng, đã chép đường dẫn": "App published, link copied", "Đã cập nhật ứng dụng lên phiên bản đang xem": "App updated to the version you are viewing",
  "Ứng dụng lưu dữ liệu bằng window.storage. Người dùng ứng dụng gọi AI bằng hạn mức của chính họ.": "Apps save data with window.storage. People using the app call AI on their own limits.",
  "Chưa có ứng dụng nào": "No apps yet", "Đã gỡ ứng dụng": "App removed", "lượt mở": "opens", "của": "by", "Mở": "Open", "Không có ứng dụng nào khớp.": "No apps match.",
  "Không mở được ứng dụng": "Couldn't open the app", "Về Synchro": "Back to Synchro", "Đã chép đường dẫn": "Link copied",
  "Mở một artifact (trang web, ứng dụng React) rồi bấm nút tên lửa trên khung xem trước để xuất bản thành ứng dụng dùng thật, lưu được dữ liệu, chia sẻ cho cả tổ chức.": "Open an artifact (web page, React app) and press the rocket button on its preview to publish it as a real app that saves data and can be shared with everyone.",
  "Khung này không lưu được dữ liệu. Mở artifact trong khung xem trước hoặc xuất bản thành ứng dụng.": "This frame can't save data. Open the artifact in the preview pane or publish it as an app.",
  "Tự động": "Auto", "Việc đơn giản dùng model nhanh, việc khó dùng model mạnh nhất": "Simple tasks use a fast model, hard ones the strongest",
});
// Chỉ và sửa, so sánh phiên bản
Object.assign(VI2EN, {
  "Song song": "Side by side", "Mã thay đổi": "Code changes", "đang xem": "viewing", "Hai phiên bản giống hệt nhau": "The two versions are identical",
  "Sửa artifact": "Edit artifact", "chỉ thay đổi đúng phần tử tôi chỉ vào, giữ nguyên mọi phần khác.": "change only the element I pointed at and keep everything else.",
  "Bấm vào phần muốn sửa trong khung xem trước": "Click the part you want to change in the preview", "Thoát": "Exit", "Muốn sửa gì ở phần này?": "What should change here?", "Sửa phần này": "Edit this part",
  "Chờ trả lời xong rồi sửa": "Edit once the reply finishes",
});
// Văn bản hành chính
Object.assign(VI2EN, { "Văn bản hành chính": "Official document", "Văn bản chưa đúng định dạng": "The document is not in the right format" });
// Autopilot (trước đây là Hộp thư), tác vụ nền
Object.assign(VI2EN, {
  "Kết quả": "Results", "Tác vụ đã hẹn": "Scheduled tasks", "Tác vụ nền mới": "New background task",
  "Đánh dấu đã đọc hết": "Mark all as read",
  "Chưa có kết quả nào": "No results yet", "Hẹn một tác vụ nền (ví dụ bản tin mỗi sáng, tổng kết cuối tuần), Synchro sẽ tự chạy và gửi kết quả vào đây.": "Schedule a background task (a morning briefing, a weekly wrap-up) and Synchro will run it and send the result here.",
  "Đang chạy…": "Running…", "Lỗi": "Error", "Xong": "Done", "Synchro đang chạy tác vụ này ở nền": "Synchro is running this task in the background", "Mở thành đoạn chat": "Open as a chat",
  "Chưa hẹn tác vụ nào": "No scheduled tasks", "Ví dụ: 8 giờ sáng mỗi ngày tóm tắt lịch và email; chiều thứ Sáu tổng kết tuần.": "For example: every morning at 8 summarize calendar and email; Friday afternoon wrap up the week.",
  "lần tới": "next", "đã tắt": "off", "lần chạy": "runs", "Chạy ngay": "Run now",
  "Đang chạy, kết quả sẽ vào Autopilot": "Running, the result will arrive in Autopilot",
  "Đã xóa tác vụ": "Task deleted",
  "Sửa tác vụ": "Edit task",
  "Synchro tự chạy yêu cầu này theo lịch, kể cả khi bạn không mở trang. Kết quả vào Autopilot.":
    "Synchro runs this request on schedule, even when you're not on the page. Results arrive in Autopilot.",
  "Tên": "Name", "Yêu cầu": "Request", "Lịch chạy": "Schedule", "Vào": "On", "Lúc": "At", "Đã tạm dừng trên Chrome": "Paused in Chrome", "Đang tạm dừng trên Chrome": "Paused in Chrome", "Giờ chạy": "Run time", "Chọn giờ": "Pick a time", "Giờ": "Hour", "Phút": "Minute", "Giờ theo múi giờ": "Times in time zone", "Lưu": "Save", "Chạy": "Run", "Hẹn lịch": "Schedule",
  "Một lần, chạy ngay": "Once, run now", "Một lần": "Once", "Mỗi giờ": "Every hour", "Mỗi ngày": "Every day", "Mỗi tuần": "Every week", "Mỗi ngày lúc": "Every day at", "hằng tuần lúc": "weekly at",
  "Chủ nhật": "Sunday", "Thứ Hai": "Monday", "Thứ Ba": "Tuesday", "Thứ Tư": "Wednesday", "Thứ Năm": "Thursday", "Thứ Sáu": "Friday", "Thứ Bảy": "Saturday",
  "Bản tin buổi sáng": "Morning briefing", "Tổng kết tuần": "Weekly wrap-up", "Theo dõi đối thủ": "Competitor watch", "Ví dụ: Bản tin buổi sáng": "For example: Morning briefing",
  "Viết như khi nhắn cho Synchro. Connector đã kết nối (email, lịch…) được dùng như trong chat.": "Write it like a chat message. Connected connectors (email, calendar…) work as in chat.",
  "Đã lưu tác vụ": "Task saved", "Đã tạo tác vụ, sẽ chạy trong vòng một phút": "Task created, it will run within a minute", "Đã hẹn tác vụ": "Task scheduled",
  "Tác vụ nền đã chạy xong. Mở Autopilot để xem kết quả.":
    "A background task finished. Open Autopilot to see the result.",
  "Tác vụ nền": "Background task",
});
// Bộ não công ty
Object.assign(VI2EN, {
  "Tri thức": "Knowledge", "Tài liệu": "Documents", "Trí nhớ nhóm": "Team memory", "Thử tìm": "Try a search", "Riêng tôi": "Only me", "Nguồn": "Sources",
  "Synchro tự tìm trong kho này mỗi khi bạn hỏi và trả lời kèm nguồn [1], [2]. Tài liệu của cả tổ chức do quản trị viên thêm, mọi người cùng dùng.": "Synchro searches this library whenever you ask and answers with sources [1], [2]. Organization documents are added by admins and shared with everyone.",
  "Dán văn bản": "Paste text", "Tải tài liệu lên": "Upload documents", "Kho tài liệu đang trống": "The library is empty", "ký tự": "characters", "đoạn": "passages", "Ghi nhớ": "Remember",
  "Tải lên quy trình, chính sách, hợp đồng mẫu, tài liệu sản phẩm… (PDF, Word, Excel, văn bản). Synchro sẽ trả lời dựa trên chúng và ghi rõ nguồn.": "Upload processes, policies, contract templates, product docs… (PDF, Word, Excel, text). Synchro will answer from them and cite the source.",
  "Chưa có trí nhớ nào": "No memories yet", "Những điều Synchro nên luôn nhớ khi làm việc với bạn hoặc cả tổ chức: quy ước, văn phong, tên viết tắt, người phụ trách…": "Things Synchro should always remember for you or your organization: conventions, tone, abbreviations, owners…",
  "Gõ câu hỏi để xem Synchro tìm thấy đoạn nào": "Type a question to see which passages Synchro finds", "Tìm": "Search", "Không tìm thấy đoạn nào liên quan.": "No relevant passages found.",
  "Dán văn bản vào kho": "Paste text into the library", "Tên tài liệu": "Document name", "Nội dung": "Content", "Thêm vào kho": "Add to library", "Đang đọc": "Reading", "Đã thêm": "Added", "Đã thêm tài liệu": "Document added", "Đang lưu…": "Saving…",
});
// Cuộc họp
Object.assign(VI2EN, {
  "Cuộc họp": "Meetings", "Cuộc họp mới": "New meeting", "Chưa có cuộc họp nào": "No meetings yet", "Tệp ghi âm": "Recording", "Dán ghi chép": "Paste notes", "Tên cuộc họp": "Meeting name", "Ngày họp": "Date",
  "Synchro chép lời (nếu là tệp ghi âm), lập biên bản và tách việc cần làm kèm người phụ trách, hạn chót.": "Synchro transcribes (for recordings), writes the minutes and pulls out action items with owners and due dates.",
  "Tải tệp ghi âm cuộc họp hoặc dán ghi chép: Synchro lập biên bản, tách việc cần làm, người phụ trách, hạn chót và nhắc khi đến hạn.": "Upload a meeting recording or paste notes: Synchro writes the minutes, pulls out action items, owners and due dates, and reminds you when they're due.",
  "Chọn tệp ghi âm": "Choose a recording", "MP3, M4A, WAV, MP4… tối đa 100 MB": "MP3, M4A, WAV, MP4… up to 100 MB", "Nội dung cuộc họp": "Meeting content", "Dán bản chép lời hoặc ghi chép nhanh trong cuộc họp": "Paste a transcript or quick notes from the meeting",
  "Lập biên bản": "Write minutes", "Đang xử lý cuộc họp ở nền": "Processing the meeting in the background", "Đang chép lời…": "Transcribing…", "Đang lập biên bản…": "Writing minutes…",
  "Bạn có thể rời trang, Synchro vẫn xử lý ở nền.": "You can leave this page; Synchro keeps working in the background.", "Tất cả cuộc họp": "All meetings", "chép lời bằng": "transcribed with",
  "Biên bản": "Minutes", "Việc cần làm": "Action items", "Bản ghi": "Transcript", "Biên bản Word": "Minutes (Word)", "Hỏi tiếp trong chat": "Continue in chat",
  "Thành phần": "Attendees", "Nội dung chính": "Key points", "Quyết định": "Decisions", "Câu hỏi còn mở": "Open questions", "Người phụ trách": "Owner", "hạn": "due", "việc": "items", "đã xong": "done",
  "Cuộc họp không có việc cần làm nào.": "This meeting has no action items.",
  "Đến hạn mà chưa xong, Synchro gửi lời nhắc vào Autopilot lúc 8 giờ sáng.":
    "When an item is due and not done, Synchro sends a reminder to Autopilot at 8 am.",
  "Mở cuộc họp": "Open meeting", "Đã tải biên bản": "Minutes downloaded",
  "Máy chủ chưa có dịch vụ chép lời (cần khóa ElevenLabs hoặc OpenAI ở Cài đặt → Providers). Hãy dán nội dung cuộc họp.": "The server has no transcription service yet (needs an ElevenLabs or OpenAI key in Settings → Providers). Paste the meeting content instead.",
});
// Bảng lệnh ⌘K, điểm skill, lưu cách làm thành skill
Object.assign(VI2EN, {
  "Bảng lệnh": "Command palette", "Tìm lệnh, đoạn chat, artifact, skill, tài liệu…": "Search commands, chats, artifacts, skills, documents…", "Lệnh": "Commands",
  "Artifact và ứng dụng": "Artifacts and apps", "Skill và thư viện": "Skills and libraries", "Tri thức và cuộc họp": "Knowledge and meetings",
  "Ứng dụng của tổ chức": "Organization app", "Tài liệu của tổ chức": "Organization document", "Tài liệu riêng": "Private document",
  "chọn": "select", "mở": "open", "đóng": "close", "Kết nối": "Connect", "Dự án": "Projects", "Chuyển sang giao diện sáng": "Switch to light theme",
  "Chuyển sang giao diện tối": "Switch to dark theme", "Ẩn / hiện thanh bên": "Toggle sidebar",
  "Đây là một lời dặn lâu dài.": "This sounds like a standing instruction.", "Lưu thành skill": "Save as skill", "Bỏ qua gợi ý": "Dismiss suggestion",
  "Lưu cách làm thành skill": "Save this as a skill", "Synchro sẽ tự đọc skill này khi yêu cầu có liên quan, ở mọi đoạn chat. Bạn tắt hoặc sửa nó trong Kho kỹ năng.": "Synchro will read this skill whenever a request is related, in every chat. Turn it off or edit it in Skill Hub.",
  "Lời dặn tìm thấy": "Instructions found", "Tên skill": "Skill name", "Chỉ dùng chữ thường không dấu, số và dấu gạch ngang.": "Use only lowercase letters, numbers and hyphens.",
  "Khi nào dùng": "When to use", "Hủy": "Cancel", "Đang lưu…": "Saving…", "Lưu phiên bản mới": "Save new version", "Lưu skill": "Save skill", "Không lưu được skill": "Couldn't save the skill",
});
RULES_EN.push(
  [/^Bạn đã dặn điều này (\d+) lần\.$/, (m) => `You've asked for this ${m[1]} times.`],
  [/^Đã lưu skill (.+)$/, (m) => `Saved skill ${m[1]}`],
  [/^Đã có skill tên (.+)\. Lưu sẽ tạo phiên bản mới v(\d+); bản cũ vẫn khôi phục được\.$/, (m) => `A skill named ${m[1]} already exists. Saving creates version v${m[2]}; older versions can still be restored.`],
);
// Thẻ hỏi lại, bảng tương tác, bình luận và cộng tác trên ứng dụng
Object.assign(VI2EN, {
  "Đang soạn câu hỏi…": "Writing questions…", "Synchro cần bạn chọn": "Synchro needs your input", "Đã gửi lựa chọn": "Answer sent", "Câu hỏi của Synchro": "Synchro's questions",
  "chọn được nhiều": "pick any", "Ý khác…": "Something else…", "Bỏ qua, cứ làm đi": "Skip, just go ahead", "Bạn tự chọn phương án hợp lý nhất và làm luôn.": "Pick whatever makes the most sense and go ahead.",
  "Đã chép bảng, dán vào Excel hoặc Google Sheets được ngay": "Table copied, paste it straight into Excel or Google Sheets", "Không chép được": "Couldn't copy",
  "Chép bảng": "Copy table", "Tải CSV": "Download CSV", "Chép bảng (dán vào Excel, Sheets)": "Copy table (paste into Excel, Sheets)", "Bấm để sắp xếp": "Click to sort",
  "Đang xem": "Viewing", "đang xem cùng bạn": "is here with you", "người đang xem cùng bạn": "people are here with you", "Bình luận": "Comments",
  "Chưa có bình luận. Góp ý cho ứng dụng, gõ @ để nhắc đồng nghiệp.": "No comments yet. Leave feedback on the app, type @ to mention a colleague.",
  "Ẩn bình luận đã xử lý": "Hide resolved comments", "Xem bình luận đã xử lý": "Show resolved comments", "Viết bình luận… gõ @ để nhắc tên": "Write a comment… type @ to mention",
  "Gửi bình luận": "Send comment", "Đã gửi, người được nhắc sẽ nhận thông báo": "Sent, the people you mentioned will be notified", "Không thực hiện được": "Couldn't do that",
  "Mở lại": "Reopen", "Đánh dấu đã xử lý": "Mark as resolved", "Xóa bình luận": "Delete comment", "Mở bình luận": "Open comments",
});
RULES_EN.push(
  [/^(.+) nhắc bạn trong (.+)$/, (m) => `${m[1]} mentioned you in ${m[2]}`],
  [/^(.+) bình luận trong (.+)$/, (m) => `${m[1]} commented in ${m[2]}`],
);
Object.assign(VI2EN, {
  "Synchro đang khởi động lại để cập nhật. Thử lại sau vài giây.": "Synchro is restarting for an update. Try again in a few seconds.",
  "Máy chủ phản hồi quá lâu. Thử lại sau ít phút.": "The server took too long to respond. Try again in a few minutes.",
});
Object.assign(VI2EN, {
  "Không mở được phiên giọng nói ElevenLabs. Tạm thời dùng giọng của trình duyệt.": "Couldn't open an ElevenLabs voice session. Using the browser's voice for now.",
});
RULES_EN.push([/^Khóa ElevenLabs chưa được cấp quyền (.+)\. Vào elevenlabs\.io → API keys, sửa khóa và bật quyền này \(hoặc dùng khóa không giới hạn\)\. Tạm thời dùng giọng của trình duyệt\.$/,
  (m) => `The ElevenLabs key doesn't have the ${m[1] === "cần cho trò chuyện bằng giọng nói" ? "permission voice conversation needs" : `${m[1]} permission`}. On elevenlabs.io → API keys, edit the key and turn it on (or use an unrestricted key). Using the browser's voice for now.`]);
// Nhật ký làm việc, nhắn thêm khi đang chạy, chế độ Tự động (model, effort, Code), GitHub trong Dự án, giọng nói trong chat.
Object.assign(VI2EN, {
  "công cụ": "tools", "lỗi": "failed", "Đang ghép vào việc đang làm": "Adding to the current task", "Gửi sau khi xong": "Send when done", "Bỏ tin chờ gửi": "Remove queued message",
  "Danh sách việc": "Tasks", "Bạn nhắn thêm": "You added",
  "Đã thêm vào việc đang làm": "Added to the task in progress",
  "Sẽ thêm vào việc đang làm": "Will be added to the task in progress",
  "Đã dừng. Tin nhắn thêm chưa gửi được giữ lại trong ô soạn tin.":
    "Stopped. Your unsent follow-up is back in the message box.",
  "Sẽ đọc khi xong bước này": "Will be read when this step finishes",
  "Nhắn thêm: ↵ ghép vào việc đang làm, ⌘↵ gửi sau khi xong": "Add a message: ↵ adds it to the current task, ⌘↵ sends it when done", "Gửi thêm": "Send",
  "Synchro chưa được kết nối với model nào. Quản trị viên vào Cài đặt → Providers để đăng nhập gói Claude / ChatGPT / Gemini / Grok hoặc thêm khóa API.": "Synchro isn't connected to any model. An admin can sign in to a Claude / ChatGPT / Gemini / Grok plan or add an API key in Settings → Providers.",
  "Synchro tự chọn và chuyển giai đoạn": "Synchro picks and switches phases on its own",
  "Tự lập kế hoạch, viết code hay gỡ lỗi theo từng việc, và chuyển qua lại khi đang làm.": "Plans, codes or debugs as each task needs, and switches between them while working.",
  "Chọn qua mọi hãng đã kết nối (Claude, ChatGPT, Gemini, Grok, DeepSeek): việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó": "Picks across every connected provider (Claude, ChatGPT, Gemini, Grok, DeepSeek): quick models for easy tasks, the strongest model suited to the job for hard ones",
  "Việc dễ trả lời nhanh, việc khó suy nghĩ kỹ": "Answers easy tasks fast and thinks harder on difficult ones",
  "4 chế độ làm việc": "4 working modes", "Chọn bằng nút chế độ cạnh khung chat. Mặc định là Tự động.": "Pick one with the mode button next to the chat box. Auto is the default.",
  "Synchro tự lập kế hoạch khi việc lớn, viết code khi việc đã rõ, gỡ lỗi khi gặp lỗi, và chuyển qua lại ngay trong một lượt (ví dụ viết xong chạy thử thấy lỗi thì sửa luôn). Các giai đoạn đã đi qua hiện ở đầu câu trả lời.": "Synchro plans for big tasks, writes code when the task is clear, debugs when something breaks, and switches within a single turn (for example, it fixes errors it finds while testing). The phases it went through appear at the top of the answer.",
  "Không chụp được màn hình": "Couldn't capture the screen", "Trình duyệt này không hỗ trợ chụp màn hình": "This browser can't capture the screen", "Đã đính kèm ảnh chụp màn hình": "Screenshot attached",
  "Đoạn chat mới không thuộc dự án nào": "The new chat won't belong to a project", "Tạo dự án để thêm vào": "Create a project to add to",
  "Thêm từ GitHub": "Add from GitHub", "Đang kiểm tra kết nối GitHub…": "Checking the GitHub connection…", "Máy chủ chưa cấu hình đăng nhập GitHub (GITHUB_CLIENT_ID).": "The server isn't set up for GitHub sign-in (GITHUB_CLIENT_ID).",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng Levitate (cần cho GitHub).": "An admin hasn't allowed your account to use Levitate (needed for GitHub).",
  "Kết nối tài khoản GitHub để chọn repo. Synchro chỉ đọc các tệp bạn chọn.": "Connect your GitHub account to pick a repo. Synchro only reads the files you choose.", "Kết nối GitHub": "Connect GitHub",
  "Đang chờ GitHub…": "Waiting for GitHub…", "Tìm repo…": "Search repos…", "Đang tải repo…": "Loading repos…", "Không có repo khớp.": "No matching repos.", "Repo khác": "Other repo", "Lọc tệp…": "Filter files…",
  "Đang đọc cây thư mục…": "Reading the file tree…", "Không đọc được trạng thái GitHub.": "Couldn't read the GitHub status.", "Không lấy được tệp nào.": "Couldn't fetch any files.", "Đang lấy tệp…": "Fetching files…", "Riêng tư": "Private",
  "Kết nối GitHub đã hết hạn. Hãy kết nối lại.": "The GitHub connection is no longer valid. Please reconnect.",
  "Đã hết giờ chép lời của gói ElevenLabs.": "Your ElevenLabs plan is out of transcription hours.", "Phiên chép lời hết hạn, hãy bật lại micro.": "The transcription session expired; turn the mic on again.",
  "Không nối được tới ElevenLabs để chép lời.": "Couldn't connect to ElevenLabs for transcription.", "Không mở được chép lời trực tiếp.": "Couldn't start live transcription.",
  "Đã hết phút trò chuyện thời gian thực của gói ElevenLabs. Tạm thời Synchro nghe bằng Scribe và đọc bằng giọng ElevenLabs.": "Your ElevenLabs plan is out of real-time conversation minutes. For now Synchro listens with Scribe and speaks with an ElevenLabs voice.",
  "Không mở được phiên giọng nói ElevenLabs. Tạm thời Synchro nghe bằng Scribe và đọc bằng giọng ElevenLabs.": "Couldn't open an ElevenLabs voice session. For now Synchro listens with Scribe and speaks with an ElevenLabs voice.",
  "Không mở được phiên giọng nói ElevenLabs. Tạm thời dùng giọng của trình duyệt.": "Couldn't open an ElevenLabs voice session. Using the browser's voice for now.",
});
RULES_EN.push(
  [/^Đã thêm vào "(.+)"$/, (m) => `Added to "${m[1]}"`],
  [/^Đoạn chat mới sẽ nằm trong "(.+)"$/, (m) => `The new chat will be in "${m[1]}"`],
  [/^Đã thêm (\d+) tệp từ (.+)$/, (m) => `Added ${m[1]} file${m[1] === "1" ? "" : "s"} from ${m[2]}`],
  [/^Thêm (\d+) tệp$/, (m) => `Add ${m[1]} file${m[1] === "1" ? "" : "s"}`],
  // Dòng tiến trình của chế độ Tự động: "Tự động chọn <model> · việc <loại việc> · nỗ lực <mức>".
  [/^Tự động chọn (.+) · việc (.+) · nỗ lực (.+)$/, (m) => `Auto picked ${m[1]} · ${({ "trò chuyện": "chat", "hỏi đáp": "Q&A", "học ngôn ngữ": "language help", "dịch": "translation", "tóm tắt": "summary", "viết": "writing", "viết code": "coding", "gỡ lỗi": "debugging", "suy luận": "reasoning", "phân tích": "analysis", "tạo sản phẩm": "building", "thao tác nhiều bước": "multi-step action", "đọc ảnh": "image reading", "tài liệu dài": "long document", "số liệu": "data" } as Record<string, string>)[m[2]] ?? m[2]} · effort ${({ "thấp": "low", "trung bình": "medium", "cao": "high", "cao hơn": "extra high", "tối đa": "max" } as Record<string, string>)[m[3]] ?? m[3]}`],
  [/^Đang chờ (\d+) giây rồi thử lại$/, (m) => `Waiting ${m[1]} ${m[1] === "1" ? "second" : "seconds"}, then retrying`],
  [/^Tự động chọn (.+) · nỗ lực (.+)$/, (m) => `Auto picked ${m[1]} · effort ${m[2]}`],
  [/^(.+) đang bận, chuyển sang (.+)$/, (m) => `${m[1]} is busy, switching to ${m[2]}`],
  // Tự động đã chuyển model trong lượt (chatengine.ts chatPost: switched).
  [/^(.+) (đã hết hạn mức|đang giới hạn tốc độ|cần đăng nhập lại|đang chạy lượt khác|không phản hồi|đang gặp lỗi), nên Synchro đã trả lời bằng (.+)\.$/, (m) => `${m[1]} ${({ "đã hết hạn mức": "hit its limit", "đang giới hạn tốc độ": "is rate limiting", "cần đăng nhập lại": "needs you to sign in again", "đang chạy lượt khác": "is busy with another reply", "không phản hồi": "didn't respond", "đang gặp lỗi": "is having problems" } as Record<string, string>)[m[2]]}, so Synchro answered with ${m[3]}.`],
  [/^(.+) (đã hết hạn mức|đang giới hạn tốc độ|cần đăng nhập lại|đang chạy lượt khác|không phản hồi|đang gặp lỗi), chuyển sang (.+)$/, (m) => `${m[1]} ${({ "đã hết hạn mức": "hit its limit", "đang giới hạn tốc độ": "is rate limiting", "cần đăng nhập lại": "needs you to sign in again", "đang chạy lượt khác": "is busy with another reply", "không phản hồi": "isn't responding", "đang gặp lỗi": "ran into an error" } as Record<string, string>)[m[2]]}, switching to ${m[3]}`],
  [/^Đang chờ (\d+) giây rồi thử lại$/, (m) => `Waiting ${m[1]} seconds, then trying again`],
  [/^Máy chủ khởi động lại khi lượt này đang chạy\. Lượt đã bắt đầu: (.+)\. Synchro không tự chạy lại để tránh làm hai lần\. Hãy kiểm tra kết quả rồi nhắn tiếp nếu cần\.$/, (m) => `The server restarted while this reply was running. It had already started: ${m[1]}. Synchro won't rerun it automatically, to avoid doing the work twice. Check the result and send a follow-up if needed.`],
  [/^Chép lời: (.+)$/, (m) => `Transcription: ${m[1]}`],
  // Lần chạy code phải xếp hàng (server/coderun.ts queueNote).
  [/^Lần chạy code đã xếp hàng ở vị trí (\d+), chờ (\d+) giây$/, (m) => `The code run was queued at position ${m[1]}, waited ${m[2]} ${m[2] === "1" ? "second" : "seconds"}`],
  [/^Lần chạy code đã chờ (\d+) giây vì máy chủ đang bận$/, (m) => `The code run waited ${m[1]} ${m[1] === "1" ? "second" : "seconds"} because the server was busy`],
  // Đang xếp hàng, báo trong lúc chờ (server/coderun.ts queueLiveNote, W23-4).
  [/^Lần dựng video đang xếp hàng ở vị trí (\d+), chờ video khác dựng xong$/, (m) => `The video render is queued at position ${m[1]}, waiting for another render to finish`],
  [/^Lần chạy code đang chờ máy chủ đủ bộ nhớ, vị trí (\d+) trong hàng$/, (m) => `The code run is waiting for server memory, position ${m[1]} in the queue`],
  [/^Lần chạy code đang xếp hàng ở vị trí (\d+) vì máy chủ đang bận$/, (m) => `The code run is queued at position ${m[1]} because the server is busy`],
);
// Giao diện tiếng Anh: chữ tiếng Việt còn thiếu bản dịch (rà bằng tools/i18n-audit.mjs).
Object.assign(VI2EN, {
  // Chat, gói, phản biện
  "giờ": "h", "phút": "min", "Đã xóa phiên code": "Code session deleted", "Đã tắt chế độ ẩn danh": "Incognito mode turned off", "Cài thư viện": "Install library", "trình bày": "presentation",
  "Các tin phía trên đã được nén thành bản tóm tắt; model nhận bản tóm tắt thay cho chúng.": "The messages above were compacted into a summary; the model gets the summary instead.",
  "Chế độ Tự động đã chọn model này": "Auto mode picked this model",
  "Chạy lại bằng model khác": "Run again with another model",
  "Đang tạo tiếp…": "Still writing…",
  "Rẽ nhánh từ đây": "Branch from here",
  "Đã rẽ nhánh thành đoạn chat mới, đoạn chat gốc giữ nguyên": "Branched into a new chat. The original chat is unchanged",
  "Mất kết nối tới Synchro quá lâu. Câu trả lời vẫn chạy ở máy chủ: tải lại trang để xem tiếp.": "Lost the connection to Synchro for too long. The reply is still running on the server: reload the page to keep reading.",
  "Chọn connector": "Choose a connector",
  "Dùng connector cho tin này": "Use a connector for this message",
  "Không có connector nào khớp · Quản lý connectors": "No matching connector · Manage connectors",
  "Chưa kết nối connector nào · Quản lý connectors": "No connectors yet · Manage connectors",
  "Đã hết hạn mức API của bạn trên Synchro, nên Tự động đang dùng gói đã kết nối (Claude, ChatGPT, Gemini, Grok) thay vì khóa chat.": "You've used up your API allowance on Synchro, so Auto is using your connected plans (Claude, ChatGPT, Gemini, Grok) instead of locking chat.",
  "Thử lại ngay": "Try again now",
  "Công cụ đang xử lý lượng dữ liệu lớn, vui lòng đợi thêm…": "The tool is working through a lot of data, please wait a little longer…",
  "Cuộn xuống phần đang tạo": "Scroll down to the reply being written",
  "Vẫn để Tự động, chỉ không dùng model vừa trả lời": "Stays on Auto, just skips the model that answered",
  "Đăng nhập gói Claude, ChatGPT, Gemini hoặc Grok của bạn, hoặc nhập khóa API dùng chung.": "Sign in with your Claude, ChatGPT, Gemini or Grok plan, or add a shared API key.",
  "Đăng nhập gói Claude, ChatGPT, Gemini hoặc Grok của bạn để bắt đầu.": "Sign in with your Claude, ChatGPT, Gemini or Grok plan to get started.",
  "Quay lại gói": "Back to my plan", "Gói cần đăng nhập lại ở Cài đặt → Providers.": "Your plan needs you to sign in again in Settings → Providers.", "Dùng khóa API dùng chung": "Use the shared API key",
  "Từ gói của bạn": "From your plan", "nội dung đang hiện": "current content", "vị trí": "position",
  "cho tới khi gói dùng lại được": "until your plan is available again", "Dùng khóa API": "Use API key", "Hội đồng phản biện chưa trả lời được.": "The review panel could not answer.",
  "Không áp được bản sửa này. Hãy nhờ Synchro sửa trong khung chat.": "This fix could not be applied. Ask Synchro to fix it in the chat.",
  "Đã áp dụng bản sửa của hội đồng phản biện": "Applied the review panel's fix", "Đã áp dụng bản sửa, tạo phiên bản mới": "Fix applied as a new version",
  "Synchro chưa được kết nối với model nào. Đăng nhập gói Claude, ChatGPT, Gemini hoặc Grok ở Cài đặt → Providers, hoặc nhập khóa API.": "Synchro is not connected to any model. Sign in with your Claude, ChatGPT, Gemini or Grok plan in Settings → Providers, or add an API key.",
  "Phản biện": "Review", "Đang phản biện": "Reviewing", "Phản biện lỗi, thử lại": "Review failed, try again", "Ổn": "Looks good", "vấn đề": "issues", "Áp dụng sửa": "Apply fix", "Ẩn bản sửa": "Hide fix", "Xem bản sửa": "View fix", "Bỏ qua": "Dismiss",
  // Giọng nói
  "Việc này lâu hơn dự kiến, kết quả sẽ hiện trong khung chat.": "This is taking longer than expected. The answer will appear in the chat.",
  "Synchro còn đang làm việc trước đó; hãy nhờ lại sau khi xong.": "Synchro is still working on the previous request; ask again when it's done.",
  "Đang làm việc…": "Working…", "Đang trả lời mà bạn nói thì Synchro dừng lại để nghe": "If you talk while Synchro is answering, it stops to listen",
  "Nói chen để ngắt": "Talk to interrupt", "Kết quả đầy đủ sẽ có trong khung chat": "The full answer will be in the chat", "Nói chen hoặc chạm vào sóng để ngắt lời": "Talk or tap the wave to interrupt",
  // Speech
  "Biến đổi giọng bạn đã thiết kế hoặc nhân bản bằng câu mô tả để ra giọng mới.": "Transform a voice you designed or cloned with a description to get a new voice.",
  "Cần có ít nhất một giọng tự tạo.": "You need at least one voice you created.", "lượt nhân bản": "clones", "Bản": "Take",
  "Để giọng giống nhất, hãy cung cấp khoảng 3 phút âm thanh rõ.": "For the closest match, provide about 3 minutes of clear audio.", "Tốt nhất với 30 phút đến 2 giờ âm thanh.": "Best with 30 minutes to 2 hours of audio.",
  "và tạo giọng mới của riêng bạn": "and create new voices of your own", "Dừng ·": "Stop ·", "bộ lọc": "filters", "chỗ lưu giọng của gói": "voice slots on the", ". Nghe thử miễn phí, không tốn credit.": " plan. Previews are free and use no credits.",
  "thực thể ·": "entities ·", "Đã lưu bản chép lời": "Transcript saved", "… Synchro tự cập nhật khi xong.": "… Synchro updates it when done.",
  "lồng tiếng có watermark (ElevenLabs bắt buộc). Gói Starter trở lên tắt được.": "dubs carry a watermark (required by ElevenLabs). Starter and above can turn it off.",
  "· giảm 50%": "· 50% off", "· vượt số credit còn lại": "· more than your remaining credits",
  "Giọng này lấy từ Thư viện ElevenLabs, gói Free không dùng được qua API. Hãy chọn một giọng khác.": "This voice comes from the ElevenLabs Voice Library, which the Free plan can't use through the API. Pick another voice.",
  "Gói ElevenLabs Free không dùng được giọng Thư viện qua API.": "The ElevenLabs Free plan can't use Voice Library voices through the API.",
  // Thanh toán, dự án, artifact, tiện ích
  "/ tháng": "/ month", "Đây là bản demo, chưa có thanh toán thật": "Payments are not available yet", "Đang chuyển": "Redirecting", "… (tệp quét sẽ qua OCR, có thể mất ~1 phút)": "… (scanned files go through OCR, this can take about a minute)",
  "% dung lượng dự án": "% of project capacity", "Đã chọn": "Selected", "tệp ·": "files ·", "· tối đa 80 tệp, 2 MB": "· up to 80 files, 2 MB",
  "Đúng thể thức Nghị định 30/2020": "Follows Decree 30/2020 format", "Nội dung có cấu trúc": "Structured content", "So sánh với bản trước": "Compare with previous version", "Chỉ và sửa": "Point and edit",
  "Bấm vào phần muốn sửa trong khung xem trước. Lần sau chỉ cần giữ Alt (⌥) rồi bấm.": "Click the part you want to change in the preview. Next time just hold Alt (⌥) and click.", "Dòng": "Line",
  "JSON không hợp lệ": "Invalid JSON", "Không có dữ liệu": "No data", "Không có cột số liệu": "No numeric columns", "Gỡ ứng dụng": "Remove app", "Chép đường dẫn": "Copy link", "Bật lịch": "Turn on schedule", "Xóa tác vụ": "Delete task",
  "Tải ứng dụng – Synchro": "Download apps – Synchro", "Synchro cho macOS, Windows, iPhone và Android.": "Synchro for macOS, Windows, iPhone and Android.",
  // Khối code, kiểm tra gói, regex, cron
  "đang kiểm tra": "checking", "đã xác minh": "verified", "đã lỗi thời": "deprecated", "không tồn tại — có thể AI bịa ra": "doesn't exist — the AI may have made it up", "không kiểm tra được": "couldn't check",
  "Mở ảnh ở tab mới": "Open image in a new tab",
  "Model phản biện trả lời không đọc được": "The reviewing model's reply could not be read",
  "📊 Vẽ sơ đồ": "📊 Draw diagram", "Đặt lại": "Reset", "Không vẽ được:": "Couldn't draw:", "Lần chạy kế:": "Next run:", "Thử regex": "Try regex", "Chuỗi mẫu để kiểm tra…": "Sample text to test…", "Regex không hợp lệ": "Invalid regex",
  "kết quả": "matches", "Có thể tối ưu thêm": "Can be optimized", "So sánh với phiên bản trước": "Compare with previous version", "Chưa có phiên bản trước để so sánh": "No previous version to compare",
  "Chạy thử": "Run", "Mở trong khung soạn thảo": "Open in editor", "Sao chép đường dẫn": "Copy path", "Đã sao chép đường dẫn:": "Copied path:", "⚡ Đã tự ghép với tệp gốc · 0 token": "⚡ Merged into the original file · 0 tokens",
  "Một số đoạn code đã được ẩn.": "Some code is collapsed.", "⚡ Bung đoạn code bị ẩn": "⚡ Expand collapsed code", "Đã chấp nhận thay đổi": "Changes accepted", "✓ Chấp nhận": "✓ Accept", "✕ Từ chối": "✕ Reject", "Đã từ chối thay đổi": "Changes rejected",
  // Synchro Code: nhật ký làm việc
  "Đang suy nghĩ": "Thinking", "Workspace chưa sẵn sàng": "Workspace is not ready", "Kết nối repo GitHub vào phiên này": "Connect a GitHub repo to this session", "Dùng skill": "Use skill", "Đọc file skill": "Read skill file",
  "Tìm skill": "Find skill", "Chạy script skill": "Run skill script", "Đã kết nối": "Connected", "chạy lệnh": "ran a command", "đọc file": "read a file", "sửa file": "edited a file", "xem thư mục": "listed a folder", "tìm trong code": "searched the code",
  "owner/repo hoặc https://github.com/owner/repo": "owner/repo or https://github.com/owner/repo", "mở trang": "opened a page", "đọc trang": "read the page", "chụp trang": "took a screenshot", "gõ": "typed", "nhấn phím": "pressed a key",
  "cuộn trang": "scrolled", "mở khung": "opened a pane", "cập nhật danh sách việc": "updated the task list", "đọc skill": "read a skill", "đọc file skill": "read a skill file", "tìm skill": "searched skills", "chạy script": "ran a script",
  "sửa": "edit", "mở khung làm việc": "opened a pane", "Đã": "Done", "Ảnh chụp màn hình": "Screenshot",
  // Bàn trộn ngữ cảnh
  "Bàn trộn ngữ cảnh": "Context mixer", "Ngữ cảnh của lượt tiếp theo": "Context for the next turn", "Ước tính": "Estimate", "Ngữ cảnh đã lớn: trả lời chậm hơn và tốn hơn. Nén lịch sử để gọn lại.": "The context is large: replies are slower and cost more. Compact the history to slim it down.",
  "Đính kèm tệp vào đoạn chat rồi ghim để tệp luôn có trong ngữ cảnh.": "Attach a file to the chat, then pin it to keep it in context.", "Toàn bộ": "All", "Bỏ nén": "Uncompact", "Tóm tắt các lượt cũ (giữ 4 tin gần nhất)": "Summarize older turns (keep the 4 latest messages)",
  "Nén lịch sử": "Compact history", "Không gửi": "Not sent", "tin cũ hơn (theo lựa chọn ở trên).": "older messages (per the setting above).", "Skill, connector, công cụ": "Skills, connectors, tools", "Tài liệu ghim": "Pinned documents",
  "Tóm tắt đã nén": "Compacted summary", "Kết quả công cụ (tóm tắt)": "Tool results (summary)", "Artifact hiện tại": "Current artifact", "Gợi ý skill theo câu hỏi": "Skill hints for the question", "Cố định": "Fixed",
  "Giữ nguyên giữa các lượt, đọc lại từ bộ đệm nên rẻ": "Stays the same between turns and is read from cache, so it's cheap", "Các lượt trước của đoạn chat": "Earlier turns of the chat", "Thay đổi mỗi lượt": "Changes every turn",
  "Ở cuối prompt, bật tắt không làm mất bộ đệm": "At the end of the prompt; toggling doesn't break the cache", "Model không trả về bản tóm tắt.": "The model didn't return a summary.", "Đã nén các lượt cũ thành bản tóm tắt": "Compacted older turns into a summary",
  "Tệp này không còn trong phiên làm việc. Hãy đính kèm lại rồi ghim.": "This file is no longer in the session. Attach it again and pin it.", "Tài liệu ghim đã gần đầy (tối đa khoảng 200.000 ký tự). Hãy bỏ ghim bớt.": "Pinned documents are almost full (about 200,000 characters max). Unpin some.",
  "Đã ghim tài liệu vào ngữ cảnh của đoạn chat": "Pinned the document to the chat's context",
  // Mức dùng
  "Hằng tuần · giới hạn theo model": "Weekly · model limit",
  "Tín dụng sử dụng": "Usage credits", "model Claude và GPT": "Claude and GPT models", "Hằng tuần": "Weekly",
  "Mức dùng": "Usage", "Hạn mức gói": "Plan limit",
  "Xem chi tiết mức dùng": "View usage details",
  "Bắt đầu khi bạn gửi tin nhắn": "Starts when you send a message", "Không giới hạn": "Unlimited",
  // Trình duyệt, terminal, git của workspace
  "Tự co giãn": "Responsive", "Máy tính · 1280×800": "Desktop · 1280×800", "Máy tính bảng · 768×1024": "Tablet · 768×1024", "Điện thoại · 390×844": "Phone · 390×844", "Đã xóa dữ liệu duyệt web": "Browsing data cleared",
  "Chưa có hình để lưu": "Nothing to save yet", "Tab mới": "New tab", "Đóng tab": "Close tab", "Tùy chọn trình duyệt": "Browser options", "Đóng trình duyệt": "Close browser", "Mở trong trình duyệt của bạn": "Open in your browser",
  "Sao chép URL": "Copy URL", "Đã sao chép URL": "URL copied", "Lưu ảnh chụp màn hình": "Save screenshot", "Mở file HTML…": "Open HTML file…", "Khung nhìn": "Viewport", "Tự mở trình duyệt khi agent dùng": "Open the browser when the agent uses it",
  "Xóa dữ liệu duyệt web": "Clear browsing data", "Quay lại": "Back", "Tiến tới": "Forward", "Tải lại": "Reload", "Nhập địa chỉ": "Enter address", "Địa chỉ localhost chỉ có trong workspace": "localhost addresses only exist inside the workspace",
  "Đóng terminal": "Close terminal", "Đang tìm server trong workspace…": "Looking for servers in the workspace…", "Đã tìm thấy server đang chạy trong workspace.": "Found servers running in the workspace.", "localhost · cổng": "localhost · port",
  "Chưa có server nào chạy trong workspace. Nhập địa chỉ ở trên, hoặc nhờ agent chạy dự án (vd.": "No server is running in the workspace yet. Enter an address above, or ask the agent to run the project (e.g.",
  "(không có thay đổi)": "(no changes)", "Lưu (⌘S)": "Save (⌘S)", "Làm mới": "Refresh", "Đã dừng workspace (file vẫn được giữ)": "Workspace stopped (files are kept)", "Đang tắt · tự bật khi cần": "Off · starts when needed", "Dừng": "Stop",
  "chưa có phiên": "no session yet", "chưa push": "not pushed", "Chưa dùng git": "Not using git", "Đã khởi tạo git": "Git initialized", "Xem các file thay đổi": "View changed files", "Không có thay đổi": "No changes", "Tiêu đề pull request": "Pull request title",
  "Đã commit": "Committed", "Đã push lên GitHub": "Pushed to GitHub", "Đang push…": "Pushing…", "Đã cập nhật từ GitHub": "Updated from GitHub", "Tên nhánh mới": "New branch name",
  // Synchro Code: khung chat và hướng dẫn
  "Xem lại": "Review", "Viết tin nhắn… gõ @ để chọn tệp, hàm hoặc tài liệu": "Write a message… type @ to pick files, functions or docs", "Tải cả thư mục": "Upload a folder", "Tải tệp .zip": "Upload a .zip",
  "Tải lên mọi loại tệp, không tự lọc. Có thể kéo thả vào khung chat.": "Upload any file type, nothing is filtered. You can drag and drop into the chat.", "Dừng và giữ lại": "Stop and keep", "Dừng & giữ lại": "Stop & keep",
  "Thả tệp, thư mục hoặc .zip để thêm vào ngữ cảnh": "Drop files, folders or a .zip to add them to the context", "Ngữ cảnh phiên chat ·": "Session context ·", "Giải thích đoạn này": "Explain this", "Bạn muốn sửa đoạn này thế nào?": "How do you want to change this?",
  "Mọi thứ bạn cần để làm việc hiệu quả với trợ lý lập trình": "Everything you need to work well with the coding assistant", "Bắt đầu chỉ với 3 bước": "Get started in 3 steps", "Mô tả việc cần làm — Levitate lo phần còn lại.": "Describe the task — Levitate handles the rest.",
  "Mô tả yêu cầu": "Describe the request", "Gõ vào khung chat, nhấn": "Type in the chat box, press", "để gửi,": "to send,", "để xuống dòng.": "for a new line.", "Đính kèm ngữ cảnh": "Attach context", "Nút": "The",
  "để thêm tệp, thư mục hoặc .zip. Có thể kéo thả thẳng vào khung chat.": "button adds files, folders or a .zip. You can also drag them straight into the chat.", "Xem & chạy kết quả": "See & run the result",
  "Code hiện trong khung xem trước, chạy thử ngay và tự sửa lỗi nếu có.": "Code shows in the preview, runs right away and fixes its own errors.", "tạo phiên code mới. Mọi phiên được lưu ở thanh bên theo thứ tự": "starts a new code session. Sessions are kept in the sidebar in the order",
  "Đã ghim → Code → Đoạn chat": "Pinned → Code → Chats", ", đổi tên, ghim hay xóa như hội thoại thường.": ", and you can rename, pin or delete them like chats.", "Nút bên trái": "The button on the left",
  "cho chọn stack có sẵn hoặc tự viết luật riêng (ví dụ “luôn dùng pnpm”). Luật được gắn vào mọi yêu cầu.": "lets you pick a stack or write your own rules (e.g. “always use pnpm”). Rules are added to every request.",
  "Chỉ phân tích cấu trúc và lập kế hoạch từng bước, không viết code. Hợp khi bắt đầu dự án.": "Only analyzes the structure and plans step by step, without writing code. Good for starting a project.",
  "Sinh code hoàn chỉnh, chạy được, kèm ghi chú ngắn.": "Writes complete, runnable code with short notes.", "Đọc kỹ lỗi/log, liệt kê 3 giả thuyết nguyên nhân rồi mới đề xuất cách sửa.": "Reads the error/log carefully, lists 3 likely causes, then proposes a fix.",
  "Chế độ nghiêm ngặt": "Strict mode", "để gửi — Synchro chỉ trả lời đúng yêu cầu, không giải thích thừa.": "to send — Synchro answers exactly what you asked, without extra explanation.", "Lệnh nhanh & nhắc đến": "Quick commands & mentions",
  "hoặc": "or", "vào khung chat để mở menu.": "in the chat box to open the menu.", "Nhắc đến": "Mentions", "Tự chọn các hàm/lớp liên quan nhất trong tệp đã đính kèm (phân tích bằng tree-sitter).": "Picks the most relevant functions/classes from attached files (parsed with tree-sitter).",
  "Dán URL tài liệu, Synchro tải nội dung về làm ngữ cảnh.": "Paste a docs URL and Synchro fetches it as context.", "@tên-tệp": "@file-name", "Nhắc đến một tệp trong ngữ cảnh.": "Mention a file in the context.", "để chọn,": "to pick,", "để chèn vào khung chat.": "to insert into the chat.",
  "Trên Windows/Linux dùng": "On Windows/Linux use", ", trên Mac dùng": ", on Mac use", "Xuống dòng": "New line", "Gửi ở chế độ nghiêm ngặt": "Send in strict mode", "Đang bôi chọn: Inline Edit · Không: bảng lệnh nhanh": "With a selection: Inline Edit · Without: quick commands",
  "Sao chép code block gần nhất": "Copy the latest code block", "Dừng/xóa luồng đang chạy": "Stop/clear the running stream", "Nhảy giữa các code block": "Jump between code blocks", "Chọn mục trong menu / và @": "Pick items in the / and @ menus", "Đóng bảng/menu đang mở": "Close the open panel/menu",
  "Code block & chạy thử": "Code blocks & running", "Mỗi khối code đều có thanh công cụ riêng.": "Every code block has its own toolbar.", "Tên tệp & diff": "File names & diff", "Tên tệp lấy từ dòng": "The file name comes from the", ". Có nút sao chép, tải xuống và": "line. There are copy, download and",
  "Chấp nhận / Từ chối": "Accept / Reject", "thay đổi.": "buttons.", "Ghép code tự động": "Automatic merge", "được tự ghép vào tệp gốc;": "is merged into the original file automatically;", "để xem đầy đủ.": "to see everything.", "trong khung xem trước ·": "in the preview ·",
  "bằng Pyodide ·": "with Pyodide ·", "bằng WebContainer · tùy chọn": "with WebContainer · optional", "Khi chạy lỗi, thanh": "When a run fails, the", "tự sửa và chạy lại tối đa 3 lần.": "bar fixes and reruns it up to 3 times.", "Bôi chọn code": "Select code",
  "Bôi chọn để": "Select to", "(kèm số dòng).": "(with line numbers).", "Sơ đồ Mermaid": "Mermaid diagrams", "Khối": "Blocks", "được vẽ thành sơ đồ, phóng to/thu nhỏ, tải SVG/PNG.": "are drawn as diagrams you can zoom and download as SVG/PNG.",
  "Ngữ cảnh & nhánh hội thoại": "Context & branches", "Kiểm soát những gì Synchro nhìn thấy.": "Control what Synchro sees.", "Hiển thị mức dùng ngữ cảnh. Khi đầy, bấm": "Shows context usage. When it's full, click", "Tóm tắt & Làm gọn luồng chat": "Summarize & compact the chat",
  "Tệp ngữ cảnh": "Context files", "Tắt/bật từng tệp đã đính kèm để tiết kiệm token.": "Turn attached files on or off to save tokens.", "Nhánh hội thoại": "Branches", "Sửa tin nhắn cũ để tạo nhánh mới, chuyển qua lại bằng": "Edit an earlier message to create a branch, switch with",
  "để tìm lịch sử, đổi model/chế độ, xuất": "to search history, switch model/mode, export", "Bảo mật & tiện ích": "Security & utilities", "Synchro tự bảo vệ dữ liệu nhạy cảm của bạn.": "Synchro protects your sensitive data.",
  "API key, token, mật khẩu được thay bằng thẻ": "API keys, tokens and passwords are replaced with", "trước khi gửi và chỉ hiện lại trên máy bạn.": "before sending and only shown again on your device.", "Gói": "Packages",
  "được kiểm tra có tồn tại để phát hiện gói giả.": "are checked to exist so made-up packages are caught.", "Dán nhiều dòng": "Long pastes", "Dán hơn 15 dòng sẽ gom thành thẻ gọn kèm gợi ý hành động.": "Pasting more than 15 lines turns it into a compact card with suggested actions.",
  "Tiện ích": "Utilities", "Giải nghĩa cron, thử regex, huy hiệu độ phức tạp thời gian/bộ nhớ cho thuật toán.": "Cron explanations, regex testing, and time/space complexity badges for algorithms.", "Gõ lệnh: chuyển model/chế độ, tìm lịch sử, xuất .md…": "Type a command: switch model/mode, search history, export .md…",
  "(không có đầu ra)": "(no output)", "dòng": "lines", "Đã chỉnh sửa": "Edited", "Có thể chỉnh sửa trực tiếp": "Editable", "Phiên code": "Code session", "Không kiểm tra được workspace.": "Couldn't check the workspace.", "Luật tùy chỉnh": "Custom rules", "Không có luật": "No rules",
  "Đã dừng": "Stopped", "Không kết nối được agent.": "Couldn't connect to the agent.", "Lệnh & @": "Commands & @", "Code & chạy thử": "Code & run", "Xem nội dung đính kèm": "View attachment", "Bảo mật": "Security", "Đã tạo phiên mới": "New session created",
  "Không đọc được tệp .zip": "Couldn't read the .zip", "Hàm": "Function", "Codebase — tự chọn đoạn liên quan": "Codebase — picks relevant parts", "Dán link tài liệu…": "Paste a docs link…", "Không tải được nội dung, chỉ lưu liên kết": "Couldn't fetch the content, saved the link only",
  "Đã đính kèm log lỗi": "Error log attached", "🔧 Auto-Fix: code chạy bị lỗi": "🔧 Auto-Fix: the code failed", "Đã khôi phục tệp theo nhánh này": "Restored files from this branch", "Tóm tắt & làm gọn luồng chat": "Summarize & compact the chat",
  "Đã làm gọn luồng chat để giải phóng ngữ cảnh": "Compacted the chat to free up context", "Đã xuất cuộc trò chuyện .md": "Exported the conversation as .md", "Chuyển chế độ:": "Switch mode:", "Đổi luật:": "Change rules:", "Đã áp dụng:": "Applied:",
  "Tải về toàn bộ hội thoại": "Download the whole conversation", "Bắt đầu phiên code mới": "Start a new code session", "Tìm:": "Find:", "Nhảy tới tin nhắn này": "Jump to this message", "Đã sao chép code block cuối cùng": "Copied the last code block", "Đã xóa các tệp đính kèm": "Attachments cleared",
  "Trích dẫn: Inline Edit": "Quote: Inline Edit", "Tệp trong ngữ cảnh": "Files in context", "Bật/tắt": "On/off", "Xóa tệp chưa ghim": "Remove unpinned files", "Luật dự án cho phiên này": "Project rules for this session",
  "Tự viết luật riêng, ví dụ: luôn dùng pnpm, comment bằng tiếng Việt…": "Write your own rules, e.g. always use pnpm, comment in English…", "Bỏ luật": "Remove rules", "Đã lưu luật tùy chỉnh": "Custom rules saved",
  "Viết hàm login bằng TypeScript gọi /api/login": "Write a TypeScript login function that calls /api/login", "Tạo demo html có nút bấm để chạy thử": "Make an HTML page with a button to try", "Lập kế hoạch kiến trúc cho app quản lý công việc": "Plan the architecture of a task manager app",
  "Gửi lại sẽ tạo nhánh mới, bản cũ vẫn được giữ.": "Resending creates a new branch; the old one is kept.", "Gửi nhánh mới": "Send new branch", "Sửa và rẽ nhánh": "Edit and branch", "Nhánh trước": "Previous branch", "Nhánh sau": "Next branch",
  "Đã dừng · giữ lại phần đã viết": "Stopped · kept what was written", "Đang trả lời": "Replying", "Đang dựng tệp PowerPoint…": "Building the PowerPoint file…", "Chữ sửa được, hình giữ nguyên": "Editable text, visuals kept", "Không tìm thấy slide nào": "No slides found", "Không tải được thư viện PowerPoint": "Couldn't load the PowerPoint library", "Thêm tài liệu từ link": "Add docs from a link", "Nhấn Enter để thêm · Esc để hủy": "Press Enter to add · Esc to cancel", "Chưa có tệp nào. Dùng + để tải tệp, thư mục hoặc .zip.": "No files yet. Use + to upload files, folders or a .zip.",
  // Chữ tiếng Việt không dấu (bộ rà xếp nhầm là tiếng Anh)
  "Ghim": "Pin", "Xem": "View", "Xong": "Done", "Cao": "High", "Nhanh": "Fast", "Song song": "Side by side", "Slide sau": "Next slide", "Thanh token": "Token bar", "Micro": "Microphone", "Repo GitHub": "GitHub repo",
});
// Trang Quyền riêng tư, Điều khoản và vài chữ còn lại (giao diện tiếng Anh).
Object.assign(VI2EN, {
  "Lỗi —": "Error —", "cho mọi người": "for everyone", "Gói có nhiều skill": "Package with several skills", "mặc định": "default", ", thư viện cộng đồng": ", the community library",
  "Dữ liệu chúng tôi lưu": "Data we store", "Tài khoản:": "Account:",
  "email, tên hiển thị và ảnh đại diện. Nếu bạn đặt mật khẩu, mật khẩu chỉ được lưu dưới dạng băm (scrypt), không ai đọc được mật khẩu gốc.": "email, display name and avatar. If you set a password, it is stored only as a hash (scrypt); nobody can read the original password.",
  "Đăng nhập bằng Google hoặc GitHub:": "Sign in with Google or GitHub:",
  "chúng tôi chỉ nhận email đã xác minh, tên và ảnh đại diện công khai của bạn. Chúng tôi không truy cập Gmail, Drive, kho mã hay bất kỳ dữ liệu nào khác.": "we only receive your verified email, name and public avatar. We don't access Gmail, Drive, repositories or any other data.",
  "Phiên đăng nhập:": "Sessions:", "thời điểm đăng nhập, địa chỉ IP và loại trình duyệt, để bạn xem và đăng xuất các thiết bị trong Cài đặt → Tài khoản.": "sign-in time, IP address and browser type, so you can review and sign out devices in Settings → Account.",
  "Nhật ký bảo mật:": "Security log:", "các sự kiện đăng ký, đăng nhập, đăng nhập thất bại, dùng để phát hiện truy cập trái phép.": "sign-up, sign-in and failed sign-in events, used to detect unauthorized access.",
  "Nội dung trò chuyện": "Conversation content",
  "Các đoạn chat và dự án được lưu trong trình duyệt của bạn và đồng bộ vào tài khoản của bạn trên máy chủ Synchro, để dùng được trên nhiều thiết bị; đoạn chat ẩn danh không đồng bộ và bị xóa khỏi máy chủ khoảng 10 phút sau mỗi câu trả lời. Khi bạn tạo liên kết chia sẻ, một bản chụp của đoạn chat được lưu trên máy chủ và ai có liên kết đều xem được, cho tới khi bạn dừng chia sẻ. Xóa đoạn chat sẽ xóa nó khỏi máy chủ, cùng với phần Bộ não đã học từ nó và liên kết chia sẻ. Khi bạn gửi tin nhắn hoặc tệp, nội dung đó được chuyển tới nhà cung cấp mô hình AI để tạo câu trả lời và không được dùng cho mục đích khác.": "Chats and projects are stored in your browser and synced to your account on the Synchro server, so you can use them on several devices; incognito chats are not synced and are removed from the server about 10 minutes after each reply. When you create a share link, a snapshot of the chat is stored on the server and anyone with the link can view it until you stop sharing. Deleting a chat removes it from the server, along with what the Brain learned from it and its share link. Chats and projects are stored in your browser. When you send a message or file, it is sent to the AI model provider to generate the answer and is not used for anything else.",
  "Chúng tôi không làm gì": "What we don't do", "Không bán hay chia sẻ dữ liệu cá nhân cho bên thứ ba để quảng cáo.": "We don't sell or share personal data with third parties for advertising.",
  "Không dùng cookie quảng cáo hay theo dõi. Cookie duy nhất là cookie phiên đăng nhập.": "We don't use advertising or tracking cookies. The only cookie is the sign-in session cookie.",
  "Lưu trữ và xóa dữ liệu": "Storage and deletion",
  "Dữ liệu tài khoản được lưu trên máy chủ của Synchro. Bạn có thể xóa tài khoản bất cứ lúc nào trong Cài đặt → Tài khoản → Xóa tài khoản; tài khoản, cách đăng nhập và mọi phiên sẽ bị xóa vĩnh viễn.": "Account data is stored on Synchro's server. You can delete your account at any time in Settings → Account → Delete account; the account, sign-in methods and all sessions are permanently deleted.",
  "Liên hệ": "Contact", "Nếu có câu hỏi về quyền riêng tư, hãy liên hệ quản trị viên Synchro qua email hỗ trợ hiển thị trên màn hình đăng nhập.": "For privacy questions, contact the Synchro administrator at the support email shown on the sign-in screen.",
  "Chính sách quyền riêng tư – Synchro": "Privacy policy – Synchro", "Chính sách quyền riêng tư": "Privacy policy",
  "Trang này mô tả những dữ liệu Synchro (synchro.net.nz) thu thập khi bạn dùng dịch vụ, lý do thu thập và cách bạn kiểm soát chúng.": "This page describes the data Synchro (synchro.net.nz) collects when you use the service, why, and how you control it.",
  "Tài khoản": "Account", "Bạn chịu trách nhiệm giữ an toàn cho tài khoản và mật khẩu của mình.": "You are responsible for keeping your account and password safe.",
  "Mỗi người chỉ dùng tài khoản của chính mình; không chia sẻ hay mua bán tài khoản.": "Each person uses only their own account; don't share, buy or sell accounts.", "Sử dụng hợp lệ": "Acceptable use",
  "Không dùng Synchro cho hoạt động vi phạm pháp luật, gây hại cho người khác, phát tán mã độc hoặc tấn công hệ thống.": "Don't use Synchro for illegal activity, harming others, spreading malware or attacking systems.",
  "Không cố truy cập dữ liệu của người dùng khác hoặc các phần quản trị.": "Don't try to access other users' data or admin areas.",
  "Câu trả lời do AI tạo ra có thể sai; hãy tự kiểm tra trước khi dựa vào chúng cho quyết định quan trọng.": "AI-generated answers can be wrong; check them before relying on them for important decisions.",
  "Tạm khóa và chấm dứt": "Suspension and termination",
  "Quản trị viên có thể tạm khóa hoặc xóa tài khoản vi phạm các điều khoản này. Bạn có thể tự xóa tài khoản bất cứ lúc nào trong Cài đặt → Tài khoản.": "Administrators may suspend or delete accounts that break these terms. You can delete your own account at any time in Settings → Account.",
  "Điều khoản có thể được cập nhật; ngày cập nhật gần nhất luôn ghi ở đầu trang.": "These terms may be updated; the latest update date is always shown at the top.",
  "Điều khoản sử dụng – Synchro": "Terms of use – Synchro", "Khi dùng Synchro (synchro.net.nz), bạn đồng ý với các điều khoản dưới đây.": "By using Synchro (synchro.net.nz), you agree to the terms below.",
});
// Chuỗi ghép (có số, tên chèn vào) ở giao diện tiếng Anh.
const enOf = (t: string) => VI2EN[t] ?? t;
RULES_EN.push(
  [/^Đã clone (.+)$/, (m) => `Cloned ${m[1]}`], [/^chạy (\d+) lệnh$/, (m) => `ran ${m[1]} commands`], [/^đọc (\d+) mục$/, (m) => `read ${m[1]} items`],
  [/^(\d+) thao tác trình duyệt$/, (m) => `${m[1]} browser actions`], [/^dùng skill (.+)$/, (m) => `used skill ${m[1]}`], [/^(\d+) thao tác$/, (m) => `${m[1]} actions`], [/^mở (.+)$/, (m) => `opened ${m[1]}`],
  [/^Lỗi (\d+)$/, (m) => `Error ${m[1]}`], [/^Không hỗ trợ kiểu biểu đồ "(.+)"$/, (m) => `Chart type "${m[1]}" is not supported`],
  [/^Đã mở (.+)$/, (m) => `Opened ${m[1]}`], [/^Đã lưu (.+)$/, (m) => `Saved ${m[1]}`], [/^Đã tạo pull request #(\d+)$/, (m) => `Created pull request #${m[1]}`],
  [/^Đang chạy · tự tắt sau (\d+) phút không dùng, file vẫn được giữ$/, (m) => `Running · turns off after ${m[1]} idle minutes, files are kept`], [/^Đã chuyển sang nhánh (.+)$/, (m) => `Switched to branch ${m[1]}`],
  [/^Chạy bằng (.+)$/, (m) => `Run with ${m[1]}`], [/^🛡️ Đã bảo vệ (\d+) thông tin nhạy cảm tại trình duyệt$/, (m) => `🛡️ Protected ${m[1]} secrets in your browser`],
  [/^🛡️ Đã bảo vệ (\d+) thông tin nhạy cảm trong (.+)$/, (m) => `🛡️ Protected ${m[1]} secrets in ${m[2]}`], [/^· bỏ qua (\d+) mục rác$/, (m) => `· skipped ${m[1]} junk items`],
  [/^Đã thêm (\d+) tệp vào ngữ cảnh(.*)$/, (m) => `Added ${m[1]} file${m[1] === "1" ? "" : "s"} to the context${m[2].replace(/· bỏ qua (\d+) mục rác/, "· skipped $1 junk items")}`],
  [/^(.+) \| Đã dán: (\d+) dòng$/, (m) => `${m[1]} | Pasted: ${m[2]} lines`], [/^Trích dẫn: dòng (.+)$/, (m) => `Quote: line ${m[1]}`],
  [/^(\d+) kết quả chưa đọc$/, (m) => `${m[1]} unread results`], [/^Bạn đã dùng Synchro một lúc rồi — nghỉ giải lao (.+) nhé$/, (m) => `You've been using Synchro for a while — take a ${m[1]} break`],
  [/^Đã chuyển thành (.+)$/, (m) => `Converted to ${enOf(m[1])}`], [/^Chào buổi sáng(.*)$/, (m) => `Good morning${m[1]}`], [/^Chào buổi trưa(.*)$/, (m) => `Good afternoon${m[1]}`], [/^Chiều tốt lành(.*)$/, (m) => `Good afternoon${m[1]}`],
  [/^(\d+) skill sẽ bị gỡ(.*)\. Bạn có thể cài lại từ danh mục\.$/, (m) => `${m[1]} skills will be removed${m[2]}. You can reinstall them from the catalog.`],
  [/^Không trích được chữ từ "(.+)" — AI sẽ chưa đọc được tệp này$/, (m) => `Couldn't extract text from "${m[1]}" — the AI can't read this file yet`],
  [/^Đã xóa (.+)$/, (m) => `Deleted ${m[1]}`], [/^(\d+) tệp$/, (m) => `${m[1]} file${m[1] === "1" ? "" : "s"}`], [/^đã dùng (\d+) lần$/, (m) => `used ${m[1]} times`], [/^Đã cập nhật (.+) lên v(\d+)$/, (m) => `Updated ${m[1]} to v${m[2]}`],
  [/^(.+) · bấm để chọn tệp khác$/, (m) => `${m[1]} · click to pick another file`], [/^Người nói (.+)$/, (m) => `Speaker ${m[1]}`], [/^Người (\d+)$/, (m) => `Speaker ${m[1]}`],
  [/^(\d+) ngôn ngữ · tối đa ([\d.,]+) ký tự(.*)$/, (m) => `${m[1]} languages · up to ${m[2].replace(/\./g, ",")} characters${m[3]}`],
  [/^Đã dùng (.+) \/ (.+) credit(.*) · bấm để quét lại gói$/, (m) => `Used ${m[1]} / ${m[2]} credits${m[3].replace(/· hồi lại ngày (.+)/, "· resets $1")} · click to rescan the plan`],
  [/^· hồi lại ngày (.+)$/, (m) => `· resets ${m[1]}`], [/^(.+) · cần 100–1000 ký tự$/, (m) => `${m[1]} · needs 100–1000 characters`], [/^(\d+) phút(.*)$/, (m) => `${m[1]} min${m[2]}`],
  [/^Giọng trong tài khoản ElevenLabs(, thư viện cộng đồng)?( và tạo giọng mới của riêng bạn)?\.(?: Đã dùng (\d+)\/(\d+) chỗ lưu giọng\.)?$/, (m) =>
    `Voices in your ElevenLabs account${m[1] ? ", the community library" : ""}${m[2] ? " and new voices of your own" : ""}.${m[3] ? ` ${m[3]}/${m[4]} voice slots used.` : ""}`],
  [/^(\d+) lần gọi$/, (m) => `${m[1]} calls`],
);
RULES_EN.push(
  [/^(\d+) lần gọi · vào (.+) · ra (.+) · \$(.+) \/ \$(.+) mỗi 1 triệu token(.*)$/, (m) => `${m[1]} calls · in ${m[2]} · out ${m[3]} · $${m[4]} / $${m[5]} per 1M tokens${m[6].replace("(giá ước tính)", "(estimated price)")}`],
  [/^Đặt lại (.+)$/, (m) => `Resets ${m[1]}`],
);

// Giữ nguyên ở cả hai ngôn ngữ: tên riêng, sản phẩm, thuật ngữ quen dùng trong tiếng Việt, tên phím.
// Chuỗi chỉ gồm các từ này (cùng số, chữ viết tắt, phím tắt) không cần bản dịch; bộ kiểm thử i18n dựa vào đây.
export const SAME_WORDS = new Set([
  "Synchro", "Claude", "ChatGPT", "Gemini", "Opus", "Sonnet", "Haiku", "Fable", "GPT", "Codex", "Antigravity", "OSS", "Flash", "Pro", "Mini", "Nano", "Lite", "Turbo",
  "Anthropic", "OpenAI", "Google", "GitHub", "GitLab", "Apple", "Xcode", "Intel", "Microsoft", "ElevenLabs", "Eleven", "Multilingual", "Scribe", "Notion", "Linear", "Jira", "Confluence",
  "Figma", "Canva", "Miro", "Sentry", "Vercel", "Supabase", "Hugging", "Face", "Cloudflare", "Stripe", "Shopify", "Intercom", "Slack", "Gmail", "Drive", "Asana", "Airtable",
  "Todoist", "Monday", "Fireflies", "Context7", "DeepWiki", "PayPal", "Square", "Zapier", "Obsidian", "Docs", "Sheets", "Word", "Excel", "PowerPoint", "Markdown",
  "Next", "js", "React", "Vite", "TypeScript", "JavaScript", "Python", "FastAPI", "Node", "Express", "Go", "Tailwind", "Vue", "Svelte", "Monaco", "WebContainer", "E2B",
  "Mermaid", "Chart", "Pydantic", "Rust", "Java", "Kotlin", "Swift", "Ruby", "PHP", "Bash", "Shell", "Docker", "Linux", "macOS", "Windows", "iOS", "Android", "Chrome",
  "Safari", "Firefox", "Edge", "WebGL", "Metal", "Pixi", "Excalidraw", "Bases", "Canvas", "Wiki", "WikiAI", "Gemma", "Llama", "Mistral", "DeepSeek", "Qwen", "Grok", "xAI",
  "Artifacts", "Artifact", "Speech", "Code", "Skill", "Skills", "Plugin", "Plugins", "Connector", "Connectors", "Terminal", "Workspace", "Sandbox", "Commit", "Logo",
  "Video", "Email", "Chat", "Web", "Online", "Studio", "Voice", "Agent", "Dubbing", "Debug", "Git", "Repo", "Token", "Tokens", "Prompt", "Slides", "Design",
  "Shift", "Ctrl", "Alt", "Enter", "Tab", "Esc", "Space", "Cmd", "Option", "Backspace", "Delete", "Return", "Home", "End",
  // Tên phím bổ trợ theo cách Electron viết phím tắt (Cài đặt → This Mac của Synchro Desktop).
  "Control", "Command",
  "Lan", "Minh", "Hà", "Nội", "Sài", "Gòn", "Đà", "Nẵng", "Huế", "Cas",
]);
export const SAME = new Set<string>([
  "(resolution:", "dppx)",
  "Synchro clone UI",
  // Tên trường của khóa R2 (Cloudflare): giữ nguyên ở cả hai ngôn ngữ như trang của Cloudflare.
  "Access Key ID", "Secret Access Key",
]);

// ---------------------------------------------------------------- Đồng bộ ngôn ngữ toàn web (2026-10-28)
// Các chuỗi còn sót sau khi quét toàn bộ app/ bằng tests/lib/i18n-scan.mjs: thông báo lỗi từ máy chủ, Speech, Code, Kho kỹ năng, bộ não, mức dùng.
Object.assign(VI2EN, {
  // Nhãn, động từ trong nhật ký công cụ
  "Bấm": "Click", "bấm": "clicked", "ghi file": "writing a file", "xem console": "checking the console", "Ghim": "Pin", "Xem": "View", "Cao": "High",
  "Ghi chú": "Notes", "không dùng": "not used", "không rõ": "unknown", "tóm tắt": "summary", "suy luận": "reasoning", "xóa": "delete", "cao hơn": "higher",
  "Câu trả lời": "Answer", "Thử Nghiệm": "Beta",
  // Synchro Code: chế độ, công cụ lập trình
  "Chỉ phân tích cấu trúc và lập kế hoạch, không viết code dài.": "Only analyzes structure and plans; doesn't write long code.",
  "Tập trung sinh code hoàn chỉnh, sẵn sàng chạy ngay.": "Focuses on complete code that's ready to run.",
  "Đọc lỗi, truy nguyên nhân gốc và đề xuất cách sửa.": "Reads the error, traces the root cause and proposes a fix.",
  "Giải thích đoạn này giúp tôi": "Explain this snippet", "Dòng này bị lỗi, hãy tìm nguyên nhân và sửa:": "This line has an error, find the cause and fix it:", "Sửa lại đoạn này:": "Rewrite this snippet:",
  "Tạo TS Interface": "Create a TS interface", "Tạo Zod Schema": "Create a Zod schema", "Chuyển sang Fetch/Axios": "Convert to Fetch/Axios", "Chuyển sang Python Requests": "Convert to Python Requests",
  "Tối ưu & gợi ý Index": "Optimize & suggest indexes", "Chuyển sang Prisma/Drizzle": "Convert to Prisma/Drizzle", "Tìm nguyên nhân gốc": "Find the root cause", "Viết try-catch xử lý": "Add try-catch handling",
  "Chuyển sang Tailwind": "Convert to Tailwind", "Tách CSS variables": "Extract CSS variables", "Viết commit message (Conventional Commits)": "Write a commit message (Conventional Commits)",
  "Review code: bug, bảo mật, hiệu năng": "Review code: bugs, security, performance", "Viết unit test": "Write unit tests", "Viết tài liệu / JSDoc": "Write docs / JSDoc", "Refactor cho sạch và gọn hơn": "Refactor to be cleaner and leaner",
  "Chỉ vào phần muốn sửa (hoặc giữ Alt rồi bấm)": "Point at the part to change (or hold Alt and click)",
  "CODE_RUN=local chỉ chạy được trên macOS (sandbox-exec).": "CODE_RUN=local only works on macOS (sandbox-exec).",
  "Đường dẫn nằm ngoài thư mục engine.": "The path is outside the engine folder.", "Đường dẫn không được ra ngoài thư mục làm việc.": "The path can't leave the working folder.",
  "Lỗi thao tác file": "File operation failed", "Workspace phản hồi quá lâu.": "The workspace took too long to respond.", "Không kết nối được workspace.": "Couldn't connect to the workspace.",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng workspace (Cloud sandbox).": "An administrator hasn't allowed your account to use the workspace (Cloud sandbox).",
  "Phiên không hợp lệ.": "Invalid session.", "Nội dung không hợp lệ.": "Invalid content.", "Tên nhánh không hợp lệ.": "Invalid branch name.", "Thao tác git không hợp lệ.": "Invalid git action.",
  "Hãy kết nối GitHub trước (nút GitHub bên dưới khung chat).": "Connect GitHub first (the GitHub button under the chat box).",
  "Phiên này đã có file. Hãy tạo phiên mới để clone repo khác.": "This session already has files. Start a new session to clone another repo.",
  "Không tìm thấy repo hoặc tài khoản GitHub của bạn không có quyền với repo này.": "Repo not found, or your GitHub account has no access to it.",
  "Repo riêng tư hoặc không tồn tại. Hãy kết nối GitHub để clone repo riêng tư.": "The repo is private or doesn't exist. Connect GitHub to clone private repos.",
  "Hãy nhập nội dung commit.": "Enter a commit message.", "Phiên này chưa gắn với repo GitHub.": "This session isn't linked to a GitHub repo.",
  "Chưa kết nối GitHub.": "GitHub isn't connected.", "Tên repo không hợp lệ.": "Invalid repo name.",
  "Không tìm thấy repo (hoặc bạn chưa cấp quyền cho repo này).": "Repo not found (or you haven't granted access to it).",
  "Link repo GitHub không hợp lệ. Ví dụ: owner/repo hoặc https://github.com/owner/repo": "Invalid GitHub repo link. Example: owner/repo or https://github.com/owner/repo",
  "Bạn cần đăng nhập trước khi kết nối GitHub.": "Sign in before connecting GitHub.", "GitHub không trả về quyền truy cập.": "GitHub didn't return an access grant.",
  "Chưa cấu hình E2B_API_KEY nên chưa dùng được sandbox server.": "E2B_API_KEY isn't set, so the server sandbox isn't available.", "Code không hợp lệ": "Invalid code",
  // Gói, model, engine
  "Gói subscription báo lỗi.": "The subscription plan reported an error.", "Gói subscription chưa trả lời được.": "The subscription plan couldn't answer yet.",
  "Model này không còn dùng được.": "This model is no longer available.", "Đã dừng.": "Stopped.",
  "Synchro chưa được kết nối với model nào (chưa đăng nhập gói hoặc chưa có khóa API).": "Synchro isn't connected to any model yet (no plan signed in and no API key).",
  "Synchro chưa được kết nối với model nào.": "Synchro isn't connected to any model yet.",
  "Synchro chưa được kết nối với model nào. Đăng nhập gói ở Cài đặt → Providers, hoặc quản trị viên nhập khóa API.": "Synchro isn't connected to any model yet. Sign in to a plan in Settings → Providers, or ask an administrator to add an API key.",
  "CLI chưa được cài trên máy chủ.": "The CLI isn't installed on the server.",
  "Đăng nhập không thành công.": "Sign-in failed.",
  "Hết thời gian đăng nhập (15 phút). Bắt đầu lại nhé.": "Sign-in timed out (15 minutes). Please start again.",
  "Lượt đăng nhập này đã bị hủy hoặc được bắt đầu lại ở nơi khác.":
    "This sign-in was cancelled or started again somewhere else.",
  "CLI không phản hồi sau khi dán mã. Bấm Đăng nhập để thử lại với link mới.":
    "The CLI didn't respond to the code. Click Sign in to try again with a new link.",
  "Không có lượt đăng nhập nào đang chờ mã. Bắt đầu lại nhé.": "No sign-in is waiting for a code. Please start again.", "Mã không hợp lệ.": "Invalid code.",
  "Thiếu tin nhắn của người dùng.": "The user's message is missing.", "Lượt này chạy quá 30 phút nên đã dừng.": "This turn ran for over 30 minutes and was stopped.",
  "Hạn mức model Claude / GPT trong gói Google (Antigravity) đã hết. Model Gemini của gói vẫn dùng được.": "The Claude / GPT quota in your Google (Antigravity) plan is used up. The plan's Gemini models still work.",
  "Chỉ quản trị viên mới cài được CLI.": "Only administrators can install CLIs.", "CLI này đang được cài, đợi một chút nhé.": "This CLI is being installed, please wait a moment.",
  "Không có CLI này.": "No such CLI.", "Thao tác không thành công.": "The action failed.",
  "Tài khoản của bạn chưa được dùng model nào. Hãy liên hệ quản trị viên.": "Your account can't use any model yet. Contact an administrator.",
  "Nội dung gửi tới model không hợp lệ.": "The content sent to the model is invalid.",
  "Đã đạt giới hạn số bước gọi công cụ trong một lượt. Hãy hỏi lại cụ thể hơn để Synchro làm tiếp.": "Reached the limit of tool steps in one turn. Ask again more specifically so Synchro can continue.",
  "Người dùng đã dừng khi công cụ đang chạy; chưa có kết quả.": "The user stopped while the tool was running; no result yet.",
  "Người dùng đã bấm Dừng giữa chừng; câu trả lời trên chưa hoàn chỉnh.": "The user pressed Stop midway; the answer above is incomplete.",
  "[ảnh cũ đã lược bỏ]": "[older image removed]", "(PDF scan: xem các ảnh trang đính kèm)": "(scanned PDF: see the attached page images)", "[mock] Không có skill nào đang bật.": "[mock] No skills are turned on.",
  "Lượt trả lời bị gián đoạn khi máy chủ khởi động lại. Hãy gửi lại tin nhắn.": "The reply was interrupted when the server restarted. Please send the message again.",
  "Không tìm thấy lượt trả lời này.": "This reply wasn't found.", "Tin nhắn trống.": "The message is empty.",
  // Lỗi chung từ máy chủ
  "Lỗi máy chủ": "Server error", "Không tìm thấy tài khoản.": "Account not found.", "Bạn gửi quá nhiều yêu cầu. Hãy thử lại sau ít phút.": "Too many requests. Try again in a few minutes.",
  "Dữ liệu không hợp lệ.": "Invalid data.", "Yêu cầu không hợp lệ": "Invalid request", "URL không hợp lệ": "Invalid URL", "Thiếu tệp": "File missing", "Thiếu ids": "ids missing", "Chưa chọn file": "No file selected",
  "Nhà cung cấp không hợp lệ.": "Invalid provider.", "Số tiền không hợp lệ.": "Invalid amount.", "Synchro không hỗ trợ yêu cầu này.": "Synchro doesn't support this request.",
  "Không tìm thấy ứng dụng hoặc bạn không có quyền dùng.": "App not found, or you don't have access to it.", "Không tìm thấy ứng dụng của bạn.": "Your app wasn't found.",
  "Không tìm thấy artifact.": "Artifact not found.", "Không tìm thấy tác vụ.": "Task not found.", "Kết quả đã quá 7 ngày nên không còn lưu.": "The result is over 7 days old and is no longer kept.",
  "Chưa đủ nội dung để nén.": "Not enough content to compact yet.", "Chưa có nội dung để đặt tên.": "Nothing to name yet.", "Model không trả về tên hợp lệ.": "The model didn't return a valid name.",
  "Chưa có câu trả lời để tóm tắt.": "No answer to summarize yet.", "Chưa có nội dung để phản biện.": "Nothing to critique yet.", "Sản phẩm quá dài để phản biện.": "The work is too long to critique.",
  "Hội đồng phản biện chưa trả lời được. Hãy thử lại.": "The critic panel couldn't answer. Please try again.",
  "Phần giới thiệu và hướng dẫn cho Synchro tối đa 20.000 ký tự.": "Your introduction and instructions for Synchro can be up to 20,000 characters.",
  "Nội dung văn bản không phải JSON hợp lệ.": "The document content isn't valid JSON.",
  // Tệp, MarkItDown
  "Chưa cài MarkItDown. Chạy: python3 -m venv .mkvenv && .mkvenv/bin/pip install 'markitdown[all]'": "MarkItDown isn't installed. Run: python3 -m venv .mkvenv && .mkvenv/bin/pip install 'markitdown[all]'",
  "Tệp quá lớn (tối đa 50MB)": "File too large (50MB max)", "Không chuyển được:": "Couldn't convert:",
  // Skill, plugin
  "Không tìm thấy plugin.": "Plugin not found.", "Chỉ quản trị viên mới đổi được plugin của tổ chức.": "Only administrators can change organization plugins.",
  "Chỉ quản trị viên mới gỡ được plugin của tổ chức.": "Only administrators can remove organization plugins.", "Chỉ quản trị viên mới cập nhật được plugin của tổ chức.": "Only administrators can update organization plugins.",
  "Thiếu file zip.": "The zip file is missing.", "Quản trị viên chưa cho phép tài khoản của bạn dùng Skills và Plugins.": "An administrator hasn't allowed your account to use Skills and Plugins.",
  "Chỉ quản trị viên mới cài được plugin cho cả tổ chức.": "Only administrators can install plugins for the whole organization.",
  "Không có skill này": "No such skill", "Bản sửa này không còn ở trạng thái đó.": "This fix is no longer in that state.", "Lỗi máy chủ khi xử lý skill": "Server error while processing the skill",
  "Mọi kiến thức thiết kế trong một nút: giao diện, thẩm mỹ, chuyển động, thương hiệu, minh họa.": "All design know-how in one button: interface, aesthetics, motion, branding, illustration.",
  "Bản trình bày có câu chuyện, bố cục và chủ đề đẹp; xuất HTML hoặc PowerPoint.": "Presentations with a story, a strong layout and a polished theme; export to HTML or PowerPoint.",
  "Tài liệu rõ ràng, đúng giọng văn, trình bày đẹp; xuất Word, PDF hoặc Markdown.": "Clear documents in the right voice, beautifully laid out; export to Word, PDF or Markdown.",
  "Kiểm thử giao diện bằng trình duyệt thật, xây máy chủ MCP, tối ưu React.": "Test interfaces in a real browser, build MCP servers, optimize React.",
  "Độ tinh tế của giao diện và animation, từ tác giả Sonner và Vaul.": "Interface and animation polish, from the author of Sonner and Vaul.",
  "Design intelligence: style, bảng màu, font, design system, thương hiệu.": "Design intelligence: styles, palettes, fonts, design systems, branding.",
  "Gu thẩm mỹ cho frontend: tránh giao diện AI chung chung.": "Taste for frontends: avoid generic AI-looking interfaces.", "118 mẫu trang HTML đơn để tham khảo phong cách.": "118 single-page HTML samples for style reference.",
  "Trang ảnh chụp App Store / Google Play xuất được.": "Exportable App Store / Google Play screenshot pages.", "Hướng dẫn và phản biện UX/UI cho giao diện và code frontend.": "UX/UI guidance and critique for interfaces and frontend code.",
  "React, Next.js, giao diện web và triển khai lên Vercel.": "React, Next.js, web interfaces and deploying to Vercel.", "Skill mẫu của Anthropic có giấy phép Apache-2.0.": "Anthropic's sample skills, Apache-2.0 licensed.",
  // Bộ não
  "Chưa có ghi chú này.": "This note doesn't exist yet.", "Thiếu tên ghi chú.": "The note name is missing.", "Không xóa được ghi chú này.": "This note can't be deleted.",
  "Chọn tệp .zip của thư mục Obsidian.": "Choose the .zip of an Obsidian folder.", "Tệp quá lớn (tối đa 25 MB).": "File too large (25 MB max).", "Không đọc được tệp .zip này.": "Couldn't read this .zip file.",
  "Chọn hai ghi chú khác nhau để gộp.": "Choose two different notes to merge.", "Chỉ gộp được ghi chú chủ đề và ghi chú riêng.": "Only topic notes and your own notes can be merged.",
  "Không tìm thấy ghi chú.": "Note not found.", "Ghi chú này do Synchro tự viết; hãy thêm liên kết ở phần “Ghi chú của bạn”.": "Synchro writes this note itself; add links under “Your note”.",
  "Không còn chỗ nhắc tên nào chưa nối.": "No unlinked mentions left.", "Không sửa được việc trong ghi chú này.": "Tasks in this note can't be changed.", "Ghi chú cần có tên.": "A note needs a name.",
  // Speech (ElevenLabs)
  "Không tìm thấy mục này.": "Item not found.", "Không có thao tác này.": "No such action.", "Không tìm thấy tệp âm thanh.": "Audio file not found.", "Hãy nhập văn bản cần đọc.": "Enter the text to read.",
  "ElevenLabs chưa trả về model đọc văn bản nào cho khóa này.": "ElevenLabs returned no text-to-speech model for this key.",
  "Hiệu ứng vang và lệch kênh cần định dạng MP3, Opus hoặc WAV. Đổi định dạng rồi thử lại.": "Reverb and panning need MP3, Opus or WAV. Change the format and try again.",
  "Thêm ít nhất một lời thoại và chọn giọng cho người nói.": "Add at least one line and choose a voice for each speaker.",
  "Hội thoại nhiều giọng cần model Eleven v3 hoặc v4, khóa này chưa có.": "Multi-voice dialogue needs the Eleven v3 or v4 model, which this key doesn't have yet.",
  "Không có nội dung để đọc.": "Nothing to read.", "Chọn tệp âm thanh / video hoặc dán liên kết.": "Choose an audio / video file or paste a link.", "Liên kết phải bắt đầu bằng http:// hoặc https://": "The link must start with http:// or https://",
  "Mô tả âm thanh cần tạo.": "Describe the sound to create.", "Mô tả bản nhạc bạn muốn.": "Describe the music you want.", "Chọn video cần làm nhạc nền.": "Choose the video to score.",
  "Chọn bài hát hoặc tệp âm thanh cần tách.": "Choose the song or audio file to split.", "Chọn tệp âm thanh hoặc video cần lọc.": "Choose the audio or video file to clean.",
  "Chọn hoặc ghi âm đoạn giọng cần đổi.": "Choose or record the voice clip to change.", "Chọn giọng muốn đổi sang.": "Choose the voice to change to.", "Cần cả tệp âm thanh và văn bản để căn.": "Alignment needs both the audio file and the text.",
  "Mô tả giọng cần ít nhất 20 ký tự.": "The voice description needs at least 20 characters.", "Câu nghe thử cần 100–1000 ký tự, hoặc bật “Tự viết câu nghe thử”.": "The preview text needs 100–1000 characters, or turn on “Write the preview text for me”.",
  "Chọn giọng gốc và mô tả cách đổi.": "Choose the source voice and describe the change.", "Chọn bản nghe thử muốn lưu.": "Choose the preview to save.", "Đặt tên cho giọng.": "Name the voice.",
  "Thêm ít nhất một đoạn âm thanh mẫu.": "Add at least one audio sample.", "Thêm tệp âm thanh mẫu.": "Add an audio sample file.", "Ghi âm câu xác minh trước.": "Record the verification sentence first.", "Thiếu thông tin giọng.": "Voice details are missing.",
  "Chọn video / âm thanh hoặc dán liên kết.": "Choose a video / audio file or paste a link.", "Chọn ngôn ngữ muốn lồng tiếng sang.": "Choose the language to dub into.", "Không tìm thấy dự án lồng tiếng.": "Dubbing project not found.",
  "Thêm nội dung nguồn cho podcast.": "Add source content for the podcast.", "Chọn giọng người dẫn": "Choose the host voice", "và khách mời.": "and the guest voice.",
  "Chọn tệp sách (EPUB, PDF, DOCX, TXT, HTML).": "Choose a book file (EPUB, PDF, DOCX, TXT, HTML).", "Chọn giọng người đọc.": "Choose the narrator voice.", "Không tìm thấy dự án.": "Project not found.",
  "Đặt tên cho từ điển.": "Name the dictionary.", "Thêm ít nhất một quy tắc: từ cần đọc và cách đọc.": "Add at least one rule: the word and how to say it.", "Thiếu từ điển.": "The dictionary is missing.",
  "Dán nội dung bài viết cần đọc.": "Paste the article text to read.", "Không tìm thấy trình phát Audio Native.": "Audio Native player not found.", "Bạn đã mở quá nhiều cuộc gọi thử. Hãy thử lại sau.": "You've opened too many test calls. Try again later.",
  "Không đọc được tệp tải lên (tệp quá lớn hoặc bị ngắt giữa chừng).": "Couldn't read the upload (the file is too large or the upload was cut off).", "Bạn tạo quá nhiều trong thời gian ngắn. Thử lại sau ít phút.": "You've generated too much in a short time. Try again in a few minutes.",
  "Không gửi được một số tệp": "Some files couldn't be read", "tệp không đọc được sẽ không được gửi. Gửi phần còn lại?": "files couldn't be read and won't be sent. Send the rest?", "Gửi phần còn lại": "Send the rest",
  "Đọc to quá nhiều lần trong thời gian ngắn.": "Read aloud too many times in a short time.", "Chưa có lời nào để lưu.": "No transcript to save yet.", "Quản trị viên chưa cho phép tài khoản của bạn dùng Speech.": "An administrator hasn't allowed your account to use Speech.",
  "Chỉ quản trị viên được xóa giọng khỏi tài khoản ElevenLabs.": "Only administrators can delete voices from the ElevenLabs account.", "Lỗi máy chủ khi xử lý âm thanh. Thử lại sau.": "Server error while processing audio. Try again later.",
  "ElevenLabs phản hồi quá lâu. Thử lại sau.": "ElevenLabs took too long to respond. Try again later.", "Gói ElevenLabs hiện tại chưa có tính năng này.": "Your current ElevenLabs plan doesn't include this feature.",
  "Không mở được nghe bằng ElevenLabs Scribe.": "Couldn't start listening with ElevenLabs Scribe.", "MP4, MOV, WEBM · tối đa 40 MB": "MP4, MOV, WEBM · up to 40 MB", "MP3, WAV, M4A · tối đa 40 MB": "MP3, WAV, M4A · up to 40 MB",
  "MP3 22 kHz · 32 kbps (nhẹ)": "MP3 22 kHz · 32 kbps (small)", "PCM 44,1 kHz (thô)": "PCM 44.1 kHz (raw)", "và thư viện cộng đồng": "and the community library", "ây ai": "ay eye",
  "Gói Free chỉ hiện các giọng thư viện cho phép người dùng miễn phí. Mỗi giọng thêm vào dùng một chỗ lưu giọng (": "The Free plan only shows library voices open to free users. Each voice you add uses one voice slot (",
});
SAME.add("Skill & connector").add("Skills & connectors").add("Go (net/http)").add("OAuth Client ID").add("OAuth Client Secret").add("GlassButton").add("EaseMize").add("no json").add("not a paragraph")
  .add('"vi"').add("AbortError").add("English (US)").add("Be Vietnam Pro").add("© 2026 Synchro").add("Scribe v2 Realtime").add("WebVTT (.vtt)").add("App Store").add("Google Play").add("Cron").add("esc")
  .add("GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET").add("GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET").add("APPLE_CLIENT_ID, APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY").add("Jina").add("Pyodide");
for (const w of ["Clone", "Pull", "Push", "token", "tokens", "skill", "skills", "studio", "credit", "credits", "Free", "Max", "Plus", "Providers", "kHz", "kbps", "Slide", "pptx", "docx", "doc", "md", "vtt", "srt", "Micro"]) SAME_WORDS.add(w);
RULES_EN.push(
  [/^Giọng trong tài khoản ElevenLabs( và thư viện cộng đồng)?\.(?: Đã dùng (\d+)\/(\d+) chỗ lưu giọng\.)?$/, (m) => `Voices in your ElevenLabs account${m[1] ? " and the community library" : ""}.${m[2] ? ` ${m[2]}/${m[3]} voice slots used.` : ""}`],
  [/^Đọc tự nhiên như khi nói chuyện, nơi yên tĩnh, micro cách miệng khoảng một gang tay\. Mỗi đoạn khoảng một phút(?: · đã ghi (\d+) đoạn)?\.$/, (m) => `Read naturally, as if talking, somewhere quiet with the mic about a hand's width from your mouth. About one minute per clip${m[1] ? ` · ${m[1]} clips recorded` : ""}.`],
  [/^Chưa có khóa API (.*) dùng được \(quản trị viên thêm ở Cài đặt → Providers\)\.$/, (m) => `No usable ${m[1]} API key yet (an administrator adds one in Settings → Providers).`],
  [/^Không (.*) được thư mục của engine: (.*)$/, (m) => `Couldn't ${m[1] === "xóa" ? "delete" : m[1]} the engine folder: ${m[2]}`],
  [/^Chưa có engine cho nhà cung cấp "(.*)"\.$/, (m) => `No engine for provider "${m[1]}" yet.`],
  [/^(.*) CLI chưa được cài trên máy chủ\. Quản trị viên cài ở Cài đặt → Providers\.$/, (m) => `${m[1]} CLI isn't installed on the server. An administrator installs it in Settings → Providers.`],
  [/^Bạn chưa đăng nhập gói (.*)\. Đăng nhập ở Cài đặt → Providers\.$/, (m) => `You haven't signed in to the ${m[1]} plan. Sign in at Settings → Providers.`],
  [/^Phiên đăng nhập gói (.*) không còn hợp lệ\. Đăng nhập lại ở Cài đặt → Providers\.$/, (m) => `Your ${m[1]} plan sign-in is no longer valid. Sign in again at Settings → Providers.`],
  [/^Gói (.*) của bạn đã hết hạn mức\.$/, (m) => `Your ${m[1]} plan has hit its limit.`],
  [/^Model báo lỗi \((.*)\): (.*)$/, (m) => `The model reported an error (${m[1]}): ${m[2]}`], [/^Lỗi không mong muốn: (.*)$/, (m) => `Unexpected error: ${m[1]}`],
  [/^Không xử lý được "(.*)": (.*)$/, (m) => `Couldn't process "${m[1]}": ${m[2]}`],
  [/^Tệp "(.*)" lớn hơn (.*) MB\. Dán liên kết tới tệp thay vì tải lên, hoặc cắt ngắn tệp\.$/, (m) => `"${m[1]}" is larger than ${m[2]} MB. Paste a link to the file instead of uploading it, or shorten it.`],
  [/^Mẫu "(.*)" lớn hơn 10 MB\.$/, (m) => `Sample "${m[1]}" is larger than 10 MB.`], [/^Clone thất bại: (.*)$/, (m) => `Clone failed: ${m[1]}`],
  [/^Đang ở nhánh (.*)\. Hãy tạo nhánh mới trước khi mở pull request\.$/, (m) => `You're on branch ${m[1]}. Create a new branch before opening a pull request.`],
  [/^Mật khẩu cần ít nhất (\d+) ký tự\.$/, (m) => `The password needs at least ${m[1]} characters.`], [/^Nhật ký (\d+-\d+-\d+)$/, (m) => `Daily note ${m[1]}`],
  [/^Đường dẫn tệp không hợp lệ: (.*)$/, (m) => `Invalid file path: ${m[1]}`], [/^\(Tài liệu liên kết\) (.*)$/, (m) => `(Linked document) ${m[1]}`],
  [/^"(.*)" là tệp nén\/định dạng Office không được hỗ trợ \(chỉ nhận \.docx, \.xlsx, \.pptx\)\.$/, (m) => `"${m[1]}" is an unsupported archive / Office format (only .docx, .xlsx, .pptx are accepted).`],
  [/^"(.*)" là định dạng Office cũ \(\.doc\/\.xls\/\.ppt\)\. Hãy lưu lại thành \.docx\/\.xlsx\/\.pptx rồi tải lên\.$/, (m) => `"${m[1]}" is an old Office format (.doc/.xls/.ppt). Save it as .docx/.xlsx/.pptx, then upload it.`],
  [/^Không hỗ trợ loại tệp của "(.*)"\.$/, (m) => `The file type of "${m[1]}" isn't supported.`], [/^"(.*)" là tệp rỗng\.$/, (m) => `"${m[1]}" is empty.`],
  [/^"(.*)" vượt quá giới hạn (.*)MB\.$/, (m) => `"${m[1]}" is over the ${m[2]}MB limit.`], [/^Không trích được nội dung từ "(.*)"\.$/, (m) => `Couldn't extract content from "${m[1]}".`],
  [/^Máy chủ đăng nhập từ chối đăng ký Synchro(?: \(lỗi (.*)\))?\.$/, (m) => `The sign-in server refused to register Synchro${m[1] ? ` (error ${m[1]})` : ""}.`],
  [/^(\S+) chỉ cho các ứng dụng được họ duyệt kết nối và chưa duyệt Synchro \(lỗi (\d+)\)\. Nếu nhà cung cấp cấp cho bạn OAuth Client ID, thêm bằng "Thêm connector tùy chỉnh" → Cài đặt nâng cao\.$/, (m) => `${m[1]} only lets apps it has approved connect, and Synchro isn't approved yet (error ${m[2]}). If the provider gives you an OAuth Client ID, add it with "Add custom connector" → Advanced settings.`],
  [/^Lỗi: (.*)$/, (m) => `Error: ${m[1]}`], [/^Đăng nhập bằng (.*) chưa được cấu hình trên máy chủ\.$/, (m) => `Sign-in with ${m[1]} isn't set up on the server.`],
  [/^Không có bộ chạy cho loại "(.*)"\.$/, (m) => `No runner for type "${m[1]}".`], [/^Đọc thử: (.*)\.$/, (m) => `Preview: ${m[1]}.`],
  [/^Khóa ElevenLabs chưa được cấp quyền "(.*)" nên tính năng này đang ẩn\. Vào elevenlabs\.io → API keys, sửa khóa và bật quyền này\.$/, (m) => `The ElevenLabs key lacks the "${m[1]}" permission, so this feature is hidden. Go to elevenlabs.io → API keys, edit the key and turn this permission on.`],
  [/^Tính năng này cần gói ElevenLabs (.*) trở lên\.$/, (m) => `This feature needs the ElevenLabs ${m[1] === "cao hơn" ? "higher" : m[1]} plan or above.`],
  [/^Thiếu "loai" \(một trong: (.*)\)\.$/, (m) => `"loai" is missing (one of: ${m[1]}).`], [/^Thiếu trường bắt buộc: (.*)\.$/, (m) => `Required field missing: ${m[1]}.`],
  [/^Workspace lỗi (.*)$/, (m) => `Workspace error ${m[1]}`], [/^Gói (.*) cần đăng nhập lại$/, (m) => `Your ${m[1]} plan needs you to sign in again`],
);
Object.assign(VI2EN, {
  "Thư viện thiết kế cho nút Thiết kế: frontend-design, canvas-design, theme-factory và slack-gif-creator của Anthropic; Taste; UI/UX Pro Max (design system, UI styling, brand, banner); triết lý design engineering và animation của Emil Kowalski; Web Interface Guidelines của Vercel; UX Designer; 118 mẫu HTML của Awesome Design HTML; ảnh chụp App Store. Model tự chọn skill phù hợp cho từng việc.":
    "Design library for the Design button: Anthropic's frontend-design, canvas-design, theme-factory and slack-gif-creator; Taste; UI/UX Pro Max (design system, UI styling, brand, banner, slides); Emil Kowalski's design engineering and animation philosophy; Vercel's Web Interface Guidelines; UX Designer; Awesome Design HTML's 118 HTML samples; App Store screenshots. The model picks the right skill for each job.",
  "Cho nút Trình bày: slides (HTML có Chart.js, công thức viết slide) và design-system của UI/UX Pro Max, theme-factory và frontend-design của Anthropic, writing-guidelines của Vercel. Tệp .pptx được tạo bằng chạy code (python-pptx).":
    "For the Presentation button: UI/UX Pro Max's slides (HTML with Chart.js, slide-writing formulas) and design-system, Anthropic's theme-factory and frontend-design, Vercel's writing-guidelines. .pptx files are made by running code (python-pptx).",
  "Cho nút Tài liệu: internal-comms, doc-coauthoring (cùng viết tài liệu, đề xuất, đặc tả theo quy trình) và theme-factory của Anthropic, writing-guidelines của Vercel, brand (giọng văn thương hiệu) của UI/UX Pro Max. Tệp .docx / .pdf được tạo bằng chạy code (python-docx, reportlab).":
    "For the Document button: Anthropic's internal-comms, doc-coauthoring (co-writing docs, proposals and specs step by step) and theme-factory, Vercel's writing-guidelines, UI/UX Pro Max's brand (brand voice). .docx / .pdf files are made by running code (python-docx, reportlab).",
  "playwright-cli của Microsoft, webapp-testing, mcp-builder và skill-creator của Anthropic, react-best-practices và composition-patterns của Vercel. Hợp với Levitate.":
    "Microsoft's playwright-cli, Anthropic's webapp-testing, mcp-builder and skill-creator, Vercel's react-best-practices and composition-patterns. A good fit for Levitate.",
  "Gồm cả skill Office (docx, pdf, pptx, xlsx), nay Anthropic cũng cấp theo Apache-2.0. Synchro đọc LICENSE.txt của từng skill lúc cài.": "Includes the Office skills (docx, pdf, pptx, xlsx), which Anthropic now also licenses under Apache-2.0. Synchro reads each skill's LICENSE.txt when installing.",
  "Nhiều tác giả": "Various authors", "15 skill về animation, độ mượt, cảm giác native, rà soát chuyển động.": "15 skills on animation, smoothness, native feel and motion review.",
  "Gồm ui-ux-pro-max, design, design-system, ui-styling, brand, banner-design, slides.": "Includes ui-ux-pro-max, design, design-system, ui-styling, brand, banner-design, slides.",
  "Bộ tham chiếu thiết kế trang đơn.": "A reference set of single-page designs.", "Tạo ảnh marketing cho ứng dụng di động.": "Create marketing images for mobile apps.",
  "Nhờ hội đồng phản biện đọc lại": "Ask the critic panel to review", "Hội đồng phản biện không thấy lỗi": "The critic panel found no problems", "Hội đồng phản biện": "Critic panel",
  "Ngữ cảnh gửi cho model": "Context sent to the model", "12 tin gần nhất": "Last 12 messages", "6 tin gần nhất": "Last 6 messages",
  "Quay lại xem trước": "Back to preview", "Xem trong mã": "View in code", "Chạy server tĩnh cho trang demo": "Run a static server for the demo page",
  "Không kết nối được tới ElevenLabs. Tạm thời dùng giọng của trình duyệt.": "Couldn't connect to ElevenLabs. Using the browser's voice for now.",
  "Khóa ElevenLabs không còn hợp lệ. Nhà cung cấp dự phòng đang phục vụ Đọc văn bản và Chép lời; các tính năng khác tạm ẩn cho tới khi quản trị viên thay khóa ở Cài đặt → Providers.": "The ElevenLabs key is no longer valid. The backup provider is serving Text to Speech and Speech to Text; other features are hidden until an admin replaces the key in Settings → Providers.",
  "Không kết nối được tới ElevenLabs. Nhà cung cấp dự phòng đang phục vụ Đọc văn bản và Chép lời; các tính năng khác tạm ẩn cho tới khi kết nối lại.": "Couldn't connect to ElevenLabs. The backup provider is serving Text to Speech and Speech to Text; other features are hidden until the connection is back.",
  "Đã thêm tài liệu vào ngữ cảnh": "Added the document to the context", "Cập nhật lần cuối:": "Last updated:", "Không kết nối được tới máy chủ.": "Couldn't connect to the server.",
  "Không kết nối được tới Synchro. Kiểm tra mạng rồi thử lại.": "Couldn't connect to Synchro. Check your network and try again.",
});
SAME.add("Audio Native");
for (const w of ["Vi", "En", "Emil", "Kowalski", "Level", "Builder", "Leonxlnx", "Parth", "Jadhav", "Szilárd", "Hajba", "Ngân"]) SAME_WORDS.add(w);
RULES_EN.push([/^Cài từ github\.com\/(.*)$/, (m) => `Installed from github.com/${m[1]}`]);
Object.assign(VI2EN, {
  "Không tìm thấy giọng này (có thể đã bị xóa hoặc chưa được thêm vào tài khoản).": "This voice wasn't found (it may have been deleted or never added to the account).",
  "ElevenLabs không tìm thấy mục này.": "ElevenLabs couldn't find this item.", "Kết nối tới model bị ngắt giữa chừng.": "The connection to the model dropped midway.",
});
RULES_EN.push([/^Khóa ElevenLabs chưa được cấp quyền (.*)\. Vào elevenlabs\.io → API keys, sửa khóa và bật quyền này \(hoặc dùng khóa không giới hạn\)\.$/, (m) => `The ElevenLabs key lacks ${m[1] === "cho tính năng này" ? "the permission for this feature" : `the ${m[1]} permission`}. Go to elevenlabs.io → API keys, edit the key and turn this permission on (or use an unrestricted key).`]);
RULES_EN.push(
  [/^Không chuyển được tệp đính kèm cho (.+?): (.*)$/, (m) => `Couldn't pass the attachments to ${m[1]}: ${m[2]}`],
  [/^Không ghi được tệp đính kèm cho engine: (.*)$/, (m) => `Couldn't write the attachments for the engine: ${m[1]}`],
);
// Bộ não tự học, Hướng dẫn cho Synchro tự cập nhật (Cài đặt → Tài khoản).
Object.assign(VI2EN, { "Không tìm thấy bản này.": "This version wasn't found.", "Bộ não": "Brain" });
// Tệp đính kèm: giới hạn số tệp, quá nặng, không lấy được nội dung.
VI2EN["Không lấy được nội dung tệp đính kèm. Hãy gửi lại."] = "Couldn't read the attached files. Please send again.";
RULES_EN.push(
  [/^Mỗi tin nhắn gửi được tối đa (\d+) tệp: đã bỏ bớt (\d+) tệp cuối, hãy gửi phần còn lại ở tin nhắn sau\.$/, (m) => `Each message can carry up to ${m[1]} files: the last ${m[2]} were left out, send them in your next message.`],
  [/^Các tệp đính kèm quá nặng để gửi một lần \((\d+) MB, tối đa (\d+) MB\)\. Hãy chia ra nhiều tin nhắn\.$/, (m) => `The attachments are too large to send at once (${m[1]} MB, ${m[2]} MB max). Split them across several messages.`],
  [/^⚠️ (.+)$/, (m) => `⚠️ ${enOf(m[1])}`],
);
// Trình duyệt của Synchro: khung cạnh chat, trang Trình duyệt, Cài đặt → Khả năng, nhật ký thao tác của model.
Object.assign(VI2EN, {
  "Tự mở khi Synchro dùng trình duyệt": "Open automatically when Synchro uses the browser", "Synchro đang điều khiển trình duyệt": "Synchro is controlling the browser",
  "Hộp thoại của trang": "Page dialog", "cho biết": "says", "Không mở được trình duyệt.": "Couldn't open the browser.", "Mở trình duyệt": "Open the browser",
  "Trình duyệt của Synchro": "Synchro's browser", "Trình duyệt": "Browser", "Đang bật trình duyệt…": "Starting the browser…", "Dừng": "Stop",
  "Gõ địa chỉ hoặc từ khóa ở thanh trên (từ khóa sẽ tìm trên Google). Hoặc nhờ Synchro trong khung chat, ví dụ “mở trang … rồi điền biểu mẫu giúp mình”: Synchro tự thao tác ngay tại đây, bạn xem và giành lại quyền điều khiển bất cứ lúc nào.":
    "Type an address or keywords in the bar above (keywords search Google). Or ask Synchro in the chat, for example “open … and fill in the form for me”: Synchro works right here while you watch, and you can take over at any time.",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng Levitate và Cloud sandbox, nên chưa dùng được trình duyệt.": "Your administrator hasn't enabled Levitate and Cloud sandbox for your account, so the browser isn't available.",
  "Máy chủ chưa bật dịch vụ workspace nên chưa có trình duyệt.": "This server has no workspace service yet, so there is no browser.", "Đang kiểm tra…": "Checking…",
  "Đang đọc trang": "Reading the page", "Đang đọc chữ trên trang": "Reading the page text", "Đang cuộn trang": "Scrolling the page",
  "Đang kéo thả trên trang": "Dragging on the page", "Đang mở tab mới": "Opening a new tab", "Đang chuyển tab": "Switching tabs", "Đang đóng tab": "Closing a tab", "Đang xem các tab": "Listing tabs", "Đang xem các tệp đã tải về": "Listing downloaded files", "Đang đọc tệp vừa tải về": "Reading the downloaded file",
  "Đang chạy JavaScript trên trang": "Running JavaScript on the page", "Đang xem log của trang": "Reading the page log",
  "Đang quay lại trang trước": "Going back", "Đang tới trang sau": "Going forward", "Đang tải lại trang": "Reloading the page", "Đang chờ trang": "Waiting for the page", "Đang dùng trình duyệt": "Using the browser",
  "đọc chữ trên trang": "read the page text", "chụp màn hình trang": "took a screenshot", "kéo thả trên trang": "dragged on the page", "mở tab mới": "opened a new tab", "chuyển tab": "switched tabs", "đóng tab": "closed a tab",
  "xem các tab": "listed tabs", "trả lời hộp thoại của trang": "answered a page dialog", "chạy JavaScript trên trang": "ran JavaScript on the page", "xem log của trang": "read the page log",
  "quay lại trang trước": "went back", "tới trang sau": "went forward", "tải lại trang": "reloaded the page", "chờ trang": "waited for the page", "dùng trình duyệt": "used the browser",
});
for (const w of ["YouTube", "Wikipedia", "Google", "Desktop"]) SAME_WORDS.add(w);
RULES_EN.push(
  [/^(Đang )?mở (\S+)$/, (m) => `${m[1] ? "Opening" : "Opened"} ${m[2]}`],
  [/^(Đang )?bấm (phần tử \[(\d+)\]|vị trí (.+))$/, (m) => `${m[1] ? "Clicking" : "Clicked"} ${m[3] ? `element [${m[3]}]` : `at ${m[4]}`}`],
  [/^(Đang )?rê chuột lên (phần tử \[(\d+)\]|vị trí (.+))$/, (m) => `${m[1] ? "Hovering over" : "Hovered over"} ${m[3] ? `element [${m[3]}]` : m[4]}`],
  [/^(Đang )?gõ “(.*)”$/, (m) => `${m[1] ? "Typing" : "Typed"} “${m[2]}”`],
  [/^(Đang )?nhấn (.+)$/, (m) => `${m[1] ? "Pressing" : "Pressed"} ${m[2]}`],
  [/^(Đang )?chọn “(.*)”$/, (m) => `${m[1] ? "Selecting" : "Selected"} “${m[2]}”`],
  [/^(Đang )?tìm “(.*)” trên trang$/, (m) => `${m[1] ? "Finding" : "Found"} “${m[2]}” on the page`],
  [/^(Đang )?chờ trang hiện “(.*)”$/, (m) => `${m[1] ? "Waiting for" : "Waited for"} “${m[2]}”`],
  [/^(Đang )?tải tệp (.+) lên trang$/, (m) => `${m[1] ? "Uploading" : "Uploaded"} ${m[2]}`],
  [/^(Đang )?đọc tệp (.+) vừa tải về$/, (m) => `${m[1] ? "Reading" : "Read"} downloaded file ${m[2]}`],
  [/^(Đang )?cho trang quyền (.+)$/, (m) => `${m[1] ? "Granting" : "Granted"} the page ${m[2]} permission`],
  [/^(Đang )?chặn quyền (.+) cho trang$/, (m) => `${m[1] ? "Blocking" : "Blocked"} ${m[2]} permission for the page`],
  [/^(Đang )?làm (\d+) thao tác trên trang$/, (m) => `${m[1] ? "Doing" : "Did"} ${m[2]} actions on the page`],
  [/^(\d+)\/(\d+) thao tác$/, (m) => `${m[1]}/${m[2]} actions`],
  [/^Đang tải về: (.+)$/, (m) => `Downloading: ${m[1]}`],
  [/^Đã tải về (.+) \(thư mục Downloads của workspace\)$/, (m) => `Downloaded ${m[1]} (workspace Downloads folder)`],
  [/^Không tải được (.+)$/, (m) => `Couldn't download ${m[1]}`],
  [/^Gõ “(.*)”$/, (m) => `Typing “${m[1]}”`], [/^Chọn “(.*)”$/, (m) => `Selecting “${m[1]}”`], [/^Mở (\S+)$/, (m) => `Opening ${m[1]}`],
  [/^Nhấn (.+)$/, (m) => `Pressing ${m[1]}`], [/^Bấm (.+)$/, (m) => `Clicking ${m[1]}`], [/^Rê chuột (.+)$/, (m) => `Hovering ${m[1]}`], [/^Kéo thả (.+)$/, (m) => `Dragging ${m[1]}`], [/^Tải tệp (.+)$/, (m) => `Uploading ${m[1]}`],
  [/^(.+) cho biết$/, (m) => `${m[1]} says`],
);
// Chrome của bạn (tiện ích Synchro): khung trình duyệt, cài tiện ích + ghép nối, lỗi ghép nối, nhật ký thao tác.
Object.assign(VI2EN, {
  "Chrome của bạn": "Your Chrome", "Ghép nối với tài khoản của bạn": "Pair with your account",
  "Từ giờ cứ nhờ Synchro trong khung chat, ví dụ “mở Gmail trên Chrome của tôi”.": "From now on just ask Synchro in the chat, for example “open Gmail in my Chrome”.",
  "Bấm biểu tượng Synchro trên thanh công cụ của Chrome, nhập mã này rồi bấm Kết nối. Mã dùng một lần, hết hạn sau": "Click the Synchro icon in Chrome's toolbar, enter this code, then click Connect. The code works once and expires in",
  "Đang chờ trình duyệt kết nối…": "Waiting for the browser to connect…",
  "Mỗi tài khoản Synchro ghép nối trình duyệt của mình bằng một mã riêng; trên máy khác cứ đăng nhập tài khoản của bạn rồi làm lại các bước này.": "Each Synchro account pairs its own browsers with its own code; on another computer, just sign in to your account and repeat these steps.",
  "Lấy mã mới": "Get a new code", "Lấy mã ghép nối": "Get a pairing code", "Tải tiện ích Synchro": "Download the Synchro extension",
  "Dùng cho Chrome, Microsoft Edge, Brave và các trình duyệt nhân Chromium khác.": "Works with Chrome, Microsoft Edge, Brave and other Chromium-based browsers.",
  "Tải tiện ích (.zip)": "Download extension (.zip)", "Cài vào trình duyệt": "Install it in your browser", "Giải nén tệp vừa tải, được thư mục": "Unzip the downloaded file to get the folder",
  "Mở trang quản lý tiện ích:": "Open the extensions page:", "Sao chép, rồi dán vào thanh địa chỉ": "Copy, then paste into the address bar",
  "Bật Developer mode (Chế độ dành cho nhà phát triển) ở góc trên bên phải.": "Turn on Developer mode in the top right corner.",
  "(tải nhiều lần thì tên có thêm số, như": "(if you downloaded it more than once, the name has a number, like",
  "Bấm Load unpacked (Tải tiện ích đã giải nén) rồi chọn thư mục vừa giải nén: thư mục có tệp": "Click Load unpacked and choose the folder you just unzipped: the one with",
  "ngay bên trong.": "directly inside it.",
  "Bấm biểu tượng mảnh ghép trên thanh công cụ và ghim Synchro để dễ mở.": "Click the puzzle-piece icon in the toolbar and pin Synchro so it's easy to open.",
  "Máy chủ chưa bật dịch vụ workspace nên chưa nối được trình duyệt của bạn.": "This server has no workspace service yet, so it can't connect to your browser.",
  "Cho Synchro làm việc trên Chrome của bạn": "Let Synchro work in your Chrome",
  "Cài tiện ích Synchro một lần, rồi cứ nhờ trong khung chat. Synchro tự mở trang, bấm, gõ, điền biểu mẫu ngay trên trình duyệt của bạn, với các tài khoản bạn đã đăng nhập sẵn, với mọi model.":
    "Install the Synchro extension once, then just ask in the chat. Synchro opens pages, clicks, types and fills in forms right in your browser, with the accounts you're already signed in to, with any model.",
  "Synchro đang điều khiển": "Synchro is in control", "Chưa kết nối: mở trình duyệt có cài tiện ích Synchro, tiện ích tự kết nối.": "Not connected: open the browser that has the Synchro extension, and it connects by itself.",
  "Đổi trong cửa sổ tiện ích Synchro trên Chrome": "Change it in the Synchro extension window in Chrome", "Nhóm tab Synchro": "Synchro tab group", "Toàn quyền · mọi tab": "Full control · all tabs",
  "Thao tác gần nhất": "Last action",
  "Bạn xem trực tiếp ngay trên trình duyệt của mình. Tab Synchro đang làm có viền đậm quanh trang và dải cho biết Web, Desktop hay Autopilot đang điều khiển, với nút Dừng. Mỗi bên làm ở nhóm tab riêng, không đè lên tab bạn đang xem.":
    "You watch it live in your own browser. The tab Synchro is working in has a bold border and a bar that says whether Web, Desktop or Autopilot is in control, with a Stop button. Each one works in its own tab group, never over the tab you're looking at.",
  "Thử nhờ trong khung chat": "Try asking in the chat", "Mở Gmail trên Chrome của tôi và tóm tắt các thư chưa đọc": "Open Gmail in my Chrome and summarize my unread emails",
  "Đọc trang tôi đang mở trên Chrome rồi tóm tắt": "Read the page I have open in Chrome and summarize it", "Điền biểu mẫu đang mở trong tab của tôi bằng thông tin của tôi": "Fill in the form open in my tab with my details",
  "Trình duyệt đã ghép nối": "Paired browsers", "Thêm trình duyệt": "Add a browser", "Ngoại tuyến": "Offline", "Gỡ trình duyệt này": "Remove this browser",
  "Synchro làm việc trong trình duyệt riêng của nó, bạn xem trực tiếp ở đây": "Synchro works in its own browser and you watch it live here",
  "Synchro làm việc ngay trên Chrome / Edge / Brave của bạn, với các tài khoản bạn đã đăng nhập": "Synchro works right in your Chrome / Edge / Brave, with the accounts you're signed in to",
  "Tại đây ‹tiện ích Chrome›": "This one",
  "Dùng chung kết nối Web": "Sharing the Web connection",
  "Dùng chung kết nối Desktop": "Sharing the Desktop connection",
  "Chưa ghép nối": "Not paired",
  "Đoạn chat ở web dùng Chrome của bạn": "Web chats use your Chrome",
  "Đoạn chat ở Desktop dùng Chrome của bạn": "Desktop chats use your Chrome",
  "Ghép nối ‹tiện ích Chrome›": "Pair",
  "Ghép nối từ Synchro Web": "Pair from Synchro Web",
  "Ghép nối từ Synchro Desktop": "Pair from Synchro Desktop",
  "Không cần ghép thêm: Synchro dùng chung kết nối đang có.":
    "No need to pair again: Synchro shares the current connection.",
  "Tắt thì đoạn chat ở web không dùng Chrome của bạn. Autopilot không đổi.":
    "When off, web chats don't use your Chrome. Autopilot is unaffected.",
  "Tắt thì đoạn chat ở Desktop không dùng Chrome của bạn. Autopilot không đổi.":
    "When off, Desktop chats don't use your Chrome. Autopilot is unaffected.",
  "Tiện ích có bản mới: tải về, chép đè vào thư mục cũ rồi bấm tải lại.":
    "Extension update: download it, overwrite the old folder, then press reload.",
  "Tài khoản đã ghép nối 20 trình duyệt. Gỡ bớt trong Cài đặt → Extension.":
    "This account has 20 paired browsers. Remove some in Settings → Extension.",
  "Chrome đang tắt ở đây": "Chrome is off here",
  "Tab đang được dùng": "Tab in use",
  "Chrome chưa kết nối": "Chrome not connected", "Trình duyệt của Synchro bị khóa": "Synchro's browser is locked", "Không thấy tệp": "File not found", "Tên tệp đính kèm trong chat": "Name of a file attached in the chat",
  "Mã ghép nối gồm 8 ký tự, ví dụ ABCD-EFGH.": "The pairing code has 8 characters, like ABCD-EFGH.",
  "Mã ghép nối không đúng hoặc đã hết hạn. Lấy mã mới trong Synchro: Cài đặt → Extension.": "That pairing code is wrong or has expired. Get a new one in Synchro: Settings → Extension.",
  "Tài khoản không còn dùng được.": "This account can no longer be used.", "Thiếu khóa của tiện ích.": "The extension key is missing.",
  "Trình duyệt này đã bị gỡ khỏi Synchro. Ghép nối lại bằng mã mới.": "This browser was removed from Synchro. Pair it again with a new code.",
  "Không tìm thấy trình duyệt này.": "Browser not found.", "Máy chủ Synchro này chưa bật dịch vụ workspace.": "This Synchro server has no workspace service yet.",
  "Máy chủ Synchro này chưa bật dịch vụ workspace nên chưa nối được trình duyệt.": "This Synchro server has no workspace service yet, so it can't connect to browsers.",
});
RULES_EN.push(
  [/^(Đang )?mở (\S+) trên Chrome của bạn$/, (m) => `${m[1] ? "Opening" : "Opened"} ${m[2]} in your Chrome`],
  [/^Đã sao chép (\w+:\/\/extensions)$/, (m) => `Copied ${m[1]}`],
);
// Synchro Code: chế độ quyền, thẻ duyệt, kiểu xem / kiểu trả lời, trạng thái phiên, đồng bộ, trang được phép, cookie, tự sửa / tự lưu trữ PR.
// Chỉ thêm mục chưa có (không ghi đè bản dịch sẵn có của cùng chữ ở chỗ khác).
const addNew = (d: Record<string, string>, o: Record<string, string>) => { for (const [k, v] of Object.entries(o)) if (!Object.prototype.hasOwnProperty.call(d, k)) d[k] = v; };
addNew(VI2EN, UX_VI2EN);
addNew(VI2EN, DESIGN_VI2EN);
addNew(VI2EN, FX_VI2EN);
addNew(VI2EN, AUTH_VI2EN);
addNew(VI2EN, DESK_VI2EN);
addNew(VI2EN, DESKB_VI2EN);
addNew(VI2EN, ORCH_VI2EN);
// Số token của Orchestra: chữ "token" giống nhau ở hai ngôn ngữ; mục VI2EN chỉ để tiếng Anh có số nhiều.
SAME.add("≈{k} token"); SAME.add("≈ {n} credit");
RULES_EN.push(...ORCH_RULES_EN);
// Báo lỗi (Cài đặt → Báo lỗi / Hộp thư báo lỗi).
addNew(VI2EN, BUG_VI2EN);
// Không gian Code riêng (/code).
addNew(VI2EN, CODESPACE_VI2EN);
for (const w of CODESPACE_SAME) SAME.add(w);
RULES_EN.push(...CODESPACE_RULES_EN);
RULES_EN.push(...BUG_RULES_EN);
// Lỗi của lượt chat và dòng báo đổi model.
addNew(VI2EN, ERR_VI2EN);
RULES_EN.push(...ERR_RULES_EN);
// Đăng nhập một gói không xong.
addNew(VI2EN, PLANLOGIN_VI2EN);
RULES_EN.push(...PLANLOGIN_RULES_EN);
addNew(VI2EN, WORK_VI2EN);
addNew(VI2EN, CONN_VI2EN);
// Đứng trước: câu riêng của phần này phải thắng luật chung như "Không tải được …".
RULES_EN.unshift(...CONN_RULES_EN);
// Tên tính năng nhiều model cùng làm một việc: giữ nguyên ở cả hai ngôn ngữ. Thẻ của nhóm ghi "Workflow · 3 agent"
// như chủ sản phẩm chọn (thuật ngữ giữ nguyên); mục VI2EN của "{n} agent" chỉ để tiếng Anh có số nhiều.
SAME_WORDS.add("Orchestra");
SAME_WORDS.add("Workflow");
SAME_WORDS.add("agent");
SAME.add("{n} agent");
// Artifact, chia sẻ, xuất tệp.
addNew(VI2EN, {
  "Mọi phiên bản của artifact này sẽ bị xóa, không hoàn tác được.": "Every version of this artifact will be deleted. This can't be undone.",
  "Chưa xóa được artifact. Hãy thử lại.": "Couldn't delete the artifact. Please try again.",
  "Xóa artifact": "Delete artifact",
  "Phần này do người chia sẻ tạo, không phải trang của Synchro. Đừng nhập mật khẩu hay thông tin thanh toán vào đây.": "This part was made by the person who shared it and isn't a Synchro page. Don't enter passwords or payment details here.",
  "Báo cáo nội dung này": "Report this content", "Nội dung này có vấn đề gì?": "What's wrong with this content?", "Gửi báo cáo": "Send report",
  "Đã gửi báo cáo. Cảm ơn bạn.": "Report sent. Thank you.", "Chưa gửi được, hãy thử lại sau ít phút.": "Couldn't send it. Please try again in a few minutes.",
  "Bản chia sẻ chỉ đọc": "Read-only shared copy", "Không tìm thấy bản chia sẻ này.": "This shared copy wasn't found.",
});
RULES_EN.push(...UX_RULES_EN);
RULES_EN.push([/^(\d+) ảnh không đưa được vào bản chia sẻ nên người xem sẽ không thấy$/, (m) => `${m[1]} image(s) couldn't be included in the shared copy, so viewers won't see them`]);
addNew(VI2EN, OPS_VI2EN);
RULES_EN.push(...OPS_RULES_EN);
addNew(VI2EN, MODELS_VI2EN);
addNew(VI2EN, EXT_VI2EN);
RULES_EN.push(...MODELS_RULES_EN);
// Dịch một mảnh chèn trong chuỗi ghép (qua từ điển rồi luật dịch).
const enDeep = (s: string): string => { if (Object.prototype.hasOwnProperty.call(VI2EN, s)) return VI2EN[s]; for (const [re, f] of RULES_EN) { const m = s.match(re); if (m) return f(m); } return s; };
addNew(VI2EN, {
  "Không được phép": "Not allowed", "Gặp lỗi": "Hit an error", "Đã dừng giữa chừng": "Stopped partway", "Đang hỏi bạn": "Asking you",
  "Bình thường": "Normal", "Suy nghĩ": "Thinking", "Chi tiết": "Verbose",
  "Đã từ chối": "Denied", "Không còn chờ": "No longer waiting", "Luôn cho phép trang này": "Always allowed for this site", "Luôn cho phép trong phiên": "Always allowed in this session",
  "Đã cho phép": "Allowed", "Cho phép mọi lần sửa tệp": "Allow all file edits", "Luôn cho phép lệnh này": "Always allow this command",
  "Cho Synchro dùng trình duyệt trên trang này?": "Let Synchro use the browser on this site?", "Cho Synchro sửa tệp này?": "Let Synchro edit this file?",
  "Cho Synchro chạy lệnh này?": "Let Synchro run this command?", "Bảo Synchro nên làm thế nào thay vào đó…": "Tell Synchro what to do instead…",
  "Cho phép": "Allow", "Bảo làm khác…": "Do something else…", "Đang chờ bạn duyệt": "Waiting for your approval", "Synchro đang chờ bạn duyệt": "Synchro is waiting for your approval",
  "Thiếu câu hỏi.": "Missing question.", "Câu hỏi này không còn chờ trả lời.": "This question is no longer waiting for an answer.",
  "Không tìm thấy phiên.": "Session not found.", "Phiên quá lớn để đồng bộ.": "This session is too large to sync.", "Đồng bộ phiên Code đang tắt.": "Code session sync is off.",
  "Không tạo được nhánh mới.": "Couldn't create a new branch.", "Người dùng đã dừng.": "Stopped by the user.", "Chạy script của skill": "Run a skill script",
  "Hỏi trước": "Ask first", "Tự sửa tệp": "Edit files",
  "Hỏi bạn trước mỗi lần sửa tệp hay chạy lệnh (lệnh chỉ đọc như xem, tìm, git status thì không hỏi).": "Asks before every file edit or command (read-only commands like viewing, searching or git status don't ask).",
  "Tự sửa tệp, chỉ hỏi trước khi chạy lệnh có thể thay đổi máy (cài gói, xóa, push…).": "Edits files on its own and asks only before commands that can change things (installing packages, deleting, pushing…).",
  "Không hỏi gì: Synchro tự sửa tệp và chạy lệnh để làm xong việc.": "Never asks: Synchro edits files and runs commands on its own to finish the job.",
  "Kiểu xem": "Transcript view", "Kiểu trả lời": "Output style", "Gợi ý: bấm Tab để dùng": "Suggestion: press Tab to use it",
  "Chế độ quyền": "Permission mode", "Quyền của Synchro trong phiên này": "Synchro's permissions in this session",
  "Đang tắt ở Cài đặt → Quyền và an toàn (Cho phép chế độ Tự động).":
    "Turned off in Settings → Permissions and safety (Allow auto mode).",
  "Đã bỏ các quyền \"luôn cho phép\" của phiên": "Cleared this session's \"always allow\" permissions", "quyền \"luôn cho phép\"": "\"always allow\" permissions",
  "Đang chạy": "Running", "Cần bạn": "Needs you", "Chờ xem lại": "Ready for review", "Xong": "Done",
  "Đã khôi phục phiên code": "Code session restored", "Đã lưu trữ phiên code": "Code session archived", "Khôi phục": "Restore", "Code đã lưu trữ ·": "Archived code ·",
  "Đã gộp": "Merged", "Đã đóng": "Closed",
  "Bật \"Cho phép chế độ Tự động\" để Synchro tự sửa PR (lượt chạy nền không có ai bấm duyệt).": "Turn on \"Allow auto mode\" so Synchro can fix pull requests (background runs have nobody to approve them).",
  "Mặc định": "Default", "Học cùng": "Learning",
  "Làm việc gọn, tập trung vào kết quả.": "Works concisely and focuses on the result.",
  "Vừa làm vừa giải thích lựa chọn trong code và cách code này chạy.": "Explains the choices in the code and how it works as it goes.",
  "Cùng làm: Synchro để lại vài phần nhỏ, có ý nghĩa cho bạn tự viết, rồi xem lại giúp bạn.": "Works with you: Synchro leaves a few small, meaningful parts for you to write, then reviews them.",
});
RULES_EN.push(
  [/^Dùng trình duyệt trên (\S+)$/, (m) => `Use the browser on ${m[1]}`],
  [/^Ghi tệp (.+)$/, (m) => `Write file ${m[1]}`],
  [/^Sửa tệp (.+)$/, (m) => `Edit file ${m[1]}`],
  [/^Luôn cho phép (\S+)$/, (m) => `Always allow ${m[1]}`],
  [/^Chờ bạn duyệt: ([\s\S]+)$/, (m) => `Waiting for your approval: ${enDeep(m[1])}`],
  [/^Kiểu trả lời: (.+)$/, (m) => `Output style: ${enDeep(m[1])}`],
  [/^Chế độ quyền: (.+)$/, (m) => `Permission mode: ${enDeep(m[1])}`],
  [/^CI vẫn lỗi sau (\d+) lần tự sửa, chờ bạn xem$/, (m) => `CI still failing after ${m[1]} automatic fixes, waiting for you`],
  [/^CI của PR #(\d+) vẫn lỗi, cần bạn xem$/, (m) => `CI on PR #${m[1]} is still failing and needs you`],
  [/^không chuẩn bị được nhánh (\S*): ([\s\S]*)$/, (m) => `couldn't prepare branch ${m[1]}: ${m[2]}`],
  [/^Đang tự sửa PR #(\d+)$/, (m) => `Fixing PR #${m[1]}`],
  [/^push lỗi: ([\s\S]*)$/, (m) => `push failed: ${m[1]}`],
  [/^Đã tự sửa PR #(\d+), chờ CI$/, (m) => `Fixed PR #${m[1]}, waiting for CI`],
  [/^Đã xem PR #(\d+), không cần đổi code$/, (m) => `Reviewed PR #${m[1]}, no code changes needed`],
  [/^Đã tự sửa và đẩy (\d+) commit lúc (.+)$/, (m) => `Fixed and pushed ${m[1]} commit${m[1] === "1" ? "" : "s"} at ${m[2]}`],
  [/^Đã xem, không cần đổi code lúc (.+)$/, (m) => `Reviewed, no code changes needed, at ${m[1]}`],
  [/^PR #(\d+) đã gộp$/, (m) => `PR #${m[1]} merged`],
  [/^PR #(\d+) đã đóng$/, (m) => `PR #${m[1]} closed`],
);
addNew(VI2EN, { "Synchro đang tự sửa": "Synchro is fixing it", "Đang mở": "Open" });
RULES_EN.push([/^Đã push · pull request #(\d+)$/, (m) => `Pushed · pull request #${m[1]}`]);
// Tệp gửi kèm trong Synchro Code (thẻ tệp giống Claude, thư mục / .zip nguyên khối vào workspace).
Object.assign(VI2EN, { "Thả tệp, thư mục hoặc .zip để gửi kèm tin nhắn": "Drop files, folders or .zip files to attach them", "giải nén lỗi": "extraction failed" });
RULES_EN.push(
  [/^Thư mục "(.+)" trống$/, (m) => `Folder "${m[1]}" is empty`],
  [/^Không nén được thư mục "(.+)"$/, (m) => `Couldn't compress the folder "${m[1]}"`],
  [/^"(.+)" là tệp nén bị hỏng, không mở được\.$/, (m) => `"${m[1]}" is a damaged archive and can't be opened.`],
  [/^\(Tệp "(.+)", (.+) byte: không đọc được nội dung dạng chữ\. ?(.*)\)$/, (m) => `(File "${m[1]}", ${m[2]} bytes: its content can't be read as text. ${m[3]})`],
  [/^Không chép được (.+) vào workspace: (.*)$/, (m) => `Couldn't copy ${m[1]} into the workspace: ${m[2]}`],
  [/^"(.+)" không còn trên máy chủ, hãy tải lên lại\.$/, (m) => `"${m[1]}" is no longer on the server, please upload it again.`],
  [/^"(.+)" chưa tải lên được$/, (m) => `"${m[1]}" couldn't be uploaded`],
  [/^"(.+)" vượt quá giới hạn (\d+)MB \(sau khi nén\)$/, (m) => `"${m[1]}" exceeds the ${m[2]}MB limit (after compression)`],
  [/^Xóa (.+\.[A-Za-z0-9]{1,8})$/, (m) => `Remove ${m[1]}`],
  [/^\[Tệp đã gửi ở lượt trước: (.+) \(không còn trên máy chủ\)\]$/, (m) => `[File sent in an earlier turn: ${m[1]} (no longer on the server)]`],
  [/^\[Ảnh đã gửi ở lượt trước: (.+)\]$/, (m) => `[Image sent in an earlier turn: ${m[1]}]`],
);

// Autopilot (tasksui.tsx): giao việc, kế hoạch, kết quả, đề xuất chờ duyệt, việc tự động
addNew(VI2EN, {
  "Múi giờ ‹autopilot›": "Time zone",
  "Hẹn giờ ‹autopilot›": "Schedule it",
  "đã chạy ‹autopilot›": "done",
  "Trường phút của cron không hợp lệ (cho phép 0–59, *, dấu phẩy, a-b, /bước).":
    "The cron minute field is invalid (allowed 0–59, *, commas, a-b, /step).",
  "Trường giờ của cron không hợp lệ (cho phép 0–23, *, dấu phẩy, a-b, /bước).":
    "The cron hour field is invalid (allowed 0–23, *, commas, a-b, /step).",
  "Trường ngày của cron không hợp lệ (cho phép 1–31, *, dấu phẩy, a-b, /bước).":
    "The cron day field is invalid (allowed 1–31, *, commas, a-b, /step).",
  "Trường tháng của cron không hợp lệ (cho phép 1–12 hoặc JAN–DEC, *, dấu phẩy, a-b, /bước).":
    "The cron month field is invalid (allowed 1–12 or JAN–DEC, *, commas, a-b, /step).",
  "Trường thứ của cron không hợp lệ (cho phép 0–7 hoặc SUN–SAT, *, dấu phẩy, a-b, /bước).":
    "The cron weekday field is invalid (allowed 0–7 or SUN–SAT, *, commas, a-b, /step).",
  "Autopilot: “{title}” có đề xuất chờ bạn duyệt": "Autopilot: “{title}” has a proposal waiting for your approval",
  "Autopilot đã xong “{title}”": "Autopilot finished “{title}”",
  "Autopilot gặp lỗi khi chạy “{title}”": "Autopilot hit an error running “{title}”",
  "Thông báo mới: “{title}”": "New notice: “{title}”", "Mở đoạn chat": "Open the chat",
  "Mở Autopilot ‹autopilot›": "Open Autopilot",
  "Synchro có thông báo mới cho bạn.": "Synchro has a new notice for you.",
  "Autopilot gặp lỗi khi chạy việc này, mở để xem chi tiết.":
    "Autopilot hit an error running this task. Open it to see the details.",
  "Đoạn chat kết quả chưa về máy này, hãy thử lại sau giây lát":
    "The result chat hasn't reached this device yet. Try again in a moment",
  "Autopilot có đề xuất cần bạn duyệt.": "Autopilot has a proposal for you to review.",
  "Autopilot đã xong, mở để xem kết quả và hỏi tiếp.": "Autopilot finished. Open it to see the result and follow up.",
  "Đã giao, Synchro bắt đầu trong vòng một phút": "Assigned. Synchro starts within a minute",
  "Đã tạo và đang chạy thử, xong sẽ có thông báo":
    "Created and running a test now. You'll get a notification when it's done",
  "Đã lên lịch cho Autopilot": "Scheduled in Autopilot",
  "Đã lưu việc của Autopilot": "Autopilot task saved",
  "Sửa việc của Autopilot": "Edit Autopilot task",
  "Việc mới cho Autopilot": "New Autopilot task",
  "Xem lại và sửa nếu cần. Synchro chạy việc này trên máy chủ, kể cả khi bạn đóng tab hay gập máy.":
    "Review and edit if needed. Synchro runs this on its server, even after you close the tab or your laptop.",
  "Biểu thức cron": "Cron expression",
  "Năm trường: phút giờ ngày tháng thứ (0 = Chủ nhật).": "Five fields: minute hour day month weekday (0 = Sunday).",
  "Ví dụ 0 9 1 * * là 9:00 ngày 1 hằng tháng; 30 8,17 * * 1-5 là 8:30 và 17:30 từ thứ Hai tới thứ Sáu.":
    "For example 0 9 1 * * is 9:00 on the 1st of every month; 30 8,17 * * 1-5 is 8:30 and 17:30 Monday to Friday.",
  "Mỗi giờ chạy tối đa một lần.": "Runs at most once an hour.",
  "múi giờ của máy này": "this device's time zone",
  "Ngày": "Date",
  "Levitate dùng trình duyệt của Synchro trên máy chủ khi cần mở web.":
    "Levitate uses Synchro's browser on the server when it needs the web.",
  "Lệnh cần duyệt (khi tắt chế độ Tự động trong Cài đặt của Levitate) thành đề xuất ở mục Cần duyệt.":
    "Commands that need approval (when Auto mode is off in Levitate settings) become proposals under To approve.",
  "Viết như khi nhắn cho Synchro.": "Write it like a message to Synchro.",
  "Mọi thứ chat làm được đều dùng được ở đây: connector, skill, web, chạy code, artifact, ảnh, tệp.":
    "Everything chat can do works here: connectors, skills, web, running code, artifacts, images, files.",
  "Gửi email khi xong": "Email me when done",
  "Lên lịch": "Schedule",
  "Synchro đang làm việc đã duyệt, xong sẽ có thông báo":
    "Synchro is doing the approved task. You'll get a notification when it's done",
  "Mở đoạn chat để hỏi tiếp": "Open the chat to follow up",
  "Đang chạy trên máy chủ, xong sẽ có thông báo": "Running on the server. You'll get a notification when it's done",
  "Kết quả cũ trong Autopilot cũng bị xóa. Đoạn chat kết quả vẫn giữ.":
    "Its past results in Autopilot are deleted too. Result chats are kept.",
  "Chỉ gỡ khỏi danh sách Kết quả; việc tự động, lịch chạy và đoạn chat kết quả giữ nguyên.":
    "Only removed from Results; tasks, schedules and result chats stay.",
  "Kết quả đang chạy được giữ lại.": "Results still running are kept.",
  "Chạy tiếp theo lịch": "Resume schedule",
  "Tạm dừng": "Pause",
  "Kết quả cũ của các việc này trong Autopilot cũng bị xóa. Đoạn chat kết quả vẫn giữ.":
    "Their past results in Autopilot are deleted too. Result chats are kept.",
  "Giao việc hoặc lên lịch, Synchro tự làm kể cả khi bạn tắt tab hay gập máy.":
    "Hand off a task or schedule it. Synchro does it even after you close the tab or your laptop.",
  "Xong là có thông báo, kết quả thành đoạn chat để bạn hỏi tiếp.":
    "When it's done you get a notification, and the result becomes a chat you can follow up in.",
  "Giao một việc ở ô phía trên (ví dụ giá cổ phiếu mỗi sáng, repo GitHub hay mỗi ngày).":
    "Hand off a task in the box above (for example stock prices every morning, or interesting GitHub repos every day).",
  "Synchro tự chạy, kết quả hiện ở đây và thành đoạn chat để bạn hỏi tiếp.":
    "Synchro runs it, the result shows up here and becomes a chat you can follow up in.",
  "đang tạm dừng": "paused",
  "Chạy theo lịch": "Run on schedule",
  "Mở kết quả gần nhất": "Open latest result",
  "Một lần, vào lúc đã hẹn": "Once, at a set time",
  "Tùy chỉnh (cron)": "Custom (cron)",
  "Một lần lúc": "Once at",
  "Chưa tải được Autopilot": "Couldn't load Autopilot",
  "Cron cần đúng 5 trường: phút giờ ngày tháng thứ (ví dụ \"30 8 * * 1-5\").":
    "Cron needs exactly 5 fields: minute hour day month weekday (for example \"30 8 * * 1-5\").",
  "Autopilot chạy tối đa mỗi giờ một lần: trường phút của cron phải là một số (0–59).":
    "Autopilot runs at most once an hour: the cron minute field must be a single number (0–59).",
  "Biểu thức cron này không có lần chạy nào trong 18 tháng tới.":
    "This cron expression has no run in the next 18 months.",
  "Giờ hẹn đã qua. Hãy chọn một thời điểm trong tương lai, hoặc chọn \"Một lần, chạy ngay\".":
    "That time has already passed. Pick a time in the future, or choose \"Once, run now\".",
  "Nhật ký": "Log", "Ẩn nhật ký": "Hide log", "Lỗi:": "Error:",
  "Đã tạo, Synchro chạy trong vòng một phút": "Created, Synchro will run it within a minute",
  "Đã tạo và đang chạy thử, kết quả vào Autopilot":
    "Created and running a test now, the result will arrive in Autopilot",
  "Đã tạo việc tự động": "Automation created", "Sửa việc tự động": "Edit automation", "Kế hoạch của Synchro": "Synchro's plan", "Việc tự động mới": "New automation",
  "Đổi lịch, trình duyệt hay hướng dẫn; lần chạy tới dùng ngay bản mới.": "Change the schedule, browser or instructions; the next run uses the new version.",
  "Xem lại và sửa nếu cần. Synchro chạy việc này trên máy chủ theo lịch, kể cả khi bạn tắt máy.": "Review and edit if needed. Synchro runs this on its server on schedule, even when your computer is off.",
  "Ví dụ: Giá cổ phiếu mỗi sáng": "e.g. Stock prices every morning", "Mỗi vài giờ": "Every few hours", "Thứ Hai – thứ Sáu": "Monday – Friday", "Cách nhau": "Every",
  "Hướng dẫn chi tiết cho Synchro": "Detailed instructions for Synchro", "Synchro sẽ hỏi bạn trước khi": "Synchro will ask you before", "Cần có để chạy tốt": "Needed to run well",
  "Nhớ kết quả các lần trước": "Remember previous results", "So sánh với lần trước, không báo hay đề xuất lại điều đã có.": "Compares with the last run and doesn't repeat what was already reported or proposed.",
  "Tạo và chạy thử ngay": "Create and test now", "Tạo việc tự động": "Create automation",
  "Giao việc cho Synchro, ví dụ: mỗi sáng 8h tra giá cổ phiếu FPT, phân tích và gợi ý giao dịch": "Give Synchro a job, e.g. every morning at 8 check the FPT stock price, analyse it and suggest a trade",
  "Ví dụ: 8h sáng tra giá cổ phiếu FPT": "For example: check the FPT stock price at 8 am",
  "Thu nhỏ hình": "Zoom out", "Phóng to hình": "Zoom in",
  "Giao việc cho Synchro": "Give Synchro a job", "Tự đặt": "Set up manually", "Đang lên kế hoạch…": "Planning…", "Lên kế hoạch": "Plan it",
  "Đã bỏ qua đề xuất": "Proposal dismissed", "Đã tạo skill": "Skill created",
  "Synchro đang làm việc đã duyệt, kết quả vào Autopilot":
    "Synchro is doing the approved task, the result will arrive in Autopilot",
  "Đã duyệt": "Approved", "Đã bỏ qua": "Dismissed", "Đang làm": "In progress", "Đã cho phép": "Allowed",
  "Việc tự động cần mở trang này nhưng trang chưa có trong danh sách trang được phép.": "The automation needs this site, but it isn't on your list of allowed sites yet.",
  "Công cụ này đang để chế độ hỏi trước mỗi lần dùng. Tham số:": "This tool is set to ask before each use. Arguments:",
  "Xem và sửa SKILL.md": "View and edit SKILL.md", "Xem và sửa việc Synchro sẽ làm": "View and edit what Synchro will do", "tệp kèm theo": "attached files",
  "Đến giờ chạy nhưng Chrome của bạn đang tắt. Synchro chạy ngay khi Chrome kết nối lại, hoặc sau 12 giờ thì chạy bằng trình duyệt của Synchro.": "It's time to run, but your Chrome is off. Synchro runs as soon as Chrome reconnects, or after 12 hours with Synchro's browser.",
  "Synchro đang chạy việc này trên máy chủ": "Synchro is running this on its server", "Đề xuất của lần chạy này": "Proposals from this run",
  "Xóa việc tự động này? Kết quả cũ trong Autopilot cũng bị xóa.":
    "Delete this automation? Its past results in Autopilot are deleted too.",
  "Giao việc một lần, Synchro tự làm theo lịch trên máy chủ, kể cả khi bạn tắt máy. Kết quả và những việc cần bạn duyệt nằm ở đây.": "Hand off a job once and Synchro does it on schedule on its server, even when your computer is off. Results and anything that needs your approval land here.",
  "việc đang chạy theo lịch trên máy chủ": "automations running on schedule on the server", "Máy chủ Synchro sẵn sàng chạy việc của bạn": "Synchro's server is ready to run your jobs",
  "Mỗi": "Every", "Chrome của bạn đang kết nối": "Your Chrome is connected", "Chrome của bạn chưa kết nối": "Your Chrome isn't connected", "Chưa cài tiện ích Synchro cho Chrome": "Synchro extension for Chrome not installed",
  "Việc cần tài khoản của bạn chạy được trên Chrome của bạn": "Jobs that need your accounts can run in your Chrome", "Mở Chrome có cài tiện ích Synchro để việc cần tài khoản của bạn chạy được": "Open Chrome with the Synchro extension so jobs that need your accounts can run",
  "Cần duyệt": "To approve", "Việc tự động": "Automations", "Thứ Hai – thứ Sáu lúc": "Monday – Friday at", "Lọc theo việc": "Filter by automation", "Mọi việc": "All automations",
  "Giao một việc ở ô phía trên (ví dụ giá cổ phiếu mỗi sáng, repo GitHub hay mỗi ngày). Synchro tự chạy và gửi kết quả vào đây.": "Hand off a job in the box above (e.g. stock prices every morning, great GitHub repos every day). Synchro runs it and sends the results here.",
  "Đang chạy trên máy chủ…": "Running on the server…", "Đang chờ Chrome của bạn kết nối": "Waiting for your Chrome to connect", "đề xuất": "proposals",
  "Không có gì cần duyệt": "Nothing to approve", "Việc cần bạn đồng ý (tạo skill, gửi tin, mở trang web mới…) Synchro không tự làm mà gửi vào đây. Bạn chỉ việc duyệt.": "Synchro never does things that need your consent (creating skills, sending messages, opening new sites…) on its own; it sends them here. You just approve.",
  "Đã duyệt hết. Đề xuất mới sẽ hiện ở đây.": "All caught up. New proposals will show up here.", "Đã xử lý gần đây": "Recently handled",
  "Chưa có việc tự động nào": "No automations yet", "Giao việc ở ô phía trên, Synchro lên kế hoạch để bạn xem lại trước khi tạo.": "Hand off a job in the box above; Synchro drafts a plan for you to review before it's created.",
  "đang chờ Chrome": "waiting for Chrome", "Lần gần nhất lỗi": "Last run failed", "Lần gần nhất": "Last run", "chờ duyệt": "to approve", "Xem kết quả": "View results", "Xóa việc tự động": "Delete automation",
  "Giá cổ phiếu mỗi sáng": "Stock prices every morning", "Bản tin AI buổi sáng": "Morning AI briefing", "Theo dõi giá sản phẩm": "Track a product's price", "Repo GitHub hay → skill": "Great GitHub repos → skills",
  "Thứ Hai đến thứ Sáu lúc 8h30 sáng, tra giá cổ phiếu FPT và VNM (giá đóng cửa hôm trước, khối lượng, tin mới), phân tích xu hướng và đưa ra gợi ý giao dịch kèm lý do và rủi ro": "Monday to Friday at 8:30 am, check the FPT and VNM stock prices (previous close, volume, latest news), analyse the trend and suggest a trade with reasons and risks",
  "Mỗi ngày lúc 7h sáng, lên GitHub tìm những repo mới có ý tưởng hay, tốt, đột phá ở mọi lĩnh vực, phân tích từng repo và chuyển repo đáng giá nhất thành skill (hỏi tôi trước khi tạo skill)": "Every day at 7 am, search GitHub for new repos with great, breakthrough ideas in any field, analyse each one and turn the most valuable into a skill (ask me before creating the skill)",
  "Mỗi ngày 7h sáng tóm tắt 5 tin công nghệ và AI quan trọng nhất trong 24 giờ qua, mỗi tin một đoạn ngắn kèm nguồn": "Every day at 7 am, summarise the 5 most important tech and AI stories of the past 24 hours, one short paragraph each with sources",
  "Mỗi 6 giờ kiểm tra giá iPhone 17 Pro 256GB ở các nhà bán lẻ lớn tại Việt Nam, so với lần trước và báo rõ nơi nào đang rẻ nhất": "Every 6 hours check the price of the iPhone 17 Pro 256GB at major Vietnamese retailers, compare with last time and say which store is cheapest",
  "Trình duyệt của Synchro": "Synchro's browser", "Chrome của bạn": "Your Chrome",
  "Trình duyệt của Synchro trên máy chủ (chạy được cả khi máy bạn tắt); Chrome của bạn khi cần tài khoản bạn đã đăng nhập và Chrome đang mở.": "Synchro's browser on the server (works even when your computer is off); your Chrome when the job needs accounts you're signed in to and Chrome is open.",
  "Luôn chạy trên máy chủ, không đụng tới Chrome của bạn.": "Always runs on the server and never touches your Chrome.",
  "Dùng tài khoản bạn đã đăng nhập. Đến giờ mà Chrome đang tắt thì chờ bạn mở lại (tối đa 12 giờ) rồi mới chạy.": "Uses the accounts you're signed in to. If Chrome is off when it's time, it waits for you to open it (up to 12 hours) before running.",
  "Tạo skill": "Create skill", "Cho phép trang web": "Allow a website", "Dùng công cụ": "Use a tool", "Cho phép làm": "Allow it", "Cho phép trang này": "Allow this site", "Cho phép chạy": "Allow the run",
  "Việc tự động đã chạy xong và có đề xuất chờ bạn duyệt.":
    "An automation finished and has proposals waiting for your approval.",
  "Việc tự động đã chạy xong. Mở Autopilot để xem kết quả.":
    "An automation finished. Open Autopilot to see the result.",
  "Tự động: chọn model hợp với việc, lỗi thì chuyển model khác": "Auto: picks the right model for the job and switches models on errors",
  "Đã lưu việc tự động": "Automation saved", "Đã xóa việc tự động": "Automation deleted", "Hôm nay": "Today", "Hôm qua": "Yesterday", "Model": "Model", "Trình duyệt": "Browser",
});
addNew(VI2EN, {
  "Thiếu mã đề xuất hoặc quyết định (approve | reject).": "Missing proposal ID or decision (approve | reject).", "Hãy viết việc bạn muốn Synchro tự làm.": "Describe the job you want Synchro to do.",
  "Không tìm thấy đề xuất.": "Proposal not found.", "Đề xuất này đang được thực hiện.": "This proposal is being carried out.", "Đề xuất này đã được xử lý.": "This proposal has already been handled.",
  "Công cụ này không còn (connector đã gỡ hoặc tắt).": "This tool is no longer available (the connector was removed or turned off).", "đã duyệt": "approved",
  "Việc tự động cần có tên.": "The automation needs a name.", "Yêu cầu của việc tự động trống hoặc quá dài (tối đa 8.000 ký tự).": "The automation's instructions are empty or too long (8,000 characters max).",
  "Không tìm thấy việc tự động.": "Automation not found.",
  "Autopilot đã có quá nhiều đề xuất chờ duyệt.": "Your Autopilot already has too many proposals waiting for approval.",
  "Việc này đặt chạy bằng Chrome của bạn nhưng Chrome chưa kết nối với Synchro. Mở Chrome có cài tiện ích Synchro rồi thử lại, hoặc đổi trình duyệt của việc thành Tự chọn.": "This automation is set to run in your Chrome, but Chrome isn't connected to Synchro. Open Chrome with the Synchro extension and try again, or switch the automation's browser to Automatic.",
});
// Thời lượng "5 phút" / "12 giờ" trong ghi chú của việc tự động.
const durEn = (s: string) => s.replace(/(\d+) phút/, (_, n) => `${n} minute${n === "1" ? "" : "s"}`).replace(/(\d+) giờ/, (_, n) => `${n} hour${n === "1" ? "" : "s"}`);
RULES_EN.push(
  [/^Đã chờ Chrome của người dùng kết nối lại (.+) rồi mới chạy\.$/, (m) => `Waited ${durEn(m[1])} for your Chrome to reconnect before running.`],
  [/^Chrome của người dùng không kết nối suốt (.+): làm bằng trình duyệt của Synchro, phần cần tài khoản của người dùng thì ghi rõ chưa làm được\.$/, (m) => `Your Chrome stayed disconnected for ${durEn(m[1])}, so Synchro's browser was used; anything that needs your accounts is marked as not done.`],
  [/^Thử lại lần (\d+)\/(\d+) vì lần trước lỗi: ([\s\S]*)$/,
    (m) => `Retry ${m[1]}/${m[2]} because the previous run failed: ${enDeep(m[3])}`],
  [/^Mỗi tài khoản có tối đa (\d+) việc tự động\.$/, (m) => `Each account can have up to ${m[1]} automations.`],
  [/^Mỗi lần chạy gửi tối đa (\d+) đề xuất\.$/, (m) => `Each run can send up to ${m[1]} proposals.`],
);
addNew(VI2EN, {
  "Cách làm": "How it runs", "Tra cứu & xử lý": "Research & process",
  "Tìm web, trình duyệt, Chrome của bạn, connector, skill, chạy code. Hợp với báo cáo, phân tích, theo dõi, soạn nội dung.": "Web search, browser, your Chrome, connectors, skills, code runs. Good for reports, analysis, monitoring and writing.",
  "Làm trong workspace riêng, giữ lại giữa các lần chạy: sửa tệp, chạy lệnh, git, mở pull request trên repo của bạn.": "Works in its own workspace that persists between runs: edits files, runs commands, uses git and opens pull requests on your repos.",
  "Levitate dùng trình duyệt của Synchro trên máy chủ khi cần mở web. Lệnh cần duyệt (khi chế độ Tự động đang tắt trong Cài đặt của Levitate) sẽ thành đề xuất trong Autopilot.":
    "Levitate uses Synchro's browser on the server when it needs the web. Commands that need approval (when Auto mode is off in Levitate settings) become proposals in Autopilot.",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng Levitate, nên việc này chưa chạy bằng Levitate được.": "Your administrator hasn't enabled Levitate for your account, so this automation can't run with Levitate yet.",
  "Thiếu thông tin việc tự động.": "Missing automation details.",
});
addNew(VI2EN, { "Việc tự động không dùng được những khả năng đang tắt. Bấm để mở Cài đặt.": "Automations can't use capabilities that are turned off. Click to open Settings." });

// Xuất skill / thư viện thành .zip (server/skillexport.ts).
Object.assign(VI2EN, { "Đã xuất": "Exported", "Không xuất được skill này.": "Could not export this skill.", "Không có skill này.": "This skill does not exist.", "Không tìm thấy thư viện.": "Library not found." });
Object.assign(VI2EN, {
  "Trang này mô tả những dữ liệu Synchro (synchro.net.nz) lưu khi bạn dùng dịch vụ, lưu ở đâu, trong bao lâu, gửi cho ai và cách bạn kiểm soát chúng.": "This page describes the data Synchro (synchro.net.nz) stores when you use the service, where it is kept, for how long, who it is sent to and how you control it.",
  "Dữ liệu lưu trên máy chủ của Synchro": "Data stored on Synchro's server",
  "email, tên, ảnh đại diện, hồ sơ bạn điền (họ tên, ngày sinh, nghề nghiệp), hướng dẫn tùy chỉnh. Mật khẩu chỉ được lưu dưới dạng băm (scrypt), không ai đọc được mật khẩu gốc. Giữ tới khi bạn xóa tài khoản.": "email, name, avatar, the profile you fill in (full name, date of birth, occupation) and custom instructions. Passwords are stored only as a hash (scrypt), so nobody can read the original. Kept until you delete your account.",
  "Đăng nhập bằng Google, GitHub hoặc Apple:": "Sign in with Google, GitHub or Apple:",
  "chúng tôi chỉ nhận email đã xác minh, tên và ảnh đại diện công khai. Không truy cập Gmail, Drive hay dữ liệu nào khác, trừ khi bạn tự kết nối GitHub cho Levitate.": "we only receive your verified email, name and public avatar. We don't access Gmail, Drive or anything else, unless you connect GitHub for Levitate yourself.",
  "thời điểm đăng nhập, địa chỉ IP và loại trình duyệt, để bạn xem và đăng xuất các thiết bị trong Cài đặt → Tài khoản. Hết hạn sau 30 ngày không dùng.": "sign-in time, IP address and browser type, so you can review and sign out devices in Settings → Account. They expire after 30 days without use.",
  "Lượt trả lời đang chạy và vừa xong:": "Running and recent replies:",
  "tin nhắn, câu trả lời, các bước công cụ, để câu trả lời vẫn chạy khi bạn đóng trang. Tự xóa sau 7 ngày; lượt của đoạn chat ẩn danh xóa khoảng 10 phút sau khi xong.": "messages, replies and tool steps, so a reply keeps running when you close the page. Deleted automatically after 7 days; replies in incognito chats are deleted about 10 minutes after finishing.",
  "Phiên của ứng dụng AI bạn đã đăng nhập:": "Sessions of the AI apps you signed in to:",
  "Claude Code, Codex, Antigravity, Grok chạy trên máy chủ bằng chính gói của bạn. Thông tin đăng nhập của các gói này (được mã hóa hoặc nằm trong thư mục riêng của tài khoản) giữ tới khi bạn đăng xuất gói hoặc xóa tài khoản. Lịch sử phiên do chúng ghi giữ tới khi bạn xóa đoạn chat đó, đăng xuất gói hoặc xóa tài khoản.": "Claude Code, Codex, Antigravity and Grok run on the server with your own plan. Their sign-in credentials (encrypted or in your account's own folder) are kept until you sign out of the plan or delete your account. The session history they write is kept until you delete that chat, sign out of the plan or delete your account.",
  "Bộ não và bộ nhớ:": "Brain and memory:",
  "ghi chú được chắt lọc từ đoạn chat, ký ức, lịch sử hướng dẫn. Giữ tới khi bạn xóa hoặc tắt trong Cài đặt → Bộ não.": "notes distilled from your chats, memories and instruction history. Kept until you delete or turn them off in Settings → Brain.",
  "Tệp tải lên:": "Uploaded files:",
  "tệp gốc và phần chữ trích ra. Chỉ tài khoản đã tải tệp lên đọc được. Giữ tới khi bạn xóa tệp ở Cài đặt → Quyền riêng tư, xóa đoạn chat duy nhất dùng tệp đó, hoặc xóa tài khoản; tệp nhiều người cùng tải lên được xóa khi người cuối cùng bỏ tệp.": "the original file and its extracted text. Only accounts that uploaded the file can read it. Kept until you delete it in Settings → Privacy, delete the only chat using it, or delete your account; a file several people uploaded is deleted when the last of them removes it.",
  "Sản phẩm và tệp tạo ra:": "Outputs and generated files:",
  "tệp do model tạo (giữ 30 ngày hoặc tới khi xóa đoạn chat; mỗi tài khoản tối đa 5 GB, đầy thì tệp mới không được lưu cho tới khi bạn xóa bớt hoặc tệp cũ hết hạn), giọng nói đã tạo, artifact, ứng dụng đã xuất bản và dữ liệu của chúng, kết quả công cụ (giữ 30 ngày hoặc tới khi xóa đoạn chat).": "files made by models (kept 30 days or until the chat is deleted; up to 5 GB per account, and when that is full new files are not saved until you delete some or old ones expire), generated speech, artifacts, published apps and their data, and tool results (kept 30 days or until the chat is deleted).",
  "Skill, plugin, connector, Autopilot và thông báo:": "Skills, plugins, connectors, Autopilot and notices:",
  "của riêng tài khoản bạn. Token kết nối được mã hóa trước khi lưu.": "belonging to your account. Connection tokens are encrypted before they are stored.",
  "Levitate:": "Levitate:",
  "phiên làm việc khi bật đồng bộ và tệp trong workspace (container riêng của bạn). Workspace không nằm trong bản sao lưu của máy chủ: hãy đẩy phần quan trọng lên GitHub hoặc tải về. Thư mục làm việc của code chạy trong chat tự xóa sau 24 giờ không dùng.": "sessions while syncing is on and the files in your workspace (your own container). Workspaces are not in the server's backups, so push anything important to GitHub or download it. Folders used by code run in chat are deleted after 24 hours without use.",
  "Mức dùng:": "Usage:", "số token, model, thời điểm từng lượt, để tính hạn mức.": "tokens, model and time of each turn, used to calculate limits.",
  "đăng ký, đăng nhập, thao tác quản trị, kèm email và IP, để phát hiện truy cập trái phép. Giữ 50.000 sự kiện gần nhất.": "sign-ups, sign-ins and admin actions with email and IP, used to detect unauthorized access. The latest 50,000 events are kept.",
  "Dữ liệu lưu trong trình duyệt của bạn": "Data stored in your browser",
  "Danh sách đoạn chat, dự án và tùy chọn giao diện nằm trong trình duyệt này. Xóa dữ liệu trang web là mất chúng, trừ phần đã có trên máy chủ nêu ở trên.": "Your chat list, projects and interface preferences live in this browser. Clearing site data removes them, except the parts on the server listed above.",
  "Dữ liệu được gửi cho ai": "Who data is sent to",
  "Nhà cung cấp mô hình AI": "AI model providers",
  "(Anthropic, OpenAI, Google, xAI, DeepSeek và dịch vụ AI khác mà quản trị viên thêm vào): tin nhắn, tệp đính kèm, phần bộ nhớ và ghi chú Bộ não liên quan, kết quả công cụ của lượt đó, qua gói đăng ký bạn đã đăng nhập hoặc qua khóa API. Khi Synchro tự chọn model hoặc dùng Orchestra, một câu hỏi có thể đi tới nhiều hãng. Cách họ dùng dữ liệu theo chính sách của họ và gói của bạn.":
    "(Anthropic, OpenAI, Google, xAI, DeepSeek and any other AI service an administrator adds): the messages, attachments, related memory and Brain notes, and tool results of that turn, through the plan you signed in with or an API key. When Synchro picks the model or runs Orchestra, one question can go to several providers. How they use the data depends on their policy and your plan.",
  "OpenAI hoặc Google (tìm theo nghĩa):": "OpenAI or Google (search by meaning):",
  "ghi chú Bộ não, các đoạn của tài liệu dài và câu hỏi dùng để tìm trong đó, khi máy chủ có khóa API cho việc này. Không có khóa thì việc tìm chạy ngay trên máy chủ.":
    "Brain notes, passages of long documents and the question used to search them, when the server has an API key for this. Without a key, the search runs on the server itself.",
  "mô tả ảnh và ảnh gốc khi tạo hoặc sửa ảnh, nếu quản trị viên đã đặt khóa Replicate.":
    "the image prompt and source picture when you create or edit an image, if an administrator has set a Replicate key.",
  "Hãng làm trình duyệt của bạn:": "The maker of your browser:",
  "tiếng nói, khi bạn đọc chính tả hoặc trò chuyện bằng bộ nhận giọng nói có sẵn của trình duyệt.":
    "your speech, when you dictate or talk using the browser's built-in speech recognition.",
  "khi bạn nối ứng dụng qua hai dịch vụ này, họ giữ đăng nhập của ứng dụng đó, và yêu cầu cùng kết quả của mỗi thao tác đi qua máy chủ của họ.":
    "when you connect an app through either service, they hold that app's sign-in, and each action's request and result pass through their servers.",
  "Jina hoặc Firecrawl:": "Jina or Firecrawl:",
  "địa chỉ trang web bạn thêm vào dự án, để đọc nội dung trang đó.":
    "the address of a web page you add to a project, so its content can be read.",
  "địa chỉ IP và thông tin trình duyệt ở bước kiểm tra chống robot khi đăng ký, đăng nhập, đặt lại mật khẩu, nếu đã bật. Khi bật sao lưu ngoài máy chủ, kho lưu trữ của Cloudflare giữ một bản cơ sở dữ liệu và bản tệp của người dùng đã mã hóa trước khi gửi.":
    "your IP address and browser details at the bot check for sign-up, sign-in and password reset, if it is on. When off-site backup is on, Cloudflare's storage keeps a copy of the database, and of user files encrypted before they are sent.",
  "Kho thư viện và phông chữ công khai": "Public library and font hosts",
  "(jsDelivr, cdnjs, unpkg, SheetJS, Google Fonts): địa chỉ IP của người xem, khi một artifact hoặc khung xem tệp tải thư viện hay phông từ đó.":
    "(jsDelivr, cdnjs, unpkg, SheetJS, Google Fonts): the IP address of the viewer, when an artifact or file viewer loads a library or font from them.",
  "tên miền của connector, để lấy biểu tượng; không kèm thông tin của bạn.":
    "a connector's domain name, to fetch its icon; nothing about you is included.",
  "Dịch vụ gửi thư:": "Email service:",
  "địa chỉ email và nội dung thư xác minh, đặt lại mật khẩu và thông báo, nếu máy chủ gửi thư qua một dịch vụ bên ngoài.":
    "your email address and the content of verification, password reset and notification emails, if the server sends mail through an outside service.",
  "Khóa đăng nhập (passkey):": "Passkeys:",
  "khóa công khai, tên và lần dùng gần nhất. Khóa riêng nằm trên thiết bị của bạn. Xóa khi bạn gỡ khóa hoặc xóa tài khoản.":
    "the public key, its name and when it was last used. The private key stays on your device. Deleted when you remove the passkey or delete your account.",
  "Thiết bị đã ghép nối:": "Paired devices:",
  "máy dùng Synchro Desktop và trình duyệt cài tiện ích Synchro: tên máy hoặc trình duyệt, phiên bản, lần kết nối gần nhất. Ngắt kết nối thì trình duyệt bị xóa khỏi máy chủ, máy tính không vào được nữa và chỉ còn dòng ghi nhận tới khi bạn xóa tài khoản.":
    "computers with Synchro Desktop and browsers with the Synchro extension: device or browser name, version and last connection. Disconnecting removes a browser from the server; a computer loses access and only its record stays until you delete your account.",
  "Báo lỗi bạn gửi:": "Bug reports you send:",
  "nội dung, thông tin kỹ thuật và ảnh đính kèm (đã bỏ vị trí chụp). Chủ sở hữu máy chủ đọc và trả lời. Xóa khi bạn xóa tài khoản.":
    "the text, technical details and attached pictures (location data removed). The server's owner reads and answers them. Deleted when you delete your account.",
  "Microsoft, Google (giọng đọc video):": "Microsoft, Google (video voice-over):", "lời đọc, khi bạn nhờ làm video có giọng và đã bật truy cập mạng cho code.": "the narration text, when you ask for a video with a voice and have network egress on for code.",
  "ElevenLabs:": "ElevenLabs:", "văn bản và âm thanh khi bạn dùng tính năng giọng nói.": "text and audio when you use voice features.",
  "Connector, GitHub, trang web:": "Connectors, GitHub, websites:",
  "chỉ khi bạn kết nối hoặc yêu cầu; nội dung cần cho thao tác đó được gửi tới dịch vụ tương ứng.": "only when you connect or ask for them; the content needed for that action is sent to that service.",
  "Ai xem được": "Who can see it",
  "Trong giao diện, quản trị viên thấy email, tên, phiên đăng nhập, mức dùng và nhật ký bảo mật, không có màn hình đọc đoạn chat của người khác. Người vận hành máy chủ về mặt kỹ thuật có thể truy cập dữ liệu lưu trên máy chủ. Ứng dụng bạn chia sẻ bằng đường dẫn: mọi người có tài khoản Synchro và có đường dẫn đều mở được, kèm dữ liệu chung và bình luận của ứng dụng đó.": "In the interface, administrators see email, name, sessions, usage and the security log, with no screen for reading other people's chats. Whoever operates the server can technically access data stored on it. Apps you share by link can be opened by anyone with a Synchro account and the link, along with that app's shared data and comments.",
  "Không dùng cookie quảng cáo hay theo dõi. Cookie chỉ dùng để giữ phiên đăng nhập và hoàn tất đăng nhập.": "We don't use advertising or tracking cookies. Cookies are only used to keep you signed in and to complete sign-in.",
  "Xóa dữ liệu": "Deleting your data",
  "Bạn có thể xóa tài khoản bất cứ lúc nào trong Cài đặt → Tài khoản → Xóa tài khoản. Synchro xóa mọi dữ liệu nêu trên của bạn, đăng xuất các gói AI và xóa workspace. Nhật ký bảo mật giữ lại sự kiện nhưng bỏ email và IP, trừ dòng ghi nhận việc xóa tài khoản. Dữ liệu còn trong bản sao lưu của máy chủ (nếu có) mất đi theo vòng xoay, tối đa khoảng 5 tuần. Dữ liệu đã gửi cho nhà cung cấp AI hoặc dịch vụ bạn kết nối do họ giữ theo chính sách của họ.": "You can delete your account at any time in Settings → Account → Delete account. Synchro deletes all the data listed above, signs out of your AI plans and deletes your workspace. The security log keeps the events without email or IP, except the entry recording the deletion. Data in server backups (if any) is gone as they rotate, within about 5 weeks. Data already sent to AI providers or services you connected is kept under their own policies.",
  "Mở Cài đặt": "Open Settings", "Đã xác minh email của bạn": "Your email is verified",
  "Đặt lại mật khẩu": "Reset your password", "Mật khẩu mới": "New password", "Nhập lại mật khẩu mới": "Confirm new password", "Lưu mật khẩu mới": "Save new password", "Đang lưu…": "Saving…",
  "Hai mật khẩu chưa khớp.": "The passwords don't match.", "Mật khẩu đã được đặt lại. Mọi thiết bị đã được đăng xuất.": "Your password was reset and every device was signed out.", "Đăng nhập": "Sign in",
    "Đường dẫn đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Hãy yêu cầu đường dẫn mới.": "This password reset link is invalid or has expired. Please request a new one.",
  "tên miền không nhận thư": "this domain does not accept mail", "không tìm thấy máy chủ thư": "no mail server found",
  "Đoạn chat và dự án": "Chats and projects",
  "Đoạn chat, dự án và tùy chọn giao diện nằm trong trình duyệt này; đoạn chat và dự án còn được đồng bộ vào tài khoản của bạn trên máy chủ để dùng được trên nhiều thiết bị. Đoạn chat ẩn danh không đồng bộ vào tài khoản và không vào Bộ não hay bộ nhớ, nhưng vẫn đi qua máy chủ để tới nhà cung cấp AI: lượt trả lời bị xóa khoảng 10 phút sau khi xong, lịch sử phiên của ứng dụng AI bị xóa ngay sau mỗi lượt. Tệp bạn đính kèm và tệp code tạo ra vẫn theo thời hạn thường ở trên. Khi bạn tạo liên kết chia sẻ, một bản chụp của đoạn chat được lưu trên máy chủ và ai có liên kết đều xem được, cho tới khi bạn dừng chia sẻ. Xóa đoạn chat sẽ xóa nó khỏi máy chủ, cùng với phần Bộ não đã học từ nó, liên kết chia sẻ, lịch sử phiên của ứng dụng AI, kết quả công cụ và tệp chỉ đoạn chat đó dùng. Artifact giữ lại trừ khi bạn chọn xóa cùng lúc. Bản đã có trong sao lưu của máy chủ mất đi theo vòng xoay, tối đa khoảng 5 tuần.": "Chats, projects and interface preferences are kept in this browser; chats and projects are also synced to your account on the server so they work across devices. Incognito chats are not synced to your account and stay out of the Brain and memory, but they still pass through the server on the way to the AI provider: the reply is deleted about 10 minutes after it finishes, and the AI app's session history is deleted right after each turn. Files you attach and files code creates follow the usual retention above. When you create a share link, a snapshot of the chat is stored on the server and anyone with the link can view it until you stop sharing. Deleting a chat removes it from the server, along with what the Brain learned from it, its share link, the AI app's session history, tool results and files only that chat uses. Artifacts stay unless you choose to delete them too. Copies already in server backups disappear as they rotate, within about 5 weeks.",
  "Quên mật khẩu?": "Forgot your password?", "Nhập email của tài khoản. Synchro sẽ gửi cho bạn một đường dẫn để đặt mật khẩu mới.": "Enter your account email and Synchro will send you a link to set a new password.",
  "Gửi đường dẫn": "Send link", "Quay lại đăng nhập": "Back to sign in", "Hãy kiểm tra email": "Check your email", "Email chưa đúng định dạng.": "That email doesn't look right.",
  "Nếu": "If", "có tài khoản Synchro, bạn sẽ nhận được đường dẫn đặt lại mật khẩu trong vài phút. Đường dẫn có hiệu lực 60 phút.": "has a Synchro account, a password reset link will arrive in a few minutes. The link works for 60 minutes.",
  "Chưa thấy email? Hãy xem mục Spam, hoặc": "Don't see it? Check your spam folder, or", "gửi lại": "send it again", ". Tài khoản đăng nhập bằng Google, GitHub hoặc Apple có thể đăng nhập bằng các nút đó mà không cần mật khẩu.": ". Accounts using Google, GitHub or Apple can sign in with those buttons without a password.",
  "Đặt mật khẩu mới": "Set a new password", "Sau khi lưu, mọi thiết bị sẽ được đăng xuất và bạn đăng nhập lại bằng mật khẩu mới.": "After saving, all your devices are signed out and you sign in again with the new password.",
  "Ít nhất 8 ký tự.": "At least 8 characters.", "Mật khẩu cần ít nhất 8 ký tự.": "Your password needs at least 8 characters.", "Ẩn mật khẩu": "Hide password", "Hiện mật khẩu": "Show password",
  "Đường dẫn đã hết hiệu lực": "This link has expired", "Đường dẫn đặt lại mật khẩu chỉ dùng được một lần và có thời hạn. Hãy yêu cầu đường dẫn mới.": "Password reset links work once and for a limited time. Please request a new one.",
  "Gửi đường dẫn mới": "Send a new link", "Đã đặt mật khẩu mới": "Your new password is set", "Mọi thiết bị đã được đăng xuất. Hãy đăng nhập bằng mật khẩu mới.": "All your devices were signed out. Sign in with your new password.",
  "Ai có đường dẫn": "Anyone with the link", "Mọi người có tài khoản Synchro và có đường dẫn đều mở được": "Anyone with a Synchro account and the link can open it", "Ứng dụng dùng chung": "Shared app",
  "Codex định chạy lệnh trực tiếp trên máy chủ nên Synchro đã dừng lượt này để bảo vệ dữ liệu. Hãy nhắn lại, hoặc dùng model khác.": "Codex tried to run a command directly on the server, so Synchro stopped this turn to protect your data. Send your message again or use another model.",
  "lỗi JSON-RPC": "JSON-RPC error",
  "Codex app-server dừng giữa lượt.": "The Codex app-server stopped mid-reply.",
  "Codex app-server lỗi giữa lượt.": "The Codex app-server failed mid-reply.",
  "thread đã nạp với cấu hình khác": "the thread was loaded with different settings",
  "bản Codex này không nhận lượt qua app-server": "this Codex version doesn't take replies through the app-server",
  "Synchro không hỗ trợ yêu cầu này": "Synchro does not support this request",
  "cầu nối của lượt không có địa chỉ sống": "the turn's bridge has no live address",
  "không có chỗ cho app-server": "no room for an app-server",
  "thread/start không trả mã thread": "thread/start returned no thread id",
  "thiếu thư mục đăng nhập": "missing login folder",
  "Máy chủ sắp hết dung lượng đĩa nên tạm không nhận việc mới. Hãy thử lại sau.": "The server is almost out of disk space and is not taking new work for now. Try again later.",
  "Máy chủ đang cập nhật workspace. Hãy thử lại sau ít phút.": "The server is updating the workspace. Try again in a few minutes.",
  "Máy chủ đang chạy nhiều code cùng lúc. Hãy thử lại sau ít giây.": "The server is running a lot of code right now. Try again in a few seconds.",
});
RULES_EN.push(
  [/^(Mật khẩu cũ đã được gỡ vì email chưa từng được xác minh, nên có thể do người khác đặt\. Nếu vẫn muốn đăng nhập bằng email, hãy đặt mật khẩu mới trong Cài đặt → Tài khoản\. )?Các thiết bị khác đã được đăng xuất, tiện ích Chrome đã ghép nối được gỡ(, connector đã được tắt \(bật lại trong Cài đặt nếu đúng là của bạn\))?\. Hãy kiểm tra hướng dẫn tùy chỉnh trong Cài đặt\.$/, (m) => `${m[1] ? "Your old password was removed because this email had never been verified, so someone else could have set it. To keep signing in with email, set a new password in Settings → Account. " : ""}Other devices were signed out and the paired Chrome extension was removed${m[2] ? ", and connectors were turned off (turn them back on in Settings if they are yours)" : ""}. Please review your custom instructions in Settings.`],
  [/^Bạn đã dùng hết (\d+) MB dung lượng tệp tải lên\.$/, (m) => `You have used all ${m[1]} MB of your upload storage.`],
  [/^Workspace đã vượt xa hạn mức (\d+) MB nên không bật được\. Hãy liên hệ quản trị viên để dọn bớt\.$/, (m) => `This workspace is far over its ${m[1]} MB limit and cannot start. Ask an administrator to clear some space.`],
);
Object.assign(VI2EN, {
  "Điều hướng": "Navigation", "Tìm đoạn chat, tệp, lệnh…": "Search or run a command", "Trang chủ Speech": "Speech home",
  "Tài liệu, trang trình bày, thiết kế và ứng dụng bạn làm cùng Synchro.": "Documents, slides, designs and apps you make with Synchro.",
  "Mỗi dự án giữ hướng dẫn, tệp và bộ nhớ riêng cho mọi đoạn chat bên trong.": "Each project keeps its own instructions, files and memory for every chat inside it.",
  "đoạn chat": "chats", "tệp ngữ cảnh": "context files", "mục ghi nhớ": "memories",
  "Tạo tài liệu": "Create a document", "Tạo trang trình bày": "Create slides", "Tạo thiết kế": "Create a design",
});
Object.assign(VI2EN, { "Đóng bảng đoạn chat": "Close chats panel", "Mở bảng đoạn chat": "Open chats panel" });
// Thanh bên một tấm: nhãn vùng và danh sách riêng của không gian Code.
Object.assign(VI2EN, {
  "Điều hướng và đoạn chat": "Navigation and chats", "Chưa có phiên code nào": "No code sessions yet",
});

// Chọn hàng loạt (ui/bulk.tsx và các danh sách): nhãn, thao tác, câu xác nhận / thông báo có số lượng.
{
  const add = (m: Record<string, string>) => { for (const [k, v] of Object.entries(m)) if (!Object.prototype.hasOwnProperty.call(VI2EN, k)) VI2EN[k] = v; };
  add({
    "Chọn hàng loạt": "Select", "Xong": "Done", "Chọn nhiều mục để xử lý cùng lúc": "Select several items to act on at once", "Thoát chọn hàng loạt": "Exit selection",
    "Thao tác hàng loạt": "Bulk actions", "Chọn tất cả": "Select all", "Bỏ chọn tất cả": "Deselect all",
    "Bật": "Turn on", "Tắt": "Turn off", "Kiểm tra cập nhật": "Check for updates", "Xuất .zip": "Export .zip", "Gỡ": "Uninstall", "Xóa": "Delete",
    "Ghim": "Pin", "Bỏ ghim": "Unpin", "Lưu trữ": "Archive", "Khôi phục": "Restore", "Bỏ lưu trữ": "Unarchive", "Thêm vào dự án": "Add to project", "Gỡ khỏi dự án": "Remove from project",
    "Đánh dấu đã đọc": "Mark as read", "Đánh dấu chưa đọc": "Mark as unread",
    "Gỡ khỏi Autopilot": "Remove from Autopilot", "Tắt lịch": "Turn schedule off",
    "Làm mới công cụ": "Refresh tools", "Ngắt kết nối": "Disconnect", "Tạm khóa": "Suspend", "Mở khóa": "Restore", "Đăng xuất mọi nơi": "Sign out everywhere",
    "Xóa tài khoản": "Delete account", "Xóa vĩnh viễn": "Delete permanently", "Tải về": "Download", "Xóa giọng": "Delete voice",
    "Đã bật các thư viện đã chọn": "Selected libraries turned on", "Đã tắt các thư viện đã chọn": "Selected libraries turned off", "Đã gỡ các thư viện đã chọn": "Selected libraries uninstalled",
    "thư viện có bản cập nhật": "libraries have updates", "thư viện": "libraries", "skill sẽ bị gỡ": "skills will be uninstalled",
    " (thư viện cho mọi người: gỡ cho cả nhóm)": " (libraries for everyone are uninstalled for the whole team)", "thư viện không thuộc quyền bạn được giữ nguyên.": "libraries you don't manage are kept.",
    "Mọi phiên bản và tệp của các skill này sẽ bị xóa, không hoàn tác được.": "Every version and file of these skills will be deleted. This can't be undone.",
    "Mọi phiên bản của các artifact này sẽ bị xóa, không hoàn tác được.": "Every version of these artifacts will be deleted. This can't be undone.",
    "Các dự án sẽ bị xóa. Các đoạn chat bên trong vẫn được giữ lại.": "The projects will be deleted. Chats inside them are kept.",
    "Các đoạn chat đã chọn sẽ bị xóa, không hoàn tác được.": "The selected chats will be deleted. This can't be undone.",
    "Synchro sẽ không dùng các mục này trong dự án nữa.": "Synchro won't use these items in the project anymore.",
    "Chỉ gỡ khỏi Autopilot; việc tự động và lịch chạy giữ nguyên. Kết quả đang chạy được giữ lại.":
      "Only removed from Autopilot; automations and schedules stay. Results still running are kept.",
    "kết quả khỏi Autopilot?": "results from Autopilot?", "việc tự động?": "automations?",
    "Kết quả cũ của các việc này trong Autopilot cũng bị xóa.": "Their past results in Autopilot are deleted too.",
    "Đã gỡ khỏi Autopilot": "Removed from Autopilot",
    "Đã lưu trữ các phiên code đã chọn": "Selected code sessions archived",
    "Đã khôi phục các phiên code đã chọn": "Selected code sessions restored",
    "Synchro sẽ thôi dùng các connector này và quên đăng nhập của chúng. Bạn có thể kết nối lại sau.": "Synchro will stop using these connectors and forget their sign-ins. You can connect them again later.",
    "Họ bị đăng xuất mọi nơi và không đăng nhập được cho tới khi bạn mở khóa.": "They're signed out everywhere and can't sign in until you restore them.",
    "Mọi phiên đăng nhập của các tài khoản này kết thúc ngay.": "Every session of these accounts ends right away.",
    "Đã tạm khóa các tài khoản đã chọn": "Selected accounts suspended", "Đã mở khóa các tài khoản đã chọn": "Selected accounts restored",
    "Đã đăng xuất các người dùng đã chọn": "Selected users signed out", "Đã xóa các tài khoản đã chọn": "Selected accounts deleted",
    "Các bản đã chọn và tệp của chúng sẽ bị xóa, không hoàn tác được.": "The selected items and their files will be deleted. This can't be undone.",
    "Không hoàn tác được.": "This can't be undone.", "Không làm được": "Couldn't do that",
    // Menu + → một mục cho kỹ năng và connector, hai tab ở đầu menu con.
    "Skill & Connectors": "Skills & Connectors",
    "Connectors": "Connectors", "Chưa có skill nào đang bật": "No skills are turned on", "Quản lý skill": "Manage skills", "Duyệt skill": "Browse skills",
    "Thêm connector": "Add connector", "Quản lý connectors": "Manage connectors", "Chưa kết nối connector nào": "No connectors yet", "Quyền dùng công cụ": "Tool access",
    "Duyệt mọi connector": "Browse all connectors", "Công cụ chỉ đọc": "Read-only tools", "Công cụ thay đổi dữ liệu": "Tools that change data", "Tự dùng": "Use automatically",
    "Hỏi trước": "Ask first", "Chặn": "Block", "Đã đổi quyền dùng công cụ cho mọi connector": "Tool access changed for every connector", "Không đổi được connector": "Couldn't change the connector",
    "người dùng": "users", "mục": "items", "dự án": "projects", "Đã xóa": "Deleted", "giọng": "voices", "(thư viện cho mọi người: gỡ cho cả nhóm)": "(libraries for everyone are uninstalled for the whole team)",
  });
  const N: Record<string, [string, string]> = {
    "mục": ["item", "items"], "skill": ["skill", "skills"], "thư viện": ["library", "libraries"], "dự án": ["project", "projects"], "artifact": ["artifact", "artifacts"],
    "kết quả": ["result", "results"], "việc": ["task", "tasks"], "ghi chú": ["note", "notes"], "connector": ["connector", "connectors"], "người dùng": ["user", "users"],
    "bản": ["item", "items"], "giọng": ["voice", "voices"], "đoạn chat": ["chat", "chats"], "mục bộ nhớ": ["memory item", "memory items"], "tài khoản": ["account", "accounts"],
    "phiên code": ["code session", "code sessions"], "việc tự động": ["automation", "automations"],
  };
  const nn = (n: string, w: string) => (N[w] ? N[w][n === "1" ? 0 : 1] : w);
  const W = Object.keys(N).sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  // Đứng trước luật chung "Đã xóa …" để danh từ được dịch, không còn "Deleted 1 mục".
  RULES_EN.unshift([new RegExp(`^Đã xóa (\\d+) (${W})$`), (m) => `Deleted ${m[1]} ${nn(m[1], m[2])}`]);
  RULES_EN.push(
    [new RegExp(`^Đã chọn (\\d+) (${W})$`), (m) => `${m[1]} ${nn(m[1], m[2])} selected`],
    [new RegExp(`^Chọn (${W})$`), (m) => `Select ${N[m[1]][1]}`],
    [new RegExp(`^(\\d+) (${W})$`), (m) => `${m[1]} ${nn(m[1], m[2])}`],
    [new RegExp(`^(Xóa|Gỡ|Tạm khóa|Ngắt kết nối) (\\d+) (${W})\\?$`), (m) => `${({ "Xóa": "Delete", "Gỡ": "Uninstall", "Tạm khóa": "Suspend", "Ngắt kết nối": "Disconnect" } as Record<string, string>)[m[1]]} ${m[2]} ${nn(m[2], m[3])}?`],
    [new RegExp(`^Xóa vĩnh viễn (\\d+) (${W})\\?$`), (m) => `Permanently delete ${m[1]} ${nn(m[1], m[2])}?`],
    [new RegExp(`^Đăng xuất (\\d+) người dùng mọi nơi\\?$`), (m) => `Sign ${m[1]} ${nn(m[1], "người dùng")} out everywhere?`],
    [new RegExp(`^Xóa (\\d+) giọng khỏi tài khoản ElevenLabs\\?$`), (m) => `Delete ${m[1]} ${nn(m[1], "giọng")} from the ElevenLabs account?`],
    [new RegExp(`^Xóa (\\d+) mục\\?$`), (m) => `Delete ${m[1]} ${nn(m[1], "mục")}?`],
    [new RegExp(`^Đã (xóa|ghim|bỏ ghim|lưu trữ|bỏ lưu trữ|ngắt kết nối) (\\d+) (${W})$`), (m) => `${({ "xóa": "Deleted", "ghim": "Pinned", "bỏ ghim": "Unpinned", "lưu trữ": "Archived", "bỏ lưu trữ": "Unarchived", "ngắt kết nối": "Disconnected" } as Record<string, string>)[m[1]]} ${m[2]} ${nn(m[2], m[3])}`],
    [/^Bỏ skill (.+)$/, (m) => `Remove skill ${m[1]}`],
    [/^Đã gỡ (\d+) đoạn chat khỏi dự án$/, (m) => `Removed ${m[1]} ${nn(m[1], "đoạn chat")} from the project`],
    [/^Đã thêm (\d+) đoạn chat vào "(.+)"$/, (m) => `Added ${m[1]} ${nn(m[1], "đoạn chat")} to "${m[2]}"`],
    [/^(\d+) đoạn chat và (\d+) phiên code sẽ bị xóa khỏi mọi thiết bị, cùng với ghi chú trong Bộ não và liên kết chia sẻ\. Không hoàn tác được\.$/, (m) => `${m[1]} ${nn(m[1], "đoạn chat")} and ${m[2]} ${nn(m[2], "phiên code")} will be deleted from all your devices, along with their notes in the Brain and any share links. This can't be undone.`],
    [/^(\d+) (đoạn chat|phiên code) sẽ bị xóa khỏi mọi thiết bị, cùng với ghi chú trong Bộ não và liên kết chia sẻ\. Không hoàn tác được\.$/, (m) => `${m[1]} ${nn(m[1], m[2])} will be deleted from all your devices, along with their notes in the Brain and any share links. This can't be undone.`],
    [/^(\d+) đoạn chat và (\d+) phiên code sẽ bị xóa, không hoàn tác được\.$/, (m) => `${m[1]} ${nn(m[1], "đoạn chat")} and ${m[2]} ${nn(m[2], "phiên code")} will be deleted. This can't be undone.`],
    [/^(\d+) (đoạn chat|phiên code) sẽ bị xóa, không hoàn tác được\.$/, (m) => `${m[1]} ${nn(m[1], m[2])} will be deleted. This can't be undone.`],
    [/^(.*) sẽ bị xóa khỏi mọi thiết bị, cùng với ghi chú trong Bộ não và liên kết chia sẻ\. Không hoàn tác được\.$/, (m) => `${m[1]} will be deleted from all your devices, along with their notes in the Brain and any share links. This can't be undone.`],
    [/^(.*) sẽ bị xóa, không hoàn tác được\.$/, (m) => `${m[1]} will be deleted. This can't be undone.`],
    [/^Tài khoản và toàn bộ dữ liệu của họ bị xóa, không hoàn tác được\.(?: (\d+) tài khoản chủ \/ của bạn được giữ nguyên\.)?$/, (m) => `The accounts and all their data are deleted. This can't be undone.${m[1] ? ` ${m[1]} owner / your own ${nn(m[1], "tài khoản")} are kept.` : ""}`],
  );
}
Object.assign(VI2EN, {
  "Model này không còn dùng được. Hãy chọn model khác.": "This model is no longer available. Please choose another model.",
  "Kho kỹ năng chưa có skill nào để quét.": "Your Skill Hub has no skills to scan yet.",
  "thẩm định và phân loại một danh sách skill": "review and classify a list of skills",
  "Mọi phiên bản và tệp của skill này sẽ bị xóa, không hoàn tác được.": "Every version and file of this skill will be deleted. This can't be undone.",
  "Chưa chọn skill nào để xóa.": "No skills selected to delete.",
  "Skill bị xóa khỏi thư viện và không quay lại khi cập nhật thư viện. Muốn có lại thì gỡ rồi cài lại thư viện.": "The skill is removed from the library and won't come back when the library updates. To get it back, uninstall and reinstall the library.",
  "Skill của bạn bị xóa cùng mọi phiên bản và tệp. Skill trong thư viện bị xóa khỏi thư viện và không quay lại khi cập nhật; thư viện không còn skill nào thì được gỡ luôn. Không hoàn tác được.": "Your skills are deleted with every version and file. Library skills are removed from their library and won't come back when it updates; a library left with no skills is uninstalled. This can't be undone.",
  "Skill bị xóa khỏi thư viện và không quay lại khi cập nhật; thư viện không còn skill nào thì được gỡ luôn. Không hoàn tác được.": "The skills are removed from their library and won't come back when it updates; a library left with no skills is uninstalled. This can't be undone.",
});
// Đặt trước các luật chung (ví dụ "Đã xóa …") để có số nhiều đúng tiếng Anh.
{
  const sk = (n: string) => `${n} skill${n === "1" ? "" : "s"}`;
  RULES_EN.unshift(
    [/^Đã quét xong (\S+) skill: (\S+) skill rác, (\S+) skill không có tác dụng\.$/, (m) => `Scanned ${sk(m[1])}: ${m[2]} junk, ${m[3]} with no real use.`],
    [/^Đã quét (\S+) skill bằng (.+?) · ([^·]+)$/, (m) => `Scanned ${sk(m[1])} with ${m[2]} · ${m[3]}`],
    [/^Đang đọc (\S+)\/(\S+) skill · (.+)$/, (m) => `Reading ${m[1]} of ${sk(m[2])} · ${m[3]}`],
    [/^Đã dừng ở (\S+)\/(\S+) skill · (.+)$/, (m) => `Stopped at ${m[1]} of ${sk(m[2])} · ${m[3]}`],
    [/^Quét (\S+) skill$/, (m) => `Scan ${sk(m[1])}`],
    [/^Đã (tắt|bật lại|xóa) (\S+) skill$/, (m) => `${({ "tắt": "Turned off", "bật lại": "Turned on", "xóa": "Deleted" } as Record<string, string>)[m[1]]} ${sk(m[2])}`],
    [/^Xóa skill "(.+)" khỏi thư viện (.+)\?$/, (m) => `Delete skill "${m[1]}" from the ${m[2]} library?`],
    [/^Chọn qua mọi hãng đã kết nối(?: \((.*)\))?: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó$/, (m) => `Picks across every connected provider${m[1] ? ` (${m[1]})` : ""}: quick models for easy tasks, the strongest model suited to the job for hard ones`],
    [/^Xóa skill "(.+)"\?$/, (m) => `Delete skill "${m[1]}"?`],
    [/^Đã xóa (\S+) skill · đã gỡ (\S+) thư viện trống$/, (m) => `Deleted ${sk(m[1])} · uninstalled ${m[2]} empty ${m[2] === "1" ? "library" : "libraries"}`],
  );
}
Object.assign(VI2EN, {
  "Quản trị viên chưa cho phép tài khoản của bạn dùng Chrome của bạn với Synchro.": "Your administrator has not allowed your account to use your own Chrome with Synchro.",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng Chrome của bạn với Synchro. Đổi trình duyệt của việc này sang Tự chọn hoặc Trình duyệt của Synchro.": "Your administrator has not allowed your account to use your own Chrome with Synchro. Change this task's browser to Automatic or Synchro's browser.",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng Chrome của bạn: việc này sẽ chạy bằng trình duyệt của Synchro.": "Your administrator has not allowed your account to use your own Chrome: this task will run in Synchro's browser.",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng Chrome của bạn.": "Your administrator has not allowed your account to use your own Chrome.",
  "Chrome của bạn bị khóa": "Your Chrome is locked",
});
// Rà soát cuối (synchro.net.nz): thanh trên của Synchro Code
Object.assign(VI2EN, { "Ẩn/hiện bảng phiên": "Show or hide the session panel", "Bảng phiên": "Session panel" });
// Chữ gợi ý bản ngắn khi ô nhập hẹp (phfit.ts chọn bản dài nhất còn vừa ô).
Object.assign(VI2EN, {
  "Tìm lệnh, đoạn chat, skill…": "Search commands, chats, skills…", "Tìm kiếm…": "Search…",
  "Nhắn thêm vào việc đang làm…": "Add to the current task…", "Đang tải danh sách model…": "Loading models…",
  "npm không trả lời": "npm did not respond",
  "Địa chỉ ảnh không hợp lệ.": "Invalid image address.", "Không tải được ảnh.": "Couldn't load the image.", "Thư mục giữ lại không hợp lệ.": "Invalid kept folder.", "Viết tin nhắn… gõ @ để chọn tệp": "Write a message… type @ to pick files", "Viết tin nhắn…": "Write a message…",
});


// Connector: duyệt công cụ ngay trong chat qua CLI, kết nối lại trong khung chat, token tự nhập, hãng chưa duyệt Synchro, lỗi tạm thời.
SAME_WORDS.add("Authorization");
for (const e of DIRECTORY) if (e.access) VI2EN[e.access.whyVi] = e.access.why;
Object.assign(VI2EN, {
  "Máy chủ của connector đưa địa chỉ đăng nhập không an toàn nên Synchro không mở.": "The connector's server gave an unsafe sign-in address, so Synchro didn't open it.",
  "Máy chủ từ chối quyền truy cập của tài khoản đã đăng nhập (lỗi 403). Hãy kết nối lại, hoặc kiểm tra quyền của tài khoản trên ứng dụng đó.": "The server refused access for the signed-in account (error 403). Reconnect, or check the account's permissions in that app.", "Máy chủ từ chối truy cập (lỗi 403). Connector này có thể cần token hoặc quyền riêng từ nhà cung cấp.": "The server refused access (error 403). This connector may need a token or separate access from the vendor.", "Máy chủ trả về danh sách công cụ không hợp lệ.": "The server returned an invalid tool list.", "Máy chủ vừa trả về danh sách công cụ trống nên Synchro giữ danh sách cũ và sẽ kiểm tra lại.": "The server just returned an empty tool list, so Synchro kept the previous list and will check again.", "Kết nối mất quá lâu nên Synchro đã dừng. Hãy thử lại sau ít phút.": "Connecting took too long, so Synchro stopped. Try again in a few minutes.", "Chưa đăng nhập xong? Hãy mở lại cửa sổ đăng nhập.": "Didn't finish signing in? Open the sign-in window again.", "Máy chủ từ chối token của connector này. Hãy nhập token mới.": "The server rejected this connector's token. Enter a new one.", "Máy chủ từ chối quyền truy cập của tài khoản này. Hãy kết nối lại, hoặc kiểm tra quyền của tài khoản.": "The server refused access for this account. Reconnect, or check the account's permissions.", "Token mới": "New token", "Lưu token": "Save token", "Một đoạn chat đang chờ bạn duyệt": "A chat is waiting for your approval", "Không gửi được câu trả lời.": "Couldn't send your answer.",
  "Đã kết nối lại. Hãy gửi lại yêu cầu của bạn.": "Reconnected. Send your request again.", "Đang chờ bạn đăng nhập trong cửa sổ vừa mở…": "Waiting for you to sign in in the window that opened…",
  "Connector này cần kết nối lại để Synchro dùng được.": "This connector needs reconnecting before Synchro can use it.", "Trình duyệt đã chặn cửa sổ đăng nhập.": "Your browser blocked the sign-in window.",
  "Mở cửa sổ đăng nhập": "Open sign-in window", "Mở lại cửa sổ đăng nhập": "Open the sign-in window again", "Đang chờ đăng nhập…": "Waiting for sign-in…", "Nhập lại token": "Update token", "Cần hãng duyệt": "Needs vendor approval",
  "Hãy nhập token hoặc API key.": "Enter a token or API key.", "Token hoặc API key không hợp lệ.": "That token or API key isn't valid.", "Tên header không hợp lệ.": "That header name isn't valid.",
  "Cho phép trong đoạn chat này": "Allow in this chat", "trang này": "this site", "Cho Synchro dùng công cụ này?": "Let Synchro use this tool?", "Đã gửi": "Sent",
  "Connector cần thêm quyền để làm việc này. Hãy cấp thêm quyền trong Cài đặt → Connectors.": "The connector needs more access for this. Grant it in Settings → Connectors.",
  "Máy chủ từ chối token hoặc API key này. Hãy kiểm tra lại rồi nhập lại.": "The server rejected this token or API key. Check it and enter it again.",
  "Tham số phải là một đối tượng JSON. Công cụ chưa chạy; hãy gửi lại.": "Arguments must be a JSON object. The tool didn't run; send them again.",
  "Máy chủ này đòi đăng nhập nhưng không hỗ trợ đăng nhập OAuth tự động. Hãy kết nối bằng token hoặc API key.": "This server requires sign-in but doesn't support automatic OAuth sign-in. Connect with a token or API key.",
  "Đang hiện nút kết nối lại": "Showing the reconnect button", "Bạn đã nhắn thêm nên công cụ chưa chạy": "You sent a message, so the tool didn't run", "Đang chờ bạn duyệt": "Waiting for your approval",
  "Bạn có thể đóng cửa sổ này.": "You can close this window.", "Chưa kết nối được": "Couldn't connect", "Máy chủ im lặng quá lâu khi đang chạy công cụ.": "The server went silent for too long while running the tool.",
});
RULES_EN.unshift(
  // Tóm tắt kết quả công cụ trong nhật ký bị cắt ở 140 ký tự nên chỉ khớp phần đầu.
  [/^Không rõ kết quả khi gọi ([^:]+):[\s\S]*$/, (m) => `Result unknown for ${m[1]}. It may have finished there, so check before trying again.`],
  [/^Tạm thời chưa gọi được ([^:]+):[\s\S]*$/, (m) => `Couldn't reach ${m[1]} right now. Try again in a few minutes.`],
  [/^Chờ bạn trả lời tới (\S+)\. Quá giờ công cụ không chạy\. Nhắn trong khung chat cũng được: công cụ không chạy và Synchro đọc tin nhắn\.$/, (m) => `Waiting for your answer until ${m[1]}. After that the tool won't run. You can also reply in the chat box: the tool won't run and Synchro reads your message.`],
  [/^Trang đăng nhập của (\S+) từ chối OAuth client này \((.+)\)\. Hãy kiểm tra lại Client ID và địa chỉ quay về đã khai báo với nhà cung cấp: (\S+)$/, (m) => `The sign-in page at ${m[1]} refused this OAuth client (${m[2]}). Check the Client ID and the return address registered with the vendor: ${m[3]}`],
  [/^Không kết nối được tới (\S+)\. Hãy thử lại sau ít phút\.$/, (m) => `Couldn't reach ${m[1]}. Try again in a few minutes.`],
  [/^(.+) đang tạm thời không phản hồi(?: \(lỗi (\d+)\))?\. Đây là sự cố phía nhà cung cấp; hãy thử lại sau ít phút\.$/, (m) => `${m[1]} isn't responding right now${m[2] ? ` (error ${m[2]})` : ""}. This is a problem on the vendor's side; try again in a few minutes.`],
  [/^Trang đăng nhập của (\S+) từ chối Synchro \((.+)\)\. Hãng cần chấp nhận địa chỉ quay về của Synchro; nếu hãng cấp cho bạn OAuth Client ID hoặc token, hãy dùng chúng thay thế\.$/, (m) => `${m[1]}'s sign-in page rejected Synchro (${m[2]}). The vendor has to accept Synchro's return address. If the vendor gave you an OAuth Client ID or token, use that instead.`],
  [/^(.+) Bạn có thể thử bằng token hoặc API key, hoặc OAuth Client ID riêng trong Cài đặt nâng cao\.$/, (m) => `${VI2EN[m[1]] ?? m[1]} You can try a token or API key, or your own OAuth Client ID in the advanced settings.`],
  [/^Máy chủ đăng nhập của connector khai báo địa chỉ (.+) không an toàn \(phải là https\)\.$/, (m) => `The connector's sign-in server gave an unsafe ${({ "đăng nhập": "sign-in", "lấy mã truy cập": "token", "đăng ký ứng dụng": "registration" } as Record<string, string>)[m[1]] ?? m[1]} address (it must be https).`],
  [/^Tham số không phải JSON hợp lệ \((.*)\)\. Công cụ chưa chạy; hãy gửi lại đúng một đối tượng JSON\.$/, (m) => `The arguments aren't valid JSON (${m[1]}). The tool didn't run; send one JSON object.`],
  [/^Đã kết nối (.+)$/, (m) => `Connected ${m[1]}`],
  [/^Kết nối tới (\S+) bị ngắt giữa chừng\.$/, (m) => `The connection to ${m[1]} dropped partway through.`],
);
// Phần tiến độ đã biết sau dòng "vẫn đang viết" (shared/turnpulse.ts).
// Tên bước và tên artifact là chữ model viết, giữ nguyên.
const pulseEn = (t: string) => t
  .replace(/ · bước (\d+)\/(\d+): /g, " · step $1/$2: ").replace(/ · xong (\d+)\/(\d+) việc/g, " · $1/$2 tasks done")
  .replace(/ · đã nhận “(.+)”, ([\d.]+) ký tự$/,
    (_, a: string, n: string) => ` · received “${a}”, ${commas(n)} characters`)
  .replace(/ · đã nhận ([\d.]+) ký tự artifact$/, (_, n: string) => ` · received ${commas(n)} artifact characters`);
const commas = (n: string) => n.replace(/\./g, ",");
// Lỗi và trạng thái của engine CLI: câu Việt do máy chủ viết (cli_engines.ts, subs.ts). Người dùng tiếng Anh từng đọc nguyên văn tiếng Việt khi hết đăng nhập.
RULES_EN.unshift(
  [/^Đoạn chat dài: (.+) đọc nguyên văn (\d+) tin gần nhất, (\d+) tin cũ hơn chỉ có phần trích ngắn hoặc không có\. Điều quan trọng ở đó nên nhắc lại$/, (m) => `Long chat: ${m[1]} reads the latest ${m[2]} messages in full, and the ${m[3]} older ones only as short excerpts, or not at all. Repeat anything important from them`],
  [/^Antigravity vẫn đang viết, đã (\d+) giây((?: · .+)?)$/,
    (m) => `Antigravity is still writing, ${m[1]} seconds so far${pulseEn(m[2])}`],
  [/^\(PDF dạng ảnh (\d+) trang: chỉ có ảnh của (\d+) trang đầu\. Hãy nói rõ điều này với người dùng\.\)$/, (m) => `(Image-only PDF with ${m[1]} pages: only the first ${m[2]} pages are available as images. Tell the user this.)`],
  [/^Không đọc được "(.+)": tệp PDF bị hỏng hoặc đang đặt mật khẩu\.$/, (m) => `Couldn't read "${m[1]}": the PDF is damaged or password protected.`],
  [/^"(.+)" quá dài để gửi nguyên tệp nên model sẽ đọc phần chữ, không thấy hình và bố cục\.$/, (m) => `"${m[1]}" is too long to send as a whole file, so the model will read its text but won't see images or layout.`],
  [/^Claude từ chối đăng nhập \((.+?)\): (.*)\. Đăng nhập lại trong Cài đặt → Providers\.$/, (m) => `Claude refused the sign-in (${m[1]}): ${m[2] === "phiên đăng nhập không còn hợp lệ" ? "the sign-in is no longer valid" : m[2]}. Sign in again in Settings → Providers.`],
  [/^CLI (\S+) thoát với mã (\S+)\.$/, (m) => `The ${m[1]} CLI exited with code ${m[2]}.`],
  [/^CLI (\S+) chưa được cài trên máy chủ\.$/, (m) => `The ${m[1]} CLI isn't installed on the server.`],
  [/^Không nối được công cụ của Synchro với (.+) nên lượt này chưa chạy\. Hãy thử lại hoặc chọn model khác\.$/, (m) => `Synchro's tools couldn't connect to ${m[1]}, so this reply didn't start. Try again or pick another model.`],
  [/^Một đoạn chat (.+) khác đang chờ bạn duyệt\. Hãy trả lời ở đoạn chat đó, lượt này sẽ chạy ngay sau đó$/, (m) => `Another ${m[1]} chat is waiting for your approval. Answer it there and this reply will start right after`],
  [/^Một lượt (.+) khác của tài khoản này đang chạy lâu nên lượt này chưa bắt đầu được\. Hãy thử lại sau khi lượt đó xong hoặc chọn model khác\.$/, (m) => `Another ${m[1]} reply on this account is taking a long time, so this one couldn't start. Try again when it finishes or pick another model.`],
  [/^Đang khởi động (.+)$/, (m) => `Starting ${m[1]}`],
  [/^(Claude|ChatGPT|Grok) đang suy nghĩ, chưa viết chữ nào$/,
    (m) => `${m[1]} is thinking and has not written anything yet`],
  [/^(Claude|ChatGPT|Grok) đã nhận yêu cầu, đang chờ model phản hồi$/,
    (m) => `${m[1]} has the request and is waiting for the model to respond`],
  [/^(.+) phản hồi chậm hơn bình thường, Synchro vẫn đang chờ$/, (m) => `${m[1]} is responding slower than usual. Synchro is still waiting`],
  [/^Không chuyển được hướng dẫn cho Claude Code: (.+)$/, (m) => `Couldn't pass the instructions to Claude Code: ${m[1]}`],
  [/^Không chuyển được tệp đính kèm cho (.+?): (.+)$/, (m) => `Couldn't pass the attachment to ${m[1]}: ${m[2]}`],
);
Object.assign(VI2EN, {
  // Giai đoạn chờ của lượt chat (shared/stage.ts); số token suy nghĩ do hãng báo dần (worklog.tsx).
  "Đang chuẩn bị câu trả lời": "Preparing the answer", "Đang chờ model phản hồi": "Waiting for the model to respond",
  "đã nghĩ ≈ {n} token": "≈ {n} tokens",
  "Đoạn chat quá dài cho Antigravity: model chỉ đọc phần gần nhất của lịch sử": "This chat is too long for Antigravity: the model only reads the most recent part of the history",
  "Các gói đã kết nối đều đã hết hạn mức.": "All your connected plans have hit their limits.",
  "Codex báo lỗi.": "Codex reported an error.",
  // CODEX_HOME riêng của lượt (cli_engines.ts codexTurnHome): lỗi khi dựng thư mục.
  "thiếu thư mục đăng nhập Codex": "the Codex sign-in folder is missing", "mã thoát": "exit code",
  "Antigravity báo lỗi.": "Antigravity reported an error.",
  "Grok báo lỗi.": "Grok reported an error.",
  "ChatGPT đang viết, chữ sẽ hiện khi xong từng đoạn": "ChatGPT is writing. Text appears as each part finishes",
  "Antigravity đang viết, chữ sẽ hiện một lần khi xong (thường 5 đến 10 giây)": "Antigravity is writing. Text appears all at once when it finishes (usually 5 to 10 seconds)",
});
// Lỗi lúc mở trang, khôi phục lượt đã thay (page.tsx)
Object.assign(VI2EN, {
  "Chưa kết nối được tới Synchro": "Can't reach Synchro", "Đoạn chat và phần bạn đang gõ vẫn còn. Synchro đang tự thử lại.": "Your chats and what you were typing are still here. Synchro is retrying.",
  "Câu trả lời cũ đã được thay bằng lượt mới.": "The earlier reply was replaced by this new turn.", "Khôi phục bản cũ": "Restore the earlier version",
});
Object.assign(VI2EN, { "CLI chưa được cài": "The CLI isn't installed", "Codex định chạy lệnh trên máy chủ nên đã bị dừng": "Codex tried to run a command on the server, so it was stopped", "Đã dừng tạo ảnh.": "Stopped creating the image.", "Tạo ảnh chụp, tranh, logo, poster bằng gói đã đăng nhập": "Create photos, paintings, logos and posters with your signed-in plan", "Tạo ảnh": "Create image", "Chưa tạo được ảnh": "The image wasn't created", "Đăng nhập gói tạo được ảnh ở Providers": "Sign in to a plan that can create images in Providers", "Đăng nhập lại gói ở Providers để tạo ảnh": "Sign in to your plan again in Providers to create images", "Các gói đã đăng nhập chưa tạo được ảnh lúc này. Có thể đăng nhập thêm gói khác ở Providers": "Your signed-in plans can't create images right now. You can sign in to another plan in Providers", "Thiếu mô tả ảnh (prompt).": "The image description is missing.", "Mô tả ảnh quá dài (tối đa 4.000 ký tự).": "The image description is too long (4,000 characters at most).", "Ảnh gốc phải là PNG, JPEG hoặc WebP.": "The source image must be PNG, JPEG or WebP.", "Đang hiện": "Showing", "Gõ thêm để thu hẹp.": "Type more to narrow it down.", "Kết quả": "Results", "Dự án": "Projects" });
// Tìm ảnh có giấy phép và lấy chất liệu của nhóm (chat/buildtools.ts, pictures.ts): nhãn và kết quả trong nhật ký làm việc.
Object.assign(VI2EN, {
  "Đang tìm ảnh": "Looking for pictures",
  "Đang lấy chất liệu của nhóm": "Collecting the team's material",
  "Kho ảnh đang bận": "The picture library is busy",
  "Kho ảnh trả về chữ không đọc được": "The picture library sent an unreadable reply",
  "Kho ảnh hết lượt tìm trong ngày": "The picture library's daily search limit is used up",
  "Tệp này không phải ảnh": "This file is not a picture", "Tệp ảnh bị hỏng": "The picture file is damaged",
});
RULES_EN.push(
  [/^Đang tìm ảnh: (.*)$/, (m) => `Looking for pictures: ${m[1]}`],
  [/^(\d+) ảnh có giấy phép mở$/, (m) => `${m[1]} openly licensed ${m[1] === "1" ? "picture" : "pictures"}`],
  [/^Chưa tìm được ảnh có giấy phép mở$/, () => "No openly licensed pictures found"],
);
// Nhãn công cụ trong nhật ký làm việc (chatengine.ts: describe, browsertools.ts: describeBrowser), hiện ở worklog.tsx.
Object.assign(VI2EN, {
  "Đang": "Running", "ghi chú": "notes",
  "Đang đọc lại artifact": "Re-reading the artifact", "Đang kiểm tra hiển thị artifact": "Checking how the artifact renders", "Đang tìm skill phù hợp": "Looking for a matching skill", "Đang tìm trên web": "Searching the web",
  "Đang đọc trang": "Reading the page", "Đang đọc chữ trên trang": "Reading the page text", "Đang chụp màn hình trang": "Taking a screenshot", "Đang cuộn trang": "Scrolling the page", "Đang kéo thả trên trang": "Dragging on the page",
  "Đang xem các tệp đã tải về": "Listing downloaded files", "Đang mở tab mới": "Opening a new tab", "Đang chuyển tab": "Switching tabs", "Đang đóng tab": "Closing a tab", "Đang xem các tab": "Listing tabs", "Đang trả lời hộp thoại của trang": "Answering a page dialog", "Đang chạy JavaScript trên trang": "Running JavaScript on the page", "Đang xem log của trang": "Reading the page log",
});
RULES_EN.push(
  [/^Đang mở thư viện (.+)$/, (m) => `Opening the ${m[1]} library`], [/^Đang đọc tài liệu của skill (.*)$/, (m) => `Reading the docs of skill ${m[1]}`], [/^Đang đọc skill (.+)$/, (m) => `Reading skill ${m[1]}`],
  [/^Đang chạy script của skill (.*)$/, (m) => `Running a script of skill ${m[1]}`], [/^Đang chạy code (.+)$/, (m) => `Running ${m[1]} code`], [/^Đang tìm trên web: (.*)$/, (m) => `Searching the web: ${m[1]}`],
  [/^Đang đọc trang web: (.+)$/, (m) => `Reading the page: ${m[1]}`], [/^Đang đọc trang (.+)$/, (m) => `Reading the page ${m[1]}`], [/^Đang nhớ lại: (.*)$/, (m) => `Recalling: ${m[1]}`],
  [/^Đang đọc ghi chú (.*) trong bộ não$/, (m) => `Reading note ${m[1]} in the Brain`], [/^Đang ghi vào bộ não: (.*)$/, (m) => `Writing to the Brain: ${m[1]}`], [/^Đang tìm công cụ connector: (.*)$/, (m) => `Looking for a connector tool: ${m[1]}`],
  [/^Đang tìm “(.*)” trên trang$/, (m) => `Finding “${m[1]}” on the page`], [/^Đang bấm phần tử \[(.*)\]$/, (m) => `Clicking element [${m[1]}]`], [/^Đang bấm vị trí (.*)$/, (m) => `Clicking at ${m[1]}`], [/^Đang rê chuột lên phần tử \[(.*)\]$/, (m) => `Hovering over element [${m[1]}]`], [/^Đang rê chuột lên vị trí (.*)$/, (m) => `Hovering at ${m[1]}`],
  [/^Đang gõ “(.*)”$/, (m) => `Typing “${m[1]}”`], [/^Đang nhấn (.+)$/, (m) => `Pressing ${m[1]}`], [/^Đang chọn “(.*)”$/, (m) => `Selecting “${m[1]}”`], [/^Đang tải tệp (.*) lên trang$/, (m) => `Uploading ${m[1]} to the page`], [/^Đang đọc tệp (.*) vừa tải về$/, (m) => `Reading downloaded file ${m[1]}`],
  [/^Đang chặn trang đăng nhập (\S+)$/, (m) => `Blocking the sign-in page ${m[1]}`], [/^Đang chặn quyền (.*) cho trang$/, (m) => `Blocking the ${m[1]} permission for the page`], [/^Đang cho trang quyền (.*)$/, (m) => `Granting the page the ${m[1]} permission`], [/^Đang chờ trang hiện “(.*)”$/, (m) => `Waiting for the page to show “${m[1]}”`], [/^Đang làm (\d*) ?thao tác trên trang$/, (m) => `Doing ${m[1]} actions on the page`.replace("  ", " ")], [/^Đang mở (\S+)$/, (m) => `Opening ${m[1]}`],
  // Ảnh dựng nền về giữa lượt (chatengine.ts placeholderImage → imgbudget.ts settleBackground): nhãn không có chữ "Đang" ở đầu.
  [/^(?:Đang )?Ảnh (.+) đã xong, đã thay vào artifact; không dựng được (.+)$/, (m) => `Image ${m[1]} is ready and now in the artifact; couldn't make ${m[2]}`],
  [/^(?:Đang )?Ảnh (.+) đã xong, đã thay vào artifact$/, (m) => `Image ${m[1]} is ready and now in the artifact`],
  [/^(?:Đang )?Không dựng được ảnh (.+), artifact vẫn giữ khung giữ chỗ$/, (m) => `Couldn't make image ${m[1]}; the artifact keeps the placeholder`],
  [/^Đang tạo ảnh bằng (.+), đã (\d+) giây$/, (m) => `Creating the image with ${m[1]}, ${m[2]} seconds so far`], [/^Đang tạo ảnh bằng (.+)$/, (m) => `Creating the image with ${m[1]}`], [/^Đang tạo ảnh: (.*)$/, (m) => `Creating an image: ${m[1]}`],
  [/^Chưa tạo được ảnh, không có ảnh nào được giao\. (.*)$/, () => "The image wasn't created, so nothing was delivered. See the details in the reply."],
  // Tóm tắt kết quả công cụ trong nhật ký làm việc: đã cắt ở 140 ký tự nên chỉ so phần đầu.
  [/^Đã tạo (\d+) ảnh bằng ([^.]+)\.(?: .*)?$/, (m) => `Created ${m[1]} ${m[1] === "1" ? "image" : "images"} with ${m[2]}.`],
  [/^Chưa tạo được ảnh vì tài khoản chưa đăng nhập gói nào/, () => "The image wasn't created because you haven't signed in to a plan that can create images. Sign in under Settings → Providers."],
  [/^Máy chủ sắp hết dung lượng đĩa nên chưa tạo ảnh được/, () => "The server is almost out of disk space, so the image wasn't created."],
  [/^Tài khoản đã dùng hết (\d+) MB dung lượng tệp đã tạo nên chưa lưu thêm được ảnh/, (m) => `You've used all ${m[1]} MB of space for created files, so no more images can be saved.`],
  [/^Tài khoản đã tạo nhiều ảnh trong một giờ qua\. Hãy thử lại sau khoảng (\d+) phút/, (m) => `This account has created many images in the past hour. Try again in about ${m[1]} minutes.`],
  [/^(Antigravity|Grok|ChatGPT) đã tạo (\d+) ảnh nhưng chưa lưu được/, (m) => `${m[1]} created ${m[2]} ${m[2] === "1" ? "image" : "images"}, but they couldn't be saved because the storage is full.`],
  [/^Không thấy ảnh "(.*?)" trong đoạn chat/, (m) => `Couldn't find the image "${m[1]}" in this chat.`],
  [/^Ảnh gốc quá lớn \(tối đa (\d+) MB\)/, (m) => `The source image is too large (${m[1]} MB at most).`],
  [/^(Antigravity|Grok|ChatGPT): (.+)\. Đang thử (.+)$/, (m) => `${m[1]} couldn't make the image, trying ${m[3]}`],
  [/^Đang dùng công cụ (.+)$/, (m) => `Using tool ${m[1]}`], [/^Đang dùng ([^:]+): (.+)$/, (m) => `Using ${m[1]}: ${m[2]}`],
);
// Lời báo hạn mức (limitmsg.ts, H1.2): hạn mức nào + bao giờ hồi + phần "trong lúc chờ" (bản dịch nằm trong VI2EN). Đặt ĐẦU danh sách:
// luật chung hơn (vd. "Giọng …" của mục Speech) không được bắt trước câu dài này.
RULES_EN.unshift(
  // Tự động chuyển model vì gói hết hạn mức (limitmsg.ts planResetMsg nối sau câu "đã trả lời bằng"). Đứng trước luật chung của câu "đã trả lời bằng".
  [/^(.+) đã hết hạn mức, nên Synchro đã trả lời bằng (.+?)\. Hạn mức (gói|riêng của) (.+?) hồi lại sau (.+?)\. Trong lúc chờ, Tự động dùng các model khác bạn đã kết nối\.$/,
    (m) => `${m[1]} hit its limit, so Synchro answered with ${m[2]}. ${m[3] === "gói" ? `The ${m[4]} plan limit` : `The limit for ${m[4]}`} resets in ${limitDurEn(m[5])}. In the meantime, Auto uses your other connected models.`],
  // Tự động chạy bằng khóa API chung (limitmsg.ts sharedKeyMsg).
  [/^(.+) chạy bằng khóa API chung của Synchro: lượt này tính vào hạn mức chi phí API của bạn \(phiên 5 giờ và tuần, xem ở Cài đặt → Usage\), không tính vào gói đã kết nối\.$/,
    (m) => `${m[1]} ran on Synchro's shared API key: this reply counts toward your API cost limit (5-hour session and week, see Settings → Usage), not your connected plans.`],
  [/^Tài khoản đã dùng hết hạn mức (\d+) ảnh AI mỗi giờ\. Hạn mức hồi lại sau khoảng (\d+) phút\. (.+)$/, (m) => `This account has used its limit of ${m[1]} AI images per hour. It resets in about ${m[2]} min. ${VI2EN[m[3]] ?? m[3]}`],
  [/^Bạn đã dùng hết giới hạn của phiên này \(phiên 5 giờ\)\. Phiên mới bắt đầu sau (.+?)\. (Trong lúc chờ.+)$/, (m) => `You've used this session's limit (5-hour session). A new session starts in ${limitDurEn(m[1])}. ${VI2EN[m[2]] ?? m[2]}`],
  [/^Bạn đã dùng hết giới hạn hằng tuần\. Giới hạn được đặt lại sau (.+?)\. (Trong lúc chờ.+)$/, (m) => `You've used your weekly limit. It resets in ${limitDurEn(m[1])}. ${VI2EN[m[2]] ?? m[2]}`],
  [/^Khóa API chung của Synchro đã hết hạn mức hôm nay cho mọi tài khoản\. Hạn mức hồi lại sau (.+?) \(0 giờ UTC\)\. (.+)$/,
    (m) => `Synchro's shared API key has reached today's limit for all accounts. It resets in ${limitDurEn(m[1])} (00:00 UTC). `
      + (VI2EN[m[2]] ?? m[2])],
  [/^Bạn đã dùng hết giới hạn chi phí API của hôm nay\. Giới hạn hồi lại sau (.+?) \(0 giờ UTC\)\. (Trong lúc chờ.+)$/, (m) => `You've used today's API cost limit. It resets in ${limitDurEn(m[1])} (00:00 UTC). ${VI2EN[m[2]] ?? m[2]}`],
  [/^(?:Giọng AI đã hết hạn mức chung của cả máy chủ hôm nay|Bạn đã dùng hết hạn mức giọng AI của hôm nay \(([\d.]+) credit\))\. Hạn mức hồi lại sau (.+?) \(0 giờ UTC\)\. (.+)$/,
    (m) => `${m[1] ? `You've used today's AI voice limit (${m[1].replace(/\./g, ",")} credits).` : "The AI voice has reached the server's shared limit for today."} It resets in ${limitDurEn(m[2])} (00:00 UTC). ${VI2EN[m[3]] ?? m[3]}`],
);
// Tình trạng hệ thống, cảnh báo cho quản trị viên (ops.ts), trang quyền riêng tư.
Object.assign(VI2EN, {
  "Nhật ký lỗi:": "Error log:", "thông báo lỗi kỹ thuật của trang và máy chủ, đã bỏ email và mã bí mật, không chứa tin nhắn. Lỗi đăng nhập gói AI gắn với tài khoản để quản trị viên giúp đăng nhập lại; các lỗi khác không gắn với tài khoản. Chỉ quản trị viên xem, giữ tối đa 30 ngày và 20.000 dòng, để sửa lỗi.": "technical error messages from the pages and the server, with emails and secrets removed and without your messages. AI plan sign-in errors are tied to the account so administrators can help you sign in again; other errors are not tied to an account. Only administrators can read it. Kept for at most 30 days and 20,000 lines, to fix bugs.",
});
RULES_EN.push(
  [/^Bản sao lưu gần nhất đã (\d+) giờ\. Xem (.+)\.$/, (m) => `The latest backup is ${m[1]} hours old. See ${m[2]}.`], [/^Sau (\d+) giờ vẫn chưa ghi nhận bản sao lưu nào\. Kiểm tra cron của (.+)\.$/, (m) => `No backup recorded after ${m[1]} hours. Check the cron job for ${m[2]}.`],
  [/^(.+): (\d+) lượt báo hỏng đăng nhập gói trong một giờ qua\.$/, (m) => `${m[1]}: ${m[2]} replies reported a broken plan sign-in in the last hour.`], [/^(.+): (\d+) lượt lỗi, (\d+) lượt thành công trong một giờ qua\.$/, (m) => `${m[1]}: ${m[2]} failed and ${m[3]} succeeded in the last hour.`],
  [/^(\d+) lỗi giao diện và máy chủ trong một giờ qua\.$/, (m) => `${m[1]} page and server errors in the last hour.`],
);
Object.assign(VI2EN, { "Xóa giọng?": "Delete voice?", "Lưu trữ từ điển?": "Archive dictionary?" });
// Xác minh email, thư cảnh báo cho quản trị viên (thư ghi cả hai thứ tiếng), lỗi đọc tệp.
Object.assign(VI2EN, { "Đã xóa tài khoản đó": "That account was removed", "Mở Synchro / Open Synchro": "Open Synchro", "Xem chi tiết ở Cài đặt → Sức khỏe hệ thống. Mỗi loại cảnh báo gửi tối đa một lần mỗi ngày. / See Settings → System health. Each kind of alert is sent at most once a day.": "See Settings → System health. Each kind of alert is sent at most once a day." });
RULES_EN.push([/^Không xử lý được "(.+)"\. Hãy thử lại\.$/, (m) => `Couldn't process "${m[1]}". Please try again.`]);
RULES_EN.push([/^Đang đọc tệp dự án ?(.*)$/, (m) => `Reading project file ${m[1]}`.trim()]);
RULES_EN.push([/^Bạn đang có (\d+) phiên Code chạy cùng lúc\. Hãy chờ một phiên xong hoặc bấm Dừng\.$/, (m) => `You have ${m[1]} Code sessions running. Wait for one to finish or press Stop.`], [/^(.+): sắp có$/, (m) => `${m[1]}: coming soon`]);
// Cổng lượt model: xếp hàng khi một tài khoản hoặc cả máy chủ chạy quá nhiều lượt.
Object.assign(VI2EN, { "Tài khoản của bạn đang chạy nhiều lượt cùng lúc. Lượt này đang xếp hàng và sẽ tự chạy khi có lượt xong.": "Your account is running several turns at once. This one is queued and starts by itself when a turn finishes.", "Máy chủ đang bận. Lượt này đang xếp hàng và sẽ tự chạy khi có chỗ.": "The server is busy. This turn is queued and starts by itself when there is room.", "Bạn đang có quá nhiều lượt chạy và chờ cùng lúc. Hãy chờ một lượt xong hoặc bấm Dừng rồi gửi lại.": "You have too many turns running and queued. Wait for one to finish, or press Stop, then send again.", "Lượt này đã xếp hàng quá lâu nên Synchro dừng lại. Hãy dừng bớt lượt đang chạy rồi gửi lại.": "This turn was queued for too long, so Synchro stopped it. Stop some running turns, then send again.", "Máy chủ đang bận. Hãy thử lại sau ít phút.": "The server is busy. Try again in a few minutes." });
Object.assign(VI2EN, { "Máy chủ sắp hết dung lượng nên tạm thời chưa lưu được dữ liệu mới. Hãy thử lại sau.": "The server is almost out of disk space, so new data can't be saved for now. Please try again later.", "Artifact của bạn đã dùng hết dung lượng. Hãy xóa bớt ở trang Artifacts rồi thử lại.": "Your artifacts have used up their storage. Delete some on the Artifacts page and try again." });
Object.assign(VI2EN, { "Xác minh hai bước đang bật.": "Two-step verification is already on.", "Hãy bắt đầu lại từ đầu.": "Please start over.", "Mã không đúng. Hãy nhập mã đang hiện trong ứng dụng.": "That code isn't right. Enter the code your app shows now." });
Object.assign(VI2EN, { "Xác minh hai bước:": "Two-step verification:", "khóa của ứng dụng tạo mã (được mã hóa) và mã băm của các mã dự phòng, nếu bạn bật. Xóa khi bạn tắt hoặc xóa tài khoản.": "the authenticator key (encrypted) and hashes of your recovery codes, if you turn it on. Deleted when you turn it off or delete your account." });
// Xác minh lại trước khi thêm cách đăng nhập mới (stepup.tsx, authstore.stepUp, passkeys.reauthWithPasskey).
Object.assign(VI2EN, {
  "Xác minh lại danh tính": "Confirm it's you",
  "Để thêm cách đăng nhập mới, hãy nhập mật khẩu hiện tại của bạn.": "To add a new way to sign in, enter your current password.",
  "Để thêm cách đăng nhập mới, hãy xác minh bằng một khóa truy cập bạn đã có.": "To add a new way to sign in, confirm with a passkey you already have.",
  "Đăng xuất rồi đăng nhập lại để xác nhận": "Sign out and sign in again to confirm",
  "Tài khoản này không có mật khẩu. Sau khi đăng nhập lại, bạn có 5 phút để hoàn tất.": "This account has no password. After you sign in again, you have 5 minutes to finish.",
  "Mật khẩu hiện tại": "Current password", "Dùng khóa truy cập": "Use a passkey", "Xác nhận": "Confirm",
  "Hãy xác minh lại bằng mật khẩu hoặc khóa truy cập trước khi thêm cách đăng nhập mới.": "Confirm it's you with your password or a passkey before adding a new way to sign in.",
  "Tài khoản này chưa có mật khẩu. Hãy xác minh bằng khóa truy cập, hoặc đăng xuất rồi đăng nhập lại.": "This account has no password. Confirm with a passkey, or sign out and sign in again.",
  "Tài khoản này chưa có khóa truy cập.": "This account has no passkeys yet.",
  // Trang đặt lại mật khẩu (reset/page.tsx): gỡ cách đăng nhập cũ khi mất thiết bị.
  "Xóa cả passkey và xác thực 2 bước cũ (nên chọn nếu bạn mất thiết bị)": "Also remove old passkeys and two-step verification (choose this if you lost your device)",
});
// Composio: connector chính (Cài đặt → Connectors, menu +, nút Connect Link trong khung chat, lỗi máy chủ).
SAME_WORDS.add("Composio");
// Tên hãng ở trang Quyền riêng tư: hai thứ tiếng viết như nhau, không để thành khóa trần.
for (const w of ["Replicate", "Zapier", "Cloudflare", "DuckDuckGo"]) SAME_WORDS.add(w);
for (const [k, v] of Object.entries({
  "Composio không trả về địa chỉ máy chủ MCP hợp lệ cho phiên.": "Composio didn't return a valid MCP server address for the session.",
  "Mã ứng dụng không hợp lệ.": "Invalid app ID.",
  "Không tìm thấy ứng dụng này trong tài khoản của bạn.": "This app wasn't found in your account.",
  "Composio do Synchro quản lý nên không gỡ được. Bạn có thể tắt nó, hoặc ngắt từng ứng dụng đã kết nối.": "Composio is managed by Synchro, so it can't be removed. You can turn it off, or disconnect individual apps.",
  "Quản trị viên chưa thêm khóa Composio nên Composio chưa dùng được.": "Your administrator hasn't added a Composio key, so Composio isn't available yet.",
  "Composio từ chối khóa API của Synchro. Hãy báo quản trị viên kiểm tra khóa Composio ở Cài đặt → Providers.": "Composio rejected Synchro's API key. Ask your administrator to check the Composio key in Settings → Providers.",
  "Đang bật": "On", "Chưa bật": "Not set up", "Có lỗi": "Error",
  "Đăng nhập xong thì nhắn lại yêu cầu để Synchro làm tiếp.": "Once you've signed in, send your request again so Synchro can continue.",
  "Mở lại trang kết nối": "Open the connect page again",
})) if (!Object.prototype.hasOwnProperty.call(VI2EN, k)) VI2EN[k] = v;
RULES_EN.push(
  [/^Composio báo lỗi (\d+)(?:: ([\s\S]*))?$/, (m) => `Composio returned error ${m[1]}${m[2] ? `: ${m[2]}` : ""}`],
  [/^Không kết nối được tới Composio: ([\s\S]*)$/, (m) => `Couldn't reach Composio: ${m[1] === "quá thời gian chờ" ? "timed out" : m[1]}`],
  [/^(\d+) ứng dụng$/, (m) => `${m[1]} ${m[1] === "1" ? "app" : "apps"}`],
  [/^Kết nối (.+) qua Composio để Synchro dùng được ứng dụng này\.$/, (m) => `Connect ${m[1]} through Composio so Synchro can use this app.`],
  [/^Kết nối ([A-Za-z0-9][A-Za-z0-9 .+&-]*)$/, (m) => `Connect ${m[1]}`],
);
// Quyền ghi theo thao tác thật của Composio: nhãn công cụ "Google Docs · Tạo tài liệu", thẻ duyệt, quyền theo từng ứng dụng.
for (const [k, v] of Object.entries({
  ...CX_VI2EN,
  "thao tác khác trong cùng lời gọi": "more actions in the same call",
  "Việc này chạy lệnh hoặc gọi API tùy ý nên Synchro luôn hỏi trước mỗi lần.": "This runs a command or an arbitrary API call, so Synchro always asks first, every time.",
  "Quyền bạn chọn chỉ áp dụng cho thao tác thay đổi dữ liệu trong": "The permission you choose only applies to actions that change data in",
  "Cho phép Synchro làm việc này qua Composio của bạn?": "Allow Synchro to do this through your Composio?",
  "Cho phép Synchro làm việc này qua Zapier của bạn?": "Allow Synchro to do this through your Zapier?",
  "Công cụ này chạy lệnh hoặc gọi API tùy ý nên luôn hỏi trước mỗi lần, không đặt được Luôn cho phép.": "This tool runs commands or arbitrary API calls, so it always asks first and can't be set to Always allow.",
  "Quyền theo ứng dụng chỉ có ở Composio.": "Per-app permissions are only available for Composio.",
})) if (!Object.prototype.hasOwnProperty.call(VI2EN, k)) VI2EN[k] = v;
// Không đưa CX_RULE_EN vào RULES_EN chung: phần dự phòng ASCII của nó khớp quá rộng, bộ dịch DOM sẽ viết lại nhầm
// mọi nút chữ "động từ + ascii". Nhãn thao tác Composio dịch qua cxActEn (cxactions.ts, cũng là trCx của i18n.tsx) ngay tại chỗ hiện nhãn.
const API_RULE: [RegExp, (m: RegExpMatchArray) => string] = [/^Gọi API ([A-Z?]{1,10})$/, (m) => `Call API ${m[1]}`];
RULES_EN.push(API_RULE);
/** Từ điển cho nhãn thao tác Composio: bản dịch sẵn có, hoặc "Gọi API GET". */
const cxDict = (s: string) => {
  if (Object.prototype.hasOwnProperty.call(VI2EN, s)) return VI2EN[s];
  const m = s.match(API_RULE[0]);
  return m ? API_RULE[1](m) : s;
};
RULES_EN.unshift([/^Đang dùng ([^:·]+) · (.+)$/, (m) => `Using ${m[1]} · ${cxActEn(m[2], cxDict)}`]);
// Dòng tổng kết của lượt trả lời (worktone.ts): lỗi công cụ còn lại / bước model đã thử lại.
RULES_EN.push(
  [/^(\d+) lỗi$/, (m) => `${m[1]} failed`],
  [/^(\d+) bước đã thử lại$/, (m) => `${m[1]} ${m[1] === "1" ? "step" : "steps"} retried`],
);
// Chip nguồn dưới câu trả lời tìm web (cites.tsx): nút mở các nguồn còn lại.
RULES_EN.push([/^\+(\d+) nguồn$/, (m) => `+${m[1]} ${m[1] === "1" ? "source" : "sources"}`]);
// Xuất PowerPoint phía máy chủ (deckexport.ts, /api/artifacts/pptx): lỗi trả về cho người dùng.
for (const [k, v] of Object.entries({
  "Thiếu dữ liệu bản trình bày.": "Missing presentation data.",
  "Chỉ xuất PowerPoint được từ bản trình bày (slide) dạng HTML.": "Only HTML slide decks can be exported to PowerPoint.",
  "Bản trình bày chưa viết xong.": "The presentation isn't finished yet.",
  "Máy chủ này chưa có Chromium để xuất PowerPoint (cần dịch vụ workspace).": "This server has no Chromium to export PowerPoint (the workspace service is required).",
  "Đang xuất một bản PowerPoint khác, đợi xong rồi thử lại.": "Another PowerPoint export is still running. Wait for it to finish, then try again.",
  // Autopilot → kết quả có bản trình bày (tasksui.tsx): xuất PowerPoint ở máy chủ.
  "Tải PowerPoint": "Download PowerPoint",
  "Đã tải tệp PowerPoint": "PowerPoint file downloaded",
})) if (!Object.prototype.hasOwnProperty.call(VI2EN, k)) VI2EN[k] = v;
// Phần sau dấu ":" là chi tiết kỹ thuật (thông báo lỗi gốc), giữ nguyên. Luật cụ thể "(trình dựng lỗi)" đứng trước luật chung.
RULES_EN.push(
  [/^Thiếu thư viện xuất PowerPoint trên máy chủ: ([\s\S]+)$/, (m) => `The server is missing the PowerPoint export library: ${m[1]}`],
  [/^Không biên dịch được deckpptx: ([\s\S]+)$/, (m) => `Couldn't compile deckpptx: ${m[1]}`],
  [/^Chưa xuất được PowerPoint \(trình dựng lỗi\): ([\s\S]+)$/, (m) => `Couldn't export PowerPoint (renderer error): ${m[1]}`],
  [/^Chưa xuất được PowerPoint: ([\s\S]+)$/, (m) => `Couldn't export PowerPoint: ${m[1]}`],
);
// Câu trả lời có artifact đã xong, Synchro còn soát hiển thị (worklog.tsx, sự kiện ready).
Object.assign(VI2EN, { "Đã xong · đang soát thêm": "Done · still checking" });
RULES_EN.push([/^trình kiểm tra lỗi: ([\s\S]*)$/, (m) => `the checker failed: ${m[1]}`]);
