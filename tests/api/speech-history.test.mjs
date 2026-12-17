// Lịch sử Speech giữ đúng thứ người dùng đã làm: tên người nói đã sửa trong bản chép lời được lưu (chỉ chủ sửa được, có
// giới hạn), văn bản dài hơn 5.000 ký tự được giữ đủ để dùng lại. Qua route thật, ElevenLabs giả. Không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-sphist-"));
Object.assign(process.env, { DATA_DIR: tmp, DATA_KEY: "sphist", SYNCHRO_RELAX_LIMITS: "1",
  ELEVENLABS_API_KEY: "khoa-gia" });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), m = init.method ?? "GET";
  const json = (o) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
  if (u.pathname === "/v2/voices") {
    return json({ voices: [{ voice_id: "v1", name: "Mai", category: "premade", labels: {} }], has_more: false });
  }
  if (u.pathname === "/v1/user/subscription") {
    return json({ tier: "creator", status: "active", character_count: 0, character_limit: 1e6, voice_limit: 30,
      voice_slots_used: 0, professional_voice_limit: 1, professional_voice_slots_used: 0 });
  }
  if (u.pathname === "/v1/models") {
    return json([{ model_id: "eleven_v4", name: "Eleven v4", can_do_text_to_speech: true, languages: [],
      max_characters_request_free_user: 40000, max_characters_request_subscribed_user: 40000 }]);
  }
  if (u.pathname === "/v1/studio/projects") return json({ projects: [] });
  if (m === "POST" && u.pathname.startsWith("/v1/text-to-speech/")) {
    return new Response("audio", { headers: { "content-type": "audio/mpeg", "character-cost": "1" } });
  }
  throw new Error(`đường chưa giả lập: ${m} ${u.pathname}`);
};
const { speechapi: S, authstore: AS, "api/speech/[...op]/route": R } =
  await loadTs(["speechapi", "authstore", "api/speech/[...op]/route"]);
const O = "http://localhost:3200";
const mk = (n) => {
  const u = AS.createUser({ email: `${n}@sphist.test`, name: n, verified: true });
  AS.setPerms?.(u.id, null);
  const cookie = AS.createSession(u, new Request(O + "/", { headers: { host: "localhost:3200" } }), "password");
  return { u, cookie: cookie.split(";")[0] };
};
const A = mk("a"), B = mk("b");
const call = async (who, method, op, body) => {
  const r = await R[method](new Request(`${O}/api/speech/${op}`, { method,
    headers: { origin: O, host: "localhost:3200", "content-type": "application/json", cookie: who.cookie },
    ...(body ? { body: JSON.stringify(body) } : {}) }),
  { params: Promise.resolve({ op: op.split("?")[0].split("/") }) });
  return { s: r.status, j: await r.json() };
};

console.log("1. Tên người nói trong bản chép lời");
const it = S.saveItem(A.u, "stt", "Cuộc họp", { lang: "vi", speakers: 2 });
let r = await call(A, "POST", "items/names", { id: it.id, names: { speaker_0: "  Chị Lan ", speaker_1: "" } });
ok(r.s === 200, "lưu được", r);
r = await call(A, "GET", `items?id=${it.id}`);
ok(r.j.item?.meta?.names?.speaker_0 === "Chị Lan", "mở lại vẫn còn tên đã đặt (đã bỏ khoảng trắng thừa)", r.j.item);
ok(!("speaker_1" in (r.j.item?.meta?.names ?? {})), "ô xóa trống thì về tên mặc định", r.j.item?.meta);
ok(r.j.item?.meta?.lang === "vi" && r.j.item?.meta?.speakers === 2, "thông tin khác của bản chép giữ nguyên");
r = await call(B, "POST", "items/names", { id: it.id, names: { speaker_0: "Kẻ lạ" } });
ok(r.s === 404 && S.getItem(A.u, it.id).meta.names?.speaker_0 === "Chị Lan", "người khác không sửa được", r);
const many = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`speaker_${i}`, "x".repeat(100)]));
r = await call(A, "POST", "items/names", { id: it.id, names: many });
const saved = S.getItem(A.u, it.id).meta.names ?? {};
ok(Object.keys(saved).length === 50 && Object.values(saved).every((x) => x.length === 60),
  "tối đa 50 tên, mỗi tên 60 ký tự",
  Object.keys(saved).length);
r = await call(A, "POST", "items/names", { id: it.id, names: ["không", "phải", "bảng"] });
ok(r.s === 400, "dữ liệu không đúng dạng: 400", r);

console.log("2. Dùng lại văn bản dài");
const long = "Câu chuyện dài này phải còn nguyên khi dùng lại. ".repeat(180).trim();
r = await call(A, "POST", "tts", { text: long, voice: "v1", model: "eleven_v4" });
const id = r.j.item?.id;
ok(r.s === 200 && long.length > 5000, "đọc được văn bản dài", r);
ok(r.j.item?.meta?.more === true && JSON.stringify(r.j.item).length < 8000,
  "danh sách chỉ mang phần đầu và ghi còn nữa",
  r.j.item?.meta?.more);
r = await call(A, "GET", `items?id=${id}`);
ok(r.j.data?.text === long, "lấy lại đủ văn bản", r.j.data?.text?.length);
r = await call(A, "POST", "tts", { text: "Câu ngắn.", voice: "v1", model: "eleven_v4" });
ok(r.j.item?.meta?.text === "Câu ngắn." && !r.j.item.meta.more, "văn bản ngắn: nằm gọn trong danh sách", r.j);
await call(A, "DELETE", `items?id=${id}`);
ok(S.sideRead(A.u, id) === null, "xóa bản đọc thì văn bản đi kèm cũng mất");

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
