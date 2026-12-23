// Viền điều khiển: khung mỏng quanh màn hình và nhãn ở giữa phía trên. Cửa sổ xuyên chuột nên trang không có nút nào.
import { el, mount, t } from "../../src/mcpcu/ui/kit";

const root = mount("Synchro");
document.body.classList.add("transparent");
root.removeAttribute("id");
root.style.cssText = "position:fixed;inset:0;max-width:none;padding:0;pointer-events:none";
root.append(
  el("div", {
    style:
      "position:absolute;inset:0;border:3px solid var(--viz-1, #eb6834);border-radius:10px;" +
      "box-shadow:inset 0 0 0 1px rgba(255,255,255,.35)",
  }),
  el(
    "div",
    {
      role: "status",
      style:
        "position:absolute;top:10px;left:50%;transform:translateX(-50%);background:#eb6834;color:#fff;" +
        "font-size:var(--fs-label);font-weight:var(--fw-label);padding:6px 14px;border-radius:999px;" +
        "box-shadow:0 4px 16px rgba(0,0,0,.25);white-space:nowrap",
    },
    t("Synchro đang điều khiển máy · ⌃⌘Esc để dừng"),
  ),
);
