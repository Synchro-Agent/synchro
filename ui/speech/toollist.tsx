"use client";
// Trang Công cụ: mọi việc Speech làm được, chia nhóm theo thứ người dùng có và thứ họ muốn. Bấm một hàng là mở công cụ.
import { tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { Mark } from "./controls";
import { useFrameInfo } from "./frame";
import { nameOf } from "./help";
import { Stage } from "./shell";
import { GROUPS, type GroupKey, type Tab } from "./tabs";

/** Hai cột trên màn rộng: việc với chữ ở trái, việc với bản thu và nhạc ở phải. */
const SIDES: GroupKey[][] = [["say", "write"], ["fix", "music", "talk"]];

/** Công cụ mới của hãng mang lời giới thiệu dài của hãng: danh sách chỉ lấy câu đầu, không dấu chấm, như các hàng khác. */
const brief = (x: string) => (/^.+?[.!?](?=\s|$)/.exec(x.trim())?.[0] ?? x).replace(/\.$/, "");

export function ToolList({ tabs, onOpen }: { tabs: Tab[]; onOpen: (t: Tab) => void }) {
  const { phone } = useFrameInfo();
  // ↑ ↓ đi qua mọi hàng theo đúng thứ tự đọc, kể cả từ cột trái sang cột phải.
  const keys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!d) return;
    const l = [...e.currentTarget.querySelectorAll<HTMLElement>(".sx-way")];
    const i = l.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    e.preventDefault();
    l[(i + d + l.length) % l.length].focus();
  };
  return (
    <Stage scroll>
      <div className="sx-ask"><h1>Bạn muốn làm gì?</h1>
        {!phone && <p>Chọn một việc, hoặc thả tệp vào đây để xem làm được gì với nó.</p>}</div>
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- chỉ chuyển tiêu điểm giữa các nút */}
      <div className="sx-ways" onKeyDown={keys}>
        {SIDES.map((side) => <div key={side[0]}>{side.map((k) => {
          const l = tabs.filter((t) => t.group === k), name = trc(GROUPS.find((g) => g.k === k)!.name, "Speech");
          return l.length > 0 && <section key={k} aria-label={name}><h2>{name}</h2>
            {l.map((t) => {
              const made = t.tool === "more" || undefined;
              return <button key={t.k} type="button" className="sx-way" data-tool={t.k} onClick={() => onOpen(t)}>
                <PhIcon ph={t.icon} size={22} />
                <span><b><span className="cut" data-notr={made}>{nameOf(t)}</span><Mark of={{ isNew: t.isNew }} /></b>
                  <small className={made ? "two" : "cut"} data-notr={made}>{made ? brief(t.about) : tr(t.about)}</small>
                </span></button>;
            })}</section>;
        })}</div>)}
      </div>
    </Stage>
  );
}
