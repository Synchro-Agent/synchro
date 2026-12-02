// Trạng thái khóa màn hình lúc app khởi động, đọc từ dòng IOConsoleUsers của `ioreg -n Root -d1`: app mở khi máy
// đang khóa phải tự tạm dừng như khi khóa máy lúc app đang chạy.
import assert from "node:assert/strict";
import test from "node:test";
import { screenLockedIn, screenLockedNow } from "../../src/agent/screenlock";

const session = (uid: number, f: { locked?: boolean; console?: boolean } = {}) => {
  const lock = f.locked === undefined ? "" : `"CGSSessionScreenIsLocked"=${f.locked ? "Yes" : "No"},`;
  return `{"kCGSSessionOnConsoleKey"=${f.console === false ? "No" : "Yes"},"kCGSSessionIDKey"=257,`
    + `"kCGSSessionUserNameKey"="u${uid}",${lock}"kCGSSessionLoginDoneKey"=Yes,"kCGSSessionUserIDKey"=${uid}}`;
};
const ioreg = (...s: string[]) =>
  `+-o Root  <class IORegistryEntry, id 0x100000100>\n    {\n      "IOConsoleLocked" = No\n`
  + `      "IOConsoleUsers" = (${s.join(",")})\n      "IORegistryPlanes" = {}\n    }\n`;

test("màn hình đang khóa: phiên của chính người dùng có CGSSessionScreenIsLocked=Yes", () => {
  assert.equal(screenLockedIn(ioreg(session(501, { locked: true })), 501), true);
});

test("mở khóa, hay chưa từng khóa (macOS không ghi khóa): không tạm dừng", () => {
  assert.equal(screenLockedIn(ioreg(session(501, { locked: false })), 501), false);
  assert.equal(screenLockedIn(ioreg(session(501)), 501), false);
});

test("đổi sang người dùng macOS khác: phiên của mình không còn trước màn hình là khóa", () => {
  const out = ioreg(session(501, { console: false }), session(502, { locked: false }));
  assert.equal(screenLockedIn(out, 501), true);
  assert.equal(screenLockedIn(out, 502), false);
});

test("chỉ xét phiên của đúng uid: uid 50 không khớp phiên của 501, phiên khóa của người khác không tính", () => {
  const out = ioreg(session(501, { locked: true }), session(503, { locked: false }));
  assert.equal(screenLockedIn(out, 50), false);
  assert.equal(screenLockedIn(out, 503), false);
});

test("không có phiên nào (chạy không qua cửa sổ đăng nhập) hay ioreg lạ: không kết luận là khóa", () => {
  assert.equal(screenLockedIn(ioreg(), 501), false);
  assert.equal(screenLockedIn("", 501), false);
  assert.equal(screenLockedIn("rác không phải ioreg", 501), false);
});

test("đọc thật trên máy này trả về true / false, không ném lỗi", async () => {
  assert.equal(typeof (await screenLockedNow()), "boolean");
});
