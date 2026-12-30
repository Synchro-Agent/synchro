"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Trình duyệt của Levitate: một hàng nói agent đang dùng trình duyệt nào và cho đổi, bên dưới là trình duyệt của
// Synchro xem trực tiếp, hoặc tình trạng Chrome của người dùng (trang ở đó thì xem ngay trong Chrome).
import { useEffect, useRef, useState } from "react";
import * as I from "../../icons";
import { tr, trc } from "../../i18n";
import { ExtSetup } from "../../browserhub";
import { BrowserPane } from "../../codepanes";
import { hereOf, hostOf } from "../../extlinks";
import type { SpaceCtx } from "../frame/spacectx";
import { LogRows, webRows } from "./actlog";
import { useWeb, WEB_SAYS, webState, type Web, type WebState } from "./useweb";
import { isWebStep } from "./steps";

type Where = "synchro" | "user";
export function BrowserWork({ c, sid, visible, cloud, autoOpen, setAutoOpen, goto, onGoto }: {
  c: SpaceCtx; sid: number; visible: boolean;
  /** Workspace trên đám mây dùng được: trình duyệt của Synchro chạy ở đó. */
  cloud: boolean;
  autoOpen: boolean; setAutoOpen: (v: boolean) => void; goto: string; onGoto: () => void;
}) {
  const w = useWeb(visible, c.say);
  const { st } = w;
  const [view, setView] = useState<Where>(cloud ? "synchro" : "user");
  // Lượt đang chạy nói rõ trình duyệt nào thì khung theo đúng cái đó, không thì theo lựa chọn của tài khoản.
  const mine = c.busy && !!c.step && isWebStep(c.step);
  const said = mine && (c.step?.input.browser === "user" || c.step?.input.browser === "synchro")
    ? c.step.input.browser : null;
  const target: Where | undefined = said ?? st?.target;
  const picked = useRef(false);
  useEffect(() => { if (target && !picked.current) setView(cloud ? target : "user"); }, [target, cloud]);
  // Có địa chỉ cần mở (trang chạy thử của phiên): nó chỉ mở được ở trình duyệt của Synchro.
  useEffect(() => { if (goto && cloud) setView("synchro"); }, [goto, cloud]);
  const state: WebState = st ? webState(st, w.v, mine) : "none";
  const choose = (x: Where) => {
    picked.current = true;
    setView(x);
    // Chưa ghép Chrome thì chưa có gì để chọn: khung này hiện các bước kết nối.
    if (st && x !== st.target && (x === "synchro" || state !== "none")) void w.prefer(x === "user");
  };
  const open = (k: Where, text: string) => (
    <button type="button" role="radio" aria-checked={view === k} data-testid={`cs-bw-${k}`}
      disabled={k === "synchro" && !cloud} onClick={() => choose(k)}>
      {k === "user" && <i className="cs-mdot" data-on={state === "ready" || state === "acting" || undefined}
        data-warn={state === "paused" || state === "other" || undefined} />}{text}</button>
  );
  return (
    <div className="cs-bw" data-view={view}>
      {st?.allowed !== false && (
        <div className="cs-bw-h">
          <div className="cs-bw-seg" role="radiogroup" aria-label={tr("Levitate dùng trình duyệt nào")}>
            {open("synchro", tr("Trình duyệt của Synchro"))}{open("user", tr("Chrome của bạn"))}</div>
          {view === "user" && st && <span className="cs-bw-s" role="status">{tr(WEB_SAYS[state])}</span>}
        </div>
      )}
      <div className="cs-bw-b" hidden={view !== "synchro"}>
        {cloud ? <BrowserPane sid={sid} visible={visible && view === "synchro"} say={c.say} autoOpen={autoOpen}
          setAutoOpen={setAutoOpen} goto={goto} onGoto={onGoto} />
          : <p className="cs-muted cs-pad">{tr("Trình duyệt của Synchro cần workspace trên đám mây.")}</p>}
      </div>
      {view === "user" && <div className="cs-bw-c"><Chrome c={c} w={w} state={state} /></div>}
    </div>
  );
}

const NOTE: Record<Exclude<WebState, "none">, string> = {
  off: "Bạn đã tắt kết nối này. Bật lại để Levitate dùng được Chrome của bạn.",
  away: "Mở trình duyệt đã cài tiện ích Synchro, nó tự kết nối lại.",
  paused: "Lượt đang chạy đứng yên cho tới khi bạn cho chạy tiếp.",
  acting: "Xem trực tiếp ngay trong Chrome: tab đang làm có viền đậm và nút Dừng.",
  other: "Một đoạn chat khác đang làm trong Chrome của bạn. Phiên này vẫn dùng được.",
  ready: "Cứ nhờ trong phiên này, ví dụ “mở trang quản trị trên Chrome của tôi và chụp lại lỗi”.",
};
function Chrome({ c, w, state }: { c: SpaceCtx; w: Web; state: WebState }) {
  const { st, v } = w;
  if (!st) return <p className="cs-muted" role="status">{tr("Đang kiểm tra…")}</p>;
  if (!st.allowed) return <p className="cs-muted">{tr("Máy chủ chưa bật dịch vụ nối Chrome của bạn.")}</p>;
  if (state === "none") return <>
    <h3>{tr("Kết nối Chrome của bạn")}</h3>
    <p className="cs-muted">
      {tr("Cài tiện ích Synchro một lần. Chat và Levitate dùng chung, với các trang bạn đã đăng nhập.")}</p>
    <ExtSetup st={st} reload={w.reload} say={c.say} /></>;
  const here = st.devices.filter((d) => d.connected && (d.surface ?? "web") === (v.via ?? hereOf(st)));
  const rows = webRows(st).slice(0, 6);
  return <>
    <h3>{here[0] ? <span data-notr>{here[0].name}</span> : tr("Chrome của bạn")}</h3>
    <p className="cs-muted">{state === "paused" && !v.far ? tr("Bạn đã tạm dừng trong Chrome, bấm Tiếp tục ở đó")
      : tr(NOTE[state])}</p>
    {v.tab && <p className="cs-bw-tab"><I.Globe size={14} /><span className="cs-ell" data-notr>
      {v.tab.title || hostOf(v.tab.url)}</span><em data-notr>{hostOf(v.tab.url)}</em></p>}
    <div className="cs-bw-a">
      {(state === "acting" || state === "other") && v.holds && <button type="button" className="cs-setdlg-btn"
        onClick={() => void w.hold(true)}>{tr("Tạm dừng")}</button>}
      {state === "paused" && v.far && <button type="button" className="cs-setdlg-btn"
        onClick={() => void w.hold(false)}>{trc("Tiếp tục", "tạm dừng")}</button>}
      {(state === "acting" || state === "paused") && <button type="button" className="cs-setdlg-btn"
        onClick={() => { c.stop(); w.stop(); }}>{tr("Dừng")}</button>}
      {state === "off" && <button type="button" className="cs-setdlg-btn"
        onClick={() => w.turn(false)}>{trc("Bật", "codeSpace")}</button>}
      <button type="button" className="cs-setdlg-btn" data-testid="cs-bw-set"
        onClick={() => c.openSettings("ext")}>{tr("Cài đặt Extension")}</button>
    </div>
    {rows.length > 0 && <><h4>{tr("Hoạt động gần đây")}</h4><LogRows rows={rows} empty="" /></>}
  </>;
}
