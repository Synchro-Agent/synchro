// Tua video, đóng thẻ khi tệp đang tải: không được sinh lỗi không ai bắt ("Controller is already closed") làm bẩn tiến
// trình đang chạy lượt của mọi người. Và cầu nối công cụ: CLI cắt kết nối giữa luồng SSE thì công cụ được báo thôi, không
// có lỗi rơi ra ngoài, lời gọi kế tiếp vẫn chạy. Không cần máy chủ Synchro.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const loose = [];
process.on("uncaughtException", (e) => loose.push(String(e.message)));
process.on("unhandledRejection", (e) => loose.push(String(e?.message ?? e)));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-filestream-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "filestream-test" });
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const OUT = "api/outputs/[id]/route";
const m = await loadTs(["filestream", "mcpbridge", "authstore", "outputs", OUT]);
const { filestream: F, mcpbridge: M, authstore: A, outputs: O } = m;
const file = path.join(tmp, "video.bin"), size = 5_000_000;
const data = Buffer.alloc(size, 0).map((_, i) => i % 251);
fs.writeFileSync(file, data);
const user = A.createUser({ email: "tua@synchro.test", name: "Tua video", passwordHash: null, verified: true });
const signed = A.createSession(user, new Request("http://x/"), "password");
const [video] = O.saveOutputs(user.id, [{ path: "phim.mp4", data }]);
const watch = (range) => m[OUT].GET(new Request(`http://x/api/outputs/${video.id}?inline=1`, {
  headers: { cookie: signed.split(";")[0], range },
}), { params: Promise.resolve({ id: video.id }) });

console.log("1. Người xem bỏ giữa lúc đoạn kế tiếp đang chờ đọc");
// Đúng nhịp của lỗi trên production: đoạn đọc trước nằm sẵn trong đệm, bên nhận vừa xin thêm thì hủy.
const seek = async (make) => {
  const n0 = loose.length;
  for (let i = 0; i < 30; i++) {
    const r = (await make()).getReader();
    await r.read();
    await sleep(4);
    const p = r.read(), q = r.read();
    r.cancel().catch(() => {});
    await Promise.allSettled([p, q]);
  }
  await sleep(150);
  return loose.length - n0;
};
const first = await watch("bytes=1000-200999");
ok(first.status === 206 && Buffer.from(await first.arrayBuffer()).equals(data.subarray(1000, 201_000)), "đoạn video (206)");
ok(await seek(async () => (await watch("bytes=0-")).body) === 0, "tua liên tục: không lỗi nào rơi ra", loose.slice(-2));

console.log("2. Nội dung và đoạn (Range)");
const read = async (s) => Buffer.from(await new Response(s).arrayBuffer());
ok((await read(F.fileStream(file))).equals(data), "cả tệp đúng từng byte");
ok((await read(F.fileStream(file, { start: 70_001, end: 300_010 }))).equals(data.subarray(70_001, 300_011)), "đoạn");
const gone = await read(F.fileStream(path.join(tmp, "khong-co"))).then(() => "đọc được", (e) => e.code ?? e.message);
ok(gone === "ENOENT", "tệp không còn: luồng báo lỗi cho bên nhận", gone);

console.log("3. Cầu nối: CLI cắt kết nối khi công cụ đang chạy");
{
  M.BRIDGE_SSE.after = 40;
  M.BRIDGE_SSE.ping = 5;
  const n0 = loose.length, seen = [];
  const call = (name, _in, stop) => new Promise((res) => {
    if (name === "nhanh") return res({ content: "ok", is_error: false });
    // Công cụ vẫn trả kết quả sau khi CLI đã đi: kết quả đó không được ghi vào luồng đã đóng.
    stop.addEventListener("abort", () => { seen.push("thôi"); setTimeout(() => res({ content: "muộn", is_error: false }), 10); });
  });
  const tools = ["nhanh", "lau"].map((name) => ({ name, description: "", input_schema: {} }));
  const br = M.openBridge({ uid: "u", tools, call }), token = br.url.split("/").pop();
  // Như Next: thân phản hồi được bơm sang socket, kết nối đứt thì yêu cầu bị hủy.
  const srv = http.createServer(async (q, a) => {
    const chunks = [];
    for await (const c of q) chunks.push(c);
    const ctl = new AbortController();
    a.on("close", () => { if (!a.writableFinished) ctl.abort(); });
    const req = new Request("http://x/", {
      method: "POST", headers: { accept: q.headers.accept ?? "", "content-type": "application/json" },
      body: Buffer.concat(chunks), signal: ctl.signal,
    });
    const r = await M.bridgeRoute(req, token);
    a.writeHead(r.status, Object.fromEntries(r.headers));
    const sink = new WritableStream({ write: (c) => { a.write(c); }, close: () => { a.end(); } });
    await r.body?.pipeTo(sink, { signal: ctl.signal }).catch(() => {});
  }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const post = (name, onRes) => new Promise((res) => {
    const q = http.request({
      host: "127.0.0.1", port: srv.address().port, method: "POST",
      headers: { accept: "application/json, text/event-stream" },
    }, (r) => onRes(r, q, res));
    q.on("error", () => res("đứt"));
    q.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } }));
  });
  for (let i = 0; i < 15; i++) await post("lau", (r, q, res) => { r.once("data", () => { q.destroy(); res("đứt"); }); });
  await sleep(150);
  ok(seen.length === 15, "mỗi lần cắt đều tới công cụ", seen.length);
  ok(loose.length === n0, "không có lỗi rơi ra ngoài", loose.slice(n0, n0 + 2));
  const next = await post("nhanh", (r, _q, res) => { let t = ""; r.on("data", (c) => { t += c; }).on("end", () => res(t)); });
  ok(/"text":"ok"/.test(next), "lời gọi kế tiếp trên cùng cầu nối vẫn chạy", next);
  br.close();
  srv.close();
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
