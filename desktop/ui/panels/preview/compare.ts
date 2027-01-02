// Hai bản của trang đặt cạnh nhau hay chồng lên nhau với vạch chia kéo được. Chỉ để xem.
import type { Compared } from "../../../src/preview/versions";
import { h, icon, t } from "../../approval/local";

export function compareView(c: Compared, name: string, when: string, close: () => void): HTMLElement {
  let split = true;
  const side = (k: "before" | "after", src: string | null) => h("div", { class: "pv-half", "data-side": k },
    src ? h("img", { src, alt: k === "before" ? t("Trước") : t("Sau") })
      : h("p", { class: "pv-gone" }, t("Lúc đó chưa có trang này")),
    h("span", { class: "pv-tag" }, k === "before" ? t("Trước") : t("Sau")));
  const bar = h("div", { class: "pv-x", role: "slider", tabindex: "0", "aria-label": t("Vạch chia"),
    "aria-valuemin": "0", "aria-valuemax": "100" }, h("i"));
  const box = h("div", { class: "pv-cmp" }, side("after", c.after), side("before", c.before), bar);
  if (c.w && c.h) box.style.setProperty("--ratio", String(c.w / c.h));
  const put = (x: number) => {
    const v = Math.max(2, Math.min(98, x));
    box.style.setProperty("--x", `${v}%`);
    bar.setAttribute("aria-valuenow", String(Math.round(v)));
  };
  put(50);
  bar.addEventListener("pointerdown", (e) => bar.setPointerCapture(e.pointerId));
  bar.addEventListener("pointermove", (e) => {
    if (!bar.hasPointerCapture(e.pointerId)) return;
    const r = box.getBoundingClientRect();
    put(((e.clientX - r.left) / r.width) * 100);
  });
  bar.addEventListener("keydown", (e) => {
    const d = e.key === "ArrowLeft" ? -5 : e.key === "ArrowRight" ? 5 : 0;
    if (!d) return;
    e.preventDefault();
    put(Number(bar.getAttribute("aria-valuenow")) + d);
  });
  const pick = (on: boolean, label: string) => h("button", { type: "button", "aria-pressed": String(on === split),
    onclick: () => {
      split = on;
      box.toggleAttribute("data-side-by-side", !on);
      for (const b of seg.children) b.setAttribute("aria-pressed", String(b === seg.children[on ? 0 : 1]));
    } }, label);
  const seg = h("div", { class: "pv-seg", role: "group", "aria-label": t("Cách so") }, pick(true, t("Vạch chia")),
    pick(false, t("Cạnh nhau")));
  return h("div", { class: "pv-versus" },
    h("div", { class: "xc-line pv-vh" }, h("span", { class: "ell" }, name), h("span", { class: "muted grow" }, when),
      seg,
      h("button", { class: "xc-ib", type: "button", title: t("Về bản hiện tại"), "aria-label": t("Về bản hiện tại"),
        onclick: close }, icon("X", 15))),
    h("div", { class: "pv-fit" }, box));
}
