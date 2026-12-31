// Những gì ElevenLabs có vào ngày viết tệp này. Chỉ dùng khi chưa đọc được lần nào (máy mới, mất mạng); đọc được rồi
// thì theo bản đọc. Giá, khả năng và model thay thế ghi ở đây vẫn có ích về sau: nguồn của hãng không nói hết.
import type { Catalog, Control, Cost, ModelInfo, ToolInfo, ToolKey } from "../../types/speechfollow";
import { BASE_FORMAT, FIELD_EN, FIELD_LABEL, parseFormat, sortFormats } from "./tools";

const L3 = ("af ar hy as ast az be bn bs bg my yue ca ceb ny hr cs da nl en et fil fi fr gl ka de el gu ha he hi hu is "
  + "id ga it ja jv kn kk ky ko lv ln lt lb mk ms ml mt zh mi mr mn ne no oc or ps fa pl pt pa ro ru sr sd sk sl so "
  + "es sw sv tg ta te th tr uk ur uz vi cy yo"
  ).split(" ");
const L4 = [...L3.filter((x) => x !== "ny" && x !== "ln"),
  ...("ace am gcf ban bci ba eu bew bhb bik doi ee fan ff ilo jam kab kam ks km rw kok lo lg luy mak mg mfe ryu pap "
  + "sas sn si ckb suk su tt bo ti tn ug wo zza zu"
  ).split(" ")];
const L29 = ("en ja zh de hi fr ko pt it es id nl tr fil pl sv bg ro ar cs el fi hr ms sk da ta uk ru").split(" ");
const L32 = [...L29, "hu", "no", "vi"];

export type SeedModel = {
  id: string; name: string; tools: ToolKey[]; langs?: string[]; max?: number;
  /** Credit theo bảng giá đã biết. Không ghi: chưa rõ giá. */
  cost?: [per: Cost["per"], credits: number];
  /**
   * Khả năng: t thẻ cảm xúc, d hội thoại, 3 độ ổn định ba nấc, s phong cách, b tăng độ giống, l nhận tham số giảm trễ
   * cũ.
   */
  can?: string;
  /** Mới với người dùng Synchro dù hãng đã có trước. */
  fresh?: true;
  dep?: true; endsOn?: string; heir?: string;
  /** Hãng không còn nêu tên: chỉ để biết thay bằng gì. */
  gone?: true;
};
const TTS: ToolKey[] = ["tts", "speak", "podcast", "book", "native"], TALK: ToolKey[] = [...TTS, "dialogue"];
const VOICE = ["min", 1000] as [Cost["per"], number], STT = ["min", 330] as [Cost["per"], number];
const SONG = ["sec", 12.5] as [Cost["per"], number], FX = ["sec", 40] as [Cost["per"], number];
export const SEED: SeedModel[] = [
  { id: "eleven_v4", name: "Eleven v4", tools: TALK, langs: L4, max: 100_000, cost: ["char", 0.4], can: "td3" },
  { id: "eleven_v4_turbo", name: "Eleven v4 Turbo", tools: TALK, langs: L4, cost: ["char", 0.5], can: "td3" },
  { id: "eleven_v3", name: "Eleven v3", tools: TALK, langs: L3, max: 5000, cost: ["char", 1], can: "td3" },
  { id: "eleven_v3_conversational", name: "Eleven v3 Conversational", tools: [], langs: L3, can: "td3" },
  { id: "eleven_multilingual_v2", name: "Eleven Multilingual v2", tools: TTS, langs: L29, max: 10_000,
    cost: ["char", 1], can: "sbl" },
  { id: "eleven_flash_v2_5", name: "Eleven Flash v2.5", tools: TTS, langs: L32, max: 40_000, cost: ["char", 0.5],
    can: "bl" },
  { id: "eleven_flash_v2", name: "Eleven Flash v2", tools: TTS, langs: ["en"], max: 30_000, cost: ["char", 0.5],
    can: "bl" },
  { id: "eleven_turbo_v2_5", name: "Eleven Turbo v2.5", tools: TTS, langs: L32, max: 40_000, cost: ["char", 0.5],
    can: "bl", dep: true, heir: "eleven_flash_v2_5" },
  { id: "eleven_turbo_v2", name: "Eleven Turbo v2", tools: TTS, langs: ["en"], max: 30_000, cost: ["char", 0.5],
    can: "bl", dep: true, heir: "eleven_flash_v2" },
  { id: "eleven_monolingual_v1", name: "Eleven English v1", tools: [], langs: ["en"], cost: ["char", 1], can: "bl",
    gone: true, heir: "eleven_multilingual_v2" },
  { id: "scribe_v3", name: "Scribe v3", tools: ["stt"], cost: STT, fresh: true },
  { id: "scribe_v2", name: "Scribe v2", tools: ["stt"], cost: STT },
  { id: "scribe_v2_medical", name: "Scribe v2 Medical", tools: ["stt"], cost: STT },
  { id: "scribe_v2_turbo", name: "Scribe v2 Turbo", tools: [], cost: STT, gone: true, heir: "scribe_v3" },
  { id: "scribe_v1", name: "Scribe v1", tools: [], cost: STT, gone: true, heir: "scribe_v2" },
  { id: "scribe_v3_live", name: "Scribe v3 Live", tools: ["live"], cost: STT, fresh: true },
  { id: "scribe_v2_realtime", name: "Scribe v2 Realtime", tools: ["live"], cost: STT },
  { id: "eleven_realtime_v1_max", name: "Eleven Realtime v1 Max", tools: ["agent"], langs: L4, cost: ["min", 800] },
  { id: "eleven_realtime_v1_mini", name: "Eleven Realtime v1 Mini", tools: ["agent"], langs: L4, cost: ["min", 800] },
  { id: "eleven_text_to_sound_v3", name: "Sound Effects v3", tools: ["sfx"], cost: FX },
  { id: "eleven_text_to_sound_v2", name: "Sound Effects v2", tools: ["sfx"], cost: FX, dep: true, endsOn: "2027-03-01",
    heir: "eleven_text_to_sound_v3" },
  { id: "music_v2_5", name: "Music v2.5", tools: ["music", "videoMusic"], cost: SONG },
  { id: "music_v2", name: "Music v2", tools: ["music", "videoMusic"], cost: SONG },
  { id: "music_v1", name: "Music v1", tools: ["music", "videoMusic"], cost: SONG, dep: true, endsOn: "2027-01-31",
    heir: "music_v2_5" },
  { id: "two_stems_v1", name: "2 phần: giọng hát và nhạc", tools: ["stems"], cost: VOICE },
  { id: "six_stems_v1", name: "6 phần: giọng hát, trống, bass, guitar, piano, còn lại", tools: ["stems"], cost: VOICE },
  { id: "eleven_voice_changer_v2", name: "Voice Changer v2", tools: ["changer"], cost: VOICE, can: "sb", fresh: true },
  { id: "eleven_multilingual_sts_v2", name: "Voice Changer v1 Multilingual", tools: ["changer"], langs: L29,
    cost: VOICE, can: "sbl",
    dep: true, heir: "eleven_voice_changer_v2" },
  { id: "eleven_english_sts_v2", name: "Voice Changer v1 English", tools: ["changer"], langs: ["en"], cost: VOICE,
    can: "sbl", dep: true,
    heir: "eleven_voice_changer_v2" },
  { id: "eleven_ttv_v4", name: "Voice Design v4", tools: ["design", "remix"], fresh: true },
  { id: "eleven_ttv_v3", name: "Voice Design v3", tools: ["design", "remix"], cost: ["char", 1] },
  { id: "eleven_multilingual_ttv_v2", name: "Voice Design v2", tools: ["design"], cost: ["char", 1] },
  { id: "dubbing_v1", name: "Dubbing v1", tools: ["dub"], cost: ["min", 3000] },
];
const BY_ID = new Map(SEED.map((m) => [m.id, m]));
export const seedOf = (id: string): SeedModel | undefined => BY_ID.get(id);

/** Model mặc định của từng công cụ trước lần đọc đầu; về sau quy tắc ở rules.ts dời đi khi đủ điều kiện. */
export const SEED_DEFAULT: Partial<Record<ToolKey, string>> = {
  tts: "eleven_v4", dialogue: "eleven_v4", speak: "eleven_v4_turbo", stt: "scribe_v3", live: "scribe_v3_live",
    agent: "eleven_realtime_v1_max",
  sfx: "eleven_text_to_sound_v3", music: "music_v2_5", videoMusic: "music_v2_5", stems: "six_stems_v1",
    changer: "eleven_voice_changer_v2",
  design: "eleven_ttv_v3", remix: "eleven_ttv_v3", dub: "dubbing_v1", podcast: "eleven_v3",
    book: "eleven_multilingual_v2",
  native: "eleven_multilingual_v2",
};
export const SEED_FORMATS = [BASE_FORMAT, "mp3_44100_192", "mp3_22050_32", "opus_48000_128", "wav_24000", "wav_44100",
  "pcm_44100",
  "ulaw_8000"];
/** Công cụ trả âm thanh theo định dạng người dùng chọn. */
export const FORMAT_TOOLS: ToolKey[] = ["tts", "dialogue", "changer", "sfx", "music", "videoMusic", "stems"];
export const SEED_LIMITS: Partial<Record<ToolKey, Record<string, number>>> = {
  dialogue: { voices: 10 }, stt: { speakers: 32, keyterms: 1000, keytermChars: 49, editChars: 2000, maxMB: 100 },
  sfx: { chars: 450, minSec: 0.5, maxSec: 30 }, music: { chars: 4100, minSec: 3, maxSec: 600 },
  videoMusic: { chars: 1000, files: 10, maxMB: 100 }, stems: { maxMB: 100 }, isolate: { maxMB: 100 }, changer: {
    maxSec: 300, maxMB: 100 },
  design: { minChars: 20, chars: 1000,
    "minGuide@eleven_ttv_v4": 2.5, "maxGuide@eleven_ttv_v4": 7.5 }, remix: { minChars: 5, chars: 1000 },
  dub: { maxMB: 100 },
};
const V2 = ["eleven_voice_changer_v2"];
const ctl = (c: Partial<Control> & Pick<Control, "name" | "label" | "kind">): Control => ({ required: false,
  isNew: true, ...c });
const known = (name: string) => ({ name, label: FIELD_LABEL[name].vi, en: { label: FIELD_EN[name] } });
/** Tham số mới đã biết của Đổi giọng v2, để lần chạy đầu không mạng vẫn có. */
export const SEED_EXTRAS: Partial<Record<ToolKey, Control[]>> = {
  changer: [
    ctl({ ...known("voice_changer_mode"), kind: "choice", models: V2, def: "speech",
      options: Object.entries(FIELD_LABEL.voice_changer_mode.opts!).map(([value, label]) => ({ value, label })) }),
    ctl({ ...known("pitch_shift_semitones"), kind: "range", min: -24, max: 24, step: 1, def: 0, models: V2 }),
  ],
};

/** Danh mục dựng từ dữ liệu ở trên: màn hình đầu tiên trước khi máy chủ trả lời, và bản thử không có mạng. */
export function seedCatalog(): Catalog {
  const info = (m: SeedModel): ModelInfo => ({
    id: m.id, name: m.name, stage: m.dep ? "deprecated" : "stable", isNew: !!m.fresh,
      ...(m.endsOn ? { endsOn: m.endsOn } : {}),
    langs: m.langs ?? null, maxChars: m.max ?? null, cost: m.cost ? { per: m.cost[0], credits: m.cost[1],
      from: "table" } : null,
    can: canOf(m.can),
  });
  const tools: Catalog["tools"] = {}, all: ToolKey[] = [...Object.keys(SEED_DEFAULT) as ToolKey[], "isolate", "align"];
  for (const k of all) {
    const formats = FORMAT_TOOLS.includes(k) ? sortFormats(SEED_FORMATS.flatMap((id) => parseFormat(id) ?? [])) : [];
    const tool: ToolInfo = { models: SEED.filter((m) => m.tools.includes(k)).map(info), def: SEED_DEFAULT[k] ?? null,
      formats: formats.map(({ id, label }) => ({ id, label })), extras: SEED_EXTRAS[k] ?? [], limits: SEED_LIMITS[k]
        ?? {} };
    tools[k] = tool;
  }
  const replaced: Catalog["replaced"] = {};
  for (const m of SEED) if (m.gone && m.heir) replaced[m.id] = { to: m.heir, name: seedOf(m.heir)?.name ?? m.heir };
  return { rev: 0, checkedAt: null, tools, replaced, more: [] };
}
export const canOf = (s = ""): ModelInfo["can"] => ({ tags: s.includes("t"), dialogue: s.includes("d"),
  stability3: s.includes("3"),
  style: s.includes("s"), boost: s.includes("b") });
