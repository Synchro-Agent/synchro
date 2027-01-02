"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Mức suy luận trong bảng chọn model: một hàng với công tắc Tự động, ngay dưới là thanh kéo. Thanh kéo là của Prism
// (nó tự gắn vào bảng và gọi hàm chọn của bốn tầng ở hoststore.tsx); Prism tắt hay chưa nạp thì vẽ một thanh thường ở
// đúng chỗ đó, không bao giờ có hai thanh. Đang Tự động mà chạm hay kéo thanh là chọn mức đó, kể cả khi thả tay đúng
// chỗ cũ.
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { tr } from "../../i18n";
import { EFFORTS, modelEfforts, type Effort } from "../../../shared/catalog";

// Tên mức như chủ nhà gốc, ở mọi ngôn ngữ: thanh kéo của Prism (upstream-client.js, AG_EFFORT_LABELS) viết lại nhãn
// cạnh tên model bằng đúng các tên này, nên dịch ở đây thì cùng một mức hiện hai thứ tiếng.
export const EFFORT_NAME: Record<string, string> = {
  minimal: "Minimal", low: "Low", medium: "Medium", high: "High", extra: "Extra High", max: "Max",
};

/** Các mức model này nhận thật (máy chủ báo), cắt theo mức cao nhất quản trị viên cho phép. Rỗng: model không có mức
 *  nào. Mức mà thanh của Prism không biết (Ultra) thì không có ở đây. */
export const levelsOf = (kind: string | undefined, cap: Effort, m?: { efforts?: Effort[] }): Effort[] => {
  const all = modelEfforts(kind, m).filter((e) => e in EFFORT_NAME);
  const ok = all.filter((e) => EFFORTS.indexOf(e) <= EFFORTS.indexOf(cap));
  return ok.length ? ok : all.slice(0, 1);
};
const PRISM = ".ces-ag-section";
// Prism gắn thanh sau một nhịp quét; chừng này mà chưa thấy thì coi như không có.
const WAIT = 350;

export function EffortBar({ panel, auto, none, level, levels, set }: {
  panel: RefObject<HTMLDivElement | null>; auto: boolean; none: boolean; level: Effort; levels: Effort[];
  set: (e: string) => void;
}) {
  const [own, setOwn] = useState(false);
  const id = useId();
  const on = auto || none;
  // Đo để biết Prism đã gắn thanh chưa: chỉ nghe con trực tiếp của bảng, không nghe cả cây. Không dùng useLayoutEffect:
  // lúc đó ref của bảng (phần tử cha) còn trống.
  useEffect(() => {
    const p = panel.current;
    if (!p) return;
    const has = () => !!p.querySelector(`:scope > ${PRISM}`);
    let late = false;
    const look = () => setOwn(late && !has());
    const mo = new MutationObserver(look);
    mo.observe(p, { childList: true });
    const t = setTimeout(() => { late = true; look(); }, WAIT);
    return () => { clearTimeout(t); mo.disconnect(); };
  }, [panel]);
  const now = useRef({ on, level, set });
  useEffect(() => { now.current = { on, level, set }; });
  // Prism không báo gì khi thả tay ở đúng mức đang hiện, mà lúc Tự động thì mức đang hiện chưa phải mức đã chọn.
  useEffect(() => {
    const p = panel.current;
    if (!p) return;
    let down = false;
    const start = (e: PointerEvent) => { down = !!(e.target as Element | null)?.closest?.(PRISM); };
    const stop = () => {
      if (!down) return;
      down = false;
      // Nhường Prism chọn trước: nó đặt mức mới thì lúc này đã không còn Tự động.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const n = now.current;
        if (n.on) n.set(n.level);
      }));
    };
    p.addEventListener("pointerdown", start, true);
    addEventListener("pointerup", stop, true);
    return () => { p.removeEventListener("pointerdown", start, true); removeEventListener("pointerup", stop, true); };
  }, [panel]);
  const i = Math.max(0, levels.indexOf(level));
  const slide = !none && levels.length > 1;
  return (
    <div className="cs-eff" data-auto={on || undefined} data-noslide={!slide || undefined}>
      <div className="cs-eff-h">
        <span className="cs-eff-t" id={id}>{tr("Mức suy luận")}</span>
        <span className="cs-eff-v" data-testid="cs-effort-value"
          data-notr>{on ? tr("Tự động") : EFFORT_NAME[level]}</span>
        <button type="button" role="switch" aria-checked={on} aria-label={tr("Tự động chọn mức suy luận")}
          data-testid="cs-effort-auto" className="cs-eff-sw" disabled={none}
          onClick={() => set(on ? level : "auto")}><i aria-hidden="true" /></button>
      </div>
      {none && <p className="cs-eff-n">{tr("Synchro chọn theo từng việc.")}</p>}
      {slide && own && (
        <div className="cs-eff-own" data-testid="cs-effort-own">
          <input type="range" min={0} max={levels.length - 1} step={1} value={i} aria-labelledby={id}
            aria-valuetext={on ? tr("Tự động") : EFFORT_NAME[level]}
            style={{ "--at": `${(i / (levels.length - 1)) * 100}%` } as React.CSSProperties}
            onChange={(e) => set(levels[Number(e.target.value)])}
            onPointerUp={(e) => on && set(levels[Number(e.currentTarget.value)])} />
          <div className="cs-eff-dots" aria-hidden="true">{levels.map((l) => <i key={l} />)}</div>
        </div>
      )}
    </div>
  );
}
