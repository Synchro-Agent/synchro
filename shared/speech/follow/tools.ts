// Những gì Synchro tự biết về các công cụ của ElevenLabs: nằm ở đường dẫn nào, trường nào chọn model, trường nào đã có
// chỗ trên giao diện, trường nào không bao giờ được đưa ra. Model, định dạng, khoảng giá trị thì đọc từ ElevenLabs.
import type { ToolKey } from "../../types/speechfollow";

export const ID_RE = /^[a-z0-9][a-z0-9_.-]{1,63}$/;

export type ToolSpec = {
  /** Đường dẫn trong mô tả API; hai tên khi hãng đang đổi tên endpoint. */
  path: string[];
  /** Trường chọn model trong mô tả. Không có: danh sách model đến từ /v1/models hoặc trang tài liệu. */
  model?: string;
  /** Trường Synchro đã có chỗ, hoặc cố ý không đưa ra vì đã làm theo cách khác. */
  known: string[];
};
const SPEAK = ["text", "model_id", "voice_id", "language_code", "voice_settings", "pronunciation_dictionary_locators",
  "seed",
  "previous_text", "next_text", "apply_text_normalization", "apply_language_text_normalization", "audio_effects",
  "use_pvc_as_ivc", "optimize_streaming_latency", "output_format"];
export const TOOL_SPECS: Record<ToolKey, ToolSpec> = {
  tts: { path: ["/v1/text-to-speech/{voice_id}"], known: SPEAK },
  dialogue: { path: ["/v1/text-to-dialogue"], known: [...SPEAK, "inputs", "settings", "future_text"] },
  speak: { path: ["/v1/text-to-speech/{voice_id}/stream"], known: SPEAK },
  stt: { path: ["/v1/speech-to-text"], known: ["model_id", "file", "source_url", "language_code", "tag_audio_events",
    "num_speakers",
    "timestamps_granularity", "diarize", "diarization_threshold", "additional_formats", "file_format",
      "transcript_edit",
    "entity_detection", "entity_redaction", "entity_redaction_mode", "no_verbatim", "keyterms", "seed", "temperature",
    "use_speaker_library", "detect_speaker_roles", "multichannel_output_style", "use_multi_channel"] },
  live: { path: [], known: [] },
  agent: { path: ["/v1/convai/realtime/client_secrets"], known: ["session", "expires_after"] },
  sfx: { path: ["/v1/sound-generation"], model: "model_id",
    known: ["text", "model_id", "duration_seconds", "prompt_influence", "loop", "output_format"] },
  music: { path: ["/v1/music"], model: "model_id", known: ["prompt", "generation_mode", "music_prompt", "lyrics_text",
    "composition_plan", "music_length_ms", "model_id", "seed", "force_instrumental", "respect_sections_durations",
    "store_for_inpainting", "output_format"] },
  videoMusic: { path: ["/v1/music/video-to-music"], model: "model_id",
    known: ["videos", "description", "tags", "model_id", "add_sfx", "finetune_strength", "separate_tracks",
      "output_format"] },
  stems: { path: ["/v1/music/stem-separation"], model: "stem_variation_id", known: ["file", "stem_variation_id",
    "output_format"] },
  isolate: { path: ["/v1/audio-isolation"], known: ["audio", "file_format"] },
  changer: { path: ["/v1/voice-changer/{voice_id}", "/v1/speech-to-speech/{voice_id}"],
    known: ["audio", "model_id", "voice_settings", "seed", "remove_background_noise", "file_format",
      "optimize_streaming_latency", "output_format"] },
  design: { path: ["/v1/text-to-voice/design"], model: "model_id", known: ["voice_description", "model_id", "text",
    "auto_generate_text", "loudness", "seed", "guidance_scale", "stream_previews", "output_format", "should_enhance",
    "prompt_strength"] },
  remix: { path: ["/v1/text-to-voice/{voice_id}/remix"], model: "model_id", known: ["voice_description", "model_id",
    "text",
    "auto_generate_text", "loudness", "seed", "guidance_scale", "stream_previews", "output_format",
    "prompt_strength"] },
  dub: { path: ["/v1/dubbing"], known: ["file", "csv_file", "foreground_audio_file", "background_audio_file", "name",
    "source_lang",
    "target_lang", "target_accent", "num_speakers", "watermark", "start_time", "end_time", "highest_resolution",
    "drop_background_audio", "use_profanity_filter", "dubbing_studio", "disable_voice_cloning", "mode", "csv_fps"] },
  podcast: { path: ["/v1/studio/podcasts"], known: ["model_id", "mode", "source", "quality_preset", "duration_scale",
    "language",
    "intro", "outro", "instructions_prompt", "highlights", "apply_text_normalization"] },
  book: { path: ["/v1/studio/projects"], known: ["name", "default_title_voice_id", "default_paragraph_voice_id",
    "default_model_id",
    "from_document", "from_content_json", "quality_preset", "title", "author", "description", "genres",
      "target_audience", "language",
    "content_type", "original_publication_date", "mature_content", "isbn_number", "acx_volume_normalization",
      "volume_normalization",
    "fiction", "apply_text_normalization", "auto_convert", "auto_assign_voices", "source_type", "voice_settings",
    "create_publishing_read", "pronunciation_dictionary_locators"] },
  native: { path: ["/v1/audio-native"], known: ["name", "image", "author", "title", "small", "text_color",
    "background_color",
    "sessionization", "voice_id", "model_id", "file", "auto_convert", "apply_text_normalization",
    "pronunciation_dictionary_locators"] },
  align: { path: ["/v1/forced-alignment"], known: ["file", "text", "enabled_spooled_file"] },
};
export const TOOL_KEYS = Object.keys(TOOL_SPECS) as ToolKey[];
/** Công cụ đọc chữ: dùng chung danh sách model đọc văn bản. */
export const TTS_TOOLS: ToolKey[] = ["tts", "dialogue", "speak", "podcast", "book", "native"];

// Không bao giờ đưa ra và không bao giờ chuyển tiếp: gọi ngược ra ngoài, dữ liệu của người khác trong tài khoản dùng
// chung,
// khóa, độ ưu tiên, bộ lọc an toàn, địa chỉ mà ElevenLabs sẽ tự tải.
const BANNED = new RegExp("webhook|callback|cloud_?storage|workspace|logging|token|key(?!terms)|secret|priority|safety"
  + "|moderation|url|uri|base_?64|b64|session|authorization|user_id|x-fern", "i");
/** Tên trường bị cấm. Mọi *_id cũng bị cấm, trừ model và giọng: chúng có thể trỏ tới dữ liệu của người khác. */
export const banned = (name: string): boolean => BANNED.test(name)
  || (/_ids?$/i.test(name) && !/^(model|voice)_id$/.test(name));

// ---- đời, dòng và biến thể của một model, suy từ mã ----
export type Lineage = { family: string; ver: number[]; key: string };
const VER = /^v(\d+)(?:\.(\d+))?$/;
/**
 * eleven_flash_v2_5 → dòng "eleven_flash", đời [2, 5]. Biến thể (turbo, mini, medical…) nằm trong tên dòng, xếp theo
 * thứ
 * tự chữ cái, nên eleven_turbo_v2_5 và eleven_v4_turbo cùng một dòng. "realtime" sau số đời nghĩa là chép trực tiếp.
 */
export function lineage(id: string): Lineage | null {
  const parts = id.split("_"), at = parts.findIndex((p) => VER.test(p));
  if (at < 0) return null;
  const m = VER.exec(parts[at])!, ver = [Number(m[1]), Number(m[2] ?? 0)];
  let next = at + 1;
  if (m[2] === undefined && /^\d+$/.test(parts[next] ?? "")) ver[1] = Number(parts[next++]);
  const tail = parts.slice(next).map((p) => (p === "realtime" ? "live" : p));
  const head = parts.slice(0, at), first = head[0] ?? "";
  const family = [first, ...[...head.slice(1), ...tail].sort()].join("_");
  return { family, ver, key: `${family}@${ver.join(".")}` };
}
export const newer = (a: Lineage, b: Lineage) => a.ver[0] - b.ver[0] || a.ver[1] - b.ver[1];
/** Cùng dòng và đời cao hơn. */
export function isUpgrade(from: string, to: string): boolean {
  const a = lineage(from), b = lineage(to);
  return !!a && !!b && a.family === b.family && newer(b, a) > 0;
}
/** Chép trực tiếp hay chép tệp, theo mã. */
export const isLive = (id: string) => /(^|_)(live|realtime)(_|$)/.test(id);

const WORDS: Record<string, string> = { eleven: "Eleven", ttv: "Voice Design", sts: "Voice Changer", tts: "TTS",
  scribe: "Scribe" };
/** Tên để hiện khi hãng không đặt tên: eleven_flash_v2_5 → "Eleven Flash v2.5". */
export function prettyId(id: string): string {
  return id.replace(/_(\d+)(?=_|$)/g, ".$1").split("_").filter(Boolean)
    .map((w) => WORDS[w] ?? (VER.test(w) || /^v\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}

// ---- định dạng tải xuống ----
export type Format = { id: string; codec: string; rate: number; kbps: number; ext: string; mime: string; label: string;
  /** Gói thấp nhất theo mô tả của hãng, khi hãng có nói. */
  min: string };
const CODEC: Record<string, { name: string; ext: string; mime: string; order: number; note?: string }> = {
  mp3: { name: "MP3", ext: "mp3", mime: "audio/mpeg", order: 0 },
  wav: { name: "WAV", ext: "wav", mime: "audio/wav", order: 1 },
  opus: { name: "Opus", ext: "opus", mime: "audio/ogg", order: 2 },
  pcm: { name: "PCM", ext: "pcm", mime: "application/octet-stream", order: 3, note: "dữ liệu thô" },
  ulaw: { name: "μ-law", ext: "ulaw", mime: "application/octet-stream", order: 4, note: "cho điện thoại" },
  alaw: { name: "A-law", ext: "alaw", mime: "application/octet-stream", order: 5, note: "cho điện thoại" },
};
export const BASE_FORMAT = "mp3_44100_128";
const kHz = (hz: number) => (hz === 22050 ? "22" : hz === 11025 ? "11" : String(hz / 1000).replace(".", ","));
/** mp3_44100_192 → "MP3 44,1 kHz · 192 kbps". null khi tên không theo mẫu hay kiểu nén lạ: không đưa ra. */
export function parseFormat(id: string): Format | null {
  const m = /^([a-z0-9]+)_(\d{4,6})(?:_(\d{2,3}))?$/.exec(id), c = m && Object.hasOwn(CODEC, m[1]) ? CODEC[m[1]] : null;
  if (!m || !c) return null;
  const rate = Number(m[2]), kbps = Number(m[3] ?? 0);
  const min = m[1] === "mp3" && kbps >= 192 ? "creator" : (m[1] === "pcm" || m[1] === "wav") && rate >= 44_100 ? "pro"
    : "free";
  const label = `${c.name} ${kHz(rate)} kHz${kbps ? ` · ${kbps} kbps` : ""}${c.note ? ` (${c.note})` : ""}`;
  return { id, codec: m[1], rate, kbps, ext: c.ext, mime: c.mime, label, min };
}
/** Xếp để chọn: định dạng thường dùng trước, rồi theo kiểu nén, chất lượng cao trước. */
export const sortFormats = (l: Format[]): Format[] => [...l].sort((a, b) =>
  Number(b.id === BASE_FORMAT) - Number(a.id === BASE_FORMAT)
  || CODEC[a.codec].order - CODEC[b.codec].order || b.rate - a.rate || b.kbps - a.kbps);

// ---- nhãn tiếng Việt cho trường đã biết; trường lạ dùng chữ của hãng, máy chủ dịch một lần ----
type Lab = { vi: string; opts?: Record<string, string> };
export const FIELD_LABEL: Record<string, Lab> = {
  voice_changer_mode: { vi: "Kiểu bản thu", opts: { speech: "Lời nói", singing: "Hát" } },
  pitch_shift_semitones: { vi: "Cao độ (nửa cung)" },
  accent_strength: { vi: "Mức giữ giọng vùng miền" },
  melody_strength: { vi: "Mức bám giai điệu" },
  cadence_strength: { vi: "Mức bám nhịp nói" },
  target_accent: { vi: "Giọng vùng miền đích" },
  numbers_format: { vi: "Cách viết số", opts: { digits: "Chữ số (42)",
    words: "Bằng chữ (bốn mươi hai)" } },
  detect_speaker_roles: { vi: "Nhận vai người nói (tổng đài, khách)" },
  infer_speaker_names: { vi: "Đoán tên người nói từ câu chuyện" },
  quality: { vi: "Chất lượng so với đa dạng" },
  prompt_strength: { vi: "Mức bám mô tả" },
  should_enhance: { vi: "Để AI viết rõ thêm mô tả" },
  add_sfx: { vi: "Thêm tiếng động theo cảnh" },
  separate_tracks: { vi: "Tách riêng nhạc và tiếng động (ZIP)" },
  use_audio_as_reference: { vi: "Theo nhạc có sẵn trong video" },
  use_phonetic_names: { vi: "Phiên âm tên riêng trong lời" },
  sign_with_c2pa: { vi: "Ký nguồn gốc AI vào tệp (C2PA)" },
  video_file: { vi: "Video" }, audio_file: { vi: "Âm thanh thay thế" },
  file: { vi: "Tệp" }, text: { vi: "Văn bản" }, voice_id: { vi: "Giọng" },
  reference: { vi: "Ghi chú của bạn" }, version: { vi: "Phiên bản bộ đọc" },
};
/** Nhãn tiếng Anh của cùng các trường đó. */
export const FIELD_EN: Record<string, string> = {
  voice_changer_mode: "Recording type",
  pitch_shift_semitones: "Pitch (semitones)",
  accent_strength: "Accent strength",
  melody_strength: "Melody strength",
  cadence_strength: "Cadence strength",
  target_accent: "Target accent",
  numbers_format: "Numbers",
  detect_speaker_roles: "Detect speaker roles",
  infer_speaker_names: "Infer speaker names",
  quality: "Quality against variety",
  prompt_strength: "Prompt strength",
  should_enhance: "Enhance the description",
  add_sfx: "Add sound effects from the video",
  separate_tracks: "Separate music and effects (ZIP)",
  use_audio_as_reference: "Follow the video's own audio",
  use_phonetic_names: "Spell proper names phonetically",
  sign_with_c2pa: "Sign the file as AI-made (C2PA)",
  video_file: "Video",
  audio_file: "Replacement audio",
  file: "File",
  text: "Text",
  voice_id: "Voice",
  reference: "Your note",
  version: "Decoder version",
};
