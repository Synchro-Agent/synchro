// Tự chọn skill với câu nhờ thường ngày trên danh mục thật: ba bộ câu ở tests/lib/skillfresh.mjs. Trước đây nửa số câu
// không được gợi ý gì ("tạo mã QR", "summarize this PDF"). Không cần máy chủ.
import fs from "node:fs";
import { loadTs } from "../lib/ts.mjs";
import { DRAWN, DRAWN2, FRESH, PLAIN } from "../lib/skillfresh.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 900));
};
const { skillroute: SR, skillruntime: RT } = await loadTs(["skillroute", "skillruntime"]);
const dir = JSON.parse(fs.readFileSync("catalog/claude-directory.json", "utf8")).plugins;
const kho = dir.flatMap((p) => p.skills.map((name) => ({
  weight: 0.6,
  skill: { name: `${p.slug}:${name}`, description: `${name.replace(/-/g, " ")}. ${p.summary}`, user_id: "u" },
})));
const top3 = (q) => SR.suggest(q, kho).slice(0, 3).map((h) => h.skill.name.split(":").pop());

console.log("1. Ba bộ câu nhờ");
const SETS = [["thường ngày", FRESH, 60], ["rút ngẫu nhiên 1", DRAWN, 43], ["rút ngẫu nhiên 2", DRAWN2, 38]];
for (const [name, list, need] of SETS) {
  const miss = list.map(([q, re]) => [q, top3(q), re]).filter(([, t, re]) => !t.some((n) => re.test(n)));
  ok(list.length - miss.length >= need, `${name}: đúng ${list.length - miss.length}/${list.length} (cần ≥ ${need})`,
    miss.map(([q, t]) => `${q} → ${t}`).join(" | "));
}
console.log("2. Câu trò chuyện không bị gợi ý skill");
for (const q of PLAIN) if (SR.suggest(q, kho).length) ok(false, `“${q}” không được có gợi ý`, top3(q));
ok(PLAIN.length >= 15, `${PLAIN.length} câu trò chuyện đều không có gợi ý`);
ok(!SR.suggest("mục đích sống là gì", kho).length, "“sống” không phải “song” (bài hát), “mục đích” không phải “dịch”");
ok(!top3("Chiến dịch Điện Biên Phủ diễn ra khi nào").some((n) => /transl/.test(n)), "“chiến dịch” không phải dịch chữ");

console.log("3. Model tìm lại bằng tiếng Anh khi câu tiếng Việt không ra");
{
  const list = [{ name: "payroll-prep", description: "Prepare payroll", user_id: "u", files: [] }];
  const find = async (query) => (await RT.runSkillTool(list, "search_skills", { query })).content;
  const none = await find("nuôi ong lấy mật");
  ok(/tiếng Anh/.test(none) && /search_skills/.test(none), "không có kết quả: bảo tìm lại bằng tiếng Anh", none);
  const some = await find("tính lương nhân viên");
  ok(/payroll-prep/.test(some) && /tiếng Anh/.test(some), "có kết quả: vẫn nhắc cách tìm khác nếu chưa đúng việc", some);
  ok(!/tiếng Anh/.test(await find("beekeeping")), "đã tìm bằng tiếng Anh thì không nhắc nữa");
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
