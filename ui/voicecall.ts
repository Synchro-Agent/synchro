"use client";
// Cuộc gọi giọng nói nối tiếp (khi không mở được Eleven Realtime, ví dụ khóa chưa có quyền convai_write):
// ElevenLabs Scribe nghe và tự nhận ngôn ngữ từng câu → model chat của Synchro (gói hoặc khóa API, chọn tự động) trả lời
// đúng ngôn ngữ đó → giọng ElevenLabs đọc. Cùng cách gọi với startRealtime (RtHandlers) để nơi dùng chỉ đổi hàm khởi động.
import type { LevelRef } from "./voicefx";
import type { RtHandlers } from "./realtime";
import { startMicLevel } from "./voicefx";
import { startScribe, type Scribe } from "./scribe";
import { speakAI, type Speaking } from "./speak";
import { createVad } from "./vad";
import { toSpeech } from "./voiceflow";
import { orchTag, watchOrch } from "./orchwatch";
import { tr } from "./i18n";

type Opts = {
  /** Hướng dẫn của agent (tính cách, nhiệm vụ). */
  system: string; greet?: string; voice?: string; speed?: number;
  micLevel: LevelRef; outLevel: LevelRef; muted: () => boolean; barge?: () => boolean; maxSeconds?: number;
  /** Người gọi rời đi hay gác máy (kể cả khi còn đang chờ quyền micro): đóng hết, không gọi lại gì. */
  signal?: AbortSignal;
};
const VOICE_RULES = `Đây là cuộc trò chuyện bằng giọng nói. Luôn trả lời bằng đúng ngôn ngữ người dùng vừa nói (họ đổi tiếng thì đổi theo).
Nói tự nhiên như người thật, câu ngắn, thường 1 đến 3 câu; không dùng Markdown, danh sách, bảng, code hay đường dẫn; đọc số và ký hiệu theo cách người ta nói.`;

export async function startCascade(o: Opts, h: RtHandlers) {
  const history: { role: "user" | "assistant"; content: string }[] = [];
  let closed = false, busy = false, gen = 0;
  // Lời gọi của câu đang trả lời: gác máy hay câu mới thay câu này thì hủy, máy chủ dừng theo kết nối, không để cả
  // nhóm làm tiếp (tốn lượt gói, khóa API chung) cho câu trả lời không ai nghe.
  let pending: AbortController | null = null;
  const drop = () => { pending?.abort(); pending = null; };
  let out: Speaking | null = null;
  let scribe: Scribe | null = null;
  let stopBarge: (() => void) | null = null;
  const ear = new AbortController();
  const t0 = Date.now();

  const stopVoice = () => { out?.stop(); out = null; stopBarge?.(); stopBarge = null; };
  const listen = () => {
    if (closed) return;
    busy = false;
    if (scribe) scribe.pause(o.muted()); else void hear();
    h.onPhase("listen");
  };
  // Nói chen để ngắt: đo micro trong lúc đọc, người dùng nói thì dừng đọc và nghe tiếp.
  const watchBarge = async (my: number) => {
    if (!o.barge?.()) return;
    const vad = createVad({ floor: 0.18, calibMs: 500 });
    const mic = { current: 0 };
    let raf = 0, dead = false;
    // Đặt đường tắt TRƯỚC khi mở: câu đọc xong hay gác máy trong lúc micro đang mở thì micro đó vẫn phải đóng.
    const ac = new AbortController();
    stopBarge?.();
    stopBarge = () => { dead = true; cancelAnimationFrame(raf); ac.abort(); };
    const stop = await startMicLevel(mic, 1.5, ac.signal).catch((e: Error) => {
      if (!dead) console.warn("[voice] không đo được micro để nói chen:", e.message);
      return null;
    });
    if (!stop || dead) return;
    const tick = (t: number) => {
      if (dead) return;
      if (vad.feed(mic.current, t, o.outLevel.current) && gen === my) { stopVoice(); h.onCaption(""); listen(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };
  const say = async (text: string) => {
    const my = ++gen;
    h.onPhase("speak");
    h.onCaption(text);
    scribe?.pause(true);
    const v = await speakAI(toSpeech(text).join(" "), { voice: o.voice, speed: o.speed, level: o.outLevel });
    if (closed || gen !== my) { v?.stop(); return; }
    if (!v) { h.onError("Không đọc được bằng giọng ElevenLabs lúc này."); h.onCaption(""); listen(); return; }
    out = v;
    void watchBarge(my);
    await v.done;
    if (out === v) { out = null; stopBarge?.(); stopBarge = null; }
    if (!closed && gen === my) { h.onCaption(""); listen(); }
  };
  const reply = async (text: string) => {
    if (closed) return;
    if (o.maxSeconds && Date.now() - t0 > o.maxSeconds * 1000) { close(true); return; }
    busy = true;
    scribe?.pause(true);
    h.onUser(text);
    h.onPhase("think");
    history.push({ role: "user", content: text });
    type Out = { ok: boolean; j: { text?: string; error?: string } };
    // Lời gọi chờ kết quả ở làn việc ngắn như trước: câu đơn giản không chậm thêm. Câu nhờ nhiều phần có thể được chia
    // cho cả nhóm Orchestra (vài phút): nhóm bắt đầu thì nói một câu ngắn để người gọi biết phải chờ (ui/orchwatch.ts).
    // Gác máy hay ngắt thì hủy lời gọi, máy chủ dừng cả nhóm theo kết nối (không tốn thêm lượt gói, khóa API chung).
    const my = gen;
    const tag = orchTag("voice");
    const ac = new AbortController();
    pending = ac;
    let told = false;
    const end = watchOrch(tag, (s) => {
      if (told || s.off || closed || gen !== my) return;
      told = true;
      const line = tr("Việc này có nhiều phần, chờ mình một chút nhé.");
      h.onCaption(line);
      void speakAI(line, { voice: o.voice, speed: o.speed, level: o.outLevel }).then((v) => {
        if (closed || gen !== my) v?.stop(); else out = v;
      });
    });
    const r: Out = await fetch("/api/llm", {
      method: "POST", headers: { "content-type": "application/json" }, signal: ac.signal,
      body: JSON.stringify({
        model: "auto", effort: "low", system: `${o.system}\n\n${VOICE_RULES}`, messages: history.slice(-20),
        max_tokens: 400, orchTag: tag,
      }),
    }).then(async (x) => ({ ok: x.ok, j: await x.json().catch(() => ({})) })).catch((e: Error) => {
      if (!ac.signal.aborted) console.warn("[voice] lời gọi trả lời lỗi:", e.message);
      return { ok: false, j: {} };
    });
    void end();
    if (pending === ac) pending = null;
    if (told) stopVoice();
    // Gác máy, hay người gọi ngắt câu chờ để nói câu khác: câu trả lời này không còn ai nghe.
    if (closed || gen !== my) return;
    const answer = (r.j.text ?? "").trim();
    if (!r.ok || !answer) { history.pop(); h.onError(r.j.error ?? "Model chưa trả lời được, hãy nói lại."); listen(); return; }
    history.push({ role: "assistant", content: answer });
    // Như Realtime: đọc xong (hoặc bị ngắt) mới đưa cả lượt vào lời thoại, trong lúc đọc chỉ hiện phụ đề.
    await say(answer);
    if (!closed) h.onTurn(text, answer);
  };

  o.signal?.addEventListener("abort", () => { close(); ear.abort(); }, { once: true });
  if (o.signal?.aborted) ear.abort();
  const openEar = () => startScribe({ level: o.micLevel, signal: ear.signal }, {
    onPartial: (t) => { if (!busy && t) h.onUser(t); },
    onCommit: (t) => { if (!busy && !closed && t.trim()) void reply(t.trim()); },
    onError: (m) => h.onError(m),
    // Hãng đóng phiên nghe (thường vì im lặng lâu lúc đang nghĩ hay đọc): tới lượt nghe thì mở lại.
    onClose: () => { scribe = null; if (!closed && !busy && !out) void hear(); },
  });
  let heardAt = Date.now();
  // Vừa mở lại đã bị đóng, hay không mở lại được: kết thúc cuộc gọi, không đứng ở "Đang nghe" mà không nghe thấy gì.
  async function hear() {
    if (Date.now() - heardAt < 5000) { close(true); return; }
    heardAt = Date.now();
    const s = await openEar().catch((e: Error) => {
      if (!closed) console.warn("[voice] không mở lại được phiên nghe:", e.message);
      return null;
    });
    if (closed) return;
    if (!s) { close(true); return; }
    scribe = s;
    s.pause(o.muted() || busy || !!out);
  }
  scribe = await openEar();
  if (!scribe) throw new Error("Không mở được nghe bằng ElevenLabs Scribe.");

  // self: cuộc gọi tự kết thúc (hết thời lượng) thì báo onClose; nơi dùng tự đóng thì không báo lại.
  function close(self = false) {
    if (closed) return;
    closed = true; gen++;
    drop();
    stopVoice(); ear.abort(); scribe = null;
    if (self) h.onClose();
  }
  const greet = o.greet?.trim();
  if (greet) {
    history.push({ role: "assistant", content: greet });
    // Lời chào cũng là một lượt nói: không đưa vào lời thoại thì bản lưu bắt đầu từ câu của người gọi.
    void say(greet).then(() => { if (!closed) h.onTurn("", greet); });
  } else listen();

  return {
    close: () => close(),
    // Ngắt lúc đang đọc câu chờ của nhóm: câu mới thay câu đang làm, dừng lượt đó ở máy chủ.
    interrupt: () => { if (out) { gen++; drop(); stopVoice(); h.onCaption(""); listen(); } },
    /** Bật / tắt micro (đồng bộ với nút micro của nơi dùng). */
    sync: () => { if (!busy && !out) scribe?.pause(o.muted()); },
  };
}
