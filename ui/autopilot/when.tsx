"use client";
// Khi nào: chọn loại lịch, giờ và múi giờ của một việc.
import { Dropdown } from "../listbox";
import { tf, tr, trc } from "../i18n";
import { TimePick } from "../timepick";
import { sameZone } from "./clock";
import type { JobDraft } from "./draft";
import { DAYS, dayStr, tz, ZONES, type Kind } from "./time";

const KINDS: [Kind, string][] = [
  ["once", "Ngay bây giờ"], ["at", "Một lần"], ["hourly", "Mỗi vài giờ"], ["daily", "Mỗi ngày"],
  ["weekdays", "Ngày làm việc"], ["weekly", "Mỗi tuần"], ["cron", "Cron"],
];
const HOURS = [1, 2, 3, 4, 6, 8, 12];
/** "Asia/Ho_Chi_Minh" là "Việt Nam", còn lại là tên thành phố. */
export const zoneName = (z: string) => (z === "Asia/Ho_Chi_Minh" ? trc("Việt Nam", "autopilot")
  : z.split("/").pop()!.replace(/_/g, " "));

/** savedDay: ngày hẹn đang lưu của việc. Ngày đó có thể đã qua (việc chạy xong, hay đang chờ Chrome từ hôm qua): không
 *  đổi ngày thì vẫn lưu được phần khác; chọn ngày khác thì sớm nhất là hôm nay. */
export function WhenEdit({ d, set, savedDay }: {
  d: JobDraft; set: (x: Partial<JobDraft>) => void; savedDay?: string;
}) {
  const here = tz(), zones = [d.zone, here, ...ZONES]
    .filter((x, i, l) => x && l.findIndex((y) => sameZone(x, y)) === i);
  const clock = d.kind === "daily" || d.kind === "weekdays" || d.kind === "weekly" || d.kind === "at";
  return <>
    <div className="auj-chs" role="radiogroup" aria-label={trc("Khi nào", "autopilot")}>{KINDS.map(([k, name]) => (
      <button key={k} type="button" role="radio" aria-checked={d.kind === k} className={d.kind === k ? "on" : ""}
        onClick={() => set({ kind: k })}>{tr(name)}</button>
    ))}</div>
    {d.kind !== "once" && <div className="auj-flds">
      {d.kind === "hourly" && <div className="auj-fld"><span>{tr("Cách nhau")}</span>
        <Dropdown<number> label="Cách nhau" value={d.every} onChange={(every) => set({ every })} minWidth={140}
          options={HOURS.map((n) => ({ value: n, label: tf("{n} giờ", { n }), notr: true }))} /></div>}
      {d.kind === "weekly" && <div className="auj-fld"><span>{tr("Vào")}</span>
        <Dropdown<number> label="Vào" value={d.weekday} onChange={(weekday) => set({ weekday })} minWidth={160}
          options={DAYS.map((x, i) => [i, x] as const)} /></div>}
      {d.kind === "at" && <label className="auj-fld"><span>{tr("Ngày")}</span>
        <input className="field auj-date" type="date" value={d.day} aria-required aria-label={tr("Ngày")}
          min={savedDay === d.day ? undefined : dayStr(Date.now())} onChange={(e) => set({ day: e.target.value })} />
      </label>}
      {clock && <div className="auj-fld"><span>{tr("Lúc")}</span>
        <TimePick value={d.time} onChange={(time) => set({ time })} /></div>}
      {d.kind === "cron" && <label className="auj-fld wide"><span>{trc("Biểu thức", "autopilot")}</span>
        <input className="field mono" value={d.cron} maxLength={120} spellCheck={false} data-notr
          placeholder="0 8 * * 1-5" onChange={(e) => set({ cron: e.target.value })} /></label>}
      <div className="auj-fld"><span>{trc("Múi giờ", "autopilot")}</span>
        <Dropdown<string> label={trc("Múi giờ", "autopilot")} value={d.zone} onChange={(zone) => set({ zone })}
          minWidth={240} options={zones.map((x) => ({
            value: x, label: zoneName(x), sub: sameZone(x, here) ? `${x}, ${tr("múi giờ của máy này")}` : x, notr: true,
          }))} /></div>
    </div>}
    {d.kind === "cron"
      && <p className="auj-hint">{tr("Phút, giờ, ngày, tháng, thứ. Mỗi giờ chạy tối đa một lần.")}</p>}
  </>;
}
