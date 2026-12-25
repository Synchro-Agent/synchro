// Tách bộ slide thành phần chung và phần của riêng từng slide (shared/decknum.ts): bước kiểm dựa vào đó để chỉ dựng lại
// slide đã đổi.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 400));
};
const { decknum: D } = await loadTs(["decknum"]);

{
  const S = (i, more = "") => `<section class="slide" id="s${i}"><p>Trang ${i}</p>${more}</section>`;
  const page = (...s) => `<html><style>.slide{}</style><body>${s.join("\n")}<footer>x</footer></body></html>`;
  const a = D.deckParts(page(S(1), S(2), S(3)));
  const b = D.deckParts(page(S(1), S(2).replace("Trang 2", "Trang hai"), S(3)));
  ok(a.slides.length === 3 && a.frame === b.frame && a.slides[0] === b.slides[0] && a.slides[1] !== b.slides[1]
    && a.slides[2] === b.slides[2], "đổi chữ một slide: chỉ phần của slide đó khác", [a, b]);
  ok(D.deckParts(page(S(1), S(2, "<style>p{color:red}</style>"), S(3))).frame !== a.frame,
    "CSS nằm trong một slide là phần chung");
  ok(D.deckParts(page(S(1), S(2), S(3)).replace("<footer>x", "<footer>y")).frame !== a.frame,
    "đuôi trang là phần chung");
  ok(D.deckParts(page(S(1), "<!-- <section class=\"slide\">nháp</section> -->", S(2))).slides.length === 2,
    "slide trong chú thích không tính");
  ok(D.deckParts("<p>trang thường</p>").slides.length === 0, "không phải bộ slide: không có phần nào");
}

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
