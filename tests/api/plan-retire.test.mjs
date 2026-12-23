// Model của gói (CLI) bị hãng gỡ: sổ model chỉ cho ngừng sau nhiều lần đọc liên tiếp đều vắng, bằng đúng một đăng nhập
// còn hiệu lực, và chỉ ra bản thay thế. Không cần dev:mock (cơ sở dữ liệu tạm). Kiểm:
// - vắng một hai lần, hay nhiều lần trong vài phút (bấm "Kiểm tra ngay" liên tục): giữ nguyên;
// - đủ lần và đủ lâu: ngừng, có bản thay thế cùng dòng, hoặc cùng hãng khi cả dòng bị gỡ; người đã chọn tay được chuyển
//   kèm báo;
// - đăng nhập hỏng, đọc bằng tài khoản khác, danh sách mất quá nửa: không làm ngừng;
// - gói của người khác còn model: không ngừng, hoặc dùng lại ngay, không báo là model mới;
// - không ai thấy nữa suốt hai tuần: ngừng;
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
const { modelreg: G, authstore: AS, "ui/models": UM } = await loadTs(["modelreg", "authstore", "ui/models"]);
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

console.log("2a. Hãng thay gần hết đội hình một lúc: khác với gói hạ bậc ở chỗ gói vẫn đủ dòng");
{
  const old = ["grok-9.1-sol", "grok-9.1-astra", "grok-9-mini"];
  const gk = (ids, h, by, valid) => read(ids, h, by, valid, "sub-grok");
  gk(old, 0);
  for (const h of [6, 12]) gk(["grok-10-sol", "grok-10-astra"], h);
  ok(old.every((id) => row(`sub-grok/${id}`).status === "active"), "hai lần đọc: chưa kết luận");
  gk(["grok-10-sol", "grok-10-astra"], 18.5);
  ok(row("sub-grok/grok-9.1-sol").status === "retired" && row("sub-grok/grok-9.1-astra").status === "retired",
    "ba lần đọc, hơn 12 giờ: ngừng những model đã có bản mới hơn cùng dòng",
    old.map((id) => row(`sub-grok/${id}`).status));
  const rep = G.replacements();
  ok(rep["sub-grok/grok-9.1-sol"]?.to === "sub-grok/grok-10-sol"
    && rep["sub-grok/grok-9.1-astra"]?.to === "sub-grok/grok-10-astra", "mỗi model thay bằng bản mới cùng dòng", rep);
  ok(row("sub-grok/grok-9-mini").status === "active", "dòng không có bản mới: chưa phải bằng chứng, chờ hai tuần");
  // Gói hạ bậc còn lại đúng bản mới nhất của một dòng, nhưng bản đó đã có từ lâu: không phải hãng thay đội hình.
  const GK = ["grok-4.7", "grok-4.6", "grok-4.5", "grok-4.7-build-fast"];
  const low = (ids, h) => read(ids, h, "admin-9", true, "sub-grok-x");
  low(GK.slice(1), 0);
  low(GK, 1);
  for (const h of [0, 7, 14, 21, 28]) low(["grok-4.7"], 40 * 24 + h);
  ok(GK.every((id) => row(`sub-grok-x/${id}`).status === "active"),
    "gói hạ bậc, chỉ còn bản mới nhất đã bán từ lâu: vẫn giữ, chưa coi là hãng gỡ",
    GK.map((id) => row(`sub-grok-x/${id}`).status));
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

console.log("4. Gói của một người nhỏ hơn không làm ngừng model của người khác");
{
  const P = "sub-codex", B = 200, k = (id) => row(`${P}/${id}`).status, D = 24;
  const IDS = ["gpt-6.3-sol", "gpt-6.3-astra", "gpt-6-luna", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-sol"];
  const cx = (ids, h, by = "admin-1") => read(ids, B + h, by, true, P);
  const all = [...IDS, "gpt-5.6-terra", "gpt-5.6-luna", "gpt-5.6-sol"];
  const warn = console.warn, warns = [];
  console.warn = (...a) => warns.push(a.join(" "));
  cx(all, 0);
  for (const h of [1, 10, 20, 30]) cx(IDS.slice(0, 2), h, "admin-3");
  ok(all.every((id) => k(id) === "active") && !warns.length,
    "quản trị viên khác có gói nhỏ: giữ nguyên, không ghi là mất quá nửa", warns);
  cx(all, 40);
  const less = all.filter((x) => x !== "gpt-5.6-terra");
  G.notePlan(P, L(all), "m1");
  for (const h of [50, 60, 70, 80, 90]) { cx(less, h); if (h === 70) G.notePlan(P, L(all), "m1"); }
  ok(k("gpt-5.6-terra") === "active", "gói quản trị viên bỏ một model, gói thành viên còn: không ngừng");
  G.notePlan(P, L(less), "m1", false);
  for (const h of [92, 94, 96]) cx(less, h);
  G.notePlan(P, L(less), "m1");
  for (const h of [100, 100.1, 100.2, 111]) cx(less, h);
  ok(k("gpt-5.6-terra") === "active", "thành viên cũng vừa hết: chưa kết luận ngay");
  const seen0 = row(`${P}/gpt-5.6-terra`).firstSeen, r = cx(less, 113);
  ok(k("gpt-5.6-terra") === "retired" && r.gone.length === 1,
    "mọi tài khoản từng có đều đã hết, thêm nửa ngày vẫn vắng: ngừng, không chờ hai tuần", r);
  const news = G.notePlan(P, L(all), "m1"), t = row(`${P}/gpt-5.6-terra`);
  ok(t.status === "active" && !news.length && t.firstSeen === seen0 && !G.replacements()[t.key],
    "gói thành viên có lại: dùng lại, không báo là model mới, hết mục thay thế", [t, news]);

  // Không đủ bằng chứng là mọi người đều hết: còn người chưa đọc lại, hoặc người cuối hết vì gói hạ bậc.
  cx(all, 130);
  const luna = all.filter((x) => x !== "gpt-5.6-luna");
  for (const m of ["m1", "m2", "m3", "m4"]) G.notePlan(P, L(all), m);
  cx(luna, 131);
  for (const m of ["m1", "m2", "m3"]) G.notePlan(P, L(luna), m);
  for (const h of [140, 150, 160, 170]) cx(luna, h);
  ok(k("gpt-5.6-luna") === "active", "nhiều người từng có, một người chưa đọc lại: chưa ngừng");
  const CL = ["opus", "sonnet", "haiku", "fable", "mythos"];
  const cl = (n, h) => read(CL.slice(0, n), h, "admin-1", true, "sub-claude");
  cl(5, 0);
  G.notePlan("sub-claude", L(CL), "m5");
  cl(4, 1);
  G.notePlan("sub-claude", L(CL.slice(0, 1)), "m5");
  for (const h of [10, 20, 30, 40]) cl(4, h);
  ok(row("sub-claude/mythos").status === "active", "người cuối cùng mất quá nửa danh sách (gói hạ bậc): chưa ngừng");

  warns.length = 0;
  const T = 400 + 15 * D;
  cx(all, T);
  for (const h of [6, 12, 18, 24]) cx(IDS.slice(0, 2), T + h);
  ok(warns.length === 1 && /7\/9/.test(warns[0]) && k("gpt-6-luna") === "active",
    "chính gói này mất quá nửa: giữ nguyên, ghi nhật ký một lần", warns);
  cx(IDS.slice(0, 2), T + 15 * D);
  ok(k("gpt-6-luna") === "retired" && k(IDS[0]) === "active", "mất thật suốt hai tuần: ngừng, để ai chọn được chuyển");
  console.warn = warn;

  // Sổ cũ: chỉ nhớ người gần nhất thấy model, có model không rõ ai thấy.
  G.syncListed("sub-grok", "xai", L(["grok-4.7", "grok-4.5", "grok-4.3", "grok-4.20"]), { plan: true });
  AS.setSetting("models_plan_absent", JSON.stringify({ "sub-grok": { miss: {}, others: ["grok-4.20"],
    seen: { "grok-4.7": "admin-1", "grok-4.5": "admin-1", "grok-4.20": "m1" } } }));
  const gk = (ids, h) => read(ids, h, "admin-1", true, "sub-grok"), g = (id) => row(`sub-grok/${id}`).status;
  for (const h of [0, 10, 20, 30]) gk(["grok-4.7", "grok-4.5"], h);
  ok(g("grok-4.3") === "active" && g("grok-4.20") === "active",
    "sổ cũ: model không rõ ai thấy, model của thành viên: không tính là vắng");
  gk(["grok-4.7", "grok-4.5"], 15 * D);
  ok(g("grok-4.3") === "retired" && g("grok-4.7") === "active", "vẫn không ai thấy sau hai tuần: ngừng");
}
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
