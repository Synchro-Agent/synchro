"use client";
// Thanh mức nỗ lực trong menu chọn model (home.tsx, ModelPicker), tải lười cùng menu: một rãnh 6px, phần đã chọn tô
// sáng ngọc trai nhạt, núm trắng, nhãn từng mức bên dưới (mức đang chọn màu mực). Đổi mức thì phần tô và núm trượt
// (synchro-ds.css, .eff-track), nhãn giá trị ở hàng "Mức độ nỗ lực" phía trên nổi lên với một quầng tím nhạt. Mức
// "Tự động", lời giải thích và mức bị khóa vẫn ở menu con của hàng đó. Không đủ chỗ phía trên nút (menu chạm mép
// màn hình) thì không hiện thanh, chỉ còn menu con như trước.
import { useLayoutEffect, useRef, useState } from "react";
import { clampEffort, effortsFor, type Effort } from "../shared/catalog";
import { tr } from "./i18n";

// Menu cách mép màn hình ít nhất chừng này (như mọi menu khác).
const EDGE = 12;
// Nhãn giá trị nổi lên và quầng sáng tắt sau chừng này (khớp --sy-dur-bloom).
const BLOOM_MS = 650;

export function EffortTrack({ names, kind, cap, value, onPick, onLocked, onEnter }: {
  /** [mã mức, tên] theo thứ tự từ thấp tới cao. */
  names: [string, string][];
  kind?: string;
  cap: Effort;
  /** Mức đang chọn; null: "Tự động". */
  value: string | null;
  onPick: (k: Effort) => void;
  onLocked: () => void;
  /** Chuột vào thanh (đóng menu con đang mở cạnh menu). */
  onEnter?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [tight, setTight] = useState(false);
  const levels = names.filter(([k]) => effortsFor(kind).includes(k as Effort))
    .map(([k, label]) => ({ k: k as Effort, label, locked: clampEffort(k as Effort, cap, kind) !== k }));
  const n = levels.length, idx = levels.findIndex((l) => l.k === value);
  // Đo menu lúc vừa gắn, trước khi vẽ: menu đang phóng to dần nên lấy chiều cao bố cục (offsetHeight) từ mép neo.
  useLayoutEffect(() => {
    const menu = ref.current?.closest<HTMLElement>(".model-menu");
    if (!menu) return;
    const r = menu.getBoundingClientRect(), h = menu.offsetHeight;
    setTight(Math.min(r.top, r.bottom - h) < EDGE || Math.max(r.bottom, r.top + h) > innerHeight - EDGE);
  }, []);
  if (tight || n < 2) return null;
  const bloom = () => {
    const v = ref.current?.closest(".model-menu")?.querySelector<HTMLElement>(".eff-row>.sc");
    if (!v) return;
    delete v.dataset.bloom;
    void v.offsetWidth; // đọc bố cục để trình duyệt thấy thuộc tính mất rồi có lại: hoạt ảnh chạy lại từ đầu
    v.dataset.bloom = "";
    setTimeout(() => { delete v.dataset.bloom; }, BLOOM_MS);
  };
  const pick = (i: number) => {
    const l = levels[Math.max(0, Math.min(n - 1, i))];
    if (l.locked) { onLocked(); return; }
    if (l.k === value) return;
    onPick(l.k);
    bloom();
  };
  const key = (e: React.KeyboardEvent) => {
    const to = e.key === "ArrowRight" ? idx + 1 : e.key === "ArrowLeft" ? Math.max(0, idx - 1)
      : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (to === null) return;
    // Menu dùng phím mũi tên để đi giữa các mục: ở thanh này mũi tên trái / phải đổi mức.
    e.preventDefault();
    e.stopPropagation();
    pick(to);
  };
  // Bấm thẳng lên rãnh: chọn mức gần chỗ bấm nhất.
  const rail = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    pick(Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * (n - 1)));
  };
  const k = idx < 0 ? 0 : idx / (n - 1);
  return (
    <div ref={ref} className={`eff-track${idx < 0 ? " auto" : ""}`} role="slider" tabIndex={0}
      aria-label={tr("Mức độ nỗ lực")} aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={Math.max(0, idx)}
      aria-valuetext={idx < 0 ? tr("Tự động") : levels[idx].label} onKeyDown={key} onMouseEnter={onEnter}
      style={{ "--k": k, "--n": n } as React.CSSProperties}>
      <div className="et-rail" onPointerDown={rail}>
        <i className="et-fill" />
        <span className="et-run"><span className="et-knob" /></span>
      </div>
      <div className="et-labels">
        {levels.map((l, i) => (
          <button key={l.k} type="button" tabIndex={-1}
            className={`${i === idx ? "on" : ""}${l.locked ? " locked" : ""}`}
            title={l.locked ? tr("Quản trị viên đã khóa mức này") : undefined} onClick={() => pick(i)}>
            {l.label}
          </button>
        ))}
      </div>
    </div>
  );
}
