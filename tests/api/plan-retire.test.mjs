// Model của gói (CLI) bị hãng gỡ: sổ model chỉ cho ngừng sau nhiều lần đọc liên tiếp đều vắng, bằng đúng một đăng nhập
// còn hiệu lực, và chỉ ra bản thay thế. Không cần dev:mock (cơ sở dữ liệu tạm). Kiểm:
// - vắng một hai lần, hay nhiều lần trong vài phút (bấm "Kiểm tra ngay" liên tục): giữ nguyên;
// - đủ lần và đủ lâu: ngừng, có bản thay thế cùng dòng, hoặc cùng hãng khi cả dòng bị gỡ; người đã chọn tay được chuyển
//   kèm báo;
// - đăng nhập hỏng, đọc bằng tài khoản khác, danh sách mất quá nửa: không bao giờ làm ngừng;
// - hãng đưa lại thì dùng lại ngay.
import { mkdtempSync } from "node:fs";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

process.env.DATA_DIR = mkdtempSync(path.join(process.cwd(), "node_modules", ".cache", "synchro-plan-"));
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const { modelreg: G, "ui/models": UM } = await loadTs(["modelreg", "ui/models"]);
const L = (ids) => ids.map((id) => ({ id, name: id }));
const row = (k) => G.listRegistry().find((m) => m.key === k);
const H = 3_600_000, T0 = Date.now();
const AGY = ["gemini-4-carbon", "gemini-4-argon", "gemini-3.8-flash", "claude-opus-5-5", "claude-sonnet-5-5",
  "gpt-oss-120b"];
const read = (ids, h, by = "admin-1", valid = true, p = "sub-agy") =>
  G.syncPlan(p, L(ids), { by, valid, now: T0 + h * H });

console.log("1. Vắng liên tiếp đủ lần và đủ lâu thì ngừng, có bản thay thế");
{
  read(AGY, 0);
  const left = AGY.filter((x) => x !== "gemini-4-argon");
  for (const h of [1, 1.01, 1.02, 1.03]) read(left, h);
  ok(row("sub-agy/gemini-4-argon").status === "active", "bốn lần đọc trong vài phút: chưa kết luận");
  read(AGY, 7);
  read(left, 13); read(left, 19);
  ok(row("sub-agy/gemini-4-argon").status === "active", "có lại giữa chừng thì đếm lại từ đầu");
  const r = read(left, 31);
  const m = row("sub-agy/gemini-4-argon");
  ok(m.status === "retired" && r.gone.includes("sub-agy/gemini-4-argon"), "ba lần vắng cách nhau đủ lâu: đã ngừng", m);
  const rep = G.replacements()["sub-agy/gemini-4-argon"];
  ok(rep?.to === "sub-agy/gemini-4-carbon" && rep.why === "gone", "bản thay thế: model Gemini 4 còn lại", rep);
  ok(left.every((id) => row(`sub-agy/${id}`).status === "active"), "model còn trong gói không bị đụng tới");
  // Bộ chọn model: lựa chọn tay cũ chuyển sang bản thay thế (giao diện báo một lần vì có mục replaced).
  const models = left.map((id) => ({ key: `sub-agy/${id}`, id, name: id }));
  const st = { providers: [{ id: "google", models }], allowed: ["*"], replaced: G.replacements(), default: null };
  ok(UM.fitModel("sub-agy/gemini-4-argon", st) === "sub-agy/gemini-4-carbon",
    "người đã chọn tay model đó được chuyển sang bản thay thế");
  for (const h of [37, 43, 49]) read(left, h);
  ok(row("sub-agy/gemini-4-argon").status === "retired", "các lần đọc sau không làm model đã ngừng sống lại");
}

console.log("2. Cả dòng bị gỡ: thay bằng model cùng hãng, cùng hạng");
{
  const left = ["gemini-4-carbon", "gemini-3.8-flash", "claude-opus-5-5", "claude-sonnet-5-5"];
  for (const h of [60, 70, 80]) read(left, h);
  const oss = G.replacements()["sub-agy/gpt-oss-120b"];
  ok(row("sub-agy/gpt-oss-120b").status === "retired" && left.some((id) => oss?.to === `sub-agy/${id}`),
    "gói hết model GPT: vẫn có bản thay thế còn chạy được, để người đã chọn tay được báo chứ không bị đổi im lặng",
    oss);
  const left2 = ["gemini-4-carbon", "claude-opus-5-5", "claude-sonnet-5-5"];
  for (const h of [90, 100, 110]) read(left2, h);
  const rep = G.replacements()["sub-agy/gemini-3.8-flash"];
  ok(row("sub-agy/gemini-3.8-flash").status === "retired" && rep?.to === "sub-agy/gemini-4-carbon",
    "Gemini Flash bị gỡ: chuyển sang model Gemini còn lại của gói", rep);
}

console.log("3. Không phải bằng chứng hãng gỡ");
{
  const IDS = ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna", "gpt-5.6-sol", "gpt-5.6-luna"];
  const cx = (ids, h, by, valid) => read(ids, h, by, valid, "sub-codex");
  cx(IDS, 0);
  const left = IDS.slice(0, 4);
  for (const h of [10, 20, 30, 40]) cx(left, h, "admin-1", false);
  ok(row("sub-codex/gpt-5.6-luna").status === "active", "đăng nhập đang bị hãng từ chối: danh sách không đáng tin");
  for (const h of [50, 60, 70, 80]) cx(left, h, "admin-2");
  ok(row("sub-codex/gpt-5.6-luna").status === "active", "tài khoản khác (gói khác) không thấy model: không kết luận");
  for (const h of [90, 100, 110, 120]) cx(IDS.slice(0, 2), h);
  ok(IDS.every((id) => row(`sub-codex/${id}`).status === "active"),
    "mất quá nửa danh sách một lúc (gói hạ bậc, CLI đổi cách in): giữ nguyên");
  for (const h of [130, 140, 150]) cx(left, h);
  ok(row("sub-codex/gpt-5.6-luna").status === "retired", "(đối chứng) đúng tài khoản, đủ lần: ngừng");
  cx(IDS, 160);
  ok(row("sub-codex/gpt-5.6-luna").status === "active" && !G.replacements()["sub-codex/gpt-5.6-luna"],
    "hãng đưa lại: dùng lại ngay, hết mục thay thế");
}
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
