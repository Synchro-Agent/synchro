// Lượt chat, việc tự động và lượt Synchro Code THẬT của máy chủ làm trong Chrome của người dùng qua tiện ích THẬT: mỗi
// nơi tới đúng bên, model hỏng giữa chừng thì model sau làm tiếp, bấm Dừng thì Chrome dừng. Chỉ hãng model và workspace
// của Code là giả lập. Không cần npm run dev:mock.
// Chạy tay: node tests/ui/ext-turns.mjs   (CHROME_PATH để dùng Chrome khác)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startMock } from "../../tools/mock-providers.mjs";
import { openExtLab } from "../lib/extlab.mjs";
import { flakyVendor } from "../lib/flakyvendor.mjs";
import { loadTs } from "../lib/ts.mjs";
import { sleep, waitFor } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 900));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-extturns-"));
// Dải cổng này không chứa cổng nào fetch từ chối gọi (6000: "bad port").
const PORT = 5800 + Math.floor(Math.random() * 190);
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), DATA_KEY: "ext-turns-key", WS_AGENT_SECRET: "x".repeat(40), CODE_RUN: "local",
  SYNCHRO_ENGINE_HOME: path.join(tmp, "engine"), SYNCHRO_MODEL_CHECK: "0", SYNCHRO_ORCHESTRA: "0",
  SYNCHRO_FAST_CHAT: "0", SYNCHRO_CLAUDE_POOL_MAX: "0", ADMIN_EMAILS: "turns@synchro.test",
});
delete process.env.SYNCHRO_ENGINE_USER;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

const HTML = { "content-type": "text/html; charset=utf-8" };
function page(req, res) {
  if (req.method === "POST") {
    // Workspace của Synchro Code: lệnh nào cũng xong, không có gì.
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ code: 0, out: "", err: "", entries: [] }));
    return;
  }
  const at = new URL(req.url, "http://x");
  if (at.pathname !== "/dem") return false;
  res.writeHead(200, HTML);
  res.end(`<!doctype html><title>Đếm ${at.searchParams.get("ben")}</title>
    <button onclick="window.n = (window.n || 0) + 1">Bấm đếm</button>`);
}

let L;
const inPage = async (who, expression) => {
  const t = (await L.targets()).find((x) => x.type === "page" && x.url.endsWith(`?ben=${who}`));
  return t ? L.ev(await L.attach(t.targetId), expression) : undefined;
};
const n = (who) => inPage(who, "window.n || 0");
const strip = (who) => inPage(who, `!!document.querySelector("synchro-control")`);

try {
  await startMock(PORT);
  L = await openExtLab({ name: "extturns", page });
  process.env.WS_AGENT_URL = L.SYN;
  const M = await loadTs(["chatengine", "authstore", "providers", "runs", "browserext", "tasks", "agentturn",
    "skillstudio", "server/approvals", "server/automate"], { lazy: true });
  const { authstore: AU, browserext: X, runs: RN, tasks: T, agentturn: AT } = M;
  M.skillstudio.getTag("x");
  const V = await flakyVendor(`http://127.0.0.1:${PORT}`);
  const PATHS = { anthropic: "/anthropic", openai: "/openai/v1", google: "/google/v1beta/openai" };
  for (const [id, p] of Object.entries(PATHS)) {
    await M.providers.saveProvider({ id, key: "sk-mock-0123456789", baseUrl: V.base + p });
  }
  const { id: uid } = AU.createUser({ email: "turns@synchro.test", name: "Turns", verified: true });
  AU.db().prepare("UPDATE users SET perms = ? WHERE id = ?").run(JSON.stringify({ models: ["*"] }), uid);
  const me = () => AU.getUser(uid);
  for (const s of ["web", "desktop"]) {
    X.redeemPairCode(X.newPairCode(uid, s).code, { name: `Chrome ${s}` });
    L.codes[`CODE-${s}`] = { s, u: uid };
    await L.op({ op: "pair", code: `CODE-${s}` });
    await waitFor(() => L.links(uid).includes(s));
  }

  // Lệnh tới tiện ích, và giờ chờ của máy chủ rút ngắn khi cần (thao tác hết giờ mà Chrome vẫn đang làm).
  const sent = [], http = L.relay.http;
  let limit = 0;
  L.relay.http = (b) => {
    if (b.op === "call") sent.push(b);
    return http(limit && b.a?.action === "batch" ? { ...b, timeout: limit } : b);
  };
  const via = (s) => sent.length > 0 && sent.every((b) => b.s === s);

  const tool = (name, input) => ({ tool: { name: `browser_${name}`, input: { browser: "user", ...input } } });
  const open = (who) => tool("navigate", { url: `${L.SITE}/dem?ben=${who}` });
  // Số [ref] của nút trong lần đọc trang gần nhất mà model nhận được.
  const press = (k) => (b) => {
    const ref = Number(JSON.stringify(b).match(/\[(\d+)\] button[^\n]{0,8}Bấm đếm/g)?.at(-1)?.match(/\d+/)[0]);
    return tool("batch", { actions: Array(k).fill({ action: "click", ref }) });
  };
  const script = (...steps) => {
    V.reset(); sent.length = 0;
    const pull = async (b) => {
      const s = steps.shift() ?? { text: "Xong việc." };
      return typeof s === "function" ? s(b) : s;
    };
    for (const v of Object.keys(PATHS)) V.plan[v] = Array.from({ length: 40 }, () => pull);
  };
  // Model sau nhận phần bàn giao của model trước (có chữ trang web) nên Synchro hỏi trước khi cho nó dùng Chrome: người
  // dùng bấm Cho phép.
  const allowed = new Set();
  const ended = async (id) => {
    await waitFor(() => {
      const r = RN.getRun(id, uid);
      for (const e of r.events.filter((x) => x.kind === "ask")) {
        const a = JSON.parse(e.text);
        if (allowed.has(a.id)) continue;
        allowed.add(a.id);
        M["server/approvals"].answer(uid, a.id, { ok: true });
      }
      return r.status !== "running";
    }, 60_000);
    return RN.getRun(id, uid);
  };
  const chat = (surface) => RN.startRun(me(), "chat", {
    model: "auto", skills: true, surface, messages: [{ role: "user", content: "Bấm nút trên trang đếm giúp tôi" }],
  }, null);
  const broken = { status: 500, json: { error: { type: "api_error", message: "x" } } };
  const told = () => JSON.stringify(V.seen.at(-1)?.body ?? {}).slice(-700);

  console.log("1. Đoạn chat ở mỗi nơi, việc tự động và Synchro Code tới đúng bên");
  for (const s of ["web", "desktop"]) {
    script(open(s), tool("read", {}), press(3), { text: `Đã bấm ở ${s}.` });
    const r = await ended(chat(s));
    ok(r.status === "done" && r.result.text === `Đã bấm ở ${s}.` && await n(s) === 3 && via(s),
      `chat ở ${s}: làm xong trên đúng bên`, [r.status, r.result, await n(s), sent.map((b) => b.s), told()]);
    ok(await waitFor(async () => (await strip(s)) === false, 3000), `chat ở ${s}: hết lượt thì trả Chrome`);
  }
  {
    script(open("task"), tool("read", {}), press(2), { text: "Báo cáo sáng." });
    const task = T.createTask(uid, { title: "Tin sáng", prompt: "Bấm nút trên trang đếm", model: "auto",
      browser: "user", schedule: { kind: "daily", time: "08:00", tz: "Asia/Ho_Chi_Minh" } });
    let r = await ended((await T.runNow(uid, task.id)).run);
    const asks = T.listProposals(uid, { all: true }).filter((p) => p.kind === "site" && p.payload.act);
    ok(r.status === "done" && await n("task") === 0 && via("task") && asks.length === 1,
      "việc tự động chưa được tự gửi: mở và đọc ở nhóm tab Autopilot, không bấm, xin phép đúng một lần",
      [r.status, r.result, await n("task"), sent.map((b) => b.s), asks.length]);
    await M["server/automate"].decideProposal(me(), asks[0].id, "approve", {}, asks[0].decidedAt);
    script(open("task2"), tool("read", {}), press(1), { text: "Báo cáo sáng." });
    r = await ended((await T.runNow(uid, task.id)).run);
    ok(r.status === "done" && await n("task2") === 1 && via("task"), "đã cho phép trang: lần sau bấm được ở đó",
      [r.status, r.result, await n("task2"), sent.map((b) => b.s), told()]);
  }
  const code = async (surface, signal, onStop) => {
    const messages = [{ role: "user", content: "Mở trang đếm trong Chrome của tôi rồi bấm nút" }];
    const pick = await AT.pickAgentModel(me(), "auto", messages, "auto", 0, { code: true });
    return AT.runAgentTurn({ user: me(), sid: "1001", pick, system: "", messages, emit: () => {}, signal, surface,
      onStop, perm: { mode: "auto", allow: [] }, quiet: true });
  };
  {
    script(open("code"), tool("read", {}), press(2), { text: "Code xong." });
    const r = await code("desktop", new AbortController().signal);
    ok(/Code xong/.test(r.text) && await n("code") === 2 && via("desktop"), "Synchro Code trong Desktop: bên Desktop",
      [r, await n("code"), sent.map((b) => b.s), told()]);
    ok(await waitFor(async () => (await strip("code")) === false, 3000), "Synchro Code: hết lượt thì trả Chrome");
  }

  console.log("2. Bấm Dừng giữa một lô");
  {
    script(open("dung"), tool("read", {}), press(20));
    const id = chat("web");
    await waitFor(async () => (await n("dung")) >= 1, 30_000);
    RN.cancelRun(id, uid);
    const r = await ended(id), was = await n("dung");
    await sleep(2500);
    ok(r.result?.cancelled && was < 6 && await n("dung") <= was + 1, "chat: Chrome thôi bấm",
      [r.result, was, await n("dung")]);
  }
  {
    script(open("dungcode"), tool("read", {}), press(20));
    const ctl = new AbortController(), run = code("web", ctl.signal).catch((e) => ({ error: e.message }));
    await waitFor(async () => (await n("dungcode")) >= 1, 30_000);
    ctl.abort();
    await run;
    const was = await n("dungcode");
    await sleep(2500);
    ok(was < 6 && await n("dungcode") <= was + 1, "Synchro Code: Chrome thôi bấm", [was, await n("dungcode")]);
  }
  {
    script(open("dungchrome"), tool("read", {}), press(20), { text: "Không được tới đây." });
    const id = chat("web");
    await waitFor(async () => (await n("dungchrome")) >= 1, 30_000);
    await L.op({ op: "stop", lane: "web" });
    const r = await ended(id);
    ok(r.result?.cancelled && !/Không được tới đây/.test(r.result.text ?? ""),
      "bấm Dừng ngay trong Chrome: cả lượt dừng", r.result);
  }

  console.log("3. Thao tác quá giờ rồi model hỏng: model sau làm tiếp trên cùng trang");
  {
    limit = 1500;
    script(open("doi"), tool("read", {}), press(20), broken,
      tool("read", {}), (b) => { limit = 0; return press(1)(b); }, { text: "Model sau đã xong." });
    const id = chat("web"), r = await ended(id), was = await n("doi");
    ok(r.status === "done" && /Model sau đã xong/.test(r.result.text) && !r.result.cancelled && r.result.switched,
      "lượt xong ở model sau, không bị coi là người dùng dừng", [r.status, r.result, told()]);
    ok(new Set(sent.map((b) => b.turn)).size === 2 && was > 1 && was < 20, "hai model làm trên cùng một trang",
      [was, sent.map((b) => [b.turn, b.a.action])]);
    await sleep(2500);
    ok(await n("doi") === was, "lô của model trước không bấm thêm", [was, await n("doi")]);
  }
  {
    // Việc tự động chạy lúc không ai ngồi trước máy: model sau không được tự dùng Chrome với phần bàn giao chưa kiểm
    // chứng.
    limit = 0;
    script(open("sang"), tool("read", {}), press(1), broken, tool("read", {}),
      { text: "Báo cáo phần đã có." });
    const task = T.createTask(uid, { title: "Tin chiều", prompt: "Đọc trang đếm", model: "auto", browser: "user", send: true,
      schedule: { kind: "daily", time: "17:00", tz: "Asia/Ho_Chi_Minh" } });
    const r = await ended((await T.runNow(uid, task.id)).run), reads = sent.filter((b) => b.a.action === "read").length;
    ok(r.status === "done" && /Báo cáo phần đã có/.test(r.result.text) && reads === 1
      && /không hỏi được người dùng/.test(JSON.stringify(V.seen.at(-1).body)),
    "việc tự động: vẫn có kết quả, model được báo thật là không hỏi được", [r.status, r.result, reads, told()]);
    ok(!T.listProposals(uid, { all: true }).some((p) => !p.title), "không gửi đề xuất trống vào mục Cần duyệt",
      T.listProposals(uid, { all: true }));
  }
} catch (e) { ok(false, "chạy hết bài", e.stack); }
finally {
  await L?.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
