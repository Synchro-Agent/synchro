// Khung Speech, phần không vẽ: tab của mỗi việc (tabs.ts), chỗ mở lại (place.ts), hội thoại (talk.ts).
// Phần vẽ: tests/ui/speech-frame.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "../lib/ts.mjs";

const { "ui/speech/tabs": T, "ui/speech/place": P, "ui/speech/talk": K } =
  await loadTs(["ui/speech/tabs", "ui/speech/place", "ui/speech/talk"]);
const feats = (...l) => Object.fromEntries(l.map((f) => [f, true]));
const plan = (o = {}) => ({ connected: true, credits: { used: 0, limit: 1000 }, features: feats("tts"), ...o });
const keys = (l) => l.map((t) => t.k);

test("gói không có quyền thì công cụ ẩn; chưa nối hoặc chưa biết gói thì hiện đủ", () => {
  assert.deepEqual(keys(T.openTabs(plan())), ["tts", "mine", "lib"]);
  assert.deepEqual(keys(T.openTabs(plan({ features: feats("stt", "music") }))), ["stt", "stems", "music", "vmusic"]);
  for (const p of [null, plan({ connected: false })]) assert.equal(T.openTabs(p).length, T.TABS.length);
});
test("công cụ mới từ danh mục có tab riêng, mở đúng theo mã", () => {
  const tabs = T.openTabs(plan(), [{ id: "lips", name: "Khớp môi" }, { id: "check", name: "Nhận ra tiếng AI" }]);
  assert.equal(T.tabOf(tabs, "more", "check").name, "Nhận ra tiếng AI");
});
test("mục con lạ thì về tab đầu của công cụ; trang chính cũ là Văn bản", () => {
  assert.equal(T.tabOf(T.TABS, "stt", "align").k, "align");
  assert.equal(T.tabOf(T.TABS, "stt", "khong-co").k, "stt");
  assert.equal(T.tabOf(T.TABS, "home").k, "tts");
});
test("quá năm công cụ thì bốn tên và Thêm; công cụ đang mở luôn đứng trong hàng", () => {
  const six = ["a", "b", "c", "d", "e", "f"].map((k) => ({ k }));
  assert.deepEqual(keys(T.split(six, "a", false).rest), ["e", "f"]);
  const far = T.split(six, "f", false);
  assert.deepEqual([keys(far.head), keys(far.rest)], [["a", "b", "c", "f"], ["d", "e"]]);
  assert.deepEqual([T.split(six.slice(0, 5), "a", false).rest, T.split(six, "a", true).rest], [[], []]);
});
test("bấm lại một việc thì mở công cụ lần trước ở việc đó, không còn thì công cụ đầu", () => {
  assert.equal(P.doorOf(T.TABS, "edit").k, "changer");
  P.visit(T.TABS.find((t) => t.k === "dub"));
  assert.equal(P.doorOf(T.TABS, "edit").k, "dub");
  assert.equal(P.doorOf(T.TABS.filter((t) => t.k !== "dub"), "edit").k, "changer");
});

const v = (id) => K.voiceNamed(id, id.toUpperCase());
test("bỏ một người nói: lượt của họ về người đầu, người sau lùi một", () => {
  const l = [0, 1, 2, 1].map((sp, id) => ({ id, sp, text: "x" }));
  assert.deepEqual(K.dropSpeaker(l, 1).map((x) => x.sp), [0, 0, 1, 0]);
});
test("bản đã tạo chỉ khớp khi đúng câu và đúng giọng; câu trống không tính", () => {
  const said = [{ text: "Chào", voice_id: "a" }, { text: "Ừ", voice_id: "b" }];
  const now = [{ id: 1, sp: 0, text: "Chào " }, { id: 2, sp: 1, text: "Ừ" }, { id: 3, sp: 0, text: " " }];
  assert.ok(K.sameTalk(said, now, [v("a"), v("b")]));
  assert.ok(!K.sameTalk(said, now, [v("b"), v("a")]));
  assert.ok(!K.sameTalk(said, now.slice(0, 1), [v("a"), v("b")]));
});
test("mỗi người một làn: số lượt và các khoảng người đó nói", () => {
  const w = (a, b) => [[0, 1, a, a + .2], [2, 3, b - .2, b]];
  const said = [{ voice_id: "a", name: "An", text: "" }, { voice_id: "b", name: "Bình", text: "" },
    { voice_id: "a", name: "An", text: "" }];
  assert.deepEqual(K.whoOf(said, [w(0, 2), w(2, 3), w(3, 5)]), [
    { id: "a", name: "An", turns: 2, segs: [[0, 2], [3, 5]] }, { id: "b", name: "Bình", turns: 1, segs: [[2, 3]] }]);
});
