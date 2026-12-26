// Nhiều đoạn chat trả lời cùng lúc trong một thẻ (ui/llm.ts): HTTP/2 thì đoạn thứ tư cũng có luồng riêng, chữ tới
// ngay; HTTP/1.1 vẫn chỉ 3 luồng (trình duyệt có 6 kết nối), đoạn đang nhìn được hỏi dày và chỉ hỏi các bước mới. Kèm
// số đo của trình duyệt (ui/turnmarks.ts): đúng thứ tự, chỉ có con số. Máy chủ giả viết chữ theo thời gian thật; tự
// chạy được.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (JSON.stringify(x) ?? "").slice(0, 700));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let proto = "h2", posts = [], polls = [], open = 0;
globalThis.document = { hidden: false };
globalThis.requestAnimationFrame = (f) => setTimeout(f, 16);
performance.getEntriesByType = (t) => (t === "navigation" ? [{ nextHopProtocol: proto }] : []);

// Lượt giả: chữ đầu sau 300 ms, xong sau 1500 ms. born: lúc chữ đầu có mặt ở máy chủ.
const runs = new Map();
const start = (id) => {
  const r = { id, text: "", events: [], status: "running", subs: new Set(), born: 0 };
  runs.set(id, r);
  const tell = (e, d) => r.subs.forEach((s) => s(e, d));
  const step = (t) => {
    const ev = { seq: r.events.length + 1, at: 1, kind: "tool", text: t };
    r.events.push(ev);
    tell("step", ev);
  };
  step("Đang đọc tệp");
  setTimeout(() => { r.text = "Xin"; r.born = Date.now(); tell("delta", { s: 1, t: "Xin" }); }, 300);
  setTimeout(() => step("Đang tìm trên web"), 700);
  setTimeout(() => { r.status = "done"; tell("done", { http: 200, result: { text: "Xin chào" } }); }, 1500);
  return r;
};
globalThis.EventSource = class {
  static CLOSED = 2;
  constructor(url) {
    open++;
    this.on = {};
    const r = runs.get(url.split("/").pop());
    this.sub = (e, d) => this.on[e]?.({ data: JSON.stringify(d) });
    setTimeout(() => {
      this.sub("clock", { now: Date.now() });
      for (const ev of r.events) this.sub("step", ev);
      if (r.text) this.sub("snapshot", { s: 1, text: r.text });
      else this.sub("stage", { p: "think", who: "Claude", n: 7 });
      r.subs.add(this.sub);
    }, 5);
    this.r = r;
  }
  addEventListener(e, f) { this.on[e] = f; }
  close() { if (this.r) { open--; this.r.subs.delete(this.sub); this.r = null; } }
};
globalThis.fetch = async (url, o) => {
  const u = new URL(url, "http://x"), id = u.pathname.split("/").pop();
  if (o?.method === "POST") {
    posts.push({ url, body: JSON.parse(o.body) });
    return new Response(null, { status: 204 });
  }
  const r = runs.get(id), after = Number(u.searchParams.get("after"));
  polls.push({ id, at: Date.now(), after });
  return Response.json({ now: Date.now(), live: r.text ? { text: r.text } : { stage: { p: "think", who: "Claude" } },
    run: { status: r.status, http: 200, result: { text: "Xin chào" },
      events: r.events.filter((e) => e.seq > (after || 0)) } });
};

async function five(front) {
  const { llm: L } = await loadTs(["llm"]);
  runs.clear(); polls = [];
  let most = 0;
  const one = async (i) => {
    const r = start(`r${i}`), seen = [], steps = [];
    const p = L.waitRun(r.id, (t, n) => seen.push(n ? `${t} ${n}` : t), (t) => { if (t) r.shown ??= Date.now(); },
      (e) => steps.push(e.seq), { front: () => front === i });
    await sleep(20);
    most = Math.max(most, open);
    const out = await p;
    return { late: r.shown ? r.shown - r.born : null, seen, steps, out };
  };
  const all = await Promise.all([0, 1, 2, 3, 4].map(one));
  return { all, most };
}

console.log("1. HTTP/2: năm đoạn chat cùng có luồng riêng");
{
  const { all, most } = await five(4);
  ok(most === 5 && !polls.length, "không đoạn nào phải hỏi định kỳ", { most, polls: polls.length });
  ok(all.every((x) => x.late !== null && x.late < 150), "chữ đầu của cả năm hiện ngay khi có", all.map((x) => x.late));
  ok(all[4].seen.includes("Claude đang suy nghĩ, chưa viết chữ nào 7"), "giai đoạn và số token tới dòng trạng thái",
    all[4].seen);
}

console.log("2. HTTP/1.1: vẫn 3 luồng; đoạn đang nhìn được hỏi dày hơn đoạn chạy ngầm");
{
  proto = "http/1.1";
  const { all, most } = await five(3);
  ok(most === 3, "không giữ quá 3 kết nối", most);
  const n = (id) => polls.filter((p) => p.id === id).length;
  ok(all[3].late !== null && all[3].late < 900, "đoạn đang nhìn: chữ đầu không phải chờ nhịp 2 giây", all[3].late);
  ok(n("r3") > n("r4"), "đoạn chạy ngầm hỏi thưa hơn", [n("r3"), n("r4")]);
  ok(all.every((x) => x.steps.join() === "1,2" && x.out.result.text === "Xin chào"), "đủ bước, không lặp, đủ kết quả",
    all.map((x) => x.steps));
  const p3 = polls.filter((p) => p.id === "r3").map((p) => p.after);
  ok(p3[0] === 0 && p3.at(-1) >= 1, "chỉ hỏi các bước sau bước đã có", p3);
  ok(all[3].seen.includes("Claude đang suy nghĩ, chưa viết chữ nào"), "hỏi định kỳ cũng thấy giai đoạn", all[3].seen);
}

console.log("3. Số đo ở trình duyệt: đúng thứ tự, gửi một lần, chỉ có con số");
{
  const { turnmarks: M, llm: L, screenmarks: S } = await loadTs(["turnmarks", "llm", "screenmarks"]);
  const m = M.turnMarks();
  m.hit("files");
  await sleep(60);
  m.hit("desk"); m.hit("post"); m.hit("run");
  start("rm");
  await L.waitRun("rm", undefined, () => m.painted("paint"), undefined, { marks: m });
  await new Promise((y) => m.painted("shown", y));
  m.report("rm"); m.report("rm");
  await sleep(5);
  const b = posts[0]?.body?.seen ?? {}, keys = Object.keys(b);
  ok(posts.length === 1 && posts[0].url === "/api/runs/rm", "gửi đúng một lần cho đúng lượt", posts);
  ok(keys.join() === "files,desk,post,run,open,stage,text,paint,done,shown", "đủ mốc", keys);
  ok(keys.every((k, i) => Number.isInteger(b[k]) && (!i || b[k] >= b[keys[i - 1]])), "số nguyên, tăng dần", b);
  ok(b.desk >= 50 && b.text - b.open >= 200, "đo đúng phần chờ trước khi gửi và phần chờ chữ", b);
  ok(S.screenLine({ ...b, text: "Bí mật", chat: 5, paint: -1, done: 1e12 }).split(" ").join().replace(/=\d+/g, "")
    === "files,desk,post,run,open,stage,shown", "máy chủ chỉ nhận mốc đã biết và số hợp lệ");
  ok(S.screenLine("x") === "" && S.screenLine(null) === "", "dữ liệu lạ: không in gì");
  document.hidden = true;
  const h = M.turnMarks();
  let called = false;
  h.painted("shown", () => { called = true; });
  h.report("rh");
  ok(called && !("shown" in (posts.at(-1).body.seen)), "thẻ đang ẩn: không ghi mốc vẽ, việc sau vẫn chạy");
}

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
