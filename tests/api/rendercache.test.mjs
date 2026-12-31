// Mỗi bản artifact chỉ dựng một lần (server/rendercache.ts) và mọi bước soát dùng chung bản đó; câu trả lời đã xong tới
// người dùng trước khi soát (server/chat/tools.ts checkAnswer). Phần 1-5 dùng máy dựng giả đếm số lần chạy; phần 6 chạy
// đúng script kiểm trong Chrome thật với bộ slide 24 trang có lỗi biết trước.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { loadTs } from "../lib/ts.mjs";
import { CHROME, fakeRender, openCheckbox } from "../lib/checkbox.mjs";
import { bigDeck, bigPhoto, PIC } from "../lib/bigdeck.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Chờ điều kiện đúng, tối đa ms: máy đang bận thì mọi thứ chậm hơn, không phải lỗi. */
const until = async (f, ms = 8000) => { for (const end = Date.now() + ms; !f() && Date.now() < end;) await sleep(20);
  return f(); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-rendercache-"));
const tall = [];
const box = await openCheckbox({ fake: await fakeRender(tall) });
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), DATA_KEY: "render-cache-key", CODE_RUN: "workspace", WS_AGENT_URL: box.url,
  WS_AGENT_SECRET: "x".repeat(40), APP_URL: box.url,
});
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const M = await loadTs(["artcheck", "rendercache", "checkbudget", "artimg", "chat/tools", "authstore", "runs",
  "designcritic",
  "server/runs/addmsg"]);
const { artcheck: A, rendercache: R, checkbudget: B, artimg: I, "chat/tools": T, authstore: AS, runs: L } = M;
const me = AS.createUser({ email: "a@rendercache.test", name: "A", verified: true });
let seq = 0;
const art = (content, v = 1) => ({ ident: "d", title: "Đời người", type: "html", lang: null, content, complete: true,
  v });
/** Bộ slide chưa ai dựng: mỗi bài một dấu riêng. */
const deck = (o = {}) => bigDeck({ bad: false, script: false, pics: 0, css: `.k${++seq}{color:red}`, ...o });
const runsOf = async (f) => { const n = box.runs; const r = await f(); return [box.runs - n, r]; };
const only = () => JSON.parse(Buffer.from(box.last.files.find((f) => f.path === "check.json").b64, "base64")).only;

console.log("1. Dùng chung một lần dựng");
{
  const a = art(deck()), o = { origin: box.url };
  const [n, two] = await runsOf(() => Promise.all([R.renderOf("u", a, o), R.renderOf("u", a, o)]));
  ok(n === 1 && two[0].shots.length === 24 && two[0] === two[1], "hai nơi cần cùng lúc: dựng một lần", n);
  const [again] = await runsOf(() => A.checkArtifact("u", a, {}, box.url));
  ok(again === 0, "check_artifact sau đó lấy ngay bản đã dựng", again);
  const [other] = await runsOf(() => R.renderOf("người khác", a, o));
  ok(other === 1, "người dùng khác không đọc được bản dựng của người này", other);

  const b = art(deck()), stop = new AbortController();
  box.delay = 600;
  const left = R.renderOf("u", b, { ...o, signal: stop.signal }).then(() => "xong", (e) => e.name);
  const stay = R.renderOf("u", b, o);
  setTimeout(() => stop.abort(), 80);
  ok(await left === "AbortError" && (await stay).shots.length === 24, "một người thôi chờ, người kia vẫn nhận kết quả");
  box.delay = 20_000;
  const c = art(deck()), all = new AbortController(), cut = box.aborted, n0 = box.runs;
  const gone = R.renderOf("u", c, { ...o, signal: all.signal }).catch((e) => e.name);
  await until(() => box.runs > n0);
  all.abort();
  await gone;
  ok(await until(() => box.aborted === cut + 1), "không còn ai chờ thì lần dựng bị dừng, trả chỗ cho người khác",
    box.aborted - cut);
  box.delay = 0;
  const [redo, back] = await runsOf(() => R.renderOf("u", c, o));
  ok(redo === 1 && back.shots.length === 24, "bản bị dừng không để lại kết quả hỏng", redo);

  box.queue = true;
  box.delay = 200;
  const q = art(deck()), early = R.renderOf("u", q, { ...o, quiet: true }).catch((e) => e.name);
  ok(await early === "AbortError", "dựng sớm khi máy đang bận: bỏ, không chiếm hàng chờ");
  ok((await R.renderOf("u", q, o)).shots.length === 24, "người cần thật thì vẫn xếp hàng và nhận kết quả");
  box.queue = false;
  box.delay = 0;
}

console.log("2. Bản sửa chỉ dựng lại slide đã đổi");
{
  const css = `.k${++seq}{color:red}`, base = { bad: false, script: false, pics: 0, css }, o = { origin: box.url };
  const first = await R.renderOf("u", art(bigDeck(base)), o);
  const r = await R.renderOf("u", art(bigDeck({ ...base, edit: 7 }), 2), o);
  ok(r.ran === 1 && JSON.stringify(only()) === "[7]" && r.shots.length === 24, "đổi 1 trong 24 slide: dựng 1 slide",
    { ran: r.ran, only: only() });
  ok(r.shots[2].jpeg === first.shots[2].jpeg && r.design === first.design, "slide khác giữ nguyên ảnh và số đo cũ");
  const all = await R.renderOf("u", art(bigDeck({ ...base, css: `${css}h2{letter-spacing:.1em}` }), 3), o);
  ok(all.ran === 24, "đổi CSS chung: dựng lại cả 24", all.ran);
  const moved = await R.renderOf("u", art(bigDeck({ ...base, n: 23 }), 4), o);
  ok(moved.ran === 23, "thêm bớt slide (số trang đổi): dựng lại hết", moved.ran);
  const styled = bigDeck(base).replace("Câu chuyện thứ 3", "<style>.sx-title{color:red}</style>Câu chuyện thứ 3");
  ok((await R.renderOf("u", art(styled, 5), o)).ran === 24, "CSS viết bên trong một slide cũng ảnh hưởng mọi slide");
}

console.log("3. Ngân sách tự kiểm và xem to slide");
{
  const live = (text) => ({ list: [], uid: "u", outs: [], trace: [], art: { messages: [], base: undefined },
    turnArts: [`<artifact identifier="d" type="text/html" title="T">\n${text}\n</artifact>`] });
  const call = (x, input = {}) => T.bridgeCall(x, "check_artifact", { identifier: "d", ...input }, []);
  const x = live(deck());
  const [n, r] = await runsOf(() => call(x));
  ok(n === 1 && /^ĐẠT/.test(r.content) && !!r.image, "kết quả mở đầu bằng một dòng kết luận", r.content.slice(0, 200));
  const [n2, look] = await runsOf(() => call(x, { slides: [3, 7] }));
  ok(n2 === 0 && /^Slide 3, 7 /.test(look.content) && look.image && look.more?.length === 1,
    "xem to slide 3 và 7 sau khi đã kiểm: không dựng gì, hai ảnh", { n2, c: look.content.slice(0, 200) });
  x.turnArts.push(live(deck()).turnArts[0]);
  const second = await call(x);
  x.turnArts.push(live(deck()).turnArts[0]);
  const third = await call(x);
  ok(/^ĐẠT/.test(second.content) && /Đã đủ 2 vòng/.test(third.content),
    "xem to không tính vòng: vẫn còn đúng vòng thứ hai, vòng thứ ba thì hết", third.content.slice(0, 160));

  const turn = {}, slow = (ms) => (s) => new Promise((y, no) => {
    const t = setTimeout(() => y("xong"), ms);
    s.addEventListener("abort", () => { clearTimeout(t); no(new DOMException("hết giờ", "AbortError")); });
  });
  await B.withinCheckBudget(turn, undefined, slow(120), 400);
  await sleep(500);
  ok(B.checkSpent(turn) < 300 && await B.withinCheckBudget(turn, undefined, slow(50), 400) === "xong",
    "model nghĩ lâu giữa hai lần kiểm không tốn ngân sách", B.checkSpent(turn));
  await B.withinCheckBudget(turn, undefined, slow(5000), 400).catch(() => null);
  let ran = false;
  const over = await B.withinCheckBudget(turn, undefined, async () => { ran = true; }, 400);
  ok(over === null && !ran, "dùng hết số giây chạy thì lần sau bị từ chối, không chạy");
}

console.log("4. Câu trả lời tới người dùng trước, soát sau");
const says = (html) => `Bộ slide đây.\n\n<artifact identifier="d" type="text/html" title="T">\n${html}\n</artifact>\n\nXong.`;
const base = () => ({ list: [], uid: me.id, outs: [], trace: [], art: { messages: [], base: undefined } });
/** Chạy f như một lượt chat thật (sổ lượt, nhật ký, tín hiệu Dừng, hộp thư). */
async function asRun(f) {
  const kind = `rc${++seq}`;
  let id = "", out, end;
  const done = new Promise((r) => { end = r; });
  L.registerExec(kind, async () => {
    await sleep(0);
    try { out = await f(id); } catch (e) { out = e; }
    end();
    return { http: 200, json: { text: "xong" } };
  });
  id = L.startRun(me, kind, {}, `c-${kind}`);
  await done;
  if (out instanceof Error) throw out;
  return out;
}
/** Một lượt với model giả nói lần lượt các câu trong lines. during: làm gì ngay khi có báo đã xong. */
const turn = (lines, { during, design, step } = {}) => asRun(async (id) => {
  const events = [], at = { runs: box.runs };
  let steps = 0;
  const off = L.watch(id, (m) => {
    if (!m.event) return;
    events.push(m.event.kind);
    if (m.event.kind !== "ready" || at.ready) return;
    at.ready = Date.now();
    at.shown = L.liveText(id).text;
    during?.({ stop: () => L.cancelRun(id, me.id), type: (t) => M["server/runs/addmsg"].addMessage(id, me, t) });
  });
  const x = { ...base(), ...(design ? { design } : {}) }, m = [{ role: "user", content: "làm bộ slide" }];
  const model = { results: () => [], step: async () => {
    const text = lines.shift() ?? "Hết câu.";
    step?.(++steps);
    L.delta(text);
    return { text, calls: [], assistant: { role: "assistant", content: text } };
  } };
  const out = await T.toolLoop(model, m, x, [], me.id, "m");
  off();
  return { out, events, m, at, x, wait: Date.now() - (at.ready ?? Date.now()), runs: box.runs - at.runs };
});
{
  const wrote = says(deck());
  box.delay = 150;
  const t = await turn([wrote]);
  ok(t.out.text === wrote && t.runs === 1, "bộ slide tốt: soát xong giao đúng câu đã viết, dựng một lần", t.runs);
  ok(t.events.includes("ready") && t.at.shown.includes("</artifact>"),
    "báo đã xong ngay khi câu trả lời hoàn chỉnh, bộ slide đang ở trên màn hình", t.events);
  tall.push(4);
  const bad = says(deck()), fixed = await turn([bad, "<keep/>"]);
  const asked = fixed.m.filter((v) => /^<auto_check>/.test(String(v.content)));
  ok(asked.length === 1 && /slide 4 TRÀN/.test(asked[0].content) && fixed.out.text === bad,
    "có slide tràn: vẫn nhắc model sửa như trước", fixed.m.map((v) => String(v.content).slice(0, 80)));
  tall.length = 0;
  box.delay = 20_000;
  const stop = await turn([says(deck())], { during: (c) => setTimeout(c.stop, 100) });
  ok(/^Bộ slide đây/.test(stop.out.text) && !stop.out.cancelled && stop.wait < 8000,
    "bấm Dừng trong lúc soát: nhận ngay câu trả lời đã xong", { w: stop.wait, c: stop.out.cancelled });
  box.delay = 5000;
  let sent = 0, heard = 0;
  const typed = await turn([says(deck()), "Đã đổi màu."], {
    during: (c) => setTimeout(() => { sent = Date.now(); c.type("đổi màu nền"); }, 100),
    step: (n) => { if (n === 2) heard = Date.now(); },
  });
  ok(sent && heard - sent < 3000 && typed.m.some((v) => /đổi màu nền/.test(JSON.stringify(v.content)))
    && typed.x.turnArts?.length === 1 && typed.out.text === "Đã đổi màu.",
  "nhắn thêm trong lúc soát: thôi soát, làm luôn tin mới, bộ slide không mất", { ms: heard - sent, t: typed.out.text });
  ok(typed.runs === 1, "câu trả lời sau đó vẫn được soát, dùng tiếp lần dựng đang chạy", typed.runs);
  box.delay = 0;
  // Hạn 45 giây của bước soát rút còn nửa giây; máy bận nên lần dựng mất 2 giây. Bộ slide vẫn phải được đo.
  const timeout = AbortSignal.timeout;
  AbortSignal.timeout = (ms) => timeout.call(AbortSignal, ms === M.designcritic.READY_MS ? 500 : ms);
  box.delay = 2000;
  tall.push(4);
  const late = await turn([says(deck()), "<keep/>"]);
  AbortSignal.timeout = timeout;
  tall.length = 0;
  ok(late.m.some((v) => /^<auto_check>[^]*slide 4 TRÀN/.test(String(v.content))) && M.designcritic.READY_MS === 45_000,
    "máy bận, dựng lâu hơn hạn soát: slide tràn vẫn bị bắt, không giao bộ slide chưa đo", late.wait);
  box.delay = 0;
  const plain = await turn(["Không có artifact nào."]);
  ok(!plain.events.includes("ready") && plain.runs === 0, "câu trả lời thường: không có bước soát nào", plain.events);
}

console.log("5. Vòng so với mẫu dùng lại bản dựng; model viết xong là dựng sẵn");
{
  const design = () => ({ user: { id: "u" }, model: "m", turn: null, format: "slide", typed: "làm bộ slide", hero: null,
    forbid: false, shared: true, rounds: new Map() });
  const t = await turn([says(deck())], { design: design() });
  ok(t.runs === 1, "tự kiểm bộ slide và so với mẫu trên cùng một bản: một lần dựng", t.runs);
  const x = base(), wrote = says(deck()), before = box.runs;
  await asRun(async () => {
    L.onArtDone((text) => T.renderEarly(x, text));
    for (const part of wrote.match(/[\s\S]{1,4000}/g)) L.delta(part);
    ok(await until(() => box.runs - before === 1), "thẻ đóng của bộ slide vừa tới là bắt đầu dựng, không đợi hết câu",
      box.runs - before);
    await T.checkAnswer(x, wrote);
  });
  ok(box.runs - before === 1, "bước soát dùng bản đã dựng sẵn", box.runs - before);
}

console.log("6. Script thật trong Chrome thật: bộ slide 24 trang có lỗi biết trước");
if (!fs.existsSync(CHROME)) console.log("  - máy này không có Chrome, bỏ qua");
else {
  box.fake = undefined;
  const photo = await bigPhoto(1), o = { origin: box.url };
  for (let i = 1; i <= 24; i++) await I.cachedImage(PIC(i), async () => ({ mime: "image/jpeg", data: photo }));
  const a = art(bigDeck());
  const r = await A.checkArtifact("thật", a, {}, box.url), found = (n) => r.issues.filter((x) =>
    x.where === `Slide ${n}`);
  const kinds = { 5: /tràn/, 8: /đè/, 11: /cắt/, 14: /nhỏ/, 17: /tương phản/, 19: /tràn/, 21: /tràn/, 23: /tràn/ };
  const miss = Object.entries(kinds).filter(([n, k]) => !found(+n).some((x) => k.test(x.kind)));
  ok(!r.is_error && !miss.length, "thấy đủ lỗi ở 8 slide, kể cả lỗi chỉ hiện sau khi chữ chạy xong", { miss,
    c: r.content });
  const clean = r.issues.filter((x) => !kinds[+x.where.slice(6)]);
  ok(!clean.length && /^CẦN SỬA \d+ chỗ ở slide 5, 8, 11, 14, 17, 19, 21, 23\.\n/.test(r.content),
    "slide tốt không bị báo nhầm, dòng đầu nêu đúng slide phải sửa", r.content.slice(0, 200));
  const page = box.last.files.find((f) => f.path === "page.html");
  ok(page.b64.length < 400_000, "ảnh đi bằng tệp riêng, không nhét vài MB chữ vào trang", page.b64.length);
  const sheet = await R.renderOf("thật", a, o), at = async (n, x, y) => {
    const { data } = await sharp(sheet.shots[n - 1].jpeg).extract({ left: x, top: y, width: 4, height: 4 }).raw()
      .toBuffer({ resolveWithObject: true });
    return [...data.subarray(0, 3)];
  };
  const pic = await at(1, 900, 400), red = await at(23, 300, 500);
  ok(Math.max(...pic) - Math.min(...pic) > 8, "ảnh của slide đã hiện khi chụp", pic);
  ok(red[0] > 150 && red[1] < 90, "canvas vẽ trễ 300 ms đã có hình khi chụp", red);
  const r2 = await R.renderOf("thật", art(bigDeck({ edit: 3 }), 2), o);
  ok(r2.ran <= 2 && r2.shots.length === 24 && r2.shots[2].jpeg !== sheet.shots[2].jpeg && r2.shots[4].issues.length > 0,
    "bộ slide có script: đo lại đúng slide đã đổi, lỗi của slide khác vẫn còn", r2.ran);
}
box.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
