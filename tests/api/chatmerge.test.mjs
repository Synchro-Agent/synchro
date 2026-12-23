// Trộn hai bản của cùng một đoạn chat (shared/chatmerge.ts) và luật ghi có base ở kho máy chủ (server/chatstore.ts).
// Luật gốc: không tin nào của người dùng biến mất trừ khi chính người dùng đã bỏ nó. Tự chạy được, không cần
// dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0,
  fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-chatmerge-"));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "k";
process.env.SYNCHRO_MIN_FREE_MB = "1";
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { chatmerge: M, authstore: A, chatstore: CS } = await loadTs(["chatmerge", "authstore", "chatstore"]);

const u = (time, o = {}) => ({ role: "user", text: `u${time}`, time, ...o });
const a = (time, text = `a${time}`, o = {}) => ({ role: "ai", text, time, done: true, ...o });
const chat = (msgs, o = {}) => ({ id: 1, title: "T", msgs, ...o });
const line = (c) => c?.msgs.map((m) => m.text).join(" ");
const base = (users = [], cut = []) => ({ users: users.map(String), cut: cut.map(String) });

console.log("1. Cả hai bên cùng nhắn thêm");
{
  const g = [u(1), a(2)];
  ok(
    line(M.mergeChats(chat([...g, u(20), a(21)]), chat([...g, u(10), a(11)]), base([1]))) === "u1 a2 u10 a11 u20 a21",
    "theo giờ gửi",
  );
  ok(
    line(
      M.mergeChats(chat([...g, u(5), a(6), u(30), a(31)]), chat([...g, u(10), a(11), u(40), a(41)]), base([1])),
    ) === "u1 a2 u5 a6 u10 a11 u30 a31 u40 a41",
    "xen kẽ: mỗi câu trả lời đi cùng câu hỏi của nó",
  );
  ok(
    line(M.mergeChats(chat([...g, u(5)]), chat([...g, u(10), a(11)]), base())) === "u1 a2 u5 u10 a11",
    "không biết dựa vào bản nào: giữ hết tin của cả hai",
  );
  const live = M.mergeChats(chat([...g, u(5), a(6, "", { run: "r" })]), chat([...g, u(10), a(11)]), base([1]), {
    live: true,
  });
  ok(
    live.msgs.at(-1).run === "r" && line(live) === "u1 a2 u10 a11 u5 ",
    "lượt đang chạy ở đây luôn nằm cuối (trang ghi chữ vào tin cuối)",
    line(live),
  );
}

console.log("2. Cùng một câu hỏi, hai câu trả lời");
{
  const q = u(1),
    run = chat([q, a(2, "dở", { run: "r" })]),
    done = chat([q, a(9, "đủ")]),
    bad = chat([q, a(8, "", { failed: true })]);
  ok(
    line(M.mergeChats(run, done, base([1]))) === "u1 đủ" && line(M.mergeChats(done, run, base([1]))) === "u1 đủ",
    "bản đã xong thắng bản còn dở, ở phía nào cũng vậy",
  );
  ok(
    line(M.mergeChats(bad, done, base([1]))) === "u1 đủ" && line(M.mergeChats(done, bad, base([1]))) === "u1 đủ",
    "câu trả lời xong thắng thẻ lỗi",
  );
  ok(line(M.mergeChats(chat([q, a(20, "mới")]), done, base([1]))) === "u1 mới", "cả hai đã xong: bản mới hơn");
}

console.log("3. Sửa và bỏ tin");
{
  const g = [u(1), a(2), u(3), a(4)];
  ok(
    line(M.mergeChats(chat([u(1), a(2), u(30), a(31)]), chat(g, { title: "Mới" }), base([1, 3], [3]))) ===
      "u1 a2 u30 a31",
    "ở đây sửa tin, bên kia không nhắn gì: theo bản sửa",
  );
  ok(
    line(M.mergeChats(chat(g, { title: "Đổi tên" }), chat([u(1), a(2), u(30), a(31)]), base([1, 3]))) ===
      "u1 a2 u30 a31",
    "bên kia sửa tin, ở đây chỉ đổi tên: theo bản sửa",
  );
  ok(
    M.mergeChats(chat([u(1), a(2), u(30), a(31)]), chat([...g, u(5), a(6)]), base([1, 3], [3])) === null,
    "ở đây sửa, bên kia nhắn tiếp: rẽ nhánh",
  );
  ok(
    M.mergeChats(chat([...g, u(5), a(6)]), chat([u(1), a(2), u(30), a(31)]), base([1, 3])) === null,
    "bên kia sửa, ở đây nhắn tiếp: rẽ nhánh",
  );
  ok(
    M.mergeChats(chat([u(1), a(2), u(30)]), chat([u(1), a(2), u(40)]), base([1, 3], [3])) !== undefined,
    "hai bên cùng sửa: có kết quả",
  );
}

console.log("3b. Chạy lại một tin mà bên kia đã sửa đi");
{
  const there = chat([u(1), a(2), u(30), a(31)]);
  const run = (at, done, o = {}) => chat([u(1), a(2), u(3), a(done, "lại", { dur: done - at, ...o })]);
  const m = M.mergeChats(run(40, 50), there, base([1, 3]));
  ok(line(m) === "u1 a2 u30 a31 u3 lại" && m.msgs[4].time === 40, "chạy lại sau lúc sửa: thành lượt mới, không mất", m);
  const both = chat([u(1), a(2), u(30), a(31), ...run(40, 50).msgs.slice(2)]);
  ok(line(M.mergeChats(both, there, base([1, 3]))) === "u1 a2 u30 a31 u3 lại",
    "ở đây đã thấy bản sửa lúc đang chạy: cũng giữ");
  ok(line(M.mergeChats(run(20, 50), there, base([1, 3]))) === "u1 a2 u30 a31",
    "đang chạy từ trước lúc sửa: theo bản sửa");
  ok(line(M.mergeChats(run(40, 50), chat([u(1), a(2)]), base([1, 3]))) === "u1 a2", "bên kia chỉ bỏ tin: theo bên kia");
}

console.log("4. Tin nhắn thêm giữa lượt, tóm tắt, phản biện, tên");
{
  const st = (time, seq) => u(time, { text: "thêm", steer: true, seq });
  const l = chat([u(1), a(2), st(3, 7), a(4)]),
    r = chat([u(1), a(2), st(5, 7), a(6, "a6")]);
  ok(
    M.mergeChats(l, r, base([1])).msgs.filter((m) => m.steer).length === 1,
    "hai máy cùng xem một lượt, mỗi máy đóng dấu giờ riêng: vẫn là một tin",
  );
  const more = M.mergeChats(chat([u(1), a(2), st(3, 7), a(4)]), chat([u(1), a(9, "a9")]), base([1]));
  ok(line(more) === "u1 a2 thêm a4", "tin nhắn thêm chỉ một bên có thì không mất", line(more));
  const g = [u(1), a(2), u(3), a(4)],
    cp = { upto: 2, text: "tóm tắt", at: 1 };
  ok(
    M.mergeChats(chat([...g, u(9)], { compact: cp }), chat([...g, u(8)]), base([1, 3])).compact?.upto === 2,
    "tóm tắt còn đúng thì giữ",
  );
  ok(
    !M.mergeChats(chat([u(1), a(2), u(9)], { compact: { ...cp, upto: 3 } }), chat([u(1), a(2), u(8)]), base([1]))
      .compact,
    "tóm tắt không còn khớp các tin đầu thì bỏ",
  );
  const m = M.mergeChats(
    chat(g, { title: "L", critic: { x: 1 } }),
    chat(g, { title: "R", critic: { y: 2 } }),
    base([1, 3]),
    { localNewer: false },
  );
  ok(m.title === "R" && m.critic.x === 1 && m.critic.y === 2, "tên theo bên sửa sau; kết quả phản biện giữ cả hai");
}

console.log("5. Ngẫu nhiên 4000 lần: không mất tin, không lặp tin, hai máy trộn chéo ra cùng danh sách tin");
{
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  let bad = null;
  for (let i = 0; i < 4000 && !bad; i++) {
    let t = 1;
    const g = Array.from({ length: 1 + rnd(4) }, () => [u(t++), a(t++)]).flat();
    const L = [...g],
      R = [...g];
    for (let k = rnd(7); k > 0; k--) (rnd(2) ? L : R).push(u(t++), a(t++));
    const users = M.userKeys(g),
      both = [M.mergeChats(chat(L), chat(R), { users, cut: [] }), M.mergeChats(chat(R), chat(L), { users, cut: [] })];
    const want = [...new Set([...M.userKeys(L), ...M.userKeys(R)])].sort().join();
    for (const c of both)
      if (!c || M.userKeys(c.msgs).sort().join() !== want) bad = { L: line(chat(L)), R: line(chat(R)), got: line(c) };
    if (!bad && line(both[0]) !== line(both[1])) bad = { x: line(both[0]), y: line(both[1]) };
  }
  ok(!bad, "đủ tin và như nhau", bad);
}

console.log("5b. Tên, ghim: bên nào đổi thì giữ");
{
  const base = { users: ["1"], cut: [], fields: M.fieldsOf(chat([u(1)], { title: "T" })) };
  const L = chat([u(1), u(2)], { title: "T" }), R = chat([u(1)], { title: "Tên mới", named: true, pinned: true });
  const x = M.mergeChats(L, R, base);
  ok(x?.title === "Tên mới" && x.named && x.pinned && line(x) === "u1 u2", "chỉ bên kia đổi tên: giữ tên mới", x);
  const y = M.mergeChats({ ...L, title: "Tên ở đây" }, R, base);
  ok(y?.title === "Tên ở đây", "cả hai cùng đổi: bên mới hơn (ở đây) thắng như trước", y);
  const z = M.mergeChats(L, { ...R, title: "T", named: undefined, pinned: undefined }, base);
  ok(z?.title === "T" && !z.pinned, "không ai đổi: như cũ", z);
  const v = M.mergeChats({ ...L, pinned: true }, chat([u(1)], { title: "T" }), base);
  ok(v?.pinned === true, "chỉ ở đây ghim: giữ", v);
  const n = M.mergeChats(L, R, { users: ["1"], cut: [] });
  ok(n?.title === "T", "không biết bản gốc (dữ liệu cũ): bên mới hơn thắng như trước", n);
}

console.log("6. Kho máy chủ: ghi có base");
try {
  const who = A.createUser({ email: "m@merge.test", name: "M", verified: true }).id,
    now = Date.now();
  const put = (msgs, o) => CS.pushItems(who, [{ kind: "chat", id: "1", data: JSON.stringify(chat(msgs)), ...o }])[0];
  const got = () => line(JSON.parse(CS.itemsByKey(who, ["chat:1"])[0].data));
  let r = put([u(1)], { upd: now - 900, base: 0 });
  ok(r.ok, "đoạn chat mới: nhận", r);
  const first = r.upd;
  r = put([u(1), u(2)], { upd: now - 800, base: first });
  ok(r.ok && got() === "u1 u2", "dựa đúng bản hiện có: nhận", r);
  const second = r.upd;
  r = put([u(1), u(3)], { upd: now, base: first });
  ok(
    !r.ok && r.conflict && r.upd === second && got() === "u1 u2",
    "dựa vào bản cũ dù mốc giờ mới hơn: báo xung đột, không ghi",
    r,
  );
  r = put([u(1), u(2)], { upd: now, base: first });
  ok(r.ok && r.upd === second, "gửi lại đúng nội dung đang có (mất trả lời lần trước): coi là xong", r);
  r = put([u(1), u(2), u(4)], { upd: 10, base: second });
  ok(r.ok && r.upd > second && got() === "u1 u2 u4", "đồng hồ thiết bị chậm: vẫn nhận và mốc tiến lên", r);
  const third = r.upd;
  r = put([u(1), u(9)], { upd: now });
  ok(!r.ok && !r.conflict && r.upd === third && got() === "u1 u2 u4", "bản app cũ làm mất tin đang có: từ chối", r);
  r = put([u(1), u(2), u(4), u(9)], { upd: now });
  ok(r.ok, "bản app cũ chỉ thêm tin: như trước", r);
  // Bản app cũ không gửi base: sửa lại tin trong bản chính trình duyệt đó vừa ghi thì nhận, trình duyệt khác (chưa nhận
  // tin mới) thì vẫn thua như trước.
  const old = (msgs, by) =>
    CS.pushItems(who, [{ kind: "chat", id: "3", upd: Date.now(), data: JSON.stringify(chat(msgs, { id: 3 })) }], {
      by,
    })[0];
  const got3 = () => line(JSON.parse(CS.itemsByKey(who, ["chat:3"])[0].data));
  old([u(1), u(2)], "s1");
  r = old([u(1), u(6)], "s2");
  ok(!r.ok && got3() === "u1 u2", "trình duyệt khác bỏ tin nó chưa thấy: từ chối", r);
  r = old([u(1), u(7)], "s1");
  ok(r.ok && got3() === "u1 u7", "chính trình duyệt ghi bản hiện có sửa lại tin: nhận", r);
  r = old([u(1), u(7), u(8)], undefined);
  r = old([u(1), u(9)], "s1");
  ok(!r.ok && got3() === "u1 u7 u8", "bản hiện có do việc nền ghi (không rõ trình duyệt): từ chối", r);
  CS.pushItems(who, [{ kind: "chat", id: "1", upd: now, deleted: true }]);
  r = put([u(1), u(5)], { upd: now - 5, base: third });
  ok(!r.ok && r.deleted && !r.wiped, "đã xóa riêng đoạn này: báo đã xóa", r);
  CS.pushItems(who, [
    { kind: "chat", id: "2", upd: Date.now() - 1, base: 0, data: JSON.stringify(chat([u(1)], { id: 2 })) },
  ]);
  CS.wipeItems(who, Date.now());
  ok(
    CS.itemsByKey(who, ["chat:2"])[0].wiped === true &&
      (await CS.changesSince(who, 0)).items.find((x) => x.id === "2").wiped,
    'xóa bởi "xóa tất cả": có dấu riêng',
  );
  const p = (data, o) => CS.pushItems(who, [{ kind: "project", id: "7", data: JSON.stringify(data), ...o }])[0];
  p({ id: 7, name: "A" }, { upd: Date.now() + 1 });
  await new Promise((k) => setTimeout(k, 5));
  ok(p({ id: 7, name: "B" }, { upd: Date.now() }).ok, "dự án: mốc mới nhất thắng như trước");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
