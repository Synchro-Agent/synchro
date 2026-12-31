// Phông nền sau toàn bộ khung app (Cài đặt → Chung → Giao diện → Phông nền). Tải lười lúc rảnh từ ui/homehooks.ts,
// không vào gói JS tải đầu; mỗi phông là một phần mã riêng. Một bộ điều nhịp cho mọi phông WebGL: theo nhịp màn hình
// (tới 60 khung mỗi giây) khi có người dùng, nửa nhịp khi để yên lâu, và 0 khung hình khi không ai nhìn, dưới lớp che,
// lúc thanh bên đang trượt. Máy không theo kịp thì tự xuống bậc (pace.ts). Hai lớp: canvas sống bắt đầu bên phải tấm
// thanh bên, và một bản tĩnh dưới tấm kính thanh bên (chụp lại khi đổi cỡ, đổi giao diện, đổi trang), nên lớp kính gần
// như không bao giờ phải làm mờ lại một hình đang động. Không có WebGL2 hay máy ít bộ nhớ (html[data-perf=lite]): dùng
// phông CSS "Sương lưới" (mist.ts).
import "./backdrop.css";
import { makeGL, prime, readPalette, type Prog } from "./gl";
import { devicePace } from "./pace";
import { clearLeft, geometry, pageEvents, setLeft, type Ev, type Geo } from "./page";
import type { Box, Frame, State, Variant, VariantModule } from "./types";

export type Kind = "silk" | "horizon" | "glyph" | "mist";

const LOAD: Record<Exclude<Kind, "mist">, () => Promise<VariantModule>> = {
  silk: () => import("./silk"),
  horizon: () => import("./horizon"),
  glyph: () => import("./glyph"),
};
// Sau khi đổi trang, vùng đọc chữ dịch dần chừng 600ms; bản tĩnh dưới thanh bên chụp lại sau đó (một lần làm mờ lại).
const PLATE_AFTER_SCENE_MS = 750;
// Canvas cũ mờ đi trên canvas mới khi đổi phông (backdrop.css, .sy-bd.out).
const FADE_OUT_MS = 420;
// Ngưỡng hạ chất lượng: trung vị thời gian GPU của một khung hình. Có bộ đếm thời gian GPU thì đo đúng phần vẽ; không
// có (Safari, Firefox, nhiều máy Android) thì đo bằng hàng rào GPU, hỏi bằng hẹn giờ, nên số đo gồm thêm độ trễ gửi
// lệnh và nhịp hẹn giờ (2 – 5ms ở máy nhanh): ngưỡng cao hơn tương ứng.
const SLOW_GPU_MS = 6, SLOW_FENCE_MS = 12;
// Đo một khung trong chừng này khung: đủ mẫu sau vài giây mà việc đo không tốn thêm gì đáng kể ở 60 khung mỗi giây.
const GPU_EVERY = 8;
// Khoảng cách lớn nhất giữa hai khung hình mà đồng hồ của hình vẫn chạy đủ: máy khựng một lúc thì hình vẫn đi đúng tốc
// độ, dừng hẳn (0 khung hình) rồi chạy lại thì hình không nhảy.
const MAX_DT_S = 0.25;
// Khung hình của trình duyệt đến lệch vài phần nghìn giây: cho sớm chừng này, không thì màn 60Hz thỉnh thoảng bỏ một
// khung và chuyển động thành nhịp không đều.
const EARLY_MS = 4;
// Trang vừa mở, vừa đổi: mã đang dựng trang nên khung hình trễ không nói lên máy yếu.
const SETTLE_START_MS = 4000, SETTLE_SCENE_MS = 1500;

type Stats = {
  kind: string; frames: number; fps: number; state: string; scale: number; degrade: number; gpuMs: number[];
};
const stats = (kind: string): Stats => {
  const s = { kind, frames: 0, fps: 0, state: "boot", scale: 0, degrade: 0, gpuMs: [] as number[] };
  // Số đo để xem phông đang chạy ở nhịp nào (công cụ nhà phát triển, bài đo hiệu năng).
  (window as unknown as { __bdStats?: Stats }).__bdStats = s;
  return s;
};

const degraded = () => {
  try { return !!sessionStorage.getItem("bdDegraded"); }
  catch { return false; } // sessionStorage bị chặn (chế độ riêng tư chặt): coi như chưa từng hạ cấp, thử WebGL
};
const markDegraded = () => {
  try { sessionStorage.setItem("bdDegraded", "1"); }
  catch (e) { console.warn("backdrop: không ghi được sessionStorage", e); }
};

/** Bật phông nền; trả về hàm tắt (canvas cũ mờ dần đi). */
export function mount(kind: Kind): () => void {
  const H = document.documentElement;
  const lite = () => H.dataset.perf === "lite";
  // gen: lượt chạy hiện tại. Mỗi lần chạy lại (máy chuyển sang / ra khỏi chế độ nhẹ) hay tắt, mọi bước async của lượt
  // cũ tự bỏ. inMist: phông dự phòng đã bật hay đang tải, nên hai lần hạ cấp sát nhau không dựng hai lớp sương.
  let stop: (() => void) | null = null, dead = false, gen = 0, inMist = false, wasLite = lite();
  const live = (g: number) => !dead && g === gen;
  const toMist = async (g: number) => {
    if (inMist || !live(g)) return;
    inMist = true;
    stop?.(); stop = null;
    const m = await import("./mist");
    if (!live(g)) return;
    H.dataset.bg = "mist";
    stop = m.start(pageEvents());
  };
  const run = async () => {
    const g = ++gen;
    stop?.(); stop = null; inMist = false;
    H.dataset.bg = kind;
    if (kind === "mist" || lite() || degraded()) { await toMist(g); return; }
    try {
      const s = await runGL(kind, LOAD[kind], () => { markDegraded(); void toMist(g); }, () => live(g));
      if (live(g) && !inMist) stop = s; else s();
    } catch (e) {
      console.warn("backdrop: chuyển sang phông CSS", e);
      await toMist(g);
    }
  };
  const start = () => run().catch((e) => console.warn("backdrop", e));
  // Chế độ nhẹ (homehooks.ts) có thể bật sau khi phông đã chạy: đổi phông ngay, không đợi lần tải trang sau.
  const mo = new MutationObserver(() => { if (lite() !== wasLite) { wasLite = lite(); start(); } });
  mo.observe(H, { attributes: true, attributeFilter: ["data-perf"] });
  start();
  return () => { dead = true; mo.disconnect(); stop?.(); stop = null; };
}

async function runGL(kind: string, load: () => Promise<VariantModule>, fallback: () => void,
  alive: () => boolean): Promise<() => void> {
  const canvas = document.createElement("canvas");
  canvas.className = "sy-bd"; canvas.setAttribute("aria-hidden", "true");
  // Hỏi ngữ cảnh trước khi tải phần mã của phông: máy không có WebGL2 không phải tải nó.
  const gl = makeGL(canvas);
  if (!gl) throw new Error("webgl2 unavailable");
  const release = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
  let mod: VariantModule, V: Variant;
  try {
    mod = await load();
    V = await mod.create(gl);
  } catch (e) {
    release();
    throw e;
  }
  if (!alive()) { V.dispose(); release(); return () => {}; }
  document.body.prepend(canvas);
  const E: Ev = pageEvents();
  const feather = V.feather ?? 48;
  canvas.style.setProperty("--bd-feather", `${feather}px`);
  let plate: HTMLCanvasElement | null = null, pctx: CanvasRenderingContext2D | null = null;
  if (V.plate) {
    plate = document.createElement("canvas"); plate.className = "sy-bd-plate";
    plate.setAttribute("aria-hidden", "true");
    canvas.before(plate); pctx = plate.getContext("2d", { alpha: false });
  }
  let tq = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  const st = stats(kind);
  const queries: WebGLQuery[] = [];

  let pal = readPalette();
  let G: Geo = geometry(E.scene);
  const calmNow: { box: number[] | null; shape: number } = { box: null, shape: -1 };
  let box: Box = { x: 0, y: 0, w: 1, h: 1 };
  const scale = V.scale(devicePixelRatio || 1);
  const pace = devicePace();
  pace.skip(performance.now(), SETTLE_START_MS);
  let plateKey = "", plateT: number | null = null, flowT = 0, lastNow = performance.now();
  let streamEase = 0, lastFrame = 0, raf = 0;
  let disposed = false, lost = 0, isLost = false, stillDone = false, need = true;
  let plateTimer: ReturnType<typeof setTimeout> | undefined, slideTimer: ReturnType<typeof setTimeout> | undefined;
  let plateDue = 0, fence: WebGLSync | null = null, fenceTimer: ReturnType<typeof setTimeout> | undefined;
  const S: Frame = { E, G, now: 0, t: 0, stream: 0, plateT: null };

  // live: hộp của lớp sống (không phải hộp tạm lúc chụp bản tĩnh). Lớp sống chỉ là một dải ở đáy (Chân trời chấm ngoài
  // Trang chủ) thì bản tĩnh cũng chỉ hiện từ mép trên của dải, cùng độ mờ dần: phía trên, cả hai bên đều là ảnh tĩnh
  // của CSS, không có mép đứng nơi bản tĩnh gặp lớp sống.
  const place = (b: Box, live = true) => {
    const s = scale * pace.now.px;
    let w = Math.max(1, Math.round(b.w * s)), h = Math.max(1, Math.round(b.h * s));
    if (V.maxPx) {
      const k = Math.min(1, V.maxPx[0] / w, V.maxPx[1] / h);
      w = Math.round(w * k); h = Math.round(h * k);
    }
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const cs = canvas.style;
    cs.left = `${b.x}px`; cs.top = `${b.y}px`; cs.width = `${b.w}px`; cs.height = `${b.h}px`;
    canvas.classList.toggle("band", b.y > 0);
    if (live && plate) { plate.classList.toggle("band", b.y > 0); plate.style.setProperty("--bd-top", `${b.y}px`); }
    box = b;
  };

  const layout = () => {
    G = geometry(E.scene); S.G = G;
    setLeft(canvas, G.left);
    canvas.classList.toggle("feather", G.left > 0);
    place(V.box(G));
    if (!calmNow.box && G.calm) { calmNow.box = G.calm.box.slice(); calmNow.shape = G.calm.shape; }
    watchParts();
  };

  const common = (prog: Prog) => {
    prog.f("uRes", canvas.width, canvas.height);
    prog.f("uBox", box.x, box.y, box.w, box.h);
    prog.f("uView", G.W, G.H);
    prog.f("uArea", G.left, 0, G.W - G.left, G.H);
    prog.f("uT", S.t);
    prog.f("uPlateT", plateT ?? S.t);
    prog.v3a("uPal", pal.pal);
    prog.f("uInk", pal.ink[0], pal.ink[1], pal.ink[2]);
    prog.f("uBg", pal.bg[0], pal.bg[1], pal.bg[2]);
    prog.f("uDark", pal.dark);
    prog.f("uSat", 1);
    const c = calmNow.box;
    prog.f("uCalm", ...(c ?? [0, 0, 0, 0]));
    prog.f("uCalmShape", c ? calmNow.shape : -1);
    prog.f("uCalmK", V.calmK(G));
    prog.f("uFoot", ...(G.foot ?? [0, 0, 0, 0]));
  };

  const sample = (ms: number) => {
    st.gpuMs.push(ms);
    if (st.gpuMs.length > 120) st.gpuMs.shift();
  };
  // Hàng rào sau lệnh vẽ: GPU báo xong lúc nào thì biết khung hình tốn bao lâu. Hỏi bằng hẹn giờ (trạng thái của hàng
  // rào chỉ đổi giữa hai tác vụ), mỗi lần một hàng rào. Luồng chính bận (trang đang dựng, chữ đang chảy) làm hẹn giờ
  // đến muộn: lần hỏi thấy xong mà cách lần hỏi trước quá 8ms thì không biết GPU xong lúc nào, bỏ mẫu đó, để trang bận
  // không bị coi là GPU chậm. Quá 250ms vẫn chưa xong thì chắc chắn chậm: ghi 250ms.
  const timeFence = () => {
    const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!f) return;
    gl.flush();
    fence = f;
    const t0 = performance.now();
    let prev = t0;
    const check = () => {
      fenceTimer = undefined;
      if (fence !== f) return;
      const r = gl.clientWaitSync(f, 0, 0), now = performance.now(), ms = now - t0;
      if (r === gl.TIMEOUT_EXPIRED && ms < 250) { prev = now; fenceTimer = setTimeout(check, 2); return; }
      gl.deleteSync(f); fence = null;
      if (r === gl.TIMEOUT_EXPIRED) sample(250);
      else if (r !== gl.WAIT_FAILED && now - prev <= 8) sample((prev + now) / 2 - t0);
    };
    fenceTimer = setTimeout(check, 0);
  };
  const draw = () => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    const q = tq && st.frames % GPU_EVERY === 0 ? gl.createQuery() : null;
    if (q && tq) gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
    V.render(S, common, box);
    if (q && tq) { gl.endQuery(tq.TIME_ELAPSED_EXT); queries.push(q); }
    else if (!tq && !fence && st.frames % GPU_EVERY === 0) timeFence();
  };

  // Đổi bậc: cỡ bộ đệm theo bậc mới. Từ bậc nửa nhịp trở xuống, lớp che của hộp thoại cũng thôi làm mờ (glass.css).
  const onTier = () => {
    st.degrade = pace.tier; st.gpuMs.length = 0; stillDone = false; need = true;
    document.documentElement.toggleAttribute("data-slow", pace.now.fps < 60);
    layout();
  };
  const pollQueries = () => {
    while (tq && queries.length) {
      const q = queries[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      queries.shift();
      if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) sample(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
    if (st.gpuMs.length < 20 || st.frames % 20) return;
    const m = st.gpuMs.slice(-20).sort((a, b) => a - b)[10];
    if (m > (tq ? SLOW_GPU_MS : SLOW_FENCE_MS) && pace.gpuSlow()) { onTier(); draw(); }
  };

  // Bản tĩnh dưới tấm kính thanh bên: vẽ dải bên trái một lần, chép sang canvas 2D, rồi trả canvas sống về chỗ cũ.
  const refreshPlate = (force = false) => {
    if (!plate || !pctx || isLost) return;
    if (!G.side) {
      // Quên khóa của lần chụp trước: mở lại thanh bên cùng cỡ cũ vẫn phải hiện lại bản tĩnh.
      plate.classList.remove("on"); plate.style.display = "none"; plateT = null; S.plateT = null; plateKey = "";
      return;
    }
    const key = `${G.left}:${G.W}:${G.H}`;
    if (!force && key === plateKey) return;
    plateKey = key;
    plateT = S.t; S.plateT = plateT;
    plate.style.display = "";
    const w = G.left + feather, live = box;
    place({ x: 0, y: 0, w, h: G.H }, false);
    draw();
    if (plate.width !== canvas.width || plate.height !== canvas.height) {
      plate.width = canvas.width; plate.height = canvas.height;
    }
    pctx.drawImage(canvas, 0, 0);
    plate.style.width = `${w}px`; plate.style.height = `${G.H}px`;
    place(live);
    draw();   // đổi cỡ canvas đã xóa bộ đệm của lớp sống: vẽ lại ngay, không để một khung trống chờ nhịp kế tiếp
    plate.classList.add("on");
  };

  // Sau khi đổi trang: chụp lại bản tĩnh khi đã qua thời gian dịch của vùng đọc chữ và hình của phông đã đứng yên
  // (chân trời của "Chân trời chấm" dời theo trang); nếu chưa, khung hình kế tiếp hỏi lại.
  const plateCheck = (measure = false) => {
    if (!plateDue || disposed || isLost || performance.now() < plateDue) return;
    // Từ hẹn giờ (có thể chưa có khung hình nào từ lúc đổi trang) thì đo lại bố cục; trong một khung hình thì bố cục
    // vừa đo, và đổi cỡ canvas ngay sau khi vẽ sẽ xóa khung hình đó.
    if (measure) layout();
    if (V.settled?.() === false) return;
    plateDue = 0;
    refreshPlate(true);
  };

  // ---- bộ điều nhịp
  const state = (now: number): State => {
    if (E.reduced()) return "still";
    if (E.off()) return "off";
    if (!pace.now.fps) return "still";
    if (now - Math.max(E.sendAt, E.doneAt, E.errAt) < 1800) return "burst";
    if (E.streaming && E.scene === "chat") return "stream";
    if (now - E.typeAt < 1500) return "typing";
    // Trang Dự án, Artifacts…: chậm hẳn sau 10 giây; Trang chủ và đoạn chat sau một phút không thao tác.
    if (now - E.inputAt > (E.scene === "page" ? 10_000 : 60_000)) return "rest";
    return "idle";
  };
  const fpsOf = (s: State) => (s === "still" || s === "off" ? 0 : Math.min(V.fps[s], pace.now.fps));

  const frame = (s: State) => {
    const now = performance.now();
    const dt = Math.min(MAX_DT_S, (now - lastNow) / 1000); lastNow = now;
    S.now = now;
    const target = E.streaming && E.scene === "chat" ? 1 : 0;
    streamEase += (target - streamEase) * (1 - Math.exp(-dt / 0.6));
    S.stream = streamEase;
    flowT += dt * V.flow(S);
    // Giảm chuyển động: luôn một dáng hình. Máy yếu dừng ở bậc cuối: đứng yên đúng dáng đang có, không nhảy hình.
    S.t = E.reduced() ? 37 : flowT + 40;
    // vùng đọc chữ dịch dần về chỗ mới trong chừng 600ms
    if (G.calm) {
      if (!calmNow.box || calmNow.shape !== G.calm.shape) {
        calmNow.box = G.calm.box.slice(); calmNow.shape = G.calm.shape;
      }
      else {
        const k = s === "still" ? 1 : 1 - Math.exp(-dt / 0.2);
        for (let i = 0; i < 4; i++) calmNow.box[i] += (G.calm.box[i] - calmNow.box[i]) * k;
      }
    } else calmNow.box = null;
    const nb = V.beforeDraw?.(S, dt);
    if (nb) place(nb);
    draw();
    st.frames++;
    pollQueries();
    plateCheck();
    if (!canvas.classList.contains("on")) canvas.classList.add("on");
  };

  const tick = (t: number) => {
    raf = 0;
    if (disposed || isLost) return;
    const s = state(performance.now()), fps = fpsOf(s);
    st.state = s; st.fps = fps;
    if (!fps) {
      // Không ai nhìn / đứng yên: chỉ vẽ khi có việc phải vẽ (mới bật, đổi giao diện, đổi cỡ).
      const due = need || (s === "still" && !stillDone);
      stillDone = s === "still"; need = false;
      if (due) { frame(s); lastFrame = t; }
      return;
    }
    stillDone = false;
    if (pace.frame(t)) onTier();
    if (need || t - lastFrame >= 1000 / fps - EARLY_MS) { need = false; frame(s); lastFrame = t; }
    raf = requestAnimationFrame(tick);
  };
  const kick = () => {
    if (disposed || isLost || raf) return;
    // Vừa dừng rồi chạy lại: khoảng hở đó không phải là một khung hình trễ.
    pace.skip(performance.now(), 0);
    if (pace.retry()) onTier();
    raf = requestAnimationFrame(tick);
  };
  const redraw = () => { need = true; kick(); };

  // ---- phản ứng với trang
  let parts: Element[] = [];
  // Đổi cỡ canvas xóa bộ đệm, mà hai lời gọi này đến sau nhịp vẽ của khung hình: vẽ ngay, không thì màn chớp đen một
  // khung (thấy rõ ở nền tối lúc thu thanh bên).
  const relayout = () => {
    const w = canvas.width, h = canvas.height;
    layout();
    if (!isLost && (canvas.width !== w || canvas.height !== h)) draw();
  };
  const ro = new ResizeObserver(() => { relayout(); refreshPlate(); redraw(); });
  // Khối soạn tin cao lên khi gõ nhiều dòng, cột chat hẹp lại khi mở khung artifact: vùng đọc chữ theo kịp.
  const watchParts = () => {
    const now = [document.body, document.querySelector(".app>aside.sidebar"), document.querySelector(".app>main"),
      document.querySelector(".app>main>.dock"), document.querySelector(".app>main>.hero .hero-col")]
      .filter((x): x is Element => !!x);
    if (now.length === parts.length && now.every((x, i) => x === parts[i])) return;
    ro.disconnect(); parts = now; parts.forEach((x) => ro.observe(x));
  };
  const onResize = () => { layout(); refreshPlate(); redraw(); };
  addEventListener("resize", onResize);
  E.listeners.add((k) => {
    if (k === "attr:data-theme") {
      requestAnimationFrame(() => { if (disposed) return; pal = readPalette(); refreshPlate(true); redraw(); });
      return;
    }
    if (k === "scene") { need = true; pace.skip(performance.now(), SETTLE_SCENE_MS); }
    if (k === "scene" || k === "state") requestAnimationFrame(() => { if (!disposed) { relayout(); kick(); } });
    // Chỉ lần đổi trang mới hẹn lại lần chụp: "state" đến ngay sau "scene" (khối soạn tin của trang mới) và trước đây
    // xóa mất hẹn giờ này, nên bản tĩnh giữ hình của trang cũ.
    if (k === "scene") {
      plateDue = performance.now() + PLATE_AFTER_SCENE_MS;
      clearTimeout(plateTimer);
      plateTimer = setTimeout(() => plateCheck(true), PLATE_AFTER_SCENE_MS + 10);
    }
    if (k === "collapse") {
      // Tấm đang trượt: 0 khung hình; trượt xong thì đo lại, chụp lại bản tĩnh và vẽ tiếp.
      clearTimeout(slideTimer);
      slideTimer = setTimeout(() => { if (!disposed) { layout(); refreshPlate(); redraw(); } },
        Math.max(0, E.collapseUntil - performance.now()) + 30);
    }
    if (k === "attr:data-motion" || k === "motion") stillDone = false;
    kick();
  });

  // Mất ngữ cảnh (đổi GPU, ngủ / thức, trình điều khiển khởi động lại): ẩn canvas ngay để tấm ảnh tĩnh của CSS hiện,
  // dựng lại mọi chương trình, kết cấu, bộ đệm khi được trả lại; canvas hiện lại sau một khung hình không lỗi GL.
  // Trả lại mà vẫn lỗi, hay mất lần thứ ba: dùng phông CSS cho hết phiên.
  const onLost = (e: Event) => {
    e.preventDefault(); lost++; isLost = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    canvas.classList.add("lost"); queries.length = 0;
    fence = null; clearTimeout(fenceTimer);    // đối tượng GL của ngữ cảnh đã mất không còn dùng được
    if (lost >= 3) fallback();
  };
  const onRestored = async () => {
    if (disposed) return;
    try { prime(gl); V.dispose(); V = await mod.create(gl); }
    catch (e) { console.warn("backdrop: dựng lại sau khi mất ngữ cảnh không được", e); fallback(); return; }
    if (disposed) return;
    tq = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    for (let k = 0; k < 8 && gl.getError() !== gl.NO_ERROR; k++); // bỏ cờ lỗi còn lại từ ngữ cảnh đã mất
    isLost = false; lastNow = performance.now();
    layout();
    frame(state(performance.now()));
    if (gl.getError() !== gl.NO_ERROR) { fallback(); return; }
    canvas.classList.remove("lost");
    refreshPlate(true); stillDone = false; redraw();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  layout();
  S.t = flowT + 40; S.now = performance.now();
  refreshPlate(true);
  st.scale = scale; st.degrade = pace.tier;
  document.documentElement.toggleAttribute("data-slow", pace.now.fps < 60);
  kick();

  return () => {
    if (disposed) return;
    disposed = true;
    if (raf) cancelAnimationFrame(raf);
    clearTimeout(plateTimer); clearTimeout(slideTimer); clearTimeout(fenceTimer);
    if (fence && !isLost) gl.deleteSync(fence);
    fence = null;
    ro.disconnect(); removeEventListener("resize", onResize); E.dispose();
    document.documentElement.removeAttribute("data-slow");
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    // Đổi phông: canvas cũ mờ dần trên canvas mới (canvas mới chèn trước nó trong <body>) rồi mới trả ngữ cảnh GL.
    canvas.classList.add("out"); plate?.classList.add("out");
    setTimeout(() => {
      V.dispose(); release();
      canvas.remove(); plate?.remove(); clearLeft(canvas);
    }, FADE_OUT_MS);
  };
}
