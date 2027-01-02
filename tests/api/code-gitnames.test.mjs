// Git của phiên Levitate (server/codegit.ts): tên tệp có dấu tiếng Việt, đổi tên, tệp đã xóa; không cần GitHub.
import { loadTs } from "../lib/ts.mjs";
import { checks, wsLab } from "../lib/wslab.mjs";

const lab = await wsLab("gitnames");
const { U } = lab;
const { gitOp } = (await loadTs(["server/codegit"]))["server/codegit"];
const { ok, end } = checks();
const user = { id: U, name: "T", email: "t@t" }, D = "s401";
const git = (action, b = {}) => gitOp(user, D, { action, sid: "401", ...b });
const by = (s, p) => s.files.find((f) => f.path === p);
const s = lab.session(401);

ok((await git("status")).git === false, "chưa phải repo");
s.sh("git init -q -b main");
s.put("Báo cáo tuần/mục lục.md", "1\n2\n");
let st = await git("status");
ok(by(st, "Báo cáo tuần/mục lục.md")?.add === 2, "repo chưa có commit: tên có dấu, số dòng tệp mới", st.files);
s.sh("git add -A && git commit -qm x");
s.put("Báo cáo tuần/mục lục.md", "1\n3\n4\n");
s.put('có "ngoặc" và\ttab.txt', "a\n");
s.put("hai\ndòng.txt", "a\n");
st = await git("status");
const f = by(st, "Báo cáo tuần/mục lục.md");
ok(f?.status === "M" && f.add === 2 && f.del === 1, "đếm dòng thêm bớt của tên có dấu", st.files);
ok(by(st, 'có "ngoặc" và\ttab.txt')?.status === "A" && by(st, "hai\ndòng.txt"), "ngoặc, tab, xuống dòng", st.files);
let d = (await git("diff", { path: "Báo cáo tuần/mục lục.md" })).diff;
ok(d.includes("+3") && d.includes("Báo cáo tuần") && !d.includes("\\3"), "diff mở đúng tệp, tên không bị mã hóa", d);
d = (await git("diff", { path: 'có "ngoặc" và\ttab.txt' })).diff;
ok(d.includes("+a"), "diff của tệp mới", d);

s.sh("git add -A && git commit -qm y && git mv 'Báo cáo tuần/mục lục.md' 'đã đổi.md' && echo 5 >> 'đã đổi.md'");
s.sh("git rm -q 'hai\ndòng.txt'");
st = await git("status");
ok(by(st, "đã đổi.md")?.status === "R" && by(st, "đã đổi.md").add === 1, "đổi tên: một mục, đúng số dòng", st.files);
ok(st.files.length === 2 && by(st, "hai\ndòng.txt")?.status === "D", "tệp đã xóa", st.files);
ok((await git("diff", { path: "hai\ndòng.txt" })).diff.includes("-a"), "diff của tệp đã xóa");
s.put(":(glob)*.md", "z\n");
ok((await git("diff", { path: ":(glob)*.md" })).diff.includes("+z"), "tên giống mẫu của git vẫn chỉ là một tệp");
lab.close();
end();
