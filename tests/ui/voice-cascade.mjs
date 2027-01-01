// Cuộc gọi giọng nói nối tiếp (ui/voicecall.ts): lời chào của agent là lượt đầu của lời thoại được lưu, câu trả lời
// sau đó đủ cả hai phía. Mã THẬT đóng gói bằng webpack, micro giả của Chrome, hãng nghe là WebSocket giả trong trang.
// Chạy tay: node tests/ui/voice-cascade.mjs
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0,
  fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 500));
};
/** WAV im lặng 0,3 giây: giọng đọc phát xong thật rồi mới tới lượt nghe. */
const wav = () => {
  const rate = 8000, n = rate * 0.6, b = Buffer.alloc(44 + n);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
};
const bundle = await bundleUi(`
import { startCascade } from "./ui/voicecall";
window.turns = []; window.errs = [];
window.WebSocket = class {
  static OPEN = 1; static CLOSING = 2; static CLOSED = 3; readyState = 1;
  constructor() { window.sock = this; setTimeout(() => this.onopen?.(), 10); }
  send() {} close() { this.readyState = 3; }
};
window.heard = (text) => window.sock.onmessage({ data: JSON.stringify({ message_type: "committed_transcript_with_timestamps",
  text, language_code: "vi" }) });
window.go = async (greet) => {
  window.turns = []; window.phase = "";
  window.call = await startCascade({ system: "", greet, micLevel: { current: 0 }, outLevel: { current: 0 },
    muted: () => false }, { onPhase: (p) => { window.phase = p; }, onCaption() {}, onUser() {},
    onTurn: (u, a) => window.turns.push([u, a]), onError: (m) => window.errs.push(m), onClose() {} });
};
window.ready = true;
`);
const server = http.createServer(async (q, r) => {
  const p = new URL(q.url, "http://x").pathname;
  const send = (type, body, code = 200) => {
    r.writeHead(code, { "content-type": type });
    r.end(body);
  };
  for await (const _ of q);
  if (p === "/") return send("text/html", `<!doctype html><meta charset="utf-8"><body><script src="/b/main.js"></script></body>`);
  if (p.startsWith("/b/")) {
    const f = path.join(bundle.dir, path.basename(p));
    return fs.existsSync(f) ? send("text/javascript", fs.readFileSync(f)) : send("text/plain", "", 404);
  }
  if (p === "/api/speech/live/token") {
    return send("application/json", JSON.stringify({ token: "t", url: "ws://x.test", model: "live-1",
      params: { include_timestamps: "true", include_language_detection: "true" } }));
  }
  if (p === "/api/speech/speak") return send("audio/wav", wav());
  if (p === "/api/llm") return send("application/json", JSON.stringify({ text: "Mười giờ." }));
  return send("application/json", "{}");
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const t = await openChrome({
  port: Number(process.env.CDP_PORT ?? 9300 + (process.pid % 500)),
  name: `cascade-${process.pid}`,
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
try {
  await t.P("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  if (!(await t.until("window.ready === true", 20000))) throw new Error(`gói không chạy: ${t.logs.join(" | ")}`);
  await t.ev(`window.go("Xin chào, mình là lễ tân."); 1`);
  ok(await t.until("window.turns.length === 1", 15000), "chào xong: có một lượt", await t.ev("[window.phase, window.errs]"));
  const hi = await t.ev("window.turns[0]");
  ok(hi?.[0] === "" && hi?.[1] === "Xin chào, mình là lễ tân.", "lời chào vào lời thoại, không có câu nào của người gọi", hi);
  await t.until(`window.phase === "listen"`, 5000);
  await t.ev(`window.heard("Mấy giờ rồi?"); 1`);
  ok(await t.until("window.turns.length === 2", 15000), "câu hỏi sau: thêm một lượt", await t.ev("window.errs"));
  ok((await t.ev("window.turns[1].join('|')")) === "Mấy giờ rồi?|Mười giờ.", "đủ cả hai phía", await t.ev("window.turns"));
  await t.ev("window.call.close(); 1");
  await t.ev(`window.go(""); 1`);
  await t.until(`window.phase === "listen"`, 10000);
  ok((await t.ev("window.turns.length")) === 0, "không đặt lời chào: chờ người gọi nói, không có lượt trống");
  await t.ev("window.call.close(); 1");
  ok(!t.logs.length, "không có lỗi JavaScript", t.logs);
} catch (e) {
  ok(false, "lỗi khi chạy kiểm thử", e.stack);
}
t.close();
server.close();
bundle.remove();
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
