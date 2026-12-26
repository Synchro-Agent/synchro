// Tập ứng viên định tuyến skill, và chọn skill theo nghĩa với lớp lùi về bộ chấm từ khóa khi không có embedding.
// Không cần máy chủ (skillroute không phụ thuộc DB).
import { loadTs } from "../lib/ts.mjs";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 500)); };
const { skillroute: SR } = await loadTs(["skillroute"]);
const sk = (name, description, user_id = "u") => ({ name, description, user_id });

console.log("1. prepareCandidates giữ đủ ứng viên theo tên, đúng thứ tự người gọi");
const KHO = [sk("seo-audit", "Audit SEO for websites"), sk("tax-filing", "Prepare tax returns and accounting summaries"), sk("video-editor", "Edit videos, add subtitles with ffmpeg")];
const p1 = SR.prepareCandidates(KHO.map((skill) => ({ skill })));
ok(p1.names.join() === "seo-audit,tax-filing,video-editor", "đủ và đúng thứ tự", p1.names);
ok(p1.byName.get("seo-audit")?.skill === KHO[0], "tra theo tên ra đúng skill");

console.log("3. suggestSemantic: không có embedding thì lùi về bộ chấm từ khóa (như suggest)");
const cands = KHO.map((skill) => ({ skill }));
const base = SR.suggest("Tối ưu SEO cho website", cands).map((h) => h.skill.name);
const fb = (await SR.suggestSemantic("Tối ưu SEO cho website", cands)).map((h) => h.skill.name);
ok(JSON.stringify(base) === JSON.stringify(fb), "kết quả trùng bộ chấm từ khóa", `${base} vs ${fb}`);

console.log("4. suggestSemantic: có embedding thì thu hẹp còn ~k gần nhất rồi chấm lại");
// nearest giả: chỉ trả 2 skill, bỏ seo-audit để chứng minh đã thu hẹp trước khi chấm.
const nearest = async (_q, _names, _k) => ["tax-filing", "video-editor"];
const narrowed = (await SR.suggestSemantic("Tối ưu SEO cho website", cands, { nearest })).map((h) => h.skill.name);
ok(!narrowed.includes("seo-audit"), "seo-audit bị loại vì không nằm trong top gần nhất", narrowed);
// keep: skill riêng luôn được giữ lại dù nearest không trả về.
const kept = (await SR.suggestSemantic("Tối ưu SEO cho website", cands, { nearest, keep: new Set(["seo-audit"]) })).map((h) => h.skill.name);
ok(kept.includes("seo-audit"), "keep giữ lại skill riêng dù ngoài top gần nhất", kept);
// nearest trả null (hết hạn / chưa có vector): lùi về bộ chấm đầy đủ.
const nullNear = async () => null;
const back = (await SR.suggestSemantic("Tối ưu SEO cho website", cands, { nearest: nullNear })).map((h) => h.skill.name);
ok(JSON.stringify(back) === JSON.stringify(base), "nearest=null: lùi về bộ chấm đầy đủ", back);

console.log("5. Gộp skill trùng mô tả theo SHA-1");
{
  const dup = [
    sk("a", "Prepare tax returns and accounting summaries"),
    sk("b", "Prepare tax returns and accounting summaries"), // trùng hệt → gộp
    sk("c", "  prepare TAX returns and accounting summaries  "), // chỉ khác hoa / khoảng trắng → vẫn gộp (chuẩn hóa)
    sk("d", "Edit videos with ffmpeg"),
    sk("e", ""), sk("f", ""), // mô tả rỗng: KHÔNG gộp
  ];
  const p = SR.prepareCandidates(dup.map((skill) => ({ skill })));
  ok(p.names.includes("a") && !p.names.includes("b") && !p.names.includes("c"), "trùng mô tả (kể cả khác hoa / khoảng trắng) chỉ giữ bản đầu", p.names);
  ok(p.names.includes("d"), "mô tả khác thì giữ", p.names);
  ok(p.names.includes("e") && p.names.includes("f"), "mô tả rỗng không bị gộp vào nhau", p.names);
  ok(p.names.length === 4, "còn đúng 4 ứng viên sau khi gộp (a, d, e, f)", p.names);
}
console.log("5b. descHash chuẩn hóa như skillscan (gộp khoảng trắng, bỏ đầu cuối, viết thường)");
ok(SR.descHash("Hello  World ") === SR.descHash("hello world") && SR.descHash("x") !== SR.descHash("y"), "cùng nội dung → cùng băm; khác nội dung → khác băm");

console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
