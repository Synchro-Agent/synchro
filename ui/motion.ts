// Chuyển động trang trí của khung app, tải lười lúc rảnh (ui/homehooks.ts), không vào gói JS tải đầu: thu / mở
// thanh bên kiểu FLIP, chuyển cảnh khi đổi không gian và đổi giao diện (View Transitions), khung bên phải trượt ra khi
// đóng. Mục đang chọn (thanh bên, Cài đặt, nút chọn đoạn) đổi nền tại chỗ, không có tấm nào trượt giữa các hàng. Thiếu tệp này app vẫn chạy đủ, chỉ bớt hiệu ứng.
import { motionHook } from "./motionhook";

// Thanh bên, phần chính và các khung bên phải của đoạn chat (con trực tiếp của phần chính).
const SIDE = ".app>aside.sidebar";
const MAIN = ".app>main";
const PANEL = ":scope>:is(.art-panel,.sk-art,.brw-panel)";
const ROW = ".app>aside.sidebar :is(.nav-item,.chat-item)";
// Cùng mốc với NARROW của home.tsx: dưới mốc này thanh bên là ngăn kéo, trượt bằng CSS.
const NARROW = "(max-width: 860px)";
// Trang mới chưa vẽ xong sau chừng này thì vẫn chuyển cảnh: trong lúc chờ, cả màn hình (kể cả phông nền) đứng ở cảnh
// cũ, lâu hơn nữa thì mắt thấy app khựng lại.
const READY_CAP_MS = 180;
// Trang mới còn đang tải phần mã: hỏi lại sau chừng này (trong lúc chờ trình duyệt không vẽ khung nào, nên không có
// requestAnimationFrame để bám).
const LOADING = ".app>main .view-load";
const POLL_MS = 40;
// Chỉ chuyển cảnh khi người dùng vừa bấm / gõ trong khoảng này. Đổi không gian do app tự làm (mở app theo đường dẫn,
// nạp xong đoạn chat, nút lùi của trình duyệt) thì đổi ngay: trong lúc chuyển cảnh trang không nhận cú bấm nào.
const GESTURE_MS = 1000;
// Nhấn và nhả cách nhau không quá ngần này (px) thì còn là một cú bấm.
const SAME_SPOT = 6;
// Phần tử nhận tiêu điểm khi bấm chuột.
const FOCUSABLE = "input,textarea,select,button,a[href],[tabindex],[contenteditable=''],[contenteditable='true']";

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const ms = (name: string, fallback: number) => {
  const v = css(name), n = parseFloat(v);
  return Number.isFinite(n) ? (v.endsWith("ms") ? n : n * 1000) : fallback;
};
/** Người dùng đã chọn giảm chuyển động (Cài đặt → Chung, hay của hệ điều hành). */
const still = () => document.documentElement.dataset.motion === "reduced"
  || matchMedia("(prefers-reduced-motion: reduce)").matches;
const hasClass = (v: string | null, c: string) => !!v && v.split(/\s+/).includes(c);

// Thu / mở thanh bên ở máy tính (FLIP): bố cục đổi ngay một lần (synchro-ds.css bỏ chuyển dần lề khi có
// html[data-flip]), rồi tấm kính và nội dung trượt bằng translate từ chỗ cũ về chỗ mới, nên chữ không xuống dòng lại
// theo từng khung hình. Không dời cả phần chính theo mép trái của nó: phần chính giãn ra, cột nội dung canh giữa chỉ
// dời nửa quãng, nút canh phải không dời, nên một độ dời chung làm nội dung nhảy ngược trước khi trượt. Thay vào đó
// đo từng khối: khối giữ nguyên bề rộng thì trượt theo độ dời riêng của nó, khối đổi bề rộng (khung giãn theo phần
// chính) thì xét tiếp các con. Bố cục cũ đo ngay trong bộ nghe: trả class cũ cho thanh bên, đo, rồi đặt lại class mới,
// tất cả trong cùng một tác vụ nên trình duyệt không vẽ khung nào ở giữa.
const FLIP_DEPTH = 6;
const FLIP_MAX = 600;
function makeCollapse() {
  type Spot = { l: number; w: number };
  const snap = (main: HTMLElement) => {
    const out = new Map<Element, Spot>();
    const walk = (el: Element, d: number) => {
      if (out.size >= FLIP_MAX) return;
      const r = el.getBoundingClientRect();
      out.set(el, { l: r.left, w: r.width });
      if (d < FLIP_DEPTH) for (const c of el.children) walk(c, d + 1);
    };
    walk(main, 0);
    return out;
  };
  const onMut = (list: MutationRecord[], obs: MutationObserver) => {
    const rec = list.find((m) => (m.target as Element).matches(SIDE)
      && hasClass(m.oldValue, "closed") !== (m.target as Element).classList.contains("closed"));
    if (!rec) return;
    const side = rec.target as HTMLElement, main = document.querySelector<HTMLElement>(MAIN);
    if (!main || still() || matchMedia(NARROW).matches) return;
    const closed = side.classList.contains("closed");
    side.classList.toggle("closed", !closed);
    const was = snap(main), wasSide = side.getBoundingClientRect().left;
    side.classList.toggle("closed", closed);
    // Hai lần đổi class vừa rồi là của chính bộ đo, không phải của app.
    obs.takeRecords();
    const o = { duration: ms("--sy-dur-3", 420), easing: css("--sy-ease-out") || "ease-out" };
    const slide = (el: Element, dx: number) => {
      if (Math.abs(dx) > 0.5) el.animate([{ translate: `${dx}px 0` }, { translate: "0 0" }], o);
    };
    slide(side, wasSide - side.getBoundingClientRect().left);
    const visit = (el: Element) => {
      const b = was.get(el);
      if (!b) return;
      const r = el.getBoundingClientRect();
      if (Math.abs(r.width - b.w) < 1) slide(el, b.l - r.left);
      else for (const c of el.children) visit(c);
    };
    visit(main);
  };
  return { onMut };
}

// Khung bên phải (artifact, tệp, trình duyệt) khi đóng: React gỡ khung ngay, nên một bản sao không bấm được của khung
// trượt ra mép phải (nhanh hơn lúc mở, đường cong vào) rồi tự gỡ. Bản sao bỏ iframe / video / canvas (tải lại hay vẽ
// trắng) và mọi id; lớp gốc đổi thành .sy-panel-ghost nên mã và bài kiểm thử tìm khung thật không bắt nhầm. Số đo
// (vị trí trong phần chính, lề trên) cập nhật mỗi khi khung đổi cỡ, vì lúc biết khung đã đóng thì nó đã rời trang.
// Nghe riêng danh sách con của phần chính (khung là con trực tiếp): ít khi đổi, khác hẳn cây tin nhắn đang chảy chữ.
function makePanels() {
  type Box = { l: number; t: number; w: number; h: number; pt: string; fixed: boolean };
  let held: { el: HTMLElement; box: Box | null } | null = null, watched: HTMLElement | null = null;
  const measure = () => {
    const el = held?.el;
    if (!held || !el?.isConnected) return;
    const cs = getComputedStyle(el);
    held.box = { l: el.offsetLeft, t: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, pt: cs.paddingTop,
      fixed: cs.position === "fixed" };
  };
  const ro = new ResizeObserver(measure);
  const ghost = (main: HTMLElement, el: HTMLElement, b: Box) => {
    const g = el.cloneNode(true) as HTMLElement;
    g.querySelectorAll("iframe,video,audio,canvas,object,embed").forEach((n) => n.remove());
    g.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    g.removeAttribute("id");
    g.className = "sy-panel-ghost";
    g.setAttribute("aria-hidden", "true");
    g.inert = true;
    Object.assign(g.style, { position: b.fixed ? "fixed" : "absolute", left: `${b.l}px`, top: `${b.t}px`,
      width: `${b.w}px`, height: `${b.h}px`, paddingTop: b.pt });
    main.append(g);
    const drop = () => g.remove();
    g.addEventListener("animationend", drop, { once: true });
    setTimeout(drop, ms("--sy-dur-panel-out", 340) + 200);
  };
  const check = () => {
    const main = watched;
    if (!main) return;
    const cur = main.querySelector<HTMLElement>(PANEL);
    if (cur === held?.el) return;
    const was = held;
    if (was) ro.unobserve(was.el);
    held = cur ? { el: cur, box: null } : null;
    if (cur) {
      // Khung thật thay khung chờ (hay khung khác) ngay tại chỗ: khung đã ở đó, không trượt vào lần nữa. Chỉ kết
      // thúc hoạt ảnh có hồi kết (dải sáng của khung chờ chạy mãi, finish() sẽ báo lỗi).
      if (was && !was.el.isConnected) {
        cur.getAnimations({ subtree: true })
          .filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
          .forEach((a) => a.finish());
      }
      measure();
      ro.observe(cur);
      return;
    }
    // Khung đóng hẳn (không có khung khác thay chỗ) mà cột chat vẫn còn: rời cả đoạn chat thì không trượt gì.
    if (was?.box?.w && main.querySelector(":scope>.thread") && !still()) ghost(main, was.el, was.box);
  };
  const mo = new MutationObserver(check);
  // Phần chính có thể được dựng lại (đăng nhập lại): gọi mỗi khi bộ nghe class chung chạy để bám đúng phần tử.
  const attach = () => {
    const main = document.querySelector<HTMLElement>(MAIN);
    if (main === watched) return;
    mo.disconnect();
    watched = main;
    held = null;
    if (main) { mo.observe(main, { childList: true }); check(); }
  };
  attach();
  return { attach, stop: () => { mo.disconnect(); ro.disconnect(); } };
}

// Đổi không gian (Trang chủ, đoạn chat, Dự án, Artifacts, Autopilot, Speech, Kho kỹ năng) và đổi giao diện sáng / tối
// bằng View Transitions cùng trang. Home gọi qua motionHook.swap. Không gian: phần chính cũ mờ hẳn đi, rồi phần chính
// mới hiện và nhích lên (thanh bên, nền đứng yên: synchro-ds.css bỏ hoạt ảnh của gốc). Trang mới là trạng thái React
// nên cảnh mới chỉ được chụp khi Home báo đã vẽ (motionHook.ready ở layout effect) và phần mã của trang đã tải xong
// (không còn vòng chờ .view-load của lazy.tsx: chụp nó thì giữa hai trang là một trang trắng có vòng quay); chậm quá
// READY_CAP_MS thì chụp luôn. Chỉ khi người dùng vừa bấm / gõ (GESTURE_MS). Điện thoại đang mở ngăn kéo: đổi ngay,
// ngăn kéo trượt ra đã là cảnh chuyển, thêm một lớp mờ chéo phía dưới thì hai chuyển động chồng nhau. Giao diện: giao
// diện mới loang ra thành vòng tròn mép mềm từ chỗ vừa bấm (bấm bằng phím thì từ giữa màn hình). Giảm chuyển động
// hay tab đang ẩn: đổi ngay.
function installSpaces(): () => void {
  if (typeof document.startViewTransition !== "function") return () => {};
  const root = document.documentElement;
  let release: (() => void) | null = null, row: HTMLElement | null = null, px = 0, py = 0, at = -Infinity, typed = -Infinity;
  let active: ViewTransition | null = null, eaten = false;
  const down = (e: PointerEvent) => {
    px = e.clientX; py = e.clientY; at = performance.now();
    eaten = !!active && e.target === root;
    row = (e.target as Element | null)?.closest?.<HTMLElement>(ROW) ?? null;
  };
  // Hàng vừa bấm trong thanh bên nhận nền chọn ngay, trước khi trang mới vẽ xong: lúc chờ cảnh mới, trình duyệt bỏ
  // trạng thái rê chuột của trang nên hàng đó tắt nền một nhịp rồi mới sáng lại, thấy như chớp.
  const pick = (on: boolean) => {
    const side = document.querySelector<HTMLElement>(SIDE);
    side?.querySelectorAll<HTMLElement>("[data-picked]").forEach((x) => { delete x.dataset.picked; });
    side?.toggleAttribute("data-picking", on);
    if (on && row) row.dataset.picked = "";
  };
  const key = () => { typed = performance.now(); };
  // Trong lúc chuyển cảnh Chrome dồn mọi cú bấm về <html> (lớp ảnh chụp phủ cả màn hình, pointer-events: none trên
  // ::view-transition không đổi được): bấm Dự án rồi bấm ngay Autopilot thì cú bấm thứ hai mất, bấm vào ô soạn tin
  // của trang vừa mở thì ô không nhận tiêu điểm. Bỏ cảnh đang chạy rồi bấm lại đúng chỗ đó trên trang thật, đủ chuỗi
  // nhấn / nhả như chuột thật; sự kiện tự tạo không đặt tiêu điểm nên đặt tay, trừ khi phần tử chặn mousedown để giữ
  // tiêu điểm. Nhấn lúc đang chuyển mà nhả lúc cảnh vừa xong (máy chậm) cũng mất như vậy, nên nhớ từ lúc nhấn; kéo đi
  // chỗ khác rồi mới nhả thì không phải một cú bấm.
  const lost = (e: MouseEvent) => {
    const vt = active;
    const late = !vt && eaten && Math.hypot(e.clientX - px, e.clientY - py) <= SAME_SPOT;
    eaten = false;
    if ((!vt && !late) || e.target !== root || !e.isTrusted || e.button !== 0) return;
    const x = e.clientX, y = e.clientY;
    const redo = () => {
      const el = document.elementFromPoint(x, y);
      if (!el || el === root) return;
      const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0 };
      const ptr = { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true };
      el.dispatchEvent(new PointerEvent("pointerdown", ptr));
      if (el.dispatchEvent(new MouseEvent("mousedown", init))) {
        el.closest<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
      }
      el.dispatchEvent(new PointerEvent("pointerup", ptr));
      el.dispatchEvent(new MouseEvent("mouseup", init));
      el.dispatchEvent(new MouseEvent("click", init));
    };
    if (!vt) { redo(); return; }
    vt.skipTransition();
    void vt.finished.then(redo, redo);
  };
  document.addEventListener("pointerdown", down, { capture: true, passive: true });
  document.addEventListener("keydown", key, { capture: true, passive: true });
  document.addEventListener("click", lost, { capture: true });
  motionHook.ready = () => release?.();
  motionHook.swap = (kind, update) => {
    const now = performance.now();
    const asked = now - Math.max(at, typed) <= GESTURE_MS;
    const drawer = matchMedia(NARROW).matches && !document.querySelector(SIDE)?.classList.contains("closed");
    if (still() || document.hidden || (kind === "space" && (!asked || drawer))) { update(); return; }
    if (kind === "theme") {
      // Lần bấm còn mới (nút trong Cài đặt) thì loang từ đó; lệnh ⌘K hay phím tắt thì từ giữa màn hình.
      const fresh = now - at < 1500;
      const x = fresh ? px : innerWidth / 2, y = fresh ? py : innerHeight / 2;
      const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      root.style.setProperty("--vx", `${Math.round(x)}px`);
      root.style.setProperty("--vy", `${Math.round(y)}px`);
      root.style.setProperty("--vr", `${Math.ceil(r)}px`);
    }
    if (kind === "space" && row && at > typed) pick(true);
    root.dataset.vt = kind;
    const vt = document.startViewTransition(() => {
      if (kind === "theme") { update(); return; }
      return new Promise<void>((done) => {
        let poll: ReturnType<typeof setTimeout> | undefined;
        const end = () => { clearTimeout(cap); clearTimeout(poll); if (release === go) release = null; pick(false); done(); };
        const go = () => {
          clearTimeout(poll);
          if (document.querySelector(LOADING)) poll = setTimeout(go, POLL_MS);
          else end();
        };
        const cap = setTimeout(end, READY_CAP_MS);
        release = go;
        update();
      });
    });
    // Bị bỏ giữa chừng (lần đổi mới hơn bắt đầu, tab bị ẩn) là bình thường: trang vẫn đổi, chỉ không có cảnh chuyển.
    vt.ready.catch(() => {});
    active = vt;
    void vt.finished.finally(() => {
      if (active === vt) active = null;
      if (root.dataset.vt === kind) delete root.dataset.vt;
    });
  };
  return () => {
    document.removeEventListener("pointerdown", down, { capture: true });
    document.removeEventListener("keydown", key, { capture: true });
    document.removeEventListener("click", lost, { capture: true });
    delete motionHook.swap;
    delete motionHook.ready;
  };
}

/** Bắt đầu mọi hiệu ứng; trả về hàm dừng. */
// Lớp che đang mở: hộp thoại (.overlay, kể cả lúc đang đóng như luật cũ) hay lớp thả tệp. globals.css dừng hoạt ảnh
// bên dưới theo cờ html[data-veil]; cờ chỉ đổi khi lớp che vào / ra khỏi trang, nên chữ đang chảy không làm trình
// duyệt tính lại kiểu cho cả trang như khi viết bằng :has() trên <html>.
const VEIL = ".overlay,.app>.drop";
function installVeil(): () => void {
  const root = document.documentElement;
  const read = () => {
    if (document.querySelector(VEIL)) root.dataset.veil = "";
    else delete root.dataset.veil;
  };
  // Chỉ đọc lại khi nút vừa thêm / gỡ là lớp che hay chứa lớp che: phần lớn thay đổi là chữ của câu trả lời.
  const hit = (n: Node) => n instanceof Element && (n.matches(".overlay,.drop") || !!n.querySelector(".overlay,.drop"));
  const mo = new MutationObserver((list) => {
    for (const r of list) {
      if ([...r.addedNodes].some(hit) || [...r.removedNodes].some(hit)) { read(); return; }
    }
  });
  mo.observe(document.body, { childList: true, subtree: true });
  read();
  return () => { mo.disconnect(); delete root.dataset.veil; };
}

export function installMotion(): () => void {
  const root = document.documentElement;
  const collapse = makeCollapse(), panels = makePanels();
  // Một bộ nghe thuộc tính class cho cả trang: thu / mở thanh bên, khung bên phải.
  const mo = new MutationObserver((list, obs) => { collapse.onMut(list, obs); panels.attach(); });
  mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true });
  root.dataset.flip = "";
  const stops = [installSpaces(), installVeil()];
  return () => {
    mo.disconnect();
    panels.stop();
    delete root.dataset.flip;
    stops.forEach((s) => s());
  };
}
