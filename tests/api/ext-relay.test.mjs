// Cầu nối tới tiện ích Chrome (workspace/ext-relay.mjs) khi một trình duyệt có hai kết nối Web và Desktop: chọn đúng
// kết nối, dùng chung khi thiếu, lượt đang dở không nhảy qua lại, Dừng / hết lượt chỉ đụng đúng làn, tiện ích và máy
// chủ bản cũ vẫn chạy. WebSocket giả, không cần máy chủ. Chạy: node tests/api/ext-relay.test.mjs
import { EventEmitter } from "node:events";
import { createRelay } from "../../workspace/ext-relay.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 400));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Một kết nối của tiện ích. lanes: bản biết tách làn. auto: trả lời mọi lệnh ngay.
function ext(relay, u, d, s, { lanes = 1, auto = true } = {}) {
  const ws = new EventEmitter();
  Object.assign(ws, { readyState: 1, got: [], closed: 0, auto });
  ws.send = (m) => {
    const j = JSON.parse(m);
    ws.got.push(j);
    if (j.t === "call" && ws.auto) queueMicrotask(() => ws.say({ t: "res", id: j.id, r: { by: d } }));
  };
  ws.say = (o) => ws.emit("message", Buffer.from(JSON.stringify(o)));
  ws.close = (code) => { if (ws.readyState === 3) return; ws.readyState = 3; ws.closed = code;
  ws.emit("close", code); };
  ws.of = (t) => ws.got.filter((x) => x.t === t);
  relay.attach(ws, u, d, s === undefined ? {} : { s });
  ws.say({ t: "hello", name: d, ext: lanes ? "1.1.0" : "1.0.0", ...(lanes ? { lanes } : {}), scope: "all" });
  return ws;
}
const by = async (p) => p.then((r) => r.by, (e) => `lỗi ${e.status}`);
const A = { action: "read" };

console.log("1. Chọn kết nối");
{
  const R = createRelay({ stickyWait: 150 });
  const w = ext(R, "u", "dw", "web"), d = ext(R, "u", "dd", "desktop");
  ok(await by(R.call("u", A, { s: "web", turn: "1" })) === "dw", "chat ở web dùng kết nối Web, dù Desktop nối sau");
  ok(await by(R.call("u", A, { s: "desktop", turn: "2" })) === "dd", "chat ở Desktop dùng kết nối Desktop");
  ok(w.of("call")[0].s === "web" && d.of("call")[0].s === "desktop", "lệnh ghi rõ làn", [w.got, d.got]);
  ok(await by(R.call("khác", A, { s: "web" })) === "lỗi 409", "tài khoản khác không dùng được kết nối này");
  d.close(1006);
  ok(await by(R.call("u", A, { s: "desktop", turn: "3" })) === "dw",
    "Desktop không về: dùng chung kết nối Web");
  ok(w.of("call").at(-1).s === "desktop", "vẫn làm trên làn của Desktop", w.of("call").at(-1));
}
{
  const R = createRelay();
  ext(R, "u", "dw", "web");
  const t = Date.now();
  ok(await by(R.call("u", A, { s: "desktop", not: ["web"] })) === "lỗi 409" && Date.now() - t < 500,
    "máy chủ bản trước còn gửi not: không mượn, báo ngay");
  ok(await by(R.call("u", A, { s: "task", not: ["web"] })) === "dw", "Autopilot không theo nút tắt của đoạn chat");
}

{
  // Hai kết nối có thể ở hai máy: Chrome vừa cho tiện ích ngủ thì đợi đúng máy đó, không mở trang ở máy kia.
  const R = createRelay({ stickyWait: 1000 });
  ext(R, "u", "dw", "web"); ext(R, "u", "dd", "desktop").close(1006);
  const p = by(R.call("u", A, { s: "desktop", turn: "mới" }));
  await sleep(60); ext(R, "u", "dd", "desktop");
  ok(await p === "dd", "lượt mới, kết nối riêng vừa rớt: đợi nó về, không nhảy sang kết nối kia");
  const R2 = createRelay();
  ext(R2, "u", "dw", "web");
  const t = Date.now();
  ok(await by(R2.call("u", A, { s: "desktop", turn: "1" })) === "dw" && Date.now() - t < 300,
    "chưa từng có kết nối riêng: mượn ngay, không đợi");
  ok(R.info("u").recent === false && R2.info("u").recent === false, "không có kết nối nào vừa rớt");
}

console.log("2. Lượt đang dở");
{
  const R = createRelay({ stickyWait: 400 });
  const w = ext(R, "u", "dw", "web");
  await R.call("u", A, { s: "desktop", turn: "T" });
  const d = ext(R, "u", "dd", "desktop");
  ok(await by(R.call("u", A, { s: "desktop", turn: "T" })) === "dw",
    "Desktop nối giữa lượt: lượt này ở nguyên kết nối cũ");
  ok(await by(R.call("u", A, { s: "desktop", turn: "T2" })) === "dd", "lượt sau sang kết nối riêng");
  // Cả hai cùng rớt khi service worker ngủ, kết nối kia nối lại trước.
  w.close(1006); d.close(1006);
  ext(R, "u", "dd", "desktop");
  const p = by(R.call("u", A, { s: "desktop", turn: "T" }));
  await sleep(120);
  ext(R, "u", "dw", "web");
  ok(await p === "dw", "đợi đúng kết nối của lượt nối lại, không nhảy sang kết nối kia");
  R.release("u", "desktop", "T");
  ok(await by(R.call("u", A, { s: "desktop", turn: "T" })) === "dd", "hết lượt thì thôi giữ kết nối");
}
{
  const R = createRelay({ stickyWait: 200 });
  const w = ext(R, "u", "dw", "web");
  await R.call("u", A, { s: "desktop", turn: "T" });
  ext(R, "u", "dd", "desktop");
  w.close(1006);
  ok(await by(R.call("u", A, { s: "desktop", turn: "T" })) === "dd",
    "kết nối của lượt không về: chuyển sang kết nối kia");
}
{
  const R = createRelay();
  const w = ext(R, "u", "dw", "web", { auto: false });
  const p = by(R.call("u", A, { s: "web", turn: "T" }));
  w.close(1006);
  ok(await p === "lỗi 503", "rớt giữa thao tác: báo rõ để model đọc lại trang");
  const q = by(R.call("u", A, { s: "web", turn: "T", timeout: 3000 }));
  await sleep(50);
  ext(R, "u", "dw", "web");
  ok(await q === "dw", "thao tác kế tiếp đợi kết nối về rồi chạy");
}

console.log("3. Dừng và hết lượt");
{
  const R = createRelay();
  const w = ext(R, "u", "dw", "web", { auto: false }), d = ext(R, "u", "dd", "desktop", { auto: false });
  const a = by(R.call("u", A, { s: "web", turn: "1" })), b = by(R.call("u", A, { s: "desktop", turn: "2" }));
  await sleep(10);
  R.stop("u", "web");
  ok(await a === "lỗi 499", "dừng Web: thao tác của Web dừng");
  const still = await Promise.race([b, sleep(60).then(() => "đang chạy")]);
  ok(still === "đang chạy", "Desktop vẫn chạy", still);
  ok(w.of("stop").at(-1)?.s === "web", "tiện ích biết dừng làn nào", w.of("stop"));
  d.say({ t: "stopped", s: "web" });
  ok(await Promise.race([b, sleep(40).then(() => "đang chạy")]) === "đang chạy",
    "bấm Dừng làn web trong Chrome: Desktop không dừng");
  d.say({ t: "stopped", s: "desktop" });
  ok(await b === "lỗi 499", "bấm Dừng làn Desktop trong Chrome: đúng thao tác đó dừng");
  const c = by(R.call("u", A, { s: "web", turn: "3" }));
  await sleep(5); w.say({ t: "stopped" });
  ok(await c === "lỗi 499", "tiện ích cũ báo Dừng không ghi làn: dừng mọi việc của kết nối đó");
  R.release("u", "web", "3");
  const rel = w.of("release").at(-1);
  ok(rel?.s === "web" && rel?.turn === "3", "hết lượt: báo đúng làn, đúng lượt", rel);
}

console.log("4. Bản cũ");
{
  const R = createRelay();
  const o = ext(R, "u", "do", undefined, { lanes: 0 });
  ok(await by(R.call("u", A, {})) === "do" && !("s" in o.of("call")[0]), "máy chủ Next cũ (không ghi làn) vẫn chạy",
    o.got);
  await R.call("u", A, { s: "desktop", turn: "9" });
  R.stop("u", "web");
  ok(!o.of("stop").length, "tiện ích cũ đang làm cho Desktop: Dừng ở web không dừng nhầm", o.got);
  R.stop("u", "desktop");
  ok(o.of("stop").length === 1, "Dừng ở Desktop thì dừng");
  o.auto = false;
  const run = by(R.call("u", A, { s: "web", turn: "w" })), seen = o.of("stop").length;
  o.auto = true; await R.call("u", A, { s: "desktop", turn: "d" });
  R.stop("u", "web");
  ok(await run === "lỗi 499" && o.of("stop").length === seen + 1,
    "Web đang chạy dở, Desktop vừa có lệnh: Dừng ở Web vẫn tới Chrome", o.got);
  o.say({ t: "status", acting: true, tab: { title: "T", url: "https://a.com" } });
  const i = R.info("u").devices[0];
  ok(i.surface === "web" && i.acting && i.lane.desktop?.status.acting && !i.lane.web,
    "trạng thái tính cho làn vừa có lệnh", i);
  // Mạng rớt hay dịch vụ khởi động lại lúc Chrome đang làm: kết nối mới chưa có lệnh nào nhưng việc cũ vẫn chạy.
  o.close(1006);
  const again = ext(R, "u", "do", undefined, { lanes: 0 });
  again.say({ t: "status", acting: true, tab: { title: "T", url: "https://a.com" } });
  R.stop("u", "web");
  R.release("u", "web", "w");
  ok(again.of("stop").length === 1 && again.of("release").length === 1,
    "vừa nối lại: Dừng và hết lượt vẫn tới việc đang làm dở", again.got);
}

console.log("5. Gỡ trình duyệt, trạng thái");
{
  const R = createRelay();
  const w = ext(R, "u", "dw", "web"), d = ext(R, "u", "dd", "desktop");
  w.say({ t: "status", s: "web", acting: true, paused: false, tab: { title: "Web", url: "https://w.com" } });
  d.say({ t: "status", s: "desktop", acting: false, paused: true, tab: { title: "Dk", url: "https://d.com" } });
  const [i, k] = R.info("u").devices;
  w.say({ t: "status", s: "web", acting: true, paused: true, far: true });
  ok(R.info("u").devices.some((x) => x.lane.web?.status.far === true), "biết tạm dừng từ Synchro hay từ Chrome");
  ok(i.lane.web.status.tab.title === "Web" && k.lane.desktop.status.paused, "mỗi làn một trạng thái", [i, k]);
  R.kick("u", "dw");
  ok(w.closed === 4001 && !d.closed, "gỡ Web: chỉ kết nối Web đóng (4001)");
  const t = Date.now();
  ok(await by(R.call("u", A, { s: "web", turn: "x" })) === "dd" && Date.now() - t < 300,
    "Web dùng chung Desktop ngay, không đợi kết nối đã gỡ");
  const d2 = ext(R, "u", "dd", "desktop");
  ok(d.closed === 4000 && !d2.closed, "cùng trình duyệt nối lại: kết nối cũ đóng 4000");
}

console.log("6. Dừng một đoạn chat, kết nối chết mà không báo");
{
  const R = createRelay();
  const n = ext(R, "u", "dn", "web", { lanes: 2, auto: false }), o = ext(R, "v", "do", "web", { auto: false });
  const go = (u, turn) => by(R.call(u, A, { s: "web", turn }));
  const [n1, n2, o1, o2] = [go("u", "1"), go("u", "2"), go("v", "1"), go("v", "2")];
  await sleep(5);
  R.stop("u", "web", "1"); R.stop("v", "web", "1");
  ok(await n1 === "lỗi 499" && await o1 === "lỗi 499", "đoạn bị dừng báo ngay");
  const run = (p) => Promise.race([p, sleep(40).then(() => "đang chạy")]);
  ok(await run(n2) === "đang chạy" && await run(o2) === "đang chạy", "đoạn chat kia ở cùng nơi vẫn chờ kết quả");
  ok(n.of("stop")[0]?.turn === "1", "tiện ích biết dừng lượt nào", n.of("stop"));
  ok(!o.of("stop").length, "bản 1.1 dừng là dừng cả làn: còn đoạn khác đang dở thì không báo nó", o.of("stop"));
  R.release("v", "web", "2");
  go("v", "1"); R.stop("v", "web", "1");
  ok(o.of("stop").length === 1, "không còn đoạn nào khác thì bản 1.1 cũng dừng");
}
{
  const R = createRelay();
  const old = ext(R, "u", "dw", "web", { auto: false });
  old.close = (code) => { old.closed = code; }; // cổng chết: sự kiện close chưa tới
  const p = by(R.call("u", A, { s: "web", turn: "1" }));
  await sleep(5);
  const now = ext(R, "u", "dw", "web");
  ok(await Promise.race([p, sleep(200).then(() => "treo")]) === "lỗi 503",
    "máy thức dậy, tiện ích nối lại: thao tác gửi vào cổng cũ báo gián đoạn ngay");
  old.emit("close", 1006);
  ok(await by(R.call("u", A, { s: "web", turn: "1" })) === "dw" && now.of("call").length === 1,
    "cổng cũ đóng muộn không làm mất kết nối mới");
}
{
  const R = createRelay({ silent: 120 });
  const w = ext(R, "u", "dw", "web", { auto: false });
  const t0 = Date.now(), p = by(R.call("u", A, { s: "web", turn: "1" }));
  ok(await p === "lỗi 503" && Date.now() - t0 < 1000 && w.closed === 4002, "im quá lâu: báo gián đoạn, bỏ kết nối",
    [Date.now() - t0, w.closed]);
  ok(!R.info("u").devices.length, "và không còn hiện là đang kết nối");
  const x = ext(R, "u", "dw", "web", { auto: false });
  const beat = setInterval(() => x.say({ t: "ka" }), 40), q = by(R.call("u", A, { s: "web", turn: "2" }));
  await sleep(300);
  ok(!x.closed && await Promise.race([q, sleep(10).then(() => "đang chạy")]) === "đang chạy",
    "còn báo nhịp thì thao tác lâu không bị bỏ");
  clearInterval(beat);
}

console.log("7. Dừng, hết lượt lúc Chrome mất mạng");
{
  const R = createRelay({ stickyWait: 1000 });
  const w = ext(R, "u", "dw", "web", { lanes: 2, auto: false });
  const p = by(R.call("u", A, { s: "web", turn: "1" }));
  w.close(1006);
  ok(await p === "lỗi 503", "mạng rớt giữa thao tác");
  R.stop("u", "web", "1");
  const q = by(R.call("u", A, { s: "web", turn: "2" }));
  await sleep(20);
  const n = ext(R, "u", "dw", "web", { lanes: 2 });
  ok(await q === "dw" && n.got[0].t === "stop" && n.got[0].turn === "1" && n.got[1].t === "call",
    "nối lại: Dừng tới trước, rồi mới tới thao tác của lượt khác", n.got);
  n.close(1006);
  ok(!ext(R, "u", "dw", "web", { lanes: 2 }).of("stop").length, "đã tới nơi thì không gửi lại lần nữa");
}
{
  // Cổng chết mà chưa ai biết: lệnh Dừng gửi vào đó không tới đâu cả.
  const R = createRelay();
  const w = ext(R, "u", "dw", "web", { lanes: 2, auto: false });
  R.call("u", A, { s: "web", turn: "1" }).catch(() => {});
  R.stop("u", "web", "1"); R.release("u", "web", "1");
  const n = ext(R, "u", "dw", "web", { lanes: 2 });
  ok(w.closed === 4000 && n.got.map((x) => x.t).join() === "stop,release", "máy thức dậy vẫn nhận lệnh Dừng", n.got);
}
{
  const R = createRelay();
  ext(R, "u", "dw", "web", { lanes: 2 }).close(1006);
  const p = by(R.call("u", A, { s: "web", turn: "1", timeout: 3000 }));
  await sleep(20);
  R.release("u", "web", "1");
  const n = ext(R, "u", "dw", "web", { lanes: 2 });
  ok(await p === "lỗi 410" && !n.of("call").length, "lượt hết khi còn đợi nối lại: thao tác không chạy muộn", n.got);
}
console.log("Hoạt động gần đây");
{
  const R = createRelay();
  const w = ext(R, "u", "dw", "web"), d = ext(R, "u", "dd", "desktop");
  w.say({ t: "act", s: "web", kind: "navigate", label: "https://a.test" });
  d.say({ t: "act", s: "task", kind: "click", label: "Gửi" });
  let log = R.info("u").log;
  ok(log.map((x) => `${x.s}:${x.d}:${x.label}`).join() === "task:dd:Gửi,web:dw:https://a.test", "mới nhất đứng đầu, ghi rõ làn", log);
  for (let i = 0; i < 30; i++) w.say({ t: "act", s: "web", kind: "click", label: `n${i}` });
  log = R.info("u").log;
  ok(log.length === 12 && log[0].label === "n29", "chỉ giữ vài thao tác gần nhất", log.length);
  ok(!R.info("khác").log.length, "tài khoản khác không thấy");
  R.kick("u", "dw");
  ok(!R.info("u").log.some((x) => x.d === "dw"), "gỡ trình duyệt thì quên luôn thao tác của nó");
}

console.log("Tạm dừng từ Synchro");
{
  const R = createRelay();
  const n = ext(R, "u", "dn", "web", { lanes: 3 }), o = ext(R, "v", "do", "web", { lanes: 2 });
  ok((await R.http({ op: "pause", u: "u", s: "desktop" })).ok && n.of("pause")[0]?.s === "desktop",
    "gửi đúng làn cho tiện ích biết lệnh này", n.got);
  ok((await R.http({ op: "resume", u: "u", s: "desktop" })).ok && n.of("resume").length === 1, "tiếp tục cũng vậy");
  ok(!(await R.http({ op: "pause", u: "v", s: "web" })).ok && !o.of("pause").length,
    "tiện ích bản cũ: nói thật là chưa tạm dừng được");
  ok(R.info("u").devices[0].holds && !R.info("v").devices[0].holds, "giao diện biết bản nào tạm dừng được");
}

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
