// Brain, bộ nhớ, tìm web và tệp dự án trong lượt Levitate: cùng dữ liệu với khung chat. Ghi chú liên quan tới câu hỏi đi
// kèm tin vừa gửi, model tự tìm và ghi thêm được bằng cả khóa API lẫn gói; việc nền không mang dữ liệu riêng của người dùng;
// kết quả tìm web đánh dấu phiên đã đọc nội dung bên ngoài nên đẩy code hỏi lại.
import { API, counter, openPowers, PLAN, tool } from "../lib/powerlab.mjs";

const { ok, end } = counter();
const L = await openPowers({ more: ["memory", "chatstore", "server/agentpowers"] });
const B = L.m["server/brain"], M = L.m.memory, CT = L.m["server/convtrust"], uid = L.user.id;
B.saveNote(L.user, "Quy ước dự án Hải Âu", { body: "Dự án Hải Âu dùng Postgres, tên bảng số ít, màu chủ đạo xanh rêu." });
M.addMemory(uid, ["Thích câu trả lời ngắn gọn."], "manual");
const dirty = (sid) => CT.convUntrusted(uid, L.conv(sid));
const last = () => L.sent.filter((b) => (b.tools ?? []).some((t) => t.name === "ask_user"));
const lastUser = (b) => JSON.stringify(b.messages.filter((m) => m.role === "user").at(-1));

console.log("Nhớ lại");
{
  L.sent.length = 0;
  await L.turn({ text: "Dựng lược đồ dữ liệu cho dự án Hải Âu theo đúng quy ước" });
  const b = last()[0];
  ok(b && /xanh rêu|tên bảng số ít/.test(lastUser(b)), "ghi chú liên quan đi kèm tin vừa gửi", b && lastUser(b));
  ok(/Thích câu trả lời ngắn gọn/.test(JSON.stringify(b?.system)), "bộ nhớ của người dùng có trong hướng dẫn");
  ok(["brain_search", "brain_read", "brain_write", "web_search"].every((n) => b?.tools.some((t) => t.name === n)),
    "công cụ Brain và tìm web có trong lượt", b?.tools.map((t) => t.name));
}
console.log("\nModel tự dùng Brain");
for (const model of [API, PLAN]) {
  let r = await L.turn({ model, text: tool("brain_search", { query: "Hải Âu" }) });
  ok(/Quy ước dự án Hải Âu/.test(r.text), `${model}: tìm được ghi chú`, r.text);
  ok(!dirty(r.sid), `${model}: Brain là dữ liệu của người dùng, không đánh dấu phiên`);
  r = await L.turn({ model, text: tool("brain_write", { title: `Ghi từ ${model.slice(0, 4)}`, content: "Dùng khóa chính uuid." }) });
  ok(B.queryNotes(uid, "uuid", 8).some((x) => x.note.title.startsWith("Ghi từ")), `${model}: ghi được ghi chú mới`, r.text);
}
console.log("\nViệc chạy khi người dùng vắng mặt");
{
  const p = L.m["server/agentpowers"].turnPowers({ user: L.user, sid: "nen", messages: [{ role: "user", content: "Dự án Hải Âu" }],
    rights: { full: () => false, asks: () => false }, unattended: true, personal: false, learn: true, emit: () => {},
    signal: new AbortController().signal });
  ok(!p.defs(false).some((t) => t.name.startsWith("brain_")) && !(await p.recall) && !/ngắn gọn/.test(p.prompt),
    "việc nền không mang ghi chú và bộ nhớ riêng, như việc tự động của khung chat", p.defs(false).map((t) => t.name));
}
console.log("\nTìm web");
{
  const r = await L.turn({ text: tool("web_search", { query: "giá vàng" }) });
  ok(r.results.some((x) => x.ok), "khóa API: tìm web chạy và lượt làm tiếp", r.evs.filter((e) => e.t !== "text"));
  ok(dirty(r.sid), "kết quả tìm web đánh dấu phiên đã đọc nội dung bên ngoài");
  const n = L.ran.length;
  const p = await L.turn({ sid: r.sid, text: tool("git_push", {}), body: { perm: { mode: "auto", allow: ["push"] } },
    on: (e) => (e.t === "ask" ? { ok: false } : null) });
  ok(p.of("ask")[0]?.kind === "git" || p.of("ask").length === 1, "đẩy code sau đó hỏi lại, cả ở Tự động", p.evs.filter((e) => e.t !== "text"));
  ok(!L.ran.slice(n).some((c) => /git .*push/.test(c)), "từ chối thì không đẩy", L.ran.slice(n));
  const c = await L.turn({ text: tool("git_push", {}), body: { perm: { mode: "auto", allow: [] } } });
  ok(!c.of("ask").length, "phiên sạch ở Tự động: không hỏi", c.of("ask"));
}
console.log("\nDự án và mục đã chọn ở ô soạn");
{
  const doc = { id: 7001, name: "Hải Âu", ins: "Luôn viết test trước.", ctx: [{ name: "api.md", text: "Điểm cuối /v2/orders trả JSON." }] };
  L.m.chatstore.pushItems(uid, [{ kind: "project", id: "7001", data: JSON.stringify(doc), upd: Date.now() }]);
  L.sent.length = 0;
  await L.turn({ text: "Viết client", body: { project: 7001, picks: { skills: ["frontend-design"], connectors: [], notes: ["Quy ước dự án Hải Âu"] } } });
  const b = last()[0], sys = JSON.stringify(b?.system);
  ok(/Luôn viết test trước/.test(sys) && /v2\/orders/.test(sys), "hướng dẫn và tệp của dự án có trong lượt", sys?.slice(-600));
  ok(/user_picks/.test(lastUser(b)) && /frontend-design/.test(lastUser(b)) && /tên bảng số ít/.test(lastUser(b)),
    "kỹ năng và ghi chú người dùng chọn đi cạnh tin nhắn", lastUser(b));
}
end();
