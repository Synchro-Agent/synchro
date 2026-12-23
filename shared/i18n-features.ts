// Bản dịch cho Dự án, Autopilot, Giọng nói, Kho kỹ năng, Cài đặt và Synchro Code (bổ sung vào i18n-dict.ts).
export const FX_VI2EN: Record<string, string> = {
  // Thanh công cụ của đoạn chat: khung Danh sách việc, khung Tệp, menu Tùy chọn.
  "Tệp trong đoạn chat": "Files in this chat", "Tùy chọn đoạn chat": "Chat options",
  "Chưa có việc nào": "No tasks yet",
  "Khi Synchro chia một yêu cầu thành nhiều bước, tiến độ của từng bước hiện ở đây.":
    "When Synchro splits a request into steps, the progress of each step shows here.",
  "Đoạn chat này": "This chat", "Đang chạy nơi khác": "Running elsewhere", "Vừa xong ‹việc›": "Just finished",
  "Đoạn chat ‹nơi chạy›": "Chat", "Đoạn chat chưa có tệp": "No files in this chat",
  "Tệp bạn gửi và tệp Synchro tạo trong đoạn chat này sẽ hiện ở đây.":
    "Files you send and files Synchro creates in this chat show here.",
  "Synchro đã tạo": "Made by Synchro", "Bạn đã gửi": "Sent by you",
  "Đoạn chat này không còn nữa": "This chat no longer exists",
  "Tin này chưa được gửi vì trang đóng khi tệp còn đang tải lên. Hãy đính kèm lại tệp rồi gửi.":
    "This message was not sent because the page closed while a file was still uploading. " +
    "Attach the file again and send.",
  "Trang đóng trước khi câu trả lời kịp bắt đầu. Bấm Thử lại để gửi lại.":
    "The page closed before the reply could start. Press Retry to send it again.",
  "Xác minh email để dùng": "Verify your email to use this",
  "Mở thư Synchro đã gửi tới email của bạn rồi bấm nút xác minh. Chưa thấy thư thì gửi lại.":
    "Open the email Synchro sent you and press the verify button. If you can't find it, resend it.",
  "Tin có ảnh sẽ được gửi ngay khi câu trả lời này xong":
    "Your message has an image, so it will be sent as soon as this reply finishes",
  "Tin dài sẽ được gửi ngay khi câu trả lời này xong":
    "Your message is long, so it will be sent as soon as this reply finishes",
  "Skill bạn chọn cần một lượt riêng: tin được gửi ngay khi câu trả lời này xong":
    "The skill you picked needs its own turn: your message will be sent as soon as this reply finishes",
  "Chưa ghép được tệp vào việc đang làm: tin được gửi ngay khi câu trả lời này xong":
    "The file couldn't be added to the current work: your message will be sent as soon as this reply finishes",
  "Model chưa đọc được": "Not readable by models",
  "Không trích được chữ từ tệp này nên model không đọc được": "No text could be extracted from this file, so models can't read it",
  "Chưa đọc được danh sách file.": "Couldn't read the file list.",
  "Không kiểm tra được workspace. Synchro tự thử lại sau ít giây.": "Couldn't check the workspace. Synchro will try again in a few seconds.",
  "Máy này chưa có giọng đọc cho ngôn ngữ này nên có thể đọc không rõ. Thêm giọng trong cài đặt của máy": "This device has no voice for this language, so it may sound unclear. You can add a voice in your device settings",
  "Gõ để hỏi": "Type to ask",
  "Chưa nghe được bạn. Gõ câu hỏi, Synchro sẽ đọc câu trả lời, hoặc bấm micro để thử lại": "Synchro can't hear you. Type your question and it will read the answer aloud, or press the microphone to try again",
  "Trình duyệt này chưa nghe được giọng nói (Chrome, Edge và Safari nghe được). Gõ câu hỏi, Synchro sẽ đọc câu trả lời": "This browser can't listen to speech (Chrome, Edge and Safari can). Type your question and Synchro will read the answer aloud",
  "Gõ câu hỏi…": "Type your question…",
  "Gõ câu hỏi": "Type your question",
  "Chưa đọc được gói ElevenLabs": "Couldn't read the ElevenLabs plan",
  "Kiểm tra kết nối mạng rồi thử lại.": "Check your connection and try again.",
  "Không có khóa vẫn dùng được: đọc to câu trả lời, nhập và trò chuyện bằng giọng nói trong khung chat đều chạy bằng giọng của trình duyệt. Tạo giọng, nhạc, lồng tiếng thì cần khóa.": "These still work without a key, using your browser's voice: reading answers aloud, and dictating or talking in the chat. Creating voices, music and dubbing need a key.",
  "Nghe bằng giọng của trình duyệt": "Listen with your browser's voice",
  "Dán một đoạn văn để nghe thử": "Paste some text to hear it",
  "Chỉ nghe, không tải về được": "Listen only, no download",
  "Dừng": "Stop",
  "Xóa việc tự động này?": "Delete this automation?",
  "Lượt đang chạy của việc này dừng lại.": "Its current run stops.",
  "Hãy chọn ngày và giờ chạy.": "Choose a date and time to run.",
  "Chưa lên được kế hoạch chi tiết. Hãy kiểm tra lịch chạy trước khi tạo.":
    "Couldn't draft a detailed plan. Check the schedule before you create it.",
  "Đã cho phép nhưng công cụ báo lỗi: {why}": "Allowed, but the tool reported an error: {why}",
  "Bạn đã dừng việc này.": "You stopped this run.",
  "Kết quả cũ trong Autopilot cũng bị xóa.": "Its past results in Autopilot are deleted too.",
  "Chưa tải được danh sách cần duyệt": "Couldn't load your approvals",
  "Chưa tải được danh sách việc tự động": "Couldn't load your automations",
  "Máy chủ phản hồi quá lâu. Thử lại sau ít phút.": "The server took too long to respond. Try again in a few minutes.",
  "Lỗi máy chủ. Vui lòng thử lại.": "Server error. Please try again.",
  "Xóa tệp này?": "Delete this file?",
  "Tệp bị xóa khỏi máy chủ. Đoạn chat vẫn giữ tên tệp nhưng model không đọc được nữa.": "The file is removed from the server. Chats keep its name, but models can no longer read it.",
  "Đã xóa tệp": "File deleted",
  "Chưa tải được danh sách tệp": "Couldn't load your files",
  "Chưa có tệp nào": "No uploaded files yet",
  "Tệp đã tải lên": "Uploaded file",
  "Không tìm thấy tệp này.": "This file wasn't found.",
  "Giọng AI dừng giữa chừng, Synchro đọc nốt bằng giọng của trình duyệt": "The AI voice stopped partway, so Synchro is finishing with your browser's voice",
  "Trình duyệt này chưa nhập được bằng giọng nói. Hãy dùng Chrome, Edge hoặc Safari, hoặc gõ tin nhắn": "This browser can't do voice input yet. Use Chrome, Edge or Safari, or type your message",
  // Phần "làm gì trong lúc chờ" của lời báo hạn mức (limitmsg.ts); câu đầy đủ dịch bằng luật trong RULES_EN (i18n-dict.ts).
  "Trong lúc chờ, model của gói bạn đã kết nối (Claude, ChatGPT, Gemini, Grok) vẫn dùng được vì không tính vào giới hạn này: chọn Tự động hoặc một model của gói, hoặc kết nối gói ở Cài đặt → Providers.": "In the meantime, models from the plans you've connected (Claude, ChatGPT, Gemini, Grok) still work because they don't count toward this limit: choose Auto or one of your plan's models, or connect a plan under Settings → Providers.",
  "Đọc to và trò chuyện giọng nói vẫn dùng được bằng giọng của trình duyệt.": "Read aloud and voice chat still work with your browser's voice.",
  "Trong lúc chờ, nút micro trong ô chat vẫn nhận giọng nói bằng trình duyệt (không tốn credit); tệp âm thanh thì chép lời lại sau khi hạn mức hồi.": "In the meantime, the mic button in the chat box still takes dictation with your browser (no credits used). Transcribe audio files again once the limit resets.",
  "Trong lúc chờ, Đọc to và trò chuyện giọng nói vẫn dùng được bằng giọng của trình duyệt; tính năng này dùng lại được khi hạn mức hồi.": "In the meantime, Read aloud and voice chat still work with your browser's voice. This feature works again once the limit resets.",
  "Trong lúc chờ, minh họa dựng bằng SVG, HTML/CSS hoặc biểu đồ vẫn làm được vì không tính vào hạn mức ảnh.": "In the meantime, illustrations in SVG, HTML/CSS or charts still work because they don't count toward the image limit.",
  "Trong lúc chờ, kết nối gói Claude, ChatGPT, Gemini hoặc Grok của bạn ở Cài đặt → Providers: model của gói không tính vào giới hạn này và Tự động sẽ dùng gói ngay.": "In the meantime, connect your Claude, ChatGPT, Gemini or Grok plan under Settings → Providers: plan models don't count toward this limit, and Auto will use the plan right away.",
  "Trong lúc chờ, chọn một model của gói bạn đã kết nối (Claude, ChatGPT, Gemini, Grok) để làm tiếp vì gói không tính vào giới hạn này, hoặc kết nối gói ở Cài đặt → Providers.": "In the meantime, pick a model from a plan you've connected (Claude, ChatGPT, Gemini, Grok) to keep going, since plans don't count toward this limit, or connect a plan under Settings → Providers.",
  "Trong lúc chờ, chat bằng model của gói bạn đã kết nối (Claude, ChatGPT, Gemini, Grok) vẫn dùng được; việc này chạy lại được khi giới hạn hồi.": "In the meantime, chat with models from the plans you've connected (Claude, ChatGPT, Gemini, Grok) still works. This job can run again once the limit resets.",
  "Giọng AI đã hết hạn mức chung của hôm nay, ngày mai có lại. Đọc to và trò chuyện giọng nói vẫn dùng được bằng giọng của trình duyệt.": "The AI voice has reached today's shared limit and is back tomorrow. Read aloud and voice chat still work with your browser's voice.",
  "Bạn đã dùng hết hạn mức giọng AI của hôm nay, ngày mai có lại. Đọc to và trò chuyện giọng nói vẫn dùng được bằng giọng của trình duyệt.": "You've used today's AI voice limit, and it's back tomorrow. Read aloud and voice chat still work with your browser's voice.",
  "Thư viện này chưa cài được từ nguồn của nó. Quản trị viên thử lại được ở Skill Hub.": "This library couldn't be installed from its source. An administrator can retry it in Skill Hub.",
  "Không hỏi được máy chủ Synchro. Thử lại sau ít phút.": "Couldn't reach the Synchro server. Try again in a few minutes.",
  "Trình duyệt đang mất mạng. Có mạng lại thì bấm Kết nối lại.": "Your browser is offline. Press Reconnect once you're back online.",
  "Workspace chưa dùng được.": "The workspace isn't available.",
  "Workspace đang tắt. Bấm Kết nối lại để bật.": "The workspace is off. Press Reconnect to start it.",
  "Workspace vẫn chạy nhưng terminal chưa nối được. Bấm Kết nối lại, nếu vẫn lỗi thì báo quản trị viên.": "The workspace is running but the terminal couldn't connect. Press Reconnect, and tell your administrator if it keeps failing.",
  // Bộ não (brainui.tsx): gọi qua tr / tf; bản tiếng Anh lấy đúng chữ đang hiện
  // Chữ ngắn của Bộ não dịch theo ngữ cảnh (trc, khóa "chữ ‹ngữ cảnh›"): khóa trần một hai từ sẽ bị bộ dịch trang áp cho mọi nút chữ trùng mặt chữ ở chỗ khác.
  // Cài đặt đồ thị
  "Vừa khung ‹đồ thị›": "Fit to view",
  "Lọc ‹đồ thị›": "Filters",
  "Độ sâu ‹đồ thị›": "Depth",
  "Nhóm ‹đồ thị›": "Groups",
  "Hiển thị ‹đồ thị›": "Display",
  "Mũi tên ‹đồ thị›": "Arrows",
  "Cỡ nút ‹đồ thị›": "Node size",
  "Lực ‹đồ thị›": "Forces",
  "Hút tâm ‹đồ thị›": "Center force",
  "Đẩy nhau ‹đồ thị›": "Repel force",
  // Một ghi chú: thuộc tính, đường dẫn, khung bên phải
  "Loại ‹ghi chú›": "Type",
  "Thuộc ‹ghi chú›": "Up",
  "Tên khác ‹ghi chú›": "Aliases",
  "Tin nhắn ‹ghi chú›": "Messages",
  "Đường dẫn ‹ghi chú›": "Breadcrumb",
  "Thuộc tính ‹ghi chú›": "Properties",
  "Đề mục ‹ghi chú›": "Outline",
  "Gần nghĩa ‹ghi chú›": "Related",
  // Loại của một ghi chú (số ít)
  "Trung tâm ‹loại ghi chú›": "Hub",
  "Về bạn ‹loại ghi chú›": "About you",
  "Bán cầu ‹loại ghi chú›": "Hemisphere",
  "Đoạn chat ‹loại ghi chú›": "Chat",
  "Chủ đề ‹loại ghi chú›": "Topic",
  "Tên riêng ‹loại ghi chú›": "Entity",
  "Bản đồ ‹loại ghi chú›": "Map",
  "Mục lục ‹loại ghi chú›": "Index",
  "Hoạt động ‹loại ghi chú›": "Activity",
  "Ghi chú của bạn ‹loại ghi chú›": "Your note",
  "Nhật ký ‹loại ghi chú›": "Daily note",
  "Quy tắc hàng đầu ‹loại ghi chú›": "Top rule",
  "Chưa có ghi chú ‹loại ghi chú›": "Not created yet",
  "Thẻ ‹loại ghi chú›": "Tag",
  // Nhóm ghi chú (số nhiều): danh sách bên trái, thẻ của trang Bảng
  "Bản đồ ‹nhóm ghi chú›": "Maps",
  "Chủ đề ‹nhóm ghi chú›": "Topics",
  "Tên riêng ‹nhóm ghi chú›": "Entities",
  "Đoạn chat ‹nhóm ghi chú›": "Chats",
  "Ghi chú của bạn ‹nhóm ghi chú›": "Your notes",
  "Nhật ký ‹nhóm ghi chú›": "Daily notes",
  // Các trang của Bộ não, cột bảng, lịch sử, tìm
  "Đồ thị ‹trang bộ não›": "Graph",
  "Ghi chú ‹trang bộ não›": "Note",
  "Bảng ‹trang bộ não›": "Tables",
  "Hoạt động ‹trang bộ não›": "Activity",
  "Quan trọng ‹cột bảng›": "Importance",
  "Việc dở ‹cột bảng›": "Open",
  "Liên kết ‹cột bảng›": "Links",
  "Tóm lược ‹cột bảng›": "Summary",
  "Lùi ‹lịch sử ghi chú›": "Back",
  "Tiến ‹lịch sử ghi chú›": "Forward",
  "Vừa mở ‹tìm ghi chú›": "Recently opened",
  "Học lại ‹bộ não›": "Learn again",
  // Gói hết phiên đăng nhập: dải nhắc ở trang Bộ não và thông báo trong Autopilot (server/brain.ts)
  "Tạm dừng học": "Learning paused",
  "Phiên đăng nhập gói {name} đã hết hiệu lực nên bộ não tạm dừng học và sẽ học tiếp khi bạn đăng nhập lại.":
    "Your {name} sign-in has expired, so the Brain paused learning. It resumes when you sign in again.",
  "Phiên đăng nhập gói {name} đã hết hiệu lực. Bộ não đang học bằng gói khác của bạn.":
    "Your {name} sign-in has expired. The Brain is learning with another of your plans.",
  "Bộ não cần bạn đăng nhập lại gói Claude": "The Brain needs you to sign in to Claude again",
  "Bộ não cần bạn đăng nhập lại gói ChatGPT": "The Brain needs you to sign in to ChatGPT again",
  "Bộ não cần bạn đăng nhập lại gói Gemini": "The Brain needs you to sign in to Gemini again",
  "Bộ não cần bạn đăng nhập lại gói Grok": "The Brain needs you to sign in to Grok again",
  ["Phiên đăng nhập của gói này không còn hiệu lực nên bộ não tạm ngừng dùng gói. Đoạn chat chưa học vẫn được giữ và "
    + "Synchro tự học tiếp ngay sau khi bạn đăng nhập lại ở Cài đặt → Providers."]:
    "This plan's sign-in is no longer valid, so the Brain stopped using it for now. Chats it hasn't learned yet "
      + "are kept, and Synchro resumes learning as soon as you sign in again in Settings → Providers.",
  "Lỗi: Lần duyệt trước bị ngắt giữa chừng nên có thể chưa làm xong. Hãy kiểm tra rồi duyệt lại.":
    "Error: The previous approval was interrupted and may not have finished. Check, then approve again.",
  // Biểu tượng từng việc ở trang Hoạt động
  "Học ‹hoạt động bộ não›": "Learned",
  "Biên soạn ‹hoạt động bộ não›": "Compiled",
  "Gộp ‹hoạt động bộ não›": "Merged",
  "Nối ‹hoạt động bộ não›": "Linked",
  "Bản đồ ‹hoạt động bộ não›": "Maps",
  "Chân dung ‹hoạt động bộ não›": "Portrait",
  "Hướng dẫn ‹hoạt động bộ não›": "Instructions",
  "Tổng hợp ‹hoạt động bộ não›": "Synthesized",
  // Số đếm ở chân danh sách và Cài đặt → Bộ não ("12 liên kết")
  "liên kết ‹số đếm bộ não›": "links",
  "chủ đề ‹số đếm bộ não›": "topics",
  "tên riêng ‹số đếm bộ não›": "entities",
  "đang học ‹số đếm bộ não›": "learning",
  "Phóng to đồ thị": "Zoom in",
  "Thu nhỏ đồ thị": "Zoom out",
  "Cài đặt đồ thị": "Graph settings",
  "Đồ thị cục bộ": "Local graph",
  "Đồ thị ‹khung đồ thị›": "Graph",
  "Tìm ghi chú… (tag:, loai:, file:)": "Search notes… (tag:, kind:, file:)",
  "Liên kết đến": "Incoming links",
  "Liên kết đi": "Outgoing links",
  "Liên kết giữa lân cận": "Neighbor links",
  "Ghi chú lẻ": "Orphans",
  "Chỉ ghi chú đã có": "Existing notes only",
  "Màu nhóm ‹nhóm màu đồ thị›": "Group color",
  "tag:thẻ, loai:chu-de, chữ…": "tag:x, kind:topic, text…",
  "Xóa nhóm ‹nhóm màu đồ thị›": "Delete group",
  "Nhóm mới ‹nhóm màu đồ thị›": "New group",
  "Ngưỡng mờ chữ": "Text fade threshold",
  "Độ dày liên kết": "Link thickness",
  "Tua lại quá trình hình thành": "Animate",
  "Lực liên kết": "Link force",
  "Độ dài liên kết": "Link distance",
  "Đánh dấu chưa xong": "Mark as not done",
  "Đánh dấu đã xong": "Mark as done",
  "Đã đánh dấu xong": "Marked as done",
  "Đã đánh dấu chưa xong": "Marked as not done",
  "Đã lưu thuộc tính": "Properties saved",
  "Đã lưu ghi chú": "Note saved",
  "Xóa “{title}”?": "Delete “{title}”?",
  "Các liên kết tới nó sẽ thành ghi chú chưa có. Synchro có thể viết lại trang này khi học thêm.": "Links to it will point to a note that doesn't exist. Synchro may write this page again as it learns.",
  "Đã xóa ghi chú": "Note deleted",
  "Tạo ghi chú": "Create note",
  "Ghim lên đầu": "Pin to top",
  "Thêm thao tác": "More actions",
  "Sửa tên khác và thẻ": "Edit aliases and tags",
  "Xóa ghi chú": "Delete note",
  "Tên khác (cách nhau bằng dấu phẩy)": "Aliases (comma-separated)",
  "ví dụ: An ninh mạng, ATTT": "e.g. Infosec, Security",
  "Synchro đặt quy tắc này lên đầu lời nhắc của mọi model, ở mọi nơi bạn trò chuyện: chat, Synchro Code, Autopilot và giọng nói. Quy tắc luôn được ghim và không bị xóa, kể cả khi xóa bộ não.":
    "Synchro puts this rule at the very top of every model's prompt, everywhere you talk to it: chat, Synchro Code, Autopilot automations and voice. It stays pinned and is never deleted, even when you clear the brain.",
  "Ghi chú này chưa có: các ghi chú khác đang trỏ tới nó. Synchro sẽ viết trang này khi biết thêm về nó, hoặc bạn tự tạo.": "This note doesn't exist yet, but other notes link to it. Synchro writes it once it learns more, or you can create it.",
  "Tên ghi chú": "Note title",
  "Viết bằng Markdown. Gõ [[Tên ghi chú]] để nối tới ghi chú khác, #thẻ để gắn thẻ.": "Write in Markdown. Type [[Note name]] to link another note, #tag to tag it.",
  "Synchro tự viết phần còn lại của trang này từ các đoạn chat; phần bạn viết nằm ở mục “Ghi chú của bạn”.": "Synchro writes the rest of this page from your chats; what you write goes under “Your note”.",
  "Để trống thì Synchro dùng lại bản mặc định.": "Leave it empty to go back to the default rule.",
  "Cài đặt đồ thị cục bộ": "Local graph settings",
  "Liên kết đến đây": "Backlinks",
  "Chưa có ghi chú nào trỏ tới đây.": "No notes link here yet.",
  "Chưa có ghi chú": "Not created yet",
  "Ghi chú này chưa nối tới đâu.": "This note doesn't link anywhere yet.",
  "Nhắc tới (chưa nối)": "Unlinked mentions",
  "Synchro tự nối dần các chỗ nhắc tên trong trang nó viết; chỗ nhắc trong ghi chú riêng của bạn giữ nguyên.": "Synchro links mentions in the pages it writes on its own; mentions in your own notes stay as you wrote them.",
  "Xem cả bộ não theo hàng và cột: việc còn dang dở, đoạn chat, chủ đề, tên riêng. Bấm tiêu đề cột để sắp xếp.": "The whole brain as rows and columns: open tasks, chats, topics, entities. Click a column title to sort.",
  "Việc dang dở": "Open tasks",
  "Hiện cả việc đã xong": "Show done",
  "Không còn việc nào dang dở. Việc còn dở dang trong các đoạn chat sẽ tự hiện ở đây.": "Nothing open. Unfinished tasks from your chats show up here automatically.",
  "Điều đã biết": "Facts",
  "Những gì bộ não tự học và tự sắp xếp, mới nhất trước. Bạn không cần làm gì: Synchro tự chạy sau mỗi đoạn chat và định kỳ.": "What the brain learned and organized on its own, newest first. Nothing to do on your side: Synchro runs after every chat and on a schedule.",
  "Bộ não chưa học gì. Sau mỗi đoạn chat, Synchro tự học và ghi lại ở đây.": "Nothing learned yet. After each chat, Synchro learns on its own and logs it here.",
  "Các liên kết tới chúng sẽ thành ghi chú chưa có. Synchro có thể viết lại các trang này khi học thêm.": "Links to them become missing notes. Synchro may write these pages again as it learns.",
  "Chưa học đoạn chat nào": "Nothing learned yet",
  "Synchro tự học sau mỗi đoạn chat.": "Synchro learns after every chat.",
  "Danh sách ghi chú": "Notes list",
  "Lùi (⌘[) ‹lịch sử ghi chú›": "Back (⌘[)",
  "Tiến (⌘]) ‹lịch sử ghi chú›": "Forward (⌘])",
  "Chế độ xem": "Views",
  "Tìm trong bộ não": "Search the brain",
  "Xóa ô tìm": "Clear search",
  "Đang tìm… ‹tìm ghi chú›": "Searching…",
  "Không có ghi chú nào khớp.": "No matching notes.",
  "Gõ để tìm ghi chú, chủ đề, đoạn chat…": "Type to find notes, topics, chats…",
  "Lọc được: tag:thẻ · loai:chu-de / ten-rieng / ban-do / doan-chat · task-todo: · \"cụm từ\" · -loại trừ": "Filters: tag:x · kind:topic / entity / map / chat · task-todo: · \"phrase\" · -exclude",
  "Lỗi gần nhất: {learnError}": "Last error: {learnError}",
  "Đang học… ‹bộ não›": "Learning…",
  "Liên kết của ghi chú": "Note links",
  "Hiện liên kết của ghi chú": "Show note links",
  "Ẩn liên kết của ghi chú": "Hide note links",
  "Khám phá bộ não": "Explore the brain",
  "Ghi chú mới": "New note",
  "Bộ não tự lớn lên sau mỗi đoạn chat: chủ đề, tên riêng và chân dung của bạn sẽ hiện ở đây.": "The brain grows after every chat: your topics, entities and portrait show up here.",
  "Synchro sẽ tự cập nhật hướng dẫn từ các đoạn chat": "Synchro will update your instructions from your chats",
  "Đã tắt tự cập nhật hướng dẫn": "Automatic instruction updates are off",
  "Xóa toàn bộ bộ não?": "Delete the whole brain?",
  "Synchro quên sạch mọi điều về bạn: ghi chú, liên kết, chủ đề, hoạt động, ký ức dài hạn, bộ nhớ dự án, phần tự giới thiệu và hướng dẫn (cả lịch sử), tên gọi. Chỉ giữ Quy tắc hàng đầu và những gì có lúc tạo tài khoản (họ tên, lĩnh vực). Các đoạn chat vẫn còn.": "Synchro forgets everything about you: notes, links, topics, activity, long-term memories, project memory, your introduction and instructions (with their history), nickname. Only the Top rule and what you gave when signing up (name, field) stay. Your chats are kept.",
  "Đã xóa bộ não": "Brain deleted",
  "Sau mỗi đoạn chat, Synchro tự rút ra phần tinh túy và nối nó vào bộ não chung: trang chủ đề, tên riêng, chân dung của bạn, các đoạn chat liên quan. Định kỳ nó tự gộp điều trùng, tự nối liên kết, xếp chủ đề vào bản đồ và tự cập nhật Hướng dẫn cho Synchro. Claude, ChatGPT, Gemini, Grok và DeepSeek là các bán cầu dùng chung bộ não này. Bộ não lưu trên máy chủ của bạn.": "After every chat, Synchro distills what matters and links it into one shared brain: topic pages, named things, your portrait, related chats. It regularly merges duplicates, links mentions, sorts topics into maps and updates your Instructions for Synchro on its own. Claude, ChatGPT, Gemini, Grok and DeepSeek are hemispheres of the same brain. It's stored on your server.",
  "đoạn chat đã học": "chats learned",
  "Mở bộ não": "Open the brain",
  "Tải bộ não về (.zip Markdown)": "Download the brain (.zip Markdown)",
  "Xóa bộ não": "Delete the brain",
  "Tự cập nhật Hướng dẫn cho Synchro": "Update Instructions for Synchro automatically",
  "Từ những gì bộ não biết về bạn (thói quen, chuyên ngành, cách bạn muốn được trả lời), Synchro tự viết lại phần hướng dẫn ở Cài đặt → Tài khoản. Bản bạn tự viết luôn được giữ ý; các bản cũ nằm trong lịch sử để quay lại.": "From what the brain knows about you (habits, fields, how you like answers), Synchro rewrites your instructions in Settings → Account. What you wrote yourself is always kept; older versions stay in the history.",
  "Cập nhật {date}": "Updated {date}",
  "Chưa học được {n} đoạn chat": "Couldn't learn {n} chat|Couldn't learn {n} chats",
  "Về bạn ‹lối vào bộ não›": "About you",
  "Mục lục ‹lối vào bộ não›": "Index",
  "Hoạt động bộ não": "Brain activity",
  "Bản đồ · {name}": "Map · {name}",
  "Đồ thị bộ não: {notes} ghi chú, {links} liên kết": "Brain graph: {notes} notes, {links} links",
  "{n} đoạn chat": "{n} chat|{n} chats",
  "Xóa {n} ghi chú?": "Delete {n} note?|Delete {n} notes?",
  "Đã xóa {n} ghi chú": "Deleted {n} note|Deleted {n} notes",
  "Đang học {n} đoạn chat": "Learning {n} chat|Learning {n} chats",
  "Đã học lúc {time}": "Learned at {time}",
  "Lần học gần nhất: {time}, {date}. Synchro tự học sau mỗi đoạn chat.": "Last learned {time}, {date}. Synchro learns after every chat.",
  "{n} kết quả": "{n} result|{n} results",
  // Vòng thiết kế theo mẫu tham chiếu (server/chat/prompt.ts designOf, server/chat/tools.ts designGate): dòng nhật ký
  // làm việc; phần sau " · " là tên mẫu, tên model hay con số, giữ nguyên.
  "Tham khảo mẫu": "References",
  "So với mẫu tham chiếu (vòng 1/2)": "Comparing with the references (round 1/2)",
  "So với mẫu tham chiếu (vòng 2/2)": "Comparing with the references (round 2/2)",
  "So với mẫu tham chiếu (vòng 1/1)": "Comparing with the references (round 1/1)",
  "Người chấm thiết kế": "Design reviewer",
  "Chênh lệch còn lại": "Remaining differences",
  "Cần nội dung SVG (tối đa 2 MB).": "SVG content is required (2 MB at most).",
  "Chưa đổi được chữ logo thành nét trên máy chủ này.": "This server could not convert the logo text to outlines.",
};
export const FX_EN2VI: Record<string, string> = {
  "Retry": "Thử lại",
  "Matching settings": "Cài đặt khớp",
  "AI voice credit per day": "Credit giọng AI mỗi ngày",
  "The ElevenLabs key is shared, so these caps stop one account from using all of it. Past a cap, people get the browser's voice until the next day (UTC). Used today:": "Khóa ElevenLabs dùng chung nên các mức này ngăn một tài khoản dùng hết. Quá mức, người dùng nghe giọng của trình duyệt tới ngày hôm sau (giờ UTC). Đã dùng hôm nay:",
  "Verified account": "Tài khoản đã xác minh",
  "Credit each account with a verified email can use.": "Credit mỗi tài khoản đã xác minh email được dùng.",
  "Unverified account": "Tài khoản chưa xác minh",
  "Credit each account without a verified email can use.": "Credit mỗi tài khoản chưa xác minh email được dùng.",
  "Whole server": "Toàn máy chủ",
  "Leave empty to use one fifth of the plan's credit.": "Để trống thì dùng một phần năm credit của gói.",
  "AI voice credit saved": "Đã lưu credit giọng AI",
  "AI voice credit is close to today's limit": "Credit giọng AI sắp hết mức của hôm nay",
  "Changed AI voice credit limits": "Đổi hạn mức credit giọng AI",
  "Retry failed libraries": "Thử lại các thư viện lỗi",
  "Synchro reads each library's license when installing. A closed license is not installed, and open libraries are offered instead. A library that states no license is installed and marked as unknown on its page, so check it before commercial use.": "Synchro đọc giấy phép của từng thư viện lúc cài. Thư viện giấy phép đóng không được cài và Synchro gợi ý thư viện mở thay thế. Thư viện không ghi giấy phép vẫn được cài và ghi là chưa rõ giấy phép ở trang của nó, nên hãy kiểm tra trước khi dùng cho việc thương mại.",
  "Unavailable": "Không cài được",
  "Could not install from its source.": "Không cài được từ nguồn của nó.",
  "Not available right now: it could not be installed from its source.": "Hiện chưa dùng được: không cài được từ nguồn của nó.",
  "Similar open libraries:": "Thư viện mở tương tự:",
  "Set limits for later": "Đặt sẵn hạn mức cho sau này",
  "Synchro runs on your own AI account. ChatGPT, Gemini and Grok work on a free plan; Claude needs Pro or Max. You connect it after signing up.": "Synchro chạy bằng tài khoản AI của chính bạn. ChatGPT, Gemini và Grok dùng được gói miễn phí; Claude cần gói Pro hoặc Max. Bạn kết nối sau khi đăng ký.",
  "See other libraries in": "Xem thư viện khác trong mục",
  "Could not install": "Không cài được",
  "Connect Claude, ChatGPT, Gemini and Grok with your own plan. No shared API key is linked right now, so each person signs in with their own plan.": "Kết nối Claude, ChatGPT, Gemini và Grok bằng gói của chính bạn. Hiện chưa liên kết khóa API dùng chung, nên mỗi người đăng nhập bằng gói của mình.",
  "The model picker keeps one group per provider and shows your plan's models while you are signed in.": "Bộ chọn model có một nhóm cho mỗi hãng và hiện model của gói khi bạn đã đăng nhập.",
  "Synchro shows when the plan resets. Until then you can keep going with another provider's plan if you signed in to one.": "Synchro cho biết khi nào gói hồi lại. Trong lúc chờ, bạn dùng tiếp bằng gói của hãng khác nếu đã đăng nhập.",
  "These limits cover models reached through a shared API key, where usage is the real API cost of each call. Models a person signs in to with their own plan follow that plan's limits instead.": "Các hạn mức này áp dụng cho model chạy qua khóa API dùng chung, tính theo chi phí API thật của mỗi lần gọi. Model mà mỗi người đăng nhập bằng gói riêng thì theo hạn mức của gói đó.",
  "No shared API key is linked, so these limits have no effect right now. Everyone uses their own AI plan, and that plan's limits apply.": "Chưa liên kết khóa API dùng chung nên các hạn mức này hiện chưa có tác dụng. Mọi người dùng gói AI của chính mình và theo hạn mức của gói đó.",
};
// Synchro Code: lượt chạy nền, workspace không dùng được.
Object.assign(FX_VI2EN, {
  "Chưa làm gì trong repo của bạn.": "Nothing was changed in your repo.",
  "Trả lời không cần workspace": "Answer without workspace",
  "Trả lời không có workspace: chưa sửa tệp nào của bạn.": "Answered without a workspace: none of your files were changed.",
  "Không kiểm tra được workspace.": "Couldn't check the workspace.",
  "Workspace chưa sẵn sàng.": "The workspace isn't ready yet.",
  "Không kết nối được workspace.": "Couldn't connect to the workspace.",
  "Máy chủ vừa khởi động lại hoặc mất kết nối quá lâu nên không theo dõi tiếp được lượt này. Phần đã làm vẫn còn trong workspace.": "The server restarted or the connection was down too long, so this turn can't be followed any more. Work already done is still in the workspace.",
  "Phiên này đang có một lượt chạy.": "This session already has a turn running.",
  "Không có ai duyệt sau 30 phút nên lượt này đã dừng.": "Nobody approved within 30 minutes, so this turn stopped.",
  "Phiên này đang chạy ở tab hoặc thiết bị khác. Tin của bạn sẽ tự gửi khi lượt đó xong.": "This session is running in another tab or device. Your message will send by itself when that turn finishes.",
  "Chưa tải được ảnh. Có thể do mạng hoặc máy chủ đang khởi động lại.": "The image hasn't loaded yet. The connection may be down or the server may be restarting.",
});
Object.assign(FX_EN2VI, {
  "ChatGPT account, free or paid": "Tài khoản ChatGPT, miễn phí hay trả phí đều được",
  "Google account, free or paid": "Tài khoản Google, miễn phí hay trả phí đều được",
  "Grok account, free or paid": "Tài khoản Grok, miễn phí hay trả phí đều được",
  "Creates images in chat. Tested on ChatGPT Plus; the Free plan has no image tool.": "Tạo ảnh ngay trong khung chat. Đã thử trên ChatGPT Plus; gói Free không có công cụ tạo ảnh.",
  "Creates images in chat when you ask for a photo, illustration, logo or poster. Tested on a free account.": "Tạo ảnh ngay trong khung chat khi bạn xin ảnh chụp, hình minh họa, logo hay poster. Đã thử trên tài khoản miễn phí.",
  "Creates images in chat. Tested on Grok Pro; limits depend on your xAI account.": "Tạo ảnh ngay trong khung chat. Đã thử trên Grok Pro; hạn mức tùy tài khoản xAI của bạn.",
  "Sign in to Grok, then confirm the code below.": "Đăng nhập Grok, rồi xác nhận mã bên dưới.",
  "Sign in with your Google account, then copy the code the page shows you.": "Đăng nhập bằng tài khoản Google, rồi chép mã trang đó hiện ra.",
  "Sign in or create an account": "Đăng nhập hoặc đăng ký",
  "Have an account? Enter your password. New here? Create one below.": "Đã có tài khoản? Nhập mật khẩu. Mới dùng? Tạo tài khoản bên dưới.",
  "Create an account": "Tạo tài khoản",
});
Object.assign(FX_VI2EN, {
  "Cách đăng nhập này chưa được cấu hình trên máy chủ.": "This sign-in method isn't set up on the server yet.",
});
// Đặt lại mật khẩu, xác minh email: lỗi mạng khác với đường dẫn hết hạn.
Object.assign(FX_VI2EN, {
  "Chưa kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.": "Couldn't reach the server. Check your connection and try again.",
  "Chưa kiểm tra được đường dẫn": "Couldn't check the link yet",
  "Đường dẫn của bạn vẫn còn nguyên.": "Your link is still fine.",
  "Email này đã được xác minh": "This email is already verified",
  "Bạn không cần làm gì thêm. Tài khoản của bạn đã dùng được đủ tính năng.": "Nothing more to do. Your account can use every feature.",
  "Hãy viết cho": "Write to",
  "Nếu tài khoản do tổ chức của bạn cấp, hãy nhờ quản trị viên tạo đường dẫn đặt lại.": "If your organization gave you this account, ask your administrator for a reset link.",
});
Object.assign(FX_EN2VI, {
  "Please confirm your email.": "Hãy xác minh email của bạn.",
  "No new email was sent: you already asked for several links this hour. Use the newest email, or try again in an hour.": "Chưa gửi thêm thư: trong giờ này bạn đã yêu cầu vài lần. Hãy dùng thư mới nhất, hoặc thử lại sau một giờ.",
});
Object.assign(FX_VI2EN, {
  "Giọng này chưa được gán cho tài khoản của bạn. Hãy chọn giọng khác, hoặc nhờ quản trị viên gán lại nếu đây là giọng bạn đã tạo.": "This voice isn't assigned to your account. Choose another voice, or ask an administrator to reassign it if you created it.",
  "Chỉ quản trị viên mới gán được chủ của giọng.": "Only an administrator can assign a voice's owner.",
  "Thiếu giọng hoặc người được gán.": "Choose a voice and who to assign it to.",
  "Giọng này đang chờ xóa cùng tài khoản đã xóa.": "This voice is waiting to be deleted along with a deleted account.",
  "Không tìm thấy tài khoản có email này.": "No account has this email.",
  "Email của chủ giọng này. Nhập shared nếu mọi thành viên được dùng.": "Email of this voice's owner. Enter shared to let every member use it.",
  "Đã gán chủ giọng": "Voice owner assigned",
  "Gán chủ": "Assign owner",
  "Chưa có chủ": "No owner",
  "Dùng chung": "Shared",
  "Không còn chủ": "Owner gone",
  "Chủ giọng": "Voice owner",
  "Bạn chỉ xóa được giọng do chính mình tạo.": "You can only delete voices you created.",
  "Mỗi tài khoản giữ tối đa 3 giọng riêng. Hãy xóa bớt một giọng rồi tạo lại.": "Each account can keep up to 3 private voices. Delete one, then try again.",
});
// Khóa và bản dịch phải là chuỗi nguyên (tests/api/i18n-keys.test.mjs đọc từ điển bằng cây cú pháp, bỏ qua chuỗi
// ghép bằng +), nên câu dài nằm trên một dòng.
Object.assign(FX_VI2EN, {
  "Synchro tự ghi nhớ thông tin bền vững từ các đoạn chat trong dự án này. Bạn có thể xóa bất kỳ mục nào; đoạn chat ẩn danh không được ghi nhớ.":
    "Synchro remembers lasting details from chats in this project. You can delete any item; incognito chats are never remembered.",
});
Object.assign(FX_VI2EN, {
  "Phiên Code": "Code sessions", "Đã lưu trữ": "Archived", "Sắp ra mắt": "Coming soon", "Sắp có trên": "Coming to",
  "macOS: sắp có": "macOS: coming soon", "Windows: sắp có": "Windows: coming soon",
  "Chưa có bản tải về; hiện bạn dùng Synchro ngay trên trình duyệt. Khi ra mắt, ứng dụng luôn sẵn sàng khi bạn cần: mở Synchro bằng một phím tắt từ bất kỳ đâu, kéo tệp trên máy vào cuộc trò chuyện, không phải chuyển qua lại giữa các tab.": "There's nothing to download yet; use Synchro in your browser for now. Once it's out, the app is always ready: open Synchro with a shortcut from anywhere, drag files from your computer into a chat, and skip the tab switching.",
});
Object.assign(FX_VI2EN, { "Chưa tải được danh sách.": "Couldn't load the list." });
Object.assign(FX_VI2EN, {
  "Xác nhận email mới": "Confirm your new email", "Đổi sang email này": "Switch to this email", "Đã đổi email": "Email changed",
  "Tài khoản của bạn sẽ dùng": "Your account will use", "để đăng nhập và nhận thư. Mọi thiết bị sẽ được đăng xuất.": "to sign in and receive email. Every device will be signed out.",
  "Hãy đăng nhập lại bằng email mới.": "Sign in again with your new email.",
  "Đường dẫn đổi email không hợp lệ hoặc đã hết hạn. Hãy yêu cầu lại trong Cài đặt.": "This email change link is invalid or has expired. Request a new one in Settings.",
  "Email của quản trị viên được đặt trong cấu hình máy chủ.": "An administrator's email is set in the server configuration.",
  "Tài khoản này chưa có mật khẩu. Hãy đặt mật khẩu trước rồi đổi email.": "This account has no password yet. Set one, then change your email.",
  "Đây đã là email của tài khoản.": "This is already your account's email.", "Email này đã có tài khoản.": "This email already has an account.",
});
Object.assign(FX_EN2VI, {
  "Change email": "Đổi email", "New email": "Email mới", "Send link": "Gửi đường dẫn", "Email changed": "Đã đổi email",
  "If that address can be used, we sent it a confirmation link. Your email stays": "Nếu địa chỉ đó dùng được, Synchro đã gửi đường dẫn xác nhận tới đó. Email của bạn vẫn là",
  "until you press the link. It works for 24 hours.": "cho tới khi bạn bấm đường dẫn. Đường dẫn có hiệu lực 24 giờ.",
});
Object.assign(FX_VI2EN, { "Bỏ khỏi mục này": "Remove from this section", "Thêm vào mục này": "Add to this section", "Có trong thư viện đã cài, chưa ở mục này": "In your installed libraries, not in this section" });
Object.assign(FX_VI2EN, {
  "Tài khoản này đã gắn với một tài khoản Synchro khác.": "That account is already linked to another Synchro account.",
  "Đây là cách đăng nhập duy nhất của tài khoản. Hãy đặt mật khẩu hoặc thêm cách khác trước.": "This is your account's only sign-in method. Set a password or add another method first.",
  "Tài khoản chưa gắn với cách đăng nhập này.": "This sign-in method isn't linked to your account.",
});
Object.assign(FX_EN2VI, {
  "Sign-in methods": "Cách đăng nhập", "Connect": "Kết nối", 
  "Add another way to sign in, even with a different email address.": "Thêm cách đăng nhập khác, kể cả khi email khác.",
  "Sign-in method added": "Đã thêm cách đăng nhập", "That account is already linked to another Synchro account": "Tài khoản đó đã gắn với một tài khoản Synchro khác", "Couldn't add the sign-in method": "Chưa thêm được cách đăng nhập",
});
Object.assign(FX_VI2EN, {
  ". Tài khoản đăng nhập bằng Google, GitHub hoặc Apple có thể đăng nhập bằng các nút đó mà không cần mật khẩu. Vẫn không có thư sau 10 phút?": "Accounts that sign in with Google, GitHub or Apple can use those buttons without a password. Still no email after 10 minutes?",
  "Bạn cần đăng nhập trước khi thêm cách đăng nhập.": "Sign in before adding a sign-in method.",
  "Thiếu cách đăng nhập.": "No sign-in method was given.",
  "Hoàn tác": "Undo",
});
Object.assign(FX_EN2VI, { "Change": "Đổi" });
// Hội đồng phản biện: lỗi Synchro tự đo trên bộ slide (app/api/critic/route.ts deckFindings).
Object.assign(FX_VI2EN, {
  "Slide {n} tràn khung khi trình chiếu": "Slide {n} overflows its frame when presented",
  "Đo thật ở {vw}×{vh}: slide {n} cao {h}px, thừa {over}px so với khung, phần dưới bị cắt khi trình chiếu. Rút chữ, giảm khoảng trống hoặc tách thành hai slide.": "Measured at {vw}×{vh}: slide {n} is {h}px tall, {over}px taller than the frame, so its bottom is cut off when presented. Shorten the text, reduce the spacing, or split it into two slides.",
  "Đo thật ở {vw}×{vh}: slide {n} rộng {w}px, thừa {over}px so với khung, phần bên phải bị cắt khi trình chiếu. Rút chữ hoặc chia lại cột.": "Measured at {vw}×{vh}: slide {n} is {w}px wide, {over}px wider than the frame, so its right side is cut off when presented. Shorten the text or rearrange the columns.",
  "Đánh số slide không nhất quán": "Inconsistent slide numbering",
  // Mức của ghi chú phản biện (shared/critic.ts SEV_LABEL, ui/criticui.tsx): giao diện tiếng Anh từng hiện "Nên sửa".
  "Nghiêm trọng ‹mức phản biện›": "Critical",
  "Nên sửa ‹mức phản biện›": "Should fix",
  "Gợi ý ‹mức phản biện›": "Suggestion",
  "Số trang không theo thứ tự slide ở slide {slides}.": "Page numbers don't follow the slide order on slide {slides}.",
  "Tổng số trang ghi trên các slide không đồng nhất (slide {slides}).": "The total page count differs between slides (slide {slides}).",
  "Chân trang ghi tổng {of} trang nhưng bộ slide có {total} slide.": "The footer says {of} pages, but the deck has {total} slides.",
  "Nhãn mục nhảy cóc hoặc đi lùi ở slide {slides} (theo thứ tự phải là {want}).": "Section labels skip a number or go backwards on slide {slides} (in order they should read {want}).",
  "Nhãn mục ({brows}) đã vượt lên trước số trang ({pages}) trên slide {slides}: đánh số lại cho cùng một dãy.": "Section labels ({brows}) run ahead of the page numbers ({pages}) on slide {slides}: renumber them as one sequence.",
  "{count} slide tràn khung khi trình chiếu": "{count} slides overflow their frame when presented",
  ["Đo thật ở {vw}×{vh}: nội dung slide {n} tràn và bị khung cắt mất; co chữ cũng không vừa nên Synchro"
    + " giữ nguyên cỡ chữ. Rút chữ hoặc tách slide."]:
    "Measured at {vw}×{vh}: the content of slide {n} overflows and is cut off by the frame; shrinking the text"
    + " does not make it fit, so Synchro keeps the original sizes. Cut text or split the slide.",
  "Tiêu đề không nổi hơn chữ thân": "Title doesn't stand out from the body text",
  "slide {n}: tiêu đề {t}px, chữ thân {b}px": "slide {n}: title {t}px, body text {b}px",
  "slide {n}: tiêu đề {t}px, dòng mô tả {b}px": "slide {n}: title {t}px, description {b}px",
  ["Đo thật ở {vw}×{vh}: {rows}. Tiêu đề cần lớn ít nhất {r} lần chữ thân và {l} lần dòng mô tả:"
    + " tăng cỡ tiêu đề hoặc rút chữ thân."]:
    "Measured at {vw}×{vh}: {rows}. A title should be at least {r} times the body text and {l} times the"
    + " description: enlarge the title or cut the body text.",
  "Đo thật ở {vw}×{vh}: slide {slides} cao hoặc rộng hơn khung, phần thừa bị cắt khi trình chiếu. Rút chữ, giảm khoảng trống hoặc tách slide.": "Measured at {vw}×{vh}: slides {slides} are taller or wider than the frame, so the extra part is cut off when presented. Shorten the text, reduce the spacing, or split the slides.",
});
// Hộp thoại Repo GitHub (ui/ghrepomodal.tsx) và lý do GitHub chặn repo của tổ chức (server/ghrepos.ts).
Object.assign(FX_VI2EN, {
  "Tổ chức chưa cho Synchro truy cập. Chủ tổ chức bấm Grant trên GitHub.":
    "This organization hasn't given Synchro access. An organization owner clicks Grant on GitHub.",
  "Tổ chức bật SAML SSO. Cho phép Synchro dùng kết nối với tổ chức này.":
    "This organization uses SAML SSO. Allow Synchro to use your connection with it.",
  "Ứng dụng Synchro chưa được cài vào tổ chức này.": "The Synchro app isn't installed on this organization.",
  "Cấp quyền ‹repo GitHub›": "Grant access",
  "Cài vào tổ chức": "Install on organization",
  "Tổ chức ‹repo GitHub›": "Organization",
  "Cá nhân ‹repo GitHub›": "Personal",
  "Cộng tác ‹repo GitHub›": "Collaborator",
  "Kết nối lại GitHub một lần để Synchro đọc được repo riêng tư và repo của tổ chức.":
    "Reconnect GitHub once so Synchro can read private and organization repos.",
  "Kết nối lại GitHub một lần để Synchro thấy repo của mọi tổ chức bạn tham gia.":
    "Reconnect GitHub once so Synchro can see repos from every organization you belong to.",
  "Tìm trong mọi repo bạn truy cập được": "Search every repo you can access",
  "Tải lại danh sách repo": "Reload the repo list",
  "Không có repo nào khớp.": "No matching repos.",
  "Xem thêm ({n} repo nữa)": "Show more ({n} more repos)",
  "Chưa kết nối được GitHub. Thử lại sau ít phút.": "Couldn't reach GitHub. Try again in a few minutes.",
  "Kết nối GitHub hiện tại chưa có quyền đọc repo riêng tư. Bấm Kết nối lại một lần để cấp thêm quyền.":
    "Your GitHub connection can't read private repos yet. Click Reconnect once to grant the extra access.",
  ["Tổ chức sở hữu repo này đang chặn ứng dụng bên ngoài nên Synchro chưa đọc được repo."
    + " Bấm Cấp quyền, chọn Grant cạnh tên tổ chức trên GitHub, rồi clone lại."]:
    "The organization that owns this repo blocks outside apps, so Synchro can't read it yet."
    + " Click Grant access, choose Grant next to the organization on GitHub, then clone again.",
  ["Tổ chức sở hữu repo này bật đăng nhập SAML SSO."
    + " Bấm Cho phép để Synchro dùng kết nối GitHub với tổ chức này, rồi clone lại."]:
    "The organization that owns this repo uses SAML SSO."
    + " Click Allow so Synchro can use your GitHub connection with it, then clone again.",
  ["Ứng dụng GitHub của Synchro chưa được cài vào tổ chức sở hữu repo này."
    + " Bấm Cài vào tổ chức trên GitHub, rồi clone lại."]:
    "The Synchro GitHub app isn't installed on the organization that owns this repo."
    + " Click Install on organization on GitHub, then clone again.",
  "Tổ chức {org} chưa cấp quyền cho Synchro.": "The {org} organization hasn't given Synchro access.",
  "Tổ chức {org} bật SAML SSO, cần cho phép Synchro dùng kết nối GitHub.":
    "The {org} organization uses SAML SSO, so Synchro needs to be allowed to use your GitHub connection.",
  "Ứng dụng Synchro chưa được cài vào tổ chức {org}.": "The Synchro app isn't installed on the {org} organization.",
  "Không thấy repo của tổ chức?": "Missing an organization's repos?",
  "Cấp quyền cho Synchro trên GitHub": "Give Synchro access on GitHub",
  "Chủ tổ chức bấm Grant cạnh tên tổ chức; thành viên bấm Request để xin chủ tổ chức duyệt.":
    "An organization owner clicks Grant next to the organization; members click Request to ask an owner to approve.",
  "Chủ tổ chức cài Synchro vào tổ chức; thành viên gửi yêu cầu cài để chủ tổ chức duyệt.":
    "An organization owner installs Synchro on the organization; members send an install request for an owner to"
    + " approve.",
  ["Danh sách chưa đủ mọi repo (tài khoản rất nhiều repo hoặc GitHub ngắt giữa chừng). Tìm theo tên hoặc dán"
    + " owner/repo vào ô ở trên."]:
    "This list may be missing some repos (the account has a great many, or GitHub cut the connection)."
    + " Search by name, or paste owner/repo into the box above.",
  "Hoàn tất bước cấp quyền GitHub trong trình duyệt vừa mở. Synchro tự cập nhật khi xong.":
    "Finish granting access to GitHub in the browser that just opened. Synchro updates by itself when you're done.",
  // Kết nối GitHub từ ứng dụng máy tính qua trình duyệt của máy (server/ghlink.ts, app/api/github/connect).
  "Lượt kết nối GitHub đã hết hạn. Bấm Kết nối GitHub lại.":
    "This GitHub connection attempt has expired. Click Connect GitHub again.",
  ["Đường dẫn kết nối GitHub này đã hết hạn hoặc đã được dùng. Bấm Kết nối GitHub lại trong ứng dụng"
    + " Synchro."]: "This GitHub connection link has expired or was already used. Click Connect GitHub again in"
    + " the Synchro app.",
  "Tài khoản Synchro này không còn dùng được.": "This Synchro account can no longer be used.",
  "Máy chủ chưa bật đăng nhập GitHub.": "This server hasn't turned on GitHub sign-in.",
  "Công cụ này thay đổi dữ liệu ở mọi ứng dụng trên Zapier nên luôn hỏi trước mỗi lần, không đặt được Luôn cho phép.":
    "This tool changes data in every app on Zapier, so it always asks first and can't be set to Always allow.",
  "GitHub chưa kết nối được. Thử lại.": "Couldn't connect GitHub. Try again.",
});
