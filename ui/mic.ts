"use client";
// Nơi duy nhất mở và tắt micro của cả app. Mỗi luồng micro gắn với một AbortSignal của nơi gọi: hủy tín hiệu thì track,
// AudioContext và phần đang mở dở đều đóng, kể cả khi người dùng bấm "Cho phép" SAU khi đã rời chỗ đó. Trước đây nơi
// gọi chỉ biết tắt khi đã cầm phiên trong tay, nên rời mục Speech hay ô soạn tin là micro vẫn gửi âm thanh lên hãng.

/** other: nơi khác vừa dùng micro; page: trang đóng hoặc bị ẩn đi; signout: đăng xuất, phiên hết hạn. */
export type MicWhy = "other" | "page" | "signout";
/** src: luồng micro đã nối vào ctx; chỉ có khi mở kèm AudioContext. */
export type Mic = {
  stream: MediaStream; ctx: AudioContext | null; src: MediaStreamAudioSourceNode | null; close: () => void;
};

const open = new Set<Mic>();
let owner: ((why: MicWhy) => void) | null = null;

/** Lỗi khi nơi gọi đã hủy (rời đi, bấm dừng lúc đang chờ quyền). Nơi gọi xét signal.aborted để khỏi báo người dùng. */
export const gone = () => Object.assign(new Error(), { name: "AbortError" });

/**
 * Nhận micro cho một nơi (đọc chính tả, chép trực tiếp, ghi âm, cuộc gọi, chế độ giọng nói). Mỗi lúc chỉ một nơi nghe:
 * nơi đang nghe nhận "other" và phải tự dừng. Gọi trước khi xin quyền. Trả về hàm nhả quyền (không dừng gì).
 */
export function takeMic(stop: (why: MicWhy) => void): () => void {
  const prev = owner;
  owner = stop;
  if (prev && prev !== stop) prev("other");
  return () => { if (owner === stop) owner = null; };
}

/** Tắt mọi micro đang mở. Nơi đang nghe được gọi trước để giữ lại lời đã chép, rồi mọi luồng còn sót bị đóng thẳng. */
export function releaseMics(why: MicWhy) {
  const stop = owner;
  owner = null;
  try { stop?.(why); } catch (e) { console.warn("[mic] nơi đang nghe không tự dừng được:", e); }
  for (const m of [...open]) m.close();
}

/**
 * Mở micro. rate: đặt thì kèm AudioContext (0: theo tần số của máy). lost: micro bị rút hay bị thu hồi quyền.
 * Ném AbortError khi signal đã hủy; lỗi ở bước nào cũng đóng phần đã mở rồi mới ném.
 */
export async function openMic(
  o: { audio?: MediaTrackConstraints | true; rate?: number; signal?: AbortSignal; lost?: () => void },
): Promise<Mic> {
  const { signal } = o;
  if (signal?.aborted) throw gone();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: o.audio ?? true });
  const tracks = stream.getTracks();
  const m: Mic = {
    stream, ctx: null, src: null,
    close: () => {
      if (!open.delete(m)) return;
      signal?.removeEventListener("abort", m.close);
      for (const t of tracks) { t.onended = null; t.stop(); }
      if (m.ctx && m.ctx.state !== "closed") {
        m.ctx.close().catch((e: Error) => console.debug("[mic] AudioContext đã đóng:", e.message));
      }
    },
  };
  open.add(m);
  if (signal?.aborted) { m.close(); throw gone(); }
  signal?.addEventListener("abort", m.close);
  // Track chỉ báo "ended" khi bên ngoài ngắt (rút micro, thu hồi quyền), không báo khi chính app gọi stop().
  for (const t of tracks) t.onended = () => { m.close(); o.lost?.(); };
  if (o.rate === undefined) return m;
  try {
    const Ctx = window.AudioContext
      || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    m.ctx = o.rate ? new Ctx({ sampleRate: o.rate }) : new Ctx();
    if (m.ctx.state === "suspended") await m.ctx.resume();
    if (!open.has(m)) throw gone();
    // Nối ở đây để lỗi cũng đóng micro: Firefox từ chối nối khi tần số của AudioContext khác tần số của máy, và lỗi đó
    // từng bay thẳng ra nơi gọi trong khi micro vẫn mở.
    m.src = m.ctx.createMediaStreamSource(stream);
    return m;
  } catch (e) {
    m.close();
    throw signal?.aborted ? gone() : e;
  }
}

const CAP = `class Cap extends AudioWorkletProcessor { process(i) { const c = i[0] && i[0][0];
  if (c) this.port.postMessage(c.slice(0)); return true; } } registerProcessor("cap", Cap);`;
/** Nối bộ lấy mẫu (Float32 từng khối) vào luồng micro. Lỗi thì đóng micro rồi mới ném. */
export async function tapMic(m: Mic): Promise<MessagePort> {
  const ctx = m.ctx!;
  const url = URL.createObjectURL(new Blob([CAP], { type: "application/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
    if (!open.has(m)) throw gone();
    const cap = new AudioWorkletNode(ctx, "cap");
    m.src!.connect(cap);
    return cap.port;
  } catch (e) {
    const was = open.has(m);
    m.close();
    throw was ? e : gone();
  } finally { URL.revokeObjectURL(url); }
}

// pagehide chạy cả khi đóng tab, tải lại lẫn khi trang vào bộ nhớ đệm lùi / tới (trang còn sống nhưng không ai thấy).
// Chuyển sang tab khác thì KHÔNG tắt: người dùng có thể đang chép lời một cuộc gọi ở tab kia, đèn micro vẫn sáng.
if (typeof window !== "undefined") window.addEventListener("pagehide", () => releaseMics("page"));
