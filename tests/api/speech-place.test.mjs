// Khung Speech, phần không vẽ: các công cụ và nhóm (tabs.ts), chỗ mở lại (place.ts), hội thoại (talk.ts).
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
test("mọi công cụ thuộc đúng một nhóm có tên, hoặc nằm ở trang Giọng; khóa và tên không trùng", () => {
  const groups = T.GROUPS.map((g) => g.k);
  assert.deepEqual(T.TABS.filter((t) => !groups.includes(t.group) && t.group !== "voice"), []);
  assert.equal(new Set(keys(T.TABS)).size, T.TABS.length);
  assert.equal(new Set(T.TABS.map((t) => t.name)).size, T.TABS.length);
  for (const t of T.TABS) assert.equal(T.pageOf(t.tool), t.group === "voice" ? "voices" : "tools");
});
test("công cụ mới từ danh mục có hàng riêng, mở đúng theo mã", () => {
  const tabs = T.openTabs(plan(), [{ id: "lips", name: "Khớp môi" }, { id: "check", name: "Nhận ra tiếng AI" }]);
  assert.equal(T.tabOf(tabs, "more", "check").name, "Nhận ra tiếng AI");
  assert.equal(tabs.at(-1).group, "fix");
});
test("mục con lạ hay bỏ trống thì mở công cụ mang tên đó; hai trang danh sách không là công cụ nào", () => {
  assert.equal(T.tabOf(T.TABS, "stt", "align").k, "align");
  assert.equal(T.tabOf(T.TABS, "stt", "khong-co").k, "stt");
  assert.equal(T.tabOf(T.TABS, "music").k, "music");
  assert.equal(T.tabOf(T.TABS, "studio").k, "podcast");
  assert.equal(T.tabOf(T.TABS, "home"), undefined);
  assert.deepEqual(["home", "made", "voices", "create"].map(T.pageOf), ["tools", "made", "voices", "voices"]);
});
test("từ Đã tạo hay Giọng về Công cụ: đúng công cụ đang làm dở; mở danh sách thì thôi nhớ", () => {
  assert.equal(P.doorOf().tool, "home");
  P.visit("studio", "book"); P.visit("made"); P.visit("voices", "lib"); P.visit("changes");
  assert.deepEqual(P.doorOf(), { tool: "studio", sub: "book" });
  P.visit("home");
  assert.equal(P.doorOf().tool, "home");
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
