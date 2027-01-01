// Bản chép lời (ui/speech/transcript.ts): gộp từ thành lượt nói, vị trí từng từ, che tên, phụ đề và mốc giờ.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "../lib/ts.mjs";

const { "ui/speech/transcript": T } = await loadTs(["ui/speech/transcript"]);
const w = (t, s, e, sp = "a", k = 1) => ({ t, s, e, sp, k });
const gap = (s, sp = "a") => w(" ", s, s, sp, 0);

test("đổi người nói hoặc nghỉ hơn 1,2 giây thì sang lượt mới, dấu cách đầu lượt bị bỏ", () => {
  const l = T.turnsOf({ text: "", words: [w("Chào", 0, .4), gap(.4), w("bạn.", .5, .9), gap(.9), w("Ừ", 1, 1.2, "b"),
    gap(1.2, "b"), w("nhé", 3, 3.4, "b")] });
  assert.deepEqual(l.map((x) => [x.who, x.text, x.s, x.e]),
    [["a", "Chào bạn.", 0, .9], ["b", "Ừ", 1, 1.2], ["b", "nhé", 3, 3.4]]);
});
test("vị trí từng từ trỏ đúng chữ trong lượt", () => {
  const [t] = T.turnsOf({ text: "", words: [w(" Xin", 0, .3), gap(.3), w("chào", .4, .8)] });
  assert.equal(t.text, "Xin chào");
  assert.deepEqual(t.words.map(([a, b]) => t.text.slice(a, b)), ["Xin", "chào"]);
});
test("bản không có mốc giờ: mỗi dòng một lượt; phần nói tính theo số chữ", () => {
  const l = T.turnsOf({ text: "x", lines: [{ who: "me", text: "abc" }, { who: "ai", text: "abcdefghi" }] });
  assert.equal(l.length, 2);
  assert.equal(T.shares(l).get("ai"), .75);
  assert.equal(T.turnsOf({ text: "cả bài" })[0].text, "cả bài");
});
test("phần thời gian mỗi người nói cộng lại bằng 1", () => {
  const s = T.shares(T.turnsOf({ text: "", words: [w("a", 0, 3), w("b", 3, 4, "b")] }));
  assert.equal(s.get("a"), .75);
  assert.equal(s.get("b"), .25);
});
test("che tên: thay đúng chỗ, cùng vị trí thì lấy tên dài hơn, chữ thường giữ nguyên", () => {
  const e = [{ text: "Lan", entity_type: "first_name" }, { text: "Lan Anh", entity_type: "full_name" },
    { text: "", type: "x" }];
  assert.equal(T.hidden("Chị Lan Anh gặp Lan.", e), "Chị [full name] gặp [first name].");
  assert.deepEqual(T.pieces("không có", e, false), [{ text: "không có" }]);
});
test("SRT, VTT và chữ thường ghi tên người và mốc giờ đúng dạng", () => {
  const c = [{ s: 0, e: 1.5, text: "Chào", who: "Lan" }, { s: 3661.25, e: 3662, text: "Hết" }];
  assert.equal(T.srt(c), "1\n00:00:00,000 --> 00:00:01,500\nLan: Chào\n\n2\n01:01:01,250 --> 01:01:02,000\nHết\n");
  assert.ok(T.vtt(c).startsWith("WEBVTT\n\n00:00:00.000 --> 00:00:01.500\n<v Lan>Chào\n"));
  assert.equal(T.plainText(c), "Lan: Chào\n\nHết");
});
test("phụ đề từ lời đã khớp: bảy từ hoặc tới dấu câu", () => {
  const l = T.cuesOf("một hai ba bốn năm sáu bảy tám chín. mười".split(" ").map((t, i) => ({ t, s: i, e: i + 1 })));
  assert.deepEqual(l.map((x) => x.text), ["một hai ba bốn năm sáu bảy", "tám chín.", "mười"]);
});
test("từ đã khớp nằm đúng chỗ trong đoạn dán, từ lạ không kéo lệch từ sau", () => {
  const text = "Một hai, một ba";
  const l = T.placeWords(text, [{ t: "Một", s: 0, e: 1 }, { t: "zzz", s: 1, e: 2 }, { t: "một", s: 2, e: 3 }]);
  assert.deepEqual(l.map(([a, b]) => [a, text.slice(a, b)]), [[0, "Một"], [9, "một"]]);
});
test("phút:giây ra giây, sai thì 0", () => {
  assert.deepEqual(["1:30", "90", "1:02:03", "", "a:1", "-5"].map(T.secOf), [90, 90, 3723, 0, 0, 0]);
});
