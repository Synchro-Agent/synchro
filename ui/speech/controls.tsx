"use client";
// Mảnh của tấm Tùy chỉnh: hàng gấp, thanh trượt, công tắc, đoạn chọn, ô chữ. Phần viết tay của từng công cụ và phần
// dựng từ danh mục ElevenLabs dùng chung đúng các mảnh này.
import { createContext, useContext, useId, useLayoutEffect, useRef, useState } from "react";
import { getLang, locale, tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import type { Control, Cost, ModelInfo, ToolInfo } from "../../shared/types/speechfollow";
import { LANGS } from "./client";

// ---- hàng gấp: mỗi lúc một hàng mở ----
const Fold = createContext<{ open: string; set: (id: string) => void }>({ open: "", set: () => {} });
export function FoldGroup({ children }: { children: React.ReactNode }) {
  const [open, set] = useState("");
  return <Fold.Provider value={{ open, set }}>{children}</Fold.Provider>;
}

export function Row({ id, label, value, isNew, children }: {
  id: string; label: string; value?: React.ReactNode; isNew?: boolean;
  /** Hàm: nhận lệnh đóng hàng, để chọn xong thì gấp lại. */
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
}) {
  const fold = useContext(Fold), open = fold.open === id, body = useRef<HTMLDivElement>(null), key = useId();
  useLayoutEffect(() => { if (open) body.current?.scrollIntoView({ block: "nearest" }); }, [open]);
  const close = () => fold.set("");
  return (
    <>
      <button type="button" className={`sx-set ${open ? "open" : ""}`} aria-expanded={open}
        aria-controls={open ? key : undefined}
        onClick={() => fold.set(open ? "" : id)}>
        <span>{label}{isNew && <Mark of={{ isNew: true }} dot />}</span>
        <span className="v"><span className="cut">{value}</span><PhIcon ph="caret-down" size={14} /></span>
      </button>
      {open && <div className="sx-fold" ref={body} id={key}>
        {typeof children === "function" ? children(close) : children}</div>}
    </>
  );
}

/** Hàng chỉ đọc, hoặc hàng bấm được khi có onClick. */
export function Line({ label, value, icon, bad, quiet, isNew, onClick }: {
  label: React.ReactNode; value?: React.ReactNode; icon?: string; bad?: boolean; quiet?: boolean; isNew?: boolean;
  onClick?: () => void;
}) {
  const cls = `sx-set ${bad ? "bad" : ""} ${quiet ? "quiet" : ""}`;
  const body = <><span>{label}{isNew && <Mark of={{ isNew: true }} dot />}</span>
    <span className="v">{value}{icon && <PhIcon ph={icon} size={14} />}</span></>;
  return onClick ? <button type="button" className={cls} onClick={onClick}>{body}</button> : <div
    className={cls}>{body}</div>;
}
/** Tiêu đề của một nhóm trong tấm, và việc nhỏ ở bên phải. */
export const H2 = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) =>
  <h2>{children}{right}</h2>;

// ---- ô điều khiển ----
export function Toggle({ label, hint, checked, onChange, isNew, disabled }: {
  label: string; hint?: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; isNew?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="sx-tog">
      <label htmlFor={id}>{label}{isNew && <Mark of={{ isNew: true }} dot />}{hint && <small>{hint}</small>}</label>
      <button id={id} type="button" role="switch" aria-checked={checked} disabled={disabled}
        className={`sx-sw ${checked ? "on" : ""}`} onClick={() => onChange(!checked)} />
    </div>
  );
}

export function Slider({ label, value, onChange, min = 0, max = 100, step = 1, show, left, right, isNew }: {
  label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number;
  /** Chữ của giá trị; không có thì theo phần trăm. */
  show?: string; left?: string; right?: string; isNew?: boolean;
}) {
  const id = useId(), text = show ?? `${value}%`;
  const p = { "--p": `${((value - min) / (max - min || 1)) * 100}%` } as React.CSSProperties;
  return (
    <div className="sx-sld">
      <div><label htmlFor={id}>{label}{isNew && <Mark of={{ isNew: true }} dot />}</label><em
        className="num">{text}</em></div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={text} style={p}
        onChange={(e) => onChange(Number(e.target.value))} />
      {(left || right) && <p><span>{left}</span><span>{right}</span></p>}
    </div>
  );
}

export function Seg<T extends string | number>({ label, value, options, onChange, showLabel = true, isNew }: {
  label: string; value: T; options: [T, string][]; onChange: (v: T) => void; showLabel?: boolean; isNew?: boolean;
}) {
  // Nhóm nút chọn một: mũi tên đi giữa các đoạn và chọn luôn, như nhóm radio của trình duyệt.
  const keys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const i = options.findIndex((o) => o[0] === value), n = (i + d + options.length) % options.length;
    onChange(options[n][0]);
    (e.currentTarget.children[n] as HTMLElement).focus();
  };
  return (
    <>
      {showLabel && <div className="sx-lbl">{label}{isNew && <Mark of={{ isNew: true }} dot />}</div>}
      <div className="sx-seg" role="radiogroup" aria-label={label} tabIndex={-1} onKeyDown={keys}>
        {options.map(([k, n], i) => (
          <button key={k} type="button" role="radio" aria-checked={k === value} className={k === value ? "on" : ""}
            tabIndex={k === value || (i === 0 && !options.some((o) => o[0] === value)) ? 0 : -1}
            onClick={() => onChange(k)}>{n}</button>
        ))}
      </div>
    </>
  );
}

export function Option({ label, hint, on, tail, need, onClick }: {
  label: React.ReactNode; hint?: React.ReactNode; on?: boolean; tail?: React.ReactNode;
  /** Gói cần có: hàng hiện nhưng không chọn được. */
  need?: string; onClick: () => void;
}) {
  if (need) {
    return <div className="sx-opt off"><span>{label}<small>{tf("Cần gói {plan}", { plan: need })}</small></span>
      <PhIcon ph="lock-simple" size={16} /></div>;
  }
  return (
    <button type="button" className={`sx-opt ${on ? "on" : ""}`} aria-pressed={!!on} onClick={onClick}>
      <span>{label}{hint && <small>{hint}</small>}</span>{tail}{on && <PhIcon ph="check" size={16} />}
    </button>
  );
}

type TextProps = {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; maxLength?: number;
  onEnter?: () => void; isNew?: boolean;
};
export function Field({ label, value, onChange, placeholder, maxLength, onEnter, isNew,
  type = "text" }: TextProps & { type?: string }) {
  return (
    <label className="sx-fld"><span>{label}{isNew && <Mark of={{ isNew: true }} dot />}</span>
      <input type={type} value={value} placeholder={placeholder} maxLength={maxLength} spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) onEnter?.(); }} /></label>
  );
}
export function Area({ label, value, onChange, placeholder, maxLength, isNew,
  rows = 3 }: TextProps & { rows?: number }) {
  return (
    <label className="sx-fld"><span>{label}{isNew && <Mark of={{ isNew: true }} dot />}</span>
      <textarea rows={rows} value={value} placeholder={placeholder} maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)} /></label>
  );
}
export function Pill({ on, onClick, children, title }: {
  on?: boolean; onClick: () => void; children: React.ReactNode; title?: string;
}) {
  return <button type="button" className={`sx-pill ${on ? "on" : ""}`} aria-pressed={on} title={title}
    onClick={onClick}>
    {children}</button>;
}
export const Pills = ({ children }: { children: React.ReactNode }) => <div className="sx-pills">{children}</div>;
export function Find({ value, onChange, placeholder, big, icon = "magnifying-glass", onEnter, className = "",
  autoFocus }: {
  value: string; onChange: (v: string) => void; placeholder: string; big?: boolean; icon?: string;
  onEnter?: () => void; className?: string; autoFocus?: boolean;
}) {
  return (
    <label className={`sx-find ${big ? "big" : ""} ${className}`}><PhIcon ph={icon} size={big ? 18 : 16} />
      {/* eslint-disable-next-line jsx-a11y/no-autofocus -- chỉ khi người dùng vừa bấm mở ô này */}
      <input value={value} placeholder={placeholder} aria-label={placeholder} spellCheck={false} autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) onEnter?.(); }} /></label>
  );
}

// ---- dấu và giá ----
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(locale(),
  { day: "numeric", month: "numeric" });
type Marked = { isNew?: boolean; endsOn?: string; need?: string; stage?: string; adminOnly?: boolean };
/** Dấu nhỏ sau tên: ngừng ngày nào, bản thử, mới. Sắp ngừng quan trọng hơn mới. dot: chỗ chật chỉ hiện chấm, chữ dành
    cho trình đọc màn hình và khi rê chuột. */
export function Mark({ of, dot }: { of: Marked | null | undefined; dot?: boolean }) {
  if (!of) return null;
  if (of.endsOn) return <em className="sx-new end">{tf("ngừng {date}", { date: day(of.endsOn) })}</em>;
  if (of.stage === "preview") return <em className="sx-new">{trc("thử nghiệm", "Speech")}</em>;
  if (!of.isNew) return null;
  const word = trc("mới", "Speech");
  return dot ? <em className="sx-new dot" title={word}><span className="sr-only">{word}</span></em>
    : <em className="sx-new">{word}</em>;
}

const perOf = (k: Cost["per"]) => (k === "char" ? trc("ký tự", "Speech") : k === "min" ? trc("phút", "Speech")
  : k === "sec" ? trc("giây", "Speech") : trc("lần", "Speech"));
const dec = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 3 });
/** Giá theo đơn vị: "0,4 credit / ký tự". short: trong danh sách, không ghi chữ credit. */
export function priceOf(c: Cost | null | undefined, short = false): string {
  if (!c) return short ? tr("chưa rõ giá") : tr("Chưa rõ giá");
  return `${dec(c.credits)}${short ? "" : ` ${trc("credit", "Speech")}`} / ${perOf(c.per)}`;
}

/** Danh sách chọn một, gấp lại sau khi chọn. */
export function Pick<T extends string>({ id, label, value, options, onChange, isNew }: {
  id: string; label: string; value: T; options: { k: T; name: React.ReactNode; hint?: string; need?: string;
    tail?: React.ReactNode }[];
  onChange: (v: T) => void; isNew?: boolean;
}) {
  const cur = options.find((o) => o.k === value);
  return (
    <Row id={id} label={label} value={cur?.name ?? ""} isNew={isNew}>
      {(close) => options.map((o) => (
        <Option key={o.k} label={o.name} hint={o.hint} need={o.need} tail={o.tail} on={o.k === value}
          onClick={() => { onChange(o.k); close(); }} />
      ))}
    </Row>
  );
}

/** Hàng Model: đọc thẳng từ danh mục, gồm giá, dấu mới, bản thử, ngày ngừng,
  gói cần có. note: một dòng mô tả theo id. */
export function ModelRow({ models, value, onChange, note, id = "model" }: {
  models: ModelInfo[]; value: string; onChange: (id: string) => void; note?: (m: ModelInfo) => string | undefined;
  id?: string;
}) {
  if (!models.length) return null;
  const cur = models.find((m) => m.id === value) ?? models[0];
  return (
    <Row id={id} label="Model" value={<span data-notr>{cur.name}</span>}
      isNew={models.some((m) => m.isNew && m.stage === "stable")}>
      {(close) => models.map((m) => (
        <Option key={m.id} on={m === cur} need={m.need} hint={note?.(m)}
          label={<><span data-notr>{m.name}</span><Mark of={m} /></>}
          tail={<em className="p num">{priceOf(m.cost, true)}</em>} onClick={() => { onChange(m.id); close(); }} />
      ))}
    </Row>
  );
}
export function FormatRow({ formats, value, onChange }: {
  formats: ToolInfo["formats"]; value: string; onChange: (id: string) => void;
}) {
  if (!formats.length) return null;
  return <Pick id="format" label={trc("Loại tệp", "Speech")}
    value={formats.some((f) => f.id === value) ? value : formats[0].id}
    onChange={onChange} options={formats.map((f) =>
      ({ k: f.id, name: <span data-notr>{f.label}</span>, need: f.need }))} />;
}
/** Các thứ tiếng để chọn. codes: mã ngôn ngữ mà model đang chọn nhận; trống thì mọi ngôn ngữ. */
export function langOptions(codes?: string[] | null, auto = true): { k: string; name: string }[] {
  const ok = LANGS.filter(([c]) => (c ? !codes?.length || codes.some((x) => x.split(/[-_]/)[0] === c) : auto));
  const rest = (codes ?? []).map((c) => c.split(/[-_]/)[0]).filter((c, i, l) => l.indexOf(c) === i)
    .filter((c) => c.length === 2 && !LANGS.some((x) => x[0] === c));
  const names = new Intl.DisplayNames([locale()], { type: "language" });
  const up = (s: string) => s.charAt(0).toLocaleUpperCase(locale()) + s.slice(1);
  return [...ok.map(([k, n]) => ({ k, name: tr(k ? n : "Tự nhận ra") })),
    ...rest.map((k) => ({ k, name: up(names.of(k) ?? k) }))];
}
export const LangRow = ({ value, onChange, codes, label = "Ngôn ngữ", id = "lang", auto = true }: {
  value: string; onChange: (code: string) => void; codes?: string[] | null; label?: string; id?: string; auto?: boolean;
}) => <Pick id={id} label={label} value={value} onChange={onChange} options={langOptions(codes, auto)} />;

// ---- thông số dựng từ danh mục ----
export type Values = Record<string, string | number | boolean | File | undefined>;
type ControlProps = { control: Control; value: Values[string]; onChange: (v: Values[string]) => void };
export function ControlView({ control: c, value, onChange }: ControlProps) {
  const own = getLang() === "en" && c.en ? c.en : c, label = own.label, v = value ?? c.def;
  // Tên đã có tiếng Việt mà lời giải thích còn nguyên tiếng Anh của hãng: chưa dịch thì để trống, không trộn hai thứ tiếng.
  const raw = own === c && !!c.en && c.help === c.en.help && c.label !== c.en.label;
  const text = String(v ?? "");
  switch (c.kind) {
    case "toggle":
      return <Toggle label={label} hint={raw ? undefined : own.help} checked={v === true} isNew={c.isNew} onChange={onChange} />;
    case "range": case "number": {
      const min = c.min ?? 0, max = c.max ?? 100, n = Number(v ?? min);
      const text = max === 100 && min === 0 ? `${n}%` : dec(n), free = c.def === undefined;
      const bar = <Slider label={free ? trc("Tự chỉnh", "Speech") : label} value={free && v === undefined
        ? (min + max) / 2 : n} min={min} max={max} step={c.step ?? (max - min <= 2 ? 0.05 : 1)}
        show={free && v === undefined ? "" : text} isNew={!free && c.isNew} onChange={onChange} />;
      // Hãng không nói mặc định: chưa kéo thì không gửi gì, nên không được hiện một con số như đã chọn.
      return free ? <Row id={`x-${c.name}`} label={label} isNew={c.isNew}
        value={v === undefined ? tr("Mặc định") : <span className="num">{text}</span>}>
        <Option label={tr("Mặc định")} on={v === undefined} onClick={() => onChange(undefined)} />{bar}</Row> : bar;
    }
    case "choice": {
      const l = c.options ?? [];
      // Hãng không nói giá trị mặc định: để hãng tự chọn là một lựa chọn thật, và là lựa chọn ban đầu.
      if (c.def === undefined) {
        return <Pick id={`x-${c.name}`} label={label} value={text} isNew={c.isNew}
          onChange={(k) => onChange(k || undefined)}
          options={[{ k: "", name: tr("Mặc định") }, ...l.map((o) => ({ k: o.value, name: o.label }))]} />;
      }
      return l.length < 4 && l.every((o) => o.label.length < 13)
        ? <Seg label={label} value={text} options={l.map((o) => [o.value, o.label])} isNew={c.isNew}
          onChange={onChange} />
        : <Pick id={`x-${c.name}`} label={label} value={text} isNew={c.isNew} onChange={onChange}
            options={l.map((o) => ({ k: o.value, name: o.label }))} />;
    }
    case "longText":
      return <Area label={label} value={text} maxLength={c.maxLength} isNew={c.isNew} onChange={onChange} />;
    case "text":
      return <Field label={label} value={text} maxLength={c.maxLength} isNew={c.isNew} onChange={onChange} />;
    // Tệp và giọng nằm trên trang của công cụ dựng sẵn, không nằm trong giá.
    default: return null;
  }
}
/** Thông số mới của một công cụ đã có. Hợp model đang chọn thì hiện; không hợp thì ẩn nhưng giá trị vẫn giữ. */
const extrasFor = (list: Control[] | undefined, model: string) =>
  (list ?? []).filter((c) => !c.models?.length || c.models.includes(model));
export function Extras({ list, model, values, onChange }: {
  list: Control[] | undefined; model: string; values: Values; onChange: (v: Values) => void;
}) {
  return <>{extrasFor(list, model).map((c) => (
    <ControlView key={c.name} control={c} value={values[c.name]}
      onChange={(v) => onChange({ ...values, [c.name]: v })} />
  ))}</>;
}

/** Một dòng báo thứ đã chọn được thay (giọng không còn, model đã ngừng). */
export function SwapNote({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return <p className="sx-swap"><span>{children}</span>
    <button type="button" className="sx-ib sm" aria-label="Đóng" onClick={onClose}><PhIcon ph="x"
      size={14} /></button></p>;
}
