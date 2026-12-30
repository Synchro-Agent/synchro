// Hướng dẫn nhanh của từng công cụ Speech.
import type { SpeechTool } from "./data";

// ---- hướng dẫn nhanh cho người mới: tính năng là gì, 3 bước, mẹo, chi phí ----
export type Guide = { what: string; steps: [string, string, string]; tips: string[]; cost: string };
export const GUIDES: Record<Exclude<SpeechTool, "home">, Guide> = {
  tts: {
    what: "Gõ hoặc dán văn bản, chọn một giọng, bấm Tạo: AI đọc lên như người thật. Thêm người nói để làm hội thoại; chèn thẻ như [laughs] để nhân vật cười, thì thầm hay hào hứng.",
    steps: ["Nhập văn bản, hoặc bấm một mẫu ở mục “Bắt đầu với”", "Chọn giọng và model trong Cài đặt (mặc định đã ổn)", "Bấm Tạo giọng nói, nghe thử rồi tải về"],
    tips: ["Thẻ cảm xúc viết bằng tiếng Anh trong ngoặc vuông và chỉ chạy với Eleven v3 / v4.", "Dấu chấm, dấu phẩy và xuống dòng giúp giọng ngắt nghỉ tự nhiên hơn.", "Hiệu ứng âm thanh (radio cũ, điện thoại, hội trường…) nằm cuối bảng Cài đặt."],
    cost: "Mỗi ký tự: Eleven v4 tốn 0,4 credit, Flash và Turbo 0,5, các model khác 1",
  },
  changer: {
    what: "Thu âm hoặc tải lên giọng nói của bạn, AI đổi sang giọng khác nhưng giữ nguyên cách bạn nhấn nhá, cảm xúc và nhịp nói. Hợp để lồng tiếng nhân vật hay đổi giọng cho video.",
    steps: ["Thả tệp âm thanh (tối đa 5 phút) hoặc bấm Ghi âm", "Chọn giọng muốn đổi sang trong Cài đặt", "Bấm Đổi giọng, nghe so sánh bản gốc và bản mới"],
    tips: ["Thu ở nơi yên tĩnh, nói rõ ràng để kết quả tốt nhất.", "Bật “Lọc tạp âm nền” nếu bản thu có tiếng ồn.", "Tăng Độ giống nếu muốn nghe giống giọng đích hơn."],
    cost: "1.000 credit mỗi phút âm thanh",
  },
  agent: {
    what: "Một trợ lý nói chuyện bằng giọng nói: bạn nói, agent nghe, suy nghĩ rồi trả lời bằng giọng AI, tự nhận lượt nói và cho phép ngắt lời. Dùng để thử tổng đài, lễ tân, gia sư ngoại ngữ…",
    steps: ["Chọn một mẫu agent hoặc tự viết Hướng dẫn hệ thống", "Chọn giọng và lời chào đầu", "Bấm Gọi thử rồi nói chuyện qua micro"],
    tips: ["Agent tự nhận ngôn ngữ bạn nói.", "Hướng dẫn càng cụ thể (vai trò, giọng điệu, cần hỏi gì) thì agent càng đúng ý.", "Lời thoại mỗi cuộc gọi được lưu ở tab Lịch sử."],
    cost: "Tính theo thời lượng cuộc gọi, trừ khi gọi xong",
  },
  voices: {
    what: "Nơi chứa mọi giọng bạn dùng được: giọng có sẵn của ElevenLabs và giọng bạn đã nhân bản hoặc thiết kế. Gói trả phí có thêm thư viện cộng đồng hàng nghìn giọng.",
    steps: ["Bấm vào quả cầu để nghe thử giọng", "Lọc theo ngôn ngữ, giới tính, độ tuổi để tìm nhanh", "Bấm “Dùng giọng” để mang sang Đọc văn bản"],
    tips: ["Nghe thử không tốn credit.", "Model đa ngôn ngữ cho mọi giọng đọc được tiếng Việt, kể cả giọng gốc tiếng Anh.", "Bấm Tạo giọng để có giọng của riêng bạn."],
    cost: "Nghe thử miễn phí",
  },
  create: {
    what: "Tạo giọng của riêng bạn theo bốn cách: nhân bản nhanh từ vài phút ghi âm, nhân bản chuyên sâu giống thật nhất, thiết kế giọng từ một câu mô tả, hoặc remix một giọng sẵn có.",
    steps: ["Chọn cách tạo giọng ở các thẻ bên dưới", "Tải mẫu lên, hoặc bấm Ghi âm và đọc to đoạn văn AI đưa ra (thiết kế giọng thì chỉ cần mô tả)", "Lưu lại: giọng mới nằm trong Giọng nói, dùng được ngay"],
    tips: ["Mẫu sạch, một người nói, không nhạc nền cho kết quả tốt nhất.", "Chỉ nhân bản giọng của bạn hoặc giọng bạn được phép dùng.", "Mỗi giọng chiếm một chỗ lưu giọng của gói."],
    cost: "Thiết kế giọng tốn credit theo câu nghe thử; nhân bản không tốn credit",
  },
  stt: {
    what: "Biến âm thanh hoặc video thành chữ với Scribe: 90+ ngôn ngữ, ghi ai nói câu nào, mốc thời gian từng từ, xuất phụ đề SRT. Có chép trực tiếp từ micro và model riêng cho thuật ngữ y khoa.",
    steps: ["Thả tệp, dán liên kết YouTube / TikTok hoặc ghi âm", "Chọn model và tùy chọn trong Cài đặt (để mặc định là được)", "Bấm Chép lời, đặt tên người nói rồi xuất TXT / SRT"],
    tips: ["Thêm Từ khóa (tên riêng, thuật ngữ) để chép đúng chính tả hơn.", "“Căn lời có sẵn” khớp kịch bản bạn đã có với âm thanh để làm phụ đề karaoke.", "Ô “Chỉnh bản chép” cho AI sửa bản chép theo yêu cầu, ví dụ bỏ từ đệm hay viết lại thành biên bản."],
    cost: "330 credit mỗi phút âm thanh",
  },
  dub: {
    what: "Dịch và lồng tiếng video hoặc âm thanh sang ngôn ngữ khác, giữ nguyên giọng và cảm xúc của người nói gốc. Hỗ trợ 30+ ngôn ngữ, tự nhận số người nói.",
    steps: ["Thả video / âm thanh hoặc dán liên kết YouTube, TikTok…", "Chọn ngôn ngữ muốn lồng sang", "Bấm Lồng tiếng: ElevenLabs xử lý vài phút, Synchro tự cập nhật khi xong"],
    tips: ["Thử trước một đoạn ngắn (Tùy chọn nâng cao → Cắt đoạn) để tiết kiệm credit.", "Giữ nhạc nền để video nghe tự nhiên.", "Gói thấp có watermark trên bản lồng tiếng."],
    cost: "2.000 credit mỗi phút có watermark, 3.000 không watermark",
  },
  music: {
    what: "Sáng tác nhạc hoàn chỉnh từ một câu mô tả: có lời hoặc không lời, mọi thể loại, dài tới 5 phút. Còn làm nhạc nền khớp video và tách bài hát thành giọng hát, trống, bass…",
    steps: ["Mô tả bản nhạc: thể loại, tâm trạng, nhạc cụ (bấm gợi ý để thêm nhanh)", "Chọn có lời hay không lời, độ dài", "Bấm Tạo nhạc và chờ khoảng một phút"],
    tips: ["Tự viết lời ở mục Lời bài hát để AI hát đúng lời bạn.", "Nhạc cho video: AI xem video rồi làm nhạc khớp cảnh.", "Tách stem để lấy riêng beat hoặc giọng hát."],
    cost: "Khoảng 750 credit mỗi phút nhạc",
  },
  sfx: {
    what: "Tạo tiếng động, hiệu ứng âm thanh từ mô tả: tiếng mưa, bước chân, cửa kẽo kẹt, tiếng nổ, âm thanh giao diện… dài tới 30 giây, có thể lặp liền mạch làm âm nền.",
    steps: ["Mô tả âm thanh, hoặc chọn một danh mục để lấy gợi ý", "Chỉnh độ dài, bật Lặp nếu cần âm nền", "Bấm Tạo tiếng động; mỗi lần bấm ra một biến thể mới"],
    tips: ["Mô tả bằng tiếng Anh cho kết quả chính xác nhất (gợi ý có sẵn bản tiếng Anh).", "Tả cả không gian và khoảng cách: “sấm rền xa trong thung lũng”.", "Bám sát mô tả càng cao thì càng ít sáng tạo."],
    cost: "200 credit mỗi lần; tự đặt độ dài thì 40 credit mỗi giây",
  },
  isolate: {
    what: "Tách giọng nói ra khỏi nhạc nền, tiếng gió, tiếng xe, tiếng vang phòng… cho bản thu sạch như phòng thu. Dùng cho podcast, phỏng vấn, video quay ngoài trời.",
    steps: ["Thả tệp âm thanh hoặc video, hoặc bấm Ghi âm", "Bấm Lọc tạp âm", "Nghe so sánh Gốc / Đã lọc rồi tải về"],
    tips: ["Kết quả chỉ giữ lại giọng nói; nhạc nền bị bỏ.", "Tệp tải lên tối đa 40 MB.", "Muốn tách nhạc thành từng nhạc cụ, dùng Nhạc → Tách stem."],
    cost: "1.000 credit mỗi phút âm thanh",
  },
  dict: {
    what: "Dạy AI đọc đúng những từ hay bị đọc sai: tên riêng, thương hiệu, từ viết tắt, thuật ngữ. Mỗi quy tắc nói “gặp từ này thì đọc thế này” và được áp dụng khi Đọc văn bản.",
    steps: ["Bấm Tạo từ điển và đặt tên", "Thêm quy tắc: từ gốc → cách đọc (ví dụ “AI” → “ây ai”)", "Bật từ điển trong Đọc văn bản → Cài đặt → Từ điển phát âm"],
    tips: ["Cách đọc thay thế chạy với mọi model.", "Phiên âm IPA chính xác hơn nhưng chỉ một số model tiếng Anh hỗ trợ.", "Dùng tối đa 3 từ điển cùng lúc."],
    cost: "Miễn phí",
  },
  native: {
    what: "Tạo trình phát nhúng cho website hay blog: người đọc bài bấm nghe được bài viết bằng giọng AI. Bạn dán nội dung bài, Synchro tạo mã nhúng để dán vào trang.",
    steps: ["Dán tiêu đề và nội dung bài viết", "Chọn giọng đọc và màu trình phát", "Bấm Tạo trình phát, sao chép mã nhúng dán vào website"],
    tips: ["Mã nhúng chạy trên mọi trang cho chèn HTML (WordPress, Ghost, Webflow…).", "Bài dài cần vài phút để chuyển thành giọng nói.", "Nghe thử ngay ở đây khi trình phát đã sẵn sàng."],
    cost: "Tính theo số ký tự của bài và model đã chọn",
  },
  studio: {
    what: "Biến bài báo, tài liệu hay đường link thành podcast hai người dẫn trò chuyện; chuyển cả cuốn sách (EPUB, PDF, DOCX) thành sách nói theo chương.",
    steps: ["Chọn Podcast hoặc Sách nói", "Dán liên kết / văn bản, hoặc tải sách lên; chọn giọng", "Bấm Tạo: ElevenLabs xử lý vài phút, Synchro tự cập nhật"],
    tips: ["Podcast hai người nghe sinh động hơn một người bình luận.", "Ô Hướng nội dung giúp podcast tập trung vào điều bạn quan tâm.", "Chất lượng càng cao tốn càng nhiều credit."],
    cost: "Giữ trước 3.000 credit, tính lại theo số ký tự đã đọc khi xong",
  },
  more: {
    what: "Công cụ ElevenLabs vừa thêm. Synchro tự dựng biểu mẫu theo mô tả của ElevenLabs, nên dùng được ngay.",
    steps: ["Điền các ô, hoặc thả tệp", "Xem số credit cạnh nút", "Bấm Chạy; kết quả nằm trong lịch sử"],
    tips: ["Tên và mô tả do ElevenLabs viết, Synchro dịch tự động.", "Việc lâu vẫn chạy tiếp khi bạn đóng trang."],
    cost: "Trừ theo số credit ElevenLabs báo",
  },
  changes: {
    what: "Synchro tự hỏi ElevenLabs mỗi vài giờ. Trang này ghi những gì đã thêm, đổi hoặc ngừng.",
    steps: ["Xem danh sách theo ngày", "Mở công cụ mới cho mọi người khi đã thử", "Bấm Kiểm tra ngay khi vừa đổi gói"],
    tips: ["Nguồn lỗi thì danh mục cũ vẫn dùng bình thường.", "Ghim model mặc định nếu không muốn đổi tự động."],
    cost: "Miễn phí",
  },
};
