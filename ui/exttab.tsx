"use client";
// Cài đặt → Extension: mọi thứ về tiện ích Synchro cho Chrome / Edge / Brave ở một chỗ. Công tắc Điều khiển trình
// duyệt, hai kết nối Web và Desktop (trạng thái, trình duyệt đã ghép, đổi tên, ngắt, bật / tắt từng bên), cài và cập
// nhật, quyền dùng tab, hoạt động gần đây, rồi dữ liệu của trình duyệt riêng của Synchro (vì nó dùng chung công tắc
// và danh sách trang với Chrome của bạn).
import "./styles/settings.css";
import "./styles/exttab.css";
import { useState } from "react";
import type { Caps, CapsState } from "../shared/catalog";
import { ExtSetup, useExt, useLinkOps, type Add } from "./browserhub";
import { DID, ExtLinks, hereOf, LANE_NAME, LaneIcon, outdated } from "./extlinks";
import * as I from "./icons";
import { locale, tf, tr } from "./i18n";
import { Spinner } from "./spinner";

type Kit = {
  Row: (p: { t: React.ReactNode; d?: React.ReactNode; children?: React.ReactNode }) => React.ReactElement;
  H: (p: { children: React.ReactNode; first?: boolean }) => React.ReactElement;
  Toggle: (p: { on: boolean; set: (v: boolean) => void; disabled?: boolean; label?: string }) => React.ReactElement;
};
type Props = {
  kit: Kit; say: (m: string) => void; st: CapsState; set: (k: keyof Caps, v: boolean) => void;
  confirm: (title: string, text: string, ok: string, fn: () => void) => void;
  /** Cookie, dữ liệu duyệt web và danh sách trang của trình duyệt Synchro. */
  data: React.ReactNode;
};

const when = (at: number) => {
  const d = new Date(at), today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(locale(), today ? { hour: "2-digit", minute: "2-digit" }
    : { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
};

export function ExtTab({ kit, say, st, set, confirm, data }: Props) {
  const { Row, H, Toggle } = kit;
  const { caps: v, locks } = st;
  return <>
    <Row t="Browser control" d={<>
      {tr("Synchro mở trang web, bấm, gõ, điền biểu mẫu giúp bạn: trên Chrome của bạn hoặc trong trình duyệt của nó.")}
      {locks.browse === "admin" && locks.mine === "admin" ? <span className="cap-note warn">
        Your administrator has not enabled a browser for your account: Synchro&apos;s own browser needs Levitate and
        Cloud sandbox, and your own Chrome needs Your Chrome.</span>
        : locks.browse === "admin" ? <span className="cap-note warn">
          Your administrator has not enabled Levitate and Cloud sandbox for your account, so Synchro&apos;s own browser is
          off. Your own Chrome still works through the extension.</span>
          : locks.browse === "server" ? <span className="cap-note warn">
            This server has no workspace service yet, so there is no browser.</span> : null}</>}>
      <Toggle on={v.browse} set={(x) => set("browse", x)}
        disabled={locks.browse === "server" || (!!locks.browse && !v.browse && !v.mine)} />
    </Row>
    {locks.mine === "admin" ? <><H>{tr("Chrome của bạn")}</H>
      <p className="d">Your administrator has not allowed your account to use your own Chrome with Synchro.</p></>
      : locks.mine !== "server" && <Links kit={kit} say={say} st={st} set={set} confirm={confirm} />}
    {locks.browse !== "server" && <><H>{tr("Trình duyệt của Synchro")}</H>
      <p className="d xt-lead">{tr("Synchro làm việc trong trình duyệt này khi không dùng Chrome của bạn. Hỏi trước và danh sách trang áp dụng cho trình duyệt này.")}</p>
      {data}</>}
  </>;
}

function Links({ kit: { Row, H, Toggle }, say, st: { caps: v, paired }, set, confirm }: Omit<Props, "data">) {
  const ext = useExt(true, 4000);
  const { st, reload } = ext;
  const [add, setAdd] = useState<Add>("");
  const ops = useLinkOps(ext, say, () => setAdd("pair"));
  // Chưa ghép trình duyệt nào lúc mở trang: các bước cài đứng trước. Ghép xong không đổi chỗ, để câu báo "Đã kết nối"
  // còn nguyên trước mắt người dùng.
  const [empty, setEmpty] = useState<boolean | null>(null);
  if (st && empty === null) setEmpty(!st.devices.length);
  if (!st) return <p className="d xt-wait"><Spinner className="ag-spin" />{tr("Đang kiểm tra…")}</p>;
  if (!st.allowed) return null;
  const here = hereOf(st), log = st.log ?? [];
  const olds = st.devices.filter((d) => outdated(d.version, st.latest));
  const end = (id: string, name: string) => confirm(tr("Ngắt trình duyệt này?"),
    tf("Synchro sẽ không dùng được {name} nữa. Muốn nối lại thì lấy mã mới.", { name }), tr("Ngắt kết nối"),
    () => ops.remove(id, name));
  const install = <>
    <H>{tr("Cài và cập nhật")}</H>
    {empty ? <div className="xt-card xt-setup"><ExtSetup st={st} reload={reload} say={say} /></div> : <>
      <Row t={tr("Tiện ích Synchro")} d={<>{st.latest && tf("Bản mới nhất {v}.", { v: st.latest })}{" "}
        {olds.length ? <span className="cap-note warn">{tf("{names} đang dùng bản cũ. Tải về, chép đè vào thư mục cũ rồi bấm tải lại ở trang tiện ích.",
          { names: [...new Set(olds.map((d) => d.name))].join(", ") })}</span>
          : tr("Dùng cho Chrome, Edge, Brave.")}</>}>
        <a className="btn" href="/api/browser/ext/download" download><I.Download size={16} />{tr("Tải về")}</a></Row>
      <Row t={tr("Thêm trình duyệt")} d={tr("Cài tiện ích trên máy hoặc trình duyệt khác rồi ghép nối.")}>
        <button className="btn" aria-expanded={add === "all"} onClick={() => setAdd(add === "all" ? "" : "all")}>
          {add === "all" ? tr("Đóng") : tr("Xem cách cài")}</button></Row>
      {add === "all" && <div className="xt-card xt-setup"><ExtSetup st={st} reload={reload} say={say} /></div>}
    </>}
  </>;
  const links = <>
    <H>{tr("Kết nối Web và Desktop")}</H>
    <p className="d">{tr("Web và Desktop là hai kết nối riêng, dùng song song. Ghép mỗi bên một lần, tắt bên này không ảnh hưởng bên kia.")}</p>
    <div className="xt-links">
      <ExtLinks st={st} full ops={{ ...ops, remove: end, pair: empty ? undefined : ops.pair }}
        pairing={add === "pair" && <div className="xt-pair">
          <button className="icon-btn" onClick={() => setAdd("")} aria-label={tr("Đóng")}><I.X size={14} /></button>
          <ExtSetup st={st} reload={reload} say={say} pairOnly /></div>} />
    </div>
  </>;
  return <>
    {empty ? <>{install}{links}</> : links}
    <div className="xt-gap" />
    <Row t={tr("Ưu tiên Chrome của bạn")} d={tf("Đoạn chat ở {name} làm trên Chrome của bạn trước, trừ khi bạn nhờ dùng trình duyệt của Synchro.",
      { name: LANE_NAME[here] })}>
      <Toggle on={v.mine} set={(x) => set("mine", x)} disabled={!v.browse || (!v.mine && !paired)} /></Row>
    {!empty && install}
    <H>{tr("Quyền dùng tab")}</H>
    <Row t={tr("Nhóm tab Synchro")} d={tr("Mặc định. Synchro chỉ dùng tab nó tự mở và tab bạn chia sẻ.")} />
    <Row t={tr("Mọi tab đang mở")} d={tr("Synchro dùng được mọi tab, kể cả tab bạn đang xem.")} />
    <p className="d xt-after">{tr("Đổi quyền ngay trong Chrome: bấm biểu tượng Synchro trên thanh công cụ, chọn ở mục Điều khiển.")}</p>
    <H>{tr("Hoạt động gần đây")}</H>
    {log.length ? <ul className="xt-card xt-log">{log.map((x, i) => (
      <li key={`${x.at}-${i}`}><LaneIcon s={x.s} /><span className="xt-log-l">{DID[x.kind] && <b>{tr(DID[x.kind])}</b>}{" "}
        <span data-notr>{x.label || (DID[x.kind] ? "" : x.kind)}</span></span>
        <span className="xt-log-s" data-notr>{LANE_NAME[x.s]} · {when(x.at)}</span></li>))}</ul>
      : <p className="d">{tr("Chưa có thao tác nào trên Chrome của bạn.")}</p>}
  </>;
}
