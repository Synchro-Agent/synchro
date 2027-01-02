// Tiếng Anh cho không gian lập trình Levitate (/code, ui/codespace/): thanh bên phiên, ô soạn tin, bộ chọn model và
// quyền, thẻ duyệt, các mục Cài đặt của Synchro. Tên không gian là một khóa duy nhất (codeSpace.name).
export const CODESPACE_VI2EN: Record<string, string> = {
  "Levitate ‹codeSpace.name›": "Levitate",
  "Mở {name}: phiên code, agent và workspace của bạn": "Open {name}: your code sessions, agent and workspace",
  "Về khung chat của Synchro": "Back to Synchro chat",
  "Hôm nay bạn muốn xây gì?": "What do you want to build today?",
  "{name} làm việc trong workspace riêng của bạn: đọc, sửa tệp và chạy lệnh.":
    "{name} works in your own workspace: it reads and edits files and runs commands.",
  "Giao việc cho {name}…": "Give {name} a task…",
  "Nhắn thêm vào việc đang làm…": "Add to the task in progress…",
  "Nhắn thêm ‹codeSpace›": "Send to the running task",
  "Bạn nhắn thêm": "You added",
  "Tìm phiên ‹codeSpace›": "Search sessions",
  "Tìm phiên… ‹codeSpace›": "Search sessions…",
  "Thu gọn thanh bên": "Collapse sidebar",
  "Mở thanh bên": "Open sidebar",
  "Phiên mới": "New session",
  // Đúng chữ của chủ nhà gốc: bản dịch của Prism cho các ngôn ngữ khác tra theo nguyên câu này.
  "Phiên mới ‹codeSpace›": "New conversation",
  "Phiên code": "Code session",
  "Phiên đang dùng": "Active sessions",
  "Chưa có phiên Code nào": "No Code sessions yet",
  "Chưa lưu trữ phiên nào": "No archived sessions",
  "Không có phiên nào khớp": "No matching sessions",
  "Gần đây": "Recent",
  "Cần bạn": "Needs you",
  "Bấm lần nữa để xóa hẳn": "Press again to delete for good",
  "Trả lời không có workspace: chưa sửa tệp nào của bạn.":
    "Answered without a workspace: none of your files were changed.",
  "Chưa làm gì trong repo của bạn.": "Nothing was done in your repo yet.",
  "Trả lời không cần workspace": "Answer without a workspace",
  "Đã bảo vệ {n} thông tin nhạy cảm tại trình duyệt":
    "Protected {n} sensitive value in your browser|Protected {n} sensitive values in your browser",
  "Không tải được giao diện Prism. Levitate vẫn dùng được.": "Couldn't load the Prism look. Levitate still works.",
  "Levitate đang có nhiều người dùng nên giao diện đầy đủ chưa mở được.":
    "Levitate is busy, so the full look can't open yet.",
  "Synchro sẽ tự thử lại.": "Synchro will try again by itself.",
  "Đang mở {name}…": "Opening {name}…",
  "Ưu tiên agent và model viết code: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất":
    "Coding agents and models first: quick models for easy tasks, the strongest fitting model for hard ones",
  "Mức nỗ lực": "Effort",
  "Giao diện ‹codeSpace›": "Appearance",
  "Synchro đang làm…": "Synchro is working…",
  "{n} tệp đã đổi": "{n} file changed|{n} files changed",
  "{n} phút": "{n}m", "{n} giờ": "{n}h", "{n} ngày": "{n}d",
  "Cập nhật danh sách việc": "Update task list",
  "Đã trả lời": "Answered",
  "Không còn chờ": "No longer waiting",
  "Phiên này đang chạy ở tab hoặc thiết bị khác. Synchro nối vào lượt đó.":
    "This session is running in another tab or device. Synchro joined that run.",
  "Không gửi được tin nhắn thêm. Thử lại sau khi lượt này xong.":
    "Couldn't send the extra message. Try again after this run finishes.",
  "Workspace chưa sẵn sàng.": "The workspace isn't ready yet.",
  // Ô soạn: đính kèm, menu, bảng lệnh, bảng ngữ cảnh / mức dùng, tin chờ.
  "Thư mục \"{name}\" trống": "Folder \"{name}\" is empty",
  "Không nén được thư mục \"{name}\"": "Couldn't zip folder \"{name}\"",
  "{n} dòng": "{n} lines",
  "Bỏ {name}": "Remove {name}",
  "Mọi loại tệp: tài liệu, hình ảnh, bảng tính, mã nguồn, .zip":
    "Any file type: documents, images, spreadsheets, source code, .zip",
  "Đang chuyển {name}…": "Converting {name}…",
  "Luôn cho phép trong phiên này": "Always allowed in this session",
  "Bỏ {n} quyền \"luôn cho phép\"": "Clear {n} \"always allow\" permissions",
  "Chuyển chế độ": "Switch mode",
  "Đổi luật ‹codeSpace›": "Change rules",
  "Đã áp dụng: {name}": "Applied: {name}",
  "Thêm tệp và ngữ cảnh (hoặc gõ @ để chọn tệp, / để chọn lệnh)":
    "Add files and context (or type @ for files, / for commands)",
  "Gõ @ để chọn tệp, / để chọn lệnh.": "Type @ for files, / for commands.",
  "Giao việc cho {name}… gõ @ để chọn tệp, / để chọn lệnh": "Give {name} a task… type @ for files, / for commands",
  "↵ ghép vào việc đang làm · ⌘↵ gửi sau khi xong": "↵ add to the running task · ⌘↵ send after it finishes",
  "Gửi · ⌘↵ chỉ trả về code": "Send · ⌘↵ code only",
  "Thêm tệp và ngữ cảnh": "Add files and context",
  "Gõ lệnh: đổi chế độ, đổi luật, tìm lịch sử…": "Type a command: mode, rules, search history…",
  "Nên làm thế nào?": "What should it do instead?",
  "Không có lệnh nào khớp": "No matching commands",
  "Ngữ cảnh: {pct}% đã dùng": "Context: {pct}% used",
  "{pct}% đã dùng": "{pct}% used",
  "Bật/tắt {name}": "Toggle {name}",
  "Còn {n} trước khi đầy": "{n} left before full",
  "gói ‹codeSpace›": "plan",
  "Số dư API": "API balance",
  "Giới hạn phiên": "Session limit",
  "Hằng tuần · mọi model": "Weekly · all models",
  "Mức dùng · Tự động chọn hãng": "Usage · Auto picks the provider",
  "Chưa kết nối hãng AI nào. Đăng nhập gói hoặc thêm khóa API ở Cài đặt → Providers.":
    "No AI provider is connected yet. Sign in to a plan or add an API key in Settings → Providers.",
  "Tin chờ gửi": "Queued messages",
  "Lượt đang chạy vẫn theo quyền cũ. Bấm Dừng nếu bạn không muốn nó làm tiếp.":
    "The running task still uses the old permission. Press Stop if you don't want it to continue.",
  "Gửi sau ‹codeSpace›": "Send later",
  "Bỏ tin này": "Remove this message",
  // Luồng hội thoại: tin đã gửi, nhánh, bôi chọn trong code block, nhóm công cụ, thẻ duyệt, nhóm Orchestra.
  "Viết lại đoạn code đã chọn theo yêu cầu: {want}": "Rewrite the selected code as follows: {want}",
  "Đã xếp vào hàng chờ, gửi khi lượt này xong": "Queued, it will be sent when this turn ends",
  "Chưa nhận nhánh việc nào": "No branch assigned yet",
  "Không sao chép được": "Couldn't copy",
  "Không có bản xem trước cho loại tệp này.": "No preview for this file type.",
  "Xem {n} tin cũ hơn": "Show {n} older message|Show {n} older messages",
  "Đoạn đã chọn": "Selected snippet",
  "chạy {n} lệnh": "ran {n} command|ran {n} commands",
  "sửa {name} +{add} −{del}": "edited {name} +{add} −{del}",
  "đọc {n} mục": "read {n} item|read {n} items",
  "{n} thao tác trình duyệt": "{n} browser action|{n} browser actions",
  "dùng skill {name}": "used skill {name}",
  "{n} thao tác": "{n} action|{n} actions",
  "Đã {what}": "{what}",
  "Chờ bạn trả lời tới {t}; quá giờ thì công cụ không chạy.":
    "Waiting for your answer until {t}; after that the tool won't run.",
  "Nhắn trong khung chat cũng được: công cụ không chạy và Synchro đọc tin nhắn.":
    "You can also reply in the chat box: the tool won't run and Synchro reads your message.",
  "Đã làm trong {t} · {n} bước": "Worked for {t} · {n} step|Worked for {t} · {n} steps",
  "Đã làm {n} bước": "Worked {n} step|Worked {n} steps",
  // Khung workspace, tổng quan phiên, GitHub, Cài đặt (Prism Dock), Hướng dẫn, menu của phiên.
  "Gửi ở chế độ nghiêm ngặt (chỉ trả về code)": "Send in strict mode (code only)",
  "Khi agent đang làm: nhắn thêm vào việc đang làm": "While the agent works: add to the task in progress",
  "Khi agent đang làm: gửi sau khi lượt xong": "While the agent works: send after the turn ends",
  "Đang bôi chọn code: Inline Edit · Không: bảng lệnh nhanh":
    "With code selected: Inline Edit · Otherwise: command palette",
  "Sao chép code block cuối cùng": "Copy the last code block",
  "Bỏ mọi tệp đính kèm": "Remove all attachments",
  "Dùng câu gợi ý": "Use the suggestion",
  "Đóng bảng / menu đang mở": "Close the open panel or menu",
  "Hướng dẫn dùng {name}": "{name} guide",
  "1. Mô tả việc cần làm": "1. Describe the task",
  "2. Đính kèm ngữ cảnh": "2. Attach context",
  "Nút + để thêm tệp, thư mục, .zip hay log lỗi; kéo thả hoặc dán thẳng vào ô soạn cũng được.":
    "Use + to add files, folders, .zip archives or error logs; you can also drag and drop or paste into " +
    "the message box.",
  "3. Xem và chạy kết quả": "3. Review and run the result",
  "{name} làm trong workspace riêng: sửa tệp, chạy lệnh, mở Xem trước, Terminal, Tệp ở đầu khung.":
    "{name} works in its own workspace: it edits files and runs commands. Open Preview, Terminal and Files at the top.",
  "Bấm GitHub dưới ô soạn để kết nối và clone repo vào phiên; bấm tên nhánh để tạo hoặc chuyển nhánh.":
    "Click GitHub under the message box to connect and clone a repo into the session; click the branch name to " +
    "create or switch branches.",
  "Menu ⋮ của ô soạn → Luật dự án: chọn bộ công cụ có sẵn hoặc tự viết luật riêng, gắn vào mọi yêu cầu.":
    "Message box ⋮ menu → Project rules: pick a ready-made stack or write your own rules, added to every request.",
  "Tự lập kế hoạch khi việc lớn, viết code khi việc đã rõ, gỡ lỗi khi gặp lỗi, chuyển qua lại trong một lượt.":
    "Plans when the task is big, writes code when it is clear, debugs when something fails, switching within one turn.",
  "Chỉ phân tích cấu trúc và lập kế hoạch từng bước, không viết code dài.":
    "Only analyses the structure and plans step by step, without writing long code.",
  "Đọc kỹ lỗi và log, nêu giả thuyết nguyên nhân rồi mới đề xuất cách sửa.":
    "Reads errors and logs carefully, states a likely cause, then proposes a fix.",
  "⌘ ↵ để gửi: chỉ trả lời đúng yêu cầu bằng code, không giải thích thừa.":
    "Send with ⌘ ↵: answers exactly what you asked with code, no extra explanation.",
  "Hỏi trước, Tự sửa tệp hay Tự động: chọn ở ô soạn cho từng phiên, mặc định ở Cài đặt.":
    "Ask first, Edit files or Auto: choose per session in the message box, set the default in Settings.",
  "Lệnh / ‹codeSpace›": "/ commands",
  "Nhắc đến @": "@ mentions",
  "Tự chọn các hàm, lớp liên quan nhất trong tệp đã đính kèm.":
    "Picks the most relevant functions and classes from attached files.",
  "Nhắc đến một tệp, thư mục hay hàm trong ngữ cảnh.": "Mention a file, folder or function in the context.",
  "↑ ↓ để chọn, Tab hoặc ↵ để chèn vào ô soạn.": "↑ ↓ to choose, Tab or ↵ to insert into the message box.",
  "Trên Windows và Linux dùng Ctrl thay cho ⌘.": "On Windows and Linux use Ctrl instead of ⌘.",
  "Tên tệp và so sánh": "File names and diffs",
  "Đoạn // ... existing code ... được ghép vào tệp gốc; Bung đoạn code bị ẩn để xem đầy đủ.":
    "// ... existing code ... parts are merged into the original file; expand hidden code to see all of it.",
  "HTML/JS trong khung xem trước · Python bằng Pyodide · Node bằng WebContainer · hoặc sandbox máy chủ.":
    "HTML/JS in the preview frame · Python with Pyodide · Node with WebContainer · or the server sandbox.",
  "Chạy lỗi thì thanh Auto-Fix nhờ sửa và chạy lại, tối đa 3 lần.":
    "When a run fails, the Auto-Fix bar asks for a fix and runs it again, up to 3 times.",
  "Bôi chọn trong code block để Giải thích, Inline Edit (⌘ K) hoặc Báo lỗi dòng này, kèm số dòng.":
    "Select code in a block to Explain it, Inline Edit (⌘ K) or report an error on those lines, with line numbers.",
  "Khung bên phải": "The side pane",
  "Các nút ở đầu khung mở Xem trước, Thay đổi, Terminal và Tệp; nút + của khung mở thêm Trình duyệt.":
    "The buttons at the top open Preview, Changes, Terminal and Files; the pane's + button adds a Browser.",
  "Kéo mép để đổi độ rộng, nút phóng to để xem rộng.": "Drag its edge to resize, maximize to see it wide.",
  "Khung Thay đổi cho biết từng lượt hay cả phiên đã sửa những dòng nào, kể cả khi lượt đó đã tự commit.":
    "The Changes pane shows which lines a turn or the whole session edited, even when the turn committed its work.",
  "Xem lại thay đổi": "Review changes",
  "Thư mục trên máy của bạn": "Folders on your computer",
  "Synchro Desktop mở thẳng một thư mục trên máy Mac, chạy lệnh và Terminal ngay ở đó.":
    "Synchro Desktop opens a folder on your Mac directly, with commands and the Terminal running right there.",
  "Ứng dụng còn duyệt từng đoạn thay đổi, làm trên bản sao riêng của nhánh và chạy app iPhone bằng Xcode.":
    "It also reviews changes piece by piece, works in a separate copy of a branch and runs iPhone apps with Xcode.",
  "Thanh ngữ cảnh": "Context bar",
  "Vòng tròn ở ô soạn cho biết ngữ cảnh đã dùng bao nhiêu; gần đầy thì bấm Làm gọn phiên.":
    "The ring in the message box shows how much context is used; when it is nearly full, use Compact session.",
  "Bật, tắt, ghim từng tệp đã đính kèm để tiết kiệm token; bảng tổng quan của phiên cũng liệt kê chúng.":
    "Turn attached files on or off, or pin them, to save tokens; the session overview lists them too.",
  "Sửa một tin đã gửi để tạo nhánh mới, chuyển qua lại bằng ‹ 1/2 ›.":
    "Edit a sent message to start a new branch, switch with ‹ 1/2 ›.",
  "Nhắn thêm khi đang chạy": "Add info while it runs",
  "Tin gửi lúc agent đang làm được ghép vào việc đó, không dừng nó. Chỉ nút Dừng mới dừng.":
    "A message sent while the agent works is added to that task and never stops it. Only Stop stops it.",
  "Che thông tin bí mật": "Secret masking",
  "Khóa API, mã truy cập, mật khẩu được thay bằng <REDACTED_KEY_N> trước khi gửi, chỉ hiện lại trên máy bạn.":
    "API keys, access tokens and passwords are replaced with <REDACTED_KEY_N> before sending and only " +
    "shown again on your device.",
  "Gói npm, pip, cargo trong câu trả lời được kiểm tra có tồn tại để phát hiện gói giả.":
    "npm, pip and cargo packages in replies are checked to exist, to catch made-up packages.",
  "Dán hơn 15 dòng thì thành thẻ gọn kèm gợi ý hành động.":
    "Pasting more than 15 lines makes a compact card with suggested actions.",
  "Trình duyệt của Synchro hỏi trước khi dùng trang mới; quản lý trang được phép và bị chặn ở Cài đặt.":
    "Synchro's browser asks before using a new site; manage allowed and blocked sites in Settings.",
  "Đang tải trình soạn mã…": "Loading the code editor…",
  "Kéo để đổi độ rộng": "Drag to resize",
  "sandbox máy chủ": "server sandbox",
  "Chạy bằng {name}": "Run with {name}",
  "Chạy trên sandbox máy chủ": "Run in the server sandbox",
  "Tạo hoặc chuyển nhánh": "Create or switch branch",
  "Tên nhánh chỉ gồm chữ, số, . _ / - và không có ..": "Branch names may only use letters, digits, . _ / - and no ..",
  "Tạo nhánh mới hoặc chuyển nhánh": "Create a new branch or switch branch",
  "Đã tạo pull request #{n}": "Created pull request #{n}",
  "Đã push · pull request #{n}": "Pushed · pull request #{n}",
  "Đã dừng workspace (tệp vẫn được giữ)": "Workspace stopped (files are kept)",
  "Tổng quan phiên": "Session overview",
  "Đã chuyển sang nhánh {b}": "Switched to branch {b}",
  "Đang chạy · tự tắt sau {n} phút không dùng, tệp vẫn được giữ":
    "Running · stops after {n} idle minute, files are kept|Running · stops after {n} idle minutes, files are kept",
  "{n} chưa push": "{n} not pushed",
  "Chưa có tệp nào trong ngữ cảnh.": "No files in the context yet.",
  "Phiên ‹codeSpace›": "Sessions",
  "Quyền và an toàn": "Permissions and safety",
  "Trình soạn mã": "Code editor",
  "Không bao giờ": "Never",
  "Sau 1 ngày": "After 1 day",
  "Sau 3 ngày": "After 3 days",
  "Sau 7 ngày": "After 7 days",
  "Sau 30 ngày": "After 30 days",
  "Luôn giữ ‹codeSpace›": "Always",
  "Tới khi trình duyệt dừng": "Until the browser stops",
  "Theo từng phiên": "Per session",
  "Code chạy trong một container mới, tách biệt trên máy chủ Synchro, xóa ngay sau khi xong.":
    "Code runs in a fresh, isolated container on the Synchro server, deleted right after it finishes.",
  "Code chạy trong sandbox đám mây E2B tách biệt, xóa ngay sau khi xong.":
    "Code runs in an isolated E2B cloud sandbox, deleted right after it finishes.",
  "Chạy giả lập trên máy này, trong sandbox của macOS (không đọc được tệp của bạn).":
    "Runs emulated on this computer, inside the macOS sandbox (it can't read your files).",
  "Trang được phép": "Allowed sites",
  "Trang bị chặn": "Blocked sites",
  "Chưa chặn trang nào.": "No blocked sites.",
  "Chế độ mặc định": "Default mode",
  "Chép đường dẫn ‹khối code›": "Path to clipboard",
  "Kế hoạch: chỉ phân tích. Code: viết code hoàn chỉnh. Gỡ lỗi: tìm nguyên nhân lỗi.":
    "Plan: analysis only. Code: writes complete code. Debug: finds the cause of a bug.",
  "Luật theo bộ công cụ": "Stack rules",
  "Thêm vào mọi yêu cầu để câu trả lời theo đúng bộ công cụ của bạn.":
    "Added to every request so replies follow your stack.",
  "Ví dụ: dùng Go 1.22, không dùng biến toàn cục, trả lỗi tường minh":
    "For example: use Go 1.22, no global variables, explicit errors",
  "Kiểu xem mặc định": "Default view",
  "Phân loại trạng thái phiên": "Classify session status",
  "Đồng bộ phiên giữa các thiết bị": "Sync sessions across devices",
  "Lưu trữ phiên không hoạt động": "Archive inactive sessions",
  "Chuyển phiên lâu không dùng vào Đã lưu trữ. Phiên đang chạy và phiên đã ghim không bị lưu trữ.":
    "Move sessions unused for a while to Archived. Running and pinned sessions are never archived.",
  "Dữ liệu ‹codeSpace›": "Data",
  "{n} phiên ở trình duyệt này, đồng bộ với máy chủ Synchro.":
    "{n} session in this browser, synced with the Synchro server.|{n} sessions in this browser, synced " +
    "with the Synchro server.",
  "{n} phiên lưu ở trình duyệt này.": "{n} session saved in this browser.|{n} sessions saved in this browser.",
  "Bấm lần nữa để xóa hết": "Click again to delete everything",
  "Xóa tất cả": "Delete all",
  "Mọi phiên Code lưu ở trình duyệt này sẽ bị xóa. Không hoàn tác được.":
    "Every Code session saved in this browser will be deleted. This can't be undone.",
  "Cho phép chế độ Tự động": "Allow Auto mode",
  "Quyền mặc định": "Default permission",
  "An toàn và ngữ cảnh": "Safety and context",
  "Khóa API, mã truy cập và mật khẩu được che trước khi gửi đi, rồi hiện lại trong code bạn nhận về.":
    "API keys, access tokens and passwords are masked before sending, then restored in the code you get back.",
  "Luôn bật ‹codeSpace›": "Always on",
  "Cửa sổ ngữ cảnh": "Context window",
  "Chưa xóa được dữ liệu duyệt web": "Couldn't clear browsing data",
  "Tự mở khung trình duyệt": "Open the browser pane automatically",
  "Khi agent dùng trình duyệt, khung Trình duyệt tự mở cạnh hội thoại.":
    "When the agent uses the browser, the Browser pane opens next to the conversation.",
  "Giữ cookie ‹codeSpace›": "Keep cookies",
  "Đăng xuất trình duyệt của Synchro khỏi mọi trang, xóa cookie và dữ liệu trang ngay.":
    "Sign Synchro's browser out of every site and clear its cookies and site data now.",
  "Đang xóa… ‹codeSpace›": "Clearing…",
  "Xóa ngay ‹codeSpace›": "Clear now",
  "Hỏi trước khi dùng trang mới": "Ask before using new sites",
  "Trang được phép và bị chặn": "Allowed and blocked sites",
  "{a} được phép · {b} bị chặn": "{a} allowed · {b} blocked",
  "Tiền tố nhánh": "Branch prefix",
  "Thêm vào trước tên nhánh Synchro tạo, ví dụ synchro/fix-login.":
    "Added in front of branch names Synchro creates, for example synchro/fix-login.",
  "Tự tạo pull request": "Create pull requests automatically",
  "Tự sửa pull request": "Fix pull requests automatically",
  "Bật Cho phép chế độ Tự động ở mục Quyền: việc sửa chạy khi bạn vắng mặt, không ai duyệt.":
    "Turn on Allow Auto mode under Permissions: fixes run while you're away, with no one to approve them.",
  "Lưu trữ sau khi gộp hay đóng": "Archive after merge or close",
  "Giao diện trình soạn": "Editor theme",
  "Sáng ‹codeSpace›": "Light",
  "Tối ‹codeSpace›": "Dark",
  "Chạy trong khung xem trước tách biệt cạnh hội thoại.": "Runs in an isolated preview frame next to the conversation.",
  "Chạy ngay trong trình duyệt bằng Pyodide, không cần máy chủ.":
    "Runs right in the browser with Pyodide, no server needed.",
  "Chạy trong WebContainer ở trình duyệt. Cần HTTPS.": "Runs in a WebContainer in the browser. Needs HTTPS.",
  "Cần HTTPS ‹codeSpace›": "Needs HTTPS",
  "Sandbox máy chủ": "Server sandbox",
  "Mục cài đặt": "Settings sections",
  "Đổi tên phiên": "Rename session",
  "Xóa phiên này?": "Delete this session?",
  "Đợi lượt đang chạy xong rồi Auto-Fix": "Wait for the current turn to finish, then Auto-Fix",
  "Auto-Fix: code chạy bị lỗi": "Auto-Fix: the code failed to run",
  "Đã xóa mọi phiên Code": "Deleted every Code session",
  "Cài đặt của {name}": "{name} settings",
  "Chế độ, lệnh, phím tắt, chạy thử, ngữ cảnh, bảo mật": "Modes, commands, shortcuts, running code, context, security",
  "Terminal của workspace": "The workspace terminal",
  "Mở Trình duyệt": "Open Browser",
  "Trình duyệt của workspace": "The workspace browser",
  "Mở Tệp ‹codeSpace›": "Open Files",
  "Cây thư mục của workspace": "The workspace file tree",
  "Ẩn ‹codeSpace›": "Hide",
  "Hãy xác minh email của bạn.": "Please confirm your email.",
  "Đã gửi. Hãy xem hộp thư và mục Spam.": "Sent. Check your inbox and Spam.",
  "Chưa gửi được. Hãy thử lại sau, hoặc nhờ quản trị viên.":
    "Couldn't send right now. Try again in a while, or ask your administrator.",
  "Gửi lại thư": "Resend email",
  "Khung workspace ‹codeSpace›": "Workspace pane",
  "Quyền và an toàn ‹codeSpace›": "Permissions and safety",
  "Trình duyệt ‹codeSpace›": "Browser",
  "GitHub ‹codeSpace›": "GitHub",
  "Trình soạn mã ‹codeSpace›": "Code editor",
  "Chạy thử ‹codeSpace›": "Run code",
  "Gõ vào ô soạn, ↵ để gửi, Shift ↵ để xuống dòng.": "Type in the message box, ↵ to send, Shift ↵ for a new line.",
  "Bấm một gợi ý ở màn phiên mới để điền sẵn câu.": "Click a suggestion on the new session screen to fill it in.",
  "Tên tệp lấy từ dòng // filepath:.": "File names come from the // filepath: line.",
  "Mỗi code block có sao chép, tải về, so sánh với lượt trước, Chấp nhận / Từ chối thay đổi.":
    "Every code block can be copied, downloaded, compared with the previous turn, and its changes accepted or " +
    "rejected.",
  "Chưa có trang nào.": "No sites yet.",
  "Trang bạn chọn “Luôn cho phép” sẽ hiện ở đây.": "Sites you mark “Always allow” appear here.",
  "Cách Synchro viết câu trả lời ở phiên mới.": "How Synchro writes replies in new sessions.",
  "Menu ⋮ của phiên đổi riêng cho phiên đó.": "A session's ⋮ menu changes it for that session only.",
  "Bình thường gấp các bước công cụ.": "Normal folds tool steps.",
  "Suy nghĩ của model bật riêng ở mục Giao diện.": "Model thinking has its own switch in Appearance.",
  "Tìm cài đặt…": "Search settings…", "Xóa chữ đang tìm": "Clear search",
  "Không có cài đặt nào khớp.": "No matching settings.",
  "Chi tiết mở mọi bước kèm đầu vào và kết quả.": "Verbose opens every step with its input and result.",
  "Sau mỗi lượt, một model nhanh đánh dấu phiên ở thanh bên: cần bạn, chờ xem lại, hay đã xong.":
    "After each turn, a fast model marks the session in the sidebar: needs you, ready for review, or done.",
  "Tính vào mức dùng.": "Counts toward usage.",
  "Giữ phiên Code trên máy chủ Synchro để làm tiếp ở máy khác hay điện thoại.":
    "Keep Code sessions on the Synchro server to continue on another computer or phone.",
  "Việc Synchro làm nền (sửa pull request) cũng hiện trong phiên.":
    "Background work (fixing pull requests) also shows in the session.",
  "Mọi phiên Code sẽ bị xóa khỏi trình duyệt này và máy chủ Synchro, cả ở các thiết bị khác.":
    "Every Code session will be deleted from this browser and the Synchro server, on your other devices too.",
  "Không hoàn tác được.": "This can't be undone.",
  "Cho phiên chạy ở chế độ Tự động:": "Let sessions run in Auto mode:",
  "Synchro sửa tệp và chạy lệnh không hỏi.": "Synchro edits files and runs commands without asking.",
  "Cần cho việc tự sửa pull request khi bạn vắng mặt.": "Needed to fix pull requests while you're away.",
  "Hỏi trước: hỏi trước mỗi lần sửa tệp và mỗi lệnh có thể thay đổi gì đó.":
    "Ask first: asks before every file edit and every command that may change something.",
  "Tự sửa tệp: sửa thoải mái, hỏi trước các lệnh đó.": "Edit files: edits freely, asks before those commands.",
  "Tự động: không hỏi.": "Auto: never asks.",
  "Đổi riêng cho một phiên ở ô soạn.": "Change it per session in the message box.",
  "Tệp đính kèm và lịch sử hội thoại tính vào giới hạn của model bạn chọn.":
    "Attachments and conversation history count toward the limit of the model you pick.",
  "Tệp lớn được cắt còn phần liên quan nhất.": "Large files are trimmed to the most relevant parts.",
  "Luôn giữ: tới khi bạn xóa.": "Always: until you clear them.",
  "Tới khi trình duyệt dừng: xóa mỗi lần trình duyệt chạy lại.":
    "Until the browser stops: cleared each time it starts again.",
  "Theo từng phiên: mỗi phiên chat hay Code bắt đầu chưa đăng nhập, không thấy đăng nhập của phiên khác.":
    "Per session: each chat or Code session starts signed out, so sessions never see each other's sign-ins.",
  "Ở chat và Levitate, Synchro hỏi trước khi dùng trình duyệt trên trang chưa có trong danh sách được phép.":
    "In chat and in Levitate, Synchro asks before using its browser on a site that isn't in your allowed sites.",
  "Trang bị chặn luôn bị từ chối.": "Blocked sites are always refused.",
  "Máy chủ cục bộ của workspace không hỏi.": "Your workspace's local servers never ask.",
  "Push từ một phiên Code thì Synchro mở pull request luôn, không hỏi.":
    "When you push from a Code session, Synchro opens a pull request right away.",
  "Push từ nhánh chính thì việc được chuyển sang nhánh mới theo tiền tố trước.":
    "Pushing from the main branch first moves the work to a new branch with your prefix.",
  "Synchro theo dõi pull request nó mở.": "Synchro watches the pull requests it opens.",
  "Khi CI lỗi hay có người góp ý, nó sửa trong chính phiên đó, push lên nhánh và trả lời trên pull request.":
    "When CI fails or someone comments, it fixes it in that same session, pushes to the branch and replies on the " +
    "pull request.",
  "Pull request được gộp hay đóng thì lưu trữ phiên.": "Archive the session when its pull request is merged or closed.",
  "Sau khi gộp, Synchro còn xóa nhánh trên GitHub và workspace của phiên, trừ khi còn phần chưa push.":
    "After a merge, Synchro also deletes the branch on GitHub and the session's workspace, unless something is not " +
    "pushed yet.",
  "Giao diện của khung soạn mã.": "Theme of the code editor.",
  "Tự động theo giao diện đang dùng.": "Auto follows the current theme.",
  "Phiên và toàn bộ hội thoại của nó bị xóa, cả ở các thiết bị đang đồng bộ.":
    "The session and its whole conversation are deleted, on synced devices too.",
  "Chưa xóa được phiên trên máy chủ. Thử lại sau.": "Couldn't delete sessions on the server. Try again later.",
  "Theo hệ thống": "System",
  "Đóng cài đặt (Esc)": "Close settings (Esc)",
  "Giấy phép {license}": "License {license}", "Mã nguồn ‹codeSpace›": "Source code",
  "Giao diện {name} dựa trên Obsidian Prism của RMvdesi: phần mềm tự do, không bảo hành.":
    "The {name} interface is based on Obsidian Prism by RMvdesi: free software, with no warranty.",
  "Chế độ sáng tối": "Light or dark",
  "Dùng chung cài đặt giao diện của Synchro": "Shared with Synchro's appearance setting",
  "Hiện suy nghĩ của model": "Show thinking",
  "Phần suy luận hiện trong câu trả lời khi model gửi": "Show the model's reasoning in replies when it sends it",
  "Nền sáng hay tối của {name}.": "Light or dark background for {name}.",
  "Nhảy giữa các tin nhắn của bạn": "Jump between your messages",
  "Mặc định của phiên mới, đồng bộ và dữ liệu phiên Code.": "Defaults for new sessions, sync and Code session data.",
  "Agent được tự làm gì, và thông tin nào được che trước khi gửi đi.":
    "What the agent may do on its own, and what is masked before anything is sent.",
  "Trình duyệt của Synchro mà agent dùng ở chat và Levitate.": "Synchro's browser that the agent uses in chat and Levitate.",
  "Nhánh và pull request Synchro tạo từ phiên Code.": "Branches and pull requests Synchro creates from Code sessions.",
  "Khung soạn mã cạnh hội thoại.": "The code editor next to the conversation.",
  "Nơi code block chạy khi bạn bấm Chạy thử.": "Where a code block runs when you press Run.",
  // Lỗi của daemon Prism theo tài khoản và đường truyền thay CDP (server/codeprism.ts, prismtransport.ts,
  // prismroute.ts).
  "Yêu cầu quá lớn.": "Request too large.",
  "daemon Prism đã dừng": "the Prism daemon has stopped",
  "daemon Prism không khởi động kịp": "the Prism daemon did not start in time",
  "daemon Prism thoát khi đang khởi động": "the Prism daemon exited while starting",
  "daemon Prism báo lỗi không kèm nội dung": "the Prism daemon reported an error without details",
  "daemon Prism không chạy": "the Prism daemon is not running",
  "Tài khoản này không dùng được Levitate.": "This account can't use Levitate.",
  "quá nhiều tab /code đang mở": "too many /code tabs are open",
  "chưa có daemon Prism cho tài khoản này": "there is no Prism daemon for this account yet",
  // Bộ chọn model của ô soạn (ui/codespace/modelmenu.tsx): chữ tiếng Anh theo bảng chọn model của chủ nhà gốc.
  "Chọn model, đang dùng: {name}": "Select model, current: {name}",
  "Mức suy luận": "Thinking effort",
  "Mức suy luận cao giúp việc khó chính xác hơn, nhưng trả lời chậm hơn và tốn hạn mức hơn.":
    "Higher thinking effort makes hard tasks more accurate, but replies are slower and use more of your limits.",
  "Model riêng cho viết code": "Model made for coding",
  "Mới ‹model›": "New",
  "Việc nhiều bước được chia cho các agent viết code khác làm song song.":
    "Multi-step tasks are split across other coding agents working in parallel.",
  "Model trưởng nhóm gộp kết quả và là model duy nhất sửa workspace.":
    "The leader model merges the results and is the only model that edits the workspace.",
  "Trưởng nhóm của Orchestra": "Orchestra leader",
  "Trưởng nhóm ‹Orchestra›": "Leader",
  "Xem mức dùng": "View usage",
  "Xem chi tiết mức dùng": "See usage details",
  "Gói hay khóa API của từng hãng": "Each provider's plan or API key",
  "{name} · khóa API": "{name} · API key",
  "Có gói thì dùng gói, không thì khóa API": "Your plan first, otherwise an API key",
  "Gói này chưa có {agent}": "This plan has no {agent}",
  "Chưa đăng nhập gói có {agent}": "No plan with {agent} signed in",
  "Khóa API của bạn": "Your API key",
  "Ghi chú ‹mdAlert›": "Note", "Mẹo ‹mdAlert›": "Tip", "Quan trọng ‹mdAlert›": "Important",
  "Cảnh báo ‹mdAlert›": "Warning", "Thận trọng ‹mdAlert›": "Caution",
  "Các lượt hỏi": "Prompts", "Về cuối hội thoại": "Scroll to the end of the conversation",
  "Lượt {i}/{n}": "Turn {i} of {n}",
  "Nén ngữ cảnh của hội thoại": "Compact the conversation context",
  // Trang xem tệp và lỗi của đường nối tới tiến trình nền của Prism.
  "Trang xem ‹codeSpace›": "Viewer",
  "Không tìm thấy.": "Not found.",
  "Không áp dụng ở Levitate: chế độ Trò chuyện cần dịch vụ chạy trong ứng dụng máy tính gốc.":
    "Not available in Levitate: chat mode needs a service that runs inside the original desktop app.",
  "Để trò chuyện, dùng khung chat của Synchro.": "To chat, use Synchro chat.",
  "Không áp dụng trên web: Synchro không đọc được tệp và thư viện game trên máy của bạn.":
    "Not available on the web: Synchro can't read files or game libraries on your computer.",
  "Đã mở thư mục chứa tệp trong khung Tệp": "Opened the file's folder in the Files pane",
  "Đã tải tệp về để mở bằng ứng dụng trên máy của bạn":
    "File downloaded so you can open it with an app on your computer",
  "tệp không thuộc phiên đang mở": "the file doesn't belong to the open session",
  "địa chỉ tệp lạ": "unexpected file address",
  "Cổng xem tệp chưa chạy. Mở lại tệp để thử lại.": "The file viewer isn't running. Reopen the file to try again.",
  "Cổng xem tệp không trả lời.": "The file viewer didn't respond.",
  "Thiếu mã hội thoại.": "Missing conversation ID.",
  "Phương thức không hỗ trợ.": "Method not supported.",
  "máy chủ chưa bật workspace": "workspaces are not enabled on this server",
  "tab gọi đã đóng": "the calling tab has closed",
  "tab chưa mở phiên nào": "this tab has no open session",
  "kết quả diff không phải đối tượng": "the diff result is not an object",
};
export const CODESPACE_RULES_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^đọc tệp trong workspace hỏng \(mã (.+?)\): ([\s\S]*)$/,
    (m) => `could not read the file in the workspace (code ${m[1]}): ${m[2]}`],
  [/^đọc diff trong workspace hỏng \(mã (.+?)\): ([\s\S]*)$/,
    (m) => `could not read the diff in the workspace (code ${m[1]}): ${m[2]}`],
  [/^không chép được mã diff của Prism vào workspace: ([\s\S]*)$/,
    (m) => `could not copy Prism's diff code into the workspace: ${m[1]}`],
  [/^kết quả diff quá lớn \((.+) ký tự\)$/, (m) => `the diff result is too large (${m[1]} characters)`],
  [/^việc lạ: (.*)$/, (m) => `unknown operation: ${m[1]}`],
  [/^mã phiên không hợp lệ: (.*)$/, (m) => `invalid session ID: ${m[1]}`],
  [/^số agent con không hợp lệ: (.*)$/, (m) => `invalid subagent number: ${m[1]}`],
  [/^daemon Prism hỏng khi khởi động: (.+)$/, (m) => `the Prism daemon failed while starting: ${m[1]}`],
  [/^daemon Prism không trả lời (.+)$/, (m) => `the Prism daemon did not answer ${m[1]}`],
  [/^prismguard: tên máy không hợp lệ (.+)$/, (m) => `prismguard: invalid host name ${m[1]}`],
];
// Chữ giữ nguyên ở cả hai ngôn ngữ. Các câu lỗi CDP là văn bản của giao thức mà đường truyền thay CDP trả cho daemon
// Prism đúng như Chrome trả (mã upstream so khớp nguyên chữ), nên không dịch.
export const CODESPACE_SAME = ["Extra High", "{n} skill", "Workspace, git, pull request", "Push ({n})",
  "socket closed", "Invalid parameters", "Cannot find context with specified id",
  "Cannot find default execution context",
  "Execution context was destroyed.", "Target closed", "Uncaught", "Invalid arguments: should be exactly one string."];
