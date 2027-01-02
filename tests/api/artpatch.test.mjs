// Bản người dùng tự chỉnh artifact đi vào đoạn chat thành một phiên bản: đọc lại bằng đúng đường của mọi câu trả lời thì
// phải ra đúng từng ký tự, kể cả đoạn lặp lại nhiều lần; chỉnh dở mà artifact có bản mới thì đặt được lên bản mới.
// Chạy tay: node tests/api/artpatch.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 600)); };
const M = await loadTs(["ui/artpatch", "ui/mdblocks", "shared/artifacts", "shared/vfs"]);
const { editedArtifact, rebase } = M["ui/artpatch"], { mdBlocks, setBlock } = M["ui/mdblocks"];
const { splitArtifacts } = M["shared/artifacts"], { resolveArt } = M["shared/vfs"];
const art = (content, type = "html") => ({ ident: "trang", title: "Trang \"nhà\" & quán", type, lang: null, content, complete: true });
/** Đọc lại như khi mở đoạn chat: phiên bản trước rồi tới câu trả lời vừa thêm. */
const back = (a, text) => {
  const seg = splitArtifacts(`Đã lưu.\n\n${text}`).find((s) => s.kind === "art").art;
  return resolveArt({ ...a, v: 1 }, seg);
};
const page = readFileSync("tests/fixtures/visualedit/plain/index.html", "utf8").replace(/\n$/, "");
{
  const after = page.replace(/<h1([^>]*)>[^<]*/, "<h1$1>Tiêu đề mới"), a = art(page), text = editedArtifact(a, after), v = back(a, text);
  ok(after !== page && v.content === after && v.v === 2, "đổi một chỗ: đọc lại đúng từng ký tự, thành phiên bản 2", v);
  ok(text.includes('mode="patch"') && text.length < after.length, "chỉ gửi phần đổi", text);
  ok(!v.fix?.failed.length && v.title === a.title && v.type === "html", "giữ tên và loại", v);
}
{
  const rows = Array.from({ length: 12 }, () => "  <li>\n    <b>Mục</b>\n  </li>").join("\n");
  const src = `<ul>\n${rows}\n</ul>\n<p>cuối</p>`, L = src.split("\n");
  L[17] = "    <b>Mục riêng</b>";
  const v = back(art(src), editedArtifact(art(src), L.join("\n")));
  ok(v.content === L.join("\n"), "đoạn lặp giống hệt nhau: đúng mục đã chỉnh", v.content);
}
{
  const far = page.split("\n");
  far[2] = `${far[2]}  `; far[far.length - 2] = `${far[far.length - 2]}<!-- x -->`;
  const v = back(art(page), editedArtifact(art(page), far.join("\n")));
  ok(v.content === far.join("\n"), "hai chỗ xa nhau, có khoảng trắng cuối dòng", v.content.length);
}
{
  const one = "<svg viewBox='0 0 10 10'><rect width='4' height='4' fill='red'/></svg>", two = one.replace("red", "blue");
  const text = editedArtifact(art(one, "svg"), two), v = back(art(one, "svg"), text);
  ok(v.content === two && text.includes('type="image/svg+xml"') && v.title === art("").title, "nội dung một dòng: gửi cả bản mới", text);
}
{
  const src = "a\nb\nc\nd\ne\nf\ng\nh\ni\nj", mine = src.replace("b", "B"), late = src.replace("i", "I");
  ok(rebase(src, mine, late) === src.replace("b", "B").replace("i", "I"), "bản mới sửa chỗ khác: giữ cả hai", rebase(src, mine, late));
  ok(rebase(src, mine, src.replace("b", "khác hẳn")) === null, "bản mới sửa đúng chỗ đó: không ghi đè");
  ok(rebase(src, mine, src) === mine, "không có bản mới: y nguyên");
}
{
  const md = "# Tiêu đề\n\nĐoạn một\ndòng hai\n\n- a\n\n  thêm của a\n- b\n\n```js\nconst x = 1;\n\nconst y = 2;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n";
  const bs = mdBlocks(md), said = bs.map((b) => md.slice(b.from, b.to));
  ok(said.length === 5 && said[2] === "- a\n\n  thêm của a\n- b" && said[3].startsWith("```js") && said[3].endsWith("```"),
    "tài liệu chia đúng khối: danh sách có dòng trống, khối mã có dòng trống", said);
  const next = setBlock(md, bs[1], "Đoạn mới");
  ok(next === md.replace("Đoạn một\ndòng hai", "Đoạn mới"), "sửa một đoạn: phần khác y nguyên", next);
  ok(setBlock(md, bs[1], " ") === md.replace("Đoạn một\ndòng hai\n\n", ""), "xóa một đoạn: không để lại hai dòng trống");
  const crlf = "a\r\n\r\nb\r\n", cb = mdBlocks(crlf);
  ok(setBlock(crlf, cb[0], "A") === "A\r\n\r\nb\r\n", "giữ kiểu xuống dòng của tệp", cb);
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
