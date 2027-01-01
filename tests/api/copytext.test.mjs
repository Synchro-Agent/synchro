// Chép câu trả lời: người dán nhận chữ như đang đọc, không nhận mã artifact, khối bản sửa hay JSON của thẻ hỏi lại; và
// chỉ báo "đã sao chép" khi trình duyệt đã chép thật.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 600));
};
const { "ui/copytext": C } = await loadTs(["ui/copytext"]);
const titles = { "bao-cao": "Báo cáo quý 3" };
const of = (t) => C.answerText(t, (id) => titles[id]);

const patch = `Mình đã đổi tiêu đề.

<artifact identifier="bao-cao" mode="patch">
<<<<<<< SEARCH
<h1>Cũ</h1>
=======
<h1>Mới</h1>
>>>>>>> REPLACE
</artifact>

Bạn xem lại nhé.`;
ok(of(patch) === "Mình đã đổi tiêu đề.\n\n[Báo cáo quý 3]\n\nBạn xem lại nhé.", "bản sửa thành tên sản phẩm", of(patch));
const full = `Đây:\n<artifact identifier="x" type="text/html" title="Trang chủ"><h1>a</h1></artifact>`;
ok(of(full) === "Đây:\n\n[Trang chủ]", "artifact mới thành tên của nó", of(full));
ok((of(full + full).match(/Trang chủ/g) ?? []).length === 1, "một sản phẩm viết hai lần chỉ nêu tên một lần");
ok(of("Chưa có tên <artifact identifier=\"la\" mode=\"patch\">z</artifact>").endsWith("[la]"), "không rõ tên thì dùng mã");
const code = "Chạy:\n\n```js\nconst a = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |";
ok(of(code) === code, "khối code và bảng giữ nguyên", of(code));
const ask = "Bạn muốn kiểu nào?\n\n```ask\n{\"questions\":[{\"q\":\"Phong cách?\",\"options\":[\"Tối giản\",\"Sôi động\"]}]}\n```";
ok(of(ask) === "Bạn muốn kiểu nào?\n\nPhong cách?\n- Tối giản\n- Sôi động", "thẻ hỏi lại thành câu hỏi đọc được", of(ask));
ok(of("```ask\n{hỏng\n```") === "```ask\n{hỏng\n```", "thẻ hỏi lại hỏng thì giữ nguyên");

const said = [];
const clip = (fn) => Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: fn && { writeText: fn } } });
clip(async () => {});
ok(await C.copySay("a", (m) => said.push(m), "Đã chép") && said.at(-1) === "Đã chép", "chép được thì báo đã chép");
clip(async () => { throw new Error("NotAllowedError"); });
ok(!(await C.copySay("a", (m) => said.push(m), "Đã chép")) && said.at(-1) === C.NO_COPY, "bị từ chối thì nói thật", said);
clip(null);
ok(!(await C.copySay("a", (m) => said.push(m), "Đã chép")) && said.at(-1) === C.NO_COPY, "trình duyệt không có bộ nhớ tạm", said);
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
