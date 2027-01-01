// Một việc Autopilot chạy thật bằng Levitate (agent của Synchro và gói qua cầu nối) gọi connector gửi đi: dù connector
// đang để "Luôn cho phép", nơi nhận không thấy gì cho tới khi người dùng bấm Gửi; bấm rồi thì nhận đúng một lần.
// Đếm lời gọi tới máy chủ connector giả, không đọc lời đáp.
import { API, counter, noteServer, openPowers, PLAN, tool } from "../lib/powerlab.mjs";

const { ok, end } = counter();
const L = await openPowers({ more: ["server/taskagent", "server/tasks", "server/runs", "server/automate",
  "shared/catalog"] });
const N = await noteServer(), conn = await L.connect(N), u = L.user;
const C = L.m["server/connectors"], T = L.m["server/tasks"], R = L.m["server/runs"], A = L.m["server/automate"];
const probe = new C.ConnectorSession(u.id, { pol: L.m["shared/catalog"].FULL_CONN });
const fq = (n) => probe.tools.find((t) => t.fq.endsWith(n)).fq;
const [READ, SEND] = ["search_notes", "send_note"].map(fq);
C.updateConnector(u.id, conn.id, { perms: { [READ]: "allow", [SEND]: "allow", search_notes: "allow", send_note: "allow" } });
const sent = () => N.got.filter((g) => g.name === "send_note");
const run = async (model, prompt, o = {}) => {
  const t = T.createTask(u.id, { title: "Việc", prompt, engine: "code", model, ...o,
    schedule: { kind: "daily", time: "08:00", tz: "Asia/Ho_Chi_Minh" } });
  const { run: id } = await T.runNow(u.id, t.id);
  let done = R.getRun(id, u.id);
  for (let i = 0; i < 400 && done.status === "running"; i++) {
    await new Promise((f) => setTimeout(f, 100));
    done = R.getRun(id, u.id);
  }
  return { t, done, wait: T.listProposals(u.id).filter((p) => p.task === t.id) };
};

for (const model of [API, PLAN]) {
  console.log(`\n${model}`);
  N.got.length = 0;
  let r = await run(model, tool(READ, { query: "báo giá" }));
  ok(r.done?.status === "done" && N.got.length === 1 && !r.wait.length, "đọc: chạy luôn, không chờ duyệt", [r, N.got]);

  r = await run(model, tool(SEND, { to: "minh@x.vn", body: `Báo giá ${model}` }));
  ok(r.done?.status === "done", "lượt chạy xong, không đứng chờ", r.done);
  ok(!sent().length, "gửi: nơi nhận chưa thấy gì", N.got);
  ok(r.wait.length === 1 && r.wait[0].status === "pending", "gửi: một mục trong Cần duyệt", r.wait);
  const p = r.wait[0];
  if (p) await A.decideProposal(u, p.id, "approve", undefined, p.decidedAt);
  ok(sent().length === 1 && sent()[0].args.to === "minh@x.vn", "bấm Gửi: nhận đúng một lần", N.got);

  r = await run(model, tool(SEND, { to: "lan@x.vn", body: `Tự gửi ${model}` }), { send: true });
  ok(sent().length === 2 && !r.wait.length, "việc được tự gửi: gửi luôn", [N.got, r.wait, r.done]);
}
end();
