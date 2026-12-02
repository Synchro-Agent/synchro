// Luật cho lời xin của view web: hỏi tiếp tục, hiện tấm duyệt, mở / đóng khung (src/main/webasks.ts).
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { RESUME_COOLDOWN_MS, ResumeAsk, Throttle, WebPanels } from "../../src/main/webasks";

test("hỏi tiếp tục: một hộp một lúc, không hỏi khi cửa sổ ẩn, nghỉ sau mỗi lần Hủy", () => {
  const r = new ResumeAsk();
  const t0 = 1_000_000;
  assert.equal(r.refusal("online", true, t0), "not-paused");
  assert.equal(r.refusal("paused", false, t0), "hidden");
  assert.equal(r.refusal("paused", true, t0), null);
  r.begin();
  assert.equal(r.refusal("paused", true, t0), "asking");
  r.end(false, t0);
  // Trang hỏi dồn ngay sau khi người dùng bấm Hủy: bị từ chối tới hết thời gian nghỉ.
  assert.equal(r.refusal("paused", true, t0 + 1), "cooldown");
  assert.equal(r.refusal("paused", true, t0 + RESUME_COOLDOWN_MS - 1), "cooldown");
  assert.equal(r.refusal("paused", true, t0 + RESUME_COOLDOWN_MS), null);
  // Người dùng tự tạm dừng / tiếp tục ở khay hay phím tắt: hết lý do chờ.
  r.begin();
  r.end(false, t0);
  r.reset();
  assert.equal(r.refusal("paused", true, t0 + 1), null);
  // Đồng ý thì không có thời gian nghỉ.
  r.begin();
  r.end(true, t0);
  assert.equal(r.refusal("paused", true, t0 + 1), null);
});

test("trang xin hiện tấm duyệt: tối đa một lần mỗi khoảng", () => {
  const th = new Throttle(1500);
  assert.ok(th.take(0));
  assert.ok(!th.take(1000));
  assert.ok(th.take(1500));
});

test("trang chỉ đóng được khung chính nó mở; khung người dùng tự mở thì giữ nguyên", () => {
  const p = new WebPanels();
  // Khung chưa mở: trang mở được.
  assert.equal(p.decide("terminal", true, null), "show");
  p.changed("terminal");
  p.openedByWeb("terminal");
  assert.equal(p.decide("terminal", true, "terminal"), "hide");
  assert.equal(p.decide("terminal", false, "terminal"), "keep");
  // Người dùng chuyển sang khung khác rồi tự mở lại Terminal (menu, phím tắt): trang không đóng được nữa.
  p.changed("files");
  p.changed("terminal");
  assert.equal(p.decide("terminal", true, "terminal"), "keep");
  // Người dùng tự mở Màn hình: bấm nút của trang không đóng, chỉ giữ nguyên.
  const q = new WebPanels();
  q.changed("computer");
  assert.equal(q.decide("computer", true, "computer"), "keep");
  // Mở khung khác thì luôn được.
  assert.equal(q.decide("terminal", true, "computer"), "show");
});
