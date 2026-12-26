// Hãng thay model: Synchro chuyển sang model nào, và khi nào thì không được chuyển. Cùng phòng thử với
// model-replaced.test.mjs. Kiểm:
// - gói Claude: không bao giờ tự chuyển sang model tính tiền ngoài gói; chọn model gần bậc nhất;
// - danh sách của gói đọc về bị cụt: model đã chọn vẫn được thử trước, không báo sai là hãng đã gỡ;
// - bản thay thế cũng hỏng thì thử bản kế tiếp, không trả thẻ lỗi;
// - khóa API thay cả đội hình: model mới được thử rồi dùng ngay trong lượt;
// - hãng không có trang cho từng model: không vòng lại các model đã chết khác.
import { codeTurn, dbg, finish, L, lists, me, OLD, ok, picker, post, row, runTask, signIn, V }
  from "../lib/modellab.mjs";

const { "ai/subs": SUBS, providers: PV, modelreg: G, "ai/anymodel": ANY } = L;
const UM = L["ui/models"], ER = L["server/ai/errors"];
const drop = async (provider, ...ids) => { for (const id of ids) await dbg("remove-model", { provider, id }); };
const add = async (provider, ...ids) => { for (const id of ids) await dbg("add-model", { provider, id, name: id }); };
// Đi tới tương lai: danh sách đã nhớ của gói hết hạn sau mười phút.
const real = Date.now;
let ahead = 0;
const later = (min) => { ahead += min * 60_000; Date.now = () => real() + ahead; };
// Danh sách quá hạn được dùng ngay và đọc lại ở nền (server/ai/later.ts): chờ lần đọc đó xong.
const reread = async () => {
  const q = () => globalThis.__synchroLater;
  while (q()?.jobs.size || q()?.busy) await new Promise((ok) => setTimeout(ok, 100));
};
const anthropic = async () => (await dbg("models")).anthropic;

try {
  console.log("1. Khóa API: hãng thay cả đội hình, model mới chưa ai thử");
  await PV.saveProvider({ id: "anthropic", key: "sk-ant-mock-moves-0001", baseUrl: `${V}/anthropic` });
  const all = await anthropic();
  process.env.SYNCHRO_MODEL_CHECK = "1";
  await add("anthropic", "claude-haiku-6", "claude-sonnet-6", "claude-opus-6");
  await drop("anthropic", ...all);
  let r = await post({ model: "anthropic/claude-sonnet-5-5" });
  ok(r.s === 200 && r.j.model === "anthropic/claude-sonnet-6" && !!r.j.switched,
    "lượt đầu tiên: thử Sonnet 6 rồi trả lời bằng nó, không hiện thẻ lỗi", r);
  ok(row("anthropic/claude-sonnet-6")?.test?.ok, "chỉ dùng sau khi thử đạt", row("anthropic/claude-sonnet-6"));
  await G.discoverModels("timer");
  process.env.SYNCHRO_MODEL_CHECK = "0";
  await dbg("reset-models");
  await PV.refreshAll();

  console.log("1a. Như trên, lượt để Tự động và việc tự động");
  for (const how of ["auto", "task"]) {
    process.env.SYNCHRO_MODEL_CHECK = "1";
    const n = how === "auto" ? 7 : 8;
    await add("anthropic", `claude-haiku-${n}`, `claude-sonnet-${n}`, `claude-opus-${n}`);
    await drop("anthropic", ...all);
    const x = how === "auto" ? (await post({ model: "auto", text: "Viết code Python đọc file CSV" }))
      : await runTask("anthropic/claude-haiku-5-5")
        .then((t) => ({ s: t.status === "done" ? 200 : 500, j: t.result ?? t }));
    ok(x.s === 200 && x.j.model?.endsWith(`-${n}`), `${how}: có câu trả lời từ model mới`, x);
    await G.discoverModels("timer");
    process.env.SYNCHRO_MODEL_CHECK = "0";
    await dbg("reset-models");
    await PV.refreshAll();
  }

  console.log("2. Hãng không có trang cho từng model, gỡ cả dòng Opus");
  await dbg("list-fault", { provider: "anthropic", mode: "nopage" });
  await drop("anthropic", ...all.filter((id) => id.includes("opus")));
  r = await post({ model: "anthropic/claude-opus-5-5" });
  ok(r.s === 200 && !/opus/.test(r.j.model) && !!r.j.switched, "chat: trả lời bằng model còn sống của khóa", r);
  ok(row("anthropic/claude-opus-5-5").status === "retired",
    "vắng trong danh sách và vừa bị từ chối: ngừng ngay, không chờ 48 giờ", row("anthropic/claude-opus-5-5"));
  ok(row("anthropic/claude-opus-5-1")?.status !== "retired" || !all.includes("claude-opus-5-1"),
    "model chỉ vắng, chưa ai bị từ chối: vẫn chờ");
  const second = all.filter((id) => id.includes("opus")).at(-1);
  let c = await codeTurn(`anthropic/${second}`, "2001");
  ok(!!c.text && !/opus/.test(c.model ?? "") && c.swap?.gone, "Synchro Code: như vậy", c);
  let done = await runTask(`anthropic/${all.filter((id) => id.includes("opus"))[1]}`);
  ok(done.status === "done" && !/opus/.test(done.result?.model), "việc tự động: như vậy", done);
  await dbg("list-fault", { provider: "anthropic" });
  await dbg("reset-models");
  await PV.refreshAll();
  r = await post({ model: "anthropic/claude-opus-5-5" });
  ok(r.s === 200 && r.j.model === "anthropic/claude-opus-5-5" && !r.j.switched,
    "hãng đưa model trở lại: lượt sau chạy ngay bằng nó", r);

  console.log("3. Gói Claude: không tự chuyển sang model tính tiền ngoài gói");
  await signIn("claude");
  const near = { opus: "sonnet", sonnet: "haiku", haiku: "sonnet" };
  for (const [gone, to] of Object.entries(near)) {
    lists({ codex: OLD, claudeGone: [gone] });
    SUBS.forgetAllSubModels("claude");
    r = await post({ model: `sub-claude/${gone}` });
    ok(r.s === 200 && r.j.model === `sub-claude/${to}`, `chat ${gone}: sang ${to}`, r);
    SUBS.forgetAllSubModels("claude");
    c = await codeTurn(`sub-claude/${gone}`, `30${gone.length}`);
    ok(c.model === `sub-claude/${to}`, `Synchro Code ${gone}: sang ${to}`, c);
  }
  SUBS.forgetAllSubModels("claude");
  done = await runTask("sub-claude/haiku");
  ok(done.status === "done" && done.result?.model === "sub-claude/sonnet", "việc tự động ghim Haiku: sang Sonnet",
    done);
  r = await post({ model: "sub-claude/haiku" });
  ok(r.s === 200 && r.j.model === "sub-claude/sonnet" && /gói/.test(r.j.switched) && !/hãng/.test(r.j.switched),
    "hãng chỉ nói gói này không dùng được: không báo là hãng đã gỡ", r.j);
  lists({ codex: OLD, claudeGone: ["opus", "sonnet", "haiku"] });
  SUBS.forgetAllSubModels("claude");
  r = await post({ model: "sub-claude/opus" });
  ok(r.s === 404 && !r.j.text, "chỉ còn Fable: báo lỗi, không tự tiêu tiền ngoài gói", r);
  ok(G.heirOf("sub-claude/opus", ["sub-claude/fable"], true) === null, "bộ chọn cũng không chuyển sang Fable");
  lists({ codex: OLD });
  SUBS.forgetAllSubModels("claude");

  console.log("4. Người có cả gói lẫn khóa API, tab cũ gửi model khóa API đã bị gỡ cả dòng");
  await drop("anthropic", ...all.filter((id) => id.includes("haiku")));
  await PV.refreshAll();
  r = await post({ model: "anthropic/claude-haiku-5-5" });
  ok(r.s === 200 && r.j.model.startsWith("anthropic/") && !!r.j.switched, "trả lời bằng model khác của khóa đó", r);
  await dbg("reset-models");
  await PV.refreshAll();

  console.log("5. Gói: danh sách đọc về bị cụt nhưng model vẫn chạy");
  await signIn("codex");
  const PIN = "sub-codex/gpt-6.2-astra", CUT = { codex: ["gpt-6-luna"], codexServes: OLD };
  for (const known of [true, false]) {
    const note = known ? "đã đọc đủ trước đó" : "chưa đọc lần nào";
    lists({ codex: OLD });
    SUBS.forgetAllSubModels("codex");
    if (known) await picker();
    lists(CUT);
    if (known) later(11);
    const md = await picker();
    if (known) ok(UM.fitModel(PIN, md) === PIN, `${note}: bộ chọn chưa chuyển lựa chọn tay`, UM.fitModel(PIN, md));
    r = await post({ model: PIN });
    ok(r.s === 200 && r.j.model === PIN && !r.j.switched, `${note}: chat chạy đúng model đã chọn`, r);
    c = await codeTurn(PIN, known ? "5001" : "5002");
    ok(c.model === PIN && !c.swap, `${note}: Synchro Code chạy đúng model đã chọn`, c);
    done = await runTask(PIN);
    ok(done.status === "done" && done.result?.model === PIN && !done.result.switched,
      `${note}: việc tự động chạy đúng model đã chọn`, done);
  }
  lists({ codex: OLD });
  SUBS.forgetAllSubModels("codex");
  await picker();
  lists(CUT);
  for (const min of [11, 2, 30]) { later(min); await picker(); await reread(); }
  ok(UM.fitModel(PIN, await picker()) === "sub-codex/gpt-6-luna", "vắng suốt nửa giờ: tin danh sách mới");
  lists({ codex: ["gpt-6-luna"] });
  SUBS.forgetAllSubModels("codex");
  r = await post({ model: PIN });
  ok(r.s === 200 && r.j.model === "sub-codex/gpt-6-luna" && /không có trong gói/.test(r.j.switched ?? ""),
    "gói hạ bậc thật: trả lời bằng model còn lại, nói là gói không có", r);
  ok(UM.fitModel(PIN, await picker()) === "sub-codex/gpt-6-luna", "đã bị từ chối thật: bộ chọn chuyển theo");

  console.log("6. Bản thay thế cần CLI mới hơn: thử tiếp bản kế");
  const FEW = ["gpt-9-sol", "gpt-7-sol", "gpt-7-luna"];
  lists({ codex: FEW, codexNewer: ["gpt-9-sol"] });
  SUBS.forgetAllSubModels("codex");
  r = await post({ model: "sub-codex/gpt-6.2-sol" });
  ok(r.s === 200 && r.j.model === "sub-codex/gpt-7-sol" && !!r.j.switched, "chat: trả lời bằng GPT-7 Sol", r);
  const um = await ANY.usableModels(me());
  ok(!um.usable.includes("sub-codex/gpt-9-sol") && um.usable.includes("sub-codex/gpt-7-sol"),
    "Tự động và việc nền tạm tránh model vừa bị từ chối", um.usable);
  const t0 = Date.now();
  r = await post({ model: "sub-codex/gpt-9-sol" });
  ok(r.j.model === "sub-codex/gpt-7-sol" && /bản CLI mới hơn/.test(r.j.switched),
    `lượt sau đi thẳng (${Date.now() - t0} ms)`, r);

  console.log("7. Mục mặc định của gói không phải một model bị gỡ");
  lists({ codex: OLD });
  SUBS.forgetAllSubModels("codex");
  await picker();
  r = await post({ model: "sub-codex/default" });
  ok(r.s === 200 && !r.j.switched, "chat chạy như đã chọn, không báo gì", r);
  done = await runTask("sub-codex/default");
  ok(done.status === "done" && !/gpt-/.test(done.result?.model ?? "") && !done.note, "việc tự động cũng vậy", done);

  console.log("8. Các câu báo hãng đã gỡ model");
  const gone = ["The model grok-beta was deprecated on 2026-09-15 and is no longer accessible via the API.",
    "The model `mixtral-8x7b` has been decommissioned and is no longer supported.",
    "No endpoints found for x-ai/grok-9.",
    "Invalid model: gpt-9", "The 'gpt-9' model has been removed.", "Model gpt-9 is deprecated and no longer available",
    "unknown model id gpt-9", "grok-9 is not a valid model ID"];
  for (const m of gone) ok(ER.classify(m, 404) === "model", m, ER.classify(m, 404));
  const other = ["No endpoints found that support tool use.", "The requested resource was not found.",
    "No endpoints found matching your data policy.", "Invalid model parameter: temperature must be <= 1",
    "Model claude-opus-5 has been deprecated and will be retired on 2027-01-01."];
  for (const m of other) ok(ER.classify(m, 400) === "other", `không nhầm: ${m}`, ER.classify(m, 400));
} finally { await finish(); }
