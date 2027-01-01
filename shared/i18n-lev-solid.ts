// Tiếng Anh cho Levitate: khung Thay đổi, khung Tệp, lịch sử phiên, bản nháp và hàng chờ.
export const LEV_SOLID_VI2EN: Record<string, string> = {
  "Đích nằm ngoài thư mục làm việc": "The destination is outside the working folder",
  // Tên khung khi đứng trong một câu ("Mở khung …")
  "Trình duyệt ‹khung›": "Browser",
  "Xem trước ‹khung›": "Preview", "Thay đổi ‹khung›": "Changes", "Dữ liệu dự án ‹khung›": "Project data",
  "Ảnh quá lớn (tối đa 12 MB).": "The picture is too large (12 MB at most).",
  "Chỉ dùng được ảnh PNG, JPEG, WebP hay GIF.": "Only PNG, JPEG, WebP or GIF pictures can be used.",
  "Hết chỗ lưu tệp. Xóa bớt tệp cũ rồi thử lại.": "Out of file storage. Delete some old files and try again.",
  "Máy chủ chưa lưu được ảnh. Thử lại sau.": "The server could not save the picture. Try again later.",
  // Khóa đã ẩn
  "{files} cần khóa đã ẩn. Điền khóa thật vào tệp trong workspace?":
    "{files} needs a hidden key. Put the real key into the file in the workspace?",
  "Điền khóa ‹codeSpace›": "Fill in key",
  "Mở tệp ‹codeSpace›": "Open file",
  "bản tóm tắt trống": "the summary came back empty",
  "Để trống ‹codeSpace›": "Leave blank",
  "Đã điền khóa vào tệp": "The key is in the file",
  "Đã để trống chỗ của khóa": "The place for the key is left blank",
  "Khóa đã ẩn trong {files} không còn giữ ở trang này nên chỗ đó đang để trống. Hãy tự điền.":
    "The hidden key in {files} is no longer kept on this page, so its place is blank. Please fill it in yourself.",
  // Chấp nhận code block
  "{name} đã đúng như bản này": "{name} already matches this version",
  "{name} trong workspace khác bản vừa so sánh.": "{name} in the workspace differs from the version compared here.",
  "Đã ghi {name}": "{name} saved",
  "Ghi đè ‹codeSpace›": "Overwrite",
  "Đã bỏ bản này, tệp giữ nguyên": "Version dropped, the file is unchanged",
  "Áp dụng bản sửa này vào tệp {name}": "Apply this edit to {name}",
  "Đã nhờ Levitate áp dụng vào {name}": "Levitate was asked to apply it to {name}",
  "Chưa gửi được. Hãy thử lại.": "Could not send. Please try again.",
  // Phiên
  "Làm gọn phiên": "Compact session",
  "Phiên còn ngắn, chưa cần làm gọn ({n} lượt gần nhất luôn được gửi nguyên văn).":
    "The session is still short, no need to compact it (the last {n} turns are always sent in full).",
  "Đã làm gọn phiên. Các lượt cũ vẫn xem lại được ở trên.":
    "Session compacted. The earlier turns are still there above.",
  "Chưa làm gọn được phiên. Hãy thử lại.": "Could not compact the session. Please try again.",
  "{name}: chỉ gửi {a} trên {b} dòng vì hết chỗ": "{name}: only {a} of {b} lines are sent, there is no more room",
  "Tệp {names} của tin chờ không còn sau khi tải lại trang. Hãy đính kèm lại nếu cần.":
    "The file {names} of a waiting message was lost when the page reloaded. Attach it again if needed.",
  "Phiên này đã bị xóa ở nơi khác.": "This session was deleted somewhere else.",
  "Đã xóa ở đây. Máy chủ chưa nhận được, Levitate sẽ tự xóa nốt khi có mạng.":
    "Deleted here. The server has not received it yet, Levitate finishes when you are online.",
  "Đang tìm trong hội thoại…": "Searching conversations…",
  "Chưa tìm được trong hội thoại trên máy chủ, mới tìm ở máy này.":
    "Could not search conversations on the server, only this device was searched.",
  "Còn phiên cũ hơn chưa tìm tới. Gõ rõ hơn để thu hẹp.": "Older sessions were not searched. Type more to narrow it down.",
  // Khung Tệp
  "Tìm tệp ‹codeSpace›": "Find files",
  "Tệp mới": "New file",
  "Thư mục mới": "New folder",
  "Tạo hoặc tải lên": "Create or upload",
  "Tên tệp mới": "Name of the new file",
  "Tên thư mục mới": "Name of the new folder",
  "Đổi tên {name}": "Rename {name}",
  "Chưa có tên": "No name yet",
  "Tên không hợp lệ": "Invalid name",
  "Tên quá dài": "The name is too long",
  "Xóa {name}?": "Delete {name}?",
  "Tệp sẽ bị xóa khỏi phiên này.": "The file will be deleted from this session.",
  "Thư mục và mọi tệp bên trong sẽ bị xóa khỏi phiên này.":
    "The folder and every file in it will be deleted from this session.",
  "Đã đưa lên {n} tệp": "{n} files uploaded",
  "Chưa đưa lên được {names}: {why}": "Could not upload {names}: {why}",
  "Tệp quá lớn (tối đa 100 MB).": "The file is too large (100 MB at most).",
  "Không đọc được tệp vừa thả.": "Could not read the dropped files.",
  "Tên này đã có": "This name is already taken",
  "Chưa tìm được.": "Could not search.",
  "Không có tệp nào khớp.": "No matching files.",
  "Còn nhiều tệp khớp nữa. Gõ thêm để thu hẹp.": "There are more matching files. Type more to narrow it down.",
  "Chưa đọc được danh sách tệp.": "Could not read the file list.",
  "Thư mục trống. Kéo tệp vào đây, mở repo GitHub hoặc nhờ Levitate tạo tệp.":
    "The folder is empty. Drop files here, open a GitHub repository or ask Levitate to create files.",
  // Tệp đang mở
  "Đang mở trình soạn…": "Opening the editor…",
  "Không tìm thấy {name}": "{name} was not found",
  "Đã lưu {name}": "{name} saved",
  "Tệp nhị phân": "Binary file",
  "Tệp quá lớn nên chỉ hiện phần đầu, không sửa ở đây được.":
    "The file is too large, so only the beginning is shown and it cannot be edited here.",
  "Tệp đã được sửa ở nơi khác trong lúc bạn sửa.": "The file was changed somewhere else while you were editing.",
  "Tệp này đã bị xóa ở nơi khác.": "This file was deleted somewhere else.",
  "Tệp này đã bị xóa ở nơi khác. Phần bạn đang sửa vẫn còn ở đây.":
    "This file was deleted somewhere else. Your edits are still here.",
  "Giữ bản của tôi": "Keep mine",
  "Lấy bản mới": "Take the new version",
  "So sánh ‹codeSpace›": "Compare",
  "Thôi so sánh": "Stop comparing",
  "Bản trên đĩa": "Version on disk",
  "Bản của bạn": "Your version",
  "Đóng tệp ‹codeSpace›": "Close file",
  "Lưu lại tệp này": "Save it again",
  "Lưu thay đổi của {name}?": "Save changes to {name}?",
  "Không lưu thì phần bạn vừa sửa sẽ mất.": "If you do not save, your edits are lost.",
  "Không lưu ‹codeSpace›": "Do not save",
  // Khung Thay đổi
  "mới ‹tệp›": "new",
  "đã xóa ‹tệp›": "deleted",
  "Cả phiên ‹codeSpace›": "Whole session",
  "Xem cả phiên": "See the whole session",
  "Một lượt ‹codeSpace›": "A turn",
  "Dòng {n}": "Line {n}",
  "Tệp trống. ‹codeSpace›": "The file is empty.",
  "Tệp nhị phân, không so sánh theo dòng được.": "Binary file, it cannot be compared by line.",
  "Phiên này chưa đổi tệp nào.": "This session has not changed any files yet.",
  "Lượt này không đổi tệp nào.": "This turn did not change any files.",
  "Chưa có lượt nào sửa tệp trong phiên này.": "No turn has changed files in this session yet.",
  "Levitate không còn bản chụp của lượt này.": "Levitate no longer has a snapshot of this turn.",
  "Thư mục của phiên quá lớn nên Levitate không chụp lại thay đổi của từng lượt.":
    "The session folder is too large, so Levitate does not keep the changes of each turn.",
  "Chưa đọc được thay đổi của phiên. Thử lại sau ít giây.":
    "Could not read the changes of the session. Try again in a few seconds.",
  // Gói tải thêm của Prism
  "Ảnh nền động Wallpaper Engine": "Wallpaper Engine live wallpapers",
  "Gói này là một chương trình Windows chạy cùng Wallpaper Engine trên máy, nên không dùng được ở Levitate.":
    "This pack is a Windows program that runs with Wallpaper Engine on a computer, so it cannot be used in Levitate.",
  "localhost · cổng {p}": "localhost · port {p}",
  "tệp ‹codeSpace›": "file",
  // Luật dự án có sẵn (ui/codeconst.ts)
  "Dùng Next.js App Router, Tailwind CSS và TypeScript strict. Ưu tiên Server Components, đặt tên file kebab-case.":
    "Use the Next.js App Router, Tailwind CSS and strict TypeScript. Prefer Server Components and kebab-case names.",
  "Dùng React 19 function components + hooks, Vite, TypeScript strict, CSS Modules.":
    "Use React 19 function components + hooks, Vite, strict TypeScript and CSS Modules.",
  "Dùng Python 3.12, FastAPI, Pydantic v2, type hints đầy đủ, async/await.":
    "Use Python 3.12, FastAPI, Pydantic v2, full type hints and async/await.",
  "Dùng Node.js 20, Express, ES modules, xử lý lỗi bằng middleware tập trung.":
    "Use Node.js 20, Express, ES modules and central error handling in middleware.",
  "Dùng Go 1.22, net/http chuẩn, trả lỗi tường minh, không dùng global state.":
    "Use Go 1.22, standard net/http, explicit error returns and no global state.",
  // Git
  "Nội dung commit cho {n} tệp chưa commit": "Commit message for {n} uncommitted files",
  "Chỉ gửi phần đã commit": "Send only what is committed",
  "Commit rồi tạo PR": "Commit, then create PR",
  "Tạo pull request": "Create pull request",
  "GitHub của phiên": "GitHub of this session",
  "Kết nối repo GitHub": "Connect a GitHub repository",
  "Đổi repo GitHub": "Change the GitHub repository",
  "Commit thay đổi": "Commit changes",
  "Push lên GitHub": "Push to GitHub",
  "Pull từ GitHub": "Pull from GitHub",
  "Workspace, git, pull request": "Workspace, git, pull request",
  "Lỗi thao tác tệp": "The file action failed",
  "Thiếu tên tệp.": "The file name is missing.",
  "Mã băm không hợp lệ.": "Invalid file hash.",
  "Tệp đã được sửa ở nơi khác sau khi bạn mở.": "The file was changed elsewhere after you opened it.",
  "Đã có quá nhiều tệp trùng tên này.": "Too many files already have this name.",
  "Lượt không hợp lệ.": "Invalid turn.",
  "Khối code này không ghi tên tệp nên chưa biết ghi vào đâu.":
    "This code block names no file, so there is nowhere to write it.",
};

/** Câu do máy chủ ghép sẵn (có số, tên nhánh ở giữa). */
export const LEV_SOLID_RULES_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Còn (\d+) tệp chưa commit\. Commit trước rồi tạo pull request\.$/,
    (m) => `${m[1]} files are not committed. Commit first, then create the pull request.`],
  [/^Chưa có gì để tạo pull request: chưa có commit nào khác nhánh (.+)\.$/,
    (m) => `Nothing to open a pull request for: no commit differs from ${m[1]}.`],
  [/^Có (\d+) góp ý từ người ngoài repo: bạn tự quyết, Synchro không làm theo$/,
    (m) => `${m[1]} comments from people outside the repository: you decide, Synchro does not act on them`],
  [/^Hỏi bạn: ([\s\S]*)$/, (m) => `Asks you: ${m[1]}`],
];
