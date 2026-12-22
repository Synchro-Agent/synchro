// Model hãng vừa ra phải thấy ngay ở bộ chọn model, đúng ô của nó. Danh sách thật của các hãng tháng 12/2026. Kiểm:
// 1. Gemini Helium (mã không ghi số) thay Gemini 4 Hydrogen ở ô nhẹ; hạng của các tên nguyên tố.
// 2. Dòng tên lạ: giữ ô khi chắc chắn là đời sau, không thì thành dòng thêm, không bao giờ đẩy nhầm model chuẩn.
// 3. Model đã báo "có model mới" luôn có ở danh sách chính trong thời gian có nhãn Mới.
// 4. Sổ model: hạng ghi từ trước được tính lại, dòng bị thay có bản thay thế, model chỉ có ở gói của thành viên.
// 5. Khóa API: model ra sau khớp mẫu "đời cũ" vẫn vào danh mục.
// Hàm thuần và cơ sở dữ liệu tạm, không cần máy chủ, không gọi hãng nào.
import { mkdtempSync } from "node:fs";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

process.env.DATA_DIR = mkdtempSync(path.join(process.cwd(), "node_modules", ".cache", "synchro-newlines-"));
process.env.DATA_KEY = "newlines-test";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const M = await loadTs(["shared/modellineup", "shared/modelrules", "modelreg", "providers", "authstore",
  "shared/i18n-models"]);
const { "shared/modellineup": L, "shared/modelrules": R, modelreg: G, providers: P, authstore: AS } = M;
const DAY = 86_400_000, T0 = Date.UTC(2026, 10, 1), T1 = Date.UTC(2026, 11, 18);
const rows = (prov, ids, x = {}) => ids.map((id) => ({ key: `${prov}/${id}`, id, name: id, since: T0, ...x }));
/** Model hãng ra sau danh sách nền; mark: còn trong 14 ngày có nhãn Mới. */
const late = (prov, ids, mark = true) => rows(prov, ids, { since: T1, late: true, ...(mark ? { isNew: true } : {}) });
const ids = (l) => l.map((m) => m.id).join(",");
const eq = (got, want, n) => ok(ids(got) === want, `${n}: ${want}`, ids(got));

const AGY = ["gemini-4-hydrogen", "gemini-4-neon", "gemini-4-carbon", "gemini-pro-orchestrator",
  "gemini-pro-orchestrator-neon", "claude-opus-5-5", "claude-sonnet-5-5"];
const CODEX = ["gpt-6.2-astra", "gpt-6-astra", "gpt-6.2-sol", "gpt-6.1-sol", "gpt-6-sol", "gpt-6.1-terra",
  "gpt-6-luna", "gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna"];
const OWN = { ownPlans: new Set(["google", "anthropic", "openai"]) };

console.log("1. Gemini Helium");
{
  const want = "gemini-helium,gemini-4-neon,gemini-4-carbon";
  eq(L.lineup([...rows("sub-agy", AGY), ...late("sub-agy", ["gemini-helium"])], OWN).main, want, "gói, có nhãn Mới");
  eq(L.lineup([...rows("sub-agy", AGY), ...late("sub-agy", ["gemini-helium"], false)], OWN).main, want,
    "gói, sau 14 ngày");
  eq(L.lineup(rows("sub-agy", [...AGY, "gemini-helium"]), OWN).main, want, "tài khoản mới: Helium nằm trong nền");
  eq(L.lineup(rows("google", ["gemini-helium", ...AGY.slice(0, 3), "gemini-3.8-flash"]), { kind: "google" }).main,
    want, "khóa API, Helium liệt kê trước");
  eq(L.lineup(rows("google", ["gemini-helium", "gemini-4-carbon", "gemini-4.1-flash-lite"]), { kind: "google" }).main,
    "gemini-helium,gemini-4-carbon", "Hydrogen đã bị gỡ: Flash Lite số lớn hơn không giành ô");
  eq(L.lineup(rows("google", ["gemini-helium", "gemini-5-hydrogen", "gemini-4-carbon"]), { kind: "google" }).main,
    "gemini-5-hydrogen,gemini-4-carbon", "Helium chỉ thay Hydrogen tới đời 4: Hydrogen đời 5 là model mới hơn");
  eq(L.lineup([...rows("google", ["gemini-helium", ...AGY.slice(0, 3)]), ...late("google", ["gemini-5-hydrogen"])],
    { kind: "google" }).main, "gemini-5-hydrogen,gemini-4-neon,gemini-4-carbon", "Hydrogen đời 5 ra sau Helium: giữ ô");
  // Bản phụ hay bản xem trước ra sau không giành ô của model chính cùng phiên bản.
  const base = rows("google", AGY.slice(0, 3)), helium = late("google", ["gemini-helium"]);
  for (const [mark, note] of [[true, "còn mới"], [false, "hết mới"]]) {
    for (const id of ["gemini-helium-lite", "gemini-helium-preview", "gemini-helium-preview-12-2026"]) {
      const side = late("google", [id], mark).map((m) => ({ ...m, since: T1 + 2 * DAY }));
      const got = ids(L.lineup([...base, ...helium, ...side], { kind: "google" }).main).split(",");
      ok(got.slice(0, 3).join() === want, `${id} (${note}) không đẩy Helium khỏi ô`, got);
    }
  }
  eq(L.lineup([...base, ...late("google", ["gemini-helium-001"])], { kind: "google" }).main,
    "gemini-helium-001,gemini-4-neon,gemini-4-carbon", "-001 là số bản dựng, không phải phiên bản 1");
  eq(L.lineup(rows("google", ["gemini-helium", "gemini-5-helium", "gemini-4-carbon"]), { kind: "google" }).main,
    "gemini-5-helium,gemini-4-carbon", "Helium có số đời mới thay Helium không ghi số");
  const T = { "gemini-helium": "fast", "gemini-4-hydrogen": "fast", "gemini-4-neon": "balanced",
    "gemini-4-carbon": "strong", "gemini-4-argon": "strong", "gemini-3.8-flash": "fast" };
  const bad = Object.entries(T).filter(([id, t]) => R.tierOf(`sub-agy/${id}`) !== t || R.tierOf(`google/${id}`) !== t);
  ok(!bad.length, "hạng của các dòng Gemini", bad);
  ok(R.tierOf("x/carbon-1") === "balanced" && R.knownTier("x/carbon-1") === null,
    "tên nguyên tố ở hãng khác không nói gì về hạng");
  const old = R.supersededSet(["sub-agy/gemini-helium", "sub-agy/gemini-4-hydrogen", "google/gemini-4-hydrogen"]);
  ok(old.has("sub-agy/gemini-4-hydrogen") && !old.has("google/gemini-4-hydrogen") && !old.has("sub-agy/gemini-helium"),
    "Tự động: Hydrogen là bản cũ ở nơi đã có Helium, nơi chưa có thì không", [...old]);
  ok(R.supersededSet(["sub-agy/gemini-4-argon", "sub-agy/gemini-4-neon"]).has("sub-agy/gemini-4-argon")
    && !R.isFrontier("sub-agy/gemini-4-argon"), "Argon là bản cũ của Neon, không phải hạng mạnh nhất");
}

console.log("2. Các gói và khóa API khác, danh sách thật");
{
  eq(L.lineup([...late("sub-codex", ["gpt-6.3-astra"]), ...rows("sub-codex", CODEX)]).main,
    "gpt-6-luna,gpt-6.2-sol,gpt-6.3-astra", "GPT-6.3 Astra thay GPT-6.2 Astra");
  eq(L.lineup(rows("sub-grok", ["grok-4.7", "grok-4.7-build-fast", "grok-4.6", "grok-4.5"])).main, "grok-4.7", "Grok");
  const ANT = ["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5",
    "claude-sonnet-5", "claude-opus-4-8"];
  eq(L.lineup([...late("anthropic", ["claude-opus-5-6", "claude-sonnet-5-6"]), ...rows("anthropic", ANT)]).main,
    "claude-haiku-5-5,claude-sonnet-5-6,claude-opus-5-6,claude-fable-5-2", "khóa API Claude có 5.6");
}

console.log("2b. Bản phụ cùng phiên bản không đẩy model chính");
for (const [prov, main, side] of [["openai", "gpt-6.3-astra", "gpt-6.3-astra-mini"],
  ["anthropic", "claude-opus-5-6", "claude-opus-5-6-fast"]]) {
  const extra = late(prov, [side], false).map((m) => ({ ...m, since: T1 + DAY }));
  const l = L.lineup([...late(prov, [main], false), ...extra], { kind: prov });
  eq(l.main, main, `${side} ra sau`);
}

console.log("3. Dòng hãng ra sau với tên lạ");
{
  const G4 = AGY.slice(0, 3), base = rows("google", G4), g = { kind: "google" };
  const main = (extra, o = g, from = base) => L.lineup([...from, ...extra], o).main;
  eq(main(late("google", ["gemini-5-pro"], false)), "gemini-4-hydrogen,gemini-4-neon,gemini-5-pro",
    "tên cho biết hạng và đời lớn hơn: giữ ô (Gemini 5 Pro thay Gemini 4 Carbon)");
  eq(main(rows("google", ["gemini-5-pro"])), ids(base), "cùng tên đó nhưng có từ nền: như cũ");
  eq(main(late("google", ["gemini-4.1-pro"])), `${ids(base)},gemini-4.1-pro`, "cùng đời chính: chỉ là dòng thêm");
  eq(main(late("google", ["gemini-5-pro-preview"])), `${ids(base)},gemini-5-pro-preview`,
    "bản xem trước không giành ô, vẫn hiện khi mới");
  eq(main(late("google", ["gemini-5-xenon"], false)), `${ids(base)},gemini-5-xenon`,
    "tên lạ đời lớn hơn: không đẩy ai, đứng thành dòng thêm cả sau 14 ngày");
  eq(main(late("google", ["gemini-xenon"], false)), `${ids(base)},gemini-xenon`, "tên lạ không ghi số, ra sau tất cả");
  eq(main([...late("google", ["gemini-5-xenon"], false), ...late("google", ["gemini-6-krypton"], false)]),
    `${ids(base)},gemini-6-krypton`, "nhiều tên lạ đã hết mới: chỉ giữ dòng mới nhất");
  eq(main(late("google", ["gemini-3-xenon"], false)), ids(base), "tên lạ đời cũ hơn, hết mới: ở Xem tất cả");
  const cx = rows("openai", CODEX), o = { kind: "openai" };
  const now = "gpt-6-luna,gpt-6.2-sol,gpt-6.2-astra";
  eq(main(late("openai", ["gpt-7"], false), o, cx), `${now},gpt-7`, "GPT-7 không chữ bậc: không đẩy Sol, luôn thấy");
  eq(main(late("openai", ["gpt-6.2-mini", "gpt-6.2-cyber"], false), o, cx), now, "bản phụ hết mới: ở Xem tất cả");
}

console.log("4. Đã báo thì phải thấy: mọi model có nhãn Mới đều ở danh sách chính");
{
  const every = (prov, base, extra, o) => {
    const l = L.lineup([...rows(prov, base), ...late(prov, extra)], o), seen = [...l.main, ...l.via].map((m) => m.id);
    return extra.filter((id) => !seen.includes(id));
  };
  const miss = [
    every("sub-agy", AGY, ["gemini-3-orchestrator", "gemini-helium", "claude-opus-5-6", "gpt-oss-200b"], OWN),
    every("sub-codex", CODEX, ["gpt-6.3-terra", "gpt-6.3-cyber", "gpt-6.3-codex", "gpt-7-nova"], {}),
    every("openai", CODEX, ["gpt-6.3-codex", "gpt-6.3-sol"], { kind: "openai", code: true }),
    every("sub-grok", ["grok-4.7"], ["grok-4.7-build-fast", "grok-4.8-multi-agent"], {}),
  ].flat();
  ok(!miss.length, "điều phối, code, bảo mật, hãng khác, mã nguồn mở, tên lạ", miss);
  const l = L.lineup([...rows("sub-codex", CODEX), ...late("sub-codex", ["gpt-6.3-astra", "gpt-6.4-astra"])]);
  eq(l.main, "gpt-6-luna,gpt-6.2-sol,gpt-6.4-astra", "hai bản cùng dòng ra liền nhau: chỉ hiện bản mới nhất");
  const v = L.lineup([...rows("sub-agy", AGY), ...late("sub-agy", ["claude-haiku-5-6"])],
    { ownPlans: new Set(["google"]) });
  ok(ids(v.via).includes("claude-haiku-5-6") && !ids(v.main).includes("claude"),
    "Claude mới qua Antigravity đứng ở mục Qua Antigravity", v);
}

console.log("5. Sổ model");
const D = AS.db(), row = (k) => G.listRegistry().find((m) => m.key === k);
const list = (xs) => xs.map((id) => ({ id, name: id }));
{
  G.syncPlan("sub-agy", list(AGY), { by: "a1", valid: true, now: Date.now() - 40 * DAY });
  D.prepare("UPDATE model_registry SET tier = 'balanced', first_seen = ?").run(Date.now() - 40 * DAY);
  // Hãng khác được đọc lại: sổ nạp lại từ cơ sở dữ liệu, các dòng của gói Gemini không bị ghi gì.
  G.syncListed("deepseek", "deepseek", list(["deepseek-chat"]));
  ok(row("sub-agy/gemini-4-hydrogen").tier === "fast" && row("sub-agy/gemini-4-carbon").tier === "strong",
    "dòng ghi hạng cân bằng từ trước được tính lại", row("sub-agy/gemini-4-carbon"));
  const now = [...AGY.filter((x) => x !== "gemini-4-hydrogen"), "gemini-helium"];
  for (const h of [0, 7, 14]) {
    G.syncPlan("sub-agy", list(now), { by: "a1", valid: true, now: Date.now() - DAY + h * 3_600_000 });
  }
  const m = G.regMark("sub-agy/gemini-helium");
  ok(m.isNew && m.late && m.since, "Helium: nhãn Mới, dấu ra sau, ngày thấy", m);
  ok(G.replacements()["sub-agy/gemini-4-hydrogen"]?.to === "sub-agy/gemini-helium",
    "Hydrogen bị gỡ khỏi gói: ai đang chọn được chuyển sang Helium", G.replacements());
}

console.log("6. Model chỉ có ở gói của thành viên");
{
  const p = "sub-codex", astra = `${p}/gpt-6.3-astra`;
  ok(!G.notePlan(p, list(["gpt-6.3-astra"]), "m0").length && !row(astra),
    "sổ chưa có nền của gói: không lấy danh sách của thành viên làm nền");
  G.syncPlan(p, list(CODEX), { by: "a1", valid: true, now: Date.now() - 20 * DAY });
  D.prepare("UPDATE model_registry SET first_seen = ? WHERE provider = ?").run(Date.now() - 20 * DAY, p);
  G.syncPlan(p, list(CODEX), { by: "a1", valid: true });
  ok(!G.notePlan(p, list(["default"]), "m1").length, "CLI của thành viên chưa đọc được danh sách: bỏ qua");
  const got = G.notePlan(p, list(["gpt-6.3-astra", "gpt-5.5-sol", ...CODEX]), "m1");
  ok(got.join() === astra, "lần đọc đầu: chỉ bản mới hơn cùng dòng là model mới", got);
  ok(G.regMark(astra).isNew && row(astra).tier === "frontier" && row(astra).name === "gpt-6.3-astra",
    "GPT-6.3 Astra: nhãn Mới, đúng hạng, có trong sổ", row(astra));
  ok(!G.isNewModel(`${p}/gpt-5.5-sol`), "model bán từ lâu của gói vừa nối: không gắn nhãn Mới");
  for (let h = 1; h < 60; h += 7) {
    G.syncPlan(p, list(CODEX), { by: "a1", valid: true, now: Date.now() + h * 3_600_000 });
  }
  ok(row(astra).status === "active", "gói của quản trị viên không có nó nhiều lần: không coi là hãng gỡ", row(astra));
  ok(!G.notePlan(p, list(["gpt-6.3-astra", ...CODEX]), "m2").length, "thành viên thứ hai có cùng model: không báo lại");
  ok(G.notePlan(p, list(["gpt-6.3-astra", "gpt-image-pilot", ...CODEX]), "m1").length === 1,
    "lần đọc sau: model chưa thấy bao giờ là model mới");
  const x = L.lineup([...late(p, ["gpt-6.3-astra"]), ...rows(p, CODEX)].map((m) => ({ ...m, isNew: undefined,
    late: undefined, ...G.regMark(m.key) })));
  ok(x.main.at(-1).id === "gpt-6.3-astra" && x.main.at(-1).isNew, "bộ chọn của thành viên: đúng ô, có nhãn Mới", x);
}

console.log("7. Danh mục khóa API");
{
  const base = ["gpt-6.2-sol", "gpt-5.6-luna"];
  G.syncListed("openai", "openai", list(base));
  G.syncListed("openai", "openai", list([...base, "gpt-5.9-mini", "gpt-10-sol"]));
  // Coi như đã thử đạt (không gọi hãng).
  D.prepare("UPDATE model_registry SET status = 'active' WHERE provider = 'openai'").run();
  const all = list([...base, "gpt-5.9-mini", "gpt-10-sol"]);
  D.prepare(`INSERT INTO api_providers (id, kind, name, enc_key, key_hint, models, created_at, updated_at)
    VALUES ('openai', 'openai', 'OpenAI', 'x', 'x', ?, 1, 1)`).run(JSON.stringify(all));
  // Hãng khác được đọc: sổ nạp lại từ cơ sở dữ liệu.
  G.syncListed("xai", "xai", list(["grok-4.7"]));
  const cat = (await P.catalog()).find((x) => x.id === "openai");
  const seen = cat?.models.map((m) => m.id).join();
  ok(seen === "gpt-6.2-sol,gpt-5.9-mini,gpt-10-sol",
    "đời cũ có từ nền bị ẩn; model ra sau vẫn hiện dù mã giống đời cũ; GPT-10 không bị coi là GPT-1", seen);
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
