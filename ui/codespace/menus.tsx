"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Các menu và bảng nổi của ô soạn Levitate: nút + (tệp, thư mục, connector, kỹ năng, Brain, dự án), chế độ làm việc,
// menu ⋮ (luật dự án, kiểu xem, kiểu trả lời, xuất, làm gọn), menu lệnh / và @, bảng lệnh ⌘K, bảng ngữ cảnh, bảng mức
// dùng, thẻ tin chờ. Mỗi bảng mang data-testid của bảng tương ứng ở ứng dụng gốc (context-menu-popup,
// slash-command-menu, agy-context-popup, agy-stats-popup, queued-messages-card, .agy-fastpick) để Prism trang trí;
// chữ là của Synchro.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import * as I from "../icons";
import { tf, tr, trc } from "../i18n";
import { FLOATING, isAway, useClickAway } from "../clickaway";
import { MODES, PRESETS } from "../codeconst";
import { STYLE_DESC, STYLE_LABEL, type CodeStyle } from "../../shared/codestyle";
import { TVIEW_LABEL, type TView } from "../agentui";
import { resetText, useUsage, vendorPct, type UsageState } from "../usagering";
import { fold } from "../listbox";
import { useLayer } from "../esclayer";
import { PlusSub, pickIcon, SUBS, type SubKind, type SubState } from "./powers/pickui";
import { fmtK, ruleLabel, type Ctx, type MentionItem, type Queued, type Rules,
  type SlashItem } from "./compose";

// Khung nổi gắn vào <body> như popper của bản gốc (thanh dưới của ô soạn cắt phần tràn), đặt ngay trên nút mở, mang
// FLOATING để cú bấm vào khung không bị tính là bấm ra ngoài. right: canh mép phải của khung theo mép phải của nút.
// over: khung mở lên trên phần tử này (thẻ ô soạn) thay vì ngay trên nút, để không che chữ đang gõ. alt: đặt theo phần
// tử này khi nút mở đang ẩn (hai vòng số đo nằm trong menu ⋮ lúc thanh dưới hẹp).
export function Popper({ anchor, children, right, over, alt }: {
  anchor: RefObject<HTMLElement | null>; children: ReactNode; right?: boolean; over?: RefObject<HTMLElement | null>;
  alt?: RefObject<HTMLElement | null>;
}) {
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number; avail: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const own = anchor.current?.getBoundingClientRect();
      const r = own?.width ? own : alt?.current?.getBoundingClientRect() ?? own;
      if (!r) return;
      const w = box.current?.offsetWidth ?? 340;
      const x = right ? r.right - w : r.left;
      const left = Math.max(8, Math.min(x, innerWidth - w - 8));
      // Mở lên trên (thanh soạn ở đáy); nút ở gần mép trên (menu của dòng phiên) mà phía dưới rộng hơn thì mở
      // xuống. avail: chỗ trống theo hướng mở; bảng cao hơn thì cuộn bên trong thay vì tràn khỏi màn hình.
      const top = over?.current?.getBoundingClientRect().top ?? r.top;
      const h = box.current?.scrollHeight ?? 0, up = top - 24, down = innerHeight - r.bottom - 24;
      setAt(h > up && down > up ? { left, top: r.bottom + 8, avail: down }
        : { left, bottom: innerHeight - top + 8, avail: up });
    };
    place();
    const t = requestAnimationFrame(place);
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => {
      cancelAnimationFrame(t); removeEventListener("resize", place); removeEventListener("scroll", place, true);
    };
  }, [anchor, right, over, alt]);
  return createPortal(
    <div ref={box} data-radix-popper-content-wrapper="" {...{ [FLOATING]: "" }} className="cs-pop"
      style={at ? { left: at.left, top: at.top, bottom: at.bottom, ["--cs-avail" as string]: `${at.avail}px` }
        : { visibility: "hidden", left: 0, bottom: 0 }}>{children}</div>,
    document.body,
  );
}
// Menu mở / đóng bằng nút, đóng khi bấm ra ngoài hay Esc.
export function useMenu() {
  const [open, setOpen] = useState(false);
  const ref = useClickAway(() => setOpen(false));
  useLayer(open, () => setOpen(false));
  return { open, setOpen, ref };
}
export function Item({ icon, label, desc, onPick, checked, testid }: {
  icon?: ReactNode; label: string; desc?: string; onPick: () => void; checked?: boolean; testid?: string;
}) {
  return (
    <button type="button" role={checked === undefined ? "menuitem" : "menuitemradio"} aria-checked={checked}
      className="agy-overlay-item cs-mi" data-testid={testid} onClick={onPick}>
      <span className="cs-mi-l">{icon}{label}</span>
      {desc && <em>{desc}</em>}
      {checked && <I.Check size={14} />}
    </button>
  );
}

/** Nút + đầu thanh dưới của ô soạn. Nút và các ô chọn tệp ẩn là con trực tiếp của ô đầu tiên của thanh dưới như bản
 *  gốc (Prism vẽ nút đó thành nút tròn thêm ngữ cảnh và ẩn ô chọn tệp), nên trả về một mảnh, không bọc thêm thẻ. */
export function PlusMenu({ onFiles, onUpload, onErr, mac, subs, ...picks }: {
  onFiles: (f: FileList | null, dir?: boolean) => void; onUpload: () => void; onErr: () => void;
  /** Việc chỉ Synchro Desktop làm được. */
  mac?: { folder: () => void; shot: () => void };
  /** Các trang con tài khoản này được dùng. */
  subs: SubKind[];
} & SubState) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<SubKind | null>(null);
  useEffect(() => { if (!open) setSub(null); }, [open]);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (isAway(btn.current, e.target)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  useLayer(open, () => setOpen(false));
  const m = { open, setOpen };
  const dir = useRef<HTMLInputElement>(null), zip = useRef<HTMLInputElement>(null);
  const pick = (f: () => void) => () => { m.setOpen(false); f(); };
  return (
    <>
      <button ref={btn} type="button" aria-haspopup="menu" aria-expanded={m.open} data-testid="cs-plus-button"
        aria-label={tr("Thêm tệp và ngữ cảnh")}
        title={tr("Thêm tệp và ngữ cảnh (hoặc gõ @ để chọn tệp, / để chọn lệnh)")}
        onClick={() => m.setOpen(!m.open)}>
        <I.Plus size={16} /></button>
      <input ref={dir} type="file" hidden multiple {...({ webkitdirectory: "", directory: "" } as object)}
        onChange={(e) => { onFiles(e.target.files, true); e.target.value = ""; }} />
      <input ref={zip} type="file" accept=".zip" hidden
        onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
      {m.open && sub && (
        <Popper anchor={btn}><PlusSub kind={sub} {...picks} back={() => setSub(null)} close={() => setOpen(false)} />
        </Popper>
      )}
      {m.open && !sub && (
        <Popper anchor={btn}>
          <div data-testid="context-menu-popup" role="menu" className="cs-menu cs-menu-s">
            <Item icon={<I.Clip size={15} />} label={tr("Tải tệp lên")} onPick={pick(onUpload)} testid="cs-upload" />
            <Item icon={<I.Folder size={15} />} label={tr("Tải cả thư mục")}
              onPick={pick(() => dir.current?.click())} />
            <Item icon={<I.Archive size={15} />} label={tr("Tải tệp .zip")} onPick={pick(() => zip.current?.click())} />
            <Item icon={<I.Alert size={15} />} label={tr("Dán log lỗi / stack trace")} onPick={pick(onErr)}
              testid="cs-paste-error" />
            {mac && <>
              <Item icon={<I.FolderPlus size={15} />} label={tr("Thư mục trên máy")} onPick={pick(mac.folder)}
                testid="cs-mac-folder" />
              <Item icon={<I.Camera size={15} />} label={tr("Chụp màn hình")} onPick={pick(mac.shot)}
                testid="cs-mac-shot" />
            </>}
            {!!subs.length && <div className="cs-menu-hr" role="separator" />}
            {SUBS.filter((x) => subs.includes(x.k)).map((x) => (
              <button key={x.k} type="button" role="menuitem" aria-haspopup="menu" className="agy-overlay-item cs-mi"
                data-testid={`cs-plus-${x.k}`} onClick={() => setSub(x.k)}>
                <span className="cs-mi-l">{x.icon}{x.label()}</span><I.ChevronR size={13} /></button>
            ))}
            <div className="cs-menu-note">
              {tr("Tải lên mọi loại tệp, không tự lọc. Có thể kéo thả vào khung chat.")}</div>
          </div>
        </Popper>
      )}
    </>
  );
}

const modeIcon = (k: string, s = 14) => (k === "auto" ? <I.Flow size={s} /> : k === "plan" ? <I.Layers size={s} />
  : k === "debug" ? <I.Alert size={s} /> : <I.Code size={s} />);
/** Chế độ làm việc: Tự động / Plan / Code / Debug. */
export function ModeMenu({ mode, setMode, say, over }: {
  mode: string; setMode: (m: string) => void; say: (m: string) => void; over?: RefObject<HTMLElement | null>;
}) {
  const m = useMenu();
  const cur = MODES.find((x) => x.k === mode) ?? MODES[0];
  const label = `${tr("Chế độ")}: ${tr(cur.short)}`;
  return (
    <div ref={m.ref} className="cs-pop-anchor">
      <button type="button" className="cs-chip" data-testid="cs-mode-trigger" aria-haspopup="menu"
        aria-expanded={m.open} data-mode={mode}
        aria-label={label} title={tr(cur.desc)} onClick={() => m.setOpen(!m.open)}>
        {modeIcon(mode)}<span className="cs-chip-t">{tr(cur.short)}</span><I.Chevron size={13} /></button>
      {m.open && (
        <Popper anchor={m.ref} over={over}>
          <div data-testid="context-menu-popup" role="menu" className="cs-menu" aria-label={tr("Chế độ")}>
            {MODES.map((x) => (
              <Item key={x.k} icon={modeIcon(x.k, 15)} label={tr(x.label)} desc={tr(x.desc)} checked={mode === x.k}
                testid={`cs-mode-${x.k}`}
                onPick={() => { setMode(x.k); m.setOpen(false); say(`${tr("Chế độ")}: ${tr(x.short)}`); }} />
            ))}
          </div>
        </Popper>
      )}
    </div>
  );
}

/** Mở bảng của một vòng số đo từ menu ⋮; shown: vòng đang có chỗ trên thanh dưới. */
export type RingApi = { open: () => void; shown: () => boolean };
type RingRef = RefObject<RingApi | null>;
/** Menu ⋮: phiên mới, luật dự án, kiểu xem, kiểu trả lời, xuất .md, làm gọn phiên. */
export function MoreMenu(p: {
  rules: Rules; setRules: (r: Rules) => void; view: TView; setView: (v: TView) => void; style: CodeStyle;
  setStyle: (s: CodeStyle) => void; onNew: () => void; onExport: () => void; onSummarize: () => void; canSum: boolean;
  say: (m: string) => void; onGuide?: () => void; onSettings?: () => void;
  /** Vòng ngữ cảnh và mức dùng: không còn chỗ trên thanh dưới thì thành hai dòng trong menu này. */
  rings: { ctx: RingRef; usage: RingRef };
}) {
  const { rules, setRules, view, setView, style, setStyle, onNew, onExport, onSummarize, canSum, say } = p;
  const m = useMenu();
  const [sub, setSub] = useState(false);
  const [custom, setCustom] = useState(rules.custom);
  // Mở lại menu thì về trang đầu và lấy luật riêng đang lưu (bỏ phần gõ dở chưa Lưu).
  useEffect(() => { if (!m.open) setSub(false); else setCustom(rules.custom); }, [m.open]); // eslint-disable-line
  const done = (f: () => void) => () => { f(); m.setOpen(false); };
  const { ctx, usage } = p.rings;
  return (
    <div ref={m.ref} className="cs-pop-anchor">
      <button type="button" className="cs-icon" data-testid="cs-more-button" aria-haspopup="menu" aria-expanded={m.open}
        aria-label={trc("Thêm", "menu")} title={trc("Thêm", "menu")}
        onClick={() => m.setOpen(!m.open)}><I.Dots size={16} /></button>
      {m.open && !sub && (
        <Popper anchor={m.ref} right>
          <div data-testid="context-menu-popup" role="menu" className="cs-menu">
            <Item icon={<I.Plus size={15} />} label={trc("Phiên mới", "codeSpace")} onPick={done(onNew)} />
            <button type="button" role="menuitem" aria-haspopup="menu" className="agy-overlay-item cs-mi"
              data-testid="cs-rules-item" onClick={() => setSub(true)}>
              <span className="cs-mi-l"><I.Sliders size={15} />{tr("Luật dự án")}</span>
              <em data-notr>{tr(ruleLabel(rules))}</em><I.ChevronR size={13} /></button>
            <Item icon={<I.Download size={15} />} label={tr("Xuất cuộc trò chuyện (.md)")} onPick={done(onExport)} />
            {ctx.current && !ctx.current.shown() && <Item icon={<I.Gauge size={15} />} label={tr("Ngữ cảnh")}
              testid="cs-ctx-item" onPick={done(ctx.current.open)} />}
            {usage.current && !usage.current.shown() && <Item icon={<I.CircleDashed size={15} />}
              label={tr("Mức dùng")} testid="cs-usage-item" onPick={done(usage.current.open)} />}
            {canSum && <Item icon={<I.Layers size={15} />} label={tr("Làm gọn phiên")} onPick={done(onSummarize)} />}
            {p.onGuide && <Item icon={<I.Book size={15} />} label={tr("Hướng dẫn")} testid="cs-guide-item"
              onPick={done(p.onGuide)} />}
            {p.onSettings && <Item icon={<I.Gear size={15} />} label={tr("Cài đặt")} testid="cs-settings-item"
              onPick={done(p.onSettings)} />}
            <div className="cs-mgroup-h" role="presentation">{tr("Kiểu xem")}</div>
            {(["normal", "thinking", "verbose"] as TView[]).map((k) => (
              <Item key={k} label={tr(TVIEW_LABEL[k])} checked={view === k} onPick={done(() => setView(k))} />
            ))}
            <div className="cs-mgroup-h" role="presentation">{tr("Kiểu trả lời")}</div>
            {(["default", "explain", "learn"] as CodeStyle[]).map((k) => (
              <Item key={k} label={tr(STYLE_LABEL[k])} desc={tr(STYLE_DESC[k])} checked={style === k}
                onPick={done(() => { setStyle(k); say(`${tr("Kiểu trả lời")}: ${tr(STYLE_LABEL[k])}`); })} />
            ))}
          </div>
        </Popper>
      )}
      {m.open && sub && (
        <Popper anchor={m.ref} right>
          <div data-testid="context-menu-submenu-popup" role="menu" className="cs-menu cs-menu-w"
            aria-label={tr("Luật dự án cho phiên này")}>
            <div className="cs-mgroup-h">{tr("Luật dự án cho phiên này")}</div>
            {PRESETS.map((x) => (
              <Item key={x.k} label={x.label} desc={tr(x.rule)} checked={rules.preset === x.k}
                onPick={done(() => {
                  setRules({ ...rules, preset: x.k }); say(tf("Đã áp dụng: {name}", { name: x.label }));
                })} />
            ))}
            <div className="cs-custom">
              <textarea rows={3} className="agy-textarea cs-ta" aria-label={tr("Luật riêng")} value={custom}
                placeholder={tr("Tự viết luật riêng, ví dụ: luôn dùng pnpm, comment bằng tiếng Việt…")}
                onChange={(e) => setCustom(e.target.value)} />
              <div className="cs-row-btns">
                <button type="button" className="cs-chip"
                  onClick={done(() => setRules({ preset: "none", custom: "" }))}>{tr("Bỏ luật")}</button>
                <button type="button" className="cs-chip" data-primary disabled={!custom.trim()}
                  onClick={done(() => { setRules({ preset: "custom", custom }); say(tr("Đã lưu luật tùy chỉnh")); })}>
                  {tr("Lưu")}</button>
              </div>
            </div>
          </div>
        </Popper>
      )}
    </div>
  );
}

// Đi bằng phím trong danh sách dài: mục đang chọn luôn nằm trong phần thấy được.
const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });
/** Bảng lệnh / ngay trên ô soạn, chọn bằng ↑ ↓ rồi Tab hay ↵: một danh sách phẳng rộng 390px không tiêu đề như bảng
 *  lệnh của chủ nhà gốc (replica.css .ag-slash-popover). */
export function SlashMenu({ anchor, items, at, onPick, onHover }: {
  anchor: RefObject<HTMLElement | null>; items: SlashItem[]; at: number; onPick: (x: SlashItem) => void;
  onHover: (i: number) => void;
}) {
  return (
    <Popper anchor={anchor}>
      <div id="cs-cmd" data-testid="slash-command-menu" role="listbox" className="cs-menu cs-menu-slash"
        aria-label={tr("Lệnh nhanh")}>
        {items.map((x, k) => (
          <div key={x.pick?.id ?? x.cmd} ref={k === at ? intoView : undefined} role="option" tabIndex={-1}
            aria-selected={k === at} data-highlighted={k === at || undefined} data-skill={x.pick ? "" : undefined}
            className="agy-overlay-item cs-mi" onMouseEnter={() => onHover(k)}
            onMouseDown={(e) => { e.preventDefault(); onPick(x); }}
            // Bấm không có nhấn chuột trước: trình đọc màn hình, context-guard của Prism gọi click(). Bấm chuột thật đã
            // chọn từ lúc nhấn, bảng đóng trước khi có click.
            onClick={() => onPick(x)}>
            {/* Mốc nhãn mục của bảng lệnh chủ nhà gốc: Prism tìm lệnh theo đúng phần tử này. */}
            <span className="cs-mi-l">{x.pick && (x.lib ? <I.Package size={14} /> : pickIcon("skill"))}
              <b data-testid="menu-option-label" data-notr>{x.cmd}</b>
              <span className="cs-muted" data-notr={!!x.pick || undefined}>{x.pick ? x.desc : tr(x.desc)}</span></span>
          </div>
        ))}
      </div>
    </Popper>
  );
}
const G_ORDER = ["File", "Hàm", "Folder", "Codebase", "Connector", "Brain", "Dự án", "Docs"] as const;
const gName = (g: string) => (g === "Hàm" ? "@Function" : g === "Dự án" ? tr("Dự án")
  : g === "Connector" || g === "Brain" ? g
  : `@${g}`);
const gIcon = (g: string) => (g === "Connector" ? pickIcon("conn", 15) : g === "Brain" ? pickIcon("note", 15)
  : g === "Dự án" ? pickIcon("project", 15) : g === "Codebase" ? <I.Layers size={15} />
  : g === "Folder" ? <I.Folder size={15} />
  : g === "Docs" ? <I.Globe size={15} /> : g === "Hàm" ? <I.Code size={15} /> : <I.File size={15} />);
export function MentionMenu({ anchor, items, at, onPick, onHover, doc, onDoc, onDocCancel }: {
  anchor: RefObject<HTMLElement | null>; items: MentionItem[]; at: number; onPick: (it: MentionItem) => void;
  onHover: (i: number) => void; doc: boolean; onDoc: (url: string) => void; onDocCancel: () => void;
}) {
  return (
    <Popper anchor={anchor}>
      <div id="cs-cmd" data-testid="slash-command-menu" role="listbox" className="cs-menu"
        aria-label={tr("Nhắc đến")}>
        {doc ? (
          <div className="cs-custom">
            <div className="cs-mgroup-h">{tr("Thêm tài liệu từ link")}</div>
            <input autoFocus className="agy-field cs-ta" aria-label={tr("Thêm tài liệu từ link")}
              placeholder="https://docs.example.com/api" onKeyDown={(e) => {
                if (e.key === "Enter") onDoc((e.target as HTMLInputElement).value);
                if (e.key === "Escape") onDocCancel();
              }} />
            <span className="cs-menu-note">{tr("Nhấn Enter để thêm · Esc để hủy")}</span>
          </div>
        ) : !items.length ? (
          <div className="cs-menu-note">{tr("Chưa có tệp nào. Dùng + để tải tệp, thư mục hoặc .zip.")}</div>
        ) : G_ORDER.map((g) => {
          const list = items.filter((x) => x.g === g);
          return !!list.length && (
            <div key={g} role="group" aria-label={g} data-group={g} data-notr>
              <div className="cs-mgroup-h" data-notr>{gName(g)}</div>
              {list.map((it) => {
                const i = items.indexOf(it);
                return (
                  <div key={it.g + it.label + (it.pick?.id ?? it.project?.id ?? "")} role="option"
                    ref={i === at ? intoView : undefined} tabIndex={-1} aria-selected={i === at}
                    data-highlighted={i === at || undefined} className="agy-overlay-item cs-mi"
                    onMouseEnter={() => onHover(i)} onMouseDown={(e) => { e.preventDefault(); onPick(it); }}>
                    <span className="cs-mi-l">{gIcon(g)}<span data-notr={g !== "Docs" && g !== "Codebase"}>
                      {g === "Docs" || g === "Codebase" ? tr(it.label) : it.label}</span></span>
                    {it.login && <em>{tr("Đăng nhập lại")}</em>}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </Popper>
  );
}

export type PalItem = { t: string; d: string; f: () => void; k?: string };
/** Bảng lệnh ⌘K: đổi chế độ / luật, xuất .md, phiên mới, nhảy tới một tin nhắn. */
export function Palette({ items, onClose }: { items: PalItem[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  useLayer(true, onClose);
  // Mọi lệnh đều hiện và cuộn được; gõ thì lọc theo từng từ, không cần dấu.
  const keys = useMemo(() => items.map((x) => fold(`${x.t} ${x.d} ${x.k ?? ""}`)), [items]);
  const shown = useMemo(() => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    return items.filter((_, k) => words.every((w) => keys[k].includes(w)));
  }, [items, keys, q]);
  const list = useRef<HTMLDivElement>(null);
  const byKey = (k: number) => { setI(k); list.current?.children[k]?.scrollIntoView({ block: "nearest" }); };
  const run = (x?: PalItem) => { onClose(); x?.f(); };
  return createPortal(
    <div className="cs-veil cs-veil-top" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="agy-fastpick cs-pal" role="dialog" aria-label={tr("Bảng lệnh")} {...{ [FLOATING]: "" }}>
        <input autoFocus type="text" value={q} aria-label={tr("Bảng lệnh")} className="agy-field cs-pal-in"
          placeholder={tr("Gõ lệnh: đổi chế độ, đổi luật, tìm lịch sử…")}
          onChange={(e) => { setQ(e.target.value); setI(0); }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown") { e.preventDefault(); byKey((i + 1) % Math.max(1, shown.length)); }
            if (e.key === "ArrowUp") { e.preventDefault(); byKey((i - 1 + shown.length) % Math.max(1, shown.length)); }
            if (e.key === "Enter") { e.preventDefault(); run(shown[i]); }
          }} />
        <div role="listbox" aria-label={tr("Bảng lệnh")} className="cs-pal-list" ref={list}>
          {shown.map((x, k) => (
            <div key={x.t + k} role="option" tabIndex={-1} aria-selected={k === i}
              data-highlighted={k === i || undefined}
              className="cs-mi" onMouseEnter={() => setI(k)} onMouseDown={(e) => { e.preventDefault(); run(x); }}>
              <span className="cs-mi-l">{x.t}</span><em>{x.d}</em>
            </div>
          ))}
          {!shown.length && <div className="cs-menu-note">{tr("Không có lệnh nào khớp")}</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

// Vòng tròn nhỏ ở thanh dưới: phần đã dùng vẽ bằng màu chữ của Prism (currentColor), nền là vòng mờ của cùng màu.
function Ring({ pct }: { pct: number }) {
  const r = 6.4, c = 2 * Math.PI * r;
  return (
    <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden className="cs-ring">
      <circle cx="8" cy="8" r={r} fill="none" strokeWidth="1.8" stroke="currentColor" opacity=".22" />
      <circle cx="8" cy="8" r={r} fill="none" strokeWidth="1.8" stroke="currentColor" strokeLinecap="round"
        strokeDasharray={`${(c * Math.max(pct, 0.01)) / 100} ${c}`} transform="rotate(-90 8 8)" />
    </svg>
  );
}
function Bar({ parts }: { parts: number[] }) {
  return (
    <div className="cs-bar" aria-hidden>
      {parts.map((p, i) => <i key={i} style={{ width: `${Math.max(0, Math.min(100, p))}%`, opacity: 1 - i * 0.2 }} />)}
    </div>
  );
}

function useRingApi(api: RingRef, m: ReturnType<typeof useMenu>) {
  const { setOpen, ref } = m;
  useEffect(() => {
    api.current = { open: () => setOpen(true), shown: () => !!ref.current?.offsetWidth };
  }, [api, setOpen, ref]);
}

export type CtxUse = { hist: number; files: number; sys: number; draft: number; total: number; free: number;
  pct: number; max: number };
/** Bảng ngữ cảnh: phần đã dùng theo nhóm, tệp trong ngữ cảnh (bật / tắt, ghim, xóa), làm gọn phiên. */
export function CtxRing({ use, ctx, setCtx, tok, cut, onSummarize, canSum, api, alt }: {
  use: CtxUse; ctx: Ctx[]; setCtx: (f: (c: Ctx[]) => Ctx[]) => void; tok: (s: string) => number;
  /** Tệp dài hơn chỗ còn lại: số dòng được gửi trên số dòng của tệp. */
  cut: Map<string, [number, number]>;
  onSummarize: () => void; canSum: boolean; api: RingRef; alt: RefObject<HTMLElement | null>;
}) {
  const m = useMenu();
  useRingApi(api, m);
  const [list, setList] = useState(false);
  const pc = (x: number) => `${((x / use.max) * 100).toFixed(1)}%`;
  const segs = [
    { k: "Lịch sử hội thoại", v: use.hist }, { k: "Tệp đính kèm", v: use.files },
    { k: "Lời nhắc hệ thống", v: use.sys }, { k: "Đang soạn", v: use.draft },
  ];
  const label = tf("Ngữ cảnh: {pct}% đã dùng", { pct: Math.round(use.pct) });
  const flip = (id: number, p: Partial<Ctx>) => setCtx((a) => a.map((x) => (x.id === id ? { ...x, ...p } : x)));
  return (
    <div ref={m.ref} className="cs-pop-anchor">
      <button type="button" className="cs-icon" data-testid="cs-ctx-button" aria-haspopup="dialog"
        aria-expanded={m.open}
        aria-label={label} title={label} onClick={() => m.setOpen(!m.open)}><Ring pct={use.pct} /></button>
      {m.open && (
        <Popper anchor={m.ref} right alt={alt}>
          <div data-testid="agy-context-popup" role="dialog" aria-label={tr("Ngữ cảnh")} className="cs-menu cs-menu-w">
            <div className="cs-stat-h"><b>{tf("{pct}% đã dùng", { pct: Math.round(use.pct) })}</b>
              <span className="cs-muted" data-notr>{fmtK(use.total)} / {fmtK(use.max)}</span></div>
            <Bar parts={segs.map((x) => (x.v / use.max) * 100)} />
            {segs.map((x) => (
              <div key={x.k} className="cs-stat-row"><span>{tr(x.k)}</span>
                <span className="cs-muted" data-notr>{fmtK(x.v)} · {pc(x.v)}</span></div>
            ))}
            <div className="cs-stat-row"><span>{tr("Còn trống")}</span>
              <span className="cs-muted" data-notr>{fmtK(use.free)} · {pc(use.free)}</span></div>
            {ctx.filter((c) => !c.off && cut.has(c.name)).map((c) => (
              <div key={c.id} className="cs-menu-note" data-testid="cs-ctx-cut">
                {tf("{name}: chỉ gửi {a} trên {b} dòng vì hết chỗ", { name: c.name.split("/").pop() ?? c.name,
                  a: cut.get(c.name)![0], b: cut.get(c.name)![1] })}</div>
            ))}
            {ctx.length > 0 && (
              <>
                <button type="button" className="agy-overlay-item cs-mi" aria-expanded={list}
                  onClick={() => setList(!list)}>
                  <span className="cs-mi-l"><I.ChevronR size={12} />{tr("Tệp trong ngữ cảnh")}</span>
                  <span className="cs-muted" data-notr>{ctx.length}</span></button>
                {list && ctx.map((c) => (
                  <div key={c.id} className="cs-ctx-row" data-off={c.off || undefined}>
                    <button type="button" role="switch" aria-checked={!c.off} className="cs-icon"
                      aria-label={tf("Bật/tắt {name}", { name: c.name })} onClick={() => flip(c.id, { off: !c.off })}>
                      {c.off ? <I.X size={13} /> : <I.Check size={13} />}</button>
                    <span className="cs-att-n" data-notr>{c.name}</span>
                    <span className="cs-muted" data-notr>{fmtK(tok(c.text))}</span>
                    <button type="button" className="cs-icon" aria-label={c.pinned ? tr("Bỏ ghim") : tr("Ghim")}
                      onClick={() => flip(c.id, { pinned: !c.pinned })}>
                      {c.pinned ? <I.PinOff size={13} /> : <I.Pin size={13} />}</button>
                    <button type="button" className="cs-icon" aria-label={tr("Xóa")}
                      onClick={() => setCtx((a) => a.filter((x) => x.id !== c.id))}><I.Trash size={13} /></button>
                  </div>
                ))}
                {list && (
                  <button type="button" className="cs-chip" onClick={() => setCtx((a) => a.filter((x) => x.pinned))}>
                    {tr("Xóa tệp chưa ghim")}</button>
                )}
              </>
            )}
            <div className="cs-stat-row">
              <span className="cs-muted">{tf("Còn {n} trước khi đầy", { n: fmtK(use.free) })}</span>
              <button type="button" className="cs-chip" disabled={!canSum}
                onClick={() => { m.setOpen(false); onSummarize(); }}>{tr("Làm gọn phiên")}</button>
            </div>
          </div>
        </Popper>
      )}
    </div>
  );
}

// Mục Mức dùng trong Cài đặt của trang chat (trang khác, tải hẳn: không đi qua bộ định tuyến của Next).
const USAGE_LINK = "/#s=Usage";
const LIMIT: Record<string, string> = {
  session: "Giới hạn phiên", weekly: "Hằng tuần · mọi model", daily: "Hôm nay · chi phí API",
};
function StatRow({ label, pct, note }: { label: string; pct: number; note?: string }) {
  return (
    <div className="cs-stat">
      <div className="cs-stat-row"><span>{label}</span>
        <span className="cs-muted" data-notr>{note ? `${note} · ` : ""}{Math.round(pct)}%</span></div>
      <Bar parts={[pct]} />
    </div>
  );
}
// Phần trăm của vòng tròn: nguồn chạy lượt kế tiếp ở chế độ Tự động, không thì cửa sổ / hạn mức gần chạm nhất.
function usagePct(st: UsageState, auto: boolean) {
  if (auto && st.next) return st.next.pct;
  const live = st.vendors?.filter((v) => v.mode !== "none") ?? [];
  if (auto) return Math.max(0, ...live.map(vendorPct));
  if (st.sub) return Math.max(0, ...st.sub.windows.map((w) => (w.status === "rejected" ? 100 : w.usedPct ?? 0)));
  return Math.max(0, ...st.limits.filter((l) => l.limit !== null).map((l) => l.pct), st.credit?.pct ?? 0);
}
/** Bảng mức dùng: gói đã đăng nhập (cửa sổ phiên / tuần), hạn mức chi phí khóa API, số dư. */
export function UsageRing({ model, api, alt }: {
  model: string; api: RingRef; alt: RefObject<HTMLElement | null>;
}) {
  const m = useMenu();
  useRingApi(api, m);
  const auto = !model.includes("/");
  const { st } = useUsage(auto ? "*" : model.split("/")[0]);
  const pct = st ? usagePct(st, auto) : 0;
  const label = st ? `${tr("Mức dùng")}: ${Math.round(pct)}%` : tr("Mức dùng");
  const live = st?.vendors?.filter((v) => v.mode !== "none") ?? [];
  return (
    <div ref={m.ref} className="cs-pop-anchor">
      <button type="button" className="cs-icon" data-testid="cs-usage-button" aria-haspopup="dialog"
        aria-expanded={m.open}
        aria-label={label} title={label} onClick={() => m.setOpen(!m.open)}><Ring pct={pct} /></button>
      {m.open && (
        <Popper anchor={m.ref} right alt={alt}>
          <div data-testid="agy-stats-popup" role="dialog" aria-label={tr("Mức dùng")} className="cs-menu cs-menu-w">
            <div className="cs-stat-h"><b>{auto ? tr("Mức dùng · Tự động chọn hãng") : tr("Mức dùng")}</b></div>
            {!st && <div className="cs-menu-note" role="status">{tr("Đang tải…")}</div>}
            {st && auto && live.map((v) => (
              <StatRow key={v.vendor} pct={vendorPct(v)}
                label={`${v.name} · ${v.mode === "plan" ? trc("gói", "codeSpace") : trc("Khóa API", "mức dùng")}`} />
            ))}
            {st && !auto && st.sub?.windows.map((w) => (
              <StatRow key={w.window} label={tr(w.label)} pct={w.status === "rejected" ? 100 : w.usedPct ?? 0}
                note={resetText(w.idle ? null : w.resetsAt ?? null, !w.idle && !!w.resetsAt)} />
            ))}
            {st && (auto ? live.some((v) => v.mode === "api") : !st.sub) && st.limits.map((l) => (
              <StatRow key={l.key} label={tr(LIMIT[l.key])} pct={l.limit === null ? 0 : l.pct}
                note={l.limit === null ? tr("Không giới hạn") : resetText(l.resetAt, l.active)} />
            ))}
            {st && !auto && st.credit && <StatRow label={tr("Số dư API")} pct={st.credit.pct} />}
            {st && auto && !live.length && (
              <div className="cs-menu-note">
                {tr("Chưa kết nối hãng AI nào. Đăng nhập gói hoặc thêm khóa API ở Cài đặt → Providers.")}</div>
            )}
            <a className="agy-overlay-item cs-mi" href={USAGE_LINK}>
              <span className="cs-mi-l">{tr("Xem chi tiết mức dùng")}</span><I.ChevronR size={13} /></a>
          </div>
        </Popper>
      )}
    </div>
  );
}

/** Thẻ tin chờ trên ô soạn: tin đang ghép vào việc đang làm, tin sẽ gửi khi lượt xong; bỏ được từng tin. */
export function QueueCard({ items, onCancel }: { items: Queued[]; onCancel: (id: number) => void }) {
  if (!items.length) return null;
  return (
    <div data-testid="queued-messages-card" className="cs-queue" role="status">
      <div className="cs-queue-h"><span className="rounded-full" data-notr>{items.length}</span>
        {tr("Tin chờ gửi")}</div>
      {items.map((x) => (
        <div key={x.id} className="cs-queue-row" data-mode={x.mode}>
          <span className="cs-muted cs-queue-k">
            {x.mode === "steer" ? tr("Đang ghép vào việc đang làm") : trc("Gửi sau", "codeSpace")}</span>
          <span className="cs-att-n" data-notr>{x.text}</span>
          <button type="button" className="cs-icon" aria-label={tr("Bỏ tin này")} title={tr("Bỏ tin này")}
            onClick={() => onCancel(x.id)}><I.X size={13} /></button>
        </div>
      ))}
    </div>
  );
}
