// Phông nền sau toàn bộ khung app (Cài đặt → Chung → Giao diện → Phông nền). Tải lười lúc rảnh từ ui/homehooks.ts,
// không vào gói JS tải đầu; mỗi phông là một phần mã riêng. Một bộ điều nhịp cho mọi phông WebGL: vẽ nhanh ngay sau
// khi gửi / xong / lỗi, vừa phải khi đang trả lời hay đang gõ, rất chậm khi để yên, và 0 khung hình khi không ai nhìn,
// dưới lớp che, lúc thanh bên đang trượt. Thời gian của hình là đồng hồ thật nên bớt khung hình chỉ bớt độ mượt,
// không đổi dáng hình. Hai lớp: canvas sống bắt đầu bên phải tấm thanh bên, và một bản tĩnh dưới tấm kính thanh bên
// (chụp lại khi đổi cỡ, đổi giao diện, đổi trang), nên lớp kính gần như không bao giờ phải làm mờ lại một hình đang
// động. Không có WebGL2, máy yếu (html[data-perf=lite]) hay vẽ chậm kéo dài: dùng phông CSS "Sương lưới" (mist.ts).
import "./backdrop.css";
import { makeGL, prime, readPalette, type Prog } from "./gl";
import { geometry, pageEvents, type Ev, type Geo } from "./page";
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
  let stop: (() => void) | null = null, dead = false;
  const toMist = async () => {
    stop?.(); stop = null;
    const m = await import("./mist");
    if (dead) return;
    H.dataset.bg = "mist";
    stop = m.start(pageEvents());
  };
  const run = async () => {
    H.dataset.bg = kind;
    if (kind === "mist" || H.dataset.perf === "lite" || degraded()) { await toMist(); return; }
    try {
      const mod = await LOAD[kind]();
      if (dead) return;
      stop = await runGL(kind, mod, () => { markDegraded(); void toMist(); });
      if (dead) { stop(); stop = null; }
    } catch (e) {
      console.warn("backdrop: chuyển sang phông CSS", e);
      if (!dead) await toMist();
    }
  };
  run().catch((e) => console.warn("backdrop", e));
  return () => { dead = true; stop?.(); stop = null; };
}

async function runGL(kind: string, mod: VariantModule, fallback: () => void): Promise<() => void> {
  const H = document.documentElement;
  const canvas = document.createElement("canvas");
  canvas.className = "sy-bd"; canvas.setAttribute("aria-hidden", "true");
  const gl = makeGL(canvas);
  if (!gl) throw new Error("webgl2 unavailable");
  let V: Variant = await mod.create(gl);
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
  let scaleMul = 1, plateKey = "", plateT: number | null = null, flowT = 0, lastNow = performance.now();
  let streamEase = 0, lastFrame = 0, timer: ReturnType<typeof setTimeout> | 0 = 0, raf = 0;
  let disposed = false, lost = 0, isLost = false, stillDone = false, need = true;
  let plateTimer: ReturnType<typeof setTimeout> | undefined, slideTimer: ReturnType<typeof setTimeout> | undefined;
  const S: Frame = { E, G, now: 0, t: 0, stream: 0, plateT: null };

  const place = (b: Box) => {
    const s = scale * scaleMul;
    let w = Math.max(1, Math.round(b.w * s)), h = Math.max(1, Math.round(b.h * s));
    if (V.maxPx) {
      const k = Math.min(1, V.maxPx[0] / w, V.maxPx[1] / h);
      w = Math.round(w * k); h = Math.round(h * k);
    }
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const cs = canvas.style;
    cs.left = `${b.x}px`; cs.top = `${b.y}px`; cs.width = `${b.w}px`; cs.height = `${b.h}px`;
    canvas.classList.toggle("band", b.y > 0);
    box = b;
  };

  const layout = () => {
    G = geometry(E.scene); S.G = G;
    H.style.setProperty("--bd-left", `${G.left}px`);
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

  const draw = () => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    const q = tq && st.frames % 2 === 0 ? gl.createQuery() : null;
    if (q && tq) gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
    V.render(S, common, box);
    if (q && tq) { gl.endQuery(tq.TIME_ELAPSED_EXT); queries.push(q); }
  };

  // Tự hạ chất lượng: 20 mẫu có trung vị trên 6ms thì vẽ nửa số điểm ảnh một lần, vẫn chậm thì sang phông CSS.
  const pollQueries = () => {
    if (!tq) return;
    while (queries.length) {
      const q = queries[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      queries.shift();
      if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) {
        st.gpuMs.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        if (st.gpuMs.length > 120) st.gpuMs.shift();
      }
      gl.deleteQuery(q);
    }
    if (st.gpuMs.length >= 20 && st.frames % 20 === 0) {
      const m = st.gpuMs.slice(-20).sort((a, b) => a - b)[10];
      if (m <= 6) return;
      if (scaleMul === 1) { scaleMul = 0.5; st.degrade = 1; st.gpuMs.length = 0; layout(); }
      else fallback();
    }
  };

  // Bản tĩnh dưới tấm kính thanh bên: vẽ dải bên trái một lần, chép sang canvas 2D, rồi trả canvas sống về chỗ cũ.
  const refreshPlate = (force = false) => {
    if (!plate || !pctx || isLost) return;
    if (!G.side) { plate.classList.remove("on"); plate.style.display = "none"; plateT = null; S.plateT = null; return; }
    const key = `${G.left}:${G.W}:${G.H}`;
    if (!force && key === plateKey) return;
    plateKey = key;
    plateT = S.t; S.plateT = plateT;
    plate.style.display = "";
    const w = G.left + feather, live = box;
    place({ x: 0, y: 0, w, h: G.H });
    draw();
    if (plate.width !== canvas.width || plate.height !== canvas.height) {
      plate.width = canvas.width; plate.height = canvas.height;
    }
    pctx.drawImage(canvas, 0, 0);
    plate.style.width = `${w}px`; plate.style.height = `${G.H}px`;
    place(live);
    plate.classList.add("on");
  };

  // ---- bộ điều nhịp
  const state = (now: number): State => {
    if (E.reduced()) return "still";
    if (E.off()) return "off";
    if (now - Math.max(E.sendAt, E.doneAt, E.errAt) < 1800) return "burst";
    if (E.streaming && E.scene === "chat") return "stream";
    if (now - E.typeAt < 1500) return "typing";
    // Trang Dự án, Artifacts…: chậm hẳn sau 10 giây; Trang chủ và đoạn chat sau một phút không thao tác.
    if (now - E.inputAt > (E.scene === "page" ? 10_000 : 60_000)) return "rest";
    return "idle";
  };
  const fpsOf = (s: State) => (s === "still" || s === "off" ? 0 : V.fps[s]);

  const frame = (s: State) => {
    const now = performance.now();
    const dt = Math.min(0.25, (now - lastNow) / 1000); lastNow = now;
    S.now = now;
    const target = E.streaming && E.scene === "chat" ? 1 : 0;
    streamEase += (target - streamEase) * (1 - Math.exp(-dt / 0.6));
    S.stream = streamEase;
    flowT += dt * V.flow(S);
    S.t = s === "still" ? 37 : flowT + 40;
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
    if (!canvas.classList.contains("on")) canvas.classList.add("on");
  };

  const tick = (t: number) => {
    raf = 0;
    if (disposed || isLost) return;
    const s = state(performance.now());
    st.state = s;
    if (s === "off" && !need) return;
    if (s === "still") { if (stillDone && !need) return; stillDone = true; } else stillDone = false;
    need = false;
    frame(s); lastFrame = t;
    schedule();
  };
  const schedule = () => {
    if (disposed || isLost || timer || raf) return;
    const now = performance.now();
    const s = state(now), fps = fpsOf(s);
    st.state = s; st.fps = fps;
    if (!fps) {
      // Không ai nhìn / giảm chuyển động: chỉ vẽ khi có việc phải vẽ (mới bật, đổi giao diện, đổi cỡ).
      if (need || (s === "still" && !stillDone)) raf = requestAnimationFrame(tick);
      return;
    }
    const delay = Math.max(0, lastFrame + 1000 / fps - now - 3);
    timer = setTimeout(() => { timer = 0; raf = requestAnimationFrame(tick); }, delay);
  };
  const kick = () => { if (timer) { clearTimeout(timer); timer = 0; } schedule(); };
  const redraw = () => { need = true; kick(); };

  // ---- phản ứng với trang
  let parts: Element[] = [];
  const ro = new ResizeObserver(() => { layout(); refreshPlate(); redraw(); });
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
    if (k === "scene" || k === "state") {
      requestAnimationFrame(() => { if (!disposed) { layout(); kick(); } });
      clearTimeout(plateTimer);
      if (k === "scene") {
        plateTimer = setTimeout(() => { if (!disposed) { layout(); refreshPlate(true); } }, PLATE_AFTER_SCENE_MS);
      }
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
    if (timer) clearTimeout(timer);
    if (raf) cancelAnimationFrame(raf);
    timer = raf = 0;
    canvas.classList.add("lost"); queries.length = 0;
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
  st.scale = scale;
  kick();

  return () => {
    if (disposed) return;
    disposed = true;
    if (timer) clearTimeout(timer);
    if (raf) cancelAnimationFrame(raf);
    clearTimeout(plateTimer); clearTimeout(slideTimer);
    ro.disconnect(); removeEventListener("resize", onResize); E.dispose();
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    // Đổi phông: canvas cũ mờ dần trên canvas mới (canvas mới chèn trước nó trong <body>) rồi mới trả ngữ cảnh GL.
    canvas.classList.add("out"); plate?.classList.add("out");
    setTimeout(() => {
      V.dispose(); gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove(); plate?.remove();
    }, FADE_OUT_MS);
  };
}
