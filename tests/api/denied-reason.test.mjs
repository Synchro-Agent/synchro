// Bị từ chối một tính năng: tài khoản chưa xác minh email được bảo xác minh email, chỉ khi xác minh xong thì dùng được;
// phần quản trị viên đã tắt thì nói là quản trị viên. Chạy trên mã máy chủ thật, không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 400));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-denied-"));
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), DATA_KEY: "k", SYNCHRO_MIN_FREE_MB: "1",
  WS_AGENT_URL: "http://127.0.0.1:9", WS_AGENT_SECRET: "s".repeat(40),
});
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
try {
  const M = await loadTs(["authstore", "workspace", "browserext", "tasks", "runs", "server/taskagent",
    "server/routes/connectors"]);
  const { authstore: A, workspace: W, browserext: X, tasks: T, runs: RN } = M;
  A.setSetting("verify_since", "1");
  A.setVerifyGate(true);
  const mk = (email, verified) => A.createUser({ email, name: email, verified });
  const fresh = mk("moi@denied.test", false), member = mk("cu@denied.test", true), both = mk("ca-hai@denied.test", false);
  const off = (u) => {
    A.db().prepare("UPDATE users SET perms = ? WHERE id = ?")
      .run(JSON.stringify({ features: { code: false, sandbox: false, chrome: false, connectors: false } }), u.id);
    return A.getUser(u.id);
  };
  const people = [
    ["chưa xác minh", A.getUser(fresh.id), A.VERIFY_FIRST],
    ["quản trị viên tắt", off(member), /^Quản trị viên chưa cho phép/],
    // Xác minh xong vẫn chưa dùng được: bảo xác minh là chỉ sai đường.
    ["vừa chưa xác minh vừa bị tắt", off(both), /^Quản trị viên chưa cho phép/],
  ];
  const said = async (f) => { try { return { got: await f() }; } catch (e) { return { error: e.message, status: e.status }; } };
  const agentRun = async (u) => {
    const id = RN.startRun(u, "agent", { task: { id: "t1", title: "t" }, sid: "1", messages: [] }, `c-${u.id}`);
    for (let i = 0; i < 100; i++) {
      const r = RN.getRun(id, u.id);
      if (r.status !== "running") return { error: r.result?.error, status: r.http };
      await new Promise((y) => setTimeout(y, 20));
    }
    return { error: "không xong" };
  };
  const request = (u) => {
    const cookie = A.createSession(u, new Request("http://x.test/"), "password").split(";")[0];
    return new Request("http://x.test/api", { headers: { cookie } });
  };
  for (const [who, u, want] of people) {
    console.log(who);
    const right = (m) => (typeof want === "string" ? m === want : want.test(m ?? ""));
    const cases = {
      "workspace": await said(() => W.requireWs(u)),
      "ghép Chrome": await said(() => X.redeemPairCode(X.newPairCode(u.id).code, {})),
      "việc tự động bằng Synchro Code": await said(() => T.createTask(u.id, { title: "t", prompt: "p", engine: "code",
        schedule: { kind: "daily", time: "08:00", tz: "Asia/Ho_Chi_Minh" } })),
      "lượt chạy của việc đó": await agentRun(u),
      "connector": await said(() => M["server/routes/connectors"].connectorUser(request(u))),
    };
    for (const [n, r] of Object.entries(cases)) ok(r.status === 403 && right(r.error), n, r);
    const g = A.featureGate(request(u), "code"), j = await g.json();
    ok(g.status === 403 && right(j.error) && !!j.verify === (who === "chưa xác minh"), "cổng tính năng của API", j);
  }
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
