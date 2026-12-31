// Người dùng gọi công cụ Speech trong lúc ElevenLabs đổi: model bị bỏ, giọng bị xóa, thông số mới, gói đổi. Route thật,
// ElevenLabs giả lập. Không lần nào được là ngõ cụt, và mỗi lần chỉ trả tiền một lần.
import { EL, checker, form, later, net, readAll, sent, start } from "../lib/elevenapi.mjs";

const { ok, done } = checker("speech-follow-route");
const { S, F, V, user, call, el, "fileproc/transcribe": T } = await start("follow-route", ["fileproc/transcribe"]);
await el({ tier: "pro" });
const admin = user("admin"), A = user("a"), B = user("b");
S.setSpeechBudget({ user: 1_000_000, global: 10_000_000 });
const wav = () => new File([Buffer.concat([Buffer.from("RIFF\x24\0\0\0WAVEfmt "), Buffer.alloc(100)])], "a.wav",
  { type: "audio/wav" });
const RACHEL = "21m00Tcm4TlvDq8ikWAM", posts = (re) => sent.filter((x) => x.method === "POST" && re.test(x.url));
const bodyOf = (x) => (typeof x.body === "string" ? JSON.parse(x.body) : Object.fromEntries(x.body));
const clear = () => { sent.length = 0; };

// ---- danh mục qua route ----
let r = await call(A, "GET", "plan");
ok(r.s === 200 && typeof r.j.rev === "number" && r.j.tts.some((m) => m.id === "eleven_v4") && r.j.formats.length > 3,
  "plan có rev, model và định dạng từ danh mục", r.j);
await readAll(F);
r = await call(A, "GET", "catalog?lang=vi");
const tag = r.h.get("etag");
ok(r.s === 200 && tag && r.j.tools.tts.models.length > 3 && !r.j.more.length,
  "catalog của thành viên không có công cụ thử", r.j.more);
ok((await call(A, "GET", "catalog?lang=vi", null, { "if-none-match": tag })).s === 304, "không đổi thì 304");
ok((await call(admin, "GET", "catalog?lang=vi", null, { "if-none-match": tag })).j?.more
  .map((x) => x.id).sort().join() === "content-provenance-watermark,lipsync",
  "ETag theo vai: quản trị viên nhận bản của mình");

// ---- 18. không đụng ô nào thì yêu cầu y như trước ----
const plain = { text: "Xin chào", voice: RACHEL, voiceName: "Rachel", settings: {} };
clear();
r = await call(A, "POST", "tts", { ...plain, model: "eleven_multilingual_v2" });
let x = posts(/text-to-speech/)[0];
ok(r.s === 200 && !r.j.swaps && x.url.endsWith(`/v1/text-to-speech/${RACHEL}/with-timestamps?output_format=mp3_44100_128`),
  "đọc: địa chỉ như cũ", [r.j, x?.url]);
ok(JSON.stringify(Object.keys(bodyOf(x))) === JSON.stringify(["text", "model_id", "voice_settings",
  "apply_text_normalization"]), "đọc: đúng các trường cũ", bodyOf(x));
ok(r.j.item.meta.set.model === "eleven_multilingual_v2" && r.j.item.meta.set.format === "mp3_44100_128"
  && !r.j.item.meta.set.extra, "sản phẩm nhớ cài đặt để mở lại", r.j.item.meta.set);
const golden = {
  sfx: [{ text: "mưa rơi" }, /sound-generation/, ["text", "loop", "prompt_influence", "model_id"]],
  music: [{ prompt: "nhạc vui", seconds: 10 }, /v1\/music\?/, ["prompt", "force_instrumental", "model_id",
    "music_length_ms"]],
  design: [{ desc: "giọng nữ trẻ, ấm và chậm rãi", guidance: 5 }, /design/,
    ["voice_description", "model_id", "auto_generate_text", "guidance_scale", "should_enhance"]],
  dialogue: [{ lines: [{ text: "Chào", voice: RACHEL }] }, /text-to-dialogue/, ["inputs", "model_id"]],
};
for (const [op, [b, re, keys]] of Object.entries(golden)) {
  clear();
  r = await call(A, "POST", op, b);
  ok(r.s === 200 && JSON.stringify(Object.keys(bodyOf(posts(re)[0]))) === JSON.stringify(keys),
    `${op}: đúng các trường cũ`, [r.s, r.j?.error, posts(re)[0] && bodyOf(posts(re)[0])]);
}
clear();
r = await call(A, "POST", "changer", form({ file: wav(), voice: RACHEL }));
ok(r.s === 200 && JSON.stringify(Object.keys(bodyOf(posts(/voice-changer/)[0]))) === JSON.stringify(["audio",
  "model_id", "voice_settings", "remove_background_noise"]), "đổi giọng: đúng các trường cũ",
  [r.j, posts(/./).map((p) => p.url)]);

// ---- khoảng riêng của một model, hãng chỉ nêu bằng câu chữ ----
for (const [model, guidance, sent] of [["eleven_ttv_v4", 0, 2.5], ["eleven_ttv_v4", 10, 7.5],
  ["eleven_ttv_v3", 10, 10]]) {
  clear();
  r = await call(A, "POST", "design", { desc: "giọng nữ trẻ, ấm và chậm rãi", model, guidance });
  ok(r.s === 200 && !r.j.swaps && bodyOf(posts(/design/)[0]).guidance_scale === sent,
    `tạo giọng ${model}: mức bám ${guidance} gửi thành ${sent}`, [r.s, r.j?.error, posts(/design/).map(bodyOf)]);
}

// ---- 6, 19. model bị từ chối giữa chừng ----
await el({ refuse: [{ model: "eleven_v4" }] });
clear();
const before = S.spentToday(A.id);
r = await call(A, "POST", "tts", { ...plain, model: "eleven_v4" });
ok(r.s === 200 && r.j.swaps?.length === 1 && r.j.swaps[0].kind === "model" && r.j.swaps[0].from === "Eleven v4"
  && r.j.swaps[0].toId === r.j.item.meta.model,
  "model bị từ chối: model khác đọc thay, một dòng", r.j);
// Đường có mốc, đường thường của cùng model (có thể chỉ thiếu mốc), rồi model thay.
ok(posts(/text-to-speech/).length === 3 && S.spentToday(A.id) - before === r.j.item.meta.cost,
  "đổi model đúng một lần, trả tiền một lần", [posts(/text-to-speech/).length, S.spentToday(A.id) - before,
  r.j.item?.meta.cost]);
clear();
r = await call(B, "POST", "tts", { ...plain, model: "eleven_v4" });
ok(r.s === 200 && posts(/text-to-speech/).length === 1 && r.j.swaps?.length === 1,
  "người sau không phải thử lại model đó", posts(/text-to-speech/).length);
ok((await S.plan({ fresh: true })).features.tts, "tính năng đọc vẫn mở");
await el({ refuse: null });
later(25);
r = await call(A, "POST", "tts", { ...plain, model: "eleven_v4" });
ok(r.s === 200 && !r.j.swaps && r.j.item.meta.model === "eleven_v4", "hôm sau dùng lại được", r.j.swaps);

// ---- định dạng bị từ chối ----
await el({ refuse: [{ format: "wav_44100" }] });
r = await call(A, "POST", "tts", { ...plain, model: "eleven_v4", format: "wav_44100" });
ok(r.s === 200 && r.j.swaps?.[0].kind === "format" && /^wav_/.test(r.j.item.meta.format)
  && r.j.item.meta.format !== "wav_44100", "WAV 44,1 bị từ chối: WAV khác, một dòng",
  [r.j.swaps, r.j.item?.meta.format]);
ok(F.catalog().tools.dialogue.formats.some((f) => f.id === "wav_44100"), "công cụ khác vẫn có định dạng đó",
  F.catalog().tools.dialogue.formats);
r = await call(A, "POST", "tts", { ...plain, format: "../x" });
ok(r.s === 200 && r.j.item.meta.format === "mp3_44100_128", "định dạng rác: MP3 thường", r.j.item?.meta.format);
await el({ refuse: null });

// ---- 17, 20. thông số mới ----
await el({ addParam: { path: "/v1/text-to-speech/{voice_id}", name: "warmth",
  schema: { type: "number", minimum: 0, maximum: 1, default: 0.5, description: "How warm it sounds." } } });
await el({ addParam: { path: "/v1/text-to-speech/{voice_id}", name: "take", query: true,
  schema: { type: "integer", minimum: 1, maximum: 5, description: "Take number. Only supported by `eleven_v4`." } } });
await readAll(F);
const extra = F.catalog().tools.tts.extras;
ok(extra.some((c) => c.name === "warmth") && extra.find((c) => c.name === "take")?.models?.[0] === "eleven_v4",
  "thông số mới thành ô, ô riêng của một model", extra);
clear();
r = await call(A, "POST", "tts", { ...plain, model: "eleven_v4", extra: { warmth: 0.8, take: 3, la: 1 } });
x = posts(/text-to-speech/)[0];
ok(r.s === 200 && bodyOf(x).warmth === 0.8 && /take=3/.test(x.url) && !("la" in bodyOf(x)) && !("take" in bodyOf(x)),
  "gửi đúng chỗ, tên lạ bị bỏ", [x.url, bodyOf(x)]);
ok(r.j.item.meta.set.extra.warmth === 0.8, "sản phẩm nhớ thông số");
clear();
await call(A, "POST", "tts", { ...plain, model: "eleven_v3", extra: { warmth: 0.5, take: 3 } });
x = posts(/text-to-speech/)[0];
ok(!("warmth" in bodyOf(x)) && !/take/.test(x.url), "bằng mặc định thì không gửi; ô của model khác thì bỏ",
  [x.url, bodyOf(x)]);
clear();
r = await call(A, "POST", "tts", { ...plain, extra: { warmth: 9 } });
ok(r.s === 400 && r.j.code === "input" && r.j.field === "warmth" && !posts(/./).length,
  "ngoài khoảng: lỗi đúng ô, không gọi ElevenLabs", r.j);
await el({ refuse: [{ field: "warmth" }] });
clear();
r = await call(A, "POST", "tts", { ...plain, model: "eleven_v4", extra: { warmth: 0.9 } });
ok(r.s === 200 && r.j.swaps?.[0].kind === "param" && posts(/text-to-speech/).length === 2
  && !("warmth" in bodyOf(posts(/text-to-speech/)[1])), "thông số bị từ chối: gửi lại không có nó", r.j.swaps);
ok((await S.plan()).features.tts, "tính năng không bị khóa");
await el({ refuse: null });

// ---- 13, 14, 16. giọng ----
await el({ addVoice: { id: "gionglinhmoi01", name: "Linh", gender: "female", lang: "vi" } });
await el({ addVoice: { id: "gionghoamoi002", name: "Hoa", gender: "female", lang: "vi" } });
r = await call(A, "GET", "voices?fresh=1");
ok(r.j.voices.find((v) => v.id === "gionglinhmoi01")?.isNew && !r.j.voices.find((v) => v.id === RACHEL).isNew,
  "giọng mới hiện ngay, có dấu mới", r.j.voices.slice(0, 3));
await el({ renameVoice: { id: "gionghoamoi002", name: "Hoa Mai" } });
await el({ endVoice: { id: "gionghoamoi002", at: Math.floor(Date.now() / 1000) + 86400 * 20 } });
r = await call(A, "GET", "voices?fresh=1");
const hoa = r.j.voices.find((v) => v.id === "gionghoamoi002");
ok(hoa?.name === "Hoa Mai" && /^\d{4}-\d\d-\d\d$/.test(hoa.endsOn ?? ""), "đổi tên thì theo, sắp ngừng thì có ngày",
  hoa);
await el({ dropVoice: { id: "gionglinhmoi01" } });
const say = { text: "Xin chào các bạn", voice: "gionglinhmoi01", voiceName: "Linh", settings: {} };
clear();
r = await call(A, "POST", "tts", say);
ok(r.s === 200 && r.j.swaps?.[0].kind === "voice" && r.j.swaps[0].toId === "gionghoamoi002"
  && r.j.item.meta.voiceName === "Hoa Mai", "giọng bị xóa: giọng cùng tiếng Việt, cùng giới tính", r.j.swaps);
later(1);
for (const [op, b] of [["dialogue", { lines: [{ text: "Chào", voice: "gionglinhmoi01", name: "Linh" },
  { text: "Ừ", voice: RACHEL }] }], ["changer", form({ file: wav(), voice: "gionglinhmoi01" })],
  ["agent/session", { voice: "gionglinhmoi01", prompt: "x" }]]) {
  r = await call(A, "POST", op, b);
  ok(r.s === 200 && r.j.swaps?.[0]?.kind === "voice", `${op}: giọng bị xóa vẫn có tiếng`, r.j);
}
r = await call(A, "POST", "speak", { text: "Xin chào", voice: "gionglinhmoi01" });
ok(r.s === 200 && r.b.length > 100 && JSON.parse(decodeURIComponent(r.h.get("x-speech-swap")))[0].kind === "voice",
  "nút đọc to: có tiếng, tên giọng thay nằm ở header");
// Giọng mất đúng lúc đang gọi: danh sách còn, ElevenLabs trả 404.
net.hook = (q) => (q.method === "POST" && q.url.includes(`/text-to-speech/gionghoamoi002`)
  ? Response.json({ detail: { status: "voice_not_found",
  message: "A voice with the voice_id gionghoamoi002 was not found." } }, { status: 404 }) : null);
r = await call(A, "POST", "tts", { ...say, voice: "gionghoamoi002" });
ok(r.s === 200 && r.j.swaps?.[0].kind === "voice" && r.j.item.meta.voice !== "gionghoamoi002",
  "404 giữa lời gọi: đổi giọng, gọi lại một lần", r.j);
net.hook = null;
// ---- mốc từng từ và bản nghe thử ----
r = await call(A, "POST", "tts", { ...say, text: "[laughs] Chào bà Tư", voice: RACHEL });
ok(r.s === 200 && r.j.item.meta.words?.map(([a, b]) => r.j.item.meta.text.slice(a, b)).join("|") === "Chào|bà|Tư",
  "bản đọc mang mốc từng từ, bỏ thẻ cảm xúc", r.j.item?.meta.words);
const said = r.j.item, seen = (await call(A, "GET", "items?kinds=tts")).j.items.find((i) => i.id === said.id);
ok(seen.meta.timed && !seen.meta.words && (await call(A, "GET", `items?id=${said.id}`)).j.data.words.length === 3,
  "danh sách không mang mốc từ, mở một bản thì có", seen.meta);
net.hook = (q) => (q.url.includes("/with-timestamps")
  ? Response.json({ detail: { status: "not_found", message: "Not Found" } }, { status: 404 }) : null);
clear();
r = await call(A, "POST", "tts", { ...say, voice: RACHEL });
ok(r.s === 200 && !r.j.item.meta.words && !r.j.swaps && posts(/text-to-speech/).length === 2,
  "không có mốc: vẫn đọc được, không báo gì", [r.j, posts(/text-to-speech/).length]);
clear();
await call(A, "POST", "tts", { ...say, voice: RACHEL });
ok(posts(/text-to-speech/).length === 1, "lần sau không hỏi mốc nữa", posts(/text-to-speech/).length);
net.hook = null;
net.hook = (q) => (q.url.includes("/_preview/")
  ? new Response(new Uint8Array(9), { headers: { "content-type": "audio/wav" } })
  : null);
r = await call(A, "GET", `preview?voice=${RACHEL}`);
ok(r.s === 200 && sent.some((q) => q.url.includes(`/_preview/${RACHEL}`)), "bản nghe thử qua máy chủ", r.s);
net.hook = (q) => (q.url.includes("/_preview/")
  ? new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } })
  : null);
clear();
r = await call(A, "GET", `preview?voice=${RACHEL}`);
ok(r.s === 502 && !sent.some((q) => q.url.includes("169.254")), "bản nghe thử không theo chuyển hướng", r.s);
net.hook = null;
ok((await call(A, "GET", "preview?voice=https%3A%2F%2Fexample.com%2Fa.mp3")).s === 404,
  "không nhận địa chỉ từ người gọi");
// Mất mạng lúc hỏi giọng: không phải là mất giọng.
later(1);
net.hook = (q) => { if (/\/v2\/voices|\/v1\/voices\//.test(q.url)) throw new TypeError("fetch failed"); return null; };
clear();
r = await call(A, "POST", "tts", { ...say, voice: "giongkhongbiet1" });
ok(posts(/text-to-speech\/giongkhongbiet1/).length === 1, "không hỏi được: dùng nguyên giọng đã chọn",
  [r.j, posts(/./).map((p) => p.url)]);
net.hook = null;
later(1);

// ---- 15. dán mã giọng ----
await el({ addVoice: { id: "giongriengcuaB", name: "Của B", category: "cloned" } });
S.setVoiceOwner("giongriengcuaB", B.id);
const paste = async (u, id) => { const q = await call(u, "GET", `voices?id=${encodeURIComponent(id)}`);
  return [q.s, q.j.voice?.id ?? q.j.code, q.j.error]; };
ok((await paste(A, "gionghoamoi002"))[1] === "gionghoamoi002", "mã đúng: thấy giọng");
later(1);
ok((await paste(B, "giongriengcuaB"))[1] === "giongriengcuaB", "chủ thấy giọng của mình");
const lost = await paste(A, "khongcogiongnay"), hidden = await paste(A, "giongriengcuaB");
ok(lost[0] === 404 && JSON.stringify(lost) === JSON.stringify(hidden),
  "giọng riêng của người khác trả đúng như không có", [lost, hidden]);
ok((await paste(A, "../user"))[0] === 404, "mã lạ không thành đường dẫn");
clear();
r = await call(A, "POST", "tts", { ...say, voice: "giongriengcuaB" });
ok(r.s === 403 && !posts(/text-to-speech/).length, "không đọc được bằng giọng riêng của người khác", r.j);
await el({ addVoice: { id: "giongthuvien01", name: "Thư viện", lib: true } });
await el({ tier: "free" });
await S.plan({ fresh: true });
await V.voices({ fresh: true });
const free = await paste(A, "giongthuvien01");
ok(free[0] === 403 && free[1] === "plan", "gói Free: nói rõ cần gói nào", free);
r = await call(A, "POST", "tts", { ...say, voice: "giongthuvien01" });
ok(r.s === 200 && r.j.swaps?.[0].why === "plan", "gói Free: giọng Thư viện được thay kèm lý do", r.j);

// ---- 21. gói đổi ----
ok((await call(A, "GET", "plan?fresh=1")).j.formats.every((f) => !["wav_44100", "mp3_44100_192"].includes(f.id)),
  "Free: không có định dạng của gói cao", F.catalog().tools.tts.formats);
const rev = F.followRev();
await el({ tier: "creator" });
r = await call(A, "GET", "plan?fresh=1");
ok(r.j.tier === "creator" && r.j.formats.some((f) => f.id === "mp3_44100_192") && r.j.rev > rev,
  "lên Creator: mở ngay trong một lượt đọc", [r.j.formats, r.j.rev, rev]);

// ---- 11. /v1/models hỏng một lần ----
await el({ source: { models: "down" } });
r = await call(A, "GET", "plan?fresh=1");
ok(r.j.tts.length > 3 && r.j.sts.length > 0, "danh sách model hỏng một lần: model vẫn còn", r.j.tts.length);
await el({ source: { models: null } });

// ---- 9. model đã bỏ ----
await el({ addModel: { id: "scribe_v4", name: "Scribe v4", tool: "stt" } });
await el({ dropModel: { id: "music_v1" } });
await readAll(F);
r = await call(A, "POST", "stt", form({ file: wav(), model: "scribe_v4" }));
ok(r.s === 200 && r.j.item.meta.model === "scribe_v4", "model chép lời mới dùng được ngay",
  r.j.error ?? r.j.item?.meta);
r = await call(A, "POST", "stt", form({ file: wav(), model: "scribe_v2_turbo",
  keyterms: JSON.stringify(Array.from({ length: 150 }, (_, i) => `từ ${i}`)) }));
ok(r.s === 200 && r.j.swaps?.[0].kind === "model" && r.j.item.meta.model === r.j.swaps[0].toId,
  "model đã bỏ trong bản nháp cũ: model kế, một dòng", r.j.swaps);
r = await call(A, "POST", "music", { prompt: "nhạc vui", seconds: 10, model: "music_v1" });
ok(r.s === 200 && r.j.item.meta.model !== "music_v1", "nhạc: model đã bỏ được thay", r.j);

// ---- chép trực tiếp, trò chuyện, tệp đính kèm ----
r = await call(A, "POST", "live/token", { lang: "vi" });
ok(r.j.token && r.j.model && r.j.params.commit_strategy === "vad" && r.j.params.language_code === "vi",
  "chép trực tiếp: máy chủ đưa model và tham số", r.j);
r = await call(A, "POST", "live/token", {});
ok(r.j.params.include_timestamps === "true" && !r.j.params.language_code, "không chọn ngôn ngữ: tự nhận", r.j.params);
r = await call(A, "POST", "agent/session", { model: "eleven_realtime_v0", prompt: "x" });
ok(r.s === 200 && EL.last.agent.model === r.j.model && /^eleven_realtime/.test(r.j.model),
  "trò chuyện: model lạ thành mặc định", r.j);
await el({ refuse: [{ model: r.j.model }] });
const was = r.j.model;
r = await call(A, "POST", "agent/session", { model: was, prompt: "x" });
ok(r.s === 200 && r.j.model !== was && r.j.swaps?.[0].kind === "model", "trò chuyện: model bị từ chối thì đổi", r.j);
await el({ refuse: null });
await el({ refuse: [{ model: F.catalog().tools.stt.def }] });
const heard = await T.transcribeAudio(Buffer.from(await wav().arrayBuffer()), "họp.wav", A.id);
ok(/Xin chào/.test(heard), "tệp đính kèm trong chat: model chép lời bị từ chối thì model trước chép", heard);
await el({ refuse: null });

// ---- 23. lồng tiếng ----
clear();
r = await call(A, "POST", "dub", form({ file: new File([Buffer.alloc(5000)], "a.mp3", { type: "audio/mpeg" }),
  target: "en", source: "vi" }));
ok(r.s === 200 && r.j.item.meta.expectedSec === 20 && posts(/v1\/dubbing$/).length === 1
  && !posts(/dubbing/)[0].body.has("model_id"), "lồng tiếng: đường cũ, không tự sang model mới",
  [r.j, posts(/dubbing/).map((p) => p.url)]);

// ---- quản trị ----
ok((await call(A, "GET", "admin/speech")).s === 403, "thành viên không vào được trang quản trị");
r = await call(admin, "GET", "admin/speech");
ok(r.s === 200 && r.j.models.length > 10 && r.j.sources.length === 4, "quản trị viên xem được", r.j.sources);
r = await call(admin, "POST", "admin/speech", { action: "check" });
ok(r.s === 200 && typeof r.j.changed === "boolean" && r.j.state.last, "kiểm tra ngay", r.j.state);
later(10 / 3600);
await el({ addModel: { id: "eleven_vua_ra", name: "Eleven Vừa Ra" } });
r = await call(admin, "POST", "admin/speech", { action: "check" });
ok(r.j.changed && r.j.models.some((m) => m.id === "eleven_vua_ra"),
  "bấm kiểm tra lần nữa sau mười giây: đọc thật, thấy model vừa ra", r.j.changed);
await el({ dropModel: { id: "eleven_vua_ra" } });
r = await call(admin, "POST", "admin/speech", { action: "default", tool: "tts", id: "eleven_v3" });
ok(r.j.defaults.find((d) => d.tool === "tts").pinned && (await call(A, "GET",
  "catalog")).j.tools.tts.def === "eleven_v3", "ghim mặc định", r.j.defaults);
await call(admin, "POST", "admin/speech", { action: "default", tool: "tts", id: null });
r = await call(admin, "POST", "admin/speech", { action: "block", model: "eleven_v4", on: true });
ok(r.j.models.find((m) => m.id === "eleven_v4").blocked?.byAdmin, "chặn model");
r = await call(A, "POST", "tts", { ...plain, model: "eleven_v4" });
ok(r.s === 200 && r.j.item.meta.model !== "eleven_v4", "model bị chặn thì đổi", r.j);
await call(admin, "POST", "admin/speech", { action: "block", model: "eleven_v4", on: false });
const only = F.adminView().tools.find((x) => x.state === "listed" && x.why)?.id;
ok(only, "có công cụ chỉ liệt kê, kèm lý do", F.adminView().tools);
for (const b of [{ action: "tool", id: only, state: "open" }, { action: "tool", id: "x", state: "bay" },
  { action: "default", tool: "la", id: "x" }, { action: "gi" }, { action: "block", model: "la_v1", on: true }]) {
  ok((await call(admin, "POST", "admin/speech", b)).s === 400, `quản trị: từ chối ${JSON.stringify(b)}`);
}
ok((await call(admin, "POST", "admin/speech", { action: "seen" }, { origin: "https://evil.example" })).s === 403,
  "trang khác không ra lệnh được");
ok(sent.every((q) => !q.key || q.url.startsWith("https://api.elevenlabs.io/")), "khóa chỉ tới máy chủ API");
done();
