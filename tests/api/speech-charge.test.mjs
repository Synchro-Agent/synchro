// Credit giọng AI tính theo độ dài thật; từ điển và giọng Thư viện có chủ. Tự chạy được: ElevenLabs là fetch giả.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (typeof x === "string" ? x : JSON.stringify(x) ?? "").slice(0, 400));
};
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-charge-"));
process.env.DATA_KEY = "charge-key"; process.env.SYNCHRO_RELAX_LIMITS = "1";
process.env.ADMIN_EMAILS = "admin@charge.test";
process.env.ELEVENLABS_API_KEY = "khoa-gia";

/** WAV im lặng đúng số giây, để máy chủ đo được độ dài. */
const wav = (sec) => {
  const rate = 8000, n = Math.round(rate * sec) * 2, b = Buffer.alloc(44 + n);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
};
const EL = { realtime: true, dicts: new Map(), voices: [], seq: 0, dub: { status: "dubbing" }, sttSec: 12, slow: 0 };
const no = (perm) => ({ detail: { status: "missing_permissions", message: `missing the permission ${perm} to` } });
globalThis.fetch = async (url, init = {}) => {
  const p = new URL(String(url)).pathname, m = init.method ?? "GET";
  const json = (o, status = 200) => Response.json(o, { status });
  const sound = (sec) => new Response(wav(sec), { headers: { "content-type": "audio/wav" } });
  const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body ?? {};
  if (p === "/v1/user/subscription") {
    return json({ tier: "creator", status: "active", character_count: 0, character_limit: 1_000_000, voice_limit: 30,
      voice_slots_used: 0, professional_voice_limit: 1, professional_voice_slots_used: 0,
      can_use_instant_voice_cloning: true, can_use_professional_voice_cloning: true });
  }
  if (p === "/v1/models") return json([{ model_id: "eleven_v4", name: "Eleven v4", can_do_text_to_speech: true }]);
  if (p === "/v1/studio/projects") return json({ projects: [] });
  if (p === "/v2/voices") return json({ voices: EL.voices, has_more: false });
  if (p === "/v1/convai/realtime/client_secrets") {
    if (!EL.realtime) return json(no("convai_write"), 401);
    return body.session ? json({ value: "ek_1", expires_at: 1 }) : json({ detail: "session" }, 422);
  }
  if (p === "/v1/single-use-token/realtime_scribe") return json({ token: "sut" });
  if (p.startsWith("/v1/voices/add/")) {
    await new Promise((r) => setTimeout(r, 20));
    // Bản thật trả về đúng mã giọng trong Thư viện: hai người thêm cùng một giọng thì cùng một mã.
    const id = p.endsWith("/x") ? `lib${++EL.seq}` : p.split("/").at(-1);
    if (EL.voices.some((v) => v.voice_id === id)) return json({ voice_id: id });
    EL.voices.push({ voice_id: id, name: body.new_name, category: "professional", is_owner: false, labels: {} });
    return json({ voice_id: id });
  }
  if (m === "DELETE" && p.startsWith("/v1/voices/")) {
    EL.voices = EL.voices.filter((v) => !p.endsWith(v.voice_id));
    return json({});
  }
  if (p === "/v1/pronunciation-dictionaries/add-from-rules" && body.name) {
    const id = `pd${++EL.seq}`;
    EL.dicts.set(id, { id, name: body.name, latest_version_id: "v1", latest_version_rules_num: 1, rules: body.rules });
    return json({ id, version_id: "v1", version_rules_num: 1 });
  }
  if (p === "/v1/pronunciation-dictionaries") {
    const q = new URL(String(url)).searchParams, at = Number(q.get("cursor") ?? 0), n = Number(q.get("page_size"));
    const all = [...EL.dicts.values()].filter((d) => !d.archived).reverse(), more = all.length > at + n;
    return json({ pronunciation_dictionaries: all.slice(at, at + n), has_more: more,
      next_cursor: more ? String(at + n) : null });
  }
  const dict = EL.dicts.get(p.split("/")[3]);
  if (p.startsWith("/v1/pronunciation-dictionaries/") && dict) {
    if (m === "PATCH") { dict.archived = true; return json(dict); }
    return m === "POST" ? json({ id: dict.id, version_id: "v2", version_rules_num: 2 }) : json(dict);
  }
  if (p === "/v1/speech-to-text" && body.get?.("file")) {
    return json({ language_code: "vi", text: "xin chào", words: [{ text: "xin", start: 0, end: EL.sttSec, type: "word" }] });
  }
  if (p === "/v1/audio-isolation" && body.get?.("audio")) return sound(6);
  if (p === "/v1/sound-generation" && body.text) return sound(4);
  if (p === "/v1/dubbing" && body.get?.("file")) return json({ dubbing_id: "d1", expected_duration_sec: 12 });
  if (p === "/v1/dubbing/d1") return EL.dub ? json(EL.dub) : json({ detail: { status: "dubbing_not_found" } }, 404);
  if (p.startsWith("/v1/dubbing/d1/audio/")) return sound(1);
  if (p.startsWith("/v1/text-to-speech/") && body.text) {
    EL.tts = body;
    return new Response(wav(1), { headers: { "content-type": "audio/wav", "character-cost": "7" } });
  }
  return json({ detail: { status: "invalid", message: "thiếu dữ liệu" } }, 422);
};

const {
  speechapi: S, authstore: AS, purge: P, "api/speech/[...op]/route": R, "api/voice/session/route": V, speechhold: H,
} = await loadTs(["speechapi", "authstore", "purge", "api/speech/[...op]/route", "api/voice/session/route", "speechhold"]);
const mk = (n) => AS.createUser({ email: `${n}@charge.test`, name: n, verified: true });
const admin = mk("admin"), A = mk("a"), B = mk("b");
const O = "http://localhost:3200";
const headers = (u) => ({
  origin: O, host: "localhost:3200",
  cookie: AS.createSession(u, new Request(O, { headers: { host: "localhost:3200" } }), "password").split(";")[0],
});
const call = async (u, method, op, body) => {
  const form = body instanceof FormData;
  const req = new Request(`${O}/api/speech/${op}`, {
    method, headers: { ...headers(u), ...(form || !body ? {} : { "content-type": "application/json" }) },
    body: body && (form ? body : JSON.stringify(body)),
  });
  const r = await R[method](req, { params: Promise.resolve({ op: op.split("?")[0].split("/") }) });
  return { s: r.status, j: /json/.test(r.headers.get("content-type") ?? "") ? await r.json() : null };
};
/** Credit một thao tác trừ vào hạn mức ngày của người dùng. */
const cost = async (u, f) => { const was = S.spentToday(u.id); const r = await f(); return [S.spentToday(u.id) - was, r]; };
const file = (sec, name = "a.wav") => new File([wav(sec)], name, { type: "audio/wav" });
const form = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const later = (sec) => AS.db().prepare("UPDATE speech_holds SET at = at - ? WHERE done = 0").run(sec * 1000);

console.log("1. Cuộc gọi: chỉ trừ khi phiên Realtime mở được");
EL.realtime = false;
await S.plan({ fresh: true });
let [n, r] = await cost(A, () => call(A, "POST", "agent/session", { prompt: "x" }));
ok(r.j?.cascade === true && n === 0, "khóa thiếu quyền Realtime: gọi nối tiếp, không trừ credit", [n, r.j]);
EL.realtime = true;
await S.plan({ fresh: true });
[n, r] = await cost(A, () => call(A, "POST", "agent/session", { prompt: "x" }));
ok(r.j?.value && r.j.hold && n === 1000, "mở được Realtime: giữ trước 1.000", [n, r.j]);
const hold = r.j.hold;
later(30);
[n, r] = await cost(A, () => call(A, "POST", "live/end", { hold, seconds: 15 }));
ok(n === 200 - 1000 && r.j.cost === 200 && r.j.credits.used === S.spentToday(A.id),
  "cuộc gọi 15 giây tính 200, phần còn lại hoàn, số credit mới về trình duyệt", [n, r.j]);
[n] = await cost(A, () => call(A, "POST", "live/end", { hold, seconds: 0 }));
ok(n === 0, "đóng lần hai không hoàn thêm", n);
[n, r] = await cost(A, async () => {
  const req = new Request(`${O}/api/voice/session`, {
    method: "POST", headers: { ...headers(A), "content-type": "application/json" }, body: "{}",
  });
  return (await V.POST(req)).json();
});
ok(n === 1000 && r.hold, "trò chuyện giọng nói trong chat cũng giữ và trả mã khoản giữ", [n, r]);

console.log("2. Chép lời bằng micro");
[n, r] = await cost(B, () => call(B, "POST", "live/token", {}));
const tap = r.j.hold;
ok(n === 300 && tap, "mở micro: giữ trước 300", [n, r.j]);
later(5);
ok((await call(A, "POST", "live/end", { hold: tap, seconds: 0 })).j.cost === null, "người khác không đóng được khoản giữ này");
[n] = await cost(B, () => call(B, "POST", "live/end", { hold: tap, seconds: 3 }));
ok(n === 17 - 300, "chạm micro 3 giây: 17 credit, không phải 300", n);
r = await call(B, "POST", "live/token", {});
later(120);
[n] = await cost(B, () => call(B, "POST", "live/end", { hold: r.j.hold, seconds: 9999 }));
ok(Math.abs(n - 360) <= 1, "nói 2 phút: 660 credit; số giây báo dư không vượt thời gian đã trôi qua", n);
const g = mk("g");
const zero = (kind, times) => {
  let last = 0;
  for (let i = 0; i < times; i++) last = H.closeHold(g.id, H.openHold(g.id, kind), 0);
  return last;
};
const { live, call: talk } = H.HOLD;
let last = [zero("live", live.refunds), zero("live", 1)];
ok(last.join() === "10,300", "báo 0 giây mãi: quá số phiên được hoàn trong ngày thì giữ nguyên khoản trừ", last);
last = [zero("call", talk.refunds), zero("call", 1)];
ok(last.join() === "10,1000" && talk.refunds < 10, "cuộc gọi đếm riêng, được hoàn ít lần hơn hẳn", last);

console.log("3. Tệp: theo độ dài thật");
const C = mk("c");
[n, r] = await cost(C, () => call(C, "POST", "stt", form({ file: file(12) })));
ok(n === 66 && r.j.item.meta.cost === 66, "chép lời 12 giây: 66 credit, không phải 300", [n, r.j]);
[n, r] = await cost(C, () => call(C, "POST", "isolate", form({ file: file(6) })));
ok(n === 100 && r.j.item.meta.cost === 100, "lọc tạp âm 6 giây khi hãng không báo giá: 100", [n, r.j]);
[n] = await cost(C, () => call(C, "POST", "sfx", { text: "mưa" }));
ok(n === 200, "tiếng động tự chọn độ dài: 200", n);
[n] = await cost(C, () => call(C, "POST", "sfx", { text: "mưa", duration: 2 }));
ok(n === 80, "tiếng động 2 giây: 80", n);
[n, r] = await cost(C, () => call(C, "POST", "dub", form({ file: file(12), target: "en" })));
const dub = r.j.item.id;
ok(n === 400, "lồng tiếng 12 giây có watermark: 400, không phải 3.000", [n, r.j]);
[n] = await cost(C, () => call(C, "GET", `dub?id=${dub}`));
ok(n === 0, "đang làm thì chưa tính lại", n);
EL.dub = { status: "dubbed", media_metadata: { duration: 15 } };
[n, r] = await cost(C, async () => (await Promise.all([1, 2].map(() => call(C, "GET", `dub?id=${dub}`))))[1]);
ok(n === 100 && r.j.item.meta.cost === 500, "lồng xong 15 giây: thêm 100, hỏi hai lần cùng lúc chỉ tính một", [n, r.j]);
EL.dub = { status: "dubbing" };
[, r] = await cost(C, () => call(C, "POST", "dub", form({ file: file(12), target: "en" })));
EL.dub = { status: "failed", error: "x" };
[n] = await cost(C, () => call(C, "GET", `dub?id=${r.j.item.id}`));
ok(n === -400, "lồng tiếng hỏng: hoàn đủ", n);
EL.dub = { status: "dubbing" };
[, r] = await cost(C, () => call(C, "POST", "dub", form({ file: file(12), target: "en" })));
const lost = `dub?id=${r.j.item.id}`;
EL.dub = null;
[n, r] = await cost(C, () => call(C, "GET", lost));
ok(n === -400 && r.s === 200 && r.j.item.meta.status === "failed" && /không còn giữ/.test(r.j.item.meta.error),
  "việc không còn ở ElevenLabs: ghi là hỏng và hoàn đủ, không mãi đang chạy", [n, r]);
[n] = await cost(C, () => call(C, "GET", lost));
ok(n === 0, "hỏi lại không hoàn lần hai", n);

console.log("4. Từ điển phát âm của riêng từng người");
const rules = [{ word: "AI", say: "ây ai" }];
const da = (await call(A, "POST", "dicts", { name: "của A", rules })).j.dict.id;
const db2 = (await call(B, "POST", "dicts", { name: "của B", rules })).j.dict.id;
EL.dicts.set("old", { id: "old", name: "có từ trước", latest_version_id: "v1", latest_version_rules_num: 1 });
const ids = async (u) => (await call(u, "GET", "dicts")).j.dicts.map((d) => d.id).join();
ok(await ids(A) === da && await ids(B) === db2, "mỗi người chỉ thấy từ điển của mình", [await ids(A), await ids(B)]);
ok((await ids(admin)).split(",").length === 3, "quản trị viên thấy cả từ điển chưa rõ chủ", await ids(admin));
for (let i = 0; i < 130; i++) EL.dicts.set(`x${i}`, { ...EL.dicts.get("old"), id: `x${i}` });
ok(await ids(A) === da, "từ điển của mình nằm sau hơn 100 cái của người khác vẫn thấy", await ids(A));
const tries = await Promise.all([
  call(A, "GET", `dicts?id=${db2}`), call(A, "POST", "dicts/rules", { id: db2, rules }),
  call(A, "POST", "dicts/archive", { id: db2 }),
]);
ok(tries.every((x) => x.s === 404) && !EL.dicts.get(db2).archived, "A không đọc, sửa, lưu trữ được từ điển của B",
  tries.map((x) => x.s));
await call(A, "POST", "tts", { text: "chào", dicts: [{ id: db2, version: "v1" }, { id: da, version: "v1" }] });
ok(EL.tts.pronunciation_dictionary_locators?.map((d) => d.pronunciation_dictionary_id).join() === da,
  "đọc văn bản chỉ áp từ điển của mình", EL.tts);
ok((await call(B, "POST", "dicts/archive", { id: db2 })).s === 200 && EL.dicts.get(db2).archived, "chủ lưu trữ được");

console.log("5. Giọng thêm từ Thư viện");
const add = (u) => call(u, "POST", "voices/add", { owner: "o", id: "x", name: "Giọng" });
const five = await Promise.all([1, 2, 3, 4, 5].map(() => add(A)));
ok(five.filter((x) => x.s === 200).length === S.MAX_OWN_VOICES && five.some((x) => x.s === 403),
  "thêm 5 giọng cùng lúc: chỉ được số giọng tối đa", five.map((x) => x.s));
const lib = async (u) => (await call(u, "GET", "voices?fresh=1")).j.voices;
const mine = await lib(A);
ok(mine.length === 3 && mine.every((v) => v.canDelete), "người thêm thấy và xóa được giọng của mình", mine);
ok((await lib(B)).length === 0, "người khác không thấy giọng đó");
ok((await call(B, "POST", "tts", { text: "chào", voice: mine[0].id })).s === 403, "người khác không đọc được bằng giọng đó");
ok((await call(A, "DELETE", `voices?id=${mine[0].id}`)).s === 200 && (await add(A)).s === 200, "xóa một thì thêm lại được");
await add(admin);
ok((await lib(B)).length === 1, "quản trị viên thêm thì mọi người dùng được như trước", await lib(B));
EL.voices.push({ voice_id: "cu", name: "Có sẵn", category: "professional", is_owner: false, labels: {} });
const D = mk("d"), take = (u, id) => call(u, "POST", "voices/add", { owner: "o", id, name: "Giọng" });
const sees = async (u, id) => (await lib(u)).some((v) => v.id === id);
await take(B, "cu");
ok(await sees(D, "cu"), "thêm lại giọng vốn mở cho mọi người: người khác vẫn thấy");
await take(B, "moi");
ok(await sees(B, "moi") && !await sees(D, "moi"), "giọng B vừa thêm chỉ B thấy");
await take(D, "moi");
ok(await sees(B, "moi") && await sees(D, "moi"), "người thứ hai thêm cùng giọng: không giành mất của người trước");

console.log("6. Xóa tài khoản");
await P.purgeUser(A.id);
ok(EL.dicts.get(da).archived && !AS.db().prepare("SELECT 1 FROM speech_dict_owner WHERE dict_id = ?").get(da),
  "từ điển của tài khoản đã xóa được lưu trữ ở ElevenLabs");

console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
