"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Mục Extension của hộp thoại Cài đặt: cùng dữ liệu và tên gọi với Cài đặt → Extension của Synchro (một tiện ích, hai
// kết nối Web và Desktop), vẽ bằng thẻ và dòng của hộp thoại này.
import { useContext, useState, type ReactNode } from "react";
import * as I from "../../icons";
import { locale, tf, tr, trc } from "../../i18n";
import { setCaps, useCaps } from "../../capsclient";
import { ExtSetup, useExt, useLinkOps, type Add } from "../../browserhub";
import {
  hereOf, hostOf, LANE_NAME, outdated, statusOf, surfacesOf, USES, type ExtDevice, type ExtState,
} from "../../extlinks";
import { otherSurface, type Surface } from "../../../shared/surface";
import { Badge, Card, Finding, Line, Toggle } from "../settingskit";
import { chromeWords } from "./words";

type Say = (m: string) => void;
type Ops = ReturnType<typeof useLinkOps>;
const when = (at: number) => {
  const d = new Date(at), today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(locale(), today ? { hour: "2-digit", minute: "2-digit" }
    : { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
};
const Btn = (p: { onClick: () => void; children: ReactNode; danger?: boolean; open?: boolean; label?: string }) => (
  <button type="button" className="cs-setdlg-btn" data-danger={p.danger ? "" : undefined} aria-expanded={p.open}
    aria-label={p.label} onClick={p.onClick}>{p.children}</button>
);

/** Một trình duyệt đã ghép: quyền dùng tab, số bản, lần dùng gần nhất, đổi tên, ngắt (bấm hai lần). */
function Device({ d, ops, latest }: { d: ExtDevice; ops: Ops; latest?: string | null }) {
  const [name, setName] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const save = () => { if (name !== null && name.trim() !== d.name) ops.rename(d.id, name.trim()); setName(null); };
  const old = outdated(d.version, latest);
  if (useContext(Finding).q) return null;
  return (
    <div className="cs-setdlg-row cs-ext-d" data-testid="cs-ext-device">
      {name !== null ? (
        <input className="agy-field cs-setdlg-input" value={name} maxLength={60} autoFocus
          aria-label={tr("Tên trình duyệt")} placeholder={tr("Tên tự động")} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) save();
            if (e.key === "Escape") { e.stopPropagation(); setName(null); }
          }} />
      ) : (
        <div className="cs-setdlg-row-t">
          <span data-k="t"><i className="cs-mdot" data-on={d.connected || undefined} />
            <span data-notr>{d.name}</span></span>
          <span data-k="d">{d.connected ? d.scope === "group" ? tr("Nhóm tab Synchro") : tr("Mọi tab đang mở")
            : d.lastSeen ? tf("Ngoại tuyến, dùng lần cuối {t}", { t: when(d.lastSeen) }) : tr("Ngoại tuyến")}
          {d.version && <> · {tf("bản {v}", { v: d.version })}</>}
          {old && <> · {tr("có bản mới")}</>}</span>
        </div>
      )}
      <div className="cs-setdlg-ctl">
        {name !== null ? <><Btn onClick={() => setName(null)}>{tr("Hủy")}</Btn><Btn onClick={save}>{tr("Lưu")}</Btn></>
          : <><Btn onClick={() => { setSure(false); setName(d.name); }}>{tr("Đổi tên")}</Btn>
            <Btn danger={sure} onClick={() => { if (sure) ops.remove(d.id, d.name); else setSure(true); }}>
              {sure ? tr("Bấm lần nữa để ngắt") : tr("Ngắt kết nối")}</Btn></>}
      </div>
    </div>
  );
}

function Link({ s, st, ops, pairing, onPair }: {
  s: Surface; st: ExtState; ops: Ops; pairing: ReactNode; onPair?: () => void;
}) {
  const here = hereOf(st), v = surfacesOf(st)[s], open = v.acting || (v.paused && !v.off);
  return <>
    <Line t={LANE_NAME[s]} d={<>
      <i className="cs-mdot" data-on={(!!v.via && !v.off) || undefined} data-warn={open || undefined} />
      {tr(statusOf(s, v, here))}
      {s === here && <> · {trc("Tại đây", "tiện ích Chrome")}</>}
      {open && v.tab && <> · <span data-notr>{hostOf(v.tab.url)}</span></>}
      {!open && v.last && <> · {tf("dùng lần cuối {t}", { t: when(v.last.at) })}</>}</>}>
      {open && <Btn onClick={() => ops.stop(s)}>{tr("Dừng")}</Btn>}
      {onPair && !v.off && <Btn onClick={onPair} open={!!pairing}>{pairing ? tr("Đóng")
        : v.paired ? trc("Ghép thêm", "tiện ích Chrome") : trc("Ghép nối", "tiện ích Chrome")}</Btn>}
      <Toggle label={tr(USES[s])} on={!v.off} set={(on) => ops.off(s, !on)} />
    </Line>
    {pairing && <div className="cs-setdlg-row cs-ext-p">{pairing}</div>}
    {st.devices.filter((d) => (d.surface ?? "web") === s)
      .map((d) => <Device key={d.id} d={d} ops={ops} latest={st.latest} />)}
  </>;
}

export function ExtTab({ say }: { say: Say }) {
  const ext = useExt(true, 4000);
  const { st, reload } = ext;
  const { caps, locks, paired } = useCaps();
  const [add, setAdd] = useState<Add>("");
  const { q } = useContext(Finding);
  const ops = useLinkOps(ext, say, () => setAdd("pair"));
  if (locks.mine === "admin") return <Card title={tr("Chrome của bạn")}>
    <Line t={tr("Quản trị viên chưa cho tài khoản này dùng Chrome của mình với Synchro.")} /></Card>;
  if (!st) return <div className="cs-muted" role="status">{tr("Đang kiểm tra…")}</div>;
  if (!st.allowed) return <Card title={tr("Chrome của bạn")}>
    <Line t={tr("Máy chủ chưa bật dịch vụ nối Chrome của bạn.")} /></Card>;
  const here = hereOf(st), log = st.log ?? [], olds = st.devices.filter((d) => outdated(d.version, st.latest));
  const setMine = async (mine: boolean) => { const e = await setCaps({ mine }); if (e) say(e); else reload(); };
  const pair = <ExtSetup st={st} reload={reload} say={say} pairOnly={add === "pair"} />;
  return <>
    <Card title={tr("Kết nối Web và Desktop")}>
      {[here, otherSurface(here)].map((s) => (
        <Link key={s} s={s} st={st} ops={ops} pairing={s === here && add ? pair : null}
          onPair={s === here ? () => setAdd(add ? "" : st.devices.length ? "pair" : "all") : undefined} />
      ))}
      <Line t={tr("Ưu tiên Chrome của bạn")} d={tr("Phiên ở đây làm trên Chrome của bạn trước, trừ khi bạn nhờ dùng "
        + "trình duyệt của Synchro. Ở Toàn quyền thì luôn như vậy khi Chrome đang nối.")}>
        <Toggle label={tr("Ưu tiên Chrome của bạn")} on={caps.mine}
          set={(x) => { if (x && !paired) say(tr("Kết nối Chrome của bạn trước.")); else void setMine(x); }} /></Line>
    </Card>
    <Card title={tr("Cài và cập nhật")}>
      <Line t={tr("Tiện ích Synchro")} d={<>{st.latest && tf("Bản mới nhất {v}.", { v: st.latest })}{" "}
        {olds.length ? <span className="cs-setdlg-warn">{tf(
          "{names} đang dùng bản cũ. Tải về, chép đè vào thư mục cũ rồi bấm tải lại ở trang tiện ích.",
          { names: [...new Set(olds.map((d) => d.name))].join(", ") })}</span>
          : tr("Dùng cho Chrome, Edge, Brave.")}</>}>
        <a className="cs-setdlg-btn" href="/api/browser/ext/download" download>
          <I.Download size={14} />{tr("Tải về")}</a></Line>
    </Card>
    <Card title={tr("Quyền dùng tab")}>
      <Line t={tr("Nhóm tab Synchro")} d={tr("Mặc định. Synchro chỉ dùng tab nó tự mở và tab bạn chia sẻ.")}>
        {st.devices.some((d) => d.scope === "group") && <Badge ok>{tr("Đang dùng")}</Badge>}</Line>
      <Line t={tr("Mọi tab đang mở")} d={tr("Synchro dùng được mọi tab, kể cả tab bạn đang xem.")}>
        {st.devices.some((d) => d.scope === "all") && <Badge ok>{tr("Đang dùng")}</Badge>}</Line>
      <Line t={tr("Đổi trong Chrome")}
        d={tr("Đổi quyền ngay trong Chrome: bấm biểu tượng Synchro trên thanh công cụ, chọn ở mục Điều khiển.")} />
    </Card>
    <Card title={tr("Hoạt động gần đây")}>
      {log.length && !q ? log.slice(0, 12).map((x, i) => (
        <div key={`${x.at}-${i}`} className="cs-setdlg-row cs-ext-l"><span className="cs-ell" data-notr>
          {chromeWords(x.kind, x.label)}</span>
          <span className="cs-muted" data-notr>{LANE_NAME[x.s]} · {when(x.at)}</span></div>
      )) : !log.length && <Line t={tr("Chưa có thao tác nào trên Chrome của bạn.")} />}
    </Card>
  </>;
}
