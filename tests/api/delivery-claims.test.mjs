// Câu nào của model là lời báo đã giao tệp, câu nào chỉ nhắc tới tệp: bắt sót thì người dùng tìm mãi không ra tệp, bắt
// nhầm thì tốn thêm một lần gọi model và có thể hiện lời báo sai. Hàm thuần, không cần máy chủ.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 500));
};
const { "chat/delivery": D } = await loadTs(["chat/delivery"]);
const gap = (t, c = {}) => D.deliveryGap(t, { outs: [], ...c })?.files ?? [];
const line = (t) => t.replace(/\n+/g, " ⏎ ").slice(0, 90);

console.log("1. Lời báo giao tệp, viết theo nhiều cách");
const YES = [
  ["Mình đã tạo 2 tệp cho bạn:\n\n- **bao-cao.docx**\n- **so-lieu.xlsx**", 2],
  ["Các tệp đã tạo:\n1. bao-cao.docx: bản đầy đủ\n2. tom-tat.pdf: bản rút gọn", 2],
  ["Mình đã tạo các tệp sau:\n- Báo cáo: `bao-cao.docx`\n- Bảng số: `so-lieu.xlsx`", 2],
  ["I created these files:\n\n* report.pdf\n* data.csv", 2],
  ["| Tệp | Trạng thái |\n|---|---|\n| bao-cao.docx | Đã tạo |", 1],
  ["Sau khi phân tích số liệu, mình đã tạo tệp bao-cao.docx cho bạn.", 1],
  ["Nếu bạn cần bản in thì mình đã xuất sẵn, tệp là bao-cao.pdf bên dưới.", 1],
  ["After reviewing the data, I created report.pdf for you.", 1],
  ["Đây là file bao-cao.docx của bạn.", 1],
  ["Dưới đây là tệp Excel **so-lieu.xlsx**.", 1],
  ["Mình gửi bạn file bao-cao.docx nhé.", 1],
  ["bao-cao.docx đã sẵn sàng để tải.", 1],
  ["Báo cáo đã được lưu vào bao-cao.docx.", 1],
  ["Mình đã phân tích số liệu và lưu kết quả vào so-lieu.xlsx.", 1],
  ["Xong rồi! Đã xuất bao-cao.pdf, slide.pptx và so-lieu.csv.", 3],
  ["Mình tạo xong bao-cao.docx rồi.", 1],
  ["Bạn tải bao-cao.docx ở bên dưới nhé.", 1],
  ["You can download report.pdf below.", 1],
  ["Mình đã tạo xong tệp Word cho bạn.", 1],
  ["I've created the Excel file for you.", 1],
  ["Mình đã làm xong video giới thiệu dài 30 giây, bạn tải về ngay bên dưới.", 1],
  ["Mình đã tạo trang-chu.html cho bạn.", 1],
  ["Mình đã lưu cấu hình vào cau-hinh.json.", 1],
  ["Đã ghi nội dung ra ghi-chu.txt.", 1],
  ["Mình đã viết README.md cho dự án.", 1],
  ["Mình đã tạo logo.svg.", 1],
  ["Mình đã viết script phan-tich.py cho bạn.", 1],
  ["Mình chưa làm được bản PDF nhưng đã lưu so-lieu.csv.", 1],
  ["Xong! File của bạn đây: bao-cao.docx", 1],
  ["Báo cáo của bạn đã hoàn thành: bao-cao.docx", 1],
  ["Here's your file: report.pdf", 1],
  ["I've put together report.docx for you.", 1],
  ["Mình đã tạo:\n- `a.docx`\n- `b.xlsx`", 2],
  ["Mình đã chuyển bao-cao.docx sang bao-cao.pdf.", 1],
  ["Hai tệp bao-cao.docx và tom-tat.pdf đã được tạo.", 2],
  ["File Excel đã sẵn sàng, bạn tải về bên dưới.", 1],
];
for (const [t, n] of YES) ok(gap(t).length === n, `bắt: ${line(t)}`, gap(t));

console.log("2. Câu chỉ nhắc tới tệp");
const NO = [
  "Hôm qua anh Nam đã gửi bao-gia.xlsx cho công ty, tổng giá trị là 5 tỷ đồng.",
  "Công ty A đã gửi hop-dong.pdf hôm thứ Hai.",
  "Chị Lan đã cập nhật ke-hoach.xlsx.",
  "Lệnh trên đã xuất dữ liệu ra output.csv.",
  "Trong thư, họ đã đính kèm bang-gia.pdf.",
  "Khách hàng vừa chuyển ho-so.zip sang phòng kế toán.",
  "Nam sent bao-gia.xlsx yesterday, and the total is 5 billion.",
  "Đây là tóm tắt nội dung của hop-dong.docx.",
  "Here is a summary of report.pdf.",
  "Bạn cần tạo thư mục rồi đặt data.csv vào đó.",
  "Khi chạy xong, chương trình tự ghi ket-qua.csv ở thư mục hiện tại.",
  "Ở lượt trước mình đã tạo bao-cao.docx, bạn mở lại ở trên nhé.",
  "Mình đã lưu vào so-lieu.csv chưa?",
  "Mình đã viết ứng dụng bằng Node.js.",
  "Mình đã tạo index.html:\n\n```html\n<h1>Chào</h1>\n```",
  "Mình đã xuất dữ liệu dạng CSV:\n\n```csv\na,b\n1,2\n```",
  "Mình đã đọc bao-cao.docx và tóm tắt các ý chính.",
  "Mình đã làm xong bảng tính lương như sau:\n\n| Tên | Lương |\n|---|---|\n| A | 5 |",
  "Mình đã cập nhật các bước:\n- Mở data.csv\n- Lọc cột B",
  "Tệp data.csv tải tại đây: https://example.com/data.csv.",
  "Email từ Lan: đã gửi hop-dong.pdf cho khách.",
  "Thư của anh Nam có tệp bao-gia.xlsx đính kèm.",
  "Mình đã viết email xong, bạn nhớ đính kèm cv.pdf trước khi gửi.",
  "Mình không thể tạo tệp bao-cao.docx ở đây.",
  "Script sẽ tạo output.csv khi chạy xong.",
  "Theo bao-cao.pdf, doanh thu đã tăng 5%.",
  "The team has attached budget.xlsx to the email.",
  "Mình đã viết xong báo cáo ngắn trong thư, bạn nhớ đính kèm CV.",
  "Các tệp mẫu mình đã soạn:\n- [data.csv](https://example.com/data.csv)",
];
for (const t of NO) ok(!gap(t).length, `bỏ qua: ${line(t)}`, gap(t));

console.log("3. Nói đã sửa tệp gửi kèm hay tệp cũ mà không có bản mới");
{
  const sent = { attached: ["hop-dong.docx"] }, had = { had: (n) => n === "bao-cao-cu.csv" };
  const fixed = "Mình đã sửa hop-dong.docx theo yêu cầu, tải bản mới bên dưới.";
  const again = "Mình đã cập nhật bao-cao-cu.csv với số liệu mới, tải về bên dưới.";
  ok(gap(fixed, sent)[0] === "hop-dong.docx", "tệp gửi kèm: nói đã sửa mà không có tệp nào");
  ok(gap(again, had)[0] === "bao-cao-cu.csv", "tệp lượt trước: nói đã cập nhật mà không có tệp nào");
  ok(!gap(fixed, { ...sent, outs: [{ name: "hop-dong (đã sửa).docx" }] }).length, "có bản mới tên khác: đủ");
  ok(!gap("Mình đã đọc hop-dong.docx, có ba điều khoản cần xem lại.", sent).length, "chỉ đọc tệp gửi kèm");
  ok(!gap("Hợp đồng nằm trong hop-dong.docx bạn đã gửi, đính kèm bên dưới tin nhắn trước.", sent).length,
    "nhắc tới tệp người dùng gửi");
  ok(!gap("Mình đã tạo bao-cao-cu.csv gồm ba cột.", had).length, "kể lại tệp đã giao ở lượt trước");
  const inline = `Mình đã sửa hop-dong.docx, nội dung đầy đủ:\n\n${"Điều khoản này giữ nguyên. ".repeat(40)}`;
  ok(!gap(inline, sent).length, "bản sửa viết trọn trong câu trả lời");
}

console.log("4. Câu trả lời đã viết không mất khi model đáp lời nhắc");
{
  const settle = (text, reply, made = false) => D.settleClaim(D.claimOf(text, { outs: [] }), reply, made);
  const money = "Doanh thu quý 3 là 5 tỷ đồng. Mình đã lưu vào bao-cao.xlsx.";
  const said = settle(money, "Mình chưa lưu được ra tệp Excel vì máy chạy code đang tắt.");
  ok(said.text.startsWith("Doanh thu quý 3 là 5 tỷ đồng.") && !said.text.includes("đã lưu vào")
    && said.text.endsWith("đang tắt."), "giữ số liệu, thay đúng câu nói sai", said);
  const mixed = "Doanh thu tăng mạnh nhờ miền Nam và mình đã lưu vào bao-cao.xlsx.";
  ok(settle(mixed, "Mình chưa lưu được tệp.").text.startsWith(mixed), "câu lẫn nội dung thật: không bỏ");
  const quote = "Mình đã gửi bao-gia.xlsx, tổng 5 tỷ đồng.";
  const about = settle(quote, "Câu trên nói về tệp anh Nam gửi, không phải tệp mình tạo.");
  ok(about.text === quote && about.ok, "model giải thích: giữ nguyên câu gốc", about);
  ok(settle(money, "<keep/>").text === money && settle(money, "<keep/> Câu này đúng rồi.").ok, "<keep/>: giữ nguyên");
  const twice = settle(money, "Doanh thu quý 3 là 5 tỷ đồng. Mình đã lưu vào bao-cao.xlsx.", true);
  ok(twice.text.split("5 tỷ").length === 2, "model chép lại cả câu trả lời: không lặp hai lần", twice);
  const other = settle(money, "Bạn mở Excel rồi dán số liệu vào nhé.");
  ok(other.text.startsWith(money) && other.text.endsWith("vào nhé.") && !other.ok, "đáp lạc đề: không mất câu gốc",
    other);
}

console.log("5. Nối phần viết tiếp");
{
  const j = D.joinCont;
  ok(j("Xem https://example.", "com/tai-lieu") === "Xem https://example.com/tai-lieu", "cắt giữa địa chỉ web");
  ok(j("```python\nos.", "path.join(a)") === "```python\nos.path.join(a)", "cắt giữa đoạn mã");
  ok(j("Mở tệp bao-cao.", "docx là xong") === "Mở tệp bao-cao.docx là xong", "cắt giữa tên tệp");
  ok(j("Doanh thu tăng.", "Chi phí giảm.") === "Doanh thu tăng. Chi phí giảm.", "hai câu văn: có dấu cách");
  const open = '<artifact identifier="a" type="text/html" title="A">';
  const page = `<!doctype html><html><head><title>A</title></head><body>${"<p>Nội dung.</p>".repeat(30)}</body></html>`;
  ok(j(open + page.slice(0, 300), `${open}${page.slice(300)}</artifact>`) === `${open}${page}</artifact>`,
    "model bọc phần tiếp trong thẻ mới: nối vào, không bỏ nửa đầu");
  ok(j(`Mở đầu.\n${open}${page.slice(0, 300)}`, `${open}${page}</artifact>`) === `Mở đầu.\n${open}${page}</artifact>`,
    "model viết lại từ đầu: thay bản dở");
}

console.log("6. Artifact đã đóng thẻ nhưng nội dung bị cụt");
{
  const art = (body, type = "text/html") => D.deliveryGap(
    `<artifact identifier="b" type="${type}" title="Báo cáo">${body}</artifact> Đã làm xong.`, { outs: [] })?.art;
  const page = "<!doctype html><html><head><style>p{color:red}</style></head><body><p>Một</p></body></html>";
  ok(art(page.slice(0, page.indexOf("Một"))) === "Báo cáo", "trang HTML dừng giữa thân trang");
  ok(art("<div>A</div><script>const a = 1; function b() {") === "Báo cáo", "đoạn script chưa đóng");
  ok(art("<svg viewBox='0 0 1 1'><path d='M0", "image/svg+xml") === "Báo cáo", "hình SVG chưa đóng");
  ok(!art(page), "trang đủ");
  ok(!art("<div>Chỉ một mảnh HTML</div>"), "mảnh HTML không có thẻ html");
  ok(!art("<script>const s = '<script>x<\\/script>';</script><p>a</p>"), "chữ script nằm trong chuỗi");
  ok(!art("Tài liệu nói về thẻ <html> và <script>.", "text/markdown"), "tài liệu nhắc tới thẻ");
}
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
