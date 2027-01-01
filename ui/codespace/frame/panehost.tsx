"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung bên phải của Levitate, chạm mép trên, phải và dưới của cửa sổ: một dải thẻ duy nhất (chỉ những gì đang mở, nút +
// mở thêm), phóng to, đóng, kéo đổi độ rộng. Khung đã mở giữ nguyên khi chuyển thẻ. Terminal chỉ có một thẻ: ở Synchro
// Desktop bên trong nó chọn máy Mac hay đám mây. Khung của app (terminal, tệp, thay đổi, Xcode… của máy Mac) hiện ngay
// trong khung này qua MacSlot. Vỏ ngoài mang móc của ứng dụng gốc mà Prism trang trí (tiling-splitter, .agy-aux-tab,
// toggle-maximize-pane, agy-inset-shell, sidecar-iframe).
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import * as I from "../../icons";
import { tr, trc } from "../../i18n";
import { lazyView } from "../../lazy";
import { TerminalPane } from "../../codepanes";
import type { PanelId } from "../../../shared/desktop/webapi";
import { useCodeUi } from "../../wsclient";
import { MenuItem, MenuList } from "../desk/menu";
import { Popper, useMenu } from "../menus";
import { closeDoc, guardUnload, openDoc, refreshDocs, setAct, useCloseAsk, useDocTabs } from "../solid/filedocs";
import { CodePanel, type Workspace } from "../panes";
import { clampPaneW, PANE_W } from "../work";
import { PANES, type PaneDef, type PaneKey } from "./panes";
import type { SpaceCtx } from "./spacectx";
import { useSlot } from "./useslot";
import { LeadSlot, Where } from "./where";

// Khung trình duyệt kéo theo các bước ghép Chrome của người dùng: chỉ tải khi mở.
const BrowserWork = lazyView(() => import("../machine/browserwork").then((m) => m.BrowserWork));
// Cây thư mục và trình soạn cũng chỉ tải khi mở khung Tệp hay đóng một tệp đang sửa dở.
const FilesPane = lazyView(() => import("../solid/filespane").then((m) => m.FilesPane));
const CloseAsk = lazyView(() => import("../solid/fileview").then((m) => m.CloseAsk), null);
const paneIcon = (d: PaneDef, size: number) => <I.Icon name={d.icon} size={size} />;

/** Một thẻ của dải: hình, tên, nút đóng. raw: tên riêng (tệp, trang), không đi qua bộ dịch. */
function Tab({ id, icon, name, raw, on, testid, closeId, onPick, onClose }: {
  id: string; icon: ReactNode; name: string; raw?: boolean; on: boolean; testid: string; closeId: string;
  onPick: () => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Dải thẻ hẹp thì cuộn: thẻ vừa chọn (cả khi agent mở) luôn nằm trong tầm nhìn.
  useEffect(() => { if (on) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [on]);
  return (
    <div ref={ref} role="tab" tabIndex={0} aria-selected={on} className="agy-aux-tab cs-aux" data-testid={testid}
      data-tab-id={id} title={name} onClick={onPick}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault(); onPick();
      }}>
      {icon}<span className="tab-title cs-ell" data-notr={raw || undefined}>{name}</span>
      <button type="button" className="cs-tab-x" data-testid={closeId} aria-label={tr("Đóng")}
        onClick={(e) => { e.stopPropagation(); onClose(); }}><I.X size={11} /></button></div>
  );
}

/** Chỗ của một khung app: app đặt khung thật lên đúng hình chữ nhật này; lúc nó phải nhường (menu, hộp thoại, đang kéo)
 *  thì còn nền trơn với tên khung. */
function MacSlot({ panel, name, hold, testid }: { panel: PanelId; name: string; hold: boolean; testid?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const on = useSlot(ref, panel, hold);
  return <div ref={ref} className="cs-slot" data-testid={testid ?? "cs-slot"} data-panel={panel}
    data-on={on || undefined}><span>{name}</span></div>;
}

/** Terminal của phiên. Ở Synchro Desktop có hai nơi chạy, chọn ngay trong khung; thư mục trên máy đang mở thì máy Mac
 *  trước, không thì đám mây trước. */
function TermHost({ w, sid, visible, hold }: { w: Workspace; sid: number; visible: boolean; hold: boolean }) {
  const two = w.mac.slot && w.mac.panels.includes("terminal");
  const [pick, setPick] = useState<"mac" | "cloud" | null>(null);
  const first = w.mac.folder || w.status?.available === false ? "mac" : "cloud";
  const side = two ? pick ?? first : "cloud";
  // Terminal trên đám mây chỉ nối (và bật máy) khi người dùng thật sự xem nó.
  const [cloud, setCloud] = useState(side === "cloud");
  useEffect(() => { if (visible && side === "cloud") setCloud(true); }, [visible, side]);
  const off = w.status?.available === false;
  return <>
    {two && <Where label={tr("Terminal chạy ở đâu")} at={side} show={visible} onPick={setPick} items={[
      { k: "mac", text: trc("Máy Mac", "nơi chạy"), full: tr("Terminal của máy Mac"), testid: "cs-term-mac",
        icon: <I.Monitor size={14} /> },
      { k: "cloud", text: trc("Đám mây", "nơi chạy"), full: tr("Terminal trên đám mây"), testid: "cs-term-cloud",
        icon: <I.Cloud size={14} /> }]} />}
    {two && side === "mac" && visible && <MacSlot key={sid} panel="terminal" name={tr("Terminal của máy Mac")}
      hold={hold} />}
    {side === "cloud" && off && <p className="cs-muted cs-pad">{w.status?.reason}</p>}
    {cloud && !off && <div className="cs-term-c" hidden={side !== "cloud"}>
      <TerminalPane sid={sid} visible={visible && side === "cloud"} /></div>}
  </>;
}

function AddPane({ w, have }: { w: Workspace; have: PaneKey[] }) {
  const m = useMenu();
  const btn = useRef<HTMLButtonElement>(null);
  const rest = w.avail.filter((d) => !have.includes(d.k));
  if (!rest.length) return null;
  return (
    <div ref={m.ref} className="cs-pop-anchor">
      <button ref={btn} type="button" className="cs-icon" data-testid="cs-pane-add" aria-haspopup="menu"
        aria-expanded={m.open} aria-label={tr("Mở thêm khung")} title={tr("Mở thêm khung")}
        onClick={() => m.setOpen(!m.open)}><I.Plus size={15} /></button>
      {m.open && <Popper anchor={btn} right><MenuList close={() => m.setOpen(false)} from={btn}>
        {rest.map((d) => <MenuItem key={d.k} icon={paneIcon(d, 15)} label={trc(d.label, "khung")}
          testid={`cs-pane-add-${d.k}`} onPick={() => { m.setOpen(false); w.show(d.k); }} />)}</MenuList></Popper>}
    </div>
  );
}

/** Thân của một khung thường: khung của app khi phiên mở thư mục trên máy, không thì khung của trang. */
function Body({ d, w, sid, c, hold }: { d: PaneDef; w: Workspace; sid: number; c: SpaceCtx; hold: boolean }) {
  const active = w.pane === d.k, panel = w.mac.panelOf(d.k);
  return (
    <div className="cs-pane-in" data-testid={`cs-pane-in-${d.k}`} hidden={!active}>
      {panel ? active && <MacSlot key={sid} panel={panel} name={trc(d.label, "khung")} hold={hold} />
        : d.View && <d.View sid={sid} active={active} say={c.say} arg={w.args[d.k]} c={c} hold={hold} />}
    </div>
  );
}

export function PaneHost({ w, c, onFix, rail, over }: {
  w: Workspace; c: SpaceCtx; onFix: (err: string, code: string, name: string) => void;
  /** Bảng tổng quan đang hiện cạnh khung (chiếm chỗ khi kéo đổi độ rộng). */
  rail: boolean;
  /** Khung phủ kín hội thoại: có nút Quay lại. */
  over: boolean;
}) {
  const { sid, say } = c;
  const [drag, setDrag] = useState<number | null>(null);
  const files = useDocTabs(sid);
  const asking = !!useCloseAsk();
  useFileEvents(sid, c.busy, say);
  const box = useRef<HTMLElement>(null);
  usePaneWidth(box, !!w.pane && !over && !w.max);
  const [lead, setLead] = useState<HTMLElement | null>(null);
  const acts = useRef<HTMLDivElement>(null);
  useActsWidth(acts, box, !!w.pane);
  if (!w.pane) return null;
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const railW = rail ? 300 : 0;
    let x = box.current?.offsetWidth ?? w.width, raf = 0;
    setDrag(x);
    const move = (ev: PointerEvent) => {
      x = clampPaneW(innerWidth - ev.clientX, innerWidth, railW);
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; setDrag(x); });
    };
    const up = () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      cancelAnimationFrame(raf);
      w.setWidth(x); setDrag(null);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  };
  const hold = drag !== null;
  const open = PANES.filter((d) => w.mounted.includes(d.k)).sort((a, b) =>
    w.mounted.indexOf(a.k) - w.mounted.indexOf(b.k));
  // Thẻ Tệp là cây thư mục; mỗi tệp đang mở có thẻ riêng của nó.
  const on = (k: PaneKey) => w.pane === k && (k !== "files" || !files.act || !!w.mac.panelOf("files"));
  const pick = (k: PaneKey) => { if (k === "files" && sid !== null) setAct(sid, null); w.setPane(k); };
  const pickDoc = (p: string) => { if (sid !== null) setAct(sid, p); w.setPane("files"); };
  const own = (k: PaneKey) => w.mounted.includes(k) && !w.mac.panelOf(k);
  const plain = open.filter((d) => d.View || w.mac.panelOf(d.k)).filter((d) => d.k !== "terminal");
  return <LeadSlot.Provider value={lead}>
    <div data-testid="tiling-splitter" className="cs-splitter" role="separator" aria-orientation="vertical"
      aria-label={tr("Kéo để đổi độ rộng")} onPointerDown={startDrag} onDoubleClick={() => w.setWidth(PANE_W)}
      hidden={w.max} />
    {/* Khung mang hình của chủ nhà gốc: vỏ agy-inset-shell chứa khối có thanh thẻ (data-side-panel-strip, mỗi thẻ một
        data-tab-id) cùng thân khung (data-side-panel-body); side-panel-vtabs của Prism dựng thanh thẻ dọc từ đó. Các
        nút của khung đứng ngoài vỏ: Prism xếp mọi nút nằm trong vỏ thành từng hàng trên dải thẻ dọc. */}
    <section ref={box} className="cs-pane" data-testid="cs-pane" data-kind={w.pane}
      data-max={w.max || undefined} data-side-panel-maximized={w.max || undefined} data-over={over || undefined}
      style={w.max || over ? undefined : { width: drag ?? w.width }} aria-label={trc("Khung workspace", "codeSpace")}>
      <div className="cs-pane-host agy-inset-shell">
        <div className="cs-pane-h" data-side-panel-strip="true">
          <div className="cs-pane-tabs" role="tablist">
            {open.map((d) => (
              <Tab key={d.k} id={d.k} icon={paneIcon(d, 14)} name={trc(d.label, "khung")} on={on(d.k)}
                testid={`cs-pane-tab-${d.k}`} closeId={`cs-pane-x-${d.k}`} onPick={() => pick(d.k)}
                onClose={() => w.drop(d.k)} />
            ))}
            {files.tabs.map((d) => (
              <Tab key={d.path} id={d.path} icon={<I.File size={14} />} name={d.title} raw testid="cs-pane-tab-doc"
                on={w.pane === "files" && files.act === d.path} closeId="cs-doc-close" onPick={() => pickDoc(d.path)}
                onClose={() => { if (sid !== null) closeDoc(sid, d.path); }} />
            ))}
            {w.web.tabs.map((t) => (
              <Tab key={t.id} id={String(t.id)} icon={<I.Globe size={14} />} raw={!!t.title} testid="cs-pane-tab-web"
                name={t.title || trc("Trang xem", "codeSpace")} on={w.pane === "web" && w.web.act === t.id}
                closeId="cs-web-close" onPick={() => w.web.pick(t.id)} onClose={() => w.web.close(t.id)} />
            ))}
            {w.panel && <Tab id="block" icon={<I.Code size={14} />} name={w.panel.name} raw testid="cs-pane-tab-block"
              on={w.pane === "block"} closeId="cs-block-close" onPick={() => w.setPane("block")}
              onClose={() => w.drop("block")} />}
          </div>
        </div>
        <div className="cs-pane-b" data-side-panel-body="true">
          {sid !== null && w.mounted.includes("terminal") && (
            <div data-testid="bottom-terminal-panel" className="cs-pane-in" hidden={w.pane !== "terminal"}>
              <TermHost w={w} sid={sid} visible={w.pane === "terminal"} hold={hold} /></div>
          )}
          {sid !== null && own("browser") && (
            <div data-testid="sidecar-iframe-slot" className="cs-pane-in" hidden={w.pane !== "browser"}>
              <BrowserWork c={c} sid={sid} visible={w.pane === "browser"} cloud={w.status?.available !== false}
                autoOpen={w.autoBrowser} setAutoOpen={w.setAutoBrowser} goto={w.goto}
                onGoto={() => w.setGoto("")} /></div>
          )}
          {/* Trang xem của Omni chạy cùng bộ quyền khung mà Prism đặt cho trang xem trong khung tệp; nội dung tệp của
              người dùng nằm trong một khung sandbox riêng bên trong nó. */}
          {w.web.tabs.map((t) => (
            <div key={t.id} className="cs-pane-in" data-testid="cs-web" hidden={w.pane !== "web" || w.web.act !== t.id}>
              <iframe data-testid="sidecar-iframe" className="cs-frame" src={t.url}
                title={t.title || trc("Trang xem", "codeSpace")}
                sandbox="allow-scripts allow-same-origin allow-forms allow-downloads" /></div>
          ))}
          {sid !== null && own("files") && (
            <div className="cs-pane-in" data-testid="cs-files" hidden={w.pane !== "files"}>
              <FilesPane sid={sid} act={files.act} visible={w.pane === "files"} say={say} desk={c.desk} /></div>
          )}
          {sid !== null && plain.map((d) => <Body key={d.k} d={d} w={w} sid={sid} c={c} hold={hold} />)}
          {w.panel && (
            <div className="cs-pane-in" hidden={w.pane !== "block"}>
              <CodePanel key={w.panel.name + w.panel.code.length + (w.panel.fix ?? 0)} panel={w.panel}
                setPanel={w.setPanel} say={say} onFix={onFix} /></div>
          )}
        </div>
      </div>
      {over && <button type="button" className="cs-icon cs-pane-back" data-testid="cs-pane-back" onClick={w.close}
        aria-label={tr("Về hội thoại")} title={tr("Về hội thoại")}><I.Back size={16} /></button>}
      <div ref={acts} className="cs-pane-acts">
        <div ref={setLead} className="cs-pane-lead" />
        <AddPane w={w} have={open.map((d) => d.k)} />
        {!over && <button type="button" className="cs-icon cs-pane-max" data-testid="toggle-maximize-pane"
          onClick={() => w.setMax(!w.max)} aria-label={w.max ? tr("Thu nhỏ") : tr("Phóng to")}
          title={w.max ? tr("Thu nhỏ") : tr("Phóng to")}>
          {w.max ? <I.Collapse size={15} /> : <I.Expand size={15} />}</button>}
        <button type="button" className="cs-icon" data-testid="cs-pane-close" onClick={w.close}
          aria-label={tr("Đóng khung")} title={tr("Đóng khung")}><I.X size={15} /></button>
      </div>
    </section>
    {asking && <CloseAsk say={say} />}
  </LeadSlot.Provider>;
}

/** Nơi khác xin mở một tệp; lượt vừa xong thì tệp đang mở đọc lại, vì agent có thể vừa sửa chính nó. */
function useFileEvents(sid: number | null, busy: boolean, say: (m: string) => void) {
  const want = useCodeUi((s) => s.openFile);
  useEffect(() => {
    if (want && sid !== null) void openDoc(sid, want.path, !!want.diff, say);
  }, [want?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current && !busy && sid !== null) void refreshDocs(sid);
    ran.current = busy;
  }, [busy, sid]);
  useEffect(guardUnload, []);
}

/** Bề rộng cụm nút cuối dải thẻ (đổi theo khung và ngôn ngữ) thành --cs-acts-w: dải thẻ dừng ngay trước nó. Khung hẹp
 *  mang data-tight: nút đổi nơi chạy bớt chữ. */
function useActsWidth(acts: RefObject<HTMLElement | null>, box: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const el = acts.current, pane = box.current;
    if (!on || !el || !pane) return;
    const ro = new ResizeObserver(() => {
      pane.toggleAttribute("data-tight", pane.offsetWidth <= 520);
      pane.style.setProperty("--cs-acts-w", `${el.offsetWidth}px`);
      // Dải hẹp lại thì thẻ đang xem có thể vừa trôi khỏi tầm nhìn.
      pane.querySelector('.cs-aux[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    ro.observe(el);
    ro.observe(pane);
    return () => ro.disconnect();
  }, [acts, box, on]);
}

/** Bề rộng khung bên phải thành biến --cs-pane-w trên <html>: thông báo đứng trên cột hội thoại, không đè khung. */
function usePaneWidth(box: RefObject<HTMLElement | null>, beside: boolean) {
  useEffect(() => {
    const el = box.current, root = document.documentElement;
    if (!el || !beside) return;
    const ro = new ResizeObserver(() => root.style.setProperty("--cs-pane-w", `${el.offsetWidth}px`));
    ro.observe(el);
    return () => { ro.disconnect(); root.style.removeProperty("--cs-pane-w"); };
  }, [box, beside]);
}
