"use client";
// Cách dùng công cụ đang mở: ba bước, mẹo và phím tắt, hiện trong tấm bên. Kèm tên hiển thị của công cụ.
import { trc } from "../i18n";
import { HELP } from "../../shared/speech/guides";
import { H2, Line } from "./controls";
import type { Tab } from "./tabs";

/** Tên đã dịch của một công cụ. Tên công cụ dựng từ danh mục là chữ của ElevenLabs, giữ nguyên. */
export const nameOf = (t: Tab) => (t.tool === "more" ? t.name : trc(t.name, "Speech"));

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
/** Nội dung của tấm Cách dùng. phone: không có bàn phím nên bỏ phím tắt. */
export function Help({ tab, phone }: { tab: Tab; phone: boolean }) {
  const g = HELP[tab.k] ?? HELP.more;
  const keys: [string, string][] = [[trc("Tạo", "Speech"), isMac() ? "⌘ Enter" : "Ctrl Enter"],
    [trc("Phát, dừng", "Speech"), "Space"], [trc("Lùi, tới 5 giây", "Speech"), "← →"],
    [trc("Đổi bản nghe", "Speech"), "1 … 9"], [trc("Lặp", "Speech"), "L"], [trc("Tải về", "Speech"), "D"]];
  return (
    <>
      <section>
        {g.steps.map((x, i) => <div key={x} className="sx-hp"><i className="num">{i + 1}</i><span>{x}</span></div>)}
      </section>
      {!!g.tips.length && <section>{g.tips.map((x) => <p key={x} className="sx-p">{x}</p>)}</section>}
      {!phone && <section><H2>Phím tắt</H2>
        {keys.map(([k, v]) => <Line key={k} label={k} value={<span data-notr>{v}</span>} />)}</section>}
    </>
  );
}
