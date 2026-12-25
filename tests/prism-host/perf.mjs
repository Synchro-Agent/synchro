// So hiệu năng /code với replica gốc bằng chính máy đo của upstream (scripts/profile-live-perf.mjs: nhịp khung hình,
// việc dài trên 50ms, số nút DOM, canvas, bộ nhớ JS, và ngưỡng cảnh báo của nó). Hai trang đo trong cùng một Chrome ẩn,
// lần lượt từng trang khi nó ở trước. Đạt khi /code không có cảnh báo nào mà replica không có.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { sleep } from "../prism-ref/lib.mjs";
import { conversation } from "./enhancer-lib.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const UP = process.env.PRISM_UPSTREAM ?? path.resolve(HERE, "../../../..", "refs/obsidian-prism");
const { buildPerfSampleExpression, evaluateHealthWarnings } =
  await import(pathToFileURL(path.join(UP, "scripts/profile-live-perf.mjs")));

const WINDOW_MS = 5000, ROUNDS = 3;
const VIEWPORT = `document.querySelector('[data-testid="conversation-view"] [data-testid="autoscroll-viewport"]')`;
const median = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];

/** Tên cảnh báo không kèm con số, để so hai bên. */
const kind = (w) => w.replace(/\s*\(.*$/, "");

async function measure(tab, during) {
  await sleep(4000);
  const rows = [];
  for (let i = 0; i < ROUNDS; i++) {
    if (during) await during();
    rows.push(await tab.ev(buildPerfSampleExpression(WINDOW_MS)));
  }
  if (rows.some((r) => !r || r.hidden)) throw new Error("trang bị ẩn trong lúc đo");
  const mid = (pick) => median(rows.map(pick));
  const last = rows.at(-1);
  return { ok: true, same: {},
    warnings: rows.map((r) => evaluateHealthWarnings(r).map(kind)).reduce((a, b) => a.filter((w) => b.includes(w))),
    info: { fps: mid((r) => r.fps.avgFps), p50: mid((r) => r.fps.p50FrameMs), p95: mid((r) => r.fps.p95FrameMs),
      jank: mid((r) => r.fps.jankFramesOver20ms), longTasks: mid((r) => r.longTasks.count),
      blockingMs: mid((r) => r.longTasks.totalBlockingMs), maxTaskMs: mid((r) => r.longTasks.maxDurationMs),
      nodes: last.dom.totalNodes, canvases: last.dom.canvasCount, perfMode: last.dom.perfMode,
      heapMB: mid((r) => r.memory?.usedJSHeapMB ?? 0) } };
}

const home = (tab) => measure(tab);
async function thread(tab) {
  await conversation(tab);
  return measure(tab);
}
/** Cuộn liên tục suốt cửa sổ đo: hẹn trong trang rồi trả lời ngay, để phép đo chạy song song. */
async function scrolling(tab) {
  await conversation(tab);
  return measure(tab, () => tab.ev(`(() => { const v = ${VIEWPORT}, t0 = performance.now();
    const max = v.scrollHeight - v.clientHeight;
    const step = (t) => { v.scrollTop = max * (0.5 + 0.5 * Math.sin((t - t0) / 400));
      if (t - t0 < ${WINDOW_MS}) requestAnimationFrame(step); };
    requestAnimationFrame(step); return true; })()`));
}

export const PERF_CHECKS = [
  { name: "Trang chủ đứng yên", upstream: "profile-live-perf", run: home },
  { name: "Hội thoại đứng yên", upstream: "profile-live-perf", run: thread },
  { name: "Hội thoại đang cuộn", upstream: "profile-live-perf", run: scrolling },
];

/** Các cảnh báo chỉ /code có. */
export const extraWarnings = (row) =>
  (row.code.warnings ?? []).filter((w) => !(row.replica.warnings ?? []).includes(w));
