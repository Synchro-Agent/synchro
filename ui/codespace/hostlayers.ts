// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hai lớp nổi của Prism mà khung phải nhường chỗ: Prism Dock (thông báo đứng cạnh hay nằm trên nó) và thanh hình nền
// (ba gợi ý ẩn đi). Trạng thái của chúng thành cờ trên <html>: data-cs-dock-open, data-cs-hud.
// Không viết body:has(…) trong CSS cho việc này: có :has() neo ở <html> hay <body> thì mỗi nút Prism chèn vào trang
// (con trỏ mượt, linh vật, từng phím gõ) bắt trình duyệt tính lại kiểu của cả trang, máy yếu gõ một chữ khựng 90 ms.
import { watch } from "../domwatch";

const DOCK = '[data-testid="ag-prism-dock-host"]', HUD = "ag-prism-wp-hud";

export function watchPrismLayers() {
  const html = document.documentElement;
  let dock: Element | null = null, hud: Element | null = null;
  const paint = () => {
    html.toggleAttribute("data-cs-dock-open", dock?.getAttribute("data-dock-open") === "1");
    html.toggleAttribute("data-cs-hud", !!hud && !hud.hasAttribute("hidden"));
  };
  const onAttr = new MutationObserver(paint);
  const find = () => {
    // Dock nằm cuối trang: đã có thì khỏi dò lại cả trang mỗi lần Prism chèn một nút.
    const d = dock?.isConnected ? dock : document.querySelector(DOCK), h = document.getElementById(HUD);
    if (d === dock && h === hud) return;
    dock = d; hud = h;
    onAttr.disconnect();
    if (d) onAttr.observe(d, { attributes: true, attributeFilter: ["data-dock-open"] });
    if (h) onAttr.observe(h, { attributes: true, attributeFilter: ["hidden"] });
    paint();
  };
  const off = watch(find, { types: ["childList"] });
  find();
  return () => { off(); onAttr.disconnect(); };
}
