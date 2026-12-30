"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Ruột của dòng trạng thái (livebar.tsx): đang làm gì, xem, nhật ký, tạm dừng, dừng, về Tự động.
import { type ReactNode, useEffect, useRef, useState } from "react";
import * as I from "../../icons";
import { tr, trc } from "../../i18n";
import type { ToolStep } from "../../agentui";
import { desk, useDeskStatus } from "../../desktop/bridge";
import { useMachine } from "../../desktop/machine";
import type { SpaceCtx } from "../frame/spacectx";
import { Popper, useMenu } from "../menus";
import { LogRows, MacLog, webRows } from "./actlog";
import { useWeb } from "./useweb";
import { chromeWords, macWords } from "./words";

/** Chỗ hẹp chỉ còn hình, nên tên luôn nằm cả ở aria-label. */
function Act({ id, icon, label, run, open }: {
  id: string; icon: ReactNode; label: string; run: () => void;
  /** Nút mở bảng nhật ký: đang mở hay không. */
  open?: boolean;
}) {
  return (
    <button type="button" className="cs-live-b" data-testid={`cs-live-${id}`} aria-label={label} title={label}
      aria-haspopup={open === undefined ? undefined : "dialog"} aria-expanded={open} onClick={run}>
      {icon}<span>{label}</span></button>
  );
}

function Bar({ c, kind, text, paused, onPause, onResume, onStop, log }: {
  c: SpaceCtx; kind: "mac" | "web"; text: string; paused: boolean;
  /** null: chỗ này không tạm dừng hay chạy tiếp được. */
  onPause: (() => void) | null; onResume: (() => void) | null;
  onStop: () => void; log: ReactNode;
}) {
  const chat = c.sid === null ? null : `code-${c.sid}`;
  const mac = useMachine(chat);
  const m = useMenu();
  const act = paused ? onResume : onPause;
  const full = kind === "mac" || mac ? !!mac?.full : c.perm.mode === "full";
  const toAuto = () => {
    const api = desk()?.machine;
    if (!mac || !api || !chat) { c.perm.set("auto"); return; }
    api.lower(chat).catch((e: unknown) => {
      console.warn("[code-space] về Tự động:", e);
      c.say(tr("Chưa đổi được, hãy thử lại"));
    });
  };
  return (
    <div className="cs-live" data-testid="cs-live" data-kind={kind} data-paused={paused || undefined}>
      <span className="cs-live-i">{kind === "mac" ? <I.Monitor size={14} /> : <I.Globe size={14} />}</span>
      <span className="cs-live-t" role="status" aria-live="polite" title={text} data-notr>{text}</span>
      <div className="cs-live-a">
        {full && <Act id="auto" icon={<I.Rocket size={14} />} label={tr("Về Tự động")} run={toAuto} />}
        <Act id="watch" icon={<I.Eye size={14} />} label={trc("Xem", "điều khiển máy")}
          run={() => c.openPane(kind === "mac" ? "screen" : "browser")} />
        <div ref={m.ref} className="cs-pop-anchor">
          <Act id="log" icon={<I.History size={14} />} label={trc("Nhật ký", "điều khiển máy")} open={m.open}
            run={() => m.setOpen(!m.open)} />
          {m.open && <Popper anchor={m.ref} right>
            <div className="cs-menu cs-mlog-w" role="dialog" aria-label={trc("Nhật ký", "điều khiển máy")}>{log}</div>
          </Popper>}
        </div>
        {act && <Act id={paused ? "resume" : "pause"} icon={paused ? <I.Play size={14} /> : <I.Pause size={14} />}
          label={paused ? trc("Tiếp tục", "tạm dừng") : tr("Tạm dừng")} run={act} />}
        <Act id="stop" icon={<I.Stop size={12} />} label={tr("Dừng")} run={onStop} />
      </div>
    </div>
  );
}

export function MacBar({ c, step }: { c: SpaceCtx; step: ToolStep }) {
  const paused = useDeskStatus()?.phase === "paused";
  // Bấm nút, điền ô không ghi tên ứng dụng: lấy của bước gần nhất có ghi.
  const app = useRef("");
  if (typeof step.input.app === "string" && step.input.app) app.current = step.input.app;
  const d = desk();
  const fail = (e: unknown) => {
    console.warn("[code-space] tạm dừng máy:", e);
    c.say(tr("Chưa đổi được, hãy thử lại"));
  };
  return <Bar c={c} kind="mac" paused={paused} text={paused ? tr("Synchro trên máy này đang tạm dừng")
    : macWords(step, app.current)} onPause={() => void d?.pause().catch(fail)}
    onResume={() => void d?.askResume().catch(fail)} onStop={c.stop}
    log={<MacLog chat={c.sid === null ? null : `code-${c.sid}`} />} />;
}

/** Chỉ hiện khi bước này chạy trên Chrome của người dùng; trình duyệt của Synchro có dải riêng ngay trong khung. */
export function WebBar({ c, step }: { c: SpaceCtx; step: ToolStep }) {
  const w = useWeb(true, c.say, 1500);
  const { st, v } = w;
  const at = v.last?.at ?? 0;
  // Thao tác đầu tiên của tiện ích sau khi bước này bắt đầu cho biết chắc nó chạy trên Chrome của người dùng.
  const from = useRef(Date.now());
  const said = step.input.browser;
  const [seen, setSeen] = useState(false);
  useEffect(() => { if (v.acting || v.paused || at > from.current) setSeen(true); }, [v.acting, v.paused, at]);
  if (!st || !v.via || v.off) return null;
  if (said === "synchro" || (said !== "user" && !seen && st.target !== "user")) return null;
  const now = v.last && at > from.current - 5000 ? v.last : null;
  const text = v.paused ? (v.far ? tr("Đã tạm dừng trong Chrome của bạn")
    : tr("Bạn đã tạm dừng trong Chrome, bấm Tiếp tục ở đó")) : chromeWords(now?.kind ?? "", now?.label ?? "", true);
  return <Bar c={c} kind="web" paused={v.paused} text={text}
    onPause={v.holds ? () => void w.hold(true) : null} onResume={v.far ? () => void w.hold(false) : null}
    onStop={() => { c.stop(); w.stop(); }} log={<LogRows rows={webRows(st)} empty={tr("Chưa có hoạt động nào.")} />} />;
}
