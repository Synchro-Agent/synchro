// Mốc từng từ của bản đọc (chữ sáng theo tiếng).
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "../lib/ts.mjs";

const { "shared/speech/marks": { wordTimes, lineTimes } } = await loadTs(["shared/speech/marks"]);
const align = (text, d = 0.1) => { const c = [...text];
  return { characters: c, character_start_times_seconds: c.map((_, i) => i * d),
    character_end_times_seconds: c.map((_, i) => (i + 1) * d) }; };

test("mốc từng từ nằm đúng chỗ trong chữ gốc", () => {
  const text = "Xin chào  bà Tư.";
  const w = wordTimes(text, align(text));
  assert.deepEqual(w.map(([a, b]) => text.slice(a, b)), ["Xin", "chào", "bà", "Tư."]);
  assert.deepEqual(w[1], [4, 8, 0.4, 0.8]);
});
test("thẻ cảm xúc không phải là từ, dù hãng có trả thẻ hay không", () => {
  const text = "[laughs] Vui quá [whispers] nhé";
  for (const said of [text, "Vui quá nhé"]) {
    assert.deepEqual(wordTimes(text, align(said)).map(([a, b]) => text.slice(a, b)), ["Vui", "quá", "nhé"]);
  }
});
test("chữ của hãng dài hơn một đơn vị UTF-16 không làm lệch mốc", () => {
  const text = "Vui 😀 lắm", w = wordTimes(text, align(text));
  assert.deepEqual(w.map(([a, b]) => text.slice(a, b)), ["Vui", "😀", "lắm"]);
  assert.equal(w[2][2], 0.6);
});
test("thiếu mốc hoặc chữ lệch hẳn thì coi như không có mốc", () => {
  assert.deepEqual(wordTimes("Xin chào", null), []);
  assert.deepEqual(wordTimes("Xin chào", { characters: ["a"], character_start_times_seconds: [] }), []);
  assert.deepEqual(wordTimes("một hai ba bốn", align("năm sáu bảy tám")), []);
});
test("hội thoại: mốc theo từng lượt, giờ tính từ đầu bản", () => {
  const lines = ["Chào bà.", "Chào bà."], all = lines.join("");
  const seg = [{ dialogue_input_index: 0, character_start_index: 0, character_end_index: 8 },
    { dialogue_input_index: 1, character_start_index: 8, character_end_index: 16 }];
  const w = lineTimes(lines, align(all), seg);
  assert.deepEqual(w.map((l) => l[0]), [[0, 4, 0, 0.4], [0, 4, 0.8, 1.2]]);
  assert.deepEqual(lineTimes(lines, align(all), []), []);
});
