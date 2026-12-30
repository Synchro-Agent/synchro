// Đọc bốn nguồn của ElevenLabs và quy tắc dựng danh mục: thuần tính toán, không máy chủ, không mạng.
import { readFileSync } from "node:fs";
import { loadTs } from "../lib/ts.mjs";

const MODS = ["parse", "rules", "seed", "tools", "form"].map((n) => `shared/speech/follow/${n}`);
const { [MODS[0]]: P, [MODS[1]]: R, [MODS[2]]: S, [MODS[3]]: T, [MODS[4]]: F } = await loadTs(MODS);
let bad = 0, n = 0;
const ok = (c, name, detail = "") => { n++; if (!c) { bad++;
  console.log(`  ✗ ${name}`, detail === "" ? "" : JSON.stringify(detail)); } };
const DIR = "tests/fixtures/eleven/", HOUR = 3_600_000, DAY = 24 * HOUR, T0 = Date.UTC(2026, 11, 30, 3);
const fix = (f) => readFileSync(DIR + f, "utf8");
/** Mô tả API của bài thử đủ 200 đường dẫn, như bản thật; change sửa trước khi đọc. */
const specText = (change = () => {}) => {
  const d = JSON.parse(fix("openapi.json"));
  for (let i = 0; i < 180; i++) d.paths[`/v1/history/part-${i}`] = { get: { summary: "x", responses: {} } };
  change(d);
  return JSON.stringify(d);
};
const spec = (change, links = false) => { const r = P.readSpec(specText(change), links);
  if (!r.ok) throw new Error(r.why); return r.ok; };
const docs = (change = (s) => s) => { const r = P.readDocs(change(fix("models.md"))); if (!r.ok) throw new Error(r.why);
  return r.ok; };
const live = P.readLive(fix("live.json")).ok;
const rate = (m) => ({ character_cost_multiplier: m });
const langs = (...l) => l.map((x) => ({ language_id: x, name: x }));
const tts = (id, name, over = {}) => ({ model_id: id, name, can_do_text_to_speech: true, can_do_voice_conversion: false,
  can_use_style: false,
  can_use_speaker_boost: true, requires_alpha_access: false, maximum_text_length_per_request: 5000,
    languages: langs("en", "vi", "fr"), model_rates: rate(1), ...over });
const ACCOUNT = [tts("eleven_v4", "Eleven v4", { maximum_text_length_per_request: 100_000 }),
  tts("eleven_v4_turbo", "Eleven v4 Turbo"), tts("eleven_v3", "Eleven v3"),
  tts("eleven_multilingual_v2", "Eleven Multilingual v2", { languages: langs("en", "fr"), can_use_style: true }),
    tts("eleven_flash_v2_5", "Eleven Flash v2.5"),
  tts("eleven_multilingual_v1", "Eleven Multilingual v1"),
  { ...tts("eleven_voice_changer_v2", "Voice Changer v2"), can_do_text_to_speech: false,
    can_do_voice_conversion: true },
  { ...tts("eleven_multilingual_sts_v2", "Eleven Multilingual v2"), can_do_text_to_speech: false,
    can_do_voice_conversion: true }];
const models = (list = ACCOUNT) => { const r = P.readModels(JSON.stringify(list)); if (!r.ok) throw new Error(r.why);
  return r.ok; };
const env = (over = {}) => ({ now: T0, paid: true, needs: () => null, refused: {}, costs: {}, pins: {}, vi: {},
  ...over });
const all = () => ({ models: models(), docs: docs(), spec: spec(), live });
const ids = (cat, k) => cat.tools[k].models.map((m) => m.id);
/** Một lượt đọc trọn: vào sổ rồi dời mặc định, như máy chủ làm. */
const step = (state, reads, now, over) => {
  const r = R.apply(state, reads, now), e = env({ now, ...over });
  return { state: r.state, items: [...r.items, ...R.moveDefaults(r.state, e, now)], cat: R.build(r.state, e) };
};
const start = (reads = all(), at = T0) => step(R.newState(at), reads, at);

// ---- mã, đời, dòng ----
ok(T.isUpgrade("eleven_v4", "eleven_v5") && !T.isUpgrade("eleven_v4", "eleven_v5_turbo"),
  "đời cao hơn cùng dòng; turbo là dòng khác");
ok(T.isUpgrade("scribe_v2_realtime", "scribe_v3_live") && T.isUpgrade("music_v2", "music_v2_5")
  && T.isUpgrade("dubbing_v2", "dubbing_v2.5"), "realtime và live là một; đời lẻ");
ok(T.isUpgrade("eleven_flash_v2_5", "eleven_v3_flash") && !T.isUpgrade("scribe_v2", "scribe_v3_medical"),
  "biến thể đứng trước hay sau số đời đều nhận ra");
ok(T.parseFormat("mp3_44100_192").label === "MP3 44,1 kHz · 192 kbps" && T.parseFormat("wav_48000").min === "pro"
  && T.parseFormat("flac_48000") === null, "nhãn định dạng; kiểu nén lạ không đưa ra");
ok(T.banned("webhook_id") && T.banned("previous_request_ids") && T.banned("source_url") && T.banned("enable_logging")
  && !T.banned("keyterms") && !T.banned("voice_id"), "trường bị cấm");

// ---- lần đầu ----
{
  const cat = S.seedCatalog(), e = R.build(R.newState(T0), env());
  for (const k of T.TOOL_KEYS) ok(k === "isolate" || k === "align" ? cat.tools[k].def === null
    : ids(cat, k).includes(cat.tools[k].def), `bản dựng sẵn có mặc định cho ${k}`, cat.tools[k]);
  ok(JSON.stringify(ids(cat, "music")) === JSON.stringify(ids(e, "music")) && e.tools.stt.def === "scribe_v3",
    "chưa đọc được gì: danh mục máy chủ giống bản dựng sẵn", e.tools.stt);
  const { state, items, cat: c } = start(), text = items.map((i) => i.text).join("\n");
  ok(["Scribe v3", "Scribe v3 Live", "Voice Design v4",
    "Voice Changer v2"].every((x) => text.includes(`Model mới: ${x}`)),
    "lần đầu có mạng: kể những model mới với người dùng", text);
  ok(!/Model mới: (Eleven v4|Music|Scribe v2|Eleven Multilingual)/.test(text), "không kể đồ cũ của hãng", text);
  ok(/Công cụ mới: Check Watermark/.test(text) && !/tùy chọn mới|định dạng mới/.test(text),
    "có công cụ mới, không kể tham số và định dạng ở lần đầu", text);
  const isNew = (k, id) => c.tools[k].models.find((m) => m.id === id)?.isNew;
  ok(isNew("stt", "scribe_v3") && isNew("changer", "eleven_voice_changer_v2") && !isNew("tts", "eleven_v4")
    && !isNew("tts", "eleven_multilingual_v1"), "dấu Mới đúng chỗ");
  const want = { tts: "eleven_v4", dialogue: "eleven_v4", speak: "eleven_v4_turbo", stt: "scribe_v3",
    live: "scribe_v3_live", sfx: "eleven_text_to_sound_v3", music: "music_v2_5",
    changer: "eleven_voice_changer_v2", design: "eleven_ttv_v3", remix: "eleven_ttv_v3",
      agent: "eleven_realtime_v1_max", dub: "dubbing_v1" };
  for (const [k, id] of Object.entries(want)) ok(c.tools[k].def === id, `mặc định sau lần đầu: ${k}`, c.tools[k].def);
  ok(!ids(c, "stt").includes("scribe_v1") && c.replaced.scribe_v1?.to === "scribe_v2"
    && c.replaced.scribe_v2_turbo?.to === "scribe_v3", "model cũ từ trước không hiện, lựa chọn đã lưu có chỗ sang",
    c.replaced);
  ok(!ids(c, "live").includes("scribe_v3_live_medical") && ids(c, "live").length === 2,
    "model chỉ dùng trong ElevenAgents không đưa ra", ids(c, "live"));
  const m1 = c.tools.music.models.at(-1);
  ok(m1.id === "music_v1" && m1.stage === "deprecated" && m1.endsOn === "2027-01-31", "sắp ngừng đứng cuối, có ngày",
    m1);
  ok(c.tools.tts.models.find((m) => m.id === "eleven_flash_v2_5").langs.includes("vi")
    && docs().models.find((m) => m.id === "eleven_flash_v2_5").langs.length === 11, "ngôn ngữ dạng cộng thêm");
  ok(c.tools.music.limits.maxSec === 600 && c.tools.stt.limits.keyterms === 1000
    && c.tools.stt.limits.editChars === 2000 && c.tools.dialogue.limits.voices === 10, "giới hạn đọc từ mô tả",
    c.tools.stt.limits);
  ok(c.tools.tts.formats.length === 28 && c.tools.tts.formats[0].id === "mp3_44100_128",
    "28 định dạng, loại thường dùng đứng đầu", c.tools.tts.formats.length);
  const x = Object.fromEntries(c.tools.changer.extras.map((e1) => [e1.name, e1]));
  ok(x.pitch_shift_semitones?.kind === "range" && x.pitch_shift_semitones.min === -24
    && x.pitch_shift_semitones.models.join() === "eleven_voice_changer_v2"
    && x.voice_changer_mode.kind === "choice" && x.target_accent.options.length === 8,
      "sáu tùy chọn của Đổi giọng v2, chỉ cho đúng model", c.tools.changer.extras);
  ok(c.tools.stt.extras.find((e1) => e1.name === "numbers_format")?.models.join() === "scribe_v3",
    "tùy chọn chỉ của Scribe v3");
  const again = step(state, all(), T0 + 6 * HOUR);
  ok(again.items.length === 0, "đọc lại không đổi gì thì không có tin", again.items);
}
// ---- model mới ----
const A = start().state;
{
  const r = step(A, { ...all(), models: models([...ACCOUNT, tts("eleven_v5", "Eleven v5", { model_rates: rate(0.3) })]),
    spec: spec((d) => { for (const p of ["/v1/music", "/v1/music/video-to-music"]) {
      const s = Object.values(d.paths[p].post.requestBody.content)[0].schema.properties.model_id;
      s.enum.push("music_v3"); } }),
    docs: docs((s) => s.replace("| `scribe_v2_medical`",
      "| `scribe_v4` | Transcription | `en`, `vi` |\n| `scribe_v2_medical`")) }, T0 + DAY);
  ok(ids(r.cat, "tts").includes("eleven_v5") && ids(r.cat, "music")[0] === "music_v3"
    && ids(r.cat, "stt").includes("scribe_v4"), "model mới vào đúng công cụ");
  const v5 = r.cat.tools.tts.models.find((m) => m.id === "eleven_v5");
  ok(v5.isNew && v5.can.tags && v5.can.dialogue && v5.cost.from === "vendor" && v5.cost.credits === 0.3
    && ids(r.cat, "dialogue").includes("eleven_v5"), "đời sau thừa hưởng khả năng của dòng, giá theo hãng", v5);
  ok(r.items.filter((i) => i.what === "new").length === 3 && r.cat.tools.tts.def === "eleven_v4",
    "ba tin, mặc định chưa đổi", r.items);
  const late = step(r.state, {}, T0 + 3 * DAY + HOUR);
  ok(late.cat.tools.tts.def === "eleven_v5" && late.items.some((i) => i.kind === "default" && i.tool === "tts"),
    "rẻ hơn, biết đủ tiếng, đã thấy 48 giờ: thành mặc định", late.items);
  ok(late.cat.tools.stt.def === "scribe_v3" && late.cat.tools.music.def === "music_v2_5", "chưa rõ giá thì đứng yên");
  const paid = step(r.state, {}, T0 + 3 * DAY + HOUR, { costs: {
    "music:music_v3": [12, 12.5, 12.4], "stt:scribe_v4": [300, 330, 329] } });
  ok(paid.cat.tools.music.def === "music_v3" && paid.cat.tools.stt.def === "scribe_v4",
    "đo được giá không đắt hơn thì dời", paid.cat.tools.music.def);
  const no = env({ now: T0 + 3 * DAY + 2 * HOUR, refused: { "model:eleven_v5": {
    until: T0 + 4 * DAY, why: "refused" } } });
  ok(R.build(late.state, no).tools.tts.def === "eleven_v4", "mặc định mới bị từ chối: model trước trả lời thay");
  const rs = R.resolve(R.build(late.state, no), "tts", "eleven_v5", (id) => id === "eleven_v5");
  ok(rs.model.id === "eleven_v4" && rs.swap.why === "refused", "kèm một dòng nói rõ", rs);
  ok(R.build(late.state, env({ now: T0 + 5 * DAY })).tools.tts.def === "eleven_v5", "hết 24 giờ thì thử lại");
}
{
  const add = (id, over) => step(A, { models: models([...ACCOUNT, tts(id, id, over)]) }, T0 + HOUR).state;
  const later = (s) => step(s, {}, T0 + 4 * DAY).cat.tools.tts;
  ok(later(add("eleven_v5", { model_rates: rate(1) })).def === "eleven_v4", "đắt hơn: đứng yên");
  ok(later(add("eleven_v5", { model_rates: {} })).def === "eleven_v4", "chưa rõ giá: đứng yên");
  ok(later(add("eleven_v5", { languages: langs("en", "fr"), model_rates: rate(0.1) })).def === "eleven_v4",
    "thiếu tiếng Việt: đứng yên");
  const pre = later(add("eleven_v5", { requires_alpha_access: true, model_rates: rate(0.1) }));
  ok(pre.def === "eleven_v4" && pre.models.find((m) => m.id === "eleven_v5").stage === "preview",
    "thử nghiệm: có dấu, không thành mặc định");
  ok(later(add("eleven_v5_turbo", { model_rates: rate(0.1) })).def === "eleven_v4", "biến thể khác dòng: đứng yên");
  ok(step(add("eleven_v5", { model_rates: rate(0.1) }), {}, T0 + 2 * HOUR).cat.tools.tts.def === "eleven_v4",
    "mới thấy một giờ: đứng yên");
}
// ---- ngừng ----
{
  const cut = (id) => ({ models: models(ACCOUNT.filter((m) => m.model_id !== id)) });
  let s = step(A, cut("eleven_v3"), T0 + HOUR), k = 0;
  ok(ids(s.cat, "tts").includes("eleven_v3"), "vắng một lần: còn nguyên");
  for (k = 0; k < 3; k++) s = step(s.state, cut("eleven_v3"), T0 + HOUR + (k + 1) * 60_000);
  ok(ids(s.cat, "tts").includes("eleven_v3"), "vắng bốn lần trong vài phút: vẫn còn");
  s = step(s.state, cut("eleven_v3"), T0 + 14 * HOUR);
  ok(!ids(s.cat, "tts").includes("eleven_v3") && s.items.some((i) => i.what === "gone"),
    "vắng ba lần qua 12 giờ: ngừng", s.items);
  const rs = R.resolve(s.cat, "tts", "eleven_v3", () => false);
  ok(rs.model.id === "eleven_v4" && rs.swap.why === "gone" && rs.swap.from === "Eleven v3",
    "lựa chọn đã lưu sang đời sau cùng dòng", rs);
  s = step(s.state, { models: models() }, T0 + 20 * HOUR);
  ok(ids(s.cat, "tts").includes("eleven_v3") && s.items[0]?.what === "back", "có lại thì dùng lại được");
  const e = step(A, {}, Date.UTC(2027, 1, 1));
  ok(!ids(e.cat, "music").includes("music_v1") && e.cat.replaced.music_v1.to === "music_v2_5",
    "qua ngày ngừng: biến mất dù nguồn chưa đọc lại", e.cat.replaced.music_v1);
}
{
  const row = (id, heir) => `| \`${id}\` | x | \`en\`, \`vi\` | \`${heir}\` |`;
  const chain = (...l) => docs((s) => s.replace("| `eleven_turbo_v2_5`",
    `${l.map(([a, b]) => row(a, b)).join("\n")}\n| \`eleven_turbo_v2_5\``));
  const c = step(A, { docs: chain(["scribe_v2_medical", "scribe_x_v1"], ["scribe_x_v1", "scribe_v3"]) }, T0 + HOUR);
  ok(R.heirOf(c.state, "scribe_v2_medical") === "scribe_v3", "chuỗi thay thế a → b → c ra c",
    R.heirOf(c.state, "scribe_v2_medical"));
  const loop = step(A, { docs: chain(["scribe_v2_medical", "scribe_x_v1"], ["scribe_x_v1", "scribe_v2_medical"]) },
    T0 + HOUR);
  ok(typeof R.heirOf(loop.state, "scribe_v2_medical") === "string" || R.heirOf(loop.state,
    "scribe_v2_medical") === null, "vòng thay thế dừng được");
  const dead = step(A, { docs: docs((s) => s.replace("The `music_v1` model",
    "The `scribe_v3` model has been removed on **December 30, 2026**. The `music_v1` model")) }, T0 + HOUR);
  ok(dead.cat.tools.stt.def !== "scribe_v3" && !ids(dead.cat, "stt").includes("scribe_v3"),
    "mặc định bị gỡ: công cụ vẫn có mặc định khác", dead.cat.tools.stt.def);
}
// ---- giá ----
ok(R.measured([0.4, 0.41, 0.39]) === 0.4 && R.measured([0.4, 0.4]) === null
  && R.measured([0.4, 9, 0.4, 0.41, 0.1]) === 0.4 && R.measured([1, 2, 3, 4, 5]) === null,
  "giá đo: trung vị, bỏ số lạc, thiếu số thì chưa biết");
{
  const e = env({ costs: { "tts:eleven_v4": [0.6, 0.6, 0.6] } }), s = structuredClone(A), news = R.priceNews(s, e);
  ok(news.length === 1 && /0,6 credit mỗi ký tự/.test(news[0].text) && R.priceNews(s, e).length === 0,
    "giá lệch bảng quá 10%: báo một lần", news);
}
// ---- tham số ----
{
  const put = (props) => (d) => Object.assign(d.paths["/v1/sound-generation"].post.requestBody
    .content["application/json"].schema.properties, props);
  const r = step(A, { spec: spec(put({ wide: { type: "boolean", description: "Wide sound." },
    warmth: { type: "number", minimum: 0, maximum: 1, default: 0.5, description: "Warmth." },
    room: { type: "string", enum: ["hall", "cave"], description: "Room. Only usable with eleven_text_to_sound_v3." },
      power: { type: "number", description: "Power." },
    shape: { type: "object", properties: {} }, notify_url: { type: "string", maxLength: 50 },
      later: { type: "boolean", description: "Only usable with Sound Effects v9 models." } })) }, T0 + HOUR);
  const x = r.cat.tools.sfx.extras, odd = r.state.facts.spec.tools.sfx.odd.map((o) => o.name);
  ok(x.map((c) => c.name).join() === "wide,warmth,room" && odd.includes("power") && odd.includes("shape")
    && odd.includes("notify_url"),
    "công tắc, khoảng, lựa chọn thành ô; số không giới hạn, đối tượng, địa chỉ thì không", x);
  ok(x[2].models.join() === "eleven_text_to_sound_v3" && x[0].isNew,
    "điều kiện theo model đọc từ câu mẫu; model lạ thì ẩn");
  ok(r.items.some((i) => i.kind === "param" && i.tool === "sfx"), "có trong danh sách thay đổi", r.items);
  const no = R.build(r.state, env({ now: T0 + HOUR, refused: { "param:sfx:eleven_text_to_sound_v3:warmth": {
    until: null, why: "refused" } } })).tools.sfx.extras.find((c) => c.name === "warmth");
  ok(no.models.join() === "eleven_text_to_sound_v2", "bị từ chối ở một model: chỉ ẩn ở model đó", no);
}
{
  const c = (raw) => F.controlOf("x", raw, false);
  ok("why" in c({ type: "number", minimum: 5, maximum: 1 })
    && "why" in c({ type: "number", minimum: 0, maximum: 1, default: 4 }) && "why" in c({ enum: ["a", 1] })
    && "why" in c({ enum: ["a", "a"] }) && "why" in c({ enum: ["a", "b"], default: "c" })
      && "why" in c({ type: "integer", minimum: 0, maximum: null }),
      "khoảng ngược, mặc định ngoài khoảng, lựa chọn lẫn kiểu: từ chối");
  ok("why" in F.controlOf("__proto__", { type: "boolean" }, false) && "why" in F.controlOf("constructor",
    { type: "boolean" }, false) && "why" in F.controlOf('a"\nb', { type: "boolean" }, false),
    "tên trường nguy hiểm: từ chối");
}
// ---- endpoint có tên hiền mà việc dữ ----
{
  const op = (summary, description, operationId, field = {}) => ({ post: { summary, description, operationId,
    tags: ["audio"], requestBody: { content: { "application/json": { schema: { type: "object", required: ["text"],
      properties: { text: { type: "string", maxLength: 300, description: "Words.", ...field } } } } } },
    responses: { 200: { content: { "audio/mpeg": {} } } } } });
  const harm = {
    tidy: op("Tidy up", "Permanently removes every voice in your account.", "tidy"),
    slate: op("Clean slate", "Clears all generated items.", "slate"),
    fresh: op("Refresh", "Fresh start.", "rotateApiKeyThenReset"), better: op("Better", "Upgrades the plan.", "better"),
    dispatch: op("Dispatch", "Sends the audio as an email.", "dispatch"),
    ring: op("Ring", "Places an outbound call.", "ring"),
    from: op("From", "Makes audio.", "from", { description: "Public link to the audio." }),
    source: op("Source", "Makes audio.", "source", { format: "uri", description: "Where it is." }),
  };
  const kind = {
    denoise: op("Remove background", "Removes background noise from the voice.", "remove_background"),
    morph: op("Voice Morph", "Morphs one voice into another. Makes voices clearer.", "voice_morph"),
  };
  const got = spec((d) => { for (const [k, v] of Object.entries({ ...harm, ...kind })) d.paths[`/v1/lab-${k}`] = v; });
  const runs = got.more.map((m) => m.path);
  for (const k of Object.keys(harm)) ok(!runs.includes(`/v1/lab-${k}`)
    && got.listed.some((l) => l.path === `/v1/lab-${k}`),
    `không dựng công cụ từ "${k}", chỉ liệt kê kèm lý do`, runs);
  for (const k of Object.keys(kind)) ok(runs.includes(`/v1/lab-${k}`), `"${k}" vô hại thì vẫn dựng`,
    got.listed.find((l) => l.path === `/v1/lab-${k}`));
}
{
  // Một mô tả cố tình nặng chạy ngay trong máy chủ web: phải bỏ cuộc sớm, không làm đứng mọi người.
  const wide = Object.fromEntries(Array.from({ length: 30_000 }, (_, i) => [`p${i}`, { type: "string" }]));
  const ref = { $ref: "#/components/schemas/Trap" }, body = (schema) => ({ post: { summary: "x", responses: {},
    requestBody: { content: { "application/json": { schema } } } } });
  for (const [name, trap, schema] of [["đối tượng rất rộng", { type: "object", properties: wide }, ref],
    ["vòng tham chiếu", { anyOf: Array.from({ length: 50 }, () => ref) }, { type: "object",
      properties: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`a${i}`, ref])) }]]) {
    const text = specText((d) => { d.components.schemas.Trap = trap;
      for (let i = 0; i < 4000; i++) d.paths[`/v1/trap-${i}`] = body(schema); });
    const t0 = performance.now(), r = P.readSpec(text, false), ms = performance.now() - t0;
    ok(r.why === "mô tả nặng khác thường" && ms < 3000, `${name} ở 4.000 endpoint: bỏ cuộc sớm, giữ bản cũ`,
      [r.why, ms]);
  }
}
// ---- định dạng, gói ----
{
  const free = R.build(A, env({ paid: false, needs: (m) => (m === "free" ? null : m === "pro" ? "Pro"
    : "Creator") })).tools.tts.formats;
  ok(free.find((f) => f.id === "mp3_44100_192").need === "Creator"
    && free.find((f) => f.id === "wav_48000").need === "Pro" && !free[0].need,
    "định dạng cần gói cao hơn vẫn hiện, có tên gói");
  const s = step(A, { models: models([tts("eleven_v4", "Eleven v4", { max_characters_request_free_user: 2500 }),
    ...ACCOUNT.slice(1)]) }, T0 + HOUR);
  ok(R.build(s.state, env({ paid: false })).tools.tts.models[0].maxChars === 2500
    && s.cat.tools.tts.models[0].maxChars === 5000, "độ dài theo gói");
}
// ---- nguồn hỏng ----
for (const [name, r] of Object.entries({
  "HTML": P.readSpec("<html>502</html>", false), "rỗng": P.readSpec("", false),
    "ít đường dẫn": P.readSpec(fix("openapi.json"), false),
    "thiếu đường dẫn chính": P.readSpec(specText((d) => { delete d.paths["/v1/music"]; }), false),
  "trang tài liệu trống": P.readDocs("# Models"), "trang tài liệu HTML": P.readDocs("<html></html>"),
    "models rỗng": P.readModels("[]"), "models không giọng": P.readModels('[{"model_id":"x_v1"}]'),
  "models là lỗi": P.readModels('{"detail":"x"}'), "models 201": P.readModels(JSON.stringify(Array.from({ length: 201 },
    (_, i) => tts(`m_v${i}`, "m")))), "kênh trống": P.readLive("{}"),
    "tải nửa chừng": P.readLive(fix("live.json").slice(0, 700)),
})) ok(!r.ok && typeof r.why === "string" && r.why.length > 5, `nguồn hỏng (${name}) có lý do, không ném lỗi`, r.why);
ok(!models([tts("eleven_v4_exp", "x"), tts("eleven_v4", "x"), tts("Bad ID", "x"),
  tts("constructor", "x")]).models.some((m) => m.id !== "eleven_v4"), "mã nội bộ và mã lạ bị bỏ");

console.log(bad ? `speech-follow: ${bad}/${n} mục hỏng` : `speech-follow: ${n} mục đạt`);
process.exit(bad ? 1 : 0);
