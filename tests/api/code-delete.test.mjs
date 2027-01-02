// Xóa phiên Levitate (server/codestore.ts): đã xóa là xóa hẳn, không bản lưu hay lượt nền nào làm phiên sống lại.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { checks } from "../lib/wslab.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-codedel-"));
process.env.DATA_DIR = tmp;
process.env.DATA_KEY = "code-delete-key";
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
const m = await loadTs(["server/codestore", "server/authstore", "server/prwork"]);
const C = m["server/codestore"], P = m["server/prwork"];
const { ok, end } = checks();
const u = m["server/authstore"].createUser({ email: "a@del.test", name: "A", verified: true });
const node = (id) => ({ id, parent: 0, user: "x", ai: "y", done: true });
const row = (id) => C.listSessions(u.id).find((s) => s.id === id);

C.putSession(u.id, 1, { title: "Một", data: { nodes: [node(1)] } });
C.trackPr(u.id, 1, { repo: "a/b", number: 1 });
C.deleteSession(u.id, 1);
ok(row(1).deleted && C.getSession(u.id, 1).data === null && !C.prsOf(u.id, 1).length,
  "xóa: mất nội dung, thôi theo dõi PR");
let r = C.putSession(u.id, 1, { title: "Một", data: { nodes: [node(1), node(2)] }, base: Date.now() });
ok(r.gone && row(1).deleted && C.getSession(u.id, 1).data === null, "thiết bị còn mở phiên lưu lên: từ chối và báo", r);
C.saveTurn(u.id, 1, node(3), "Một");
C.appendNode(u.id, 1, { user: "nền", ai: "", done: false });
C.patchSession(u.id, 1, { running: true, state: "review", archived: true });
ok(row(1).deleted && !row(1).running && row(1).state === null && C.getSession(u.id, 1).data === null,
  "lượt nền kết thúc muộn không làm phiên sống lại", row(1));
const at = row(1).updated;
C.patchSession(u.id, 1, { title: "đổi" });
ok(row(1).updated === at, "không gửi lại dấu xóa cho mọi thiết bị mỗi lần có người gọi");

C.deleteSession(u.id, 2);
r = C.putSession(u.id, 2, { title: "Hai", data: { nodes: [node(1)] } });
ok(r.gone && row(2).deleted, "xóa trước khi bản lưu đầu tiên kịp tới: vẫn là đã xóa", r);
C.putSession(u.id, 3, { title: "Ba", data: { nodes: [node(1)] } });
ok(!row(3).deleted && C.getSession(u.id, 3).data.nodes.length === 1, "phiên khác không bị ảnh hưởng");

const ac = new AbortController(), other = new AbortController();
P.holdPrFix(u.id, 5, ac);
P.holdPrFix(u.id, 6, other)();
P.stopPrFix(u.id, 5);
P.stopPrFix(u.id, 6);
ok(ac.signal.aborted && !other.signal.aborted, "xóa phiên dừng lượt tự sửa pull request đang chạy");
end();
