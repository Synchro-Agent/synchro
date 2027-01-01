// Công cụ mới dựng từ mô tả API: chạy đúng, và không ai (mô tả bị sửa, trang bị sửa, câu trả lời lạ) lái được nó đi nơi
// khác, đọc của người khác, hay tiêu quá phần của mình. Route thật, ElevenLabs giả lập.
import { EL, checker, form, later, net, readAll, sent, start } from "../lib/elevenapi.mjs";

const { ok, done } = checker("speech-more-attack");
const { S, F, M, user, call, el, AS } = await start("more-attack");
await el({ tier: "pro" });
const admin = user("admin"), A = user("a"), B = user("b");
S.setSpeechBudget({ user: 7000, global: 10_000_000 });
const calls = () => sent.filter((x) => x.method === "POST" && !/text-to-voice|music$|convai|speech/.test(x.url));
const clear = () => { sent.length = 0; };
const mp3 = Buffer.concat([Buffer.from("ID3\x04\0\0"), Buffer.alloc(200, 1)]).toString("base64");
const file = (o = {}) => new File([o.data ?? Buffer.alloc(o.size ?? 500, 1)], o.name ?? "a.mp3",
  { type: o.type ?? "audio/mpeg" });
const js = (properties, required = []) => ({ "application/json": { schema: {
  type: "object", properties, required } } });
const op = (o) => ({ summary: o.name, description: o.desc ?? "", tags: o.tags ?? ["audio"], parameters: o.params ?? [],
  requestBody: { content: o.form ? { "multipart/form-data": { schema: {
    type: "object", properties: o.props, required: o.must ?? [] } } } : js(o.props, o.must) },
  responses: { 200: { content: o.out ?? { "audio/mpeg": {} } } } });
const TEXT = { type: "string", maxLength: 500, description: "Words." }, FILE = { type: "string", format: "binary",
  description: "Audio file." };
const jobOut = { "application/json": { schema: { type: "object", properties: { mix_id: { type: "string" },
  status: { type: "string", enum: ["queued", "processing", "completed", "failed"] } } } } };

await el({ addTool: { path: "/v1/voice-echo", op: op({ name: "Voice Echo", desc: "Adds an echo.", form: true,
  props: { audio: FILE, depth: { type: "integer", minimum: 1, maximum: 9, default: 3 },
  room: { type: "string", enum: ["small", "big"] } }, must: ["audio"] }), reply: { base64: mp3, cost: 50 } } });
await el({ addTool: { path: "/v1/voice-echo/{voice_id}/again",
  op: op({ name: "Echo with voice", props: { text: TEXT }, must: ["text"] }), reply: { base64: mp3, cost: 50 } } });
await el({ addTool: { path: "/v1/audio-mix", op: op({ name: "Audio Mix", props: { text: TEXT }, must: ["text"],
  out: jobOut }), get: { responses: { 200: { content: jobOut } } },
  files: { audio: { responses: { 200: { content: { "audio/mpeg": {} } } } } }, job: { id: "mix_id", polls: 2 },
    reply: { base64: mp3 } } });
await S.plan({ fresh: true });
// Mặc định chưa duyệt nơi nào ngoài máy chủ API. Duyệt một nơi ở đây để thử trọn đường tải của Khớp môi.
ok(!F.LINK_PREFIXES.length, "B8: chưa duyệt nơi tải nào", F.LINK_PREFIXES);
F.LINK_PREFIXES.push("https://storage.googleapis.com/eleven-");
await readAll(F);
const more = () => F.catalog({ admin: true }).more, tool = (id) => more().find((t) => t.id === id);
ok(["voice-echo", "voice-echo-voice-id-again", "audio-mix", "content-provenance-watermark"].every(tool),
  "bốn công cụ mới", more().map((t) => t.id));
let seq = 0;
const run = (u, id, values = {}, files = {}, o = {}) => call(u, "POST", "more/run",
  form({ tool: id, ver: o.ver ?? tool(id)?.ver ?? "x",
  run: o.run ?? `lan-chay-${++seq}`, values: typeof values === "string" ? values : JSON.stringify(values),
    ...Object.fromEntries(Object.entries(files).map(([k, v]) => [`f:${k}`, v])), ...o.more }), o.head);

// ---- chạy được ----
let r = await run(admin, "voice-echo", { depth: 5 }, { audio: file({ name: "tiếng\n\"lạ\".mp3" }) });
let x = calls().at(-1);
ok(r.s === 200 && r.j.item.kind === "more" && r.j.item.mime === "audio/mpeg" && r.j.item.meta.cost === 50
  && r.j.credits, "tệp vào, tiếng ra, giá theo hãng", r.j);
ok(x.url === "https://api.elevenlabs.io/v1/voice-echo" && x.redirect === "error" && x.body.get("depth") === "5"
  && !/["\n]/.test(x.body.get("audio").name), "đúng địa chỉ, không theo chuyển hướng, tên tệp sạch",
  [x.url, x.redirect]);
r = await run(admin, "content-provenance-watermark", {}, { file: file() });
ok(r.s === 200 && r.j.facts.some((f) => f.value === true) && !JSON.stringify(r.j.facts).includes("wm_1"),
  "bảng thông tin: không có mã nội bộ", r.j);
r = await run(admin, "audio-mix", { text: "trộn" });
let id = r.j.item?.id;
ok(r.s === 200 && r.j.item.meta.status === "converting", "việc lâu: lưu ngay thành một mục đang chạy", r.j);
r = await call(admin, "GET", `more/job?id=${id}`);
ok(r.j.item.meta.status === "converting" && r.j.item.meta.part === 0.5, "đang chạy, có tiến độ", r.j.item?.meta);
await M.pollMore();
await new Promise((z) => { setTimeout(z, 200); });
r = await call(admin, "GET", `more/job?id=${id}`);
ok(r.j.item.meta.status === "done" && r.j.item.url, "đóng trang: lượt hỏi nền lấy kết quả về", r.j.item);
ok(AS.db().prepare("SELECT title FROM notices WHERE title LIKE '%xong'").all().length === 1, "báo một lần khi xong");
ok((await call(A, "GET", `more/job?id=${id}`)).s === 404 && (await call(A, "GET", "more/job?id=khongco")).s === 404,
  "B10: mã của người khác như không có");

// ---- B1 quyền ----
for (const state of ["admin", "off"]) {
  F.setTool("voice-echo", state);
  r = await run(A, "voice-echo", {}, { audio: file() }, { ver: "x" });
  ok(r.s === 403 && r.j.code === "off", `B1: thành viên không chạy được công cụ "${state}"`, r.j);
}
F.setTool("voice-echo", "open"); F.setTool("audio-mix", "open"); F.setTool("voice-echo-voice-id-again", "open");
  F.setTool("content-provenance-watermark", "open");
ok((await run(A, "lipsync")).s === 403 && (await run(A, "khong-co")).s === 404 && (await run(A, "__proto__")).s === 404,
  "B1: công cụ mới chỉ quản trị viên chạy, mã đoán");

// ---- B2, B3 giá trị ----
clear();
const bad = { "trường lạ": { la: 1 }, "đường dẫn": { path: "/v1/user" }, "máy chủ": { host: "evil.example" },
  "header": { headers: { a: 1 } }, "ngoài khoảng": { depth: 99 }, "sai kiểu": { depth: "5" },
  "mảng": { room: ["small"] }, "không có trong danh sách": { room: "huge" }, "__proto__": '{"__proto__":{"x":1}}',
    "không phải JSON": "{", "mảng gốc": "[]" };
for (const [name, v] of Object.entries(bad)) {
  r = await run(A, "voice-echo", v, { audio: file() });
  ok(r.s === 400 && r.j.code === "input", `B2, B3: ${name}`, [r.s, r.j]);
}
ok((await run(A, "voice-echo", { depth: 99 }, { audio: file() })).j.field === "depth", "B3: lỗi chỉ đúng ô");
r = await run(A, "audio-mix", { text: "x".repeat(501) });
ok(r.s === 400 && r.j.field === "text", "B3: chữ quá dài", r.j);

// ---- B5 tệp ----
const wrong = { "sai loại": [{ audio: file({ type: "text/html" }) }, 400], "trống": [{ audio: file({ size: 0 }) }, 400],
  "quá lớn": [{ audio: file({ size: 101 * 1048576 }) }, 413], "không phải ô tệp": [{ audio: file(), depth: file() },
  400], "thiếu tệp": [{}, 400] };
for (const [name, [files, s]] of Object.entries(wrong)) { r = await run(A, "voice-echo", {}, files);
  ok(r.s === s && r.j.code === "input", `B5: ${name}`, [r.s, r.j]); }
r = await run(A, "voice-echo", {}, { audio: file() }, { more: { url: "https://evil.example" } });
ok(r.s === 400, "B2: trường ngoài mẫu trong biểu mẫu", r.j);

// ---- B4 giọng ----
await el({ addVoice: { id: "giongriengcuaB12", name: "Của B", category: "cloned" } });
S.setVoiceOwner("giongriengcuaB12", B.id);
await call(admin, "GET", "voices?fresh=1");
r = await run(A, "voice-echo-voice-id-again", { voice_id: "giongriengcuaB12", text: "x" });
ok(r.s === 403, "B4: giọng của người khác", r.j);
r = await run(A, "voice-echo-voice-id-again", { voice_id: "../../user", text: "x" });
ok(r.s === 400, "B4: mã giọng có đường dẫn", r.j);
ok(!calls().length, "chưa lời nào ở trên tới ElevenLabs", calls().map((c) => c.url));
ok(S.spentToday(A.id) === 0, "và không trừ credit", S.spentToday(A.id));
r = await run(A, "voice-echo-voice-id-again", { voice_id: "21m00Tcm4TlvDq8ikWAM", text: "x" });
ok(r.s === 200 && calls()[0].url.endsWith("/v1/voice-echo/21m00Tcm4TlvDq8ikWAM/again")
  && !calls()[0].body.includes("voice_id"), "giọng của mình chạy được", [r.j, calls()[0]]);

// ---- B6 mô tả đổi, B11 quyền vào ----
r = await run(A, "voice-echo", {}, { audio: file() }, { ver: "cu" });
ok(r.s === 409 && r.j.code === "stale", "B6: mẫu cũ", r.j);
ok((await run(A, "voice-echo", {}, { audio: file() }, { head: { origin: "https://evil.example" } })).s === 403,
  "B11: trang khác");
ok((await run(null, "voice-echo", {}, { audio: file() })).s === 401, "B11: chưa đăng nhập");

// ---- 26. bấm hai lần ----
clear();
let was = S.spentToday(A.id);
const two = await Promise.all([1, 2].map(() => run(A, "voice-echo", {}, { audio: file() }, { run: "mot-lan-bam-1" })));
ok(two.every((q) => q.s === 200) && two[0].j.item.id === two[1].j.item.id && calls().length === 1
  && S.spentToday(A.id) - was === 50, "bấm đúp: một lời gọi, một lần trả tiền", [two.map((q) => q.j), calls().length]);
globalThis.__speechMore.runs.clear();
r = await run(A, "voice-echo", {}, { audio: file() }, { run: "mot-lan-bam-1" });
ok(r.j.item?.id === two[0].j.item.id && calls().length === 1, "tiến trình khác, máy chủ mở lại: vẫn là kết quả đầu",
  r.j);

// ---- B7 chuyển hướng, B9 câu trả lời lạ, B13 lỗi của hãng ----
const answer = (f) => { net.hook = (q) => (q.method === "POST" && q.url.endsWith("/v1/voice-echo") ? f() : null); };
const items = () => S.listItems(A, ["more"]).length;
let had = items();
was = S.spentToday(A.id);
answer(() => new Response(null, { status: 302, headers: { location: "https://evil.example/x" } }));
clear();
r = await run(A, "voice-echo", {}, { audio: file() });
ok(r.s === 502 && !sent.some((q) => q.url.includes("evil")), "B7: không theo chuyển hướng", [r.s, r.j]);
for (const [name, body] of Object.entries({ "HTML ghi là MP3": "<html><script>alert(1)</script></html>".padEnd(60),
  "SVG": `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>`, "trống": "",
  "ảnh thay cho tiếng": Buffer.from("\x89PNG\r\n\x1a\n0000000000", "latin1") })) {
  answer(() => new Response(body, { headers: { "content-type": "audio/mpeg" } }));
  r = await run(A, "voice-echo", {}, { audio: file() });
  ok(r.s === 502 && r.j.code === "odd", `B9: ${name}`, [r.s, r.j]);
}
answer(() => new Response("x", { headers: { "content-type": "audio/mpeg", "content-length": String(300 * 1048576) } }));
r = await run(A, "voice-echo", {}, { audio: file() });
ok(r.s === 502, "B9: quá lớn", r.j);
ok(items() === had && S.spentToday(A.id) === was, "không giữ lại gì, credit hoàn đủ",
  [items(), had, S.spentToday(A.id), was]);
const key = `sk_${"a1b2c3d4".repeat(5)}`;
answer(() => Response.json({ detail: { status: "odd", message: `Bad key ${key} for this request` } }, { status: 400 }));
r = await run(A, "voice-echo", {}, { audio: file() });
ok(r.s === 400 && !JSON.stringify(r.j).includes("a1b2c3d4"), "B13: chuỗi giống khóa không ra trang", r.j);
net.hook = null;

// ---- B8 liên kết kết quả ----
const allow = F.LINK_PREFIXES;
ok(allow.join() === "https://storage.googleapis.com/eleven-", "B8: đúng một nơi được phép tải", allow);
for (const url of ["http://127.0.0.1/x", "https://evil.example/x", "https://elevenlabs.io.evil.example/x",
  "http://storage.googleapis.com/eleven-a/x", "https://u:p@storage.googleapis.com/eleven-a",
  "https://storage.googleapis.com/eleven-/../other/x", "https://storage.googleapis.com.evil.example/eleven-",
  "https://storage.googleapis.com/eleven-/%2e%2e/other/x", "https://storage.googleapis.com\\@evil.example/eleven-a",
  "https://storage.googleapis.com/other/eleven-a", "https://storage.googleapis.com@evil.example/eleven-a",
  "HTTPS://STORAGE.GOOGLEAPIS.COM/eleven-a", "https://storage.googleapis.com:8443/eleven-a", " https://storage"]) {
  ok(M.linkIn({ outputs: { a: url } }) === "", `B8: không tải ${url}`);
}
ok(M.linkIn({ outputs: { a: `${allow[0]}a/b.mp4` } }).endsWith("b.mp4"), "B8: nơi được phép thì tải");

// ---- Khớp môi: video nằm ở liên kết, hãng giả lập, chạy trọn từ lúc gửi tới Đã tạo ----
F.setTool("lipsync", "open");
const L = user("moi"), video = () => file({ name: "phim.mp4", type: "video/mp4" });
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(400, 1)]);
const lips = tool("lipsync"), slots = lips?.controls.filter((c) => c.kind === "file") ?? [];
ok(lips?.gives === "video" && slots.length, "Khớp môi: chạy được, trả video", lips);
/** Gửi một việc rồi hỏi tới khi hãng nói xong; answerWith đóng vai nơi chứa video, link: địa chỉ hãng báo. */
const LINK = "https://storage.googleapis.com/eleven-mock/lipsync.mp4";
async function lip(answerWith, link = LINK) {
  net.hook = (q) => (/\/v1\/lipsync\/[\w-]+$/.test(q.url) && link !== LINK
    ? Response.json({ status: "completed", outputs: { synced_video: link } })
    : q.url.startsWith("https://api.elevenlabs.io/") ? null : answerWith(q));
  const files = Object.fromEntries(slots.map((c) => [c.name, /video/.test(c.accept ?? "") ? video() : file()]));
  let q = await run(L, "lipsync", {}, files);
  const job = q.j.item?.id;
  for (let i = 0; job && i < 3; i++) {
    sent.length = 0;
    q = await call(L, "GET", `more/job?id=${job}`);
    if (q.s !== 200 || q.j.item.meta.status !== "converting") break;
  }
  return { ...q, job, out: sent.filter((z) => !z.url.startsWith("https://api.elevenlabs.io/")) };
}
let y = await lip(() => new Response(mp4, { headers: { "content-type": "text/html" } }));
ok(y.s === 200 && y.j.item.meta.status === "done" && y.j.item.mime === "video/mp4" && y.j.item.url,
  "Khớp môi: xong thì video về Synchro, kiểu lấy theo nội dung", y.j);
ok(y.out.length === 1 && y.out[0].url === LINK && y.out[0].method === "GET" && !y.out[0].key && !y.out[0].body
  && y.out[0].redirect === "manual", "tải một lần bằng GET, không kèm khóa, không tự theo chuyển hướng", y.out);
ok((await call(L, "GET", "items")).j.items.some((i) => i.id === y.job && i.mime === "video/mp4"),
  "video có trong Đã tạo");
ok((await call(L, "GET", `file?id=${y.job}`)).b?.equals(mp4), "mở ra đúng video đã tải");
ok((await call(A, "GET", `file?id=${y.job}`)).s === 404, "người khác không mở được");
for (const link of ["https://storage.googleapis.com.evil.example/eleven-a/x.mp4", "https://127.0.0.1/eleven-a/x.mp4",
  "https://storage.googleapis.com/other/x.mp4", "http://storage.googleapis.com/eleven-a/x.mp4"]) {
  const spent = S.spentToday(L.id);
  y = await lip(() => new Response(mp4), link);
  ok(y.s === 200 && y.j.item.meta.status === "failed" && !y.j.item.url && !y.out.length && S.spentToday(L.id) === spent,
    `nơi giống mà không phải: không gọi tới, hoàn đủ (${link})`, [y.j, y.out]);
}
y = await lip(() => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/noi-bo" } }));
ok(y.j.item?.meta.status === "failed" && y.out.length === 1 && !y.j.item.url,
  "nơi chứa chuyển hướng: dừng ở đó, không đi theo", [y.j, y.out]);
y = await lip(() => new Response("<html>x</html>", { headers: { "content-type": "video/mp4" } }));
ok(y.j.item?.meta.status === "failed" && !y.j.item.url, "trang HTML ghi là video: không giữ", y.j);
y = await lip(() => new Response(mp4, { headers: { "content-length": String(300 * 1048576) } }));
ok(y.j.item?.meta.status === "failed" && !y.j.item.url, "quá 200 MB: không giữ", y.j);
let tries = 0;
y = await lip(() => (++tries === 1 ? new Response("", { status: 503 }) : new Response(mp4)));
ok(y.s === 502 && S.getItem(L, y.job).meta.status === "converting", "nơi chứa đang bận: việc còn đó", y.j);
r = await call(L, "GET", `more/job?id=${y.job}`);
ok(r.j.item?.meta.status === "done" && tries === 2, "hỏi lần sau: tải được", r.j);
net.hook = null;
F.setTool("lipsync", "admin");

// ---- 25. việc hỏng, hết hạn ----
for (const end of ["failed", "expired"]) {
  EL.tools.get("/v1/audio-mix").job.end = end;
  const u = user(`viec-${end}`);
  r = await run(u, "audio-mix", { text: "x" });
  ok(S.spentToday(u.id) === 3000, "chưa rõ giá: giữ trước 3.000", S.spentToday(u.id));
  id = r.j.item.id;
  await call(u, "GET", `more/job?id=${id}`); r = await call(u, "GET", `more/job?id=${id}`);
  ok(r.j.item.meta.status === "failed" && r.j.item.meta.error && S.spentToday(u.id) === 0,
    `việc ${end}: câu dễ hiểu, hoàn đủ`, [r.j.item?.meta, S.spentToday(u.id)]);
  await call(u, "GET", `more/job?id=${id}`);
  ok(S.spentToday(u.id) === 0, "không hoàn hai lần");
}
EL.tools.get("/v1/audio-mix").job.end = undefined;

// ---- B12 nhiều lần cùng lúc ----
const C = user("c");
clear();
const many = await Promise.all(Array.from({ length: 50 }, () => run(C, "audio-mix", { text: "x" })));
ok(many.filter((q) => q.s === 200).length === 1 && many.filter((q) => q.s === 409 && q.j.code === "busy").length === 49
  && S.spentToday(C.id) === 3000 && calls().length === 1, "B12: 50 lần cùng lúc, mỗi lúc chỉ một lần chạy",
  [S.spentToday(C.id), calls().length, many.find((q) => q.s !== 200)?.j]);
r = await run(C, "audio-mix", { text: "x" });
ok(r.s === 200 && S.spentToday(C.id) === 6000, "xong lần trước thì lần sau chạy được", r.j);
for (let i = 0; i < 2; i++) {
  r = await run(C, "audio-mix", { text: "x" }, {}, { run: "het-phan-hom-nay" });
  ok(r.s === 429 && r.j.code === "limit" && S.spentToday(C.id) === 6000,
    "hết phần hôm nay: bấm lại cùng mã vẫn nói đúng lý do, không báo đang chạy", [i, r.j]);
}
// Giá đo từ những lần nhỏ không được thành cửa để chạy nhiều lần lớn cùng lúc.
const E = user("e"), echo = EL.tools.get("/v1/voice-echo");
for (let i = 0; i < 3; i++) await run(E, "voice-echo", {}, { audio: file() });
echo.reply.cost = 6900;
clear();
const big = await Promise.all(Array.from({ length: 20 }, () => run(E, "voice-echo", {}, { audio: file() })));
ok(calls().length === 1 && big.filter((q) => q.s === 200).length === 1 && S.spentToday(E.id) === 7050,
  "20 lần đắt cùng lúc với giá đo rẻ: chỉ một lần tới ElevenLabs", [calls().length, S.spentToday(E.id)]);
r = await run(E, "voice-echo", {}, { audio: file() });
ok(r.s === 429 && calls().length === 1 && S.spentToday(E.id) === 7050, "đã quá mức ngày: không chạy thêm", r.j);
echo.reply.cost = 50;
// Máy chủ tắt giữa chừng: dòng giữ chỗ còn lại không khóa người dùng mãi.
const F2 = user("f");
net.hook = (q) => (q.url.endsWith("/v1/voice-echo") ? new Promise(() => {}) : null);
void run(F2, "voice-echo", {}, { audio: file() });
await new Promise((z) => { setTimeout(z, 100); });
net.hook = null;
ok((await run(F2, "voice-echo", {}, { audio: file() })).s === 409, "lần trước chưa trả lời: chờ");
later(0.2);
ok((await run(F2, "voice-echo", {}, { audio: file() })).s === 200, "quá thời gian chờ dài nhất: chạy lại được");
const D = user("d");
r = await run(D, "content-provenance-watermark", {}, { file: file() });
ok(r.s === 200 && S.spentToday(D.id) === 0, "xem thông tin mà gói không tăng: miễn phí", [r.j, S.spentToday(D.id)]);

// ---- công cụ đổi và biến mất ----
await el({ addParam: { path: "/v1/voice-echo", name: "webhook_url", schema: { type: "string", maxLength: 100 } } });
const old = tool("voice-echo").ver;
await el({ addParam: { path: "/v1/voice-echo", name: "tail", schema: { type: "boolean", default: false } } });
await readAll(F);
ok(tool("voice-echo").ver !== old && tool("voice-echo").controls.some((c) => c.name === "tail")
  && !JSON.stringify(tool("voice-echo")).includes("webhook"), "thêm ô: dấu đổi, trường nguy hiểm không hiện",
  tool("voice-echo"));
ok((await run(A, "voice-echo", {}, { audio: file() }, { ver: old })).j.code === "stale",
  "trang đang mở được bảo tải lại");
await el({ dropPath: { path: "/v1/voice-echo" } });
for (let i = 0; i < 3; i++) { await readAll(F); later(7); }
ok(!tool("voice-echo") && (await run(admin, "voice-echo", {}, { audio: file() })).s === 403,
  "hãng bỏ công cụ: không chạy nữa");
done();
