// Thẻ trong ghi chú Bộ não: nhận #thẻ thật, bỏ qua mã màu và số.
import { loadTs } from "../lib/ts.mjs";
let pass = 0, fail = 0;
const same = (body, want, name) => {
  const got = tagsIn(body), good = JSON.stringify(got) === JSON.stringify(want);
  good ? pass++ : fail++;
  console.log(good ? "  ✓" : "  ✗", name, good ? "" : JSON.stringify(got));
};
const { "shared/braintags": { tagsIn } } = await loadTs(["shared/braintags"]);

same("Đỏ #ff0000, xanh #0AF, trắng #fff và #ffffff80", [], "mã màu 3, 6, 8 chữ số không phải thẻ");
same("Việc #1 và #2027", [], "số không phải thẻ");
same("Học #ielts ở #mục-tiêu/2027, #IELTS", ["ielts", "mục-tiêu/2027"], "thẻ chữ, có dấu, nhiều cấp, không lặp");
same("#facade #decade #bee", ["facade", "decade", "bee"], "từ tiếng Anh trùng chữ cái mã màu vẫn là thẻ");
same("#2027-kế-hoạch #a1b2", ["2027-kế-hoạch"], "thẻ bắt đầu bằng số; mã màu 4 chữ số bị bỏ");
same("```\n#trong-code\n```\n# Đề mục", [], "khối code và đề mục không tính");
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
