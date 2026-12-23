// Mảnh nhỏ dùng chung cho hai thẻ của khung Xcode.
import { h, icon, t } from "../../approval/local";

export const said = (e: unknown) => {
  console.error("[xcode]", e);
  // Electron bọc lỗi của tiến trình chính trong một câu tiếng Anh: chỉ giữ phần của mình.
  return t(((e as Error)?.message ?? String(e)).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, ""));
};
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
