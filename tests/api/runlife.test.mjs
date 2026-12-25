// Vòng đời một lượt chat ở trình duyệt, phần hàm thuần (ui/runlife.ts) và lượt chạy tiếp sau khi duyệt công cụ
// (ui/llm.ts). Cả trang chạy thật: tests/ui/chat-lifecycle.mjs. Tự chạy được, không cần dev:mock.
const store = () => {
  const m = new Map();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    keys: () => [...m.keys()],
  };
};
globalThis.localStorage = store();
globalThis.sessionStorage = store();
// Web Locks của hai thẻ cùng trình duyệt: khóa nhả khi hàm giữ khóa xong, hay khi thẻ đóng (drop).
const held = new Set();
const locks = {
  request: async (name, f) => {
    held.add(name);
    await f();
    held.delete(name);
  },
  query: async () => ({ held: [...held].map((name) => ({ name })) }),
};
Object.defineProperty(globalThis, "navigator", { value: { locks }, configurable: true });
const { loadTs } = await import("../lib/ts.mjs");
const { "ui/runlife": R, "ui/llm": L } = await loadTs(["ui/runlife", "ui/llm"]);

let pass = 0,
  fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const u = (time, o = {}) => ({ role: "user", text: `u${time}`, time, ...o });
const a = (time, o = {}) => ({ role: "ai", text: `a${time}`, time, done: true, ...o });
const chat = (msgs, o = {}) => ({ id: 1, title: "T", msgs, ...o });
const line = (ms) => ms.map((m) => m.text).join(" ");

console.log("1. Tin nhắn thêm giữa lượt");
{
  const live = [u(1), a(2, { done: false, run: "r", text: "nửa" })];
  const m = R.addSteer(live, { seq: 4, text: "thêm" }, 50);
  ok(line(m) === "u1 nửa thêm " && m[1].done && !m[1].run, "đóng phần trước, thêm tin, mở câu trả lời mới", m);
  ok(
    m[2].steer && m[2].seq === 4 && m[3].run === "r" && m[3].seq === 4,
    "câu trả lời mới giữ mã lượt; tin có số bước",
  );
  ok(R.addSteer(m, { seq: 4, text: "thêm" }) === m, "phát lại bước cũ: không thêm lần hai");
  const b = R.addSteer([u(1), a(2, { done: false, run: "r", text: "" })], { seq: 1, text: "thêm" }, 50);
  ok(line(b) === "u1 thêm " && b.length === 3, "chưa viết gì: không để lại câu trả lời rỗng", b);
  ok(R.addSteer([u(1)], { seq: 1, text: "x" }).length === 1, "không có câu trả lời nào thì thôi");
  const said = (text) => [u(1), a(2, { done: false, run: "r", text: "", parts: [{ k: "say", text }] })];
  const few = R.addSteer(said("Mình sẽ"), { seq: 3, text: "thêm" }, 50);
  ok(few.length === 3 && few[1].steer && few[2].parts?.length === 1, "mới vài chữ: chuyển xuống dưới, chữ còn", few);
  const told = R.addSteer(said("Đây là câu trả lời đầu tiên đã trọn."), { seq: 3, text: "thêm" }, 50);
  ok(told.length === 4 && told[1].text.startsWith("Đây là") && !told[1].parts,
    "đã nói trọn câu: phần đóng lại có chữ, không chỉ có hàng nút", told);
  const ran = [u(1), a(2, { done: false, run: "r", text: "",
    parts: [{ k: "say", text: "Để xem." }, { k: "tools", items: [{ seq: 1, label: "x" }] }] })];
  ok(R.addSteer(ran, { seq: 3, text: "t" }, 50)[1].parts.length === 2, "đã dùng công cụ: nhật ký giữ nguyên");
}

console.log("2. Hàng chờ");
{
  const q = (id, mode, o = {}) => ({ id, chat: 1, text: `t${id}`, mode, ...o });
  const l = [q(1, "steer", { text: "ừ" }), q(2, "steer", { text: "ừ" }), q(3, "later"), q(4, "steer", { chat: 2 })];
  ok(
    R.steered(l, 1, "ừ")
      .map((x) => x.id)
      .join() === "2,3,4",
    "ghép một tin thì chỉ bỏ đúng một tin",
  );
  ok(R.steered(l, 1, "khác") === l, "chữ lạ: không đổi gì");
  ok(
    R.steersLater(l, 1)
      .map((x) => x.mode)
      .join() === "later,later,later,steer",
    "chỉ tin của đoạn chat đó",
  );
  const held = R.holdLater([...l, q(5, "later", { meant: true })], 1).map((x) => x.mode).join();
  ok(held === "steer,steer,steer,steer,later", "bấm Dừng: tin tự hẹn gửi sau vẫn chờ gửi, tin khác thôi gửi", held);
  ok(R.strayTexts(l, 1, ["ừ", "lạ", "ừ", "ừ"]).join() === "lạ,ừ", "tin của nơi khác: trừ đúng số tin đang có ở đây");
  ok(R.unreadSteers({ error: "x", steer: ["a", 3, "b"] }).join() === "a,b", "lượt lỗi: lấy tin chưa đọc kèm kết quả");
  ok(R.unreadSteers(undefined).length === 0 && R.unreadSteers({ steer: "a" }).length === 0, "không có thì rỗng");
  const chats = [chat([u(1), a(2)]), chat([u(1), a(2, { run: "r9" })], { id: 2 }), { id: 3, msgs: [], stub: true }];
  const none = new Set();
  const pick = (x, on = none, known = none) => R.nextQueued(x, chats, on, known)?.id;
  ok(pick([q(1, "later")]) === 1, "đoạn chat rảnh: gửi");
  ok(pick([q(1, "later")], new Set([1])) === undefined, "đang chạy: chờ");
  ok(pick([q(1, "later", { chat: 2 })]) === undefined, "có lượt sắp nối lại: chờ, không mở lượt song song");
  ok(pick([q(1, "later", { chat: 2 })], none, new Set(["r9"])) === 1, "lượt đó đã theo dõi xong: gửi");
  ok(pick([q(1, "later", { chat: 3 }), q(2, "later")]) === 2, "đoạn chat chưa đọc xong không chặn đoạn khác");
  ok(pick([q(1, "steer")]) === undefined, "tin đang chờ ghép không tự gửi");
}

console.log("3. Tin chờ qua lần tải lại trang");
{
  const chats = [chat([u(1)]), chat([u(1)], { id: 2, inc: true })];
  const l = [
    { id: 1, chat: 1, text: "sau", mode: "later", files: ["a.txt"], fids: { "a.txt": "f1" } },
    { id: 2, chat: 2, text: "bí mật", mode: "later" },
  ];
  R.keepQueue("A", l, chats);
  const back = R.readQueue("A", chats);
  ok(back.length === 1 && back[0].fids["a.txt"] === "f1", "giữ tin, tệp và mã tệp", back);
  ok(
    !JSON.stringify(sessionStorage.keys().map((k) => sessionStorage.getItem(k))).includes("bí mật"),
    "đoạn chat ẩn danh không bao giờ được ghi xuống",
  );
  ok(!R.readQueue("B", chats).length, "tài khoản khác không thấy");
  ok(!R.readQueue("A", [chats[1]]).length, "đoạn chat đã xóa thì bỏ tin chờ của nó");
  R.keepQueue("A", [], chats);
  ok(!sessionStorage.keys().length, "gửi hết thì không để lại gì");
  sessionStorage.setItem("u:A:queued", "{hỏng");
  ok(!R.readQueue("A", chats).length, "bản ghi hỏng: coi như trống");
}

console.log("4. Nối vào lượt đang chạy");
{
  const c = chat([u(1), a(2, { run: "r1" })]);
  ok(R.runToJoin(c, new Set()) === "r1", "câu trả lời cuối còn mã lượt: nối");
  ok(R.runToJoin(c, new Set(["r1"])) === null, "lượt đã theo dõi ở trang này: không nối lần hai");
  ok(R.runToJoin({ ...c, stub: true }, new Set()) === null, "chưa đọc xong thân: chờ");
  ok(R.runToJoin(chat([u(1), a(2)]), new Set()) === null, "đã xong: không có gì để nối");
  const mine = [u(1), a(2, { run: "r1", text: "" })],
    known = new Set(["r1"]);
  ok(R.movedOn(mine, [u(1), a(2, { run: "r2" })], known)?.[1].run === "r2", "nơi khác đã duyệt: theo lượt mới");
  ok(!!R.movedOn(mine, [u(1), a(9, { dur: 5 })], known), "nơi khác đã nhận xong câu trả lời");
  ok(!R.movedOn(mine, [u(1), a(2, { run: "r1" })], known), "chưa ai trả lời: giữ thẻ");
  ok(!R.movedOn(mine, [], known) && !R.movedOn(mine, undefined, known), "không đọc được bản máy chủ: giữ thẻ");
  ok(
    !R.movedOn([u(1), a(2, { dur: 1 }), u(3), a(4, { run: "r1" })], [u(1), a(2, { dur: 1 })], known),
    "máy chủ chưa có tin vừa gửi: không lấy bản cũ đè lên",
  );
  ok(
    !R.movedOn([u(1), a(50, { run: "r1" })], [u(1), a(2, { dur: 1 })], known),
    "vừa bấm Thử lại: câu trả lời cũ trên máy chủ không phải tin mới",
  );
}

console.log("5. Trang đóng trước khi lượt bắt đầu");
{
  const now = 10_000_000,
    t = now - 5000;
  const c = chat([u(t, { files: ["a.pdf"] }), { role: "ai", text: "", time: t, done: true }], { id: 7 });
  const free = R.holdWait("A", 7, t);
  ok((await R.deadWaits("A")).size === 0, "trang gửi còn mở: chưa phải tin dở");
  ok(R.failBare(c, await R.deadWaits("A"), now) === null, "và không báo lỗi");
  held.clear(); // thẻ đóng: trình duyệt tự nhả khóa
  const dead = await R.deadWaits("A");
  const m = R.failBare(c, dead, now);
  ok(m?.[1].failed && m[1].err === R.PAGE_CLOSED_FILES, "trang đã đóng: nói rõ tệp chưa tải xong", m);
  const b = chat([u(t), c.msgs[1]], { id: 7 });
  ok(R.failBare(b, dead, now)[1].err === R.PAGE_CLOSED, "tin không có tệp: lý do khác");
  ok(R.failBare(c, new Set(), now) === null, "máy khác: có thể vẫn đang tải tệp lên, chưa báo");
  ok(!!R.failBare(c, new Set(), now + 30 * 60_000), "quá lâu thì máy nào cũng báo");
  for (const [n, x] of [
    ["còn mã lượt", { run: "r" }],
    ["đã dừng", { stopped: true }],
    ["trả lời rỗng thật", { dur: 3 }],
    ["có tệp tạo ra", { outs: [{}] }],
    ["đã báo lỗi", { failed: true }],
  ]) {
    ok(R.failBare(chat([u(t), { ...c.msgs[1], ...x }], { id: 7 }), dead, now) === null, `không đụng tới: ${n}`);
  }
  R.dropWaits("A", dead, [{ ...c, stub: true }]);
  ok((await R.deadWaits("A")).size === 1, "đoạn chat chưa đọc tới: giữ dấu cho lần sau");
  R.dropWaits("A", dead, [c]);
  ok((await R.deadWaits("A")).size === 0, "xét xong thì bỏ dấu");
  const f2 = R.holdWait("A", 8, t);
  f2();
  ok(!localStorage.keys().length, "lượt đã bắt đầu: không để lại dấu");
  free();
}

console.log("6. Lượt chạy tiếp sau khi duyệt công cụ");
{
  const sent = [];
  // Lượt r1 dừng chờ duyệt, duyệt xong máy chủ mở lượt r2.
  const ends = { r1: { approval: { id: "ap", calls: [] } }, r2: { text: "xong" } };
  globalThis.window = undefined;
  globalThis.EventSource = class {
    static CLOSED = 2;
    constructor(url) {
      this.h = {};
      const data = JSON.stringify({ http: 200, result: ends[url.split("/").pop()] });
      setTimeout(() => this.h.done({ data }), 5);
    }
    addEventListener(k, f) {
      this.h[k] = f;
    }
    close() {}
  };
  globalThis.fetch = async (_, o) => {
    const b = JSON.parse(o.body);
    sent.push(b);
    return Response.json({ run: b.resume ? "r2" : "r1" });
  };
  L.setApprover(async () => ({ decisions: { c: "allow" } }));
  const runs = [];
  ok(
    (await L.attachRun("r1", { conv: 12, onRun: (r) => runs.push(r) })) === "xong",
    "nối lại rồi duyệt: nhận câu trả lời",
  );
  ok(runs.join() === "r2", "báo mã lượt mới cho trang (lưu vào tin, để Dừng đúng lượt)", runs);
  ok(sent[0].resume === "ap" && sent[0].conv === "12" && !("incognito" in sent[0]), "gửi kèm mã đoạn chat", sent[0]);
  const opts = { conv: 13, onRun: () => {}, extra: { incognito: true } };
  await L.callLLM("s", [{ role: "user", content: "x" }], 10, undefined, true, opts);
  ok(
    sent[2].resume === "ap" && sent[2].incognito === true,
    "đoạn chat ẩn danh: lượt chạy tiếp cũng ẩn danh",
    sent[2],
  );
}

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
