"use client";
// Thông báo của Synchro trong Autopilot: chữ và một nút tới đúng chỗ xử lý.
import { tr } from "../i18n";
import * as I from "../icons";
import { Markdown } from "../md";
import { useApp } from "../store";
import { dayName, hm } from "./clock";
import { Pane } from "./pane";
import { noticeText, SignIn } from "./state";
import type { Item } from "./types";

export function NoticePane({ x, menu, say, onClose }: {
  x: Item; menu: React.ReactNode; say: (m: string) => void; onClose?: () => void;
}) {
  const { openSettings } = useApp(), link = x.link ?? "";
  const [kind, to] = [link.slice(0, link.indexOf(":")), link.slice(link.indexOf(":") + 1)];
  return <Pane onClose={onClose} over={tr("Thông báo của Synchro")} title={noticeText(x, x.title)} acts={menu}
    meta={`${dayName(x.at)} ${hm(x.at)}`}
    foot={kind === "settings" ? (/đăng nhập lại gói/.test(x.title) ? <SignIn dark />
      : <button type="button" className="btn dark" onClick={() => openSettings?.(to)}>
        <I.Gear size={16} />{tr("Mở Cài đặt")}</button>)
      : kind === "app" ? <a className="btn dark" target="_blank" rel="noopener"
        href={`/apps/${encodeURIComponent(to)}#comments`}><I.Chat2 size={16} />{tr("Mở bình luận")}</a> : undefined}>
    {x.text && <article className="mdx auj-md"><Markdown text={noticeText(x, x.text)} say={say} /></article>}
  </Pane>;
}
