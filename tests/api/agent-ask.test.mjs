// Model hỏi người dùng ngay giữa lượt Levitate (công cụ ask_user): thẻ câu hỏi, câu trả lời thành kết quả công cụ nên lượt
// chạy tiếp, cho cả khóa API lẫn gói qua cầu nối. Người khác hay phiên khác không trả lời hộ được; Bỏ qua, hết giờ, Dừng
// và lượt không có ai xem đều có lời đáp riêng. Tải lại trang giữa chừng vẫn còn câu hỏi.
import { loadTs } from "../lib/ts.mjs";
import { API, counter, openPowers, PLAN, tool } from "../lib/powerlab.mjs";

const { ok, end } = counter();
const { agentfold: F } = await loadTs(["agentfold"]);
const L = await openPowers({ more: ["server/agentask"] });
const QS = [
  { q: "Lưu dữ liệu ở đâu?", note: "Đổi về sau khá tốn công", options: [{ label: "SQLite", note: "Một tệp" }, { label: "Postgres" }] },
  { q: "Cần những trang nào?", multi: true, options: ["Trang chủ", "Giá", "Liên hệ"] },
];
const pick = { ok: true, answers: [{ pick: ["Postgres"] }, { pick: ["Giá", "Liên hệ"], other: "Thêm blog" }] };

for (const model of [API, PLAN]) {
  console.log(`\n${model}`);
  let r = await L.turn({ model, text: tool("ask_user", { questions: QS }),
    on: (e, sid) => (e.t === "question" ? { ...pick, sid } : null) });
  const q = r.of("question")[0], a = r.of("answered")[0];
  ok(q?.qs.length === 2 && q.qs[0].options[1].label === "Postgres" && q.qs[1].multi === true, "thẻ có đủ câu và lựa chọn", r.evs);
  ok(r.answers[0]?.status === 200 && a?.a?.[1].other === "Thêm blog", "câu trả lời được nhận", [r.answers, a]);
  const at = (t) => r.evs.findIndex((e) => e.t === t);
  ok(r.results.some((x) => x.ok && /Postgres/.test(x.summary)) && r.text.length > 0
    && r.evs.findLastIndex((e) => e.t === "text") > at("answered") && at("answered") > at("question"),
    "lượt chạy tiếp sau câu trả lời, trong cùng lượt", r.evs.map((e) => e.t));
  ok(/Postgres/.test(r.text), "model đọc được lựa chọn của người dùng", r.text);
  ok(r.of("done").length === 1 && !r.of("error").length, "lượt xong bình thường", r.of("error"));

  r = await L.turn({ model, text: tool("ask_user", { questions: QS }),
    on: (e, sid) => (e.t === "question" ? { ok: false, sid } : null) });
  ok(r.of("answered")[0]?.skipped === true && /bỏ qua câu hỏi/.test(r.text) && r.of("done").length === 1,
    "Bỏ qua: model được báo tự chọn và lượt làm tiếp", [r.text, r.evs.map((e) => e.t)]);
}

console.log("\nQuyền trả lời");
{
  const seen = [];
  const r = await L.turn({ text: tool("ask_user", { questions: QS }), on: async (e, sid) => {
    if (e.t !== "question") return null;
    const post = (b) => L.call("POST", "/api/approve", { id: e.id, ...b }).then((x) => x.status);
    seen.push(await post({ ...pick, sid: "phien-khac" }));
    seen.push(await post({ ok: true, sid }));
    seen.push(await post({ ok: true, sid, answers: [{ pick: ["Không có trong thẻ"] }, { pick: ["Giá"] }] }));
    return { ...pick, sid };
  } });
  ok(seen[0] >= 400, "phiên khác không trả lời hộ được", seen);
  ok(seen[1] >= 400 && seen[2] >= 400, "thiếu câu trả lời hay lựa chọn không có trong thẻ: báo lỗi, thẻ vẫn chờ", seen);
  ok(r.answers[0]?.status === 200 && r.of("answered").length === 1, "câu trả lời đúng vẫn nhận sau đó", r.answers);
}

console.log("\nDừng, hết giờ, không có ai");
{
  let stop;
  const r = await L.turn({ text: tool("ask_user", { questions: QS }), on: (e, sid) => {
    if (e.t === "question") stop = L.call("DELETE", `/api/agent?sid=${sid}`);
    return null;
  } });
  await stop;
  ok(r.of("question").length === 1 && !r.of("answered").some((x) => x.a), "Dừng khi đang hỏi: lượt kết thúc, không treo", r.evs);
}
{
  const { askUser, cleanQuestions, cleanAnswers } = L.m["server/agentask"];
  const evs = [], mk = (o) => askUser({ uid: L.user.id, sid: "1", emit: (e) => evs.push(e), signal: new AbortController().signal,
    unattended: false, ...o });
  const quiet = await mk({ unattended: true }).run({ questions: QS });
  ok(!evs.length && /tự chọn/.test(quiet.content), "không có ai xem: không hiện thẻ, model tự chọn và nói rõ", quiet);
  const bad = await mk({}).run({ questions: [{ q: "Một lựa chọn?", options: ["A"] }] });
  ok(bad.is_error && !evs.length, "câu hỏi thiếu lựa chọn: báo model sửa, không hiện thẻ", bad);
  const many = cleanQuestions(Array.from({ length: 5 }, (_, i) => ({ q: `C${i}`, options: Array.from({ length: 9 }, (_, j) => `L${j}`.repeat(90)) })));
  ok(many.length === 3 && many[0].options.length <= 6 && many[0].options.every((o) => o.label.length <= 120),
    "tối đa 3 câu, 6 lựa chọn, nhãn 120 ký tự", many.map((x) => x.options.length));
  ok(cleanAnswers([{ q: "x", options: [{ label: "A" }, { label: "B" }] }], [{ pick: ["A", "B"] }])[0].pick.length === 1,
    "câu chọn một chỉ nhận một lựa chọn");
}

console.log("\nTải lại trang");
{
  let n = { ai: "", steps: [] };
  n = F.foldAgentEvent(n, { t: "question", id: "q1", qs: QS });
  const wait = F.closeFolded ? n.steps.at(-1).state : "";
  ok(n.steps.at(-1).k === "question" && wait === "wait", "câu hỏi đang chờ nằm trong bản dựng lại của lượt", n.steps);
  const done = F.foldAgentEvent(n, { t: "answered", id: "q1", a: pick.answers });
  ok(done.steps.at(-1).state === "ok" && done.steps.at(-1).a[0].pick[0] === "Postgres", "đã trả lời: giữ lựa chọn", done.steps);
  ok(F.foldAgentEvent(n, { t: "answered", id: "q1", skipped: true }).steps.at(-1).state === "skip", "bỏ qua: ghi là bỏ qua");
}
end();
