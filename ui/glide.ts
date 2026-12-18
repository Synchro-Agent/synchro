// Vệt chọn trượt: khi mục đang chọn của một danh sách đổi (thanh bên, danh sách đoạn chat, mục của Cài đặt, nút chọn
// đoạn), một tấm cùng màu với nền mục đang chọn trượt từ mục cũ sang mục mới thay vì nền nhảy tức thì. Tải lười lúc
// rảnh (ui/homehooks.ts), không vào gói JS tải đầu. Không cần sửa các component: một MutationObserver chỉ nghe thuộc
// tính class, bắt cặp "mất on/active" và "được on/active" trong cùng một lần React ghi, nên mọi cách đổi mục (bấm, phím,
// ⌘K, đổi trang) đều trượt. Tấm chỉ sống trong lúc trượt; xong thì gỡ và nền CSS của mục mới hiện đúng chỗ đó, cùng màu
// (synchro-ds.css, [data-glide]). Giảm chuyển động: không trượt.
const BOX = ".sidebar .nav,.sidebar .chat-scroll,.sy-settings .s-nav,.ds-seg,.group,.pl-seg";
const ITEM = ".nav-item,.chat-item,.s-item,:is(.ds-seg,.group,.pl-seg)>button";
// Khớp --sy-dur-3 của vệt (synchro-ds.css) cộng một nhịp để transition kịp xong.
const GLIDE_MS = 440;
// Nhảy xa hơn chừng này hàng thì không trượt dọc cả danh sách: nền đổi chỗ bằng sắc mờ dần sẵn có.
const FAR_ROWS = 6;

type Box = { x: number; y: number; w: number; h: number };
const runs = new WeakMap<HTMLElement, { pill: HTMLElement; end: ReturnType<typeof setTimeout> }>();

const still = () => document.documentElement.dataset.motion === "reduced"
  || matchMedia("(prefers-reduced-motion: reduce)").matches;
const isOn = (v: string | null) => !!v && v.split(/\s+/).some((c) => c === "on" || c === "active");

// Toạ độ của el trong khung box (tính cả phần đã cuộn): tấm nằm tuyệt đối trong box nên cuộn theo nội dung.
function rel(el: Element, box: HTMLElement): Box {
  const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
  return { x: r.left - b.left - box.clientLeft + box.scrollLeft, y: r.top - b.top - box.clientTop + box.scrollTop,
    w: r.width, h: r.height };
}
function put(pill: HTMLElement, p: Box) {
  pill.style.transform = `translate(${p.x}px,${p.y}px)`;
  pill.style.width = `${p.w}px`;
  pill.style.height = `${p.h}px`;
}

function glide(box: HTMLElement, from: Element, to: HTMLElement) {
  const run = runs.get(box);
  // Đang trượt dở thì đi tiếp từ chỗ tấm đang đứng.
  const a = rel(run?.pill ?? from, box), b = rel(to, box);
  if (!a.w || !b.w) return;
  const view = box.getBoundingClientRect(), t = to.getBoundingClientRect();
  const far = Math.abs(b.y - a.y) > FAR_ROWS * b.h || t.bottom < view.top || t.top > view.bottom;
  if (far && !run) return;
  let pill = run?.pill;
  if (!pill) {
    pill = document.createElement("span");
    pill.className = "sy-glide";
    pill.setAttribute("aria-hidden", "true");
    box.append(pill);
  }
  clearTimeout(run?.end);
  box.dataset.glide = "run";
  pill.style.borderRadius = getComputedStyle(to).borderRadius;
  pill.style.transition = "none";
  put(pill, a);
  void pill.offsetWidth;
  pill.style.transition = "";
  put(pill, b);
  const p = pill;
  const end = setTimeout(() => {
    // Trả nền cho mục mới trước (data-glide=end: không transition nền) rồi mới gỡ tấm, cùng một khung hình.
    box.dataset.glide = "end";
    p.remove();
    runs.delete(box);
    requestAnimationFrame(() => { if (!runs.has(box)) delete box.dataset.glide; });
  }, GLIDE_MS);
  runs.set(box, { pill, end });
}

function onMut(list: MutationRecord[]) {
  if (still()) return;
  const lost = new Map<HTMLElement, Element>(), got = new Map<HTMLElement, HTMLElement>();
  for (const m of list) {
    const el = m.target as HTMLElement;
    const had = isOn(m.oldValue), has = isOn(el.getAttribute("class"));
    if (had === has || !el.matches(ITEM)) continue;
    const box = el.parentElement?.closest<HTMLElement>(BOX);
    if (box) (has ? got : lost).set(box, el);
  }
  for (const [box, to] of got) {
    const from = lost.get(box);
    if (from?.isConnected) glide(box, from, to);
  }
}

/** Bắt đầu nghe; trả về hàm dừng. */
export function installGlide(): () => void {
  const mo = new MutationObserver(onMut);
  mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true });
  return () => mo.disconnect();
}
