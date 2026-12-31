// Phông "Sương lưới", cũng là phông dự phòng khi không có WebGL2, máy yếu hay vẽ chậm: bốn vùng màu mềm trôi theo
// các chu kỳ nguyên tố cùng nhau (nên không bao giờ lặp lại thấy được), lưới chấm mảnh ở mép và một lớp hạt tĩnh. Chỉ
// có CSS và vài thuộc tính transform; phản ứng (gõ, gửi, đang trả lời, xong, lỗi) là thuộc tính trên <html>.
import "./mist.css";
import { clearLeft, geometry, setLeft, type Ev } from "./page";
import { devicePace } from "./pace";

// Chu kỳ một chặng (giây), điểm đầu / cuối theo x và y (đơn vị: 1% cửa sổ, tối thiểu 9px), tỉ lệ đầu / cuối.
const LEGS = [[47, 0, 4, 0, -3, 1, 1.08], [59, 0, -3.5, 0, -2, 1.04, 0.92], [71, 0, -3, 0, 4, 0.94, 1.06],
  [83, -2, 3, 0, -2.5, 1, 1.1]];

export function start(E: Ev): () => void {
  const H = document.documentElement;
  const plate = document.createElement("div"); plate.className = "sy-bd-dplate";
  plate.setAttribute("aria-hidden", "true");
  const box = document.createElement("div"); box.className = "sy-bd-d"; box.setAttribute("aria-hidden", "true");
  box.innerHTML = '<div class="lift"><div class="cl"><i class="bl b1"></i><i class="bl b2"></i><i class="bl b3"></i>'
    + '<i class="bl b4"></i></div><i class="grey"></i></div><i class="grid"></i><i class="grain"></i>';
  document.body.prepend(box); box.after(plate);
  // hạt: một ô 160px làm một lần, đứng yên
  const c = document.createElement("canvas"); c.width = c.height = 160;
  const x = c.getContext("2d");
  let url: string | null = null, gone = false;
  if (x) {
    const img = x.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = (Math.random() * 255) | 0;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    c.toBlob((b) => {
      if (!b || gone) return;
      url = URL.createObjectURL(b);
      box.querySelector<HTMLElement>(".grain")!.style.backgroundImage = `url(${url})`;
    });
  }
  const layout = () => {
    const G = geometry(E.scene);
    setLeft(box, G.left);
    box.classList.toggle("feather", G.left > 0);
    plate.style.display = G.side ? "" : "none";
  };
  layout(); addEventListener("resize", layout);
  requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add("on")));

  // phản ứng một lần: cờ trên <html>, tự gỡ sau thời lượng của nó
  const timers: Record<string, ReturnType<typeof setTimeout>> = {};
  const flags = () => new Set((H.dataset.bdEv ?? "").split(" ").filter(Boolean));
  const flag = (k: string, ms: number) => {
    const set = flags(); set.add(k); H.dataset.bdEv = [...set].join(" ");
    clearTimeout(timers[k]);
    timers[k] = setTimeout(() => { const s = flags(); s.delete(k); H.dataset.bdEv = [...s].join(" "); }, ms);
  };
  let slide: ReturnType<typeof setTimeout> | undefined, sceneT: ReturnType<typeof setTimeout> | undefined;
  const onEv = (k: string) => {
    if (k === "typing") flag("typing", 700);
    else if (k === "send") flag("send", 1250);
    else if (k === "done") flag("done", 1150);
    else if (k === "error") flag("error", 2000);
    if (E.streaming) H.dataset.bdStream = ""; else delete H.dataset.bdStream;
    if (k === "scene") { clearTimeout(sceneT); sceneT = setTimeout(layout, 50); }
    if (k === "collapse") {
      clearTimeout(slide);
      slide = setTimeout(layout, Math.max(0, E.collapseUntil - performance.now()) + 30);
    }
  };
  // Trôi: bước bằng mã, không bằng hoạt ảnh CSS chạy mãi, để dừng hẳn được khi không ai nhìn và giảm được theo máy.
  const blobs = [...box.querySelectorAll<HTMLElement>(".bl")];
  const stats = { kind: "mist", frames: 0, fps: 0, state: "boot" };
  (window as unknown as { __bdStats?: typeof stats }).__bdStats = stats;
  const t0 = performance.now();
  const pose = (sec: number) => {
    const ux = Math.max(innerWidth / 100, 9), uy = Math.max(innerHeight / 100, 9);
    blobs.forEach((el, i) => {
      const [leg, x0, x1, y0, y1, s0, s1] = LEGS[i];
      const k = 0.5 - 0.5 * Math.cos((Math.PI * sec) / leg);
      const tx = ((x0 + (x1 - x0) * k) * ux).toFixed(2), ty = ((y0 + (y1 - y0) * k) * uy).toFixed(2);
      el.style.transform = `translate3d(${tx}px,${ty}px,0) scale(${(s0 + (s1 - s0) * k).toFixed(4)})`;
    });
    const breath = 0.8 + 0.2 * (0.5 + 0.5 * Math.sin((2 * Math.PI * sec) / 3.2));
    blobs[3].style.opacity = E.streaming ? breath.toFixed(3) : "";
  };
  // Đứng yên (một hình) khi giảm chuyển động hay máy yếu; dừng hẳn khi không ai nhìn hay dưới lớp che. Còn lại theo nhịp
  // của máy (pace.ts), tối đa 30 khung mỗi giây: bốn mảng màu trôi rất chậm nên nhịp đó đã mượt.
  const pace = devicePace();
  pace.skip(performance.now(), 4000);
  // Từ bậc nửa nhịp trở xuống, lớp che của hộp thoại cũng thôi làm mờ (glass.css), như ở các phông WebGL.
  const slowMark = () => H.toggleAttribute("data-slow", pace.now.fps < 60);
  slowMark();
  const mode = () => (E.reduced() || H.dataset.perf === "lite" || !pace.now.fps ? "still" : E.off() ? "off" : "on");
  let raf = 0, last = 0;
  const step = (t: number) => {
    raf = 0;
    if (gone) return;
    const m = mode();
    stats.state = m; stats.fps = m === "on" ? 30 : 0;
    if (m === "off") return;
    if (m === "still") {
      // Máy vừa xuống bậc cuối khi đang trôi: đứng yên đúng dáng đang có, không nhảy hình.
      const paced = !E.reduced() && H.dataset.perf !== "lite";
      if (!paced || !stats.frames) { pose(37); stats.frames++; }
      return;
    }
    if (pace.frame(t)) slowMark();
    if (t - last >= 1000 / 30 - 4) { last = t; pose((performance.now() - t0) / 1000 + 40); stats.frames++; }
    raf = requestAnimationFrame(step);
  };
  // Một chuỗi duy nhất: đang có khung hình chờ thì cú đánh thức không làm gì.
  const kick = () => {
    if (raf) return;
    pace.skip(performance.now(), 0);
    if (pace.retry()) slowMark();
    raf = requestAnimationFrame(step);
  };
  E.listeners.add(onEv); onEv("state");
  E.listeners.add(kick);
  kick();
  return () => {
    gone = true;
    cancelAnimationFrame(raf); clearTimeout(slide); clearTimeout(sceneT);
    Object.values(timers).forEach(clearTimeout);
    E.dispose(); removeEventListener("resize", layout); H.removeAttribute("data-slow");
    box.classList.add("out"); plate.classList.add("out");
    setTimeout(() => { box.remove(); plate.remove(); clearLeft(box); if (url) URL.revokeObjectURL(url); }, 420);
    delete H.dataset.bdEv; delete H.dataset.bdStream;
  };
}
