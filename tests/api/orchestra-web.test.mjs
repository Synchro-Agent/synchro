// Thành viên của nhóm Orchestra tìm được web như model trả lời: tìm web luôn bật (không còn nút tắt ở khung soạn, trình
// duyệt không gửi cờ web nữa); quản trị viên tắt quyền tìm web của tài khoản thì thành viên cũng không tìm.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "orch-web-"));
process.env.DATA_DIR = path.join(tmp, "data");
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { authstore: AS, "chat/routing": R } = await loadTs(["authstore", "chat/routing"]);
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)); };

const u = AS.createUser({ email: "team@orch-web.test", name: "Team", verified: true });
const turn = { feature: "chat", messages: [{ role: "user", content: "Tin mới nhất về X?" }], conv: "1" };
ok(R.teamOpts(turn, u).web === true, "lượt chat không có cờ web: thành viên vẫn tìm web");
ok(R.teamOpts({ ...turn, web: false }, u).web === true, "cờ web:false của trình duyệt cũ không tắt tìm web");
const off = { ...u, perms: JSON.stringify({ features: { web: false } }) };
ok(R.teamOpts(turn, off).web === false, "tài khoản bị tắt quyền tìm web: thành viên không tìm web");
ok(R.teamOpts({ ...turn, feature: "code" }, u).web === true, "lượt Code (không workspace) cũng tìm web");

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${fail ? "✗" : "✓"} ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
