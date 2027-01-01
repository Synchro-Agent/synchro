"use client";
import "./styles/efforttrack.css";
// Thanh trượt mức nỗ lực ở cuối menu chọn model (ui/modelpicker.tsx), tải lười cùng menu. Đây là chỗ duy nhất chọn mức
// nên luôn có mặt: hết chỗ thì danh sách hãng phía trên cuộn, thanh đứng yên. Mức hiện ra là mức model đang chọn nhận
// thật (ModelInfo.efforts), "Tự động" luôn đứng đầu.
// Kéo núm hay bấm bất cứ đâu trên thanh, kể cả hàng tên mức: núm bám con trỏ (ghi thẳng --k, không chờ React vẽ lại) và
// hơi hút vào từng nấc; chữ giá trị đổi theo nấc gần nhất; thả ra mới lưu, một lần. Con trỏ được giữ (pointer capture)
// nên ra ngoài thanh hay ngoài menu vẫn kéo tiếp. Mức quản trị viên khóa: núm dừng ở mức cao nhất được phép.
// Bàn phím: trái / phải, Home, End đổi mức; lên / xuống vẫn đi giữa các mục của menu (ui/a11y.ts).
import { useRef, useState } from "react";
import { clampEffort, type Effort } from "../shared/catalog";
import * as I from "./icons";
import { tf, tr } from "./i18n";
import { EFFORT_NAMES } from "./modelpicker";

export type EffortPick = Effort | "auto";
const NAMES: Record<EffortPick, string> = { auto: "Tự động", ...EFFORT_NAMES };
const MEANS: Record<EffortPick, string> = {
  auto: "Việc dễ trả lời nhanh, việc khó suy nghĩ kỹ",
  minimal: "Gần như không suy nghĩ, trả lời nhanh nhất",
  low: "Nhanh, ít tốn hạn mức, hợp câu hỏi đơn giản",
  medium: "Cân bằng chất lượng, tốc độ và hạn mức",
  high: "Suy nghĩ kỹ cho việc khó, chậm và tốn hạn mức hơn",
  extra: "Cho việc dài nhiều bước, tốn hạn mức hơn nhiều",
  max: "Suy nghĩ hết mức: chậm nhất, tốn hạn mức nhất",
  ultra: "Sâu hơn Tối đa, tốn hạn mức hơn hẳn mọi mức khác",
};
// Model có cả Ultra thì Tối đa không còn là mức tốn nhất.
const BELOW_ULTRA = "Suy nghĩ rất sâu: chậm và tốn nhiều hạn mức";
// Cùng tên mức nhưng hãng định nghĩa khác: nói theo đúng ý hãng.
const VENDOR: Record<string, Partial<Record<EffortPick, string>>> = {
  anthropic: { extra: "Cho việc rất dài, trên 30 phút, tốn nhiều hạn mức" },
  google: {
    medium: "Đáp nhanh, hợp trò chuyện và viết code thường ngày",
    high: "Cân bằng độ sâu và tốc độ, hợp đa số việc phức tạp",
    extra: "Suy luận sâu nhất của Gemini, khi mức Cao chưa đủ",
  },
  xai: { extra: "Suy luận sâu nhất của Grok, chậm hơn hẳn" },
  deepseek: { high: "Mức thường dùng của DeepSeek, suy nghĩ kỹ" },
  // Tự động chọn model: chưa biết hãng nào trả lời.
  auto: { max: "Mức cao nhất model được chọn có, tốn hạn mức nhất" },
};
// Kéo quá mức cao nhất được phép: núm nhích thêm chừng này (tính theo một nấc) rồi thôi, thả ra thì về lại.
const GIVE = 0.18;
// Sai số khi ngón tay chạm rồi thả tại chỗ: dưới mức này là bấm, không phải kéo.
const SLOP = 4;
/** Hút nhẹ về nấc gần nhất: gần nấc núm đi chậm lại, giữa hai nấc đi nhanh; lệch con trỏ nhiều nhất ~5% một nấc. */
const magnet = (x: number) => {
  const n = Math.round(x), d = x - n, a = Math.abs(d) * 2;
  return n + Math.sign(d) * (0.45 * a + 0.55 * a ** 1.6) / 2;
};

type Drag = { id: number; x: number; left: number; width: number; moved: boolean; at: number; over: boolean };

export function EffortTrack({ levels, vendor, cap, value, onPick, onEnter }: {
  /** Các mức model nhận, từ thấp tới cao. */
  levels: Effort[];
  /** Hãng của model đang chọn, "auto" khi để Tự động chọn model. */
  vendor?: string;
  cap: Effort;
  value: EffortPick;
  onPick: (k: EffortPick) => void;
  /** Chuột vào thanh (đóng menu con đang mở cạnh menu). */
  onEnter?: (e: React.MouseEvent) => void;
}) {
  const box = useRef<HTMLDivElement>(null), rail = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  // Nấc đang ở dưới tay lúc kéo; null: không kéo.
  const [live, setLive] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const stops: EffortPick[] = ["auto", ...levels];
  const free = (k: EffortPick) => k === "auto" || clampEffort(k, cap, levels) === k && levels.indexOf(k) <= top;
  const top = levels.filter((k) => clampEffort(k, cap, levels) === k).length - 1;
  const n = stops.length, last = top + 1;
  const idx = Math.max(0, stops.indexOf(value)), now = live ?? idx, at = stops[now];
  const name = (k: EffortPick) => tr(NAMES[k]);
  const capped = last < n - 1;

  if (levels.length < 2) {
    return (
      <div className="eff" onMouseEnter={onEnter}>
        <div className="eff-h"><span>{tr("Mức độ nỗ lực")}</span></div>
        <p className="eff-n">{levels.length ? tf("Model này luôn chạy ở mức {level}.", { level: name(levels[0]) })
          : tr("Model này không có mức nỗ lực để chọn.")}</p>
      </div>
    );
  }

  const put = (x: number) => box.current?.style.setProperty("--k", String(x / (n - 1)));
  const track = (e: React.PointerEvent, d: Drag) => {
    const raw = Math.max(0, Math.min(n - 1, ((e.clientX - d.left) / d.width) * (n - 1)));
    d.over = raw > last + 0.5;
    d.at = Math.min(last, Math.round(raw));
    put(raw > last ? last + Math.min(GIVE, (raw - last) * GIVE) : magnet(raw));
    setLive(d.at);
    setOver(d.over);
  };
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = rail.current?.getBoundingClientRect();
    if (e.button !== 0 || !e.isPrimary || !r?.width) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, left: r.left, width: r.width, moved: false, at: idx, over: false };
    box.current!.dataset.drag = "tap";
    track(e, drag.current);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved && Math.abs(e.clientX - d.x) < SLOP) return;
    if (!d.moved) { d.moved = true; box.current!.dataset.drag = "on"; }
    track(e, d);
  };
  // Hết một lần kéo. keep: lưu mức đang ở dưới tay; bị ngắt giữa chừng (hệ điều hành lấy con trỏ) thì về mức cũ.
  const end = (e: React.PointerEvent, keep: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    delete box.current!.dataset.drag;
    // Bấm vào một mức bị khóa không đổi lựa chọn; kéo quá thì dừng ở mức cao nhất được phép.
    const to = keep && (d.moved || !d.over) ? d.at : idx;
    put(to);
    setLive(null);
    if (!d.over || d.moved) setOver(false);
    if (stops[to] !== value) onPick(stops[to]);
  };
  const key = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, PageUp: 1, ArrowLeft: -1, PageDown: -1, Home: -n, End: n }[e.key];
    if (step === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    const to = Math.max(0, Math.min(last, idx + step));
    setOver(idx + step > last && capped);
    if (to !== idx) onPick(stops[to]);
  };
  const means = at === "max" && levels.includes("ultra") ? BELOW_ULTRA : VENDOR[vendor ?? ""]?.[at] ?? MEANS[at];
  return (
    <div className="eff" ref={box} data-n={n} onMouseEnter={onEnter}
      style={{ "--k": idx / (n - 1), "--cap": last / (n - 1) } as React.CSSProperties}>
      <div className="eff-h"><span>{tr("Mức độ nỗ lực")}</span><span className="eff-v" key={at}>{name(at)}</span></div>
      <div className="et" role="slider" tabIndex={0} aria-label={tr("Mức độ nỗ lực")} aria-orientation="horizontal"
        aria-valuemin={0} aria-valuemax={last} aria-valuenow={now} aria-valuetext={`${name(at)}. ${tr(means)}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={(e) => end(e, true)}
        onPointerCancel={(e) => end(e, false)} onLostPointerCapture={(e) => end(e, false)} onKeyDown={key}>
        <div className="et-rail" ref={rail}>
          <i className="et-fill" />
          {stops.map((k, i) => <i key={k} className="et-dot" style={{ left: `${(i / (n - 1)) * 100}%` }} />)}
          <span className="et-run"><span className="et-knob" /></span>
        </div>
        <div className="et-names" aria-hidden="true">
          {stops.map((k, i) => (
            <span key={k} className={`${i === now ? "on" : ""}${free(k) ? "" : " locked"}`}
              title={free(k) ? undefined : tr("Quản trị viên đã khóa mức này")}
              style={{ left: `${(i / (n - 1)) * 100}%` }}>{name(k)}</span>
          ))}
        </div>
      </div>
      <p className="eff-n">{tr(means)}</p>
      {capped && <p className={`eff-n eff-cap${over ? " hit" : ""}`}><I.Lock size={12} />
        {last ? tf("Quản trị viên giới hạn model này tối đa ở mức {level}.", { level: name(stops[last]) })
          : tr("Quản trị viên đã khóa các mức của model này.")}</p>}
    </div>
  );
}
