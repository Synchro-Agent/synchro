// Mốc từng từ của bản đọc (chữ sáng theo tiếng) và nét giọng đo từ bản nghe thử.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "../lib/ts.mjs";

const { "shared/speech/marks": M, "shared/speech/stroke": S } = await loadTs(["shared/speech/marks",
  "shared/speech/stroke"]);
const { wordTimes, lineTimes } = M, { strokeFrom } = S;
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

const RATE = 8000, tone = (hz, sec = 3) => Float32Array.from({ length: RATE * sec }, (_, i) =>
  0.5 * Math.sin((2 * Math.PI * hz * i) / RATE) + 0.2 * Math.sin((4 * Math.PI * hz * i) / RATE));
const mean = (s) => s.reduce((n, x) => n + x[0], 0) / s.length;
test("nét giọng: giọng cao nằm trên giọng trầm, tiếng đều thì nét phẳng", () => {
  const low = strokeFrom(tone(100), RATE), high = strokeFrom(tone(220), RATE);
  assert.equal(low.length, 48);
  assert.ok(mean(low) < 33 && mean(high) > 60, `${mean(low)} ${mean(high)}`);
  assert.ok(Math.max(...low.map((x) => x[0])) - Math.min(...low.map((x) => x[0])) < 6);
});
test("nét giọng: lên giọng thì nét đi lên; không có tiếng thì không có nét", () => {
  let turn = 0;
  const up = Float32Array.from({ length: RATE * 3 }, (_, i) => { turn += (2 * Math.PI * (120 + i / 240)) / RATE;
    return 0.6 * Math.sin(turn); });
  const s = strokeFrom(up, RATE);
  assert.ok(s[44][0] - s[3][0] > 30, JSON.stringify(s));
  assert.deepEqual(strokeFrom(new Float32Array(RATE), RATE), []);
});
