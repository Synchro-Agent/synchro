// Nét giọng từ tiếng: 48 điểm [cao độ, độ to] trong vài giây đầu có tiếng. Cao độ là thang log từ 70 tới 400 Hz, nên giọng
// trầm nằm thấp và giọng cao nằm cao; lên xuống trong câu được phóng ra quanh mức trung bình để nhìn thấy.
import type { VoiceStroke } from "../types/speechfollow";

const POINTS = 48, SPAN = 5.5, WIN = 0.05, LOW = 70, HIGH = 400, LIFT = 2.2;
const clamp = (n: number) => Math.min(99, Math.max(0, Math.round(n)));

/** Cao độ (Hz) của một khung bằng tự tương quan; 0 khi khung không có tiếng ngân. */
function pitchAt(x: Float32Array, from: number, len: number, rate: number): number {
  const a = Math.floor(rate / HIGH), b = Math.min(Math.ceil(rate / LOW), Math.floor(len / 2)), n = len - b;
  let e0 = 0;
  for (let i = 0; i < n; i++) e0 += x[from + i] ** 2;
  if (e0 <= 1e-6) return 0;
  const r: number[] = [];
  let top = 0;
  for (let lag = a; lag <= b; lag++) {
    let s = 0, e = 0;
    for (let i = 0; i < n; i++) { const y = x[from + i + lag]; s += x[from + i] * y; e += y * y; }
    const q = s / Math.sqrt(e0 * e || 1);
    r.push(q); if (q > top) top = q;
  }
  if (top < 0.45) return 0;
  // Đỉnh đầu tiên gần bằng đỉnh cao nhất: tránh nhầm xuống một quãng tám.
  for (let i = 1; i < r.length - 1; i++) if (r[i] > top * 0.9 && r[i] >= r[i - 1] && r[i] >= r[i + 1]) return rate / (a + i);
  return rate / (a + r.indexOf(top));
}

export function strokeFrom(x: Float32Array, rate: number): VoiceStroke {
  const len = Math.min(x.length, Math.round(rate * WIN)), step = Math.max(1, Math.round(rate * 0.01));
  let peak = 0;
  for (let i = 0; i < x.length; i += 3) peak = Math.max(peak, Math.abs(x[i]));
  if (!peak || !len) return [];
  let from = 0;
  while (from < x.length - step && Math.abs(x[from]) < peak * 0.08) from += step;
  const span = Math.min(x.length - from, Math.round(rate * SPAN)), loud: number[] = [], tone: number[] = [];
  for (let k = 0; k < POINTS; k++) {
    const at = Math.max(0, Math.min(x.length - len, from + Math.round((k / (POINTS - 1)) * Math.max(0, span - len))));
    let e = 0;
    for (let i = 0; i < len; i++) e += x[at + i] ** 2;
    loud.push(Math.sqrt(e / len));
    const hz = pitchAt(x, at, len, rate);
    tone.push(hz ? (Math.log2(hz / LOW) / Math.log2(HIGH / LOW)) * 99 : NaN);
  }
  const heard = tone.filter((n) => !Number.isNaN(n)).sort((a, b) => a - b), most = Math.max(...loud);
  const mid = heard.length ? heard[heard.length >> 1] : 50;
  // Chỗ không có cao độ (phụ âm, chỗ nghỉ) nối thẳng giữa hai chỗ có, rồi làm mượt một nhịp.
  let last = -1;
  const line = tone.slice();
  for (let k = 0; k <= POINTS; k++) {
    if (k < POINTS && Number.isNaN(tone[k])) continue;
    const a = last < 0 ? (k < POINTS ? tone[k] : mid) : tone[last], b = k < POINTS ? tone[k] : a;
    for (let i = last + 1; i < k; i++) line[i] = a + ((b - a) * (i - last)) / (k - last);
    last = k;
  }
  const soft = line.map((n, i) => (n * 2 + (line[i - 1] ?? n) + (line[i + 1] ?? n)) / 4);
  return soft.map((n, i) => [clamp(mid + (n - mid) * LIFT), clamp((loud[i] / most) * 99)]);
}
