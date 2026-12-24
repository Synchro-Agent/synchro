"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung làm việc của Levitate theo bề rộng thật của cột chính (thanh bên, Prism Dock ghim và cửa sổ đều đổi bề rộng
// này nên không đo bằng cỡ cửa sổ): menu ••• của đầu khung hẹp, chỗ của bảng tổng quan.
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import * as I from "../icons";
import { tr } from "../i18n";
import { Item, Popper, useMenu } from "./menus";
import { TABS, type Workspace } from "./panes";
import type { ProjectApi } from "./repo";
import { repoShort } from "./work";

/** Nút ••• ở đầu khung khi cột chính hẹp (điện thoại, Prism Dock ghim ở cửa sổ nhỏ): khung workspace, tổng quan và
 *  GitHub gom vào một menu để tên phiên còn chỗ đọc. Các nút gốc vẫn ở trong trang (ẩn) vì Prism dựa vào chúng. */
export function HeadMenu({ w, rail, onRail, git, proj }: {
  w: Workspace; rail: boolean; onRail: () => void; git: Workspace["git"];
  proj: RefObject<ProjectApi | null>;
}) {
  const m = useMenu();
  const done = (f: () => void) => () => { m.setOpen(false); f(); };
  const repo = git?.git ? git.repo : null;
  return (
    <div ref={m.ref} className="cs-pop-anchor cs-head-more">
      <button type="button" className="cs-icon" data-testid="cs-head-more" aria-haspopup="menu" aria-expanded={m.open}
        aria-label={tr("Thêm")} title={tr("Thêm")} onClick={() => m.setOpen(!m.open)}><I.Dots size={16} /></button>
      {m.open && (
        <Popper anchor={m.ref} right>
          <div data-testid="context-menu-popup" role="menu" className="cs-menu cs-menu-s">
            {TABS.map((t) => <Item key={t.k} icon={t.icon(15)} label={tr(t.label)} checked={w.pane === t.k}
              testid={`cs-head-${t.k}`} onPick={done(() => w.toggle(t.k))} />)}
            <Item icon={<I.PanelR size={15} />} label={tr("Tổng quan phiên")} checked={rail} testid="cs-head-overview"
              onPick={done(onRail)} />
            <Item icon={<I.GitHub size={15} />} label={repo ? repoShort(repo) : tr("Repo GitHub")}
              testid="cs-head-github" onPick={done(() => proj.current?.repo())} />
            {git?.git && <Item icon={<I.Branch size={15} />} label={git.branch} testid="cs-head-branch"
              onPick={done(() => proj.current?.branch())} />}
          </div>
        </Popper>
      )}
    </div>
  );
}

// Bề rộng của khung làm việc quyết định bảng tổng quan nằm đâu: đủ cho hội thoại (420px), bảng (312px) và khung bên
// phải (320px) thì cả ba đứng cạnh nhau; chỉ đủ hội thoại và bảng thì khung và bảng thay nhau; hẹp nữa thì bảng nổi.
// Hẹp hơn hội thoại + khung (740px) thì khung phủ cả vùng làm việc như ở điện thoại.
export const OV_ALL = 1052, OV_BESIDE = 732, OV_PANE = 740, SLIM = 600;
export function useWorkWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() => innerWidth);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}
