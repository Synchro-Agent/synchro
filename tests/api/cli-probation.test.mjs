// Lỗi của hãng không được đọc nhầm (không cần dev:mock). Kiểm:
// 1. Hãng từ chối nội dung (kể cả kèm mã 403) là loại riêng: không phải mất đăng nhập, hết hạn mức hay gói thiếu model.
// 2. Câu "token bị thu hồi, hãy đăng nhập lại" của Codex là lỗi đăng nhập.
// 3. Lượt Grok bị từ chối nội dung: gói vẫn đăng nhập, câu báo nói model từ chối và có bản tiếng Anh.
// 4. Thời gian thử bản CLI mới chỉ tính lỗi do chính bản CLI; bản bị chặn có hạn và có lý do; trạng thái cũ trên máy
//   chủ
//    (Codex bị chặn ba bản vì đăng nhập của một thành viên) được xét lại khi khởi động.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "synchro-prob-")));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin"), DATA = path.join(tmp, "data");
Object.assign(process.env, {
  DATA_DIR: DATA, SYNCHRO_ENGINE_HOME: HOME, SYNCHRO_ENGINE_USER: "", DATA_KEY: "probation-test",
});
delete process.env.SYNCHRO_ENGINE_BWRAP;
fs.mkdirSync(BIN, { recursive: true });
fs.mkdirSync(path.join(DATA, "engine-tokens"), { recursive: true });
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
  fs.chmodSync(path.join(BIN, f), 0o755);
}
fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: "http://127.0.0.1:9" }));
const M = await loadTs(["ai/errors", "ai/cliupdate", "ai/cli_auth", "ai/subs", "authstore", "tasks", "shared/i18n-dict",
  "shared/chaterror"]);
const { "ai/errors": X, "ai/cliupdate": CU, "ai/cli_auth": A, "ai/subs": S, authstore: AS } = M;

const REVOKED = "Your access token could not be refreshed because your refresh token was revoked. "
  + "Please log out and sign in again.";
const REFUSED = 'Internal error: {\n  "message": "API error (status 403 Forbidden): permission-denied: '
  + 'I\'m sorry, I can\'t help with that request.",\n  "http_status": 403\n}';
const DAY = 86_400_000;
const all = (list, kind, status) => list.filter((m) => X.classify(m, status) !== kind)
  .map((m) => [m, X.classify(m, status)]);

try {
  console.log("1. Hãng từ chối nội dung là loại riêng");
  {
    const refusals = [
      REFUSED,
      "I’m sorry, but I can’t assist with that.",
      "Content violates usage guidelines. Team: 12ab, API key ID: 34cd, Model: grok-4.7, "
        + "Failed check: SAFETY_CHECK_TYPE_DATA_LEAKAGE",
      "API Error: Claude Code is unable to respond to this request, which appears to violate our Usage Policy "
        + "(https://www.anthropic.com/legal/aup).",
      'API Error: 400 {"error":{"type":"invalid_request_error",'
        + '"message":"Output blocked by content filtering policy"}}',
      "Invalid prompt: your prompt was flagged as potentially violating our usage policy.",
      "Your request was rejected as a result of our safety system.",
      "This content was flagged for possible cybersecurity risk.",
      'error code: content_policy_violation',
      "The response was blocked: finishReason: PROHIBITED_CONTENT",
      "promptFeedback: { blockReason: SAFETY }",
    ];
    const bad = all(refusals, "refusal"), bad403 = all(refusals, "refusal", 403);
    ok(!bad.length && !bad403.length, `${refusals.length} câu từ chối của các hãng, có và không kèm mã 403`,
      [...bad, ...bad403]);
    const auth = ["API error (status 403 Forbidden): permission-denied: The caller does not have permission",
      "API error (status 401 Unauthorized): invalid credentials", "403 Forbidden",
      "Your account has been disabled for violating our usage policy.",
      "API Error: 403 Your organization has been blocked for repeated usage policy violations.",
      "Access to Claude has been suspended due to a violation of our Usage Policy",
      "API Error: 403 Your access was disabled because you violated our usage policy"];
    ok(!all(auth, "auth").length && X.classify("forbidden", 403) === "auth",
      "401 / 403 thật và tài khoản bị khóa vẫn là lỗi đăng nhập", all(auth, "auth"));
    ok(X.classify("API error 403: personal-team-blocked:spending-limit", 403) === "quota"
      && X.classify("Claude Code is not available on your current plan", 403) === "plan"
      && X.classify("You've hit your usage limit. Try again in 2 hours.", 403) !== "refusal",
      "giới hạn chi tiêu, gói không gồm model: như cũ");
    const not = ["The tool can't help with this file type", "connection refused", "Request rejected: invalid schema",
      "server cannot fulfill this request", "Tool blocked by hook", "Network access was disabled in this sandbox"];
    ok(!not.some((m) => ["refusal", "auth"].includes(X.classify(m))),
      "câu lỗi kỹ thuật không bị coi là từ chối nội dung",
      not.map((m) => X.classify(m)));
  }

  console.log("2. Token bị thu hồi, bảo đăng xuất rồi đăng nhập lại: lỗi đăng nhập");
  {
    const lost = [REVOKED, "Your access token could not be refreshed. Please log out and sign in again.",
      "Your access token could not be refreshed because your refresh token was already used. "
        + "Please log out and sign in again.",
      "Your access token could not be refreshed because your refresh token has expired.",
      "refresh token was revoked", "Please sign in again to continue", "oauth error: invalid_grant",
      "Error: refresh_token_reused"];
    ok(!all(lost, "auth").length, `${lost.length} câu mất đăng nhập`, all(lost, "auth"));
    ok(X.classify("The refresh of the page failed: token count 12") === "other"
      && X.classify("Failed to refresh token: connection reset by peer") === "other",
      "mạng hỏng lúc làm mới token không phải mất đăng nhập");
  }

  console.log("3. Lượt Grok bị từ chối nội dung: gói vẫn đăng nhập");
  {
    const u = AS.createUser({ email: "refuse@probation.test", name: "R", verified: true });
    const d = path.join(HOME, "logins", "grok", u.id, ".grok");
    fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(d, "auth.json"), "{}");
    fs.writeFileSync(path.join(DATA, "engine-tokens", `grok-${u.id}.login`), "1");
    A.forget("grok", u.id);
    const ask = (t) => S.subTurn({ user: u, model: "sub-grok/grok-4.7", system: "",
      messages: [{ role: "user", content: t }] });
    const r = await ask("[mock:refuse] việc gì đó");
    ok(r.status !== 409 && r.status !== 200 && !r.json.relogin && !A.needsRelogin("grok", u.id),
      "không đòi đăng nhập lại, không đánh dấu gói mất đăng nhập", r);
    const said = String(r.json.error ?? "");
    ok(/Grok từ chối/.test(said) && /model khác/.test(said) && !/đăng nhập lại|Providers/.test(said),
      "câu báo: model từ chối, thử model khác", r.json);
    const rule = M["shared/i18n-dict"].RULES_EN.find(([re]) => re.test(said));
    const en = rule ? rule[1](said.match(rule[0])) : "";
    ok(/^Grok declined/.test(en) && /another model/.test(en) && !/[ăâđêôơư]/i.test(en), "câu báo có bản tiếng Anh", en);
    const card = M["shared/chaterror"].chatError(said);
    ok(card.text === said && !card.act, "thẻ lỗi hiện nguyên câu, không có nút mở Providers", card);
    const again = await ask("chào");
    ok(again.status === 200, "lượt sau trên cùng gói chạy bình thường", again);
  }

  console.log("4. Thời gian thử bản CLI mới và danh sách bản bị chặn");
  const boot = (clis, extra = {}) => {
    if (globalThis.__synchroCliUpdate) globalThis.__synchroCliUpdate.st = null;
    AS.setSetting("cli_update", JSON.stringify({ on: true, lastRun: 1, nextAt: Date.now() + 6 * DAY, clis, ...extra }));
  };
  const saved = () => JSON.parse(AS.getSetting("cli_update", "{}"));
  const codex = async () => (await CU.cliUpdateView()).clis.find((c) => c.cli === "codex");
  const trial = () => ({ since: Date.now(), ok: 0, fail: 0, errors: [] });
  {
    const notCli = [
      { status: 409, json: { error: "Phiên đăng nhập…", relogin: "codex", detail: REVOKED } },
      { status: 502, json: { error: "x", detail: REVOKED } },
      { status: 502, json: { error: "x", detail: REFUSED } },
      { status: 502, json: { error: "x", detail: "stream disconnected before completion: ECONNRESET" } },
      { status: 502, json: { error: "x", detail: "unexpected status 503 Service Unavailable" } },
      { status: 429, json: { quota: "plan", detail: "usage limit reached" } },
    ];
    const cli = [{ status: 502, json: { error: "x", detail: "mock: broken build (segmentation fault)" } },
      { status: 503, json: { stalled: true, error: "treo" } }];
    ok(notCli.every((r) => CU.classifyTurn(r, { tooled: true }) === null),
      "đăng nhập, từ chối nội dung, mạng, sự cố phía hãng, hạn mức: không tính", notCli.map((r) => CU.classifyTurn(r)));
    ok(cli.every((r) => CU.classifyTurn(r, { tooled: true }) === false), "CLI chết, treo: vẫn tính");

    boot({ codex: { active: null, prev: null, probation: trial(), bad: [], last: null } });
    for (let i = 0; i < 6; i++) CU.noteCliOutcome("codex", false, REVOKED, { uid: "thanh-vien-c" });
    for (let i = 0; i < 6; i++) CU.noteCliOutcome("codex", false, "x", { uid: `u${i}`, auth: true });
    for (const m of [REFUSED, "fetch failed", "usage limit reached"]) CU.noteCliOutcome("codex", false, m);
    const p = globalThis.__synchroCliUpdate.st.clis.codex.probation;
    ok(p?.fail === 0, "đúng ca trên máy chủ: đăng nhập bị thu hồi của một thành viên không làm bản mới bị trả về", p);
    CU.noteCliOutcome("codex", false, "mock: broken build");
    ok(p?.fail === 1, "lỗi của chính CLI vẫn tính", p);
  }
  {
    // Trạng thái thật đang lưu trên máy chủ (12/2026): danh sách chỉ có số phiên bản, không lý do, không ngày.
    boot({ codex: { active: { target: "a", version: "codex-cli 0.169.0", at: 1 },
      prev: { target: "b", version: "codex-cli 0.174.0", at: 2 }, probation: null,
      bad: ["0.174.0", "0.172.0", "0.171.0"], last: null } });
    const v = await codex(), st = saved(), hours = (st.nextAt - Date.now()) / 3_600_000;
    ok(v.bad.length === 0 && st.clis.codex.bad.length === 0, "ba bản Codex bị chặn nhầm được gỡ",
      [v.bad, st.clis.codex]);
    ok(hours > 0 && hours <= 25, "được thử lại ngay đêm tới, không chờ hết chu kỳ tuần", hours);
    ok(st.clis.codex.active.version === "codex-cli 0.169.0", "bản đang chạy không bị đụng tới");
  }
  {
    const why = "Các lượt chat đầu tiên với bản mới bị lỗi (2 lỗi, 0 chạy được)";
    const mark = (bad, badInfo) => ({ active: null, prev: null, probation: null, bad, badInfo, last: null });
    boot({ codex: mark(["1.0.0", "1.1.0", "1.2.0"], {
      "1.0.0": { at: Date.now() - 2 * DAY, why: `${why}: segmentation fault.` },
      "1.1.0": { at: Date.now() - 40 * DAY, why: `${why}: segmentation fault.` },
      "1.2.0": { at: Date.now() - DAY, why: `${why}: ${REVOKED}.` },
    }) });
    const v = await codex();
    ok(v.bad.join() === "1.0.0", "chỉ giữ bản hỏng thật còn trong hạn; quá hạn hay vì đăng nhập thì gỡ", v.bad);
  }
  {
    // Trả về bản trước thật trên đĩa: bản lỗi được ghi kèm lý do và ngày.
    const V = path.join(HOME, ".local", "versions", "codex");
    const mk = (n) => {
      const b = path.join(V, n, "bin", "codex");
      fs.mkdirSync(path.dirname(b), { recursive: true });
      fs.writeFileSync(b, `#!/bin/sh\necho "codex-cli ${n}"\n`, { mode: 0o755 });
      return { target: b, version: `codex-cli ${n}`, at: 1 };
    };
    const prev = mk("2.0.0"), active = mk("2.1.0");
    fs.rmSync(path.join(BIN, "codex"), { force: true });
    fs.symlinkSync(active.target, path.join(BIN, "codex"));
    boot({ codex: { active, prev, probation: trial(), bad: [], last: null } });
    for (let i = 0; i < 2; i++) CU.noteCliOutcome("codex", false, "thread panicked at main.rs");
    for (let i = 0; i < 60 && !saved().clis.codex.bad.length; i++) await new Promise((r) => setTimeout(r, 100));
    const c = saved().clis.codex;
    ok(c.bad.join() === "2.1.0" && /panicked/.test(c.badInfo?.["2.1.0"]?.why ?? "") && c.badInfo["2.1.0"].at > 0,
      "bản hỏng thật vẫn bị trả về và chặn, kèm lý do và ngày", c);
    globalThis.__synchroCliUpdate.st = null;
    const v = await codex();
    ok(v.bad.join() === "2.1.0" && /2\.0\.0/.test(v.version ?? ""), "khởi động lại: dấu chặn còn nguyên", v);
  }
} catch (e) {
  fail++;
  console.log("  ✗", e.stack ?? e.message);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
