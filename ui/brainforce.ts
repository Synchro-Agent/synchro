// Lực đẩy giữa các chấm của đồ thị Bộ não. Đồ thị nhỏ tính từng cặp; đồ thị lớn chia lưới: chấm ở ô kề tính từng cặp,
// mỗi ô xa tính như một chấm nặng ở trọng tâm của ô. Từng bỏ hẳn các ô xa: lực đổi đột ngột ở mép ô nên trên 350
// ghi chú các chấm dồn thành những đường kẻ thẳng.
export type Dot = { x: number; y: number; vx: number; vy: number };
/** Chấm kèm bán kính, để hai chấm chồng nhau thì tách ra. */
export type Body = { p: Dot; r: number };

const CELL = 220, PAIRWISE = 350;

/** force: số âm là đẩy nhau. Cộng thẳng vào vận tốc của từng chấm. */
export function repelAll(list: Body[], force: number) {
  const pair = ({ p, r }: Body, { p: o, r: ro }: Body) => {
    let dx = o.x - p.x, dy = o.y - p.y, d2 = dx * dx + dy * dy;
    if (d2 < 1e-6) {
      dx = (Math.random() - 0.5) * 1e-3; dy = (Math.random() - 0.5) * 1e-3; d2 = dx * dx + dy * dy;
    }
    const f = force / Math.max(d2, 25), min = r + ro + 3, d = Math.sqrt(d2);
    p.vx += dx * f; p.vy += dy * f; o.vx -= dx * f; o.vy -= dy * f;
    if (d >= min) return;
    const push = ((min - d) / d) * 0.35;
    p.vx -= dx * push; p.vy -= dy * push; o.vx += dx * push; o.vy += dy * push;
  };
  if (list.length <= PAIRWISE) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) pair(list[i], list[j]);
    return;
  }
  type Cell = { cx: number; cy: number; x: number; y: number; items: number[] };
  const cells = new Map<string, Cell>();
  list.forEach(({ p }, i) => {
    const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL), key = `${cx},${cy}`;
    let c = cells.get(key);
    if (!c) cells.set(key, c = { cx, cy, x: 0, y: 0, items: [] });
    c.x += p.x; c.y += p.y; c.items.push(i);
  });
  const all = [...cells.values()];
  for (const c of all) { c.x /= c.items.length; c.y /= c.items.length; }
  for (const c of all) for (const o of all) {
    if (Math.abs(c.cx - o.cx) <= 1 && Math.abs(c.cy - o.cy) <= 1) {
      for (const i of c.items) for (const j of o.items) if (j > i) pair(list[i], list[j]);
      continue;
    }
    for (const i of c.items) {
      const { p } = list[i], dx = o.x - p.x, dy = o.y - p.y, f = (force * o.items.length) / (dx * dx + dy * dy);
      p.vx += dx * f; p.vy += dy * f;
    }
  }
}
