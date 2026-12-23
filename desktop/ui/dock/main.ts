// Khung bao của khay bên phải: tên khung đang mở (Terminal, Tệp, Màn hình…), nút đóng, và mép trái kéo để đổi cỡ.
// Nội dung khung là view riêng của nhóm sở hữu khung, đặt chồng lên phần thân của trang này (tiến trình chính lo bố
// cục).
import { boot, h, icon, iconButton, local, tr, type IconName } from "../kit";
import { followSpace } from "../kit/space";
import type { ShellState } from "../../src/shellstate";
// Lời gọi kênh cục bộ hiếm khi lỗi (app đang thoát, view vừa bị thay); ghi lại để không thành lỗi Promise trôi nổi.
const logErr = (e: unknown) => console.error("[dock]", e);

const app = document.getElementById("app")!;
// Cùng hình với nút của khung trên thanh công cụ của trang (ui/workbar.tsx).
const PANEL_ICON: Record<string, IconName> = {
  terminal: "MacTerminal", files: "MacFolder", computer: "Monitor", simulator: "Cube", preview: "Globe",
  diff: "Compare", scan: "Image",
};

/** Kéo mép trái: bề rộng mới = bề rộng lúc bấm − quãng chuột đã đi (kéo sang trái là rộng ra). */
function grip(): HTMLDivElement {
  const g = h("div", { class: "dk-grip", role: "separator", aria: { orientation: "vertical",
    label: tr("Đổi cỡ khung") } });
  let start = 0;
  let base = 0;
  let raf = 0;
  g.addEventListener("pointerdown", (e) => {
    g.setPointerCapture(e.pointerId);
    start = e.screenX;
    base = window.innerWidth;
    g.classList.add("on");
  });
  g.addEventListener("pointermove", (e) => {
    if (!g.hasPointerCapture(e.pointerId)) return;
    const width = base + (start - e.screenX);
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => void local.invoke("shell:dock.width", { width }).catch(logErr));
  });
  const end = (e: PointerEvent) => {
    if (g.hasPointerCapture(e.pointerId)) g.releasePointerCapture(e.pointerId);
    g.classList.remove("on");
  };
  g.addEventListener("pointerup", end);
  g.addEventListener("pointercancel", end);
  g.addEventListener("dblclick", () => void local.invoke("shell:dock.width", { width: 440 }).catch(logErr));
  return g;
}

// Đầu khay chỉ có tên khung đang mở và nút đóng: đổi khung bằng thanh công cụ ở góc phải trên của trang (nút của khung
// đang mở sáng lên), để hàng trên cùng không có hai bộ nút Terminal / Tệp / Màn hình cạnh nhau.
function render(s: ShellState): void {
  const p = s.panels.find((x) => x.id === s.panel);
  const title = h("div", { class: "dk-title", role: "heading", aria: { level: "2" } },
    p ? icon(PANEL_ICON[p.id] ?? "Panel", 15) : null, h("span", { class: "ell", text: p?.title ?? "" }));
  const head = h("div", { class: "dk-head" }, title,
    iconButton({ icon: "X", label: "Đóng khung", onClick: () => void local.invoke("shell:panel", { id: null }) }));
  app.replaceChildren(grip(), h("div", { class: "dk-main" }, head, h("div", { class: "dk-body" })));
}

followSpace("/dock/levitate.css");
boot(render);
