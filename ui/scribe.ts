"use client";
// Nghe và chép lời trực tiếp bằng ElevenLabs Scribe v2 Realtime: máy chủ cấp khóa dùng một lần, trình duyệt gửi PCM 16 kHz
// qua WebSocket và nhận câu tạm (partial) rồi câu chốt (committed) ngay khi người nói ngừng. Dùng cho Chép lời trực tiếp,
// nhập bằng giọng nói trong khung chat và chế độ trò chuyện khi không mở được Eleven Realtime.
import type { LevelRef } from "./voicefx";
import { gone, openMic, tapMic, type Mic } from "./mic";
import { endHold } from "./livehold";

// onCommit nhận kèm ngôn ngữ ElevenLabs nhận ra cho câu đó ("vi", "en"…; null khi đã đặt ngôn ngữ cố định).
export type ScribeHandlers = { onPartial?: (t: string) => void; onCommit: (t: string, lang: string | null) => void; onError?: (msg: string) => void; onOpen?: () => void; onClose?: () => void };
/** stop(): tắt micro NGAY, chờ tối đa 0,9 giây để nhận câu chốt cuối. stop(true): đóng hết ngay, phần đang nghe dở
 *  thành câu chốt. Hủy signal: đóng hết, không gọi lại gì nữa (nơi gọi đã rời đi). */
export type Scribe = { stop: (now?: boolean) => void; pause: (on: boolean) => void };

const b64 = (bytes: Uint8Array) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const ERR: Record<string, string> = {
  quota_exceeded: "Đã hết giờ chép lời của gói ElevenLabs.", auth_error: "Phiên chép lời hết hạn, hãy bật lại micro.", rate_limited: "ElevenLabs đang giới hạn tốc độ, thử lại sau ít giây.",
  session_time_limit_exceeded: "Phiên chép lời đã đạt giới hạn thời gian.", resource_exhausted: "ElevenLabs đang quá tải, thử lại sau.", unaccepted_terms: "Tài khoản ElevenLabs cần đồng ý điều khoản trước khi chép lời trực tiếp.",
};

const TAIL_MS = 900, OPEN_MS = 15_000;

/** Có khóa ElevenLabs và quyền Speech thì trả về phiên chép lời; không thì null (nơi gọi tự dùng cách khác).
 *  Không truyền lang: ElevenLabs tự nhận ngôn ngữ từng câu (nói tiếng nào chép tiếng đó) và báo lại mã ngôn ngữ.
 *  Ném AbortError khi signal bị hủy trong lúc đang mở. */
export async function startScribe(
  o: { lang?: string; level?: LevelRef; keyterms?: string[]; signal?: AbortSignal }, h: ScribeHandlers,
): Promise<Scribe | null> {
  const { signal } = o;
  const r = await fetch("/api/speech/live/token", {
    method: "POST", headers: { "content-type": "application/json" }, body: "{}", signal,
  }).catch((e: Error) => {
    if (signal?.aborted) throw gone();
    console.warn("[scribe] không xin được khóa chép lời:", e.message);
    return null;
  });
  if (signal?.aborted) throw gone();
  if (!r?.ok) {
    const j = (await r?.json().catch(() => ({}))) as { error?: string; code?: string } | undefined;
    if (r && r.status !== 503 && r.status !== 403) h.onError?.(j?.error ?? "Không mở được chép lời trực tiếp.");
    return null;
  }
  const { token, url, hold } = (await r.json()) as { token: string; url: string; hold?: string };
  let finish: (why?: string) => void = () => {};
  const mic: Mic = await openMic({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    rate: 16000, signal,
    lost: () => finish("Micro vừa bị ngắt (bị rút ra hoặc bị chặn quyền). Lời đã chép vẫn còn."),
  }).catch((e: Error) => { endHold(hold, 0); throw e; });
  const ctx = mic.ctx!;
  const port = await tapMic(mic);
  const rate = ctx.sampleRate;
  const q = new URLSearchParams({ model_id: "scribe_v2_realtime", token, audio_format: `pcm_${rate}`, commit_strategy: "vad", vad_silence_threshold_secs: "0.8" });
  // Tự nhận ngôn ngữ: câu chốt kèm language_code chỉ có ở bản có mốc thời gian, nên lấy câu chốt từ bản đó (bỏ bản không có mốc để không gửi hai lần).
  const auto = !o.lang;
  if (o.lang) q.set("language_code", o.lang);
  else { q.set("include_language_detection", "true"); q.set("include_timestamps", "true"); }
  for (const k of (o.keyterms ?? []).slice(0, 50)) q.append("keyterms", k);
  let ws: WebSocket;
  try { ws = new WebSocket(`${url}?${q}`); } catch (e) { mic.close(); endHold(hold, 0); throw e; }
  let sent = 0; // số mẫu đã gửi đi: hãng tính tiền theo âm thanh nhận được, không theo thời gian mở phiên
  let opened = false, closed = false, stopping = false, paused = false, pending = new Int16Array(0), partial = "";
  const live = () => ws.readyState === WebSocket.OPEN;
  const send = (pcm: Int16Array, commit = false) => {
    if (!live()) return;
    const audio = b64(new Uint8Array(pcm.buffer));
    sent += pcm.length;
    ws.send(JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: audio, commit, sample_rate: rate }));
  };
  port.onmessage = (e: MessageEvent<Float32Array>) => {
    if (stopping) return;
    const f = e.data;
    if (o.level) { let s = 0; for (let i = 0; i < f.length; i++) s += f[i] * f[i]; o.level.current = Math.min(1, Math.sqrt(s / f.length) * 6); }
    if (!live() || paused) return;
    const add = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) add[i] = Math.max(-32768, Math.min(32767, Math.round(f[i] * 32767)));
    const merged = new Int16Array(pending.length + add.length); merged.set(pending); merged.set(add, pending.length); pending = merged;
    if (pending.length >= rate / 10) { send(pending); pending = new Int16Array(0); }
  };
  // Micro tắt trước, kết nối đóng sau: chờ câu chốt cuối không được giữ micro mở thêm giây nào.
  const mute = () => {
    stopping = true;
    port.onmessage = null;
    mic.close();
    if (o.level) o.level.current = 0;
  };
  const shut = () => {
    if (!closed) endHold(hold, sent / rate);
    closed = true;
    mute();
    clearTimeout(slow); clearTimeout(tail);
    signal?.removeEventListener("abort", shut);
    if (ws.readyState < WebSocket.CLOSING) ws.close();
  };
  let tail: ReturnType<typeof setTimeout> | undefined;
  const slow = setTimeout(() => finish("Không nối được tới ElevenLabs để chép lời."), OPEN_MS);
  // Kết thúc có báo lại: chữ đang nghe dở mà hãng chưa kịp chốt vẫn là lời đã nói, giao lại như một câu chốt.
  finish = (why) => {
    if (closed) return;
    shut();
    if (partial.trim()) h.onCommit(partial.trim(), null);
    partial = "";
    h.onPartial?.("");
    if (why) h.onError?.(why);
    h.onClose?.();
  };
  signal?.addEventListener("abort", shut);
  ws.onopen = () => { opened = true; clearTimeout(slow); h.onOpen?.(); };
  ws.onmessage = (ev) => {
    if (closed) return;
    let m: { message_type?: string; text?: string; error?: string; language_code?: string | null };
    try { m = JSON.parse(String(ev.data)); } catch { return; } // không phải JSON: không phải sự kiện chép lời
    const t = m.message_type;
    if (t === "partial_transcript") { partial = m.text ?? ""; h.onPartial?.(partial); }
    else if (t === (auto ? "committed_transcript_with_timestamps" : "committed_transcript")) {
      partial = "";
      if (m.text?.trim()) h.onCommit(m.text.trim(), m.language_code ?? null);
      h.onPartial?.("");
    }
    else if (t === "committed_transcript" || t === "committed_transcript_with_timestamps") return;
    // Đang dừng thì hãng có thể chê mẩu cuối quá ngắn: người dùng đã bấm dừng, không phải lỗi cần báo.
    else if (t && t !== "session_started" && t !== "warning" && m.error && !stopping) {
      // Lỗi có tên trong ERR là phiên đã hỏng: tắt micro luôn, không chờ hãng tự đóng kết nối.
      if (ERR[t]) finish(ERR[t]); else h.onError?.(`Chép lời: ${m.error}`);
    }
  };
  ws.onclose = () => finish(!opened && !stopping ? "Không nối được tới ElevenLabs để chép lời." : undefined);
  return {
    stop: (nowOff) => {
      if (closed || (stopping && !nowOff)) return;
      if (nowOff || !live()) { finish(); return; }
      mute();
      send(pending.length ? pending : new Int16Array(rate / 20), true);
      pending = new Int16Array(0);
      tail = setTimeout(() => finish(), TAIL_MS);
    },
    pause: (v) => { paused = v; },
  };
}
