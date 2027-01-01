// Bản dịch tiếng Anh cho các công cụ Speech: chép lời, chỉnh tiếng, sáng tác, trợ lý, giọng, từ điển, công cụ mới và
// trang thay đổi. Gộp vào từ điển chung ở shared/speech/i18n.ts. Chữ ngắn trùng nghĩa ở chỗ khác có khóa theo ngữ cảnh
// "chữ ‹Speech›" (trc trong ui/i18n.tsx). Số, ngày, giá, giới hạn, tên model và tên gói luôn là chỗ trống {n}, {date}…

export const TOOLS_VI2EN: Record<string, string> = {
  // Làm gì với tệp này
  "Làm gì với tệp này?": "What should happen to this file?", "Chép thành chữ": "Turn it into text",
  "Đổi sang giọng khác": "Change the voice", "Lọc tạp âm ‹Speech›": "Remove noise",
  "Lồng tiếng nước khác": "Dub into another language", "Tách giọng hát và nhạc": "Split vocals and music",
  "Nhân bản giọng trong tệp": "Clone the voice in it",

  // Chép lời từ tệp
  "Chép lời từ đâu?": "What should be transcribed?",
  "Âm thanh hoặc video, tới {n} MB. Lớn hơn thì dán liên kết.":
    "Audio or video, up to {n} MB. For larger files, paste a link.",
  "Sẵn sàng chép": "Ready to transcribe",
  "Biết trước số người nói thì đặt trong Số người, bản chép tách đúng hơn.":
    "If you know how many people speak, set it under How many for cleaner speaker labels.",
  "Tệp của bạn": "Your file", "Người {n}": "Speaker {n}", "Tệp dài thì mất vài phút.": "Long files take a few minutes.",
  "Tìm trong bản chép": "Find in transcript", "Tải bản chép": "Download", "Đang chép ‹Speech›": "Transcribing",
  "Tên người ‹Speech›": "Speaker name", "Tải thành ‹Speech›": "Download as", "Chép toàn bộ": "Copy everything",
  "Xem bản AI đã sửa câu": "Show the AI-edited version", "Che tên và số điện thoại": "Hide names and phone numbers",
  "Tách người nói": "Separate speakers", "Số người ‹Speech›": "How many", "Tự đếm ‹Speech›": "Automatic",
  "Nhận vai ‹Speech›": "Name the roles",
  "Nhân viên, khách hàng": "Agent, customer", "Nhận người đã lưu": "Recognise saved people",
  "Từ hay sai": "Key terms", "{n} từ": "{n} word|{n} words", "Thêm tên riêng, thuật ngữ": "Add names or terms",
  "Từng từ": "Every word", "Từng ký tự": "Every character", "Không ghi ‹Speech›": "None",
  "Ghi cả tiếng cười, vỗ tay": "Note laughter and applause", "Bỏ từ đệm": "Drop filler words",
  "Đánh dấu tên, địa điểm, số": "Mark names, places, numbers", "Che ngay khi chép": "Hide them from the start",
  "Tên, số điện thoại, email thay bằng nhãn": "Names, numbers and emails become labels",
  "Nhờ AI sửa": "Ask AI to edit", "viết lại thành biên bản": "rewrite as minutes",
  "Tính thêm credit": "Costs extra credits", "Bỏ từ {word}": "Remove {word}",
  "Không tìm thấy chữ này": "Not found in this transcript", "{n} chỗ khớp": "{n} match|{n} matches",
  "Bản chép này không có chữ.": "This transcript has no text.",

  // Chép trực tiếp
  "Nói, chữ hiện ngay": "Speak, and see the words", "Micro đang bị chặn": "The microphone is blocked",
  "Bấm biểu tượng ổ khóa cạnh địa chỉ trang, cho phép Micro, rồi bắt đầu lại.":
    "Click the lock next to the page address, allow the microphone, then start again.",
  "Hợp để ghi biên bản họp hay đọc nháp. Chữ được giữ lại khi bạn rời trang.":
    "Good for meeting notes or dictation. The text is kept when you leave the page.",
  "Dừng và lưu": "Stop and save", "Chép chữ ‹Speech›": "Copy text", "Lưu vào Đã tạo": "Save to Created",
  "Xóa chữ này": "Clear this text", "Đang nối ‹Speech›": "Connecting",

  // Khớp lời
  "Khớp lời với tiếng": "Match words to sound",
  "Dán đúng lời nói trong tệp: kịch bản, lời bài hát": "Paste the exact words in the file: script, lyrics",
  "Chọn tệp âm thanh, video": "Choose an audio or video file", "Tải phụ đề": "Download subtitles",
  "Khớp lời ‹Speech›": "Align",
  "Lời nói trong tệp": "Words in the file",

  // Đổi giọng
  "Đổi giọng bản thu nào?": "Which recording?",
  "Tới {n} phút mỗi lần. Nhấn nhá và cảm xúc của bạn được giữ nguyên.":
    "Up to {n} minutes at a time. Your delivery and emotion stay.",
  "Đổi giọng ‹Speech›": "Change voice", "Đổi sang ‹Speech›": "Change to", "Giống giọng đích": "Similarity",
  "Lọc tạp âm trước": "Clean up first", "Giọng mới ‹Speech›": "New voice", "ghi lúc {time}": "recorded {time}",
  "Bản thu của tôi": "My recording",

  // Lọc tạp âm
  "Bản thu nào cần sạch tiếng?": "Which recording needs cleaning?",
  "Giữ lại giọng nói, bỏ nhạc nền và tiếng ồn. Tới {n} MB. Bài hát thì dùng":
    "Keeps the voice, drops music and noise. Up to {n} MB. For songs use",
  "Tải bản đã lọc": "Download", "Làm tiếp với bản đã lọc": "Continue with the clean version",
  "Nhân bản giọng ‹Speech›": "Clone the voice", "Đã lọc ‹Speech›": "Clean", "Chỉ giọng nói": "Voice only",

  // Lồng tiếng
  "Ẩn hình ‹Speech›": "Hide video", "Xem hình ‹Speech›": "Show video",
  "Hình của video, chạy cùng tiếng": "The video, in step with the sound",
  "Lồng tiếng cho video nào?": "Which video?",
  "Giữ giọng và cảm xúc người nói. {n} thứ tiếng.":
    "Keeps the speaker's voice and emotion. {n} language|Keeps the speaker's voice and emotion. {n} languages.",
  "Lồng tiếng ‹Speech›": "Dub", "Thêm thứ tiếng": "Add a language", "Tiếng gốc ‹Speech›": "Spoken in",
  "Số người nói": "Speakers", "Giữ nhạc nền": "Keep background music", "Gắn watermark": "Add a watermark",
  "Tắt thì tốn thêm {n}%": "Turning it off costs {n}% more", "Đoạn cần lồng": "Part to dub",
  "Từ ‹Speech›": "From", "Đến ‹Speech›": "To", "hết ‹Speech›": "end", "Cả bài ‹Speech›": "All of it",
  "Hình nét nhất": "Highest resolution", "Dùng giọng có sẵn": "Use built-in voices",
  "Xong lúc {time}": "Done at {time}",
  "còn khoảng {n} phút": "about {n} min left", "còn dưới một phút": "under a minute left",
  "Rời trang vẫn chạy, xong sẽ báo.": "Keeps going if you leave. You get a notice.",
  "Lâu hơn dự kiến, vẫn đang chạy": "Taking longer than expected, still running",
  "Chọn ít nhất một thứ tiếng.": "Pick at least one language.",
  "Đang lồng {n} thứ tiếng": "Dubbing {n} language|Dubbing {n} languages",
  "Đang lồng tiếng": "Dubbing", "Video gốc nằm ở liên kết đã dán": "The original is at the link you pasted",

  // Tách nhạc
  "Tách bài hát nào?": "Which song?",
  "MP3, WAV, M4A, tới {n} MB. Mỗi phần tách ra là một làn.":
    "MP3, WAV, M4A, up to {n} MB. Each part gets its own lane.",
  "Tải cả gói": "Download all", "Tách nhạc ‹Speech›": "Split", "{n} phần": "{n} part|{n} parts",
  "Giọng hát và nhạc.": "Vocals and music.",
  "Giọng hát, trống, bass, guitar, piano, phần còn lại.": "Vocals, drums, bass, guitar, piano, the rest.",
  "Giọng hát ‹Speech›": "Vocals", "Nhạc nền ‹Speech›": "Music", "Trống ‹Speech›": "Drums", "Phần còn lại": "The rest",
  "Tách lại ‹Speech›": "Split again", "Không mở được gói đã tách": "Could not open the separated parts",

  // Nhạc, tiếng động, nhạc cho video
  "Bài nhạc nghe thế nào?": "How should it sound?",
  "Tả thể loại, tâm trạng, nhạc cụ": "Describe genre, mood, instruments",
  "Dòng [Verse], [Chorus] để chia đoạn": "Use [Verse] and [Chorus] lines", "Tạo nhạc": "Create music",
  "Giá theo độ dài": "Price by length", "Lời ‹Speech›": "Lyrics", "Không lời ‹Speech›": "None",
  "AI viết ‹Speech›": "AI writes",
  "Của tôi ‹Speech›": "Mine", "Để AI chọn độ dài": "Let AI choose the length", "Bản {n}": "Take {n}",
  "Cần tiếng động gì?": "What sound do you need?",
  "Tả nguồn âm, không gian, gần hay xa": "Describe the source, the space, near or far",
  "Bám sát lời tả": "Follow the words", "Nối liền để lặp": "Seamless loop", "Tạo tiếng động": "Create sound",
  "Video nào cần nhạc?": "Which video needs music?",
  "MP4, MOV, WEBM, tới {n} MB. AI xem hình rồi viết nhạc theo nhịp cảnh.":
    "MP4, MOV, WEBM, up to {n} MB. AI watches it and scores the scenes.",
  "Làm nhạc ‹Speech›": "Create score", "Muốn nhạc thế nào": "How it should feel",
  "tươi vui, cao trào ở cuối": "cheerful, peaks at the end", "Thêm tiếng động theo cảnh": "Add sound effects to match",
  "Video dài tới {n} phút": "Video up to {n} min", "{n} giây": "{n} s", "{m} phút {s} giây": "{m} min {s} s",

  // Trợ lý
  "Bạn muốn nói chuyện với ai?": "Who would you like to talk to?", "Cuộc gọi gần đây": "Recent calls",
  "Đặt lịch, hỏi giờ khám": "Bookings, opening hours", "Nghe rồi hướng dẫn": "Listens, then guides",
  "Luyện nói, sửa lỗi nhẹ nhàng": "Speaking practice, gentle fixes",
  "Hỏi nhu cầu, gợi ý sản phẩm": "Asks needs, suggests products", "Chuyện gì cũng được": "Anything at all",
  "Kết thúc ‹Speech›": "End call", "Gọi thử ‹Speech›": "Call", "Giọng trợ lý": "Assistant voice",
  "Lời chào ‹Speech›": "Greeting", "Cách làm việc": "Instructions", "Cho nói chen": "Can be interrupted",
  "Chờ bạn nói hết": "Waits for you", "Gọi tối đa": "Longest call", "Trợ lý ‹Speech›": "Assistant",
  "Đang nói chuyện với {name}": "Talking with {name}", "Bật micro": "Unmute", "Đã tắt micro": "Muted",
  "Xóa cuộc gọi này": "Delete this call", "Gọi lại ‹Speech›": "Call again", "Chép lời thoại": "Copy the conversation",

  // Giọng
  "Về trang chữ": "Back to the text", "Tên, chất giọng, vùng, hoặc Voice ID": "Name, tone, region, or Voice ID",
  "Lọc thêm ‹Speech›": "More filters", "Tôi tạo ‹Speech›": "I made",
  "Không có giọng khớp. Thử chữ khác, hoặc": "No match. Try other words, or",
  "tạo giọng ‹Speech›": "create one", "Tuổi ‹Speech›": "Age", "Dùng để ‹Speech›": "Used for",
  "Trò chuyện ‹Speech›": "Talk", "Trò chuyện ‹Kiểu giọng›": "Conversation", "Dạy học ‹Speech›": "Teaching",
  "Loại ‹Speech›": "Kind", "Có sẵn ‹Speech›": "Built in", "Nhân bản ‹Speech›": "Cloned",
  "Thiết kế ‹Speech›": "Designed",
  "Không có giọng nào với mã này.": "No voice has this ID.",
  "Chưa hỏi được ElevenLabs. Kiểm tra mạng rồi thử lại.":
    "Could not reach ElevenLabs. Check the network and try again.",
  "Đang tìm giọng này": "Looking for this voice", "Vùng ‹Speech›": "Region", "Tiếng ‹Speech›": "Language",
  "chưa đo ‹Speech›": "not measured", "Đang dùng ‹Speech›": "Used by", "{n} người": "{n} person|{n} people",
  "{n} người dùng": "{n} user|{n} users", "Nguồn ‹Speech›": "Source", "Ai dùng được": "Who can use it",
  "Mọi người trong nhóm": "Everyone in the team", "Giao cho một người": "Hand to one person",
  "Chưa có chủ ‹Speech›": "No owner yet", "Không còn chủ ‹Speech›": "Owner is gone",
  "Email của người đó": "That person's email", "Giao": "Hand over", "Phối lại giọng này": "Remix this voice",
  "{n} / {m} chỗ": "{n} / {m} slots", "giọng đã chọn": "voices selected",
  "{n} giọng đã chọn": "{n} voice selected|{n} voices selected",
  "Chọn nhiều để xóa": "Select several to delete", "Giọng này cần gói {plan}.": "This voice needs the {plan} plan.",
  "Đã hết chỗ lưu giọng của gói. Xóa bớt một giọng rồi thêm.":
    "The plan has no voice slots left. Delete a voice, then add this one.",
  "Đã đổi tên giọng": "Voice renamed", "Mở thư viện ở ElevenLabs": "Open the library at ElevenLabs",
  "Chưa tải được danh sách giọng": "The voices could not be loaded", "Thêm giọng ‹Speech›": "Add voice",
  "Đang tải giọng": "Loading voices", "Đã chép Voice ID": "Voice ID copied",

  // Tạo giọng
  "Giọng mới từ đâu?": "Where does the voice come from?",
  "Đọc vài câu, từ {n} giây": "Read a few lines, from {n} seconds",
  "Giọng của tôi, giống nhất": "My voice, closest match",
  "Từ {n} phút ghi âm, huấn luyện vài giờ": "From {n} minutes, trains for hours", "Tả bằng lời": "Describe it",
  "Ra ba bản để chọn": "Three drafts to choose from", "Phối từ giọng đã có": "Remix an existing voice",
  "Trẻ hơn, trầm hơn, đổi vùng": "Younger, deeper, another accent", "Cách khác ‹Speech›": "Another way",
  "Mẫu ‹Speech›": "Samples",
  "Ý tưởng ‹Speech›": "Ideas",
  "Đọc to đoạn này, tự nhiên như đang kể.": "Read this aloud, naturally, as if telling a story.",
  "Tệp có sẵn": "Use files", "Giọng của bạn, giống nhất": "Your voice, as close as it gets",
  "Từ {n} phút là bắt đầu được. Tới {m} giờ thì giống nhất.":
    "{n} minutes is enough to start. Up to {m} hours is best.",
  "{n} phút, đủ để bắt đầu. Tới {m} giờ thì giống nhất.": "{n} minutes, enough to start. Up to {m} hours is best.",
  "Xác minh là bạn": "Prove it is you", "Đọc to một câu hiện trên màn hình": "Read one sentence shown on screen",
  "Huấn luyện ‹Speech›": "Train", "Vài giờ. Xong thì có tin trong chuông.": "A few hours. You get a notice when done.",
  "Lưu giọng ‹Speech›": "Save voice", "Đọc câu xác minh": "Verify", "Phối giọng ‹Speech›": "Remix",
  "Đã ghi ‹Speech›": "Recorded",
  "Đủ để tạo. Tới {n} phút thì giống hơn.": "Enough to create. Up to {n} minutes is closer.",
  "Cần thêm {n} giây nữa.": "{n} more seconds needed.", "Lọc tạp âm trong mẫu": "Clean up the samples",
  "Đây là giọng của tôi": "This is my voice",
  "hoặc tôi được phép dùng, không để mạo danh ai": "or I may use it, and not to impersonate anyone",
  "AI viết lời tả kỹ hơn": "Let AI enrich the description", "AI tự viết ‹Speech›": "AI writes it",
  "Câu ‹Speech›": "Text",
  "Từ {n} ký tự": "From {n} characters", "Ba bản khác": "Three more", "Phối từ ‹Speech›": "Remix from",
  "Đổi bao nhiêu": "How different", "Tên giọng mới": "New voice name",
  "Không tốn credit, giữ một chỗ lưu giọng.": "Uses no credit, takes one voice slot.", "Đoạn {n}": "Part {n}",
  "Ghi đoạn nữa": "Record another", "Giọng {n}": "Voice {n}", "Ra ba bản": "Make three drafts",
  "Tả tuổi, vùng, chất giọng, cách nói": "Describe age, region, tone and way of speaking",
  "Tả điều cần đổi: trẻ hơn, trầm hơn": "Describe the change: younger, deeper",
  "Chọn giọng gốc ở Tùy chỉnh trước.": "Choose the voice to start from in Settings first.",
  "Đổi giọng có sẵn thành giọng mới": "Turn a voice you have into a new one",
  "Đổi ‹Speech›": "Convert",
  "Giọng bạn cần nghe thế nào?": "How should the voice sound?",
  "Âm thanh ‹Speech›": "Audio", "Hình ảnh ‹Speech›": "Image",
  "Giọng của tôi": "My voice",

  // Từ điển
  "Gặp chữ ‹Speech›": "When it says", "Cách dạy ‹Speech›": "How", "Đọc là ‹Speech›": "Read it as",
  "Từ mới ‹Speech›": "New word",
  "Đọc thay ‹Speech›": "Say instead", "Cách đọc ‹Speech›": "How it sounds", "Bỏ ‹Speech›": "Remove",
  "Tự lưu khi bạn gõ xong": "Saves itself as you type", "Nghe cả bảng": "Hear them all",
  "{n} từ, đang mở": "{n} word, open|{n} words, open", "Từ điển này": "This dictionary", "Tạo ‹từ điển›": "New",
  "Bật tối đa ba. Bôi đen một chữ khi đang soạn rồi bấm Sửa cách đọc để thêm nhanh.":
    "Up to three at once. Select a word while writing and choose Fix pronunciation to add it.",
  "Dạy Synchro đọc đúng một chữ": "Teach Synchro to say a word right",
  "Tên riêng, chữ viết tắt, đơn vị. Bật từ điển nào thì mọi bản đọc theo từ điển đó.":
    "Names, abbreviations, units. Every reading follows the dictionaries that are on.",
  "Đã bỏ {word}": "Removed {word}", "Lấy lại ‹Speech›": "Undo", "Cất từ điển": "Archive dictionary",

  // Công cụ dựng từ danh mục
  "Mẫu nhập tự dựng theo mô tả của ElevenLabs. Hiện chỉ quản trị thấy.":
    "This form is built from the ElevenLabs description. Only administrators see it.",
  "Mở cho mọi người": "Open it to everyone", "Bấm để đổi": "Click to change", "tới {n} MB": "up to {n} MB",
  "Còn thiếu: {name}.": "Missing: {name}.", "{name}, không bắt buộc": "{name}, optional",
  "Chưa rõ giá. Trừ theo số ElevenLabs báo khi xong.": "Price unknown. Charged by what ElevenLabs reports when done.",
  "Kết quả ‹Speech›": "Result", "Việc này lâu. Bạn đóng trang được, xong sẽ báo.":
    "This takes a while. You can close the page; you get a notice.",
  "Công cụ này vừa tắt.": "This tool was just turned off.",
  "Công cụ vừa đổi. Đã đọc lại, chữ của bạn vẫn còn.": "The tool changed. It was loaded again; your text is kept.",
  "Có ‹Speech›": "Yes",

  // Trang của quản trị
  "ElevenLabs đổi gì": "What changed at ElevenLabs", "Công cụ mới": "New tools", "Tắt ‹Speech›": "Off",
  "Quản trị ‹Speech›": "Admins", "Mọi người ‹Speech›": "Everyone", "Công cụ ‹Speech›": "Tools",
  "Công cụ ‹thay đổi›": "Tool",
  "Thông số ‹Speech›": "Setting",
  "Tệp ‹Speech›": "Format",
  "Giá ‹Speech›": "Price", "đổi ‹Speech›": "changed", "sắp ngừng ‹Speech›": "ending", "đã ngừng ‹Speech›": "gone",
  "Kiểm tra ngay": "Check now",
  "Đang kiểm tra": "Checking", "Không có gì mới": "Nothing new", "Tự kiểm tra": "Automatic checks",
  "Lần cuối ‹Speech›": "Last",
  "Lần tới ‹Speech›": "Next", "Model và gói": "Models and plan", "Mô tả API": "API description",
  "Trang model ‹Speech›": "Models page",
  "tốt ‹Speech›": "fine", "lỗi từ {time}": "failing since {time}", "Không dùng ‹Speech›": "Do not use",
  "Nguồn lỗi thì giữ danh mục cũ, người dùng không bị ảnh hưởng.":
    "When a source fails the old catalogue stays; users are not affected.",
  "Chưa có thay đổi nào được ghi lại.": "No changes recorded yet.", "Có {n} thay đổi": "{n} change|{n} changes",

  // Báo trạng thái, hỏi lại, và chữ của các mảnh dùng chung
  "Đang ghi ‹Speech›": "Recording", "AI đang viết đoạn văn cho bạn đọc": "AI is writing a passage for you to read",
  "Đọc tiếng Anh": "In English", "Đọc tiếng Việt": "In Vietnamese", "Lời tả bản nhạc": "Music description",
  "Từ của tôi": "My words",
  "Bật được tối đa ba từ điển. Tắt bớt một cái.": "Up to three dictionaries can be on. Turn one off first.",
  "Cất từ điển “{name}”?": "Archive the dictionary “{name}”?",
  "Các bản đọc sau không dùng từ điển này nữa.": "Later readings will no longer use it.",
  "Đọc thử: {words}.": "Reading test: {words}.",
  "Chọn giọng ở trang Văn bản trước.": "Pick a voice on the Text page first.",
  "Ngày ở, số khách, loại phòng": "Dates, guests, room type",
  "Bàn về cuốn sách đang đọc": "Talks about the book you are reading",
  "Giọng đã chọn chưa dùng được cho cuộc gọi, trợ lý dùng giọng mặc định.":
    "The chosen voice does not work for calls yet, so the assistant uses its default voice.",
  "Xóa cuộc gọi này?": "Delete this call?",
  "Lời thoại sẽ bị xóa, không hoàn tác được.": "The transcript will be deleted. This can't be undone.",
  "Bạn ‹Speech›": "You",
  "Đã thêm “{name}” vào Của tôi": "Added “{name}” to Mine", "Xóa {n} giọng?": "Delete {n} voice?|Delete {n} voices?",
  "Xóa giọng “{name}”?": "Delete the voice “{name}”?",
  "Giọng mất khỏi tài khoản ElevenLabs, không hoàn tác được.":
    "It is removed from the ElevenLabs account. This can't be undone.",
  "Đã xóa {n} giọng": "Deleted {n} voice|Deleted {n} voices", "Đã xóa “{name}”": "Deleted “{name}”",
  "Đọc câu trả lời": "Read answers aloud", "Trợ lý giọng nói": "Voice assistant", "Nhúng web ‹Speech›": "Web embed",
  "Xóa bản này?": "Delete this one?",
  "Bản này và tệp của nó sẽ bị xóa, không hoàn tác được.": "It and its file will be deleted. This can't be undone.",
  "Đang gửi ‹Speech›": "Sending", "Không lồng tiếng được.": "Could not dub it.",
  "Bản thu dài {n} giây, cần ít nhất {m} giây.": "The recording is {n} s long; at least {m} s is needed.",
  "Bản thu dài hơn {n} phút. Cắt ngắn rồi thử lại.": "The recording is longer than {n} min. Trim it and try again.",
  "Tệp này lớn hơn {n} MB.": "This file is larger than {n} MB.",
  "Lời đã chép chưa lưu vào Đã tạo sẽ mất.": "Text not yet saved to Created will be lost.",
  "Nói đi, đang nghe": "Go ahead, listening", "Đã xong “{name}”": "“{name}” is ready", "Bản {n} ‹Speech›": "Take {n}",
  "Đã thôi chờ. Bản đang làm dở sẽ vào Đã tạo khi xong.": "Stopped waiting. It will appear in Created when it is done.",
  "Tệp đang tải lên, đừng đóng trang.": "The file is uploading. Keep this page open.",
  "Đã thôi tải tệp lên.": "Upload stopped.",
  "Rời trang vẫn chạy.": "It keeps running if you leave.",
  "Không đọc được tệp này. Thử lại.": "This file could not be read. Try again.",
  "Gói hiện tại không dùng được {from}, đã chuyển sang {to}.": "Your plan does not include {from}, so {to} is used.",
  "Thay cho {from}, giọng này không còn ở ElevenLabs.": "Replaces {from}, which is no longer at ElevenLabs.",
  "{from} đã ngừng, đã chuyển sang {to}.": "{from} has been retired, so {to} is used.", "Không có ‹Speech›": "None",
  "{name}: xong": "{name}: done", "{n} người nói": "{n} speaker|{n} speakers",
  "Đang mở bản chép": "Opening the transcript", "Đã chỉnh ‹Speech›": "Adjusted", "Chạy ‹Speech›": "Run",
  "Đã kết thúc cuộc gọi và tắt micro. Lời thoại nằm trong Đã tạo.":
    "Call ended and the microphone is off. The transcript is under Created.",
  // Nút và nhãn dùng ở nhiều công cụ
  "Chi tiết giọng": "Voice details", "Thêm ý tưởng": "More ideas", "Về mặc định": "Reset",
  "Để trống thì trợ lý chờ bạn nói trước": "Leave empty and the assistant waits for you to speak",
  "Chọn nhiều ‹Speech›": "Select", "Dùng giọng này": "Use this voice", "Lọc giọng ‹Speech›": "Filter voices",
  "Về trang trước": "Back",
  "Mẫu khác ‹Speech›": "More samples", "Model không dùng": "Models not in use", "giây ‹Speech›": "seconds",
  "Tới {n} tệp, mỗi tệp tới {m} MB": "Up to {n} files, {m} MB each", "{name}, bản {n}": "{name}, version {n}",
  "Tệp khác ‹Speech›": "Another file",
  // Lúc đang làm, lúc trống và câu báo xong
  "Bài hát thì dùng": "For songs, use", "Bản nháp ‹Speech›": "Drafts", "Bỏ lọc thêm": "Clear extra filters",
  "Cuộc gọi này không có lời thoại.": "This call has no transcript.", "Đang mở lời thoại": "Opening the transcript",
  "Lời của hai bên hiện ở đây.": "What both sides say appears here.", "Trợ lý khác": "Another assistant",
  "Giữ lại giọng nói, bỏ nhạc nền và tiếng ồn. Tới {n} MB.":
    "Keeps the voice, removes background music and noise. Up to {n} MB.",
  "Gói hiện tại luôn có watermark": "The current plan always adds a watermark", "Gửi mẫu ‹Speech›": "Send samples",
  "Không có câu nào chứa chữ này.": "No sentence contains this.", "Lời tả giọng": "Voice description",
  "Lời tả tiếng động": "Sound description", "Tự chọn bản mới nhất ổn định": "Pick the newest stable one",
  "Video gốc ‹Speech›": "Original video", "dòng trống ‹Speech›": "empty row", "Đang lưu ‹Speech›": "Saving",
  "Đang mở từ điển": "Opening the dictionary",
  "Đã bắt đầu huấn luyện. Vài giờ nữa giọng dùng được.": "Training has started. The voice is ready in a few hours.",
  "Đã lưu giọng “{name}”": "Voice “{name}” saved", "Đã đọc xong, có thay đổi mới": "Checked; there are changes",
  "Đã đổi người dùng giọng này": "Changed who can use this voice", "đã trở lại": "back",
  "gói không có tệp âm thanh nào": "there is no audio file in it",
  "Miền Trung": "Central",
  "Miền Bắc ‹Speech›": "Northern", "Miền Nam ‹Speech›": "Southern", "Miền Trung ‹Speech›": "Central",
  "Mỹ ‹Speech›": "American", "Anh ‹Speech›": "British", "Úc ‹Speech›": "Australian", "Ấn Độ ‹Speech›": "Indian", "dữ liệu thô": "raw",
  "cho điện thoại": "phone",
};
