// Quyết định hạ / lên mức hiệu ứng của Levitate theo nhịp khung hình đo được ở từng máy (ui/codespace/smooth.ts), với
// nhịp khung hình giả lập. Chạy: node tests/api/levitate-smooth.test.mjs (không cần Synchro giả lập).
import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "../lib/ts.mjs";

const { "ui/codespace/smooth": S } = await loadTs(["ui/codespace/smooth"]);
const MIN = 60_000, DAY = 86_400_000;
/** Một lần đo 1,2 giây ở máy có khung hình dài ms, luồng chính bận work ms mỗi khung. */
const at = (ms, work = ms * 0.8) => S.sampleOf(Array(Math.round(1200 / ms)).fill(ms),
  Array(Math.round(1200 / ms)).fill(work));
/** Dùng máy trong một khoảng: mỗi 4 giây một lần đo; trả về các lần đổi nấc. */
function use(st, now, span, sample) {
  const steps = [];
  let seen = [];
  for (const end = now + span; now < end; now += 4000) {
    seen = [...seen, typeof sample === "function" ? sample(st) : sample].slice(-12);
    const n = S.decide(st, seen, now);
    if (n) { st = n; steps.push(n.lv); seen = []; }
  }
  return { st, now, steps };
}
const T0 = 1_800_000_000_000;

test("máy khỏe giữ đủ hiệu ứng, ở màn 60 lẫn 120 Hz", () => {
  for (const ms of [16.7, 8.3]) assert.deepEqual(use(S.FRESH, T0, 30 * MIN, at(ms)).steps, []);
});

test("một lần khựng không làm hạ mức", () => {
  let i = 0;
  assert.deepEqual(use(S.FRESH, T0, 10 * MIN, () => at(i++ % 4 < 2 ? 40 : 16.7)).steps, []);
});

test("trễ kéo dài thì hạ một nấc, đủ mượt thì dừng ở đó", () => {
  const r = use(S.FRESH, T0, 8 * MIN, (s) => at(s.lv ? 18 : 40));
  assert.deepEqual(r.steps, [1]);
});

test("vẫn rất chậm ở nấc 1 thì mới tắt hiệu ứng động", () => {
  assert.deepEqual(use(S.FRESH, T0, 8 * MIN, at(50)).steps, [1, 2]);
});

test("30 khung mỗi giây vì luồng chính làm không kịp thì tắt gợn sóng", () => {
  assert.deepEqual(use(S.FRESH, T0, 8 * MIN, (s) => (s.lv < 2 ? at(33.3, 30) : at(16.7, 9))).steps, [1, 2]);
});

test("trình duyệt tiết kiệm pin khóa 30 khung mỗi giây không làm mất hiệu ứng", () => {
  assert.deepEqual(use(S.FRESH, T0, 60 * MIN, at(33.3, 8)).steps, [1]);
});

test("chậm do một việc khác đã xong thì máy lên lại đủ hiệu ứng", () => {
  const slow = use(S.FRESH, T0, MIN / 2, at(40));
  assert.equal(slow.st.lv, 1);
  const r = use(slow.st, slow.now, 20 * MIN, at(16.7, 3));
  assert.deepEqual(r.steps, [0]);
});

test("máy yếu thật không bị đổi qua đổi lại: mỗi lần thử lên cách xa dần", () => {
  // Nhẹ thì dư sức, đủ hiệu ứng thì trễ.
  const r = use(S.FRESH, T0, 6 * DAY, (s) => (s.lv ? at(16.7, 3) : at(40)));
  assert.ok(r.steps.length <= 7, `đổi ${r.steps.length} lần trong 6 ngày`);
  assert.equal(r.st.lv, 1);
});

test("không dư sức rõ ràng thì sau một tuần chạy ổn mới thử lại", () => {
  const st = { ...S.FRESH, lv: 1, at: T0, next: T0 + 10 * MIN };
  assert.deepEqual(use(st, T0, DAY, at(16.7, 12)).steps, []);
  assert.deepEqual(use(st, T0 + 8 * DAY, 2 * MIN, at(16.7, 12)).steps, [0]);
});

test("người dùng đã tự chọn thì không can thiệp", () => {
  assert.deepEqual(use({ ...S.FRESH, own: true }, T0, 30 * MIN, at(60)).steps, []);
});

test("mỗi nấc giữ thứ người dùng đã tắt, nấc 0 trả đúng cấu hình của tài khoản", () => {
  const file = { performanceMode: "balanced", homeRipple: true, convRipple: "full" };
  assert.deepEqual(S.patchOf(0, file), file);
  assert.deepEqual(S.patchOf(1, file), { ...file, performanceMode: "performance" });
  assert.deepEqual(S.patchOf(2, file), { performanceMode: "performance", homeRipple: false, convRipple: "off" });
  assert.equal(S.patchOf(1, { ...file, homeRipple: false }).homeRipple, false);
});

test("nhận ra lần lưu cài đặt về mức hiệu ứng, bỏ qua lần khác", () => {
  assert.deepEqual(S.picked('{"id":1,"key":"performanceMode","value":"balanced"}'), { performanceMode: "balanced" });
  assert.deepEqual(S.picked('{"action":"patch-batch","entries":{"ripple":"on","palette":"warm"}}'),
    { homeRipple: true });
  assert.deepEqual(S.picked('{"key":"ripple","value":"off"}'), { homeRipple: false });
  assert.equal(S.picked('{"key":"palette","value":"warm"}'), null);
  assert.equal(S.picked("không phải JSON"), null);
});
