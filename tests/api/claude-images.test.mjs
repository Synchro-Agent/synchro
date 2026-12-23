// Ảnh gửi API Messages của Claude: kết quả lỗi kèm ảnh không còn làm hãng trả 400, ảnh quá cỡ được thu nhỏ ngay từ lần
// gửi đầu và các bước sau gửi lại đúng từng byte, hãng vẫn chê ảnh thì sửa và gửi lại đúng một lần. Hãng giả lập trong
// bài thử tự kiểm yêu cầu theo giới hạn thật (is_error chỉ có chữ, 3000 px khi hơn 20 ảnh), không cần dev:mock.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-claudeimg-"));
process.env.DATA_KEY = "claude-images-test";
const mods = await loadTs(["chat/tools", "llmcall", "ai/claudeimages", "usage", "modelreg", "agentcore"]);
const { "chat/tools": T, llmcall: L, "ai/claudeimages": CI, usage: US, modelreg: G, agentcore: AC } = mods;
const sharp = createRequire(path.join(process.cwd(), "package.json"))("sharp");
const pic = async (w, h, fmt = "png", background = "#c98a2b") =>
  (await sharp({ create: { width: w, height: h, channels: 3, background } })[fmt]().toBuffer()).toString("base64");
const meta = (data) => sharp(Buffer.from(data, "base64")).metadata();
const block = (data, media_type = "image/png") => ({ type: "image", source: { type: "base64", media_type, data } });
const imagesOf = (body) => body.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []))
  .flatMap((b) => (b.type === "tool_result" && Array.isArray(b.content) ? b.content : [b]))
  .filter((b) => b.type === "image");

// ---- Hãng giả lập: kiểm như thật rồi mới trả lời. refuse: lỗi thêm của từng bài.
const seen = [];
let reply = () => ({ content: [{ type: "text", text: "xong" }], stop_reason: "end_turn" });
let refuse = () => null;
async function check(body) {
  const count = imagesOf(body).length;
  for (const [i, m] of body.messages.entries()) {
    if (!Array.isArray(m.content)) continue;
    let other = false;
    for (const [k, b] of m.content.entries()) {
      const at = `messages.${i}.content.${k}`;
      if (b.type !== "tool_result") { other = true; continue; }
      if (other) return `${at}: tool_result blocks must come first`;
      if (b.is_error && Array.isArray(b.content) && b.content.some((x) => x.type !== "text")) {
        return `${at}.tool_result: all content must be type "text" if "is_error" is true`;
      }
    }
  }
  for (const b of imagesOf(body)) {
    const d = await meta(b.source.data).catch(() => null);
    if (d && count > 20 && Math.max(d.width, d.height) > 3000) {
      return "At least one of the image dimensions exceed max allowed size for many-image requests: 3000 pixels";
    }
  }
  return null;
}
const srv = http.createServer(async (q, a) => {
  const chunks = [];
  for await (const c of q) chunks.push(c);
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const message = await check(body) ?? await refuse(body);
  seen.push({ body, message });
  if (message) {
    a.writeHead(400, { "content-type": "application/json" });
    return a.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message } }));
  }
  const msg = { type: "message", role: "assistant", usage: { input_tokens: 1, output_tokens: 1 }, ...reply(body) };
  if (!body.stream) {
    a.writeHead(200, { "content-type": "application/json" });
    return a.end(JSON.stringify(msg));
  }
  a.writeHead(200, { "content-type": "text/event-stream" });
  const ev = (type, d) => a.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
  ev("message_start", { message: { ...msg, content: [], stop_reason: null } });
  msg.content.forEach((b, index) => {
    ev("content_block_start", { index, content_block: b });
    ev("content_block_stop", { index });
  });
  ev("message_delta", { delta: { stop_reason: msg.stop_reason } });
  ev("message_stop", {});
  a.end();
}).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = { kind: "anthropic", provider: "anthropic", base, key: "k", model: "claude-opus-5-6" };
const call = (messages) => L.anthropicCall(t, { max_tokens: 100, messages });
const reset = () => {
  seen.length = 0;
  refuse = () => null;
};
const failed = (p) => p.then(() => null, (e) => e);

try {
  console.log("1. Kết quả lỗi kèm ảnh: chữ ở tool_result, ảnh theo sau mọi tool_result");
  {
    reset();
    const ad = T.anthropicAdapter(t, "sys", "skills", 1000, []);
    const calls = [{ id: "tu_a", name: "browser_click", input: {} }, { id: "tu_b", name: "run_code", input: {} }];
    const [shot, more, fine] = [await pic(40, 30), await pic(50, 30), await pic(60, 30)];
    const [msg] = ad.results(calls, [
      {
        content: "Không bấm được", is_error: true, image: shot, mime: "image/png",
        more: [{ data: more, mime: "image/png" }],
      },
      { content: "ok", is_error: false, image: fine, mime: "image/png" },
    ]);
    const kinds = msg.content.map((b) => b.type).join();
    ok(kinds === "tool_result,tool_result,text,image,text,image", "tool_result đứng đầu, ảnh lỗi đứng sau", kinds);
    const [a, b, note, img] = msg.content;
    ok(a.is_error && a.content.length === 1 && a.content[0].text === "Không bấm được" && a.tool_use_id === "tu_a",
      "tool_result lỗi chỉ còn chữ", a);
    ok(/browser_click tu_a/.test(note.text) && img.source.data === shot, "ảnh có dòng nói thuộc lời gọi nào", note);
    ok(b.content[1]?.source.data === fine, "kết quả thành công giữ ảnh ở chỗ cũ", b);
    const [plain] = ad.results(calls.slice(0, 1), [{ content: "Hỏng", is_error: true }]);
    ok(plain.content[0].content === "Hỏng" && plain.content.length === 1, "lỗi không kèm ảnh: như trước", plain);
    const [blank] = ad.results(calls.slice(0, 1), [{ content: "", is_error: true, image: shot, mime: "image/png" }]);
    const said = blank.content[0].content;
    ok(typeof said === "string" && said.trim(), "lỗi không có chữ: vẫn có câu báo");
    const uses = calls.map((c) => ({ type: "tool_use", ...c }));
    const m = [{ role: "user", content: "làm đi" }, { role: "assistant", content: uses }, msg];
    const r = await ad.step(m, false);
    ok(r.text === "xong" && seen.length === 1, "hãng nhận ngay, không phải gửi lại", seen.map((s) => s.message));
  }

  console.log("2. Ảnh quá cỡ: thu nhỏ từ lần gửi đầu, các bước sau y nguyên byte, qua được mốc 20 ảnh");
  {
    reset();
    const big = block(await pic(1200, 6000)), jpg = block(await pic(4200, 2100, "jpeg"), "image/jpeg");
    const small = block(await pic(800, 600));
    const m = [{ role: "user", content: [big, jpg, small, { type: "text", text: "xem" }] }];
    await call(m);
    const first = imagesOf(seen[0].body);
    const d = await Promise.all(first.map((b) => meta(b.source.data)));
    ok(d[0].width === 515 && d[0].height === 2576 && d[1].width === 2576 && d[1].height === 1288,
      "cạnh dài còn 2576 px, giữ tỉ lệ, ngay khi chưa tới 20 ảnh", d.map((x) => [x.width, x.height]));
    ok(first[1].source.media_type === "image/jpeg" && d[1].format === "jpeg", "loại ảnh khai đúng nội dung");
    ok(first[2].source.data === small.source.data, "ảnh trong cỡ: không đổi byte nào");
    ok(m[0].content[0] === big && (await meta(big.source.data)).height === 6000, "lịch sử trong máy chủ giữ ảnh gốc");
    for (let i = 0; i < 21; i++) {
      const tool_use_id = `tu_${i}`;
      m.push({ role: "assistant", content: [{ type: "tool_use", id: tool_use_id, name: "x", input: {} }] });
      const content = [block(await pic(3400, 100 + i))];
      m.push({ role: "user", content: [{ type: "tool_result", tool_use_id, content }] });
    }
    await call(m);
    ok(seen.length === 2 && !seen[1].message, "24 ảnh, ảnh gốc 3400 px: hãng nhận ngay", seen.map((s) => s.message));
    const same = JSON.stringify(seen[1].body.messages[0]) === JSON.stringify(seen[0].body.messages[0]);
    ok(same, "phần đầu của yêu cầu giống từng byte ở bước sau");
    const again = await CI.fitClaudeImages({ messages: JSON.parse(JSON.stringify(m)) });
    const rebuilt = JSON.stringify(again.messages) === JSON.stringify(seen[1].body.messages);
    ok(rebuilt, "lượt sau dựng lại lịch sử: vẫn y nguyên");
    globalThis.__synchroClaudeImgs.hash.clear();
    const cold = await CI.fitClaudeImages({ messages: JSON.parse(JSON.stringify(m)) });
    const equal = JSON.stringify(cold.messages) === JSON.stringify(again.messages);
    ok(equal, "hết bộ nhớ tạm: tính lại ra cùng byte");
    const wide = { messages: [{ role: "user", content: [block(await pic(2560, 1440, "jpeg"), "image/jpeg")] }] };
    ok(await CI.fitClaudeImages(wide) === wide, "ảnh chụp màn hình 2560×1440: giữ cỡ để tọa độ bấm chuột còn đúng");
    const text = { messages: [{ role: "user", content: "chỉ chữ" }] };
    ok(await CI.fitClaudeImages(text) === text, "không có ảnh: không đụng vào yêu cầu");
  }

  console.log("3. chatOnce (Orchestra, Autopilot, model phụ): ảnh cũng được thu nhỏ; ảnh khai sai loại được khai lại");
  {
    reset();
    const image = { type: "image", media_type: "image/png", data: await pic(3000, 4500, "jpeg") };
    const liar = { type: "image", media_type: "image/png", data: await pic(300, 200, "jpeg") };
    const content = [image, liar, { type: "text", text: "gì đây" }];
    const out = await L.chatOnce(t, "", [{ role: "user", content }], 100);
    const [a, b] = imagesOf(seen[0].body);
    ok(out === "xong" && (await meta(a.source.data)).height === 2576, "ảnh người dùng gửi: còn 2576 px");
    ok(b.source.media_type === "image/jpeg" && b.source.data === liar.data, "JPEG khai PNG: sửa lời khai, giữ byte",
      b.source.media_type);
  }

  console.log("4. Ảnh hỏng không làm hỏng lượt");
  {
    reset();
    const whole = Buffer.from(await pic(3600, 3600, "jpeg"), "base64");
    const cut = block(whole.subarray(0, Math.floor(whole.length / 2)).toString("base64"), "image/jpeg");
    const junk = block(Buffer.from("không phải ảnh").toString("base64"));
    await call([{ role: "user", content: [cut, junk, { type: "text", text: "a" }] }]);
    const c = seen[0].body.messages[0].content;
    ok(c[0].type === "text" && /quá lớn/.test(c[0].text), "ảnh cụt quá 3000 px: ghi chú thay ảnh", c[0].type);
    ok(c[1].type === "image", "tệp lạ không đọc được cỡ: vẫn gửi, để hãng tự xét", c[1].type);
  }

  console.log("5. Hãng vẫn chê ảnh: sửa rồi gửi lại đúng một lần, các bước sau không bị chê lại");
  {
    reset();
    const junk = block(Buffer.from("ảnh hỏng thứ hai").toString("base64")), good = block(await pic(700, 500));
    const whole = Buffer.from(await pic(900, 900, "jpeg"), "base64");
    const cut = block(whole.subarray(0, 900).toString("base64"), "image/jpeg");
    refuse = (b) => {
      const k = b.messages[0].content.findIndex((x) => [junk, cut].some((y) => y.source.data === x.source?.data));
      return k < 0 ? null : `messages.0.content.${k}.image.source.base64.data: Could not process image`;
    };
    const m = [{ role: "user", content: [good, junk, cut, { type: "text", text: "xem" }] }];
    const j = await call(m);
    const c = seen[1]?.body.messages[0].content ?? [];
    ok(j.content[0].text === "xong" && seen.length === 2, "lượt chạy tiếp sau một lần gửi lại",
      seen.map((s) => s.message));
    ok(c[1]?.type === "text" && c[2]?.type === "text" && c[0]?.source?.data === good.source.data,
      "cả hai ảnh hỏng thành ghi chú, ảnh tốt giữ nguyên", c.map((x) => x.type));
    m.push({ role: "assistant", content: "ừ" }, { role: "user", content: "tiếp" });
    await call(m);
    ok(seen.length === 3 && !seen[2].message, "bước sau gửi luôn bản đã sửa, không bị từ chối lại", seen.length);
    const same = JSON.stringify(seen[2].body.messages[0]) === JSON.stringify(seen[1].body.messages[0]);
    ok(same, "và giống từng byte");
  }
  {
    reset();
    const mid = block(await pic(1900, 1000));
    refuse = async (b) => {
      const d = await meta(imagesOf(b)[0].source.data);
      return d.width > 1568 ? "image dimensions exceed max allowed size for many-image requests: 1568 pixels" : null;
    };
    await call([{ role: "user", content: [mid] }]);
    ok(seen.length === 2 && !seen[1].message, "hãng hạ mốc kích thước: thu nhỏ thêm rồi gửi lại",
      seen.map((s) => s.message));
  }
  {
    reset();
    const [one, two] = [block(await pic(4000, 3000)), block(await pic(3500, 2000))];
    refuse = async (b) => {
      for (const [i, x] of imagesOf(b).entries()) {
        const d = await meta(x.source.data);
        if (Math.max(d.width, d.height) > 1568) {
          return `messages.0.content.${i}.image.source.base64.data: `
            + "image dimensions exceed max allowed size: 1568 pixels";
        }
      }
      return null;
    };
    await call([{ role: "user", content: [one, two] }]);
    const d = await Promise.all(imagesOf(seen[1].body).map((x) => meta(x.source.data)));
    ok(seen.length === 2 && d.map((x) => x.width).join() === "1500,1500",
      "ảnh bị nêu tên đã thu nhỏ một lần: thu nhỏ thêm, không bị coi là hỏng", d.map((x) => x.width));
  }
  {
    reset();
    const odd = await pic(4100, 3000);
    refuse = () => (seen.length ? null : "messages.0.content.0.image.source.base64.data: Could not process image");
    const m = [{ role: "user", content: [block(odd)] }];
    await call(m);
    await call([...m, { role: "assistant", content: "ừ" }, { role: "user", content: "tiếp" }]);
    ok(seen.length === 3 && seen[1].body.messages[0].content[0].type === "text"
      && seen[2].body.messages[0].content[0].type === "text", "ảnh vẫn bị chê sau khi mã hóa lại: ghi chú cả lượt");
    seen.length = 0;
    refuse = () => null;
    await call([{ role: "user", content: [block(odd)] }]);
    ok(imagesOf(seen[0].body).length === 1, "lượt khác có cùng ảnh đó: vẫn gửi ảnh, không gửi ghi chú");
  }
  {
    reset();
    const id = "tu_old";
    const content = [{ type: "text", text: "lỗi" }, block(await pic(9, 9))];
    const old = [
      { role: "user", content: "a" },
      { role: "assistant", content: [{ type: "tool_use", id, name: "x", input: {} }] },
      { role: "user", content: [
        { type: "tool_result", tool_use_id: id, is_error: true, content }, { type: "text", text: "nhắn thêm" }] },
    ];
    await call(old);
    const kinds = seen[1]?.body.messages[2].content.map((b) => b.type).join();
    ok(seen.length === 2 && kinds === "tool_result,text,image,text",
      "lịch sử còn ảnh trong kết quả lỗi: chuyển ra rồi gửi lại", kinds);
  }
  {
    reset();
    refuse = () => "messages.0.content.0.image.source.base64.data: Could not process image";
    const e = await failed(call([{ role: "user", content: [block(await pic(64, 64))] }]));
    ok(e?.status === 400 && seen.length === 2, "vẫn bị từ chối: báo lỗi sau một lần gửi lại, không lặp", seen.length);
    reset();
    refuse = () => "max_tokens: 100 > 50, which is the maximum allowed number of output tokens";
    const e2 = await failed(call([{ role: "user", content: [block(await pic(65, 64))] }]));
    ok(e2?.status === 400 && seen.length === 1, "lỗi không phải về ảnh: không gửi lại", seen.length);
  }
  {
    reset();
    refuse = (b) => (imagesOf(b).length > 100
      ? "too many images: 120 images, maximum of 100 images per request" : null);
    const many = [];
    for (let i = 0; i < 120; i++) many.push(block(await pic(10 + i, 8)));
    await call([{ role: "user", content: many }]);
    const c = seen[1]?.body.messages[0].content ?? [];
    ok(seen.length === 2 && !seen[1].message && c[0].type === "text" && c[119].type === "image",
      "quá nhiều ảnh: giữ các ảnh mới nhất");
    seen.length = 0;
    await call([{ role: "user", content: [block(many[0].source.data)] }]);
    ok(imagesOf(seen[0].body).length === 1, "đoạn chat khác có cùng ảnh đó: vẫn gửi ảnh");
  }
  {
    reset();
    // Sửa ảnh làm lịch sử khác đi: hãng có thể báo tiếp chữ ký suy nghĩ không khớp, lượt vẫn phải qua.
    refuse = (b) => (imagesOf(b).some((x) => x.source.data === bad.source.data)
      ? "messages.0.content.0.image.source.base64.data: Could not process image"
      : b.thinking?.block_binding ? null : "The block is bound to a different conversation");
    const bad = block(Buffer.from("ảnh hỏng thứ ba").toString("base64"));
    const think = { type: "thinking", thinking: "", signature: "s" };
    const m = [{ role: "user", content: [bad] }, { role: "assistant", content: [think, { type: "text", text: "b" }] },
      { role: "user", content: "c" }];
    const j = await call(m);
    ok(j.content[0].text === "xong" && seen.length === 3, "sửa ảnh rồi tới chữ ký suy nghĩ: mỗi thứ một lần",
      seen.length);
  }

  console.log("6. Model đời 5.6 / 5.2: tham số như đời trước, có giá");
  {
    const caps = { vision: true, thinking: "adaptive", effort: ["low", "medium", "high", "xhigh", "max"] };
    const ids = ["claude-opus-5-5", "claude-opus-5-6", "claude-sonnet-5-6", "claude-fable-5-2"];
    G.syncListed("anthropic", "anthropic", ids.map((id) => ({ id, name: id, maxOut: 128000, caps })));
    G.syncListed("anthropic", "anthropic", [...ids, "claude-opus-5-7"].map((id) =>
      ({ id, name: id, ...(id === "claude-opus-5-7" ? {} : { maxOut: 128000, caps }) })));
    for (const model of [...ids, "claude-opus-5-7"]) {
      const p = L.effortParams({ kind: "anthropic", provider: "anthropic", model }, "extra");
      const cap = L.toolOutCap({ ...t, model }, 1000);
      ok(p.thinking?.type === "adaptive" && p.output_config?.effort === "xhigh" && cap === 64000,
        `${model}: suy nghĩ thích ứng, mức xhigh, trần đầu ra 64000`, { p, cap });
    }
    const want = {
      "anthropic/claude-fable-5-2": [8, 40, 0.2], "anthropic/claude-fable-5-1": [10, 50, 0.25],
      "anthropic/claude-opus-5-6": [4, 20, 0.2], "anthropic/claude-sonnet-5-6": [2, 10, 0.1],
      "anthropic/claude-haiku-5-5": [0.1, 0.5, 0.01], "google/gemini-helium": [1.5, 7.5, 0.075],
      "google/gemini-4-hydrogen": [1.5, 7.5, 0.075], "google/gemini-4-carbon": [4, 20, 0.2],
      "google/gemini-4-neon": [3, 15, 0.15],
      // Bản nhỏ chưa có trong bảng: theo bản gần nhất cùng dòng, không rơi về giá chung.
      "anthropic/claude-opus-5-7": [4, 20, 0.2], "anthropic/claude-sonnet-5-8": [2, 10, 0.1],
      "anthropic/claude-fable-5-3": [8, 40, 0.2], "openai/gpt-6.2-astra": [10, 50, 1],
      "openai/gpt-6.3-astra": [10, 50, 1], "openai/gpt-6.2-sol": [2, 10, 0.2], "openai/gpt-6.3-sol": [2, 10, 0.2],
    };
    for (const [k, v] of Object.entries(want)) {
      const p = US.priceOf(k);
      ok(v.join() === [p.in, p.out, p.cache].join(), `${k}: ${v.join(" / ")}`, p);
    }
    const src = (k) => US.priceOf(`anthropic/${k}`).src;
    ok(src("claude-opus-5-6") === "official" && src("claude-opus-5-7") === "estimate",
      "bản chưa biết giá được ghi là ước tính");
    // Giá theo độ dài prompt: cả yêu cầu theo một bậc, prompt gồm cả phần đọc và ghi cache.
    const cost = (k, input, cacheRead = 0, cacheWrite = 0, output = 1000) =>
      US.costOf({ input, output, cacheRead, cacheWrite }, US.priceOf(k)) * 1e6;
    const near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, b);
    const H55 = "anthropic/claude-haiku-5-5", G47 = "xai/grok-4.7", G45 = "xai/grok-4.5", G43 = "xai/grok-4.3";
    ok(near(cost(H55, 100_000), 100_000 * 0.1 + 500), "Haiku 5.5, đúng 100.000 token: giá thường", cost(H55, 100_000));
    ok(near(cost(H55, 100_001), 100_001 * 0.5 + 2500), "Haiku 5.5, 100.001 token: cả yêu cầu theo giá cao",
      cost(H55, 100_001));
    ok(near(cost(H55, 20_000, 90_000), 20_000 * 0.5 + 90_000 * 0.05 + 2500), "prompt dài phần lớn đọc từ cache",
      cost(H55, 20_000, 90_000));
    ok(near(cost(H55, 1000, 0, 100_000), 500 + 100_000 * 0.625 + 2500), "prompt dài ghi vào cache",
      cost(H55, 1000, 0, 100_000));
    ok(near(cost(H55, 1000, 0, 0, 120_000), 100 + 60_000), "đầu ra dài không đổi bậc giá");
    ok(near(cost(G47, 199_999), 199_999 * 2 + 6000) && near(cost(G47, 200_000), 200_000 * 4 + 12_000),
      "Grok 4.7: gấp đôi từ đúng 200.000 token");
    ok(near(cost(G45, 0, 200_000), 200_000 * 0.6 + 12_000) && near(cost(G43, 200_000), 200_000 * 2.5 + 5000),
      "Grok 4.5, 4.3: mỗi bản một giá cache");
    ok(near(cost("anthropic/claude-opus-5-6", 900_000), 900_000 * 4 + 20_000), "Opus 5.6: một giá cho mọi độ dài");
    ok(near(cost("anthropic/claude-haiku-5-6", 150_000), 150_000 * 0.5 + 2500)
      && src("claude-haiku-5-6") === "estimate",
      "Haiku kế tiếp chưa biết giá: ước tính theo cả hai bậc của Haiku 5.5", US.priceOf("anthropic/claude-haiku-5-6"));
    US.setConfig({ prices: { [H55]: { in: 0.2, out: 1, cache: 0.02 } } });
    ok(near(cost(H55, 150_000), 150_000 * 0.2 + 1000) && !US.priceOf(H55).long, "giá quản trị viên tự đặt: một bậc");
    US.setConfig({ prices: { [H55]: null } });
    // Hai yêu cầu 60.000 token là hai yêu cầu ngắn, không cộng dồn thành một yêu cầu dài.
    const taps = [];
    US.usageScope.run({ uid: "gia-bac", feature: "chat", tap: (_n, usd) => taps.push(usd * 1e6) }, () => {
      US.recordUsage(H55, { input_tokens: 60_000, output_tokens: 0, cache_read_input_tokens: 0 });
      US.recordUsage(H55, { input_tokens: 60_000, output_tokens: 0, cache_read_input_tokens: 0 });
      US.recordUsage(H55, { input_tokens: 10_000, output_tokens: 0, cache_read_input_tokens: 100_000 });
    });
    ok(taps.length === 3 && near(taps[0], 6000) && near(taps[1], 6000) && near(taps[2], 10_000),
      "ghi mức dùng: mỗi yêu cầu tính bậc riêng", taps);
  }

  console.log("7. Synchro Code: cùng đường gọi Claude với khung chat");
  {
    reset();
    const caps = { vision: true, thinking: "adaptive", effort: ["low", "medium", "high"] };
    G.syncListed("anthropic", "anthropic", [{ id: "claude-opus-5-6", name: "o", maxOut: 128000, caps }]);
    const mk = (model) => AC.anthropicAgent({
      key: "k", base, model, system: "s", maxTokens: 8000, effort: "max", signal: new AbortController().signal,
      tools: [{ name: "bash" }, { name: "browser_screenshot" }],
    });
    const agent = mk("claude-opus-5-6"), msgs = [{ role: "user", content: "mở trang" }], shots = [];
    for (let i = 0; i < 4; i++) {
      const c = [{ id: `s${i}`, name: "browser_click", input: {} }];
      msgs.push({ role: "assistant", content: [{ type: "tool_use", ...c[0] }] });
      shots.push(await pic(3200, 200 + i, "jpeg"));
      msgs.push(...agent.results(c, [{ content: "hỏng", summary: "", is_error: i % 2 === 0, image: shots[i] }]));
    }
    const before = JSON.stringify(msgs);
    const r = await agent.step(msgs, false);
    const b = seen[0].body, w = await Promise.all(imagesOf(b).map((x) => meta(x.source.data)));
    ok(r.text === "xong" && seen.length === 1 && w.length === 4 && w.every((x) => x.width === 2576),
      "ảnh quá cỡ và ảnh của kết quả lỗi: hãng nhận ngay", { why: seen[0].message, w: w.map((x) => x.width) });
    ok(b.thinking?.type === "adaptive" && b.output_config?.effort === "high",
      "suy nghĩ thích ứng, nỗ lực hạ xuống mức model nhận", [b.thinking, b.output_config]);
    const ed = b.context_management?.edits?.[0];
    ok(JSON.stringify(msgs) === before && ed?.exclude_tools?.join() === "bash",
      "hãng tự lược ảnh cũ, lịch sử không bị sửa, kết quả lệnh không bị lược", ed);
    await mk("glm-9").step(msgs, false);
    const kept = msgs.flatMap((m) => (Array.isArray(m.content) ? m.content : []))
      .flatMap((x) => (Array.isArray(x.content) ? x.content : [x])).filter((x) => x.type === "image");
    ok(!seen[1].body.context_management && kept.map((x) => x.source.data).join() === shots.slice(2).join(),
      "hãng khác cùng định dạng: chỉ giữ hai ảnh mới nhất, kể cả ảnh của kết quả lỗi", kept.length);
    refuse = () => "max_tokens: too large";
    const e = await failed(mk("claude-opus-5-6").step([{ role: "user", content: "a" }], false));
    ok(e instanceof AC.ModelError && e.status === 400, "lỗi của hãng giữ mã lỗi cho nơi gọi", e?.message);

    // Câu trả lời chạm giới hạn đầu ra khi đang viết tham số: lời gọi dở dang không được chạy (từng ghi rỗng cả tệp).
    refuse = () => null;
    const call = (id, input) => ({ type: "tool_use", id, name: "write_file", input });
    let n = 0;
    reply = () => (n++ ? { content: [{ type: "text", text: "xong" }], stop_reason: "end_turn" }
      : { content: [call("c1", { path: "a.ts" }), call("c2", { path: "b.ts" })], stop_reason: "max_tokens" });
    seen.length = 0;
    const events = [], ran = [];
    await AC.runAgent({ adapter: mk("claude-opus-5-6"), messages: [{ role: "user", content: "viết tệp" }], u: "u", d: "d",
      skills: [], scripts: false, emit: (x) => events.push(x), signal: AbortSignal.timeout(20_000),
      gate: { check: async (name, input) => { ran.push(input.path); return null; }, seen: () => {} } });
    const back = seen[1].body.messages.at(-1).content;
    ok(!ran.includes("b.ts") && back[1].tool_use_id === "c2" && back[1].is_error
      && /bị cắt giữa chừng/.test(JSON.stringify(back[1])), "lời gọi bị cắt không chạy, model được nhắc chia nhỏ", back);
    ok(back[0].tool_use_id === "c1" && back[0].is_error, "ghi tệp thiếu nội dung: báo lỗi, không ghi rỗng", back[0]);
  }
} catch (e) {
  fail++;
  console.log("  ✗", e.stack ?? e.message);
} finally { srv.close(); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
