// Gói tin của synchro-sim (native/sim): [độ dài u32 BE][loại u8][nội dung]. Khung hình được chuyển nguyên gói cho khung
// Xcode; đầu gói đọc bằng DataView nên tiến trình chính và trang dùng chung hàm này.

/** Đầu của một khung hình, đúng thứ tự trong Wire.m. */
export type FrameHead = {
  key: boolean;
  /** h264: Annex B, đưa thẳng vào WebCodecs. jpeg: máy không có bộ nén phần cứng. */
  codec: "h264" | "jpeg";
  /** Xoay hình bao nhiêu độ theo chiều kim đồng hồ để thấy như đang cầm máy. */
  turn: number;
  seq: number;
  /** Lúc lấy hình, mili giây theo đồng hồ của helper, chỉ để đo. */
  at: number;
  w: number;
  h: number;
};
export const HEAD = 28;
export function frameHead(b: Uint8Array): FrameHead {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { key: v.getUint8(0) === 1, codec: v.getUint8(1) === 0 ? "h264" : "jpeg", turn: v.getUint16(2),
    seq: v.getUint32(4), at: v.getFloat64(8), w: v.getUint32(16), h: v.getUint32(20) };
}

/** Tên codec cho VideoDecoder, đọc từ SPS của khung khóa (loại NAL 7); null khi gói không có SPS. */
export function codecOf(b: Uint8Array): string | null {
  for (let i = HEAD; i + 7 < b.length; i++) {
    if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 0 && b[i + 3] === 1 && (b[i + 4] & 31) === 7)
      return `avc1.${[b[i + 5], b[i + 6], b[i + 7]].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  }
  return null;
}

export type Packet = { kind: "json"; body: Record<string, unknown> } | { kind: "frame"; bytes: Buffer }
  | { kind: "bytes"; id: number; bytes: Buffer };
// Khung lớn nhất đo được dưới 1 MB; ảnh PNG của iPad cỡ gốc tới khoảng 15 MB.
const LIMIT = 64 * 1048576;

/** Ghép luồng stdout thành từng gói. Gói hỏng thì ném lỗi: luồng đã lệch, chỉ còn cách mở lại tiến trình. */
export class Unpacker {
  private parts: Buffer[] = [];
  private size = 0;
  constructor(private out: (p: Packet) => void) {}

  push(b: Buffer) {
    this.parts.push(b);
    this.size += b.length;
    while (this.size >= 5) {
      if (this.parts[0].length < 5) this.parts = [Buffer.concat(this.parts)];
      const n = this.parts[0].readUInt32BE(0);
      if (n < 1 || n > LIMIT) throw new Error(`Gói tin của máy giả lập bị lệch (${n}).`);
      if (this.size < 4 + n) return;
      const all = this.parts.length === 1 ? this.parts[0] : Buffer.concat(this.parts);
      const rest = all.subarray(4 + n);
      this.parts = rest.length ? [rest] : [];
      this.size = rest.length;
      this.open(all[4], all.subarray(5, 4 + n));
    }
  }
  private open(kind: number, b: Buffer) {
    if (kind === 1) return this.out({ kind: "json", body: JSON.parse(b.toString("utf8")) as Record<string, unknown> });
    if (kind === 2 && b.length > HEAD) return this.out({ kind: "frame", bytes: b });
    if (kind === 3 && b.length >= 4) return this.out({ kind: "bytes", id: b.readUInt32BE(0), bytes: b.subarray(4) });
    throw new Error(`Gói tin lạ của máy giả lập (loại ${kind}).`);
  }
}

/** Khung hình do tiến trình chính tự ghép (đường ảnh chụp), cùng dạng với khung của helper. */
export function jpegPacket(h: Omit<FrameHead, "key" | "codec">, jpeg: Uint8Array): Uint8Array {
  const b = new Uint8Array(HEAD + jpeg.length);
  const v = new DataView(b.buffer);
  v.setUint8(0, 1);
  v.setUint8(1, 1);
  v.setUint16(2, h.turn);
  v.setUint32(4, h.seq);
  v.setFloat64(8, h.at);
  v.setUint32(16, h.w);
  v.setUint32(20, h.h);
  b.set(jpeg, HEAD);
  return b;
}

// Tọa độ giữa khung và máy là phần của màn hình gốc (cầm dọc), 0…1 mỗi chiều: không phụ thuộc cỡ khung hay cỡ máy.
export type Frac = { x: number; y: number };
/** Điểm trên hình đang hiện (đã xoay) → điểm của màn hình gốc. */
export function toRaw(p: Frac, turn: number): Frac {
  if (turn === 90) return { x: p.y, y: 1 - p.x };
  if (turn === 180) return { x: 1 - p.x, y: 1 - p.y };
  if (turn === 270) return { x: 1 - p.y, y: p.x };
  return p;
}
/** Điểm của màn hình gốc → điểm trên hình đang hiện. */
export function toSeen(p: Frac, turn: number): Frac {
  if (turn === 90) return { x: 1 - p.y, y: p.x };
  if (turn === 180) return { x: 1 - p.x, y: 1 - p.y };
  if (turn === 270) return { x: p.y, y: 1 - p.x };
  return p;
}
