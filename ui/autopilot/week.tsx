"use client";
// Bảy ngày tới của một lịch: vạch rỗng ở đúng giờ, để thấy lịch có đúng ý trước khi tạo. Giờ do máy chủ tính bằng vòng
// của bộ hẹn giờ (POST /api/tasks/fires) và hiện theo múi giờ của việc, như dòng "Khi nào".
import { useEffect, useMemo, useState } from "react";
import { tf, tr, trc } from "../i18n";
import { api } from "./api";
import { rest, wdShort, zoned, zoneWhen } from "./clock";
import type { Schedule } from "./types";

const DAY = 86_400_000;
type Got = { key: string; fires?: number[]; err?: string };

export function Week({ schedule }: { schedule: Schedule }) {
  const key = JSON.stringify(schedule), now = schedule.kind === "once" && schedule.at === undefined;
  const blank = schedule.kind === "once" && schedule.at === "";
  const [got, setGot] = useState<Got | null>(null);
  useEffect(() => {
    if (now || blank) return;
    let stop = false;
    // Đang gõ biểu thức cron thì chờ ngừng tay rồi mới hỏi.
    const t = setTimeout(() => {
      api<{ fires: number[] }>("POST", "/api/tasks/fires", { schedule: JSON.parse(key) as Schedule })
        .then((j) => { if (!stop) setGot({ key, fires: j.fires }); },
          (e: Error) => { if (!stop) setGot({ key, err: e.message }); });
    }, 250);
    return () => { stop = true; clearTimeout(t); };
  }, [key, now, blank]);
  const zone = schedule.tz, fires = got?.fires;
  const days = useMemo(() => {
    const from = Date.now();
    return Array.from({ length: 7 }, (_, i) => {
      const t = from + i * DAY, at = zoned(zone, t);
      return { key: at.day, name: i ? `${wdShort(at.wd)} ${at.d}` : trc("Nay", "autopilot"),
        marks: (fires ?? []).map((x) => zoned(zone, x)).filter((x) => x.day === at.day) };
    });
  }, [zone, fires]);
  if (now) return <p className="auj-nxt">{tr("Chạy ngay khi bạn bấm")}</p>;
  if (blank) return <p className="auj-nxt">{tr("Hãy chọn ngày và giờ chạy.")}</p>;
  // Lịch vừa đổi: giữ hình cũ tới khi có câu trả lời mới, chỉ dòng chữ bên dưới mờ đi.
  const old = got?.key !== key, first = fires?.[0];
  return <>
    <div className="auj-wk" aria-hidden>{days.map((d) => (
      <div key={d.key} className={d.marks.length ? "has" : ""}><span>{d.name}</span>
        <div>{d.marks.map((m) => <i key={`${m.h}:${m.mi}`}
          style={{ left: `${((m.h * 60 + m.mi) / 14.4).toFixed(1)}%` }} />)}
        </div><b>{d.marks.length === 1 ? d.marks[0].hm : d.marks.length ? tf("{n} lần", { n: d.marks.length }) : ""}</b>
      </div>))}</div>
    <p className={`auj-nxt${old ? " old" : ""}`} aria-live="polite">{!got ? tr("Đang tính lịch")
      : got.err ? <span className="auj-bad">{tr(got.err)}</span>
      : first ? `${tf("Lần đầu {t}", { t: zoneWhen(zone, first) })}, ${tf("còn {t}", { t: rest(first) })}`
      : tr("Trong 7 ngày tới chưa có lần nào")}</p>
  </>;
}
