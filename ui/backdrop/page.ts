// Phông nền nghe trang, không ai gọi nó: thuộc tính của <html>, trạng thái của khối soạn tin (.dock[data-state] do
// ui/Thread.tsx đặt), chữ gõ trong ô soạn tin, cú gửi, lớp che của hộp thoại, thanh bên thu / mở. Mã chat không có
// dòng nào cho phông nền, nên tắt phông nền (hay phông chưa tải) không đổi gì ở phần còn lại của app.
// Dùng chung cho phông WebGL (boot.ts) và phông CSS (mist.ts).

export type Scene = "home" | "chat" | "page";

export type Ev = {
  inkVal: number; inkAt: number; typeAt: number; sendAt: number; doneAt: number; errAt: number; inputAt: number;
  collapseUntil: number;
  streaming: boolean;
  scene: Scene;
  listeners: Set<(k: string) => void>;
  ink(now: number): number;
  veiled(): boolean;
  reduced(): boolean;
  off(): boolean;
  dispose(): void;
};

export type Geo = {
  W: number; H: number; left: number; side: DOMRect | null; scene: Scene;
  comp: DOMRect | null; main: DOMRect | null; hero: DOMRect | null;
  calm: { shape: number; box: number[] } | null;
  foot: number[] | null;
};

const MAIN = ".app>main";
const SIDE = ".app>aside.sidebar";
// Cùng mốc với NARROW của ui/home.tsx: dưới mốc này thanh bên là ngăn kéo nổi, không phải tấm cố định.
const NARROW_PX = 860;
// Khoảng hở giữa tấm thanh bên và mép trái của lớp phông sống.
const GAP = 12;
// Thu / mở thanh bên: tấm trượt trong --sy-dur-3 (420ms, ui/motion.ts) hay chuyển lề .32s khi motion.ts chưa nạp.
const COLLAPSE_MS = 480;
// Lớp che: hộp thoại đang mở (không phải đang đóng), phần chính bị khóa khi ngăn kéo điện thoại mở (lớp tối
// .side-scrim có cả ở máy tính, chỉ ẩn bằng CSS, nên không dùng nó), lớp thả tệp, cả app bị khóa khi phiên hết hạn.
// Dưới lớp mờ toàn màn hình, phông động là phải làm mờ lại mỗi khung hình nên dừng hẳn.
const VEIL = ".overlay:not(.closing .overlay),.app>main[inert],.app>.drop,.app[inert]";

// Thẻ lỗi của câu trả lời vừa chạy (ui/Thread.tsx ErrCard) ở vài hàng cuối của đoạn chat.
const ERR = `${MAIN}>.thread .thread-in>:nth-last-child(-n+4) .msg-err`;

const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s);

// Mép trái của lớp phông sống (--bd-left trên <html>, mist.css dùng). Đổi phông thì phông mới ghi đè trong lúc phông
// cũ còn đang mờ đi; chỉ phông ghi sau cùng được xóa nó khi tắt, để "Tắt" không để lại giá trị cũ.
let leftOwner: object | null = null;
export function setLeft(owner: object, px: number) {
  leftOwner = owner;
  document.documentElement.style.setProperty("--bd-left", `${px}px`);
}
export function clearLeft(owner: object) {
  if (leftOwner !== owner) return;
  leftOwner = null;
  document.documentElement.style.removeProperty("--bd-left");
}

function sceneOf(main: Element | null): Scene {
  if (!main) return "page";
  if (main.querySelector(":scope>.hero")) return "home";
  if (main.querySelector(":scope>.thread,:scope>.dock")) return "chat";
  return "page";
}

export function pageEvents(): Ev {
  const H = document.documentElement;
  const t0 = performance.now();
  const E: Ev = {
    inkVal: 0, inkAt: -1e9, typeAt: -1e9, sendAt: -1e9, doneAt: -1e9, errAt: -1e9, inputAt: t0, collapseUntil: 0,
    streaming: false, scene: sceneOf($(MAIN)), listeners: new Set(),
    ink: (now) => E.inkVal * Math.exp(-(now - E.inkAt) / 1400),
    veiled: () => !!document.querySelector(VEIL),
    reduced: () => H.dataset.motion === "reduced" || mqReduce.matches,
    off: () => document.hidden || H.dataset.away !== undefined || E.veiled() || performance.now() < E.collapseUntil,
    dispose: () => {},
  };
  const fire = (k: string) => { for (const f of E.listeners) f(k); };
  H.dataset.bdScene = E.scene;

  // ---- chữ gõ, cú gửi
  const inComposer = (t: EventTarget | null) => !!(t as Element | null)?.closest?.(".composer");
  const send = () => { E.sendAt = performance.now(); fire("send"); };
  const onInput = (e: Event) => {
    const now = performance.now();
    E.inputAt = now;
    if (e.type === "input" && inComposer(e.target)) {
      E.inkVal = Math.min(0.5, E.ink(now) + 0.08); E.inkAt = now; E.typeAt = now; fire("typing");
      return;
    }
    if (e.type === "keydown") {
      const k = e as KeyboardEvent, t = k.target as HTMLTextAreaElement | null;
      // Enter trong ô soạn tin là gửi (Shift+Enter xuống dòng; đang gõ dấu bằng bộ gõ thì Enter là chốt chữ).
      if (k.key === "Enter" && !k.shiftKey && !k.isComposing && !E.streaming && inComposer(t)
        && t?.tagName === "TEXTAREA" && t.value.trim()) { send(); return; }
    }
    fire("input");
  };
  const onClick = (e: MouseEvent) => {
    const b = (e.target as Element | null)?.closest?.<HTMLButtonElement>(".composer .send");
    // Nút gửi thành nút Dừng khi câu trả lời đang chạy: bấm lúc đó không phải là gửi.
    if (b && !b.disabled && !E.streaming) send();
  };
  addEventListener("input", onInput, true);
  addEventListener("keydown", onInput, true);
  addEventListener("pointerdown", onInput, true);
  addEventListener("click", onClick, true);

  // ---- trạng thái câu trả lời: chạy / xong / lỗi (đọc từ .dock[data-state])
  let dock: HTMLElement | null = null, last: string | null = null, errT: ReturnType<typeof setTimeout> | undefined;
  const moDock = new MutationObserver(() => readDock());
  const readDock = () => {
    const d = E.scene === "chat" ? $(`${MAIN}>.dock`) : null;
    const st = d?.dataset.state ?? null;
    if (d !== dock) {
      // Đổi sang đoạn chat khác (khối soạn tin dựng lại): trạng thái của nó không phải là một sự kiện vừa xảy ra.
      moDock.disconnect();
      dock = d; last = st; E.streaming = st === "running";
      if (d) moDock.observe(d, { attributes: true, attributeFilter: ["data-state"] });
      fire("state");
      return;
    }
    E.streaming = st === "running";
    if (st === last) return;
    const now = performance.now(), was = last;
    last = st;
    clearTimeout(errT);
    if (st === "done" && was === "running") { E.doneAt = now; fire("done"); return; }
    if (st === "running" && now - E.sendAt > 1500) { send(); return; }
    if (st === null && was === "running") {
      // Hết chạy mà không "xong": Thread.tsx chốt "done" ở lần ghi sau, hoặc câu trả lời lỗi (thẻ lỗi đã hiện).
      errT = setTimeout(() => {
        if (last !== null || !document.querySelector(ERR)) return;
        E.errAt = performance.now(); fire("error");
      }, 160);
    }
    fire("state");
  };

  // ---- trang đang mở (Trang chủ / đoạn chat / trang khác), lớp che, thanh bên thu / mở
  let main: HTMLElement | null = null, side: HTMLElement | null = null;
  const moMain = new MutationObserver(() => readScene());
  const moSide = new MutationObserver((rs) => {
    const was = (r: MutationRecord) => (r.oldValue ?? "").split(/\s+/).includes("closed");
    const flip = (r: MutationRecord) => was(r) !== side?.classList.contains("closed");
    if (!rs.some(flip)) return;
    E.collapseUntil = performance.now() + COLLAPSE_MS;
    fire("collapse");
  });
  const attach = () => {
    const m = $(MAIN), s = $(SIDE);
    if (m !== main) {
      moMain.disconnect(); main = m;
      if (m) moMain.observe(m, { childList: true, attributes: true, attributeFilter: ["inert"] });
    }
    if (s !== side) {
      moSide.disconnect(); side = s;
      if (s) moSide.observe(s, { attributes: true, attributeFilter: ["class"], attributeOldValue: true });
    }
  };
  const readScene = () => {
    attach();
    const sc = sceneOf(main);
    if (sc !== E.scene) { E.scene = sc; H.dataset.bdScene = sc; fire("scene"); }
    readDock();
    fire("veil");
  };
  attach();
  readDock();
  // Hộp thoại, lớp tối của ngăn kéo, lớp thả tệp là con trực tiếp của .app hay gắn vào cuối <body> (createPortal).
  const moShell = new MutationObserver(() => readScene());
  const app = $(".app");
  if (app) moShell.observe(app, { childList: true, attributes: true, attributeFilter: ["inert"] });
  moShell.observe(document.body, { childList: true });
  const moHtml = new MutationObserver((rs) => { for (const r of rs) fire("attr:" + r.attributeName); });
  moHtml.observe(H, { attributes: true, attributeFilter: ["data-away", "data-theme", "data-motion", "data-perf"] });
  const onVis = () => fire("visibility");
  document.addEventListener("visibilitychange", onVis);
  // Tắt giảm chuyển động của hệ điều hành phải đánh thức vòng vẽ ngay, không đợi cú gõ tiếp theo.
  const mqReduce = matchMedia("(prefers-reduced-motion: reduce)");
  const onReduce = () => fire("motion");
  mqReduce.addEventListener("change", onReduce);

  E.dispose = () => {
    removeEventListener("input", onInput, true); removeEventListener("keydown", onInput, true);
    removeEventListener("pointerdown", onInput, true); removeEventListener("click", onClick, true);
    document.removeEventListener("visibilitychange", onVis); mqReduce.removeEventListener("change", onReduce);
    [moDock, moMain, moSide, moShell, moHtml].forEach((m) => m.disconnect());
    clearTimeout(errT);
    E.listeners.clear();
    delete H.dataset.bdScene;
  };
  return E;
}

/** Vị trí các vùng của trang, px CSS: lớp phông sống bắt đầu bên phải tấm thanh bên, vùng đọc chữ nhạt màu. */
export function geometry(scene: Scene): Geo {
  const W = innerWidth, Hh = innerHeight;
  const s = $(SIDE);
  const sr = s && !s.classList.contains("closed") ? s.getBoundingClientRect() : null;
  const side = W > NARROW_PX && sr && sr.width > 0 && sr.right > 0 ? sr : null;
  const left = side ? Math.round(side.right + GAP) : 0;
  const main = $(MAIN)?.getBoundingClientRect() ?? null;
  const comp = $(scene === "chat" ? `${MAIN}>.dock .composer` : `${MAIN}>.hero .composer`)?.getBoundingClientRect()
    ?? null;
  let calm: Geo["calm"] = null, hero: DOMRect | null = null;
  if (scene === "home") {
    const r = $(`${MAIN}>.hero .hero-col`)?.getBoundingClientRect();
    if (r && r.width) {
      hero = r;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2, w = r.width * 1.3, h = r.height * 1.3;
      calm = { shape: 0, box: [cx - w / 2, cy - h / 2, w, h] };
    }
  } else if (scene === "chat") {
    const col = $(`${MAIN}>.thread .thread-in`)?.getBoundingClientRect();
    if (col && col.width && comp) calm = { shape: 1, box: [col.left, 64, col.width, Math.max(0, comp.top - 64)] };
  } else if (main && main.width) {
    // Dự án, Artifacts, Autopilot, Speech, Kho kỹ năng: lưới và danh sách nằm giữa phần chính; đáy vẫn giàu màu.
    const w = Math.min(main.width - 48, 980);
    calm = { shape: 1, box: [main.left + (main.width - w) / 2, 64, w, Math.max(0, Hh * 0.78 - 64)] };
  }
  // Hàng dưới ô soạn tin (lời nhắc, chọn model, vòng mức dùng) phủ cả bề ngang ô soạn tin: lặng cả hàng, vì khối
  // soạn tin không còn dải mờ che phông khi có phông nền.
  const fr = scene === "chat" ? $(`${MAIN}>.dock .dock-note`)?.getBoundingClientRect() : null;
  const foot = fr && fr.width ? [fr.left - 8, fr.top - 2, fr.width + 16, fr.height + 4] : null;
  return { W, H: Hh, left, side, scene, comp, main, calm, foot, hero };
}
