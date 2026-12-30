// Bốn nguồn của ElevenLabs cho bài thử không máy chủ: bản rút gọn trong tests/fixtures/eleven, sửa được từng nguồn hoặc
// cho hỏng theo ý. Cũng là nơi dựng tài khoản và mô tả API mà bản giả lập (tools/mock-eleven.mjs) dùng chung hình dạng.
import { readFileSync } from "node:fs";

const DIR = new URL("../fixtures/eleven/", import.meta.url), fix = (f) => readFileSync(new URL(f, DIR), "utf8");
const langs = (...l) => l.map((x) => ({ language_id: x, name: x }));
export const speechModel = (id, name, over = {}) => ({ model_id: id, name, can_do_text_to_speech: true,
  can_do_voice_conversion: false, can_use_style: false, can_use_speaker_boost: true, requires_alpha_access: false,
  maximum_text_length_per_request: 5000, max_characters_request_free_user: 2500,
  languages: langs("en", "vi", "fr"), model_rates: { character_cost_multiplier: 1 }, ...over });
const changer = (id, name) => speechModel(id, name, { can_do_text_to_speech: false, can_do_voice_conversion: true });
export const accountModels = () => [
  speechModel("eleven_v4", "Eleven v4", { maximum_text_length_per_request: 100_000 }),
  speechModel("eleven_v4_turbo", "Eleven v4 Turbo"), speechModel("eleven_v3", "Eleven v3"),
  speechModel("eleven_multilingual_v2", "Eleven Multilingual v2", { languages: langs("en", "fr"),
    can_use_style: true }),
  speechModel("eleven_flash_v2_5", "Eleven Flash v2.5"), changer("eleven_voice_changer_v2", "Voice Changer v2"),
  changer("eleven_multilingual_sts_v2", "Eleven Multilingual v2")];
/** Mô tả API đủ 200 đường dẫn như bản thật. */
export const openapi = () => {
  const d = JSON.parse(fix("openapi.json"));
  for (let i = 0; i < 180; i++) d.paths[`/v1/history/part-${i}`] = { get: { summary: "x", responses: {} } };
  return d;
};
/** feed.models / spec / docs / live: nội dung; feed.bad[nguồn]: hàm trả Response thay cho nội dung. */
export const newFeed = () => ({ models: accountModels(), spec: openapi(), docs: fix("models.md"),
  live: fix("live.json"),
  bad: {}, reads: { models: 0, spec: 0, docs: 0, live: 0 } });
/** Trả lời một lời gọi tới bốn nguồn; null khi địa chỉ không phải nguồn nào. */
export function answerFeed(feed, url) {
  const k = url.endsWith("/v1/models") ? "models" : url.endsWith("/openapi.json") ? "spec"
    : url.endsWith("/models.md") ? "docs" : url.includes("/asyncapi/") ? "live" : null;
  if (!k) return null;
  feed.reads[k]++;
  if (feed.bad[k]) return feed.bad[k]();
  const v = feed[k];
  return new Response(typeof v === "string" ? v : JSON.stringify(v));
}
