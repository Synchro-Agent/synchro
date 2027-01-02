// Mảnh nhỏ dùng chung cho hai thẻ của khung Xcode.
import { h, icon } from "../../approval/local";

export const btn = (label: string, cls: string, f: () => void,
  o: { off?: boolean; icon?: string; name?: string } = {}) =>
  h("button", { class: `btn ${cls}`, type: "button", disabled: o.off, "aria-label": o.name ?? label, onclick: f },
    o.icon ? icon(o.icon, 13) : null, label);
export const tool = (name: string, label: string, f: () => void, o: { off?: boolean; on?: boolean } = {}) =>
  h("button", { class: "xc-ib", type: "button", title: label, "aria-label": label, disabled: o.off,
    "aria-pressed": o.on === undefined ? undefined : String(o.on), onclick: f }, icon(name, 15));
export const option = (value: string, label: string) => h("option", { value }, label);
export function card(name: string, title: string, sub: string, ...acts: Node[]) {
  return h("div", { class: "xc-empty" }, icon(name, 24), h("b", {}, title), h("p", {}, sub),
    acts.length ? h("div", { class: "xc-do" }, ...acts) : null);
}
type Named = { udid?: string | null; name: string; os: string };
/** Hai máy giả lập trùng cả tên lẫn iOS thì danh sách không phân biệt được: thêm bốn chữ đầu của mã máy. */
export const twin = (list: Named[], d: Named) =>
  (d.udid && list.some((x) => x.udid && x.udid !== d.udid && x.name === d.name && x.os === d.os)
    ? ` · ${d.udid.slice(0, 4)}` : "");
