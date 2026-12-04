// Khung xem màn hình trực tiếp của trình duyệt Synchro (BrowserPane trong ui/codepanes.tsx, web và Synchro Desktop dùng
// chung): kết nối tới screen() của workspace (workspace/browser-core.mjs), giải mã video, vẽ, tự nối lại, gửi chuột /
// bánh xe. Không phụ thuộc React để công cụ đo (browser-bench) chạy đúng mã này.
//
// Nguyên tắc: không bao giờ vẽ một khung hỏng.
// - Mỗi khung video mang đầu khung riêng (giao thức v2, 14 byte): cờ khung khóa, số bộ nén (epoch), số thứ tự, cỡ
//   trang CSS, vị trí cuộn. Khung được vẽ đúng cỡ của chính nó, 1:1 (canvas = điểm ảnh của khung), không kéo giãn theo
//   khung xem; lúc đổi cỡ, khung cũ giữ nguyên tỉ lệ ở góc trên trái cho tới khi khung đúng cỡ tới.
// - Bộ giải mã: kiểm cấu hình trước (isConfigSupported); mỗi bộ giải mã một số, đầu ra của bộ cũ bị bỏ; khung của bộ
//   nén cũ bị bỏ; sau mọi lần mở lại chỉ giải mã từ khung khóa; hàng đợi giải mã quá 3 thì xin khung khóa và bỏ khung
//   tới khi có. Lỗi trong 60 giây: lần 1 xin khung khóa, lần 2 chuyển sang giải mã phần mềm (5 phút không lỗi thì thử
//   lại phần cứng), lần 3 quay về JPEG (máy chủ thử lại video sau 1 phút nếu lỗi là tạm).
// - Báo đã nhận (fa) khi khung đã giải mã xong (hoặc bị bỏ), kèm thời gian khung nằm ở máy này.
// - Nhịp vẽ: tối đa 3 khung đã giải mã chờ, mỗi nhịp làm tươi một khung; quá 2 khung chờ thì nhảy tới khung mới nhất.
// - Mất kết nối: tự nối lại (0; 0,25; 0,5; 1; 2; 4 giây rồi 5 giây một lần khi khung đang hiện), giữ hình cũ (mờ nhẹ,
//   nhãn "Đang nối lại…" sau 0,8 giây); 2 giây không nhận gì thì hỏi ping, 5 giây thì nối lại. Trang bị ẩn (tab nền,
//   cửa sổ thu nhỏ) 5 giây thì tạm dừng nhận hình, kết nối vẫn mở; hiện lại thì hình cũ mờ tới khi có khung mới.
// - Mạng nghẹt (bufferedAmount > 0 suốt 200 ms, hay 1 giây không nhận gì sau ping): bánh xe / rê chuột dồn lại gửi một
//   lần sau.
export type ScreenState = "connecting" | "open" | "retrying" | "closed";
export type ScreenMsg = { t: string; [k: string]: unknown };
export type ScreenOpts = {
  view: HTMLElement;
  canvas: HTMLCanvasElement;
  /** Địa chỉ WebSocket mới (vé mới) cho mỗi lần nối. */
  ticket: () => Promise<string>;
  /** Khung nhìn cố định (máy tính / máy tính bảng / điện thoại), null = theo cỡ khung xem. */
  viewport: () => { w: number; h: number; mobile?: boolean } | null;
  onState: (s: ScreenState) => void;
  onMsg: (j: ScreenMsg) => void;
  /** Khung hình đầu tiên của lần kết nối đã vẽ. */
  onShown: () => void;
  /** Sự kiện để đo / ghi lỗi (decerr, vopen, skip, dec, draw, recv…). */
  observe?: (e: Record<string, unknown>) => void;
  stats?: boolean;
};
// rt: lúc nhận khung (performance.now) — báo cho máy chủ khung đã nằm ở đây bao lâu trước khi giải mã xong.
type Hdr = { key: boolean; e: number; seq: number; w: number; h: number; y: number; rt?: number };
type Cfg = { codec: string; desc?: string; w: number; h: number; e: number };
type Dec = { d: VideoDecoder; id: number; e: number; ready: boolean; needKey: boolean; asked: boolean; ts: number;
  pend: Map<number, Hdr>; backlog: [Hdr, Uint8Array][] };

const RETRY = [0, 250, 500, 1000, 2000, 4000];
const b64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

export function createScreenView(o: ScreenOpts) {
  const { view, canvas } = o;
  const obs = (e: Record<string, unknown>) => o.observe?.(e);
  const cid = Math.random().toString(36).slice(2, 12);
  let ws: WebSocket | null = null, gen = 0, visible = false, disposed = false;
  let retries = 0, retryT: ReturnType<typeof setTimeout> | undefined, chipT: ReturnType<typeof setTimeout> | undefined;
  let lastRecv = 0, pinged = 0, everShown = false, shownThis = false;
  // Video
  // errAt: lúc bộ giải mã lỗi (chỉ tính lỗi trong 60 giây gần đây); soft: đang giải mã phần mềm (từ softAt).
  let vmode = false, v2 = false, dec: Dec | null = null, decN = 0, errAt: number[] = [], soft = false, softAt = 0;
  // paused: trang bị ẩn quá 5 giây, đã xin máy chủ thôi gửi hình (kết nối vẫn mở).
  let paused = false;
  const q: { f: VideoFrame; h: Hdr }[] = [];
  let raf = 0;
  // Cỡ trang CSS của khung đang hiện (tọa độ chuột); cỡ của khung JPEG / video bản cũ đến từ tin JSON.
  let cur = { w: 0, h: 0 }, legacy = { w: 0, h: 0, y: 0 };
  // JPEG
  let jpegNext: Blob | null = null, jpegBusy = false;
  // Thao tác
  type Timer = ReturnType<typeof setTimeout> | undefined;
  let wheelAcc: { x: number; y: number; dx: number; dy: number } | null = null, wheelRaf = 0, wheelT: Timer;
  let moveEv: Record<string, unknown> | null = null, moveRaf = 0, moveT: Timer, bufSince = 0;

  const raw = (s: WebSocket | null, j: Record<string, unknown>) => {
    if (s?.readyState === 1) s.send(JSON.stringify(j));
  };
  const send = (j: Record<string, unknown>) => raw(ws, j);
  // Báo đã nhận; d: ms khung nằm ở máy này (chờ giải mã) — máy chủ trừ ra khi đo mạng, máy bận không bị coi là mạng
  // chậm.
  const ack = (s: WebSocket, seq?: number, rt?: number) => raw(s, seq == null ? { t: "fa" }
    : { t: "fa", s: seq, ...(rt ? { d: Math.round(performance.now() - rt) } : {}) });

  // ---------------------------------------------------------------- vẽ
  // Canvas = điểm ảnh của khung; máy chủ đã hạ mật độ (khung rất lớn, mạng chậm) thì canvas theo điểm ảnh màn hình, vẽ
  // phóng mượt.
  type Size = { w: number; h: number };
  const paint = (src: CanvasImageSource, pw: number, ph: number, css: Size, kind: string, h?: Hdr) => {
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const lw = Math.round(css.w * dpr), up = pw < lw - 1;
    const bw = up ? lw : pw, bh = up ? Math.round(css.h * dpr) : ph;
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    if (cur.w !== css.w || cur.h !== css.h) { cur = { w: css.w, h: css.h }; canvas.style.width = `${css.w}px`; }
    const g = canvas.getContext("2d", { alpha: false });
    if (!g) return;
    if (up) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(src, 0, 0, bw, bh); }
    else g.drawImage(src, 0, 0);
    obs({ k: "draw", kind, ts: h?.seq, y: h?.y, cw: bw, ch: bh, css: css.w, cssH: css.h });
    if (canvas.dataset.stale) delete canvas.dataset.stale;
    if (!shownThis) { shownThis = everShown = true; o.onShown(); }
  };
  const present = () => {
    raf = 0;
    if (q.length > 2) while (q.length > 1) { q.shift()!.f.close(); obs({ k: "replaced" }); }
    const it = q.shift();
    if (!it) return;
    paint(it.f, it.f.displayWidth, it.f.displayHeight, { w: it.h.w, h: it.h.h }, "v", it.h);
    it.f.close();
    if (q.length) raf = requestAnimationFrame(present);
  };
  const drawJpeg = () => {
    if (jpegBusy || !jpegNext) return;
    const blob = jpegNext; jpegNext = null; jpegBusy = true;
    const css = { ...legacy };
    createImageBitmap(blob).then((bmp) => requestAnimationFrame(() => {
      paint(bmp, bmp.width, bmp.height, css.w ? css : { w: bmp.width, h: bmp.height }, "jpeg");
      bmp.close(); jpegBusy = false; drawJpeg();
    })).catch((e) => { obs({ k: "jpegerr", e: String(e) }); jpegBusy = false; drawJpeg(); });
  };

  // ---------------------------------------------------------------- giải mã
  const dropQueue = () => { for (const it of q.splice(0)) it.f.close(); cancelAnimationFrame(raf); raf = 0; };
  const closeDec = (s?: WebSocket | null) => {
    const D = dec;
    dec = null;
    if (!D) return;
    // Khung đã gửi vào bộ giải mã mà chưa ra: báo đã nhận để máy chủ không chờ chúng mãi.
    if (s) { for (const h of D.pend.values()) ack(s, h.seq, h.rt); for (const [h] of D.backlog) ack(s, h.seq, h.rt); }
    try { if (D.d.state !== "closed") D.d.close(); } catch (e) { obs({ k: "err", where: "close", e: String(e) }); }
  };
  const vclose = () => { closeDec(); dropQueue(); vmode = false; };
  const askKey = (s: WebSocket, D: Dec) => { if (!D.asked) { D.asked = true; raw(s, { t: "vkey", e: D.e }); } };
  const openDec = (s: WebSocket, c: Cfg) => {
    closeDec(s);
    vmode = true;
    // Giải mã phần mềm 5 phút không lỗi: thử lại phần cứng (nhẹ hơn cho máy).
    if (soft && performance.now() - Math.max(softAt, errAt.at(-1) ?? 0) > 300_000) soft = false;
    const id = ++decN;
    const config: VideoDecoderConfig = { codec: c.codec, optimizeForLatency: true,
      ...(c.desc ? { description: b64(c.desc) } : {}),
      ...(soft ? { hardwareAcceleration: "prefer-software" as const } : {}) };
    const fail = (e: unknown) => {
      if (dec?.id !== id) return;
      obs({ k: "decerr", e: String((e as Error)?.message ?? e) });
      const D = dec;
      closeDec(s);
      dropQueue();
      // Lỗi lần 1: xin khung khóa; lần 2: giải mã phần mềm (bộ giải mã phần cứng có lỗi sau khi mở lại); lần 3: JPEG.
      // Chỉ đếm lỗi trong 60 giây gần đây: vài lỗi lẻ tẻ cách nhau hàng giờ (GPU khởi động lại sau khi máy ngủ, cửa sổ
      // chuyển sang màn hình khác) không đẩy cả phiên xuống JPEG.
      const now = performance.now();
      errAt = errAt.filter((t) => now - t < 60_000);
      errAt.push(now);
      // Khung video còn trên đường tới vẫn được báo nhận và bỏ (không có bộ giải mã) cho tới khi máy chủ báo đã chuyển
      // sang JPEG.
      if (errAt.length >= 3) { errAt = []; raw(s, { t: "novideo" }); return; }
      if (errAt.length === 2) { soft = true; softAt = now; }
      raw(s, { t: "vkey", e: D?.e ?? c.e });
    };
    const d = new VideoDecoder({
      output: (f) => {
        const D = dec;
        if (!D || D.id !== id || ws !== s) { f.close(); return; }
        let h: Hdr | undefined;
        for (const [t, x] of D.pend) {
          if (t > f.timestamp) break;
          D.pend.delete(t); ack(s, x.seq, x.rt);
          if (t === f.timestamp) h = x;
        }
        obs({ k: "dec", ts: f.timestamp, q: d.decodeQueueSize, replaced: q.length > 0 });
        q.push({ f, h: h ?? { key: false, e: D.e, seq: -1, w: cur.w, h: cur.h, y: 0 } });
        while (q.length > 3) { q.shift()!.f.close(); obs({ k: "replaced" }); }
        if (!raf) raf = requestAnimationFrame(present);
      },
      error: fail,
    });
    dec = { d, id, e: c.e, ready: false, needKey: true, asked: false, ts: 0, pend: new Map(), backlog: [] };
    obs({ k: "vopen", codec: c.codec, soft });
    VideoDecoder.isConfigSupported(config).then((r) => {
      if (dec?.id !== id) return;
      // Chỉ để ghi lại (observe), không hiện cho người dùng.
      if (!r.supported) throw new Error(`unsupported ${c.codec}`);
      d.configure(config);
      const D = dec;
      D.ready = true;
      for (const [h, data] of D.backlog.splice(0)) feed(s, h, data);
    }).catch((e) => {
      if (dec?.id !== id) return;
      obs({ k: "decerr", e: String((e as Error)?.message ?? e) });
      closeDec(s); vmode = false; raw(s, { t: "novideo" });
    });
  };
  const feed = (s: WebSocket, h: Hdr, data: Uint8Array) => {
    const D = dec;
    if (!D || (v2 && D.e !== h.e)) { if (v2) ack(s, h.seq, h.rt); obs({ k: "skip", why: "epoch" }); return; }
    if (!D.ready) { D.backlog.push([h, data]); return; }
    if (D.needKey && !h.key) { if (v2) ack(s, h.seq, h.rt); obs({ k: "skip", why: "needkey" }); return; }
    if (D.d.decodeQueueSize > 3) {
      if (v2) ack(s, h.seq, h.rt);
      D.needKey = true; askKey(s, D); obs({ k: "skip", why: "queue" });
      return;
    }
    D.needKey = false;
    const ts = (D.ts += 33_333);
    D.pend.set(ts, h);
    try { D.d.decode(new EncodedVideoChunk({ type: h.key ? "key" : "delta", timestamp: ts, data })); }
    catch (e) {
      obs({ k: "decerr", e: String(e) });
      D.pend.delete(ts); if (v2) ack(s, h.seq, h.rt);
      D.needKey = true; askKey(s, D);
    }
  };
  const onBin = (s: WebSocket, b: ArrayBuffer) => {
    const u8 = new Uint8Array(b);
    obs({ k: "recv", bytes: b.byteLength, key: vmode ? u8[0] & 1 : -1 });
    if (!vmode) { ack(s); jpegNext = new Blob([b], { type: "image/jpeg" }); drawJpeg(); return; }
    if (v2) {
      if (u8.length < 15) return;
      const dv = new DataView(b);
      const h: Hdr = { key: (u8[0] & 1) === 1, e: u8[1], seq: dv.getUint32(2, true),
        w: dv.getUint16(6, true), h: dv.getUint16(8, true), y: dv.getInt32(10, true) / 10, rt: performance.now() };
      return feed(s, h, u8.subarray(14));
    }
    // Máy chủ bản cũ: 1 byte cờ, báo nhận ngay như trước.
    ack(s);
    if (u8.length >= 2) feed(s, { key: (u8[0] & 1) === 1, e: -1, seq: -1, ...legacy }, u8.subarray(1));
  };

  // ---------------------------------------------------------------- kết nối
  const wantOpen = () => visible && !disposed;
  const sizeMsg = () => {
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const vid = typeof VideoDecoder === "function";
    const base = { t: "size", dpr, bin: true, fa: true, vid, v: 2, cid, ...(o.stats ? { stats: true } : {}) };
    const v = o.viewport();
    if (v) return { ...base, w: v.w, h: v.h, mobile: !!v.mobile };
    const r = view.getBoundingClientRect();
    return r.width > 50 ? { ...base, w: Math.round(r.width), h: Math.round(r.height) } : null;
  };
  const sendSize = () => { const m = sizeMsg(); if (m) send(m); };
  const lost = (s: WebSocket) => {
    if (ws !== s) return;
    ws = null;
    obs({ k: "closed" });
    vclose(); v2 = false; errAt = [];
    if (!wantOpen()) return;
    clearTimeout(chipT);
    chipT = setTimeout(() => { if (!ws || ws.readyState !== 1) o.onState(retries >= 5 ? "closed" : "retrying"); }, 800);
    retry();
  };
  const retry = () => {
    clearTimeout(retryT);
    if (!wantOpen()) return;
    const n = retries++;
    if (retries === 5) o.onState("closed");
    retryT = setTimeout(open, n < RETRY.length ? RETRY[n] : 5000);
  };
  const open = async () => {
    clearTimeout(retryT);
    if (!wantOpen()) return;
    const my = ++gen;
    const old = ws; ws = null; old?.close();
    vclose();
    if (!everShown) o.onState("connecting");
    obs({ k: "connect" });
    let url: string;
    try { url = await o.ticket(); }
    catch (e) { obs({ k: "ticketerr", e: String((e as Error)?.message ?? e) }); if (my === gen) retry(); return; }
    if (my !== gen || !wantOpen()) return;
    const s = new WebSocket(url);
    s.binaryType = "arraybuffer";
    ws = s;
    lastRecv = performance.now(); pinged = 0; shownThis = false;
    let heard = false;
    s.onopen = () => {
      if (ws !== s) return s.close();
      clearTimeout(chipT);
      obs({ k: "open" });
      o.onState("open");
      const m = sizeMsg(); if (m) raw(s, m);
      if (paused) raw(s, { t: "pause", on: true });
    };
    s.onmessage = (e) => {
      if (ws !== s) return;
      lastRecv = performance.now(); pinged = 0;
      // Đếm lại số lần nối chỉ khi máy chủ đã trả lời (mở được kết nối chưa chắc phía sau đã sống).
      if (!heard) { heard = true; retries = 0; }
      if (typeof e.data !== "string") return onBin(s, e.data as ArrayBuffer);
      let j: ScreenMsg;
      try { j = JSON.parse(String(e.data)); } catch { return; } // máy chủ chỉ gửi JSON; tin hỏng thì bỏ
      if (j.t === "pong") return;
      if (j.t === "video") {
        if (j.off || !j.codec || typeof VideoDecoder !== "function") { vclose(); return; }
        v2 = typeof j.e === "number";
        legacy = { w: Number(j.w) || 0, h: Number(j.h) || 0, y: legacy.y };
        openDec(s, { codec: String(j.codec), desc: typeof j.desc === "string" ? j.desc : undefined,
          w: Number(j.w) || 0, h: Number(j.h) || 0, e: v2 ? Number(j.e) : -1 });
        return;
      }
      if (j.t === "meta") { legacy = { ...legacy, w: Number(j.w) || 0, h: Number(j.h) || 0 }; return; }
      if (j.t === "pos") { legacy = { ...legacy, y: Number(j.y) || 0 }; return; }
      if (j.t === "frame" && typeof j.data === "string") {
        legacy = { ...legacy, w: Number(j.w) || 0, h: Number(j.h) || 0 };
        jpegNext = new Blob([b64(j.data)], { type: "image/jpeg" }); drawJpeg();
        return;
      }
      if (j.t === "stats") obs({ ...j, k: "stats" });
      o.onMsg(j);
    };
    s.onclose = () => lost(s);
  };
  // Còn sống: 2 giây không nhận gì thì hỏi, 5 giây thì nối lại (mạng chết lặng — TCP vẫn mở mà không còn gì đi qua).
  const live = setInterval(() => {
    const s = ws;
    if (!s || s.readyState !== 1) return;
    const idle = performance.now() - lastRecv;
    // Tạm dừng (trang ẩn): máy chủ không gửi gì, đồng hồ của trang ẩn chạy thưa — không coi là chết.
    if (paused) return;
    if (idle > 5000 && wantOpen()) { obs({ k: "dead" }); s.close(); lost(s); return; }
    if (idle > 2000 && !pinged) { pinged = performance.now(); raw(s, { t: "ping" }); }
    if (s.bufferedAmount > 0) bufSince ||= performance.now(); else bufSince = 0;
  }, 250);
  // Mạng nghẹt: bánh xe / rê chuột chờ, dồn thành một lần gửi khi thông.
  const choked = () => {
    const s = ws, now = performance.now();
    if (!s) return false;
    return (s.bufferedAmount > 0 && bufSince > 0 && now - bufSince > 200) || (pinged > 0 && now - pinged > 1000);
  };
  const flushWheel = () => {
    wheelRaf = 0; wheelT = undefined;
    if (choked()) { wheelT = setTimeout(flushWheel, 50); return; }
    const w = wheelAcc; wheelAcc = null;
    if (w) send({ t: "wheel", ...w });
  };
  const flushMove = () => {
    moveRaf = 0; moveT = undefined;
    if (choked()) { moveT = setTimeout(flushMove, 50); return; }
    const m = moveEv; moveEv = null;
    if (m) send(m);
  };

  // ---------------------------------------------------------------- chuột, bánh xe, cỡ khung
  const pt = (cx: number, cy: number) => {
    const r = canvas.getBoundingClientRect();
    if (!cur.w || !r.width) return { x: 0, y: 0 };
    return { x: Math.round(((cx - r.left) / r.width) * cur.w), y: Math.round(((cy - r.top) / r.height) * cur.h) };
  };
  const wheel = (e: WheelEvent) => {
    if (o.viewport() && e.shiftKey) return;
    e.preventDefault();
    const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
    const p = pt(e.clientX, e.clientY), a = wheelAcc;
    wheelAcc = { ...p, dx: (a?.dx ?? 0) + e.deltaX * k, dy: (a?.dy ?? 0) + e.deltaY * k };
    obs({ k: "wheel", dy: e.deltaY * k });
    if (!wheelRaf && !wheelT) wheelRaf = requestAnimationFrame(flushWheel);
  };
  view.addEventListener("wheel", wheel, { passive: false });
  // Đổi cỡ: gửi ngay ở lần đổi đầu (máy chủ bắt đầu chụp cỡ mới sớm nhất), rồi thêm một lần 100 ms sau lần đổi cuối.
  let sizeT: ReturnType<typeof setTimeout> | undefined, sizeAt = 0, dprSeen = window.devicePixelRatio || 1;
  const resized = () => {
    if (o.viewport()) return;
    const now = performance.now();
    if (now - sizeAt > 150) sendSize();
    sizeAt = now;
    clearTimeout(sizeT);
    sizeT = setTimeout(() => { sizeAt = 0; sendSize(); }, 100);
  };
  const ro = new ResizeObserver((es) => {
    // Mật độ điểm ảnh đổi (kéo cửa sổ sang màn hình khác, phóng to trang): devicePixelContentBoxSize cho biết ngay khi
    // có.
    const e = es[0], dp = e?.devicePixelContentBoxSize?.[0], cb = e?.contentBoxSize?.[0];
    if (dp && cb?.inlineSize) {
      const d = dp.inlineSize / cb.inlineSize;
      if (Math.abs(d - dprSeen) > 0.01) { dprSeen = d; sendSize(); return; }
    }
    resized();
  });
  // Safari cũ không có hộp điểm ảnh thiết bị: theo dõi hộp nội dung thường.
  try { ro.observe(view, { box: "device-pixel-content-box" }); } catch { ro.observe(view); }
  // matchMedia chỉ báo một lần cho mỗi mật độ: tạo lại sau mỗi lần đổi để bắt được lần sau.
  let mq: MediaQueryList | null = null;
  const dprChange = () => { dprSeen = window.devicePixelRatio || 1; sendSize(); watchDpr(); };
  const watchDpr = () => {
    mq?.removeEventListener?.("change", dprChange);
    mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mq.addEventListener?.("change", dprChange);
  };
  watchDpr();
  // Trang của khung xem bị ẩn (tab nền, cửa sổ Synchro Desktop thu nhỏ) 5 giây: giữ kết nối, xin máy chủ thôi gửi
  // hình (Chrome thôi vẽ khi không còn ai xem). Hiện lại: xin hình mới; hình cũ mờ đi tới khi khung mới vẽ xong (trước
  // đây ngắt hẳn, hiện lại thì hình cũ đứng 0,2–0,7 giây như thật trong lúc nối lại).
  let hideT: ReturnType<typeof setTimeout> | undefined;
  const vis = () => {
    clearTimeout(hideT);
    if (document.hidden) {
      hideT = setTimeout(() => { paused = true; send({ t: "pause", on: true }); obs({ k: "dochidden" }); }, 5000);
      return;
    }
    if (!paused) return;
    paused = false;
    if (everShown) canvas.dataset.stale = "1";
    lastRecv = performance.now(); pinged = 0;
    if (ws && ws.readyState === 1) send({ t: "pause", on: false });
    else if (wantOpen()) { retries = 0; open(); }
  };
  document.addEventListener("visibilitychange", vis);
  // Trang ẩn ngay từ đầu (Synchro Desktop mở khi màn hình tắt, tab mở ở nền): không có sự kiện đổi nào — xét luôn.
  vis();
  const online = () => { if (wantOpen() && (!ws || ws.readyState > 1)) { retries = 0; open(); } };
  window.addEventListener("online", online);
  const stop = () => {
    gen++; clearTimeout(retryT); clearTimeout(chipT);
    const s = ws; ws = null; s?.close();
    vclose();
  };

  return {
    /** Khung đang hiện (nhận hình) hay ẩn (ngắt để tiết kiệm băng thông và CPU của máy chủ). */
    setVisible(v: boolean) { if (v === visible) return; visible = v; if (v) { retries = 0; open(); } else stop(); },
    /** Nối lại ngay (nút Kết nối lại). */
    connect() { retries = 0; open(); },
    send,
    sendSize,
    pt,
    /** Cỡ trang CSS của khung đang hiện. */
    frame: () => cur,
    /** Rê chuột: tối đa một lần mỗi nhịp làm tươi; bấm / nhả / phím gửi ngay (sau vị trí chuột mới nhất). */
    move(ev: Record<string, unknown>) {
      moveEv = ev;
      if (!moveRaf && !moveT) moveRaf = requestAnimationFrame(flushMove);
    },
    input(ev: Record<string, unknown>) {
      cancelAnimationFrame(moveRaf); clearTimeout(moveT); moveRaf = 0; moveT = undefined;
      if (moveEv) send(moveEv);
      moveEv = null;
      send(ev);
    },
    dispose() {
      disposed = true; stop(); clearInterval(live); clearTimeout(hideT); clearTimeout(sizeT);
      ro.disconnect(); mq?.removeEventListener?.("change", dprChange);
      view.removeEventListener("wheel", wheel);
      document.removeEventListener("visibilitychange", vis); window.removeEventListener("online", online);
      cancelAnimationFrame(wheelRaf); clearTimeout(wheelT); cancelAnimationFrame(moveRaf); clearTimeout(moveT);
    },
  };
}
export type ScreenView = ReturnType<typeof createScreenView>;
