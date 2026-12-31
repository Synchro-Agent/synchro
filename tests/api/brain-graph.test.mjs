// Đồ thị Bộ não trên 350 ghi chú: lực đẩy tính theo lưới phải gần với tính từng cặp, và các chấm không dồn thành
// đường kẻ.
import { loadTs } from "../lib/ts.mjs";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : x); };
const { "ui/brainforce": { repelAll } } = await loadTs(["ui/brainforce"]);

// Số giả ngẫu nhiên có hạt giống: lần chạy nào cũng cùng một đồ thị.
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const dots = (n, spread) => Array.from({ length: n }, () => {
  const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * spread;
  return { p: { x: Math.cos(a) * d, y: Math.sin(a) * d, vx: 0, vy: 0 }, r: 4 };
});

const list = dots(500, 900);
const exact = list.map(({ p }, i) => {
  let x = 0, y = 0;
  list.forEach(({ p: o }, j) => {
    if (i === j) return;
    const dx = o.x - p.x, dy = o.y - p.y, f = -100 / Math.max(dx * dx + dy * dy, 25);
    x += dx * f; y += dy * f;
  });
  return [x, y];
});
repelAll(list.map((b) => ({ ...b, r: -10 })), -100);
const gap = list.map(({ p }, i) => Math.hypot(p.vx - exact[i][0], p.vy - exact[i][1]));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const rel = mean(gap) / mean(exact.map(([x, y]) => Math.hypot(x, y)));
ok(rel < 0.05, `500 chấm: lực lệch ${(rel * 100).toFixed(1)}% so với tính từng cặp`, "quá 5%");

/** Chạy tới khi yên rồi trả phần chấm nằm sát đường biên ô 220 px. Rải đều thì khoảng 7%. */
const nearLines = (n) => {
  const g = dots(n, 18);
  for (let a = 1; a > 0.001; a *= 0.977) {
    repelAll(g, -170 * a);
    for (const { p } of g) {
      p.vx = (p.vx - p.x * 0.031 * a) * 0.6; p.vy = (p.vy - p.y * 0.031 * a) * 0.6; p.x += p.vx; p.y += p.vy;
    }
  }
  const off = (v) => Math.abs(v - Math.round(v / 220) * 220);
  return g.filter(({ p }) => off(p.x) < 4 || off(p.y) < 4).length / n;
};
for (const n of [360, 600]) {
  const share = nearLines(n);
  ok(share < 0.15, `${n} chấm: ${(share * 100).toFixed(0)}% nằm sát đường lưới`, "chấm dồn thành đường kẻ");
}
const t0 = performance.now(), many = dots(2000, 1800);
for (let i = 0; i < 10; i++) repelAll(many, -100);
console.log(`  · 2.000 chấm: ${((performance.now() - t0) / 10).toFixed(1)} ms mỗi nhịp`);

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
