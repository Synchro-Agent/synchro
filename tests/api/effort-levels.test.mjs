// Mức nỗ lực theo từng model (shared/effortlevels.ts, shared/catalog.ts): bộ chọn chỉ hiện mức có tác dụng thật, máy
// chủ chỉ gửi mức model nhận. Không cần máy chủ. Chạy: node tests/api/effort-levels.test.mjs
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const eq = (got, want, n) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log("  ✓", n); } else { fail++; console.log("  ✗", n, "có", g, "cần", w); }
};
const M = await loadTs(["shared/catalog", "shared/effortlevels"]);
const C = M["shared/catalog"], { effortLevels } = M["shared/effortlevels"];
const L = (kind, id, said) => effortLevels(kind, id, said).join(" ");

console.log("1. Từng model theo tài liệu của hãng");
const five = "low medium high extra max", three = "low medium high";
for (const [kind, id, want] of [
  ["anthropic", "claude-opus-5-6", five], ["anthropic", "claude-haiku-5-5", five], ["anthropic", "claude-opus-4-7",
    five],
  ["anthropic", "claude-opus-4-6", "low medium high max"], ["anthropic", "claude-sonnet-4-6", "low medium high max"],
  ["anthropic", "claude-opus-4-5-20251101", three], ["anthropic", "claude-haiku-4-5-20251001", ""],
  ["anthropic", "claude-sonnet-4-20250514", ""], ["anthropic", "claude-3-5-haiku-20241022", ""],
    ["anthropic", "opus", five],
  ["openai", "gpt-6.1-sol", five], ["openai", "gpt-6-luna", five], ["openai", "gpt-5.6-terra", five],
  ["openai", "gpt-5.5", "low medium high extra"], ["openai", "gpt-5.5-pro", "medium high extra"],
    ["openai", "gpt-5.1", three],
  ["openai", "gpt-5-pro", "high"], ["openai", "o3", three], ["openai", "gpt-4.1", ""], ["openai", "gpt-4o", ""],
  ["openai", "chat-latest", ""],
  ["google", "gemini-4-neon", "low medium high extra"], ["google", "gemini-helium", "minimal low medium high extra"],
  ["google", "gemini-4-carbon", three], ["google", "gemini-3.8-flash", three],
  ["google", "gemini-3.6-flash", "minimal low medium high"],
    ["google", "gemini-3.1-flash-lite", "minimal low medium high"],
  ["google", "gemini-3.1-pro-preview", three], ["google", "gemini-3-pro-preview", "low high"],
  ["xai", "grok-4.7", "low medium high extra"], ["xai", "grok-4.5", three], ["xai", "grok-4.3", "low medium"],
  ["xai", "grok-4.20-0309-reasoning", ""], ["xai", "grok-build-0.1", ""],
  ["deepseek", "deepseek-flash", "low high max"], ["compatible", "llama-4-70b", ""],
]) eq(L(kind, id), want, `${id}: ${want || "không có mức"}`);

console.log("2. Hãng tự báo thì theo hãng; mức Synchro không dùng thì bỏ");
eq(L("anthropic", "claude-opus-7", ["low", "high"]), "low high", "Claude báo hai mức");
eq(L("openai", "gpt-6.1-sol", ["low", "medium", "high", "xhigh", "max", "ultra"]), `${five} ultra`,
  "danh sách của tài khoản ghi ultra: hiện Ultra");
eq(L("openai", "gpt-6.1-sol", ["none", "low", "medium", "high", "xhigh", "max"]), five,
  "danh sách không ghi: không hiện");
eq(L("google", "gemini-4.5-pro", []), "", "lần thử cho thấy model không nhận mức nào");

console.log("3. Đổi model giữ mức gần nhất dùng được");
const near = (e, kind, id, cap = "max") => C.clampEffort(e, cap, effortLevels(kind, id));
eq(near("max", "google", "gemini-4-carbon"), "high", "Tối đa sang Gemini Carbon");
eq(near("extra", "anthropic", "claude-opus-4-6"), "high", "Cao hơn sang Opus 4.6: xuống mức liền dưới");
eq(near("medium", "deepseek", "deepseek-flash"), "high", "Trung bình sang DeepSeek: hãng coi là Cao");
eq(near("medium", "deepseek", "deepseek-flash", "medium"), "low", "… nhưng không vượt giới hạn quản trị viên");
eq(near("minimal", "anthropic", "claude-opus-5-6"), "low", "Tối thiểu sang Claude: mức thấp nhất");
eq(near("low", "openai", "gpt-5-pro"), "high", "model chỉ có một mức");
eq(C.clampEffort("extra", "max", C.AUTO_EFFORTS), "high", "Tự động chọn model: không có mức riêng của hãng");
eq(C.effortsFor("google").length === 3 && C.modelEfforts("google", { efforts: [] }).length === 0
  && C.modelEfforts("google", {}).length === 3, true, "model không gửi kèm mức thì theo bộ mức của hãng");

console.log("4. Ultra chỉ khi người dùng tự chọn ở model có mức đó");
const withUltra = effortLevels("openai", "gpt-6.1-sol", ["low", "medium", "high", "xhigh", "max", "ultra"]);
eq(C.clampEffort("ultra", C.effortCap(undefined, "sub-codex/x"), withUltra), "ultra", "không giới hạn: giữ Ultra");
eq(C.clampEffort("ultra", C.effortCap({ "*": "max" }, "sub-codex/x"), withUltra), "max",
  "quản trị viên giới hạn Tối đa");
eq(C.clampEffort("ultra", C.NO_CAP, C.effortsFor("anthropic")), "max", "đổi sang model không có Ultra: Tối đa");
eq(C.clampEffort("ultra", C.NO_CAP, C.AUTO_EFFORTS), "max", "để Tự động chọn model: Tối đa");
eq(["anthropic", "openai", "google", "xai", "deepseek"].some((k) => C.effortsFor(k).includes("ultra")), false,
  "không hãng nào có Ultra trong bộ mức chung");
eq(C.normPerms({ effort: { "*": "ultra", "sub-codex/x": "max" } }).effort, { "sub-codex/x": "max" },
  "lưu quyền: Ultra là không giới hạn nên bỏ, Tối đa là giới hạn thật");

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
