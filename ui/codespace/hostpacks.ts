// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Gói tải thêm của Prism không chạy được ở Levitate. Prism luôn vẽ nút Cài cho mọi gói nó biết; bấm vào gói của Windows
// thì chỉ nhận lại một lỗi chung chung. Ở đây nói thẳng lý do ngay trên thẻ của gói, thay cho nút Cài.
import { tr } from "../i18n";

const NOT_HERE: Record<string, { name: string; why: string }> = {
  "wallpaper-scene-engine": {
    name: "Ảnh nền động Wallpaper Engine",
    why: "Gói này là một chương trình Windows chạy cùng Wallpaper Engine trên máy, nên không dùng được ở Levitate.",
  },
};

/** Ghi lý do lên thẻ của các gói đó trong Dock. Prism vẽ lại thẻ thì gọi lại; thẻ đã ghi thì bỏ qua. */
export function markPacks(dock: ParentNode) {
  for (const card of dock.querySelectorAll<HTMLElement>(".dock-dlc-node:not([data-cs-na])")) {
    const p = NOT_HERE[card.dataset.dlcId ?? ""];
    if (!p) continue;
    card.dataset.csNa = "";
    const info = card.querySelector(".dock-row-info");
    const name = info?.querySelector(".ctrl-label"), why = info?.querySelector(".ctrl-desc");
    if (name) name.textContent = tr(p.name);
    if (why) why.textContent = tr(p.why);
    card.querySelectorAll('[data-dock-action="dlc-install"]').forEach((b) => b.remove());
  }
}
