// Nhóm chuẩn bị chất liệu (server/orchestra/material.ts): lượt nào được chia, trưởng nhóm bắt đầu trước khi nhánh nào
// xong, nhánh chậm / lỗi / bị dừng, trần chi phí, thẻ của nhóm. Model và nguồn ảnh giả có độ trễ thật.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const M = await loadTs(["router", "orchestra/decide"]);
const R = M.router, D = M["orchestra/decide"];
const ask = (text, more = {}) => ({ ...R.inputOfChat([{ role: "user", content: text }], { studio: false }), ...more });
const decide = (text, o = {}, more = {}) => D.shouldSplit(ask(text, more), { pool: 4, material: true, ...o });

const YES = [
  // Bộ slide, có dấu.
  "Làm slide về cuộc đời Marie Curie",
  "Tạo bài thuyết trình 12 slide về lịch sử Việt Nam thời Trần",
  "Làm giúp mình bộ slide về biến đổi khí hậu ở đồng bằng sông Cửu Long",
  "Slide về hệ mặt trời cho học sinh lớp 5",
  "Thiết kế bài trình bày về ẩm thực Huế",
  "Làm powerpoint về chiến dịch Điện Biên Phủ",
  "Tạo slide giới thiệu Vịnh Hạ Long",
  "Tạo 10 slide về xu hướng xe điện năm 2026",
  "Làm slide thuyết trình về Leonardo da Vinci, có ảnh các tác phẩm",
  // Không dấu.
  "lam slide ve cuoc doi marie curie",
  "tao bai thuyet trinh ve lich su viet nam",
  "lam bo slide ve bien doi khi hau",
  "tao powerpoint ve vu tru",
  "lam trang web ve lich su pho co hoi an",
  // Trang web, tài liệu, báo cáo.
  "Tạo website giới thiệu phố cổ Hội An",
  "Làm trang web về Vườn quốc gia Phong Nha - Kẻ Bàng",
  "Thiết kế landing page về lịch sử cà phê Việt Nam",
  "Viết báo cáo chi tiết, đầy đủ về thị trường xe điện Việt Nam",
  "Viết báo cáo chuyên sâu về ngành bán dẫn toàn cầu",
  // Tiếng Anh.
  "Make a deck about Marie Curie",
  "Create a 15-slide presentation on the history of the Silk Road",
  "Build a website about Kyoto",
  "Design slides on climate change in the Arctic",
  "Create a presentation about the Apollo 11 mission",
  "Write an in-depth report on the global semiconductor industry",
];
const NO = [
  // Câu hỏi, trò chuyện.
  "2+2", "2+2 bằng mấy", "Chào bạn", "Thủ đô của Úc là gì?", "Marie Curie là ai?", "marie curie la ai",
  "What is a semiconductor?", "Làm sao để làm slide đẹp?", "How do I make a good presentation?",
  // Sửa, dịch, tóm tắt thứ đã có.
  "Sửa slide 3", "sua slide 3", "Dịch slide này", "Dịch slide này sang tiếng Anh", "Đổi màu slide 5 sang xanh",
  "Thêm một slide về giải Nobel", "Rút gọn báo cáo này", "Tóm tắt báo cáo về biến đổi khí hậu", "Fix slide 4",
  "Translate this deck about Marie Curie to French", "Update my presentation about Kyoto",
  "Chuyển báo cáo này thành slide", "Nhận xét slide này giúp mình",
  // Nội dung người dùng đưa sẵn.
  "Làm slide từ nội dung sau: Marie Curie sinh năm 1867 tại Warsaw.",
  "Tạo slide về Marie Curie theo dàn ý sau: 1. Tuổi thơ 2. Paris 3. Nobel",
  "Make a deck from the text below about Kyoto", "Làm slide về Hội An dựa trên tệp đính kèm",
  `Làm slide về Marie Curie\n\n"""\n${"Marie Curie sinh tại Warsaw và học ở Paris. ".repeat(30)}\n"""`,
  // Chủ đề bịa hay chuyện riêng.
  "Làm slide về một công ty hư cấu tên Luna", "Tạo slide giới thiệu công ty giả định ABC", "Tạo slide mẫu về du lịch",
  "Make a pitch deck about a fictional startup called Nova", "Làm slide giới thiệu công ty của tôi",
  "Tạo website giới thiệu quán cà phê của mình", "Báo cáo tiến độ tuần này của nhóm em",
  "Build a website about my bakery", "Làm website portfolio cá nhân", "Write a detailed weekly report about our progress",
  "Làm slide về kế hoạch marketing quý 3", "Create a presentation about our product roadmap",
  // App, công cụ, code.
  "Làm app to-do", "lam app to-do", "Build a to-do app", "Tạo website bán hàng có giỏ hàng", "Tạo web quản lý kho",
  "Viết hàm Python đọc CSV", "Tạo dashboard về doanh số", "Make a quiz website about history",
  // Thư, bài ngắn, ảnh.
  "Viết email xin nghỉ phép", "Viết bài đăng Facebook về Hội An", "Viết bài thơ về mùa thu", "Vẽ con mèo",
  "Tạo ảnh Vịnh Hạ Long lúc hoàng hôn", "Tạo poster về Marie Curie",
];
console.log(`1. Lượt nào được chia (${YES.length + NO.length} yêu cầu mẫu)`);
const miss = YES.filter((t) => !decide(t).material), extra = NO.filter((t) => decide(t).split);
ok(YES.length + NO.length >= 60, "đủ 60 yêu cầu mẫu", YES.length + NO.length);
ok(!miss.length, `${YES.length} yêu cầu về chủ đề có thật đều chia`, miss);
ok(!extra.length, `${NO.length} yêu cầu còn lại đều chạy một model`, extra);
const curie = "Làm slide về cuộc đời Marie Curie";
ok(!decide(curie, { pool: 1 }).split, "chỉ có một model: không chia");
ok(!decide(curie, { material: false }).split, "nơi không cho chạy song song (tắt tìm web, Code, cuộc gọi): không chia");
ok(!decide(curie, { autopilot: true }).split, "Autopilot giữ luật cũ");
ok(!decide(curie, {}, { answeredAsk: true }).split, "câu trả lời cho thẻ hỏi lại: không chia");
ok(!decide(curie, {}, { files: 1 }).split && !decide(curie, {}, { docChars: 4000 }).split,
  "kèm tệp: không chia");
const classic = decide("Tìm hiểu thị trường cà phê, so sánh ba hãng lớn rồi viết bài đăng, sau đó kiểm tra lại số liệu");
ok(classic.split && !classic.material, "việc nhiều nhánh kiểu cũ vẫn đi đường lập kế hoạch", classic);

console.log(`${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
