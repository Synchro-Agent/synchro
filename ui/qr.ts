/**
 * Mã QR vẽ ngay trong trang: khóa xác minh hai bước không được gửi tới dịch vụ vẽ mã nào. Chỉ phần cần dùng của chuẩn
 * ISO/IEC 18004: chữ theo byte, mức sửa lỗi M, phiên bản 1 tới 20 (666 byte, dài hơn mọi liên kết otpauth).
 */
const ECC = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];

/** Nhân trong trường GF(2^8) của mã Reed-Solomon. */
const mul = (a: number, b: number) => {
  let z = 0;
  for (let i = 7; i >= 0; i--) z = (z << 1) ^ ((z >>> 7) * 0x11d) ^ (((b >>> i) & 1) * a);
  return z;
};
function divisor(n: number): number[] {
  const r = new Array<number>(n).fill(0);
  r[n - 1] = 1;
  for (let i = 0, root = 1; i < n; i++, root = mul(root, 2)) {
    for (let j = 0; j < n; j++) r[j] = mul(r[j], root) ^ (r[j + 1] ?? 0);
  }
  return r;
}
function remainder(data: number[], div: number[]): number[] {
  const r = div.map(() => 0);
  for (const b of data) {
    const f = b ^ r.shift()!;
    r.push(0);
    div.forEach((d, i) => { r[i] ^= mul(d, f); });
  }
  return r;
}

/** Số ô chứa dữ liệu của một phiên bản, sau khi trừ các hoa văn cố định. */
function rawBits(v: number): number {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const k = Math.floor(v / 7) + 2;
    n -= (25 * k - 10) * k - 55;
    if (v >= 7) n -= 36;
  }
  return n;
}
const dataBytes = (v: number) => (rawBits(v) >>> 3) - ECC[v - 1] * BLOCKS[v - 1];

/** Dữ liệu và mã sửa lỗi, đã xếp xen kẽ theo khối. */
function codewords(bytes: Uint8Array, v: number): number[] {
  const cap = dataBytes(v), bits: number[] = [];
  const put = (x: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); };
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, cap * 8 - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let p = 0xec; bits.length < cap * 8; p ^= 0xec ^ 0x11) put(p, 8);
  const data = Array.from({ length: cap }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | b, 0));
  const nb = BLOCKS[v - 1], ne = ECC[v - 1], raw = rawBits(v) >>> 3, div = divisor(ne);
  const short = nb - (raw % nb), len = Math.floor(raw / nb) - ne;
  const parts: { d: number[]; e: number[] }[] = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const d = data.slice(k, k += len + (i < short ? 0 : 1));
    parts.push({ d, e: remainder(d, div) });
  }
  const out: number[] = [];
  for (let i = 0; i <= len; i++) for (const p of parts) if (i < p.d.length) out.push(p.d[i]);
  for (let i = 0; i < ne; i++) for (const p of parts) out.push(p.e[i]);
  return out;
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Điểm phạt của chuẩn: hoa văn càng rối, máy quét càng dễ đọc. */
function penalty(m: boolean[][]): number {
  const n = m.length;
  let p = 0, dark = 0;
  const line = (at: (i: number) => boolean) => {
    let run = 0, s = "";
    for (let i = 0; i < n; i++) {
      run = i && at(i) === at(i - 1) ? run + 1 : 1;
      if (run === 5) p += 3; else if (run > 5) p++;
      s += at(i) ? "1" : "0";
    }
    for (let i = 0; i + 11 <= n; i++) {
      const w = s.slice(i, i + 11);
      if (w === "10111010000" || w === "00001011101") p += 40;
    }
  };
  for (let k = 0; k < n; k++) { line((i) => m[k][i]); line((i) => m[i][k]); }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y][x]) dark++;
    if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) p += 3;
  }
  return p + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

/** Bảng ô đen (true) / trắng của mã QR. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let v = 1;
  while (v <= ECC.length && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > dataBytes(v) * 8) v++;
  if (v > ECC.length) throw new Error("Nội dung quá dài cho một mã QR");
  const n = v * 4 + 17;
  const m = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const fixed = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const set = (x: number, y: number, on: boolean) => {
    if (x >= 0 && y >= 0 && x < n && y < n) { m[y][x] = on; fixed[y][x] = true; }
  };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      set(cx + dx, cy + dy, d !== 2 && d !== 4);
    }
  }
  if (v > 1) {
    const k = Math.floor(v / 7) + 2, step = Math.floor((v * 8 + k * 3 + 5) / (k * 4 - 4)) * 2;
    const at = [6, ...Array.from({ length: k - 1 }, (_, i) => n - 7 - (k - 2 - i) * step)];
    at.forEach((cx, i) => at.forEach((cy, j) => {
      if ((!i && !j) || (!i && j === k - 1) || (i === k - 1 && !j)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }));
  }
  if (v >= 7) {
    let r = v;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const bits = (v << 12) | r;
    for (let i = 0; i < 18; i++) {
      const on = ((bits >>> i) & 1) === 1, a = n - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, on); set(b, a, on);
    }
  }
  const format = (mask: number) => {
    let r = mask; // mức M: hai bit đầu là 00
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const bits = ((mask << 10) | r) ^ 0x5412, bit = (i: number) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true);
  };
  format(0);
  const code = codewords(bytes, v);
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < n; k++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - k : k;
      if (fixed[y][x]) continue;
      m[y][x] = i < code.length * 8 && ((code[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
      i++;
    }
  }
  const flip = (mask: number) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[mask](x, y)) m[y][x] = !m[y][x];
  };
  let best = 0, low = Infinity;
  for (let k = 0; k < 8; k++) {
    flip(k); format(k);
    const p = penalty(m);
    if (p < low) { low = p; best = k; }
    flip(k);
  }
  flip(best); format(best);
  return m;
}

/** Nét vẽ của mọi ô đen, dùng cho một thẻ <path> trong khung n × n. */
export const qrPath = (m: boolean[][]): string =>
  m.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("");
