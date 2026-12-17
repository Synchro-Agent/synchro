// Rớt mạng tới hãng (khóa API) và lượt hỏng âm thầm, chạy thật vòng công cụ với hãng giả lập có kịch bản. Trên máy chủ
// thật, một lần "fetch failed" ngay sau công cụ đầu tiên làm hỏng cả lượt và hiện nguyên chữ đó cho người dùng.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { flakyVendor } from "../lib/flakyvendor.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-netdrop-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "netdrop-test" });
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const mods = await loadTs(["chat/tools", "runs", "authstore", "llmcall"]);
const { "chat/tools": T, runs: RN, authstore: AS, llmcall: LC } = mods;
const V = await flakyVendor("http://127.0.0.1:9");
const me = AS.createUser({ email: "netdrop@synchro.test", name: "ND", verified: true });

const PLAN = { name: "update_plan", description: "plan", input_schema: { type: "object" } };
const KINDS = {
  anthropic: (t) => T.anthropicAdapter(t, "s", "k", 1000, [PLAN]),
  openai: (t) => T.responsesAdapter(t, "s", 1000, [PLAN]),
  google: (t) => T.openaiAdapter(t, "s", 1000, [PLAN]),
};
const target = (kind) => ({ kind, provider: kind, base: `${V.base}/${kind}`, key: "k", model: "m-test" });
const STEP = { text: "Để xem.", tool:
  { name: "update_plan", input: { items: [{ content: "A", status: "completed" }] } } };
let body = null;
RN.registerExec("netdrop", async () => ({ http: 200, json: await body() }));
/** Chạy f trong một lượt bền thật (chữ đi dần, nhắn thêm được), trả kết quả và nhật ký. */
const inTurn = async (f, during) => {
  let err = null;
  body = async () => {
    try { return await f(); } catch (e) { err = e; return { error: e.message }; }
  };
  const id = RN.startRun(me, "netdrop", {}, null);
  await during?.(id);
  for (let i = 0; i < 300 && RN.getRun(id, me.id).status === "running"; i++) {
    await new Promise((r) => setTimeout(r, 50));
  }
  const run = RN.getRun(id, me.id);
  return { out: run.result, ev: run.events, err, run };
};
const exec = () => ({ list: [], scripts: false, sess: null, uid: me.id, code: false, net: false, outs: [], trace: [] });
const ask = (kind, x = exec(), m = [{ role: "user", content: "việc" }]) =>
  () => T.toolLoop(KINDS[kind](target(kind)), m, x, [], me.id, `${kind}/m-test`);
const plans = (ev) => ev.filter((e) => e.kind === "plan").length;
const LONG = "Đoạn mở đầu của báo cáo. ".repeat(30).trim();

try {
  for (const kind of Object.keys(KINDS)) {
    console.log(`1. ${kind}: rớt mạng ngay sau bước công cụ, chưa có chữ nào`);
    V.reset();
    V.plan[kind] = [STEP, { drop: true }, { drop: true }, { text: "Kết quả cuối." }];
    let r = await inTurn(ask(kind));
    ok(r.out?.text === "Kết quả cuối." && !r.err, "gọi lại rồi trả lời bình thường", r.out);
    ok(plans(r.ev) === 1 && V.seen.length === 4, "công cụ đã chạy không chạy lại", { n: V.seen.length });

    console.log(`2. ${kind}: đứt giữa chừng khi đã viết dài: viết tiếp từ phần đó`);
    V.reset();
    V.plan[kind] = [STEP, { text: LONG, cut: true }, { text: " Phần còn lại." }];
    r = await inTurn(ask(kind));
    ok(r.out?.text === `${LONG} Phần còn lại.`, "câu trả lời là hai phần nối liền, không lặp", r.out);
    const sent = JSON.stringify(V.seen[2]?.body ?? {});
    ok(sent.includes(LONG.slice(0, 60)) && /Kết nối bị ngắt/.test(sent), 
      "lần gọi sau mang phần đã viết", sent.slice(-400));
    ok(plans(r.ev) === 1, "công cụ không chạy lại");

    console.log(`3. ${kind}: đứt khi mới viết vài chữ và nửa lời gọi công cụ: làm lại đúng bước đó`);
    V.reset();
    V.plan[kind] = [{ ...STEP, cut: true }, STEP, { text: "Đủ rồi." }];
    r = await inTurn(ask(kind));
    ok(r.out?.text === "Đủ rồi." && plans(r.ev) === 1, "lời gọi dở không chạy, bước được làm lại một lần",
      { o: r.out, n: plans(r.ev) });
  }

  console.log("3b. Bộ lọc của hãng từ chối: lỗi có tên, không phải câu trả lời rỗng");
  for (const kind of Object.keys(KINDS)) {
    V.reset();
    V.plan[kind] = [STEP, { refuse: true }];
    const x = await inTurn(ask(kind));
    ok(x.err?.info?.kind === "refused" && V.seen.length === 2, kind, { e: x.err?.message, o: x.out, n: V.seen.length });
  }

  console.log("4. Mạng hỏng hẳn: câu báo đọc được, chữ thô chỉ ở chi tiết, không chờ mãi");
  V.reset();
  V.plan.anthropic = Array.from({ length: 12 }, () => ({ drop: true }));
  const t0 = Date.now();
  let r = await inTurn(ask("anthropic"));
  ok(r.err?.message === LC.NET_LOST && r.err.info?.kind === "net" && /fetch failed|socket/i.test(r.err.info.detail),
    "lỗi mạng có câu riêng", { m: r.err?.message, i: r.err?.info });
  ok(V.seen.length === 4 && Date.now() - t0 < 12_000, "thử tối đa bốn lần", { n: V.seen.length, ms: Date.now() - t0 });

  console.log("5. Nhắn thêm khi đang chờ nối lại: tin vào việc ngay, lượt không hỏng");
  V.reset();
  V.plan.anthropic = [{ drop: true }, { drop: true }, { text: "Đã đọc tin." }];
  r = await inTurn(ask("anthropic"), async (id) => {
    await new Promise((ok2) => setTimeout(ok2, 900));
    RN.pushInbox(id, me.id, "thêm bảng so sánh");
  });
  ok(r.out?.text === "Đã đọc tin." && JSON.stringify(V.seen.at(-1).body).includes("thêm bảng so sánh"),
    "lần gọi sau có tin nhắn thêm", r.out);

  console.log("6. Hãng từ chối lịch sử vì khối suy nghĩ: gửi lại không kèm khối đó");
  V.reset();
  const bad = (m) => ({ status: 400, json: { error: { type: "invalid_request_error", message: m } } });
  const bound = "messages.1.content.0: thinking block is bound to a different conversation";
  V.plan.anthropic = [bad(bound), bad(bound), { text: "Vẫn làm được." }];
  const old = [{ role: "user", content: "a" }, { role: "assistant", content: [
    { type: "thinking", thinking: "nghĩ", signature: "x" }, { type: "text", text: "đáp" }] },
  { role: "user", content: "b" }];
  r = await inTurn(ask("anthropic", exec(), old));
  const lastBody = JSON.stringify(V.seen.at(-1).body.messages);
  ok(r.out?.text === "Vẫn làm được." && !lastBody.includes("signature") && lastBody.includes("đáp"),
    "chữ cũ còn, khối suy nghĩ bỏ", { o: r.out, lastBody });

  console.log("7. Câu trả lời rỗng không phải là xong");
  V.reset();
  V.plan.anthropic = [STEP, {}, { text: "Đây là kết quả." }];
  r = await inTurn(ask("anthropic"));
  ok(r.out?.text === "Đây là kết quả." && plans(r.ev) === 1, "nhắc một lần, model viết câu trả lời", r.out);
  V.reset();
  V.plan.anthropic = [STEP, {}, {}];
  r = await inTurn(ask("anthropic"));
  ok(r.err?.info?.kind === "empty" && r.err.status === 502, "vẫn rỗng: báo lỗi thật", { e: r.err?.message, o: r.out });

  console.log("8. Nhắn thêm đúng lúc Synchro đang sửa lại bản sửa artifact: lượt không bị coi là đã dừng");
  V.reset();
  const art = (inner, mode = "") =>
    `<artifact identifier="a1" type="text/html" title="T"${mode}>${inner}</artifact>`;
  const hist = [{ role: "user", content: "làm trang" }, { role: "assistant", content: art("<p>một</p>") }];
  const patch = art("<<<<<<< SEARCH\n<p>không có</p>\n=======\n<p>hai</p>\n>>>>>>> REPLACE", ' mode="patch"');
  const fixed = art("<<<<<<< SEARCH\n<p>một</p>\n=======\n<p>hai</p>\n>>>>>>> REPLACE", ' mode="patch"');
  V.plan.anthropic = [{ text: patch }, { wait: 1500, text: fixed }, { text: fixed }, { text: "Đã thêm tin." }];
  r = await inTurn(async () => {
    const x = { ...exec(), art: { messages: hist, base: undefined } };
    const ad = KINDS.anthropic(target("anthropic")), m = [...hist, { role: "user", content: "sửa" }];
    let out = await T.healPatch(ad, m, x, hist, await T.toolLoop(ad, m, x, [], me.id, "m"));
    const healed = out;
    if (await T.askedMore(x, m, out)) out = await T.toolLoop(ad, m, x, [], me.id, "m", 1);
    return { healed, out, arts: x.turnArts };
  }, async (id) => {
    await new Promise((ok2) => setTimeout(ok2, 700));
    RN.pushInbox(id, me.id, "nhớ thêm chân trang");
  });
  ok(r.out?.healed && !r.out.healed.cancelled && /một/.test(r.out.healed.text), "bản sửa vẫn được ghép", r.out);
  ok(r.out?.out?.text === "Đã thêm tin." && !r.out.steer, "tin nhắn thêm được làm trong cùng lượt", r.out);
  V.reset();
  V.plan.anthropic = [{ text: patch }, { status: 500 }];
  r = await inTurn(async () => {
    const x = { ...exec(), art: { messages: hist, base: undefined } };
    const ad = KINDS.anthropic(target("anthropic")), m = [...hist, { role: "user", content: "sửa" }];
    return T.healPatch(ad, m, x, hist, await T.toolLoop(ad, m, x, [], me.id, "m"));
  });
  ok(!r.err && r.out?.text === patch, "bước sửa lỗi: câu trả lời đã viết vẫn được giao",
    { e: r.err?.message, o: r.out });
} catch (e) {
  ok(false, "lỗi bất ngờ", e.stack);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
