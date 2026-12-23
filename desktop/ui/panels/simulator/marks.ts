// Vẽ nét lên ảnh chụp (màn hình máy giả lập, trang xem trước) để chỉ chỗ cần sửa. Tọa độ nét tính theo tỉ lệ 0–1 của
// ảnh nên không phụ thuộc cỡ đang hiện.
export type Mark = [number, number][];

export function spot(cv: HTMLCanvasElement, e: PointerEvent): [number, number] {
  const b = cv.getBoundingClientRect();
  const c = (n: number) => Math.min(1, Math.max(0, n));
  return [c((e.clientX - b.left) / b.width), c((e.clientY - b.top) / b.height)];
}

export function strokes(g: CanvasRenderingContext2D, marks: Mark[]) {
  const { width: w, height: h } = g.canvas;
  g.strokeStyle = "#e5372a";
  g.lineWidth = Math.max(4, w / 110);
  g.lineCap = g.lineJoin = "round";
  for (const m of marks) {
    g.beginPath();
    m.forEach(([x, y], k) => (k ? g.lineTo(x * w, y * h) : g.moveTo(x * w, y * h)));
    if (m.length === 1) g.lineTo(m[0][0] * w + 0.1, m[0][1] * h);
    g.stroke();
  }
}
