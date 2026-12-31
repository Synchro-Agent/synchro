// Tự động đổi model giữa việc dài, chạy thật chatPost với hãng và CLI giả lập. Trên máy chủ thật: một lượt 36 phút dừng
// hẳn ở model thứ ba (hãng từ chối một yêu cầu) dù còn model khác, vì Tự động chỉ bàn giao phần làm dở đúng một lần.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { flakyVendor } from "../lib/flakyvendor.mjs";
import { startMock } from "../../tools/mock-providers.mjs";
import { startMockWs } from "../../tools/mock-workspace.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 1200));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "synchro-carry-")));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin");
const PORT = 5400 + Math.floor(Math.random() * 300), BR = PORT + 1;
const WS_SECRET = "chat-carry-test-workspace-secret-0123456789";
process.env.MOCK_BROWSER = "fake";
await startMock(PORT);
const ws = await startMockWs(0, path.join(tmp, "ws"), WS_SECRET);
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "carry-test", SYNCHRO_MODEL_CHECK: "0",
  CODE_RUN: "workspace", WS_AGENT_URL: `http://127.0.0.1:${ws.address().port}`, WS_AGENT_SECRET: WS_SECRET,
  SYNCHRO_INTERNAL_URL: `http://127.0.0.1:${BR}`, SYNCHRO_CLAUDE_POOL_MAX: "0",
});
delete process.env.SYNCHRO_ENGINE_USER;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
fs.mkdirSync(BIN, { recursive: true });
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
  fs.chmodSync(path.join(BIN, f), 0o755);
}
fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: `http://127.0.0.1:${PORT}` }));
const M = await loadTs(["chatengine", "authstore", "providers", "runs", "ai/cli_auth", "ai/subs", "mcpbridge",
  "skillstudio", "ai/anymodel", "llmcall", "shared/artifacts", "shared/chaterror", "shared/i18n-dict",
  "shared/modelrules"]);
const { chatengine: CE, authstore: AU, providers: PV, runs: RN, "ai/cli_auth": A, "ai/subs": SUBS } = M;
const { mcpbridge: MB, skillstudio: ST, "ai/anymodel": AM, llmcall: LM, "shared/artifacts": AR } = M;
const { "shared/chaterror": E, "shared/i18n-dict": I, "shared/modelrules": MR } = M;
const VI = /[ăâđêôơưàảãạáằẳẵặắầẩẫậấèẻẽẹéềểễệếìỉĩịíòỏõọóồổỗộốờởỡợớùủũụúừửữựứỳỷỹỵý]/i;
// Cùng thứ tự tra của tr() ở giao diện tiếng Anh.
const en = (t) => I.VI2EN[t] ?? I.RULES_EN.map(([re, f]) => { const m = t.match(re); return m && f(m); })
  .find(Boolean) ?? t;
http.createServer(async (q, a) => {
  const chunks = [];
  for await (const c of q) chunks.push(c);
  const b = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = { "content-type": "application/json" };
  const req = new Request(`http://x${q.url}`, { method: q.method, headers, body: b });
  const r = await MB.bridgeRoute(req, q.url.split("/").pop());
  a.writeHead(r.status, { "content-type": "application/json" });
  a.end(await r.text());
}).listen(BR, "127.0.0.1").unref();
ST.getTag("x");
const V = await flakyVendor(`http://127.0.0.1:${PORT}`);
const PATHS = { anthropic: "/anthropic", openai: "/openai/v1", google: "/google/v1beta/openai" };
for (const [id, p] of Object.entries(PATHS)) {
  await PV.saveProvider({ id, key: "sk-mock-0123456789", baseUrl: V.base + p });
}

const api = AU.createUser({ email: "api@synchro.test", name: "API", verified: true });
const run = async (user, o, during) => {
  const body = { skills: true, messages: [{ role: "user", content: o.text }], ...o, text: undefined };
  const id = RN.startRun(user, "chat", body, o.conv ?? null);
  await during?.(id);
  for (let i = 0; i < 900 && RN.getRun(id, user.id).status === "running"; i++) await sleep(100);
  const r = RN.getRun(id, user.id);
  return { s: r.http ?? (r.status === "done" ? 200 : 500), status: r.status, j: r.result ?? {}, ev: r.events };
};
const notes = (r) => r.ev.filter((e) => e.kind === "note").map((e) => e.text);
const code = (n) => ({ text: `Bước ${n}.`, tool:
  { name: "run_code", input: { language: "python", code: `print(${n})` } } });
const ran = (r) => (r.j.trace ?? []).filter((t) => t.name === "run_code").length;
const TASK = "Viết script Python thống kê dữ liệu bán hàng rồi chạy thử";
// Mọi hãng cùng một kịch bản: không cần biết trước bộ định tuyến chọn hãng nào ở lượt đầu.
const script = (...steps) => {
  V.reset();
  const list = [...steps];
  const pull = () => list.shift() ?? { text: "Xong phần còn lại." };
  for (const v of Object.keys(PATHS)) V.plan[v] = Array.from({ length: 60 }, () => pull);
};
const overload = { status: 500, json: { error: { type: "api_error", message: "internal" } } };
/** Hãng đầu tiên Tự động gọi tới làm theo first rồi mất kết nối hẳn; hãng khác trả lời other. */
const dies = (first, other) => {
  V.reset();
  let v0 = null, n = 0;
  for (const v of Object.keys(PATHS)) V.plan[v] = Array.from({ length: 40 }, () => () => {
    v0 ??= v;
    return v !== v0 ? other : n++ ? { drop: true } : first;
  });
};
const vendors = () => [...new Set(V.seen.map((x) => x.vendor))];

try {
  console.log("1. Hai model liền nhau lỗi sau khi đã chạy code: model thứ ba vẫn nhận phần bàn giao và làm xong");
  script(code(1), overload, code(2), { refuse: true, text: "" }, { text: "Báo cáo đã xong." });
  let r = await run(api, { model: "auto", text: TASK });
  ok(r.status === "done" && /Báo cáo đã xong\./.test(r.j.text ?? ""), "lượt xong ở model thứ ba",
    { r: r.j, n: notes(r) });
  ok(ran(r) === 2 && vendors().length >= 2, "cả hai bước đã chạy nằm trong dấu vết, không bước nào chạy lại",
    { n: ran(r), v: vendors() });
  const last = JSON.stringify(V.seen.at(-1).body);
  const hand = /<synchro_handoff>[\s\S]*<\/synchro_handoff>/.exec(last)?.[0] ?? "";
  ok((hand.match(/\[ok\]/g) ?? []).length === 2, "khối bàn giao kể đủ hai bước", hand || "không có khối");
  ok(notes(r).some((t) => /từ chối nội dung này, chuyển phần còn lại sang /.test(t)), 
    "dòng tiến trình nói hãng từ chối", notes(r));

  console.log("2. Mỗi loại lỗi của hãng: Tự động đổi model và trả lời được");
  const bad = (status, message) => ({ status, json: { error: { type: "x", message } } });
  for (const [name, s] of [
    ["400 lịch sử", bad(400, "thinking block is bound to a different conversation")],
    ["401 khóa hỏng", bad(401, "invalid x-api-key")], ["402 hết số dư", bad(402, "no credit")],
    ["403 bị chặn", bad(403, "forbidden")], ["404 model đã gỡ", bad(404, "model not found")],
    ["429 hết hạn mức", bad(429, "quota exceeded")], ["529 quá tải", bad(529, "overloaded")],
    ["từ chối nội dung", { refuse: true }],
  ]) {
    script(s);
    // Cả hãng cùng hỏng ở lượt đầu: mọi lời gọi tới hãng đó trả lỗi, hãng khác trả lời.
    let first = null;
    for (const v of Object.keys(PATHS)) V.plan[v] = Array.from({ length: 40 }, () => () => {
      first ??= v;
      return v === first ? s : { text: "Trả lời thay." };
    });
    r = await run(api, { model: "auto", text: `${TASK} ${name}` });
    ok(r.status === "done" && r.j.text === "Trả lời thay." && r.j.auto?.fallback && r.j.switched, name,
      { r: r.j, n: notes(r) });
  }

  console.log("3. Không lặp vô hạn: mọi model đều hỏng thì dừng sau tối đa năm model, giữ phần đã làm");
  script(code(1), ...Array.from({ length: 200 }, () => bad(400, "nope")));
  r = await run(api, { model: "auto", text: TASK });
  ok(r.status === "error" && (r.j.tried?.length ?? 0) >= 2 && r.j.tried.length <= 5, "dừng có giới hạn", r.j);
  ok(new Set(r.j.tried).size === r.j.tried.length, "không model nào được thử hai lần", r.j.tried);
  ok(ran(r) === 1 && r.j.partialWork && r.j.partial, "lỗi cuối vẫn kèm bước đã chạy", r.j);

  console.log("4. Tin nhắn thêm đã đưa cho model trước: model sau vẫn thấy");
  script({ ...code(1), wait: 1200 }, { wait: 1200, ...code(1) }, overload, { text: "Đã làm cả phần thêm." });
  r = await run(api, { model: "auto", text: TASK }, async (id) => {
    await sleep(900);
    RN.pushInbox(id, api.id, "thêm biểu đồ cột");
  });
  ok(r.status === "done" && /Đã làm cả phần thêm/.test(r.j.text ?? ""), "lượt xong ở model sau", r.j);
  ok(/user_followup>[^<]*thêm biểu đồ cột/.test(JSON.stringify(V.seen.at(-1).body)),
    "lời gọi của model sau có tin nhắn thêm", JSON.stringify(V.seen.at(-1).body).slice(-900));
  ok(r.ev.filter((e) => e.kind === "steer").length === 1, "tin chỉ hiện một lần trong nhật ký");

  console.log("5. Chọn tay: không tự đổi model, lỗi kèm phần đã làm và nút đổi");
  const pick = (await AM.usableModels(api)).usable.find((k) => k.startsWith("anthropic/"));
  script(code(1), overload);
  r = await run(api, { model: pick, text: TASK });
  ok(r.status === "error" && vendors().join() === "anthropic" && ran(r) === 1 && r.j.partialWork,
    "giữ bước đã chạy", r.j);
  ok(r.j.switchTo?.model && !r.j.switchTo.model.startsWith("anthropic/") && r.j.switchTo.name, "có model để đổi", r.j);
  script({}, {});
  r = await run(api, { model: pick, text: TASK });
  ok(r.status === "error" && r.j.empty && r.j.switchTo?.model,
    "trả lời rỗng: báo lỗi kèm nút đổi, không phải xong", r.j);
  script(bad(401, "invalid x-api-key"));
  r = await run(api, { model: pick, text: TASK });
  ok(r.status === "error" && r.j.switchTo?.model, "khóa bị từ chối: có nút đổi", r.j);
  // Brief thiết kế dài đi thẳng tới model mạnh nhất (router.ts), câu chào thì tới model rẻ.
  const PAGE = `Thiết kế trang web giới thiệu quán cà phê Mộc.\n${["Phần mở đầu có ảnh lớn và tên quán",
    "Thực đơn chia theo cà phê, trà, bánh, kèm giá từng món", "Câu chuyện của người rang và nơi trồng hạt",
    "Giờ mở cửa, bản đồ, số điện thoại đặt bàn", "Ảnh không gian quán ở ba góc khác nhau",
    "Lời khách quen nói về quán, mỗi người một câu", "Chân trang có mạng xã hội và địa chỉ hai cơ sở",
    "Màu nâu gỗ và kem, chữ thanh, nhiều khoảng trống, đọc rõ trên điện thoại"].map((x) => `- ${x}`).join("\n")}`;
  const heavy = (x) => MR.isFrontier(x?.model ?? "");
  const mid = (await AM.usableModels(api)).usable.find((k) => /^google\/.*flash$/.test(k));
  // Tài khoản được quản trị viên cho dùng model hạng mạnh trên khóa chung (mặc định chỉ tới hạng cân bằng).
  const top = AU.createUser({ email: "top@synchro.test", name: "TOP", verified: true });
  AU.db().prepare("INSERT INTO usage_users (user_id, override) VALUES (?, ?)").run(top.id, '{"top":"strong"}');
  script(bad(401, "invalid x-api-key"));
  r = await run(top, { model: mid, text: PAGE });
  ok(/claude-fable/.test(r.j.switchTo?.model) && r.j.switchTo.heavy === true,
    "khóa API, việc khó: gợi ý Fable kèm báo là model tốn hơn", r.j.switchTo ?? r.j);
  script(bad(401, "invalid x-api-key"));
  r = await run(api, { model: mid, text: "Chào bạn" });
  ok(r.j.switchTo?.model && !heavy(r.j.switchTo) && !r.j.switchTo.heavy, "gợi ý model nhẹ: không báo gì thêm",
    r.j.switchTo);

  console.log("5b. Model đứt khi đang viết: model sau không bị ghép vào phần dở");
  const art = (inner) => `<artifact identifier="lp" type="text/html" title="Trang">${inner}</artifact>`;
  const page = `Đây là trang mới.\n\n${art("<!doctype html><html><body><h1>Bản đủ</h1></body></html>")}`;
  const half = `Đây là trang bạn cần:\n\n${art("<!doctype html><html><body>" + "<p>đoạn dở</p>".repeat(90))}`
    .replace(/<\/artifact>$/, "");
  dies({ text: half, cut: true }, { text: page });
  r = await run(api, { model: "auto", text: "Làm trang giới thiệu quán cà phê" });
  const arts = AR.splitArtifacts(r.j.text ?? "").filter((g) => g.kind === "art");
  ok(r.status === "done" && r.j.text === page && arts.length === 1 && arts[0].art.complete
    && !/đoạn dở/.test(arts[0].art.content), "artifact dở bị bỏ, chỉ còn trang hoàn chỉnh của model sau", r.j);
  const lines = Array.from({ length: 200 }, (_, i) => `Mục ${i + 1} nói về bước chuẩn bị số ${i + 1}.`).join("\n");
  dies({ text: `${lines}\nMục 201 nói v`, cut: true }, { text: "Mục 201 là phần kết." });
  r = await run(api, { model: "auto", text: "Viết 201 mục về tổ chức sự kiện" });
  const told = V.seen.map((x) => JSON.stringify(x.body)).find((b) => b.includes("<synchro_handoff>")) ?? "";
  ok(/Mục 200 nói về bước chuẩn bị số 200\.\\n<\/synchro_handoff>/.test(told) && /Mục 1 nói về/.test(told),
    "model sau thấy đúng chỗ phần đã viết dừng lại", told.slice(-600));
  ok(r.j.text === `${lines}\n\nMục 201 là phần kết.`, "câu trả lời nối liền, câu viết dở bị bỏ", r.j.text?.slice(-200));

  console.log("5c. Khóa API: hãng từ chối nội dung không phải là khóa hỏng");
  const no = [
    [403, "permission-denied: I'm sorry, I can't help with that request."],
    [403, "Content violates usage guidelines. Failed check: SAFETY_CHECK_TYPE_BIO"],
    [400, "Your request was flagged as potentially violating our usage policy."],
  ];
  for (const [status, message] of no) {
    script(bad(status, message));
    r = await run(api, { model: pick, text: TASK });
    ok(r.status === "error" && r.j.refused && !r.j.vendor && r.j.error === LM.REFUSED
      && r.j.detail?.includes(message) && r.j.switchTo?.model, `${status}: ${message.slice(0, 40)}`, r.j);
  }
  dies(bad(403, no[0][1]), { text: "Trả lời thay." });
  r = await run(api, { model: "auto", text: TASK });
  ok(r.status === "done" && /từ chối nội dung này/.test(r.j.switched ?? ""), "Tự động: lời báo nói đúng lý do", r.j);

  console.log("5d. Lỗi của hãng: câu đọc được, chữ thô ở phần chi tiết");
  const html = "<html><head><title>502 Bad Gateway</title></head><body>nginx</body></html>";
  for (const [s, want] of [
    [{ status: 503, json: { code: 14, reason: "backend" } }, /đang gặp sự cố/],
    [bad(529, "Overloaded"), /đang quá tải/], [bad(500, "Internal server error"), /đang gặp sự cố/],
    [bad(400, "messages.3.content.0: Input should be a valid dictionary"), /không nhận yêu cầu này \(mã 400\)/],
    [{ status: 403, json: { blocked: true } }, /^Khóa API của hãng này bị từ chối\. /],
    [bad(429, "Rate limit reached for org-abc123 on tokens per min."), /^Hãng của model này đang giới hạn lượt gọi/],
    [bad(402, "Insufficient balance"), /đã hết số dư/],
  ]) {
    script(s);
    r = await run(api, { model: pick, text: TASK });
    const raw = JSON.stringify(s.json);
    const shown = E.chatError(r.j.error);
    ok(r.status === "error" && want.test(r.j.error) && r.j.detail === raw
      && !/[{<]|Rate limit|org-|balance/.test(shown.text) && !VI.test(en(r.j.error)),
    `${s.status} ${raw.slice(0, 50)}`, r.j);
  }
  const gate = LM.vendorSay(new LM.HttpErr(502, html, { kind: "vendor" }));
  ok(/đang gặp sự cố/.test(gate), "trang HTML của cổng trung gian", gate);

  console.log("6. Gói subscription (CLI)");
  const sub = AU.createUser({ email: "sub@synchro.test", name: "SUB", verified: true });
  await A.startLogin("claude", sub.id, "oauth");
  await A.submitCode("claude", sub.id, "MOCK-CLAUDE-OK");
  await A.status("claude", sub.id, { fresh: true });
  const tool = `#tool=run_code #args={"language":"python","code":"print(5)"}`;
  V.reset();
  r = await run(sub, { model: "sub-claude/sonnet", text: `Chạy thử [mock:emptyonce] ${tool}`, conv: "c-empty1" });
  ok(r.status === "done" && (r.j.text ?? "").trim(), "CLI trả lời rỗng một lần: nhắc lại trong cùng model", r.j);
  r = await run(sub, { model: "sub-claude/sonnet", text: "Chạy thử [mock:empty]", conv: "c-empty2" });
  ok(r.status === "error" && r.j.empty && /rỗng/.test(r.j.error ?? ""), "rỗng mãi: lỗi có lý do", r.j);
  ok(/^sub-claude\//.test(r.j.switchTo?.model) && r.j.switchTo.model !== "sub-claude/sonnet",
    "chỉ có một gói: nút đổi sang model khác của chính gói đó", r.j);
  r = await run(sub, { model: "sub-claude/sonnet", text: `Chạy thử [mock:dropaftertool] ${tool}`, conv: "c-drop" });
  ok(r.status === "done" && /phần còn lại/.test(r.j.text ?? "") && ran(r) === 1
    && !/Mình sẽ dùng công cụ/.test(r.j.text) && r.ev.some((e) => /Mình sẽ dùng công cụ/.test(e.text ?? "")),
    "mất kết nối sau khi chạy công cụ: nối tiếp phiên, công cụ không chạy lại", { r: r.j, n: r.ev.map((e) => e.text) });

  const ag = AU.createUser({ email: "agy@synchro.test", name: "AGY", verified: true });
  await A.startLogin("agy", ag.id);
  await A.submitCode("agy", ag.id, "MOCK-AGY-OK");
  await A.startLogin("claude", ag.id, "oauth");
  await A.submitCode("claude", ag.id, "MOCK-CLAUDE-OK");
  for (const cli of ["agy", "claude"]) await A.status(cli, ag.id, { fresh: true });
  const gem = (await AM.usableModels(ag)).usable.find((k) => k.startsWith("sub-agy/"));
  r = await run(ag, { model: gem, text: `Chạy thử [mock:denymcp] ${tool}`, conv: "c-deny" });
  ok(r.status === "error" && /chặn công cụ của Synchro/.test(r.j.error ?? "")
    && /^sub-claude\//.test(r.j.switchTo?.model),
    "CLI chặn mọi công cụ của Synchro: lỗi có lý do và nút đổi, không phải xong", { m: gem, r: r.j });

  // Đăng nhập Grok giả lập: đặt sẵn dấu đã đăng nhập như CLI ghi sau khi người dùng xác nhận trên trang của hãng.
  const gdir = path.join(HOME, "logins", "grok", ag.id, ".grok");
  const tokens = path.join(process.env.DATA_DIR, "engine-tokens");
  for (const d of [gdir, tokens]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(gdir, "auth.json"), "{}");
  fs.writeFileSync(path.join(tokens, `grok-${ag.id}.login`), "1");
  A.forget("grok", ag.id);
  await A.status("grok", ag.id, { fresh: true });
  r = await run(ag, { model: "sub-grok/grok-4.7", text: "Viết bài [mock:refuse]", conv: "c-refuse" });
  ok(r.status === "error" && r.j.refused && !r.j.relogin && r.j.switchTo?.model
    && !/^sub-grok/.test(r.j.switchTo.model),
    "Grok từ chối nội dung: lỗi có lý do và nút đổi sang gói khác, không đòi đăng nhập lại", r.j);
  // Gói ChatGPT cạnh gói Claude: việc thiết kế được gợi ý model mạnh nhất của gói kia.
  const cx = await A.startLogin("codex", sub.id);
  await fetch(`http://127.0.0.1:${PORT}/mock-login/codex/approve?code=${cx.userCode}`);
  for (let i = 0; i < 20 && !(await A.status("codex", sub.id, { fresh: true })).loggedIn; i++) await sleep(300);
  r = await run(sub, { model: "sub-claude/sonnet", text: `${PAGE} [mock:empty]`, conv: "c-heavy" });
  ok(/^sub-codex/.test(r.j.switchTo?.model) && heavy(r.j.switchTo) && r.j.switchTo.heavy === true,
    "gói: gợi ý model mạnh nhất cũng báo", r.j.switchTo ?? r.j);
  await A.logout("codex", sub.id);
  console.log("7. Gói hết hạn mức và khóa API: chỉ dùng khóa khi người dùng đã đồng ý");
  V.reset();
  r = await run(sub, { model: "auto", text: `${TASK} [mock:quotaonce] ${tool}`, conv: "c-q1" });
  ok(r.status === "done" && ran(r) === 1 && /^sub-/.test(r.j.model) && r.j.switched && V.seen.length === 0,
    "hết hạn mức giữa chừng: model khác của gói làm tiếp, công cụ chạy một lần", r.j);
  r = await run(sub, { model: "auto", text: `${TASK} [mock:quota]`, conv: "c-q2" });
  ok(r.status === "error" && V.seen.length === 0 && /hết hạn mức/.test(r.j.error ?? ""),
    "chưa đồng ý: không gọi khóa API, lỗi nói rõ", r.j);
  const yes = AU.createUser({ email: "yes@synchro.test", name: "YES", verified: true });
  await A.startLogin("claude", yes.id, "oauth");
  await A.submitCode("claude", yes.id, "MOCK-CLAUDE-OK");
  await A.status("claude", yes.id, { fresh: true });
  SUBS.setApiOptIn(yes.id, "claude", true);
  V.plan.anthropic = [{ text: "Trả lời bằng khóa API." }];
  r = await run(yes, { model: "auto", text: `${TASK} [mock:quota]`, conv: "c-q3" });
  ok(r.status === "done" && V.seen.length === 1 && V.seen[0].vendor === "anthropic",
    "đã đồng ý: khóa API làm tiếp", r.j);
} catch (e) {
  ok(false, "lỗi bất ngờ", e.stack);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
