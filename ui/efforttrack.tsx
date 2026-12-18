"use client";
import "./styles/efforttrack.css";
// Thanh mức nỗ lực trong menu chọn model (home.tsx, ModelPicker), tải lười cùng menu: sáu nấc (Tự động rồi các mức từ
// thấp tới cao), một rãnh 6px, phần đã chọn tô sáng ngọc trai nhạt, núm trắng, nhãn từng nấc bên dưới (nấc đang chọn
// màu mực). Đổi mức thì phần tô và núm trượt (ui/styles/efforttrack.css), nhãn giá trị ở hàng "Mức độ nỗ lực" phía
// trên nổi lên với một quầng tím nhạt. Lời giải thích và lý do mức bị khóa vẫn ở menu con của hàng đó. Không đủ chỗ
// phía trên nút (menu chạm mép màn hình) thì không hiện thanh, chỉ còn menu con như trước.
// Bàn phím: thanh là một nhóm mục chọn một (menuitemradio) của menu, nên mũi tên lên / xuống, Home, End của menu
// (ui/a11y.ts) đi qua từng nấc như mọi mục khác; mũi tên trái / phải đổi nấc ngay tại chỗ.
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
  onPick: (k: Effort | "auto") => void;
  onLocked: () => void;
  /** Chuột vào thanh (đóng menu con đang mở cạnh menu). */
  onEnter?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const btns = useRef<(HTMLButtonElement | null)[]>([]);
  const [tight, setTight] = useState(false);
  const levels: { k: Effort | "auto"; label: string; locked: boolean }[] = [
    { k: "auto", label: tr("Tự động"), locked: false },
    ...names.filter(([k]) => effortsFor(kind).includes(k as Effort))
      .map(([k, label]) => ({ k: k as Effort, label, locked: clampEffort(k as Effort, cap, kind) !== k })),
  ];
  const n = levels.length, idx = Math.max(0, levels.findIndex((l) => l.k === (value ?? "auto")));
  // Đo menu lúc vừa gắn, trước khi vẽ: menu đang phóng to dần nên lấy chiều cao bố cục (offsetHeight) từ mép neo.
  useLayoutEffect(() => {
    const menu = ref.current?.closest<HTMLElement>(".model-menu");
    if (!menu) return;
    const r = menu.getBoundingClientRect(), h = menu.offsetHeight;
    setTight(Math.min(r.top, r.bottom - h) < EDGE || Math.max(r.bottom, r.top + h) > innerHeight - EDGE);
  }, []);
  if (tight || n < 3) return null;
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
    if (l.k === levels[idx].k) return;
    onPick(l.k);
    bloom();
  };
  // Trái / phải trên một nấc: sang nấc bên cạnh và chọn luôn.
  const key = (e: React.KeyboardEvent) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const at = btns.current.indexOf(e.currentTarget as HTMLButtonElement);
    const to = Math.max(0, Math.min(n - 1, (at < 0 ? idx : at) + d));
    btns.current[to]?.focus();
    pick(to);
  };
  // Bấm thẳng lên rãnh: chọn nấc gần chỗ bấm nhất.
  const rail = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    pick(Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * (n - 1)));
  };
  return (
    <div ref={ref} className="eff-track" role="group" aria-label={tr("Mức độ nỗ lực")} onMouseEnter={onEnter}
      style={{ "--k": idx / (n - 1), "--n": n } as React.CSSProperties}>
      <div className="et-rail" aria-hidden="true" onPointerDown={rail}>
        <i className="et-fill" />
        <span className="et-run"><span className="et-knob" /></span>
      </div>
      <div className="et-labels">
        {levels.map((l, i) => (
          <button key={l.k} ref={(b) => { btns.current[i] = b; }} type="button" role="menuitemradio"
            aria-checked={i === idx} tabIndex={-1} className={`${i === idx ? "on" : ""}${l.locked ? " locked" : ""}`}
            title={l.locked ? tr("Quản trị viên đã khóa mức này") : undefined} onClick={() => pick(i)}
            onKeyDown={key}>
            {l.label}
          </button>
        ))}
      </div>
    </div>
  );
}
