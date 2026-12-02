// Nhóm nút của máy Mac trên thanh công cụ (ui/workbar.tsx): việc chờ duyệt và khung của máy (Terminal, Tệp, Màn
// hình…). Chỉ Synchro Desktop tải tệp này, nên mã và CSS của nhóm không nằm trong trang đầu của web.
"use client";
import "../styles/desktop.css";
import { tr, trc } from "../i18n";
import type { IconName } from "../phosphor-data";
import type { DeskStatus, PanelId, SynchroDesktopWebApi } from "../../shared/desktop/webapi";
import type { WorkItem } from "../workbar";

/** Khung của máy Mac: chỉ hiện khi app đã có khung đó (khung của phần sau như Simulator chưa có thì không hiện). */
const panel = (o: { id: PanelId; icon: IconName; name: () => string; keys?: WorkItem["keys"] }): WorkItem => ({
  ...o,
  group: "mac",
  available: (e) => !!e.desk && !!e.status?.shell?.panels.includes(o.id),
  active: (e) => e.status?.shell?.panel === o.id,
  run: (e) => e.desk?.togglePanel(o.id),
});

export const MAC_ITEMS: WorkItem[] = [
  {
    id: "approvals", group: "mac", icon: "ShieldCheck",
    name: () => tr("Việc chờ duyệt"),
    available: (e) => !!e.desk && (e.status?.pending ?? 0) > 0,
    count: (e) => e.status?.pending ?? 0,
    run: (e) => e.desk?.showApprovals(),
  },
  panel({ id: "terminal", icon: "MacTerminal", name: () => tr("Terminal trên máy Mac"), keys: ["⌘J", "Meta+J"] }),
  panel({ id: "files", icon: "MacFolder", name: () => tr("Tệp trên máy Mac"), keys: ["⇧⌘E", "Shift+Meta+E"] }),
  panel({ id: "computer", icon: "Monitor", name: () => tr("Màn hình máy Mac"), keys: ["⇧⌘M", "Shift+Meta+M"] }),
  panel({ id: "simulator", icon: "Cube", name: () => tr("Simulator trên máy Mac") }),
  panel({ id: "diff", icon: "Compare", name: () => tr("Thay đổi trên máy Mac") }),
  panel({ id: "scan", icon: "Image", name: () => trc("Magic Scan", "khung") }),
];

/** Trạng thái cửa sổ: đọc một lần rồi nghe thay đổi. Trả hàm ngừng nghe. */
export function watchStatus(d: SynchroDesktopWebApi, cb: (s: DeskStatus) => void): () => void {
  let live = true;
  d.status().then((x) => { if (live) cb(x); }).catch((e: unknown) => console.warn("[desk] status:", e));
  const off = d.onStatus((x) => { if (live) cb(x); });
  return () => { live = false; off(); };
}
