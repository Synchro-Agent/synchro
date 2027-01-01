"use client";
// Bằng gì (trình duyệt hay Levitate) và model kèm mức nỗ lực của một việc.
import {
  allowsModel, AUTO_EFFORTS, clampEffort, codeViewOnly, effortCap, isEffort, modelEfforts,
} from "../../shared/catalog";
import * as I from "../icons";
import { tr, trc } from "../i18n";
import { lazyView } from "../lazy";
import { Dropdown } from "../listbox";
import { AUTO, modelName, useModels } from "../models";
import type { JobDraft } from "./draft";

// Giữ sẵn chỗ cao bằng thanh (ui/styles/efforttrack.css) để tờ việc không xô khi tệp về.
const EffortTrack = lazyView(() => import("../efforttrack").then((m) => m.EffortTrack),
  <div className="auj-eff0" aria-hidden />);

export type Use = "auto" | "synchro" | "user" | "code";
export const useOf = (d: Pick<JobDraft, "browser" | "engine">): Use => (d.engine === "code" ? "code" : d.browser);
export const USES: Record<Use, { name: string; note: string }> = {
  auto: { name: "Tự chọn trình duyệt",
    note: "Trình duyệt của Synchro, chỉ dùng Chrome của bạn khi cần tài khoản đã đăng nhập" },
  synchro: { name: "Trình duyệt của Synchro", note: "Chạy trên máy chủ, không đụng tới Chrome của bạn" },
  user: { name: "Chrome của bạn", note: "Dùng tài khoản đã đăng nhập. Chrome tắt thì chờ tối đa 12 giờ" },
  code: { name: "Levitate", note: "Workspace riêng giữ lại giữa các lần chạy: tệp, lệnh, git, pull request" },
};
type Props = { d: JobDraft; set: (x: Partial<JobDraft>) => void };

/** code: tài khoản dùng được Levitate. chrome: quản trị viên cho dùng Chrome của người dùng. */
export function UseEdit({ d, set, code, chrome }: Props & { code: boolean; chrome: boolean }) {
  const cur = useOf(d), list = (Object.keys(USES) as Use[]).filter((k) => k !== "code" || code);
  // Rời Levitate thì về trình duyệt vừa chọn; vào Levitate thì giữ nguyên lựa chọn trình duyệt cho lần quay lại.
  const pick = (k: Use) => set(k === "code" ? { engine: "code" } : { engine: "chat", browser: k });
  return <div className="auj-ops" role="radiogroup" aria-label={trc("Bằng gì", "autopilot")}>{list.map((k) => {
    const off = k === "user" && !chrome;
    return <button key={k} type="button" role="radio" aria-checked={k === cur} disabled={off}
      className={k === cur ? "on" : ""} onClick={() => pick(k)}>
      <span className="auj-ck">{k === cur && <I.Check size={14} />}</span>
      <span className="au-tx"><b>{tr(USES[k].name)}</b>
        <span>{tr(off ? "Quản trị viên chưa cho phép tài khoản của bạn dùng" : USES[k].note)}</span></span>
    </button>;
  })}</div>;
}

/** Bộ chọn model của khung chat đổi cả mức nỗ lực riêng của người dùng, nên ở đây dùng thẳng ô chọn và thanh trượt. */
export function ModelEdit({ d, set }: Props) {
  const m = useModels(), value = d.model;
  // Model chỉ Levitate thấy (codeViewOnly) không ở đây: việc chạy bằng Levitate để Tự động thì chọn được cả model đó.
  const groups = m.providers.map((p) => ({ name: p.name, models: p.models
    .filter((x) => allowsModel(m.allowed, x.key) && !codeViewOnly(p.kind, x)) })).filter((g) => g.models.length);
  const known = value === AUTO || groups.some((g) => g.models.some((x) => x.key === value));
  const from = m.providers.find((p) => p.models.some((x) => x.key === value));
  const levels = value === AUTO ? AUTO_EFFORTS : modelEfforts(from?.kind, from?.models.find((x) => x.key === value));
  const cap = effortCap(m.effort, value);
  return <>
    <Dropdown block label="Model" value={value} onChange={(model) => set({ model })} options={[
      { value: AUTO, label: "Tự động", sub: "Chọn model hợp với việc, lỗi thì chuyển model khác" },
      ...groups.flatMap((g) => g.models.map((x) => ({ value: x.key, label: x.name, group: g.name, notr: true }))),
      ...(known ? [] : [{ value, label: modelName(value), notr: true }]),
    ]} />
    {m.loaded && <div className="auj-eff"><EffortTrack levels={levels} vendor={value === AUTO ? AUTO : from?.kind}
      cap={cap} value={isEffort(d.effort) ? clampEffort(d.effort, cap, levels) : AUTO}
      onPick={(effort) => set({ effort })} /></div>}
  </>;
}
