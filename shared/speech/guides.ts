// Cách dùng từng công cụ Speech, theo khóa tab (ui/speech/tabs.ts, hiện ở ui/speech/help.tsx).
/** Ba bước và vài mẹo. Không nêu tên model, giá hay giới hạn: những thứ đó đọc từ danh mục và đổi theo ElevenLabs. */
export type Help = { steps: string[]; tips: string[] };
export const HELP: Record<string, Help> = {
  tts: {
    steps: ["Gõ hoặc dán chữ", "Bấm Giọng đọc để chọn giọng", "Tạo, nghe, tải về"],
    tips: ["Dấu phẩy và xuống dòng giúp giọng nghỉ tự nhiên.",
      "Bấm số để sang bản khác, vẫn ở đúng từ đang đọc."],
  },
  podcast: {
    steps: ["Dán liên kết hoặc cả bài viết", "Chọn người dẫn và khách mời", "Tạo, vài phút sau có tập podcast"],
    tips: ["Hai người trò chuyện nghe sống động hơn một người.",
      "Ghi ý chính ở Tập trung vào để podcast không lan man."],
  },
  book: {
    steps: ["Chọn sách hoặc tài liệu", "Chọn người đọc và chất lượng", "Tạo, mỗi chương xong là nghe được"],
    tips: ["Rời trang vẫn chạy, xong Synchro sẽ báo.", "Chất lượng càng cao càng tốn credit."],
  },
  native: {
    steps: ["Dán bài viết", "Chọn giọng và màu trình phát", "Tạo mã rồi dán vào trang web"],
    tips: ["Mã chạy trên mọi trang cho chèn HTML.", "Mỗi lượt người đọc bấm nghe đều tính credit."],
  },
  stt: {
    steps: ["Chọn tệp, dán liên kết hoặc ghi âm", "Chép lời", "Đặt tên người nói rồi xuất"],
    tips: ["Bấm giờ bên phải để nghe đúng câu đó.", "Thêm tên riêng vào Từ hay sai để chép đúng."],
  },
  live: {
    steps: ["Bật micro và nói", "Chữ hiện ngay khi nói", "Dừng và lưu"],
    tips: ["Đặt micro gần miệng, tránh chỗ ồn.", "Rời trang giữa chừng, phần đã chép vẫn còn."],
  },
  align: {
    steps: ["Chọn tệp âm thanh", "Dán lời đã có", "Khớp, rồi tải phụ đề"],
    tips: ["Lời càng đúng với âm thanh thì mốc giờ càng khớp."],
  },
  changer: {
    steps: ["Chọn tệp hoặc ghi âm", "Chọn giọng muốn đổi sang", "Đổi, rồi so bản gốc với bản mới"],
    tips: ["Cảm xúc và nhịp nói của bạn được giữ nguyên.", "Bản thu ồn thì bật lọc tạp âm trước khi đổi."],
  },
  isolate: {
    steps: ["Chọn tệp hoặc ghi âm", "Lọc tạp âm", "So trước và sau, rồi tải về"],
    tips: ["Chỉ giữ lại giọng nói, nhạc nền sẽ mất.", "Muốn giữ nhạc thì dùng Tách giọng hát và nhạc."],
  },
  dub: {
    steps: ["Chọn video hoặc dán liên kết", "Chọn các thứ tiếng muốn có", "Lồng tiếng, mỗi thứ tiếng một làn"],
    tips: ["Thử một đoạn ngắn trước để tiết kiệm credit.", "Giữ nhạc nền để video nghe tự nhiên."],
  },
  stems: {
    steps: ["Chọn bài hát", "Chọn tách mấy phần", "Nghe từng phần, tải riêng hoặc cả gói"],
    tips: ["Bấm số để nghe riêng từng phần ở cùng một chỗ."],
  },
  music: {
    steps: ["Tả bài nhạc bằng lời", "Chọn có lời hay không, dài bao nhiêu", "Tạo, rồi tạo thêm bản khác để so"],
    tips: ["Nêu thể loại, tâm trạng và nhạc cụ.", "Tự viết lời thì chọn Của tôi ở mục Lời."],
  },
  sfx: {
    steps: ["Tả tiếng động cần có", "Chỉnh độ dài nếu cần", "Tạo, mỗi lần ra một bản khác"],
    tips: ["Tả cả nơi chốn và khoảng cách.", "Làm nền dài thì bật Lặp liền mạch."],
  },
  vmusic: {
    steps: ["Chọn một video", "Tả nhạc bạn muốn, hoặc để trống", "Tạo nhạc khớp với cảnh"],
    tips: ["Để trống thì AI tự xem video và chọn nhạc."],
  },
  agent: {
    steps: ["Chọn mẫu hoặc tự viết hướng dẫn", "Chọn giọng và lời chào", "Gọi bằng micro"],
    tips: ["Hướng dẫn càng cụ thể thì trợ lý càng đúng ý.", "Lời thoại của mỗi cuộc gọi được giữ lại."],
  },
  mine: {
    steps: ["Bấm quả cầu để nghe thử", "Bấm một hàng để xem chi tiết", "Dùng giọng này để đọc văn bản"],
    tips: ["Nghe thử không tốn credit.", "Dán mã giọng vào ô tìm để mở đúng giọng đó."],
  },
  lib: {
    steps: ["Tìm hoặc lọc giọng", "Bấm quả cầu để nghe thử", "Thêm vào Giọng của tôi, hoặc thêm và dùng luôn"],
    tips: ["Mỗi giọng thêm vào chiếm một chỗ lưu giọng.", "Dán mã giọng vào ô tìm để mở đúng giọng đó."],
  },
  create: {
    steps: ["Chọn cách tạo giọng", "Đưa bản thu, hoặc tả bằng lời", "Nghe thử rồi lưu"],
    tips: ["Bản thu sạch, một người nói cho kết quả tốt nhất.",
      "Chỉ nhân bản giọng của bạn hoặc giọng được phép dùng."],
  },
  dict: {
    steps: ["Tạo từ điển và đặt tên", "Thêm từ và cách đọc", "Bật nó khi đọc văn bản"],
    tips: ["Ghi cách đọc bằng chữ thường, ví dụ AI thành ây ai.", "Bấm nghe thử để chắc từ đã đọc đúng."],
  },
  more: {
    steps: ["Điền các ô, hoặc thả tệp", "Xem số credit cạnh nút", "Chạy, kết quả nằm trong Đã tạo"],
    tips: ["Tên và mô tả do ElevenLabs viết, Synchro dịch tự động."],
  },
};
