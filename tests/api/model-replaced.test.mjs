// Hãng thay model cũ bằng model mới, nhìn từ phía người dùng: chạy thật hàm chatPost, bộ hẹn giờ của việc tự động và
// agent của Synchro Code với hãng giả lập và CLI giả lập, không cần máy chủ. Kiểm:
// - khóa API: model bị gỡ được hỏi thẳng hãng rồi mới cho ngừng; danh sách lỗi, rỗng, thiếu thì không model nào mất;
// - hãng báo "không có model này" ngay trong lượt thật (trước lần dò kế tiếp): lượt chạy tiếp bằng bản thay thế;
// - gói (CLI): như vậy với danh sách của chính tài khoản, kể cả khi hãng thay gần hết đội hình một lúc;
// - việc tự động và Synchro Code ghim model đã gỡ vẫn chạy.
import { codeTurn, dbg, finish, keysOf, L, lists, me, NEW, ok, OLD, picker, post, row, runTask, signIn, V }
  from "../lib/modellab.mjs";

const { authstore: AU, "ai/subs": SUBS, providers: PV, modelreg: G } = L;
const UM = L["ui/models"], AT = L.agentturn, ER = L["server/ai/errors"];

try {
  console.log("1. Khóa API: danh sách của hãng lỗi, rỗng, thiếu thì không model nào mất");
  await PV.saveProvider({ id: "anthropic", key: "sk-ant-mock-replaced-01", baseUrl: `${V}/anthropic` });
  await PV.saveProvider({ id: "xai", key: "xai-mock-replaced-0001", baseUrl: `${V}/xai/v1` });
  const before = keysOf(await picker()), OPUS = "anthropic/claude-opus-5-5";
  for (const mode of ["empty", "half", "blind", "down"]) {
    await dbg("list-fault", { provider: "xai", mode });
    await dbg("list-fault", { provider: "anthropic", mode });
    for (let i = 0; i < 4; i++) await PV.refreshAll();
    const md = await picker(), lost = before.filter((k) => !keysOf(md).includes(k));
    const gone = G.listRegistry().filter((m) => m.status === "retired").map((m) => m.key);
    ok(!lost.length && !gone.length, `danh sách ${mode}: bộ chọn còn đủ, sổ không cho ngừng model nào`, { lost, gone });
    ok(UM.fitModel(OPUS, md) === OPUS, `danh sách ${mode}: lựa chọn tay giữ nguyên`, UM.fitModel(OPUS, md));
  }
  await dbg("list-fault", { provider: "xai" });
  await dbg("list-fault", { provider: "anthropic" });

  console.log("2. Khóa API: một model được thay, lượt thật tới trước lần dò");
  await dbg("add-model", { provider: "anthropic", id: "claude-sonnet-6", name: "Claude Sonnet 6" });
  await dbg("remove-model", { provider: "anthropic", id: "claude-sonnet-5-5" });
  let r = await post({ model: "anthropic/claude-sonnet-5-5" });
  ok(r.s === 200 && !!r.j.text && /^anthropic\/claude-sonnet/.test(r.j.model ?? ""),
    "model người dùng chọn vừa bị gỡ: vẫn có câu trả lời, từ một model cùng dòng", r);
  ok(/Claude Sonnet 5\.5/.test(r.j.switched ?? ""), "nói rõ đã đổi model và vì sao", r.j.switched ?? r.j);
  await PV.refreshAll();
  ok(row("anthropic/claude-sonnet-5-5")?.status === "retired", "sổ ghi hãng đã gỡ", row("anthropic/claude-sonnet-5-5"));
  r = await post({ model: "anthropic/claude-sonnet-5-5" });
  ok(r.s === 200 && !!r.j.switched, "tab cũ vẫn gửi mã đã gỡ: máy chủ tự dùng bản thay thế", r);

  console.log("3. Khóa API: gỡ mà không có bản kế nhiệm");
  await dbg("remove-model", { provider: "anthropic", id: "claude-fable-5-1" });
  await dbg("remove-model", { provider: "anthropic", id: "claude-fable-5" });
  r = await post({ model: "anthropic/claude-fable-5-1" });
  ok(r.s === 200 && !!r.j.text && /Fable/.test(r.j.switched ?? ""), "vẫn có câu trả lời, nói rõ đã đổi", r);

  console.log("3a. Khóa API: Tự động, Synchro Code và việc tự động gặp model vừa bị gỡ trước lần dò");
  await dbg("reset-models");
  await PV.refreshAll();
  r = await post({ model: "auto", text: "Viết code Python đọc file CSV" });
  const picked = r.j.model;
  await dbg("remove-model", { provider: picked.split("/")[0], id: picked.split("/")[1] });
  r = await post({ model: "auto", text: "Viết code Python đọc file CSV" });
  ok(r.s === 200 && !!r.j.text && r.j.model !== picked && !!r.j.switched, `Tự động bỏ ${picked}, vẫn trả lời`, r);
  await dbg("reset-models");
  await PV.refreshAll();
  await dbg("remove-model", { provider: "anthropic", id: "claude-opus-5-5" });
  let c = await codeTurn("anthropic/claude-opus-5-5", "1001");
  ok(!!c.text && /^anthropic\/claude-opus/.test(c.model ?? "") && c.swap?.gone && /Opus 5\.5/.test(c.swap.missing),
    "Synchro Code: lượt chạy tiếp bằng model cùng dòng, có báo", c);
  await dbg("remove-model", { provider: "anthropic", id: "claude-haiku-5-5" });
  let done = await runTask("anthropic/claude-haiku-5-5");
  // Trí nhớ học từ lượt Code ở trên cũng gọi Haiku, có khi biết trước là model đã bị gỡ: khi đó việc được đổi model ngay
  // lúc bắt đầu, và lời báo nằm ở ghi chú của lần chạy thay vì ở câu trả lời.
  const noted = AU.db().prepare("SELECT note FROM task_runs WHERE run_id = ?").get(done.id)?.note;
  ok(done.status === "done" && /^anthropic\/claude/.test(done.result?.model)
    && /Haiku 5\.5/.test(done.result.switched ?? noted ?? ""), "việc tự động: có kết quả, ghi rõ đã đổi model",
  [noted, done]);
  await dbg("list-fault", { provider: "xai", mode: "blind" });
  await PV.refreshAll();
  AU.db().prepare("UPDATE model_registry SET gone_at = gone_at - ? WHERE gone_at IS NOT NULL").run(47 * 3_600_000);
  await PV.refreshAll();
  ok(row("xai/grok-build-0.1").status === "active", "chưa hỏi được hãng, vắng 47 giờ: vẫn giữ",
    row("xai/grok-build-0.1"));
  AU.db().prepare("UPDATE model_registry SET gone_at = gone_at - ? WHERE gone_at IS NOT NULL").run(2 * 3_600_000);
  await PV.refreshAll();
  ok(row("xai/grok-build-0.1").status === "retired", "vắng liên tục quá 48 giờ: ngừng", row("xai/grok-build-0.1"));
  await dbg("list-fault", { provider: "xai" });
  await PV.refreshAll();
  ok(row("xai/grok-build-0.1").status === "active", "danh sách đủ trở lại: dùng lại ngay");

  console.log("3b. Thành viên thường dùng khóa chung");
  await dbg("reset-models");
  await PV.refreshAll();
  const member = AU.createUser({ email: "tv@synchro.test", name: "TV", verified: true });
  await dbg("remove-model", { provider: "anthropic", id: "claude-sonnet-5-5" });
  r = await post({ who: member, model: "anthropic/claude-sonnet-5-5" });
  ok(r.s === 200 && !!r.j.text && r.j.model.startsWith("anthropic/") && AU.canModel(member, r.j.model) && !!r.j.switched,
    "có câu trả lời, từ model mà thành viên này được dùng", r);

  console.log("3c. Quản trị viên chỉ cho hiện một model, model đó được thay");
  await dbg("reset-models");
  await PV.refreshAll();
  PV.setMainModels(["anthropic/claude-sonnet-5-5"]);
  PV.setDefaultModel("anthropic/claude-sonnet-5-5");
  await dbg("add-model", { provider: "anthropic", id: "claude-sonnet-6", name: "Claude Sonnet 6" });
  await dbg("remove-model", { provider: "anthropic", id: "claude-sonnet-5-5" });
  await PV.refreshAll();
  try { G.activate("anthropic/claude-sonnet-6"); } catch (e) { console.log(e.message); }
  const um = await L["ai/anymodel"].usableModels(me());
  ok(um.usable.includes("anthropic/claude-sonnet-6"), "Tự động và việc nền thấy bản thay thế như bộ chọn", um.usable);
  r = await post({ model: "" });
  ok(r.s === 200 && r.j.model === "anthropic/claude-sonnet-6", "model mặc định cũ: lượt dùng bản thay thế", r);
  PV.setMainModels(["*"]);
  PV.setDefaultModel("anthropic/claude-opus-5-5");
  await dbg("remove-model", { provider: "anthropic", id: "claude-opus-5-5" });
  r = await post({ model: "" });
  ok(r.s === 200 && /claude-opus/.test(r.j.model) && !!r.j.switched, "model mặc định vừa bị gỡ: cũng được chuyển", r);
  PV.setDefaultModel("");

  console.log("4. Gói: hãng thay gần hết đội hình một lúc");
  await signIn("codex");
  let md = await picker();
  ok(OLD.every((id) => keysOf(md).includes(`sub-codex/${id}`)), "(chuẩn bị) bộ chọn có đội hình cũ", keysOf(md));
  lists({ codex: NEW });
  const t0 = Date.now();
  r = await post({ model: "sub-codex/gpt-6.2-astra" });
  ok(r.s === 200 && !!r.j.text && r.j.model === "sub-codex/gpt-7-astra",
    `lượt đang ghim GPT-6.2 Astra chuyển sang GPT-7 Astra trong ${Date.now() - t0} ms`, r);
  ok(!!r.j.switched, "nói rõ đã đổi model", r.j);
  md = await picker();
  ok(UM.fitModel("sub-codex/gpt-6.2-sol", md) === "sub-codex/gpt-7-sol", "bộ chọn chuyển Sol cũ sang Sol mới",
    md.replaced);

  console.log("5. Việc tự động và Synchro Code ghim model đã gỡ");
  done = await runTask("sub-codex/gpt-6.2-sol");
  ok(done.status === "done" && done.result?.model === "sub-codex/gpt-7-sol", "việc tự động chạy bằng model mới", done);
  const pick = await AT.pickAgentModel(me(), "sub-codex/gpt-6.2-sol", [{ role: "user", content: "Sửa lỗi" }], "auto", 0,
    { code: true });
  ok(pick.model === "sub-codex/gpt-7-sol", "Synchro Code chọn model mới trước khi chạy", pick);
  // Danh sách còn đang nhớ bản cũ: hãng từ chối ngay trong lượt.
  const NEXT = ["gpt-8-sol", "gpt-8-astra", "gpt-8-luna"];
  lists({ codex: NEXT });
  c = await codeTurn("sub-codex/gpt-7-sol", "1002");
  ok(!!c.text && c.model === "sub-codex/gpt-8-sol" && c.swap?.plan === "ChatGPT",
    "Synchro Code: hãng từ chối giữa lượt thì chạy lại trong gói bằng model mới", c);
  lists({ codex: NEW });
  done = await runTask("sub-codex/gpt-8-luna");
  ok(done.status === "done" && done.result?.model === "sub-codex/gpt-7-luna" && !!done.result.switched,
    "việc tự động: danh sách nhớ còn cũ, hãng từ chối, vẫn có kết quả", done);

  console.log("5a. Model mới cần bản CLI mới hơn bản đang cài");
  SUBS.forgetAllSubModels("codex");
  lists({ codex: [...NEW, "gpt-9-sol"], codexNewer: ["gpt-9-sol"] });
  r = await post({ model: "sub-codex/gpt-9-sol" });
  ok(r.s === 200 && r.j.model === "sub-codex/gpt-7-sol" && /bản CLI mới hơn/.test(r.j.switched ?? ""),
    "vẫn trả lời bằng bản cùng dòng chạy được, nói rõ cần CLI mới", r);
  ok(ER.notCliFault("The 'gpt-9-sol' model requires a newer version of Codex. Please upgrade."),
    "không trả bản CLI đang thử về bản cũ vì lỗi này");
  const next = (await L["ai/cliupdate"].cliUpdateView()).nextAt - Date.now();
  ok(next > 0 && next < 25 * 3_600_000,
    `cập nhật CLI dời từ 6 ngày nữa về đêm tới (${Math.round(next / 3_600_000)} giờ)`);

  console.log("6. Gói: CLI không đọc được danh sách thì giữ lựa chọn");
  lists({ codex: [] });
  SUBS.forgetAllSubModels("codex");
  md = await picker();
  ok(UM.fitModel("sub-codex/gpt-7-astra", md) === "sub-codex/gpt-7-astra", "không đổi lựa chọn tay sang mục mặc định",
    UM.fitModel("sub-codex/gpt-7-astra", md));

  console.log("7. Tên gọi tắt: model thật đứng sau bị gỡ, CLI cũ chưa biết bản mới");
  await signIn("claude");
  lists({ codex: NEW, claudeGone: ["opus"] });
  r = await post({ model: "sub-claude/opus" });
  ok(r.s === 200 && !!r.j.text && !!r.j.switched, "vẫn có câu trả lời từ model khác của gói", r);
  ok(ER.notCliFault("There's an issue with the selected model (claude-opus-5-5). It may not exist or you may not have"
    + " access to it."), "không tính là lỗi của bản CLI (không trả CLI về bản cũ)");
} finally { await finish(); }
