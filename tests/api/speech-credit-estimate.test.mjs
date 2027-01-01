// Ước tính credit của Speech theo giá trong danh mục. Số đo trên bản thật: Eleven v4 71 ký tự → 28 credit, 63 → 25 (0,4
// credit mỗi ký tự, tính cả thẻ cảm xúc); Flash / Turbo 0,5; nhạc 30 giây → 375 credit. Không cần máy chủ.
import { checker, later, readAll, start } from "../lib/elevenapi.mjs";

const { ok, done } = checker("speech-credit-estimate");
const { S, F, el, "speech/data": D } = await start("credit-estimate", ["speech/data"]);
const say = (id, chars) => S.priceOf("tts", { id }, { chars }), song = (id, sec) => S.priceOf("music", { id }, { sec });

function table(when) {
  ok(say("eleven_v4", 71) === 28 && say("eleven_v4", 63) === 25, `${when}: Eleven v4 như hai lần đo thật`,
    [say("eleven_v4", 71), say("eleven_v4", 63)]);
  for (const id of ["eleven_flash_v2_5", "eleven_turbo_v2_5", "eleven_flash_v2", "eleven_v4_turbo"]) {
    ok(say(id, 10) === 5, `${when}: ${id} 0,5 credit mỗi ký tự`, say(id, 10));
  }
  ok(say("eleven_v3", 8) === 8 && say("eleven_multilingual_v2", 8) === 8,
    `${when}: v3, Multilingual 1 credit mỗi ký tự`);
  ok(say("eleven_v4", 1) === 1 && say("eleven_v4", 0) === 0, `${when}: có chữ thì ít nhất 1, trống thì 0`);
  ok(song("music_v2_5", 30) === 375 && song("music_v2_5", 300) === 3750 && song("music_v2_5", 0) === 0,
    `${when}: nhạc 12,5 credit mỗi giây`, song("music_v2_5", 30));
}
table("chưa đọc được gì");
// API báo hệ số 1 cho cả Eleven v4, trong khi bản thật tính rẻ hơn: giá đã đo thắng hệ số của API.
await el({ tier: "pro" });
await S.plan({ fresh: true });
await readAll(F);
table("đã đọc đủ bốn nguồn");

await el({ addModel: { id: "eleven_v9", name: "Eleven v9", raw: {
  model_rates: { character_cost_multiplier: 0.25 } } } });
await el({ addModel: { id: "eleven_v10", name: "Eleven v10", raw: { model_rates: null } } });
later(1);
await readAll(F);
ok(say("eleven_v9", 100) === 25, "model lạ: theo hệ số ElevenLabs báo", say("eleven_v9", 100));
ok(say("eleven_v10", 100) >= 100, "model lạ chưa có giá: không bao giờ tính rẻ hơn model đắt nhất",
  say("eleven_v10", 100));
for (let i = 0; i < 5; i++) F.learnCost("tts", "eleven_v9", 60, 100);
ok(say("eleven_v9", 100) === 60, "giá hãng thật sự trừ thắng hệ số công bố", say("eleven_v9", 100));
ok(D.MUSIC_DEFAULT_SEC === 30, "độ dài nhạc mặc định là 30 giây");
done();
