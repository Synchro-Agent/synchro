// Cắt phần đã xong của bộ slide đang viết (shared/deckpartial.ts): dừng ở đâu trong tệp thì phần trả về vẫn là một
// trang trọn vẹn, không nửa thẻ, không nửa script.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 400));
};
const { partialDeck } = (await loadTs(["deckpartial"])).deckpartial;
const HEAD = "<!doctype html><html><head><style>.slide{width:1280px} /* </section> */</style></head><body>";
const S = (i, in_ = "") => `<section class="slide cover">Trang ${i}${in_}</section>`;

const two = HEAD + S(1) + S(2);
ok(partialDeck(two)?.n === 2 && partialDeck(two).html === two, "hai slide xong: lấy trọn");
ok(partialDeck(`${two}<section class="slide">Trang 3 đang vi`)?.html === two, "slide thứ ba đang viết: bỏ phần dở");
ok(partialDeck(`${two}<section cla`)?.html === two, "đứt giữa thẻ mở");
ok(partialDeck(`${two}</sect`)?.html === two, "đứt giữa thẻ đóng");
ok(partialDeck(`${two}<section class="slide">3<script>const a = "</section>`)?.n === 2,
  "đứt giữa script: thẻ trong script không tính");
ok(partialDeck(`${two}<!-- <section class="slide">x</section>`)?.n === 2, "đứt giữa chú thích: không tính");
ok(partialDeck(`${HEAD}${S(1, "<script>x = '</section>'</script>")}${S(2)}`)?.n === 2,
  "script đã đóng trong slide: bỏ qua phần thân");
ok(partialDeck(`${HEAD}${S(1, "<section>con</section>")}${S(2)}`)?.n === 2,
  "section lồng trong slide không tính là slide");
ok(partialDeck("<style>.slide{width:1280px") === null, "chưa đóng khối style: chưa xem được");
ok(partialDeck(`<style>.a{}${S(1)}${S(2)}`) === null, "style chưa đóng nuốt hết phần sau: chưa xem được");
ok(partialDeck(HEAD + S(1)) === null, "mới một slide: chưa phải bộ slide");
ok(partialDeck(`${HEAD}<section class="hero">a</section><section class="slideshow">b</section>`) === null,
  "trang web có section: không phải bộ slide");
ok(partialDeck("") === null && partialDeck("graph TD; A-->B") === null, "không phải HTML");
// Mọi điểm cắt của một bộ slide: số slide chỉ tăng, và phần trả về luôn kết thúc ở thẻ đóng slide.
const deck = `${two}${S(3, "<script>let i = 1 < 2;</script>")}<!-- hết -->${S(4)}</body></html>`;
let prev = 0, bad = null;
for (let i = 0; i <= deck.length && !bad; i++) {
  const p = partialDeck(deck.slice(0, i));
  if ((p?.n ?? 0) < prev || (p && !p.html.endsWith("</section>"))) bad = { i, p };
  prev = p?.n ?? prev;
}
ok(!bad && prev === 4, `cắt ở ${deck.length} chỗ: không bao giờ lùi hay hở thẻ`, bad);
const big = HEAD + Array.from({ length: 40 }, (_, i) => S(i, "chữ ".repeat(3000))).join("");
const t0 = performance.now();
partialDeck(big);
const ms = performance.now() - t0;
ok(ms < 100, `bộ slide ${Math.round(big.length / 1000)} nghìn ký tự đọc nhanh`, ms);
console.log(`${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
