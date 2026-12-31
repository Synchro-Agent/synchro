// Tự chọn skill với câu nhờ thường ngày trên danh mục thật: ba bộ câu ở tests/lib/skillfresh.mjs. Trước đây nửa số câu
// không được gợi ý gì ("tạo mã QR", "summarize this PDF"). Không cần máy chủ.
import fs from "node:fs";
import { loadTs } from "../lib/ts.mjs";
import { BUILD, DRAWN, DRAWN2, FRESH, PLAIN } from "../lib/skillfresh.mjs";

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

console.log("3. Nhờ làm phần mềm: chủ đề của ứng dụng không kéo theo skill của việc khác");
{
  // Ba thư viện có sẵn cho người mới: ít skill nên một chữ trùng trong mô tả cũng đủ đứng đầu.
  const small = [
    ["doc-coauthoring", "Guide users through co-authoring documents: proposals, reports, decision docs."],
    ["app-store-screenshots", "Design App Store and Google Play marketing screenshots."],
    ["frontend-design", "Create distinctive frontend interfaces, web pages and components."],
    ["taste-copywriting", "Write and teach better product copy, content and voice."],
    // Cho đủ 44 skill như thật: danh sách ngắn thì điểm không qua ngưỡng và lỗi không lộ ra.
    ...Array.from({ length: 40 }, (_, i) => [`motion-${i}`, "Easing curves for hover states."]),
  ].map(([name, description]) => ({ skill: { name, description, user_id: "u" } }));
  const bad = BUILD.filter(([q, no]) => [...top3(q), ...SR.suggest(q, small).map((h) => h.skill.name)]
    .some((n) => no.test(n)));
  ok(!bad.length, `${BUILD.length} câu nhờ làm ứng dụng không ra skill về chủ đề của nó`,
    bad.map(([q]) => `${q} → ${top3(q)}`).join(" | "));
  ok(SR.suggest("Làm trang web bán hàng", small)[0]?.skill.name === "frontend-design",
    "làm trang web vẫn ra skill giao diện");
  for (const q of ["So sánh các model", "so sánh các gói"]) {
    ok(!SR.suggest(q, small).length, `“${q}”: một chữ lạc trong mô tả không đủ để gợi ý`,
      SR.suggest(q, small)[0]?.skill.name);
  }
  ok(SR.suggest("Soạn đề xuất hợp tác", small)[0]?.skill.name === "doc-coauthoring",
    "soạn đề xuất vẫn ra skill tài liệu");
  const own = { skill: { name: "hop-dong-mau", description: "Soạn hợp đồng theo mẫu của công ty.", user_id: "u" } };
  ok(SR.suggest("Soạn hợp đồng thuê nhà", [own, ...small, ...kho]).some((h) => h.skill === own.skill),
    "skill người dùng tự viết bằng tiếng Việt vẫn được gợi ý");
  ok(!SR.suggest("so sánh các công cụ thiết kế", [own, ...small]).some((h) => h.skill === own.skill),
    "trùng một âm tiết với skill tự viết thì chưa đủ");
  ok(top3("quản lý chi tiêu tháng này").some((n) => /expens|budget/.test(n)),
    "việc chi tiêu thật vẫn ra skill chi tiêu",
    top3("quản lý chi tiêu tháng này"));
  ok(SR.suggest("write a blog post for my app", kho).length > 0,
    "viết bài cho ứng dụng là viết bài, không phải làm app");
}

console.log("4. Model tìm lại bằng tiếng Anh khi câu tiếng Việt không ra");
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
