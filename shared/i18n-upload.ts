// Bản dịch của tải tệp lớn theo khúc (server/fileproc/staged.ts, bigfile.ts, ui/chunkup.ts). Bổ sung vào i18n-dict.ts.
export const UPLOAD_VI2EN: Record<string, string> = {
  "Cỡ tệp không hợp lệ.": "Invalid file size.",
  "Bạn đang tải lên quá nhiều tệp lớn cùng lúc. Hãy chờ các tệp trước xong rồi thử lại.":
    "You're uploading too many large files at once. Wait for the earlier ones to finish, then try again.",
  "Máy chủ đang nhận nhiều tệp lớn. Hãy thử lại sau ít phút.":
    "The server is receiving many large files. Try again in a few minutes.",
  "Khúc không hợp lệ.": "Invalid part.",
  "Tệp này đã tải lên xong.": "This file has already finished uploading.",
  "Có tệp khác cùng tên và cỡ đang tải lên. Hãy tải tệp này lên lại.":
    "Another file with the same name and size is uploading. Upload this file again.",
  "Gói có quá nhiều tệp. Hãy bỏ bớt rồi tải lên lại.":
    "The package has too many files. Remove some and upload it again.",
  "Tệp chưa tải lên đủ. Hãy thử lại.": "The file hasn't fully uploaded. Try again.",
  "Tệp tải lên không đúng cỡ đã báo. Hãy tải lên lại.":
    "The uploaded file doesn't match its declared size. Upload it again.",
  "Phiên tải lên không còn. Hãy tải tệp lên lại.": "This upload is no longer available. Upload the file again.",
  "Phiên này không phải tệp đính kèm.": "This upload isn't an attachment.",
  "Một phần của tệp tới nơi không nguyên vẹn, đang gửi lại phần đó.":
    "Part of the file arrived damaged and is being sent again.",
  "Không đọc được \"{name}\" trên máy của bạn. Tệp có thể vừa bị sửa hoặc xóa.":
    "Couldn't read \"{name}\" on your computer. The file may have just been changed or deleted.",
  "Máy chủ đọc tệp quá lâu (quá {n} phút). Hãy thử lại.":
    "The server took too long to read the file (over {n} minutes). Try again.",
  "Các tệp của một tin nhắn được tối đa {mb} MB. Hãy gửi \"{name}\" ở tin nhắn sau.":
    "Files in one message can total up to {mb} MB. Send \"{name}\" in your next message.",
  "Các PDF của tin này cộng lại quá nặng để gửi nguyên: model đọc phần chữ của một số tệp.":
    "The PDFs in this message are too heavy together to send whole: the model reads only the text of some of them.",
  "Đang đọc tệp…": "Reading the file…",
  // Tiến độ trên thẻ tệp và ở các biểu mẫu nhận tệp lớn.
  "Chờ lượt tải lên": "Waiting to upload",
  "đang tải lên {n}%": "uploading {n}%",
  "có tệp chưa tải lên được": "a file could not be uploaded",
  "Mất kết nối, sẽ gửi tiếp": "Offline, will resume",
  "Đang tải lên {n}%": "Uploading {n}%",
  "Đang chờ tệp tải lên xong…": "Waiting for the files to finish uploading…",
  "Nặng {n} MB, tối đa {mb} MB": "{n} MB, limit is {mb} MB",
  "Tin này đã đủ {mb} MB": "This message already has {mb} MB",
  "\"{name}\" nặng {n} MB, mỗi tệp được tối đa {mb} MB.": "\"{name}\" is {n} MB. Each file can be up to {mb} MB.",
  "\"{name}\" dài hơn sức chứa của một dự án (2 triệu ký tự). Hãy đính kèm tệp này trong đoạn chat.":
    "\"{name}\" is longer than a project can hold (2 million characters). Attach it in a chat instead.",
  // Đưa tệp vào cây tệp của phiên Levitate.
  "Tải tệp lên": "Upload files",
  "Đang lưu vào phiên…": "Saving to the session…",
  "Đã đưa lên {n} tệp": "{n} files uploaded",
  "Chưa đưa lên được {names}: {why}": "Could not upload {names}: {why}",
  "Tệp quá lớn (tối đa 100 MB).": "The file is too large (100 MB at most).",
  "Không đọc được tệp vừa thả.": "Couldn't read the dropped files.",
  "Tên tệp không hợp lệ.": "Invalid file name.",
  "Đã có quá nhiều tệp trùng tên này.": "Too many files already have this name.",
  "Không có thư mục này trong phiên.": "This folder doesn't exist in the session.",
  "Workspace không nhận được tệp này. Hãy thử lại.": "The workspace couldn't take this file. Try again.",
  "Tệp dài {mb} MB: ở đây chỉ hiện 2 MB đầu và không sửa được. Tệp trong phiên vẫn nguyên vẹn.":
    "This file is {mb} MB: only its first 2 MB are shown here, read-only. The file in the session is complete.",
};

export const UPLOAD_RULES_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^"(.+)" quá lớn để đọc nội dung ngay\. Tệp gốc vẫn được giữ, Synchro mở bằng code khi cần\.$/,
    (m) => `"${m[1]}" is too large to read right away. The original is kept, and Synchro opens it with code when needed.`],
  [/^"(.+)" quá nặng để gửi nguyên tệp: model đọc phần chữ và xem ảnh (\d+) trang đầu\.$/,
    (m) => `"${m[1]}" is too heavy to send whole: the model reads its text and sees the first ${m[2]} pages as images.`],
  [/^"(.+)" rất dài: model đọc phần đầu, mục lục và phần cuối, cần thêm thì mở bản gốc bằng code\.$/,
    (m) => `"${m[1]}" is very long: the model reads the beginning, an outline and the end, and opens the original with `
      + "code when it needs more."],
  [/^Đã hủy tải lên "(.+)"\.$/, (m) => `Upload of "${m[1]}" was cancelled.`],
  [/^Không chép được tệp vào thư mục chạy code: (.*)$/, (m) => `Couldn't copy the files into the code folder: ${m[1]}`],
  [/^\[Tệp đính kèm: (.+) \(không còn trên máy chủ\)\]$/, (m) => `[Attached file: ${m[1]} (no longer on the server)]`],
  [/^\[(.+): tệp của tin này cộng lại quá nặng nên hình không gửi được, chỉ có phần chữ\. Nói rõ với người dùng\.\]$/,
    (m) => `[${m[1]}: the files in this message are too heavy together, so this one was sent without images, text only. `
      + "Say so to the user.]"],
];
