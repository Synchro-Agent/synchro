// Nhịp gửi hình video của trình duyệt Synchro theo mạng thật của người xem (workspace/browser-core.mjs screen()).
// - Đo băng thông G (byte / giây) từ chính các khung đã gửi: người xem báo đã nhận từng khung theo số thứ tự (seq),
//   mỗi lần báo cho một mẫu "đã giao bao nhiêu byte trong bao lâu" tính từ lúc đường truyền bắt đầu bận (như BBR),
//   nên khung xếp hàng sau khung khác không làm G thấp đi. G chỉ hạ khi 2 lần đo lớn riêng rẽ cùng nói thấp.
// - Cổng gửi: chỉ đưa khung mới vào bộ nén khi phần đang trên đường đi tới nơi trong 80 ms và tối đa 2 khung — mạng
//   chậm thì gửi ít khung hơn chứ không xếp hàng (trước đây 2 khung ~65 KB trên đường 2 Mbit/s mất 530–575 ms mới
//   tới, 600 kbit/s mất 2,2 giây).
// - Bậc chất lượng T0–T3: bậc thấp giới hạn cỡ khung (VBV của x264) và số khung / giây. Đổi bậc phải mở lại bộ nén
//   (một khung khóa): hạ bậc sau 2 giây dưới ngưỡng (ngay nếu dưới nửa), nâng lại sau 2 giây trên 1,5 lần ngưỡng,
//   hoặc thăm dò lên khi mọi khung đều tới nhanh.
// - Đứng đường (khung chưa được báo nhận quá 1 giây): ngừng gửi; khi thông lại chỉ gửi khung mới nhất.

// min: băng thông tối thiểu của bậc (byte / giây); vbv: trần tốc độ bit theo phần của G; fps: số khung tối đa / giây (0
// = không giới hạn);
// dpr: mật độ điểm ảnh tối đa của khung video; motion: được chụp 1,5x khi cuộn dài (chỉ khi CPU, không phải mạng, là
// giới hạn);
// qpmax: mức lượng tử cao nhất x264 được dùng. Trần VBV nhỏ mà không có qpmax thì khung đổi cả màn hình (cuộn) bị nén ở
// QP 51:
// x264 gần như bỏ qua mọi khối, hình là nửa cũ nửa mới nhòe nhoẹt và đứng nguyên như thế (đo ở 600 kbit/s: 25 khung
// hỏng liền,
// các khung sau chỉ 0,1 KB). Có qpmax thì khung lớn vượt trần một chút — tới chậm hơn nhưng luôn đúng hình, mờ hơn chứ
// không hỏng.
// Bậc thấp hạ cả mật độ điểm ảnh: khung đổi cả màn hình (cuộn nhanh) ở 2x nặng 100–300 KB dù nén mạnh (đo: QP 38 vẫn
// ~140 KB, 1,5x QP 42 ~65 KB),
// 1,5x còn ~56% số điểm ảnh, 1x còn 25%; đứng yên thì làm nét lại trong cùng mật độ đó.
export const TIERS = [
  { min: 750_000, vbv: 0, fps: 0, dpr: 2, motion: true, qpmax: 0 },
  { min: 250_000, vbv: 0.6, fps: 0, dpr: 2, motion: false, qpmax: 40 },
  { min: 100_000, vbv: 0.6, fps: 12, dpr: 1.5, motion: false, qpmax: 44 },
  { min: 0, vbv: 0.6, fps: 8, dpr: 1, motion: false, qpmax: 46 },
];
export const tierFor = (g) => (g > 0 ? Math.max(0, TIERS.findIndex((t) => g >= t.min)) : 0);
// Mẫu "lớn" (từ MIN_SAMPLE byte đã giao) đo được băng thông thật, kể cả khi thấp hơn trước. Mẫu nhỏ hơn (từ
// SMALL_SAMPLE byte, vd. khung gõ phím) gồm cả thời gian khứ hồi nên chỉ cho biết băng thông ÍT NHẤT bằng chừng đó: chỉ
// được nâng G, không bao giờ hạ G.
const MIN_SAMPLE = 12_000, SMALL_SAMPLE = 2_000, RTT_PROBE = 20_000;
// Mẫu nhỏ sống WINDOW_MS; mẫu lớn giữ tối đa BIG_KEEP_MS (2 lần gần nhất).
const WINDOW_MS = 2500, BIG_KEEP_MS = 10_000;
// Hạ G cần 2 lần đo lớn cùng nói thấp, cách nhau ít nhất EVENT_GAP_MS: mạng đứng 3 giây (hay máy người xem bận
// 0,6 giây) trả hết khung đang chờ cùng một lúc — đó là một lần, không đủ để hạ (trước đây một lần như thế hạ thẳng
// xuống T3 rồi mất hơn 80 giây mới nét lại).
const EVENT_GAP_MS = 150;
const GATE_MS = 80;
const STALL_MS = 1000;
const DOWN_MS = 2000, UP_MS = 2000;
// Thăm dò lên: ở bậc thấp, khung nhỏ không đo được băng thông cao. Mọi khung 2 giây qua đều tới nhanh (chỉ hơn khứ
// hồi thấp nhất PROBE_SLACK_MS) thì thử nâng một bậc; khung lớn của bậc mới tự xác nhận hoặc kéo xuống lại. Lần thử
// hỏng (bị hạ trong 10 giây) thì lần sau chờ gấp đôi, tối đa 1 phút.
const PROBE_MS = 4000, PROBE_MAX_MS = 60_000, PROBE_SLACK_MS = 40, PROBE_FAIL_MS = 10_000, PROBE_OK_MS = 20_000;

/**
 * Trạng thái nhịp gửi của một kết nối. initialG: băng thông đo được ở lần xem trước (bắt đầu ngay ở bậc hợp lý, khung
 * khóa đầu không vượt trần). now: đồng hồ (ms).
 */
export function createRate({ initialG = 0, now = () => Date.now() } = {}) {
  const fl = new Map(); // seq -> { at, bytes, d0, t0 }
  let delivered = 0, busyFrom = 0, bytesIn = 0, g = initialG > 0 ? initialG : 0;
  const bigs = [], smalls = [], acks = []; // { at, v } / { at, v } / { at, wire }
  let tier = tierFor(g), belowAt = 0, aboveAt = 0, lastSwitch = 0, minWire = Infinity, minWireAt = 0;
  // Khung nhỏ tới nhanh nhất (gửi khi đường trống) trong 10 giây: { w: ms tới nơi, b: byte } — ước khứ hồi nền.
  let fastest = null;
  let probeWait = PROBE_MS, probeAt = 0;
  const estimate = () => {
    const t = now();
    while (bigs.length && t - bigs[0].at > BIG_KEEP_MS) bigs.shift();
    const lastBig = bigs.at(-1)?.at ?? 0;
    while (smalls.length && (t - smalls[0].at > WINDOW_MS || smalls[0].at <= lastBig)) smalls.shift();
    let e = g;
    if (bigs.length >= 2) e = Math.max(bigs[0].v, bigs[1].v);
    else if (bigs.length === 1 && bigs[0].v > g) e = bigs[0].v;
    for (const x of smalls) e = Math.max(e, x.v);
    g = e;
  };
  const r = {
    get g() { return g; },
    get tier() { return tier; },
    get inflight() { return fl.size; },
    get bytesInFlight() { return bytesIn; },
    /** Tuổi (ms) của khung cũ nhất chưa được báo nhận, 0 nếu không có. */
    oldest() {
      let t = Infinity;
      for (const p of fl.values()) t = Math.min(t, p.at);
      return t === Infinity ? 0 : now() - t;
    },
    stalled() { return r.oldest() > STALL_MS; },
    /** Còn chỗ trên đường đi cho một khung nữa. */
    open() {
      if (fl.size >= 2 || r.stalled()) return false;
      return !g || !fl.size || (bytesIn / g) * 1000 <= GATE_MS;
    },
    sent(seq, bytes) {
      const t = now();
      if (!fl.size) busyFrom = t;
      fl.set(seq, { at: t, bytes, d0: delivered, t0: busyFrom });
      bytesIn += bytes;
    },
    /**
     * Người xem báo đã nhận khung seq (không có seq: khung cũ nhất — người xem bản cũ). clientMs: thời gian khung nằm
     * ở máy người xem trước khi được báo (chờ giải mã; máy bận thì dài) — trừ ra để máy chậm không bị tưởng là mạng
     * chậm. Trả về ms khung đi tới nơi.
     */
    ack(seq, clientMs = 0) {
      if (seq == null) seq = fl.keys().next().value;
      const p = fl.get(seq);
      if (!p) return null;
      fl.delete(seq);
      bytesIn -= p.bytes;
      const t = now(), at = t - Math.min(Math.max(0, Number(clientMs) || 0), t - p.at);
      delivered += p.bytes;
      const dd = delivered - p.d0, wire = at - p.at;
      if (wire < minWire || t - minWireAt > 30_000) { minWire = wire; minWireAt = t; }
      // Thời gian đường bận trừ một lần khứ hồi nền: với tối đa 2 khung trên đường, mạng xa (khứ hồi 200 ms) không bao
      // giờ đầy, mẫu thô chỉ đo được "2 khung / khứ hồi" (đo: 20 Mbit/s ra ~450 KB/s, tụt xuống T1 vô cớ). Khứ hồi nền
      // = khung nhỏ (≤ RTT_PROBE byte, gửi khi đường trống) tới nhanh nhất trước đó, trừ phần truyền của chính nó; trừ
      // tối đa 3/4 thời gian để một số đo sai không thổi phồng G quá 4 lần.
      const rtt = fastest ? Math.max(0, fastest.w - (g ? (fastest.b / g) * 1000 : fastest.w)) : 0;
      const busy = at - p.t0, dt = Math.max(busy - rtt, busy * 0.25);
      if (p.t0 === p.at && p.bytes <= RTT_PROBE && (!fastest || wire < fastest.w || t - fastest.at > 10_000)) {
        fastest = { w: wire, b: p.bytes, at: t };
      }
      acks.push({ at: t, wire });
      while (acks.length && t - acks[0].at > 2000) acks.shift();
      if (dt > 0 && dd >= SMALL_SAMPLE) {
        const v = (dd / dt) * 1000;
        if (dd < MIN_SAMPLE) smalls.push({ at, v });
        else {
          const last = bigs.at(-1);
          if (last && at - last.at < EVENT_GAP_MS) { last.v = Math.max(last.v, v); last.at = at; }
          else { bigs.push({ at, v }); if (bigs.length > 2) bigs.shift(); }
        }
        estimate();
      }
      return t - p.at;
    },
    /** Khung của bộ nén cũ / người xem cũ không bao giờ được báo nhận nữa: bỏ khỏi đường đi. */
    forget(olderThanMs) {
      const t = now();
      for (const [k, p] of fl) if (t - p.at > olderThanMs) { fl.delete(k); bytesIn -= p.bytes; }
    },
    /** Xét đổi bậc (gọi định kỳ). Trả về bậc mới nếu đổi, không thì null. */
    tick() {
      const t = now();
      estimate();
      if (probeAt && t - probeAt > PROBE_OK_MS) { probeAt = 0; probeWait = PROBE_MS; }
      const want = tierFor(g);
      if (want > tier) {
        aboveAt = 0;
        // Băng thông chỉ còn dưới nửa ngưỡng của bậc (mạng tụt hẳn, đã đo 2 lần): hạ ngay, chờ 2 giây thì mỗi khung
        // lớn mất cả giây mới tới.
        if (g < TIERS[tier].min / 2) return down(want, t);
        belowAt ||= t;
        return t - belowAt >= DOWN_MS ? down(want, t) : null;
      }
      belowAt = 0;
      if (!tier) { aboveAt = 0; return null; }
      const meas = tierFor(g / 1.5);
      if (meas < tier) {
        aboveAt ||= t;
        return t - aboveAt >= UP_MS ? set(meas, t) : null;
      }
      aboveAt = 0;
      const quick = acks.length >= 3 && acks.every((a) => a.wire <= minWire + PROBE_SLACK_MS);
      if (quick && !fl.size && t - lastSwitch >= probeWait) {
        // Bậc mới chưa có số đo: coi như vừa đủ băng thông của bậc đó; khung lớn đầu tiên đo lại.
        bigs.length = 0; smalls.length = 0;
        g = Math.max(g, TIERS[tier - 1].min * 1.5);
        probeAt = t;
        return set(tier - 1, t);
      }
      return null;
    },
  };
  function set(n, t) { tier = n; belowAt = 0; aboveAt = 0; lastSwitch = t; return n; }
  function down(n, t) {
    if (probeAt && t - probeAt < PROBE_FAIL_MS) probeWait = Math.min(PROBE_MAX_MS, probeWait * 2);
    probeAt = 0;
    return set(n, t);
  }
  return r;
}

/** Trần tốc độ bit (kbit/s), bộ đệm VBV, QP tối đa của bậc tier khi băng thông là g; null: bậc không giới hạn. */
export function vbvFor(tier, g) {
  const t = TIERS[tier];
  if (!t?.vbv) return null;
  const hi = TIERS[tier - 1]?.min ?? g;
  const bw = Math.max(t.min || 40_000, Math.min(g || t.min, hi));
  const maxrate = Math.max(200, Math.round((bw * 8 * t.vbv) / 1000));
  return { maxrate, bufsize: Math.max(80, Math.round(maxrate * 0.2)), qpmax: t.qpmax };
}
