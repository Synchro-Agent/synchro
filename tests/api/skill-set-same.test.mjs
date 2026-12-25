// Bộ skill của một lượt chat (skillSet): cùng một câu thì lượt nào cũng nhận đúng một gợi ý, và thứ người dùng vừa đổi
// (skill mới, nhãn mục, skill bật cho dự án) có mặt ngay ở lượt kế tiếp. Tự chạy được, không cần máy chủ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { seedOwn, seedSkills } from "../lib/skillkho.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 1500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-same-"));
Object.assign(process.env, { DATA_DIR: tmp, DATA_KEY: "k", SKILLS_DIR: path.join(tmp, "skills") });

try {
  const m = await loadTs(["server/chat/routing", "authstore", "skillstudio", "skillstore"]);
  const { skillSet } = m["server/chat/routing"], A = m.authstore;
  const user = (n) => A.createUser({ email: `${n}@same.test`, name: n, verified: true });
  const u = user("a");
  seedSkills(A.db(), { every: 9 });
  const ask = async (text, body = {}, who = u) => {
    const r = await skillSet(who, { skills: true, ...body }, [{ role: "user", content: text }], null, null);
    return JSON.stringify([r.route, r.prefer, r.ownSuggested]);
  };

  console.log("1. Lượt sau nhận đúng gợi ý như lượt đầu");
  const texts = ["phân tích dữ liệu bán hàng trong file excel", "Audit bảo mật cho API",
    "dùng thư viện Sales để làm giúp tôi", "Use the privacy-legal library to design a report",
    "Use the commercial-legal library to design a report", "dùng thư viện project-artifact để làm giúp tôi",
    "viết bài blog chuẩn SEO về du lịch Đà Nẵng"];
  const first = [];
  // Lượt đầu tiên của một người vừa vào: bản đối chiếu.
  for (const [i, t] of texts.entries()) first.push(await ask(t, {}, user(`moi${i}`)));
  await ask("xin chào");
  ok(first.filter((r) => r.includes("skill_routing")).length >= 5, "phần lớn câu có gợi ý", first);
  for (const [i, t] of texts.entries()) {
    const again = await ask(t);
    ok(again === first[i], `"${t}"`, { first: first[i].slice(0, 300), again: again.slice(0, 300) });
  }

  console.log("2. Thứ vừa đổi có mặt ngay ở lượt sau");
  const odd = "dùng zzkhoqua-check cho tôi";
  ok(!(await ask(odd)).includes("zzkhoqua-check"), "chưa có skill thì không gợi ý");
  seedOwn(A.db(), u.id, [{ name: "zzkhoqua-check", description: "Kiểm kê zzkhoqua theo quy trình." }]);
  const now = await ask(odd);
  ok(now.includes("zzkhoqua-check"), "skill người dùng vừa tạo được gợi ý", now);
  seedOwn(A.db(), u.id, [{ name: "yyduan-only", description: "Quy trình yyduan của dự án.", enabled: false }]);
  const pj = "làm yyduan-only cho tôi";
  ok(!(await ask(pj, { project: "p1" })).includes("yyduan-only"), "skill chưa bật cho dự án thì không gợi ý");
  await m.skillstore.setProjectEnabled(u.id, "yyduan-only", "p1", true);
  ok((await ask(pj, { project: "p1" })).includes("yyduan-only"), "bật cho dự án thì lượt sau của dự án thấy");
  ok(!(await ask(pj)).includes("yyduan-only"), "ngoài dự án vẫn không thấy");
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
