// Từ chối một công cụ trên thẻ duyệt: model nhận lời dặn "đừng thử lại bằng cách khác", còn người dùng chỉ thấy bước đó
// ghi "Bạn đã từ chối" màu thường. Trước đây bước này hiện "1 lỗi" màu đỏ kèm nguyên câu dặn model. Chạy thật phần hỏi
// duyệt và phần chạy công cụ trong một lượt bền, connector do bài kiểm đóng vai. Không cần máy chủ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 600));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-deny-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "deny-test" });
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { "chat/tools": T, "chat/approvals": AP, "server/approvals": GATE, runs: RN, authstore: AS, worktone: W,
  "i18n-server": TR } = await loadTs(
  ["chat/tools", "chat/approvals", "server/approvals", "runs", "authstore", "worktone", "i18n-server"]);
const me = AS.createUser({ email: "deny@synchro.test", name: "D", verified: true });

let ran = 0;
const ct = { fq: "notes__create", cname: "Ghi chú", color: "#777", tool: { name: "create", title: "Tạo ghi chú",
  description: "Tạo một ghi chú.", inputSchema: { type: "object", properties: { title: { type: "string" } } } } };
const sess = { uid: me.id, offline: [], get: (n) => (n === ct.fq ? ct : null), perm: () => "ask", mutating: () => true,
  isRead: () => false, onceOnly: () => false, allowAlways() {}, allowChat() {}, close() {},
  call: async () => { ran++; return { content: "Đã tạo.", is_error: false }; } };
const ad = { results: (calls, res) => calls.map((c, i) => ({ id: c.id, content: res[i].content })) };
let body = null;
RN.registerExec("deny", async () => ({ http: 200, json: await body() }));
/** Một lượt gọi công cụ connector; answer: câu trả lời của người dùng trên thẻ duyệt. */
const turn = async (answer) => {
  const x = { list: [], scripts: false, sess, uid: me.id, code: false, net: false, outs: [], trace: [], used: [] };
  const call = { id: "c1", name: ct.fq, input: { title: "Họp" } }, m = [];
  body = async () => {
    const d = await AP.askConnector(x, call);
    await T.execute(ad, m, x, [call], [], { c1: d });
    return { text: "Xong." };
  };
  const id = RN.startRun(me, "deny", {}, null);
  let told = false;
  for (let i = 0; i < 400 && RN.getRun(id, me.id).status === "running"; i++) {
    const card = RN.getRun(id, me.id).events.find((e) => e.kind === "ask");
    if (card && !told) { told = true; GATE.answer(me.id, JSON.parse(card.text).id, answer); }
    await new Promise((r) => setTimeout(r, 25));
  }
  const run = RN.getRun(id, me.id), res = run.events.find((e) => e.kind === "res");
  return { model: String(m[0]?.content ?? ""), step: res && JSON.parse(res.text), trace: x.trace, out: run.result };
};

try {
  console.log("1. Bấm Từ chối");
  let r = await turn({ ok: false });
  ok(ran === 0, "công cụ không chạy", ran);
  ok(/Đừng thử lại bằng cách khác/.test(r.model), "model vẫn được dặn không tìm cách khác", r);
  ok(r.step?.sum === "Bạn đã từ chối", "bước công cụ ghi “Bạn đã từ chối”, không lộ câu dặn model", r.step);
  ok(TR.trOn(r.step.sum, "en") === "You declined", "có bản tiếng Anh");
  const item = [{ seq: 1, label: "Tạo ghi chú", ...r.step }];
  ok(W.toolErrNote(item, item, {}) === null, "không đếm thành lỗi đỏ", W.toolErrNote(item, item, {}));
  ok(r.trace[0]?.status === "denied", "lịch sử gửi model ở lượt sau vẫn ghi là không được phép", r.trace);

  console.log("2. Từ chối kèm lời nhắn");
  r = await turn({ ok: false, note: "Gửi cho Lan trước" });
  ok(/Gửi cho Lan trước/.test(r.model) && r.step?.sum === "Bạn đã từ chối", "model đọc lời nhắn, người dùng thấy gọn", r);

  console.log("3. Cho phép, công cụ lỗi thật thì vẫn là lỗi");
  r = await turn({ ok: true });
  ok(ran === 1 && r.step?.ok === true && !r.step.perm, "cho phép thì chạy bình thường", [ran, r]);
  sess.call = async () => ({ content: "Máy chủ lỗi 500.", is_error: true });
  r = await turn({ ok: true });
  const bad = [{ seq: 1, label: "Tạo ghi chú", ...r.step }];
  ok(W.toolErrNote(bad, bad, {})?.tone === "bad", "công cụ hỏng thật vẫn báo đỏ", r.step);
} catch (e) { ok(false, "chạy hết bài", e.stack); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
