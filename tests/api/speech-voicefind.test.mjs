// Tìm giọng (ui/speech/voicefind.ts): nhận ra Voice ID, vùng của giọng Việt, bộ lọc và chữ tìm.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "../lib/ts.mjs";

const { "ui/speech/voicefind": F } = await loadTs(["ui/speech/voicefind"]);
const voice = (o) => ({ id: "x", name: "Mai Anh", desc: "Ấm, chậm rãi", lang: "Tiếng Việt", langCode: "vi",
  accent: "Northern", gender: "Nữ", age: "Trẻ", use: "Kể chuyện", category: "premade", preview: null, mine: true, ...o });

test("Voice ID là chuỗi chữ số dài; tên giọng, câu có dấu cách thì không", () => {
  assert.ok(F.looksLikeId(" 21m00Tcm4TlvDq8ikWAM "));
  for (const x of ["Mai Anh", "giọng nữ miền Bắc", "short", "https://elevenlabs.io/voice", ""]) assert.ok(!F.looksLikeId(x), x);
});
test("vùng đọc được từ nhãn tiếng Anh, tiếng Việt, tên thành phố", () => {
  assert.equal(F.regionOf(voice({ accent: "Hanoi" })), "north");
  assert.equal(F.regionOf(voice({ accent: "Ho Chi Minh" })), "south");
  assert.equal(F.regionOf(voice({ accent: "", desc: "Giọng miền Nam" })), "south");
  assert.equal(F.regionOf(voice({ accent: "Central" })), "");
});
test("vùng hiện bằng tiếng Việt; nhãn lạ và miền Nam nước Mỹ để nguyên", () => {
  assert.equal(F.placeOf(voice()), "Miền Bắc");
  assert.equal(F.placeOf(voice({ accent: "vi-northern" })), "Miền Bắc");
  assert.equal(F.placeOf(voice({ accent: "american", langCode: "en" })), "Mỹ");
  assert.equal(F.placeOf(voice({ accent: "Southern", langCode: "en" })), "Southern");
  assert.equal(F.placeOf(voice({ accent: "Đà Nẵng" })), "Đà Nẵng");
});
test("bộ lọc: từng điều kiện và nhiều điều kiện cùng lúc", () => {
  const f = (o) => ({ ...F.NO_FILTER, ...o });
  assert.ok(F.voiceFits(voice(), f({ chip: "female", age: "young", use: "Kể chuyện", kind: "premade" })));
  assert.ok(!F.voiceFits(voice(), f({ chip: "male" })));
  assert.ok(!F.voiceFits(voice(), f({ chip: "own" })));
  assert.ok(F.voiceFits(voice({ category: "cloned" }), f({ chip: "own", kind: "cloned" })));
  assert.ok(!F.voiceFits(voice({ langCode: "en-US" }), f({ chip: "vi" })));
  assert.ok(F.voiceFits(voice({ langCode: "en-US" }), f({ chip: "en" })));
  assert.ok(F.voiceFits(voice({ category: "professional", lib: true }), f({ kind: "library" })));
});
test("chữ tìm: mọi chữ phải có, thứ tự không quan trọng", () => {
  assert.ok(F.voiceMatches(voice(), "nữ mai"));
  assert.ok(!F.voiceMatches(voice(), "mai nam"));
  assert.ok(F.voiceMatches(voice(), "  "));
  assert.ok(F.voiceMatches(voice({ name: "Bác Sáu" }), "bac sau"), "gõ không dấu vẫn tìm ra");
  assert.ok(!F.voiceMatches(voice({ name: "Bác Sáu" }), "bạc"), "gõ có dấu thì phải đúng dấu");
});
