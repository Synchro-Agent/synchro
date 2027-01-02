// Connector trong lượt Levitate, bằng khóa API và bằng gói qua cầu nối: đọc thì chạy luôn, ghi thì hỏi bằng thẻ sửa được,
// quyền "luôn cho phép" là cùng bản ghi với khung chat, kết quả connector đánh dấu phiên đã đọc nội dung bên ngoài nên các
// việc ghi sau đó hỏi lại, connector mất kết nối hiện nút kết nối lại.
import { API, counter, noteServer, openPowers, PLAN, tool } from "../lib/powerlab.mjs";

const { ok, end } = counter();
const L = await openPowers({ more: ["server/agentconnect", "shared/catalog"] });
const N = await noteServer(), conn = await L.connect(N);
const C = L.m["server/connectors"], CT = L.m["server/convtrust"], AC = L.m["server/agentconnect"];
const probe = new C.ConnectorSession(L.user.id, { pol: L.m["shared/catalog"].FULL_CONN });
const fq = (n) => probe.tools.find((t) => t.fq.endsWith(n)).fq;
const [READ, MAKE, SEND, DEL] = ["search_notes", "create_note", "send_note", "delete_note"].map(fq);
const dirty = (sid) => CT.convUntrusted(L.user.id, L.conv(sid));
const ran = (name) => N.got.filter((g) => g.name === name).length;
const yes = (o = {}) => (e) => (e.t === "ask" ? { ok: true, ...o } : null);
const perm = (p) => C.updateConnector(L.user.id, conn.id, { perms: Object.fromEntries(p) });

for (const model of [API, PLAN]) {
  console.log(`\n${model}`);
  N.got.length = 0;
  let r = await L.turn({ model, text: tool(READ, { query: "lần đầu" }), on: yes({ always: true }) });
  ok(r.of("ask").length === (model === API ? 1 : 0) && ran("search_notes") === 1,
    "máy chủ tự thêm: lần đọc đầu hỏi như khung chat, “Luôn cho phép” dùng chung cho mọi model", r.of("ask"));
  r = await L.turn({ model, text: tool(READ, { query: "ra mắt" }) });
  ok(N.got[1]?.args.query === "ra mắt" && /KQ search_notes/.test(r.text), "đọc: công cụ chạy, model nhận kết quả", [N.got, r.text, r.of("error")]);
  ok(!r.of("ask").length, "đọc: không hỏi", r.of("ask"));
  ok(r.of("tool").some((t) => /Ghi chú/.test(t.label ?? "")), "bước trong hội thoại mang tên connector", r.of("tool"));
  ok(dirty(r.sid), "kết quả connector đánh dấu phiên đã đọc nội dung bên ngoài");

  r = await L.turn({ model, text: tool(MAKE, { title: "A", body: "B" }), on: (e) => (e.t === "ask"
    ? { ok: true, input: { title: "Đã sửa", body: "B" } } : null) });
  const card = r.of("ask")[0];
  ok(card?.kind === "connector" && card.conn && !card.cx?.missing && card.schema, "ghi: thẻ connector có mẫu để sửa", card);
  ok(N.got.at(-1).args.title === "Đã sửa", "chạy với tham số người dùng đã sửa", N.got);
  ok(/Người dùng đã sửa tham số/.test(r.text + JSON.stringify(r.evs)) || /Đã sửa/.test(r.text), "model biết tham số đã được sửa", r.text);

  const n = ran("create_note");
  r = await L.turn({ model, text: tool(MAKE, { title: "Không" }), on: (e) => (e.t === "ask" ? { ok: false, note: "để mai" } : null) });
  ok(ran("create_note") === n && /để mai/.test(r.text) && r.of("done").length === 1,
    "từ chối: không chạy, model nhận lời nhắn và lượt làm tiếp", [N.got, r.text]);
  ok(r.of("asked")[0]?.ok === false, "thẻ ghi lại là đã từ chối", r.of("asked"));
}

console.log("\nSau khi đọc nội dung bên ngoài");
{
  perm([["create_note", "allow"], ["send_note", "allow"]]);
  let r = await L.turn({ text: tool(MAKE, { title: "Sạch" }) });
  ok(!r.of("ask").length && ran("create_note") > 0, "đã cho phép luôn, phiên sạch: ghi không hỏi", r.of("ask"));
  const sid = r.sid;
  ok(dirty(sid), "kết quả của việc ghi cũng là nội dung ngoài");
  r = await L.turn({ sid, text: tool(MAKE, { title: "Bẩn" }), body: { perm: { mode: "auto", allow: [] } }, on: yes() });
  ok(r.of("ask").length === 1, "đã cho phép luôn nhưng phiên đã đọc nội dung ngoài: hỏi lại, cả ở chế độ Tự động", r.evs.map((e) => e.t));
  r = await L.turn({ sid, text: tool(READ, { query: "x" }) });
  ok(!r.of("ask").length, "đọc tiếp thì vẫn không hỏi");
}

console.log("\nToàn quyền: chỉ còn hỏi việc gửi đi và việc xóa");
{
  const mk = (kind, name, o = {}) => {
    const evs = [], ctl = new AbortController();
    const t = AC.connectTurn({ user: L.user, conv: `code-full-${name}`, project: false, unattended: false, signal: ctl.signal,
      rights: { full: () => true, asks: (k) => k !== "connector-write" }, taint: () => {},
      emit: (e) => { evs.push(e); if (e.t === "ask") setTimeout(() => L.call("POST", "/api/approve", { id: e.id, ok: true }), 5); }, ...o });
    return { evs, run: (n, i) => t.extra.find((x) => x.name === n).run(i), t };
  };
  perm([["create_note", "ask"], ["send_note", "allow"], ["delete_note", "ask"]]);
  let k = mk("w", "a"); await k.run(MAKE, { title: "T" });
  ok(!k.evs.some((e) => e.t === "ask"), "ghi thường: không hỏi", k.evs);
  k = mk("s", "b"); await k.run(SEND, { to: "a@b.c", body: "x" });
  ok(k.evs.some((e) => e.t === "ask"), "gửi đi: vẫn hỏi, kể cả đã cho phép luôn", k.evs);
  k = mk("d", "c"); await k.run(DEL, { id: "n1" });
  ok(k.evs.some((e) => e.t === "ask"), "xóa: vẫn hỏi", k.evs);
  const n = N.got.length;
  k = mk("u", "d", { unattended: true, rights: { full: () => false, asks: () => true } });
  const out = await k.run(DEL, { id: "n1" });
  ok(out.is_error && N.got.length === n && !k.evs.some((e) => e.t === "ask"), "không có ai xem: không chạy, không treo", out);
  // CLI hủy lời gọi đang chờ duyệt: thẻ đóng, duyệt muộn cũng không chạy.
  const evs = [], ctl = new AbortController(), cancel = new AbortController();
  const t = AC.connectTurn({ user: L.user, conv: "code-cancel", project: false, unattended: false, signal: ctl.signal,
    rights: { full: () => false, asks: () => true }, taint: () => {}, emit: (e) => { evs.push(e); if (e.t === "ask") setTimeout(() => cancel.abort(), 5); } });
  const c = await t.extra.find((x) => x.name === DEL).run({ id: "n1" }, { cancel: cancel.signal });
  ok(c.is_error && N.got.length === n && evs.find((e) => e.t === "asked")?.gone, "lời gọi bị hủy khi đang chờ duyệt: thẻ đóng, không chạy", evs);
}

console.log("\nLoại việc ghi");
{
  const tl = (name, hint) => ({ tool: { name, annotations: hint ? { destructiveHint: true } : {} } });
  const K = (n, h) => AC.connKind(tl(n, h), {});
  ok(K("create_page") === "connector-write" && K("updateIssue") === "connector-write", "tạo, sửa: ghi thường");
  ok(K("send_email") === "send" && K("create_and_publish_post") === "send", "gửi, đăng: gửi đi");
  ok(K("delete_file") === "destroy" && K("create_page", true) === "destroy" && K("frobnicate") === "destroy",
    "xóa, máy chủ tự khai là phá hủy, hay không nhận ra: luôn hỏi");
}

console.log("\nMất kết nối");
{
  L.m.authstore.db().prepare("UPDATE connectors SET status = 'needs_auth' WHERE id = ?").run(conn.id);
  for (const model of [API, PLAN]) {
    const r = await L.turn({ model, text: tool("connector_reconnect", { connector: "Ghi chú" }) });
    const a = r.of("app")[0];
    ok(a?.kind === "conn" && a.d.id === conn.id, `${model}: hiện nút kết nối lại đúng connector`, r.evs.map((e) => [e.t, e.label ?? e.error]));
  }
}
end();
