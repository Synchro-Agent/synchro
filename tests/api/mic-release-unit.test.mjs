// Micro tắt ở mọi đường kết thúc của phiên nghe (ui/mic.ts, scribe.ts, realtime.ts), thử với trình duyệt giả: những
// đường khó dựng trên trang thật (hãng báo lỗi, rút micro, hủy giữa lúc đang nối). Không cần máy chủ.
import { loadTs } from "../lib/ts.mjs";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 400));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const w = { tracks: [], ctxs: [], socks: [], hide: null, module: async () => {}, sockFail: false, srcFail: false };
globalThis.window = { addEventListener: (k, f) => { if (k === "pagehide") w.hide = f; } };
class Track { readyState = "live"; onended = null; stop() { this.readyState = "ended"; } }
const md = { getUserMedia: async () => { const t = new Track(); w.tracks.push(t); return { getTracks: () => [t] }; } };
Object.defineProperty(globalThis, "navigator", { value: { mediaDevices: md }, configurable: true });
const node = () => ({ connect() {}, disconnect() {}, gain: {}, fftSize: 512, frequencyBinCount: 8,
  getByteTimeDomainData: (d) => d.fill(128) });
class Ctx {
  state = "running"; currentTime = 0; destination = {}; audioWorklet = { addModule: () => w.module() };
  constructor(o) { this.sampleRate = o?.sampleRate ?? 48000; w.ctxs.push(this); }
  createMediaStreamSource() { if (w.srcFail) throw new Error("khác tần số"); return node(); }
  createAnalyser() { return node(); } createGain() { return node(); }
  async resume() {} async close() { this.state = "closed"; }
}
globalThis.window.AudioContext = Ctx;
globalThis.AudioWorkletNode = class { port = { onmessage: null }; };
class Sock {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  readyState = 0; sent = [];
  constructor() { if (w.sockFail) throw new Error("chặn"); w.socks.push(this); }
  send(d) { this.sent.push(JSON.parse(d)); }
  close() { this.readyState = 3; setTimeout(() => this.onclose?.({}), 0); }
  up() { this.readyState = 1; this.onopen?.(); }
  say(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
}
globalThis.WebSocket = Sock;
globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
globalThis.fetch = async () => Response.json({ token: "t", url: "ws://x", model: "scribe_v2_realtime",
  params: { commit_strategy: "vad", include_timestamps: "true" } });

const mod = await loadTs(["ui/mic", "ui/scribe", "ui/realtime", "ui/dictate"]);
const Mic = mod["ui/mic"], { startScribe } = mod["ui/scribe"], { startRealtime } = mod["ui/realtime"];
const reset = () => Object.assign(w, {
  tracks: [], ctxs: [], socks: [], module: async () => {}, sockFail: false, srcFail: false,
});
const off = () => w.tracks.length > 0 && w.tracks.every((t) => t.readyState === "ended")
  && w.ctxs.every((c) => c.state === "closed") && w.socks.every((s) => s.readyState >= 2);
const log = () => {
  const l = [];
  return { l, h: { onPartial: () => {}, onCommit: (t) => l.push(`câu:${t}`), onError: (m) => l.push(`lỗi:${m}`),
    onClose: () => l.push("đóng") } };
};
const scribe = async (o = {}) => {
  reset();
  const { l, h } = log(), s = await startScribe(o, h);
  w.socks[0].up();
  return { l, s, ws: w.socks[0] };
};

console.log("Scribe");
{
  const { l, s, ws } = await scribe();
  ws.say({ message_type: "partial_transcript", text: "đang nói dở" });
  s.stop();
  ok(w.tracks[0].readyState === "ended" && w.ctxs[0].state === "closed", "bấm dừng: micro tắt ngay");
  ok(ws.readyState === 1 && ws.sent.at(-1)?.commit === true, "kết nối còn mở để nhận câu cuối");
  ws.say({ message_type: "commit_throttled", error: "too short" });
  ws.say({ message_type: "committed_transcript_with_timestamps", text: "câu cuối" });
  await sleep(1000);
  ok(off() && l.join("|") === "câu:câu cuối|đóng", "nhận câu cuối, không báo lỗi thừa, rồi đóng hết", l);
}
{
  const { l, s, ws } = await scribe();
  ws.say({ message_type: "partial_transcript", text: "đang nói dở" });
  s.stop(true);
  ok(off() && l.join("|") === "câu:đang nói dở|đóng", "dừng gấp (đóng trang): đóng hết, câu nói dở được giữ", l);
}
{
  const { l, ws } = await scribe();
  ws.say({ message_type: "partial_transcript", text: "nửa câu" });
  ws.say({ message_type: "quota_exceeded", error: "quota" });
  const told = l[0] === "câu:nửa câu" && /hết giờ/.test(l[1]) && l[2] === "đóng";
  ok(off() && told, "hãng báo lỗi: tắt, không chờ hãng đóng", l);
}
{
  const { l, ws } = await scribe();
  ws.readyState = 3; ws.onclose({});
  ok(off() && l.join() === "đóng", "hãng đóng kết nối: micro tắt", l);
}
{
  const { l } = await scribe();
  w.tracks[0].onended();
  ok(off() && /Micro vừa bị ngắt/.test(l[0]) && l.at(-1) === "đóng", "rút micro: báo rõ và đóng kết nối", l);
}
{
  const ac = new AbortController(), { l, ws } = await scribe({ signal: ac.signal });
  ws.say({ message_type: "partial_transcript", text: "x" });
  ac.abort();
  await sleep(10);
  ok(off() && !l.length, "nơi gọi đã rời: đóng hết, không gọi lại gì", l);
}
{
  reset();
  const ac = new AbortController(), { h } = log();
  w.module = async () => { ac.abort(); };
  const e = await startScribe({ signal: ac.signal }, h).catch((x) => x);
  const quit = e?.name === "AbortError" && !w.socks.length;
  ok(off() && quit, "rời giữa lúc đang chuẩn bị: tắt micro, không mở kết nối", e);
}
{
  reset();
  w.module = async () => { throw new Error("worklet"); };
  const e = await startScribe({}, log().h).catch((x) => x);
  ok(off() && e?.message === "worklet", "lỗi bộ lấy mẫu: tắt micro rồi mới báo lỗi", e?.message);
  reset(); w.sockFail = true;
  const e2 = await startScribe({}, log().h).catch((x) => x);
  ok(off() && e2?.message === "chặn", "không tạo được kết nối: tắt micro rồi mới báo lỗi", e2?.message);
}

{
  const { l, s, ws } = await scribe();
  ws.say({ message_type: "partial_transcript", text: "câu chưa chốt" });
  s.stop(); s.stop(true);
  ok(off() && l.join("|") === "câu:câu chưa chốt|đóng", "dừng rồi bật lại ngay: câu đang chờ chốt được giữ", l);
}
{
  // Firefox: AudioContext 16 kHz không nhận micro 48 kHz, lỗi ném ra ngay khi nối.
  reset(); w.srcFail = true;
  const e = await startScribe({}, log().h).catch((x) => x);
  ok(off() && e?.message === "khác tần số", "trình duyệt không nối được micro: tắt micro rồi mới báo lỗi", e?.message);
  reset(); w.srcFail = true;
  const lv = { current: 0 };
  const o = { url: "ws://x", model: "m", secret: "s", micLevel: lv, outLevel: lv, muted: () => false };
  const e2 = await startRealtime(o, {}).catch((x) => x);
  ok(off() && e2?.message === "khác tần số", "cuộc gọi: cũng vậy", e2?.message);
}

console.log("Chữ đọc vào ô soạn tin");
{
  const { dictate } = mod["ui/dictate"];
  // box: chữ trong ô; mỗi bước là lời nghe dở (p), câu chốt (c) hay người dùng gõ thành (u).
  const run = (box, ...steps) => {
    const d = dictate();
    for (const [k, t] of steps) box = k === "u" ? t : k === "p" ? d.partial(box, t) : d.commit(box, t);
    return box;
  };
  const same = (got, want, n) => ok(got === want, n, [got, want]);
  same(run("Nháp", ["p", "xin"], ["p", "xin chào"], ["c", "xin chào"], ["p", ""], ["p", "bạn"]), "Nháp xin chào bạn",
    "lời nghe được nối sau chữ có sẵn");
  same(run("", ["p", "xin"], ["c", "xin chào"], ["p", ""], ["u", "xin chào, gõ tay"], ["p", ""]), "xin chào, gõ tay",
    "gõ ngay sau khi bấm dừng: lần báo hết câu không xóa chữ vừa gõ");
  same(run("", ["c", "một"], ["p", "hai"], ["u", "một hai ba"], ["c", "hai"], ["p", ""]), "một hai  ba",
    "gõ thêm ở cuối khi câu chưa chốt: chữ gõ còn nguyên sau câu chốt");
  same(run("", ["p", ""], ["u", "gõ"], ["p", ""]), "gõ", "không nói gì: ô giữ nguyên, không thêm dấu cách");
  same(run("", ["u", "gõ trước"], ["p", "nói"], ["c", "nói sau"]), "gõ trước nói sau ", "gõ trước câu nói đầu tiên");
  same(run("", ["c", "một"], ["u", ""], ["p", "hai"], ["c", "hai"]), "hai ",
    "xóa hết rồi nói tiếp: chữ đã xóa không quay lại");
  same(run("", ["p", "mot hai"], ["u", "một hai"], ["p", "mot hai ba"], ["c", "ba"]), "một hai ba ",
    "sửa giữa câu đang nghe: giữ bản sửa, câu chốt ghi sau");
}

console.log("Realtime");
const call = async (signal) => {
  reset();
  const l = [], lv = { current: 0 };
  const h = { onPhase() {}, onCaption() {}, onUser() {}, onTurn() {},
    onError: (m) => l.push(m), onClose: () => l.push("đóng") };
  const o = { url: "ws://x", model: "m", secret: "s", micLevel: lv, outLevel: lv, muted: () => false, signal };
  const c = await startRealtime(o, h);
  w.socks[0].up();
  return { c, l, ws: w.socks[0] };
};
{
  const { l, ws } = await call();
  ws.readyState = 3; ws.onclose({});
  ok(off() && l.join() === "đóng", "hãng đóng: tự tắt micro, không trông vào nơi gọi", l);
}
{
  const { c, l } = await call();
  c.close(); c.close();
  await sleep(10);
  ok(off() && !l.length, "gác máy: đóng hết, không báo lại cho nơi vừa gác", l);
}
{
  const ac = new AbortController(), { l } = await call(ac.signal);
  ac.abort();
  await sleep(10);
  ok(off() && !l.length, "rời trang gọi: đóng hết", l);
}

console.log("Một nơi nghe tại một lúc");
{
  reset();
  const why = [];
  const free = Mic.takeMic((x) => why.push(`a:${x}`));
  Mic.takeMic((x) => why.push(`b:${x}`));
  free();
  await Mic.openMic({});
  w.hide();
  ok(why.join() === "a:other,b:page", "nơi sau dừng nơi trước; đóng trang dừng nơi đang nghe", why);
  ok(off(), "đóng trang: luồng không ai nhận cũng bị tắt");
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
