"use client";
// Lựa chọn nhìn thấy ngay ở chân thẻ: nhãn nhỏ ở trên, thứ đang chọn ở dưới. Bấm thì mở menu, hoặc mở tấm bên cạnh.
import { PhIcon } from "../phicon";
import { Option } from "./controls";
import { useFrameInfo } from "./frame";
import { MenuButton } from "./layers";

const Face = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <span className="sx-pt"><small>{label}</small>
    <b><span className="cut">{value}</span><PhIcon ph="caret-down" size={12} /></b></span>
);
/** Mở tấm k của công cụ. mark: quả cầu của giọng, bấm riêng để nghe thử. */
export function PickPanel({ k, label, value, mark }: {
  k: string; label: string; value: React.ReactNode; mark?: React.ReactNode;
}) {
  const { panel, setPanel } = useFrameInfo(), open = panel === k;
  return (
    <div className={`sx-pick ${mark ? "v" : ""} ${open ? "on" : ""}`}>{mark}
      <button type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setPanel(open ? "" : k)}>
        <Face label={label} value={value} /></button></div>
  );
}
/** Mở một menu nhỏ. pad: bên trong là ô chỉnh chứ không phải danh sách để chọn một. */
export function PickMenu({ label, value, width = 240, pad, menu }: {
  label: string; value: React.ReactNode; width?: number; pad?: boolean;
  menu: (close: () => void) => React.ReactNode;
}) {
  const { phone } = useFrameInfo();
  return <div className="sx-pick"><MenuButton className="" width={width} pad={pad} sheet={phone && label} menu={menu}>
    <Face label={label} value={value} /></MenuButton></div>;
}
/** Chọn một trong vài thứ. */
export function PickOne<T extends string | number>({ label, value, options, onChange, empty }: {
  label: string; value: T; options: { k: T; name: React.ReactNode; hint?: string }[]; onChange: (k: T) => void;
  empty?: string;
}) {
  return <PickMenu label={label} value={options.find((o) => o.k === value)?.name ?? empty} menu={(close) =>
    options.map((o) => <Option key={o.k} label={o.name} hint={o.hint} on={o.k === value}
      onClick={() => { onChange(o.k); close(); }} />)} />;
}
