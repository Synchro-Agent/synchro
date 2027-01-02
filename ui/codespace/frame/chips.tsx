"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hàng chip dưới ô soạn: mỗi chip mở một menu hay làm ngay một việc. Hàng hẹp (điện thoại) chỉ còn một chip đọc được cả
// ba ("repo · nhánh · Đám mây"), bấm thì mở một bảng có đủ các mục đó.
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import * as I from "../../icons";
import { tr } from "../../i18n";
import { Dialog } from "../attach";
import { MenuList } from "../desk/menu";
import { Popper, useMenu } from "../menus";

export type Chip = {
  k: string; icon: ReactNode; text: string;
  /** Chữ là tên riêng (thư mục, nhánh, repo): không đi qua bộ dịch trang. */
  raw?: boolean;
  title?: string; testid?: string; cls?: string; off?: boolean;
  /** Không nằm trong tên của chip gộp ở hàng hẹp. */
  extra?: boolean;
  run?: () => void; onHint?: () => void;
  menu?: (close: () => void) => ReactNode;
};

function Inner({ c }: { c: Chip }) {
  return <>{c.icon}<span className="cs-cx-t" data-notr={c.raw || undefined}>{c.text}</span>
    {c.menu && <I.Chevron size={11} />}</>;
}
function ChipBtn({ c }: { c: Chip }) {
  const m = useMenu();
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <div className="cs-cx-w" data-k={c.k} ref={m.ref}>
      <button ref={btn} type="button" className={`cs-cx ${c.cls ?? ""}`} data-testid={c.testid} title={c.title ?? c.text}
        aria-label={c.text} disabled={c.off} aria-haspopup={c.menu ? "menu" : undefined}
        aria-expanded={c.menu ? m.open : undefined} onPointerEnter={c.onHint} onFocus={c.onHint}
        onClick={() => (c.menu ? m.setOpen(!m.open) : c.run?.())}><Inner c={c} /></button>
      {m.open && c.menu && (
        <Popper anchor={btn}><MenuList close={() => m.setOpen(false)} from={btn}>
          {c.menu(() => m.setOpen(false))}</MenuList></Popper>
      )}
    </div>
  );
}
/** Bảng của hàng hẹp: từng mục một, mục có menu thì bày luôn menu ra. */
function Sheet({ chips, onClose }: { chips: Chip[]; onClose: () => void }) {
  return (
    <Dialog label={tr("Phiên làm việc ở đâu")} onClose={onClose}>
      <div className="cs-cx-sheet" data-testid="cs-context-sheet">
        {chips.map((c) => c.menu ? (
          <section key={c.k}>
            <div className="cs-cx-sh" title={c.title}>{c.icon}
              <span className="cs-cx-t" data-notr={c.raw || undefined}>{c.text}</span></div>
            {c.menu(onClose)}
          </section>
        ) : (
          <button key={c.k} type="button" className="agy-overlay-item cs-mi" data-testid={c.testid} disabled={c.off}
            onClick={() => { onClose(); c.run?.(); }}><span className="cs-mi-l">{c.icon}
              <span className="cs-cx-t" data-notr={c.raw || undefined}>{c.text}</span></span></button>
        ))}
      </div>
    </Dialog>
  );
}

/** Hàng hẹp hơn mức này thì gộp thành một chip. */
const ONE = 470;
export function ChipRow({ chips, note, children }: { chips: Chip[]; note?: string; children?: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const [one, setOne] = useState(false);
  const [sheet, setSheet] = useState(false);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const read = () => { if (el.clientWidth) setOne(el.clientWidth < ONE); };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const main = chips.filter((c) => !c.extra);
  return (
    // Khối ngoài rộng hết ô soạn để đo chỗ; thanh bên trong ôm vừa các chip.
    <div ref={row}>
      <div className="cs-cxbar" role="group" aria-label={tr("Phiên làm việc ở đâu")} data-testid="cs-context">
        {one ? <>
          <button type="button" className="cs-cx cs-cx-one" data-testid="cs-context-one" aria-haspopup="dialog"
            aria-expanded={sheet} onClick={() => setSheet(true)}>
            {main[0]?.icon}<span className="cs-cx-t">{main.map((c, i) => (
              <span key={c.k} data-notr={c.raw || undefined}>{i > 0 && " · "}{c.text}</span>))}</span>
            <I.Chevron size={11} /></button>
          {chips.filter((c) => c.extra).map((c) => <ChipBtn key={c.k} c={c} />)}
        </> : chips.map((c) => <ChipBtn key={c.k} c={c} />)}
        {note && !one && <span className="cs-cx-n" title={note}>{note}</span>}
        {children}
      </div>
      {sheet && <Sheet chips={main} onClose={() => setSheet(false)} />}
    </div>
  );
}
