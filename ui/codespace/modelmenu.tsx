"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Bộ chọn model của ô soạn Levitate, dựng theo cấu trúc bảng chọn model của chủ nhà gốc (từ 2.38): nút chọn có ảnh
// biểu tượng hãng rồi tên và mức suy luận; bảng gồm danh sách hàng model (mỗi hàng: biểu tượng, tên, mức suy luận của
// hàng, thẻ thông tin, menu con chọn mức), hàng Orchestra (menu con chọn trưởng nhóm), rồi phần chân: Xem mức dùng
// (menu con) và gói đang dùng với nút Nâng cấp. Mỗi phần mang đúng data-testid / lớp mà Prism đọc: thanh mức suy luận
// của Prism tự gắn ngay sau danh sách, tô màu nhãn mức của từng hàng, ẩn menu con mức suy luận khi thanh đang bật.
// Dữ liệu là của Synchro: danh sách model của Code, mức nỗ lực (codeEffort), Orchestra, mức dùng của gói.
// Hàng không mang lớp đánh dấu "group" của chủ nhà gốc: ở Synchro lớp đó là ô phân đoạn của bộ giao diện chung (nền,
// viền), còn Prism không đọc nó.
import {
  Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject,
} from "react";
import { createPortal } from "react-dom";
import * as I from "../icons";
import { tf, tr, trc, trs } from "../i18n";
import { ModelFiber } from "./hoststore";
import { AUTO, modelName, refreshModels, useModels } from "../models";
import { setActiveEffort } from "../llm";
import { usePref } from "../store";
import { FLOATING, useClickAway } from "../clickaway";
import {
  allowsModel, clampEffort, codeGroups, effortCap, effortsFor, isEffort, type ModelInfo, type ProviderInfo,
} from "../../shared/catalog";
import { codeOnly } from "../../shared/modelrules";
import { codeNote } from "../modellist";
import { resetText, useUsage, vendorPct } from "../usagering";
import { Popper } from "./menus";
import { modelIcon, useHostDark } from "./modelicon";
import { setCodeTeam } from "./teampref";

// Tên mức như chủ nhà gốc, ở mọi ngôn ngữ: thanh kéo của Prism (upstream-client.js, AG_EFFORT_LABELS) viết lại nhãn
// cạnh tên model bằng đúng các tên này, nên dịch ở đây thì cùng một mức hiện hai thứ tiếng.
export const EFFORT_NAME: Record<string, string> = {
  low: "Low", medium: "Medium", high: "High", extra: "Extra High", max: "Max",
};
const effortName = (k: string) => EFFORT_NAME[k] ?? tr("Tự động");
// Trang Mức dùng và trang Providers (nơi đăng nhập / đổi gói của hãng) trong Cài đặt của trang chat.
const USAGE_LINK = "/#s=Usage", PLANS_LINK = "/#s=Providers";
const ICON = 14;
const EFFORT_TIP = "Mức suy luận cao giúp việc khó chính xác hơn, nhưng trả lời chậm hơn và tốn hạn mức hơn.";
const LIMIT: Record<string, string> = {
  session: "Giới hạn phiên", weekly: "Hằng tuần · mọi model", daily: "Hôm nay · chi phí API",
};

/** Các nhóm model của Code: nhóm có agent / model viết code đứng trước, rồi tới model thường của hãng; trong mỗi nhóm,
 *  model riêng cho code (Grok Build, codex…) đứng trước model thường. */
export function useCodeModels() {
  const m = useModels();
  const groups = useMemo(() => {
    const gs = codeGroups(m.providers).map((p) => ({
      ...p, models: [...p.models.filter((x) => codeOnly(x.key)), ...p.models.filter((x) => !codeOnly(x.key))],
    }));
    return [...gs.filter((p) => p.code?.coding), ...gs.filter((p) => !p.code?.coding)];
  }, [m.providers]);
  return { ...m, groups };
}
const groupName = (p: ProviderInfo) => (p.code?.on ? p.code.agent ?? p.name : p.name);
// Câu giải thích Tự động: chỉ kể các nhóm có agent / model viết code (đúng phần Tự động chọn trong đó); chưa có nhóm
// nào thì Tự động dùng model thường của từng hãng. Mỗi câu là một chuỗi liền để bản dịch nhận ra cả câu.
function autoDesc(groups: ProviderInfo[]) {
  const coding = groups.filter((p) => p.code?.coding);
  const told = coding.length ? coding : groups;
  const n = told.length ? ` (${told.map(groupName).join(", ")})` : "";
  return coding.length
    ? `Ưu tiên agent và model viết code${n}: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó`
    : `Dùng model thường của từng hãng${n}: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó`;
}

/** Ảnh biểu tượng 14px của chủ nhà (data-icon), hoặc ô trống cùng cỡ khi hãng không có logo màu / hàng Orchestra, để
 *  nhãn các hàng thẳng cột như bản gốc. */
function ModelIcon({ k, p, name, slot }: { k: string; p?: ProviderInfo | null; name?: string; slot?: boolean }) {
  const dark = useHostDark();
  const u = k ? modelIcon(k, p, name) : null;
  if (!u) {
    return slot ? <span data-icon="" aria-hidden="true" style={{ width: ICON, height: ICON }}
      className="inline-block shrink-0" /> : null;
  }
  return <img data-icon="" data-testid="model-selector-icon" src={dark ? u.dark : u.light} alt="" aria-hidden="true"
    draggable={false} width={ICON} height={ICON} style={{ width: ICON, height: ICON }}
    className="shrink-0 object-contain select-none" />;
}

/** Thẻ của chủ nhà sau tên model: chữ ngắn (Mới) có hay không có câu giải thích, hoặc chỉ nút (i) với câu giải
 *  thích. */
function Tag({ title, desc }: { title?: string; desc?: string }) {
  if (title && desc) {
    return <span className="cs-mtag" data-has-info="" title={desc} aria-label={`${title}: ${desc}`}>
      <span>{title}</span><I.InfoCircle size={12} /></span>;
  }
  if (title) return <span className="cs-mtag">{title}</span>;
  if (desc) {
    return <span role="img" className="cs-minfo" title={desc} aria-label={desc}><I.InfoCircle size={12} /></span>;
  }
  return null;
}

/** Menu con mở sang phải hàng cha (như menu con của chủ nhà); màn hẹp không đủ chỗ thì mở sang trái, không nữa thì đè
 *  ngay dưới hàng. Gắn vào <body> và mang FLOATING để bấm trong menu con không bị tính là bấm ra ngoài bảng. */
function SubMenu({ anchor, id, label, children, wide }: {
  anchor: RefObject<HTMLElement | null>; id: string; label: string; children: ReactNode; wide?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect(), b = box.current;
      if (!r || !b) return;
      const w = b.offsetWidth, h = b.offsetHeight;
      const menu = anchor.current?.closest(".cs-overlay")?.getBoundingClientRect();
      const right = (menu?.right ?? r.right) + 4, left = (menu?.left ?? r.left) - 4 - w;
      const x = right + w <= innerWidth - 8 ? right
        : left >= 8 ? left : Math.max(8, Math.min(r.left, innerWidth - w - 8));
      const y = x === right || x === left ? r.top - 4 : r.bottom + 2;
      setAt({ left: x, top: Math.max(8, Math.min(y, innerHeight - h - 8)) });
    };
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [anchor]);
  return createPortal(
    <div role="presentation" data-nested="" data-open="" {...{ [FLOATING]: "" }} className="cs-pop cs-msub-wrap"
      style={at ?? { visibility: "hidden", left: 0, top: 0 }}>
      <div ref={box} id={id} role="menu" data-nested="" aria-label={label}
        className={`agy-overlay cs-msub${wide ? " cs-msub-w" : ""}`}>{children}</div>
    </div>,
    document.body,
  );
}

// Mở menu con khi rê chuột (trễ một chút như chủ nhà), → hay ↵ trên bàn phím; rời cả hàng lẫn menu con thì đóng.
function useSub() {
  const [open, setOpen] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => clear, []);
  return {
    open,
    set: (k: string | null) => { clear(); setOpen(k); },
    hover: (k: string | null) => { clear(); timer.current = setTimeout(() => setOpen(k), k ? 120 : 260); },
    keep: clear,
  };
}

type Row = { x: ModelInfo; p: ProviderInfo };

export function ModelMenu({ model, setModel, say, sid, over }: {
  model: string; setModel: (k: string) => void; say: (m: string) => void; sid: number | null;
  over?: RefObject<HTMLElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [effort, setEffort] = usePref("codeEffort", "auto");
  const [team, setTeam] = usePref("codeTeam", false);
  const { groups, allowed, loaded, effort: caps } = useCodeModels();
  const ref = useClickAway(() => setOpen(false));
  const sub = useSub();
  const kindOf = (k: string) => groups.find((p) => p.models.some((x) => x.key === k))?.kind;
  const kind = kindOf(model);
  const auto = effort === "auto";
  const effFor = (k: string) => clampEffort(isEffort(effort) ? effort : "medium", effortCap(caps, k), kindOf(k));
  const eff = effFor(model);
  const isTeam = team && model !== AUTO;
  useEffect(() => { setActiveEffort(auto ? "auto" : eff); }, [eff, auto]);
  useEffect(() => { setCodeTeam(isTeam); }, [isTeam]);
  useEffect(() => { if (open) refreshModels(); else sub.set(null); }, [open]); // eslint-disable-line
  // Mở bảng thì cuộn danh sách tới hàng đang chọn (bảng thấp khi ô soạn ở giữa màn hình, hàng chọn dễ nằm khuất).
  // Thanh mức của Prism gắn vào sau một nhịp và làm danh sách thấp đi, nên trong lúc bảng mới hiện còn canh lại mỗi khi
  // danh sách đổi cao, tới khi người dùng tự cuộn.
  const list = useRef<HTMLDivElement>(null);
  const shown = open && loaded;
  useLayoutEffect(() => {
    const l = list.current;
    if (!l) return;
    const fit = () => {
      const s = l.querySelector<HTMLElement>('[role="menuitem"][data-selected="true"]');
      if (!s) return;
      const top = s.offsetTop - l.offsetTop;
      if (top < l.scrollTop || top + s.offsetHeight > l.scrollTop + l.clientHeight) {
        l.scrollTop = Math.max(0, top - Math.round(l.clientHeight / 3));
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(l);
    const stop = () => ro.disconnect();
    l.addEventListener("wheel", stop, { once: true, passive: true });
    l.addEventListener("touchmove", stop, { once: true, passive: true });
    const t = setTimeout(stop, 1500);
    return () => {
      clearTimeout(t); stop();
      l.removeEventListener("wheel", stop); l.removeEventListener("touchmove", stop);
    };
  }, [shown]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [open]);
  const pick = (k: string, asTeam = false, keepOpen = false) => {
    if (k !== AUTO && !allowsModel(allowed, k)) {
      say(tr("Quản trị viên chưa cho phép tài khoản của bạn dùng model này"));
      return;
    }
    setModel(k); setTeam(asTeam);
    if (!keepOpen) setOpen(false);
  };
  const none = loaded && !groups.length;
  const rows: Row[] = groups.flatMap((p) => p.models.map((x) => ({ x, p })));
  const coding = rows.filter((r) => r.p.code?.coding && allowsModel(allowed, r.x.key));
  // Các model trong bảng cùng mức nỗ lực của nhóm, cho bốn tầng React mà thanh mức của Prism đọc (hoststore.tsx).
  const fiberModels = useMemo(() => groups.flatMap((p) => p.models.filter((x) => allowsModel(allowed, x.key))
    .map((x) => ({ key: x.key, name: x.name, efforts: effortsFor(p.kind) }))), [groups, allowed]);
  // Các trưởng nhóm của hàng Orchestra (đúng các hàng trong menu con của nó), cho orchestratorPlanners của Prism.
  const fiberLeads = useMemo(() => {
    const leads = groups.filter((p) => p.code?.coding).flatMap((p) => p.models
      .filter((x) => allowsModel(allowed, x.key))
      .map((x) => ({ key: x.key, name: x.name, efforts: effortsFor(p.kind) })));
    return leads.length >= 2 ? leads : [];
  }, [groups, allowed]);
  // Prism gọi cùng một hàm cho hai việc: kéo thanh mức (cùng model, đổi mức) và bấm hàng model khác (kèm mức nó tự
  // chọn cho hàng đó). Đang để mức Tự động thì đổi model giữ nguyên Tự động, chỉ kéo thanh mới đặt mức cụ thể.
  const pickBoth = (k: string, e: string, keepOpen: boolean, asTeam = false) => {
    const keepAuto = auto && k !== model;
    pick(k, asTeam, keepOpen);
    if (!keepAuto) setEffort(e);
  };
  const cur = rows.find((r) => r.x.key === model);
  const effLabel = (k: string) => effortName(auto ? "auto" : effFor(k));
  const name = none ? tr("Chưa có model") : tr(modelName(model || AUTO));
  const showEff = !(model === AUTO && auto);
  const title = isTeam ? `Orchestra ${name}${showEff ? ` ${effLabel(model)}` : ""}`
    : `${name}${showEff ? ` ${effLabel(model)}` : ""}`;
  // Bốn tầng React của bảng chọn bọc cả nút chọn, như chủ nhà gốc: Prism đọc danh sách model, mức và trưởng nhóm từ
  // chính nút chọn (bảng tuần hoàn khi nhấn giữ, huy hiệu phím nhỏ) chứ không chỉ khi bảng đang mở.
  return (
    <ModelFiber models={fiberModels} leads={fiberLeads} model={model} effort={auto ? "medium" : eff} sid={sid}
      open={open} setOpen={setOpen} pick={pickBoth} team={isTeam} pickTeam={(keep) => pick(model, true, keep)}
      pickLead={(k, e, keep) => pickBoth(k, e, keep, true)}>
    <div ref={ref} className="cs-pop-anchor">
      <button type="button" data-testid="model-selector-trigger" className="cs-chip cs-mtrig" aria-haspopup="menu"
        aria-expanded={open} data-model-label={title} aria-label={tf("Chọn model, đang dùng: {name}", { name: title })}
        onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)}>
        {!isTeam && <ModelIcon k={model === AUTO ? "" : model} p={cur?.p} name={cur?.x.name} />}
        <i className="cs-mtrig-i" aria-hidden="true"><I.Sparkle size={15} /></i>
        {isTeam ? (
          <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap cs-mtrig-l" data-notr>
            <span className="cs-mtrig-n">Orchestra</span>{" "}
            <span className="opacity-70">{name}{showEff ? ` ${effLabel(model)}` : ""}</span></span>
        ) : (
          <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap cs-mtrig-l" data-notr>
            {/* Tên và mức là hai phần tử: hết chỗ thì mức rời đi nguyên chữ, tên giữ lại và cắt bằng dấu ba chấm. */}
            <span className="cs-mtrig-n">{name}</span>{" "}
            {showEff && <span className="opacity-70">{effLabel(model)}</span>}</span>
        )}
        <I.Chevron size={14} />
      </button>
      {open && (
        <Popper anchor={ref} over={over}>
          <div role="menu" aria-label={tr("Chọn model")} className="agy-overlay cs-overlay">
          <div data-testid="model-selector-panel" className="cs-mpanel">
            <div ref={list} className="cs-mlist">
              {!loaded && <div className="cs-menu-note" role="status">{tr("Đang tải danh sách model…")}</div>}
              {none && <div className="cs-menu-note">{tr("Chưa kết nối model nào")}</div>}
              {!none && (
                <div role="menuitem" tabIndex={0} data-testid="model-selector-item" data-model-label={tr("Tự động")}
                  data-selected={model === AUTO} data-auto=""
                  className={`agy-overlay-item cs-mrow cs-mrow-auto ${model === AUTO ? "text-foreground"
                    : "text-secondary-foreground"}`} onClick={() => pick(AUTO)}
                  onKeyDown={(e) => e.key === "Enter" && pick(AUTO)}>
                  <span className="flex items-center gap-1.5 min-w-0 flex-1 truncate">
                    <span data-testid="model-selector-row-label" className="cs-mrow-label">
                      <span className="truncate text-sm text-left">{tr("Tự động")}</span></span>
                    <em data-testid="cs-auto-desc">{tr(autoDesc(groups))}</em>
                  </span>
                  {model === AUTO && <span className="ml-auto flex shrink-0"><I.Check size={14} /></span>}
                </div>
              )}
              {groups.map((p, gi) => (<Fragment key={p.id}>
                <div className="cs-mgroup" role="group" aria-label={groupName(p)} data-testid="cs-model-group">
                  <div className="cs-mgroup-h" data-notr>{groupName(p)}</div>
                  {(() => {
                    const note = codeNote(p, p.models.some((x) => codeOnly(x.key)));
                    return note && <div className="cs-mgroup-note">{note}</div>;
                  })()}
                  {p.models.map((x) => (
                    <EffortRow key={x.key} x={x} p={p} sel={!isTeam && model === x.key} ok={allowsModel(allowed, x.key)}
                      label={effLabel(x.key)} levels={["auto", ...effortsFor(p.kind)]}
                      cur={auto ? "auto" : effFor(x.key)} sub={sub} onPick={(e) => {
                        if (e) setEffort(e);
                        pick(x.key);
                      }} />
                  ))}
                </div>
                {/* Như chủ nhà gốc, hàng Orchestra đứng ngay sau nhóm model đầu (nhóm agent viết code), không
                    chìm cuối bảng. */}
                {gi === 0 && coding.length >= 2 && (
                  <TeamRow rows={coding} sel={isTeam} model={model} label={effLabel} sub={sub}
                    onPick={(k) => pick(k, true)} />
                )}
              </Fragment>))}
            </div>
            {!none && <Foot model={model} kind={kind} cur={cur?.p} sub={sub} />}
          </div>
        </div></Popper>
      )}
    </div>
    </ModelFiber>
  );
}

/** Một hàng model như hàng nhóm mức suy luận của chủ nhà: biểu tượng, tên, mức của hàng, thẻ; menu con chọn mức. */
function EffortRow({ x, p, sel, ok, label, levels, cur, sub, onPick }: {
  x: ModelInfo; p: ProviderInfo; sel: boolean; ok: boolean; label: string; levels: string[]; cur: string;
  sub: ReturnType<typeof useSub>; onPick: (effort?: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const id = useId();
  const open = sub.open === x.key;
  const desc = codeOnly(x.key) ? tr("Model riêng cho viết code") : undefined;
  return (
    <div ref={row} role="menuitem" tabIndex={ok ? 0 : -1} data-testid="model-selector-effort-group-row"
      data-model-base={x.name} data-key={x.key} data-selected={sel} aria-disabled={!ok} aria-haspopup="menu"
      aria-expanded={open} aria-controls={open ? id : undefined}
      className={`agy-overlay-item cs-mrow ${sel ? "text-foreground" : "text-secondary-foreground"}`}
      onClick={() => ok && onPick()} onMouseEnter={() => ok && sub.hover(x.key)} onMouseLeave={() => sub.hover(null)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onPick();
        if (e.key === "ArrowRight" && ok) sub.set(x.key);
        if (e.key === "ArrowLeft") sub.set(null);
      }}>
      <span className="flex items-center gap-1.5 min-w-0 flex-1 truncate">
        <ModelIcon k={x.key} p={p} name={x.name} slot />
        <span data-testid="model-selector-effort-group" data-model-base={x.name} className="truncate text-sm text-left"
          data-notr>{x.name}</span>
        <span className="shrink-0 opacity-70 text-sm" data-notr>{label}</span>
        <Tag title={x.isNew ? trc("Mới", "model") : undefined} desc={desc} />
      </span>
      {sel && <span className="ml-auto flex shrink-0 can-hover:group-hover:hidden"><I.Check size={14} /></span>}
      <span className="flex shrink-0 pl-1 opacity-50"><I.ChevronR size={14} /></span>
      {open && (
        <SubMenu anchor={row} id={id} label={tr("Mức suy luận")}>
          <div onMouseEnter={sub.keep} onMouseLeave={() => sub.hover(null)}>
            <div data-testid="model-selector-effort-header" className="cs-msub-h">
              <span>{tr("Mức suy luận")}</span>
              <span data-testid="model-selector-effort-info" role="img" className="cs-minfo" title={tr(EFFORT_TIP)}
                aria-label={tr(EFFORT_TIP)}>
                <I.InfoCircle size={13} /></span>
            </div>
            {levels.map((k) => (
              <div key={k} role="menuitemradio" tabIndex={0} aria-checked={k === cur}
                data-testid="model-selector-effort-option" data-effort={k} className="agy-overlay-item cs-mrow"
                onClick={(e) => { e.stopPropagation(); onPick(k); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); onPick(k); } }}>
                <span className="flex-1 text-sm" data-notr>{effortName(k)}</span>
                {k === cur && <I.Check size={14} />}
              </div>
            ))}
          </div>
        </SubMenu>
      )}
    </div>
  );
}

/** Hàng Orchestra (hàng Orchestrator của chủ nhà): việc nhiều bước được chia cho nhiều agent / model viết code, model
 *  chọn ở menu con làm trưởng nhóm và là người duy nhất sửa workspace. */
function TeamRow({ rows, sel, model, label, sub, onPick }: {
  rows: Row[]; sel: boolean; model: string; label: (k: string) => string; sub: ReturnType<typeof useSub>;
  onPick: (k: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const id = useId();
  const open = sub.open === "orchestra";
  const lead = rows.find((r) => r.x.key === model) ?? rows[0];
  const desc = trs("Việc nhiều bước được chia cho các agent viết code khác làm song song.",
    "Model trưởng nhóm gộp kết quả và là model duy nhất sửa workspace.");
  return (
    <div ref={row} role="menuitem" tabIndex={0} data-testid="model-selector-orchestrator"
      data-model-label="Orchestrator"
      data-selected={sel} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      className={`agy-overlay-item cs-mrow ${sel ? "text-foreground" : "text-secondary-foreground"}`}
      onClick={() => onPick(lead.x.key)} onMouseEnter={() => sub.hover("orchestra")}
      onMouseLeave={() => sub.hover(null)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onPick(lead.x.key);
        if (e.key === "ArrowRight") sub.set("orchestra");
        if (e.key === "ArrowLeft") sub.set(null);
      }}>
      <span className="flex items-center gap-1.5 min-w-0 flex-1 truncate">
        <ModelIcon k="" slot />
        <span className="shrink-0 text-sm text-left" data-notr>Orchestra</span>
        <span data-testid="model-selector-orchestrator-model" className="min-w-0 truncate opacity-70 text-sm"
          data-notr>{lead.x.name} {label(lead.x.key)}</span>
        <Tag title={trc("Mới", "model")} desc={desc} />
      </span>
      {sel && <span className="ml-auto flex shrink-0 can-hover:group-hover:hidden"><I.Check size={14} /></span>}
      <span className="flex shrink-0 pl-1 opacity-50"><I.ChevronR size={14} /></span>
      {open && (
        <SubMenu anchor={row} id={id} label={tr("Trưởng nhóm của Orchestra")} wide>
          <div onMouseEnter={sub.keep} onMouseLeave={() => sub.hover(null)}>
            <div className="cs-msub-h"><span>{trc("Trưởng nhóm", "Orchestra")}</span></div>
            {rows.map((r) => (
              <div key={r.x.key} role="menuitemradio" tabIndex={0} aria-checked={sel && r.x.key === model}
                data-testid="orchestrator-picker-row" data-model-base={r.x.name} data-key={r.x.key}
                className="agy-overlay-item cs-mrow" onClick={(e) => { e.stopPropagation(); onPick(r.x.key); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); onPick(r.x.key); } }}>
                <span className="flex items-center gap-1.5 min-w-0 flex-1 truncate">
                  <ModelIcon k={r.x.key} p={r.p} name={r.x.name} slot />
                  <span className="truncate text-sm" data-notr>{r.x.name}</span>
                  <span className="shrink-0 opacity-70 text-sm">{label(r.x.key)}</span>
                </span>
                {sel && r.x.key === model && <I.Check size={14} />}
              </div>
            ))}
          </div>
        </SubMenu>
      )}
    </div>
  );
}

/** Chân bảng như chủ nhà: Xem mức dùng (menu con số liệu thật của hãng đang chọn) và gói đang dùng + Nâng cấp. */
function Foot({ model, kind, cur, sub }: {
  model: string; kind?: string; cur?: ProviderInfo; sub: ReturnType<typeof useSub>;
}) {
  const auto = !model.includes("/");
  const { st } = useUsage(auto ? "*" : model.split("/")[0]);
  const row = useRef<HTMLDivElement>(null);
  const id = useId();
  const open = sub.open === "usage";
  // Gói của hãng đang chọn: gói đăng nhập (tên + hạng gói do CLI báo), không thì hãng đang chạy bằng khóa API; Tự động
  // dùng gói hay khóa của từng hãng. Synchro không bán gói riêng nên Nâng cấp mở trang Providers, nơi đăng nhập hay đổi
  // gói của hãng. Hàng này luôn có (cả khi Tự động) để đổi model không làm bảng đổi cao: Prism giữ thanh mức đứng yên
  // khi con trỏ đang ở trên nó, bảng nhảy dưới con trỏ thì thanh kẹt ở mức của model cũ.
  const plan = auto || !cur ? tr("Gói hay khóa API của từng hãng")
    : st?.sub ? `${st.sub.name}${st.sub.plan ? ` ${st.sub.plan}` : ""}`
    : tf("{name} · khóa API", { name: cur.code?.plan ?? cur.name });
  // Lý do đầy đủ (codeNote) đã nằm ở đầu nhóm của hãng ngay trong bảng; chân bảng chỉ nhắc ngắn cho vừa chỗ cạnh nút.
  const agent = cur?.code?.agent ?? "";
  const why = cur?.code?.why;
  const note = auto || !cur ? tr("Có gói thì dùng gói, không thì khóa API")
    : why === "upgrade" ? tf("Gói này chưa có {agent}", { agent })
    : why === "login" ? tf("Chưa đăng nhập gói có {agent}", { agent })
    : tr("Khóa API của bạn");
  const go = (href: string) => { location.href = href; };
  const live = st?.vendors?.filter((v) => v.mode !== "none") ?? [];
  return (
    <div className="cs-mfoot" data-kind={kind}>
      <div role="separator" className="cs-msep" />
      <div className="flex flex-col gap-0.5">
        <div ref={row} role="menuitem" tabIndex={0} data-testid="model-selector-view-usage" aria-haspopup="menu"
          aria-expanded={open} aria-controls={open ? id : undefined} className="agy-overlay-item cs-mrow"
          onClick={() => go(USAGE_LINK)} onMouseEnter={() => sub.hover("usage")} onMouseLeave={() => sub.hover(null)}
          onKeyDown={(e) => {
            if (e.key === "Enter") go(USAGE_LINK);
            if (e.key === "ArrowRight") sub.set("usage");
            if (e.key === "ArrowLeft") sub.set(null);
          }}>
          <span className="flex items-center gap-1.5 min-w-0 flex-1 truncate">
            <I.Gauge size={16} /><span className="text-sm flex-1">{tr("Xem mức dùng")}</span></span>
          <span className="flex shrink-0 pl-1 opacity-50"><I.ChevronR size={14} /></span>
          {open && (
            <SubMenu anchor={row} id={id} label={tr("Mức dùng")} wide>
              <div className="cs-musage" onMouseEnter={sub.keep} onMouseLeave={() => sub.hover(null)}>
                <div className="cs-msub-h"><span>{tr("Mức dùng")}</span></div>
                {!st && <div className="cs-menu-note" role="status">{tr("Đang tải…")}</div>}
                {st && auto && live.map((v) => (
                  <UseRow key={v.vendor} label={v.name} pct={vendorPct(v)}
                    note={v.mode === "plan" ? trc("gói", "codeSpace") : trc("Khóa API", "mức dùng")} />
                ))}
                {st && !auto && st.sub?.windows.map((w) => (
                  <UseRow key={w.window} label={tr(w.label)} pct={w.status === "rejected" ? 100 : w.usedPct ?? 0}
                    note={resetText(w.idle ? null : w.resetsAt ?? null, !w.idle && !!w.resetsAt)} />
                ))}
                {st && !auto && !st.sub && st.limits.map((l) => (
                  <UseRow key={l.key} label={tr(LIMIT[l.key])} pct={l.limit === null ? null : l.pct}
                    note={l.limit === null ? tr("Không giới hạn") : resetText(l.resetAt, l.active)} />
                ))}
                <a className="agy-overlay-item cs-mrow" href={USAGE_LINK}>
                  <span className="flex-1 text-sm">{tr("Xem chi tiết mức dùng")}</span><I.ChevronR size={13} /></a>
              </div>
            </SubMenu>
          )}
        </div>
        {plan && (
          <>
            <div role="separator" className="cs-msep" />
            <div role="menuitem" tabIndex={0} data-testid="model-selector-plan-footer"
              className="agy-overlay-item cs-mrow cs-mplan" onClick={() => go(PLANS_LINK)}
              onKeyDown={(e) => e.key === "Enter" && go(PLANS_LINK)}>
              <span className="flex flex-1 min-w-0 flex-col gap-0.5 text-left">
                <span data-testid="model-selector-plan-name" className="truncate cs-mplan-n" data-notr>
                  {plan}</span>
                {note && <span data-testid="model-selector-plan-subtitle" className="cs-mplan-s">{note}</span>}
              </span>
              <span className="cs-mplan-b">{tr("Nâng cấp")}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function UseRow({ label, pct, note }: { label: string; pct: number | null; note?: string }) {
  return (
    <div className="cs-muse">
      <div className="cs-muse-r"><span>{label}</span>
        <span className="cs-muted" data-notr>
          {note ? `${note} · ` : ""}{pct === null ? "—" : `${Math.round(pct)}%`}</span>
      </div>
      <div className="cs-bar" aria-hidden><i style={{ width: `${Math.max(0, Math.min(100, pct ?? 0))}%` }} /></div>
    </div>
  );
}
