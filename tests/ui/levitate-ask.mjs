// Model hỏi người dùng giữa lượt Levitate, trên giao diện thật (cả không gian, tests/lib/levspace.mjs): thẻ câu hỏi hiện
// ngay trong lượt đang chạy, trả lời bằng chuột, bằng phím số, bằng ý khác, nhiều lựa chọn, bỏ qua; câu trả lời gửi đúng
// phiên và đúng câu, thẻ thu lại còn một dòng và lượt chạy tiếp trong cùng câu trả lời. Câu không còn chờ thì nói rõ;
// máy chủ báo lỗi thì chọn lại được. Vừa màn 390 px, sáng và tối, tiếng Việt và tiếng Anh.
// Chạy tay: node tests/ui/levitate-ask.mjs   SHOTS=<thư mục>: giữ ảnh.
import { memory, openSpace, sleep } from "../lib/levspace.mjs";

const models = { providers: [{ id: "anthropic", name: "Claude", kind: "anthropic", source: "api",
  models: [{ key: "anthropic/claude-opus-5-5", id: "claude-opus-5-5", name: "Claude Opus 5.5" }] }],
default: "anthropic/claude-opus-5-5", allowed: ["*"], effort: {}, replaced: {}, sharedApi: true };
const QS = [
  { q: "Lưu dữ liệu ở đâu?", note: "Đổi về sau sẽ tốn công.", options: [{ label: "SQLite", note: "Gọn, một tệp" },
    { label: "Postgres", note: "Nhiều người dùng cùng lúc" }] },
  { q: "Trang nào làm trước?", multi: true, options: [{ label: "Đặt bàn" }, { label: "Thực đơn" },
    { label: "Liên hệ" }] },
];
// Luồng của lượt đang chạy: bài thử tự đẩy từng sự kiện.
let out = null, seq = 0, reply = () => ({ ok: true });
const emit = (e) => out.enqueue(new TextEncoder().encode(`${JSON.stringify(e.t === "run" ? e : { ...e, s: ++seq })}\n`));
const L = await openSpace({ port: 9649, name: "levask", m: memory(), models, api: (a, u, b) => {
  if (u.pathname === "/api/agent" && a === "POST") {
    const body = new ReadableStream({ start(c) { out = c; } });
    seq = 0; emit({ t: "run", node: null, running: true, count: 0 });
    return new Response(body, { headers: { "content-type": "application/x-ndjson" } });
  }
  if (u.pathname === "/api/approve") return reply(b);
  return undefined;
} });
const { t, ev, until, ok, click, tid, text, got } = L;
const answers = () => got.filter((x) => x.url === "/api/approve").map((x) => x.body);
const card = tid("interaction-takeover-card"), done = tid("cs-question-done");
const opt = (n) => `[...document.querySelectorAll('[data-testid="ask-question-option"]')][${n}]`;
const key = (k) => t.key(k, `Digit${k}`, k.charCodeAt(0)).then(() => sleep(120));
const send = async (s) => {
  out = null;
  await click(tid("cs-editor")); await t.type(s); await t.key("Enter", "Enter", 13);
  for (let i = 0; i < 80 && !out; i++) await sleep(100);
  if (!out) throw new Error("lượt không bắt đầu");
};
const ask = async (id, qs) => { emit({ t: "text", text: "Trước khi làm, tôi cần biết. " });
  emit({ t: "tool", id: `t-${id}`, name: "ask_user", input: {}, label: "Hỏi bạn" }); emit({ t: "question", id,
  qs });
  if (!await until(`!!${card}`)) throw new Error("không thấy thẻ câu hỏi"); };
const finish = async () => { emit({ t: "end" }); out.close(); await until(`!${tid("input-cancel-button")}`); };

console.log("Hai câu trong một thẻ");
await send("Dựng trang đặt bàn");
await ask("q1", QS);
{
  const c = await text(card);
  ok(/Lưu dữ liệu ở đâu\?/.test(c) && /Đổi về sau sẽ tốn công/.test(c) && /1\/2/.test(c)
    && !/Trang nào làm trước/.test(c),
    "mỗi lần một câu, có lý do và số thứ tự", c);
  ok(await ev(`${opt(0)}.getAttribute("role") === "radio" && document.activeElement === ${card}`),
    "chọn một thì là nút tròn; thẻ nhận phím vì ô soạn trống");
  ok(await until(`${tid("cs-row-note")}?.innerText === "Cần bạn"`)
    && !(await ev(`!!document.querySelector('.cs-row [data-testid="status-loading-spinner"]')`)),
  "hàng phiên nói Cần bạn thay cho vòng quay", await text(`document.querySelector(".cs-row")`));
  ok(await ev(`(() => { const s = document.querySelector('[data-testid="autoscroll-viewport"], .cs-scroll').getBoundingClientRect(),
    b = ${card}.getBoundingClientRect(); return b.bottom <= innerHeight && b.width > 300 && b.left >= s.left; })()`),
  "thẻ nằm trong luồng hội thoại, thấy trọn");
  await t.shot("ask-1");
  await key("2");
  ok(/Trang nào làm trước/.test(await text(card)) && /2\/2/.test(await text(card)),
    "phím 2 chọn Postgres rồi sang câu kế",
    await text(card));
  ok(await ev(`${opt(0)}.getAttribute("role") === "checkbox" && ${tid("cs-question-send")}.disabled`),
    "chọn nhiều thì là ô vuông; chưa chọn thì chưa gửi được");
  await click(opt(0)); await click(opt(2));
  await click(`[...${card}.querySelectorAll("button")].find((b) => b.innerText.trim() === "Quay lại")`);
  ok(await ev(`${opt(1)}.getAttribute("aria-checked") === "true"`), "quay lại thấy lựa chọn cũ");
  await click(tid("cs-question-next"));
  ok(await ev(`[0, 1, 2].map((i) => [...document.querySelectorAll('[data-testid="ask-question-option"]')][i]
    .getAttribute("aria-checked")).join()`) === "true,false,true", "câu hai còn nguyên hai lựa chọn");
  // Máy chủ báo lỗi một lần: lựa chọn không mất.
  reply = () => [500, { error: "Máy chủ đang bận." }];
  await click(tid("cs-question-send"));
  ok(await until(`/Máy chủ đang bận/.test(${card}?.innerText ?? "")`)
    && await ev(`!${tid("cs-question-send")}.disabled`),
    "gửi lỗi thì nói rõ và gửi lại được", await text(card));
  reply = () => ({ ok: true });
  await click(tid("cs-question-send"));
  await sleep(300);
  const b = answers().at(-1);
  ok(b?.id === "q1" && b.ok === true && b.answers?.[0]?.pick?.join() === "Postgres"
    && b.answers?.[1]?.pick?.join() === "Đặt bàn,Liên hệ", "gửi đúng câu và đúng lựa chọn", b);
  ok(/^\d+$/.test(b?.sid ?? ""), "kèm đúng phiên", b);
  emit({ t: "answered", id: "q1", a: b.answers });
  ok(await until(`${done}?.dataset.state === "ok"`) && /Bạn chọn: ?Postgres/.test(await text(done)),
    "thẻ còn một dòng", await text(done));
  emit({ t: "text", text: "Tôi dùng Postgres." });
  ok(await until(`/Tôi dùng Postgres/.test(document.querySelector(".cs-scroll")?.innerText ?? document.body.innerText)`)
    && await ev(`document.querySelectorAll(".cs-turn").length === 1`), "lượt chạy tiếp trong cùng câu trả lời");
  ok(await until(`!${tid("cs-row-note")} && !!document.querySelector('.cs-row [data-testid="status-loading-spinner"]')`),
    "trả lời rồi thì hàng phiên quay lại đang chạy");
  ok(!/ask_user|Hỏi bạn/.test(await text(`document.querySelector(".cs-turn")`)),
    "câu hỏi không hiện thêm thành một bước",
    await text(`document.querySelector(".cs-turn")`));
  await click(`${done}.querySelector("button")`);
  ok(/Trang nào làm trước\?/.test(await text(done)) && /Đặt bàn/.test(await text(done)),
    "bấm để xem lại câu và lựa chọn", await text(done));
  await t.shot("ask-done");
}

console.log("Ý khác, bỏ qua, không còn chờ");
{
  await ask("q2", [QS[0]]);
  await click(tid("ask-question-writein")); await t.type("Tệp JSON"); await t.key("Enter", "Enter",
    13); await sleep(250);
  let b = answers().at(-1);
  ok(b.id === "q2" && b.answers?.[0]?.other === "Tệp JSON", "gõ ý khác rồi Enter là gửi", b);
  emit({ t: "answered", id: "q2", a: b.answers });
  await until(`document.querySelectorAll('[data-testid="cs-question-done"]').length === 2`);
  await ask("q3", [QS[0]]);
  await click(tid("cs-question-skip")); await sleep(250);
  b = answers().at(-1);
  ok(b.id === "q3" && !b.answers, "bỏ qua thì không gửi lựa chọn nào", b);
  emit({ t: "answered", id: "q3", skipped: true });
  ok(await until(`[...document.querySelectorAll('[data-testid="cs-question-done"]')].at(-1)?.dataset.state === "skip"`),
    "thẻ nói model tự chọn");
  await ask("q4", [QS[0]]);
  reply = () => [409, { error: "Câu hỏi này không còn chờ trả lời." }];
  await click(opt(0));
  ok(await until(`[...document.querySelectorAll('[data-testid="cs-question-done"]')].at(-1)?.dataset.state === "gone"`),
    "câu đã hết hạn thì nói rõ, không để thẻ treo");
  reply = () => ({ ok: true });
}

console.log("Cả nhóm đang làm");
{
  const team = (phase) => emit({ t: "orch", state: { v: 1, id: "n1", surface: "code", phase, title: "Dựng trang",
    tokens: 0,
    usd: 0, started: Date.now(), members: [], tasks: [] } });
  team("work");
  ok(await until(`${tid("cs-row-note")}?.innerText === "Nhóm đang làm"`), "hàng phiên nói nhóm đang làm",
    await text(`document.querySelector(".cs-row")`));
  ok(await ev(`(() => { const r = document.querySelector(".cs-row"), a = r.querySelector(".cs-spin"),
    b = r.querySelector(".cs-row-t"); return a.getBoundingClientRect().right <= b.getBoundingClientRect().left; })()`),
  "vòng quay không đè lên tên phiên");
  await t.shot("row-team");
  team("done");
  ok(await until(`!${tid("cs-row-note")}`), "nhóm xong thì thôi");
}

console.log("Đang gõ dở, tải lại, màn hẹp");
{
  await click(tid("cs-editor")); await t.type("Nhớ thêm");
  await ask("q5", QS);
  ok(await ev(`document.activeElement === ${tid("cs-editor")}`), "đang gõ thì thẻ không giành con trỏ");
  await key("1");
  ok(/1\/2/.test(await text(card)), "phím số lúc đó là chữ, không phải lựa chọn", await text(card));
  await t.size(390, 844, true); await sleep(300);
  await ev(`${card}.scrollIntoView({ block: "center" })`); await sleep(150);
  const r = await ev(`(() => { const b = ${card}.getBoundingClientRect(); return [b.left, b.right,
    Math.min(...[...${card}.querySelectorAll("button, .cs-q-other")].map((e) => e.offsetHeight)),
    document.documentElement.scrollWidth]; })()`);
  ok(r[0] >= 0 && r[1] <= 390 && r[2] >= 40 && r[3] <= 390, "vừa 390 px, chỗ bấm từ 40 px", r);
  await t.shot("ask-phone"); await L.theme("dark"); await t.shot("ask-phone-dark");
  await t.size(1440, 900); await t.shot("ask-dark"); await L.theme("dark", "warm"); await t.shot("ask-warm-dark");
  await L.theme("light", "warm"); await ev(`window.setLang("en")`); await sleep(300);
  const en = await text(`${card}`);
  ok(/Skip/.test(en) && /Next/.test(en) && !/Bỏ qua|Tiếp|Ý khác/.test(en), "tiếng Anh, không sót chữ Việt của khung",
    en);
  await t.shot("ask-warm-en"); await ev(`window.setLang("vi")`); await L.theme("light");
  await finish();
}

console.log("Duyệt một lệnh");
{
  await send("Dọn thư mục tạm");
  emit({ t: "tool", id: "t-a1", name: "bash", input: { command: "rm -r tam" }, label: "Dọn tệp tạm" });
  emit({ t: "ask", id: "a1", kind: "bash", title: "Dọn tệp tạm", detail: "rm -r tam" });
  ok(await until(`!!${card}`), "thẻ duyệt hiện trong lượt");
  const gap = await ev(`(() => { const r = [".cs-ask-t", ".cs-ask-d", ".cs-ask-b"].map((q) => ${card}
    .querySelector(q).getBoundingClientRect()); return [r[1].top - r[0].bottom, r[2].top - r[1].bottom]; })()`);
  ok(Math.abs(gap[0] - gap[1]) < 1, "câu hỏi, lệnh và hàng nút cách đều nhau", gap);
  await t.shot("duyet");
  await click(opt(0));
  emit({ t: "asked", id: "a1", ok: true });
  const gone = tid("cs-ask-done");
  ok(await until(`!!${gone}`) && !(await ev(`!!${card}`)) && await ev(`${gone}.offsetHeight < 34`)
    && /Đã cho phép Dọn tệp tạm/.test(await text(gone)), "duyệt xong thì còn một dòng", await text(gone));
  await t.shot("duyet-xong");
  await click(`${gone}.querySelector("button")`);
  ok(/rm -r tam/.test(await text(gone)), "bấm vào thì thấy lại lệnh", await text(gone));
  await t.shot("duyet-mo");
  await finish();
}
const errs = t.logs.filter((x) => /TypeError|ReferenceError|Minified React/.test(x));
ok(!errs.length, "không có lỗi trong trang", errs);
await L.end();
