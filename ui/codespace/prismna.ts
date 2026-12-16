"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Mục cài đặt của Prism không áp dụng ở Levitate: công tắc khóa lại và có một dòng nói lý do ngay dưới mô tả, thay vì
// bật được mà không có gì xảy ra. Áp cho cả ba nơi Prism bày công tắc: Prism Dock (thẻ Không gian, danh sách mô-đun;
// nằm trong shadow root của Dock) và thẻ cài đặt trong hộp thoại Cài đặt. Dòng lý do mang lớp chữ phụ của chính Prism.
// Đang bật từ trước thì công tắc vẫn bấm được để tắt.
import { useEffect } from "react";
import { trs, useLangVer } from "../i18n";
import { watch } from "../domwatch";

const DOCK = '[data-testid="ag-prism-dock-host"]';
/** Khóa cấu hình → lý do (chữ giao diện). */
const reasons = (): Record<string, string> => ({
  sidebarStudio: trs("Không áp dụng ở Levitate: chế độ Trò chuyện cần dịch vụ chạy trong ứng dụng máy tính gốc.",
    "Để trò chuyện, dùng khung chat của Synchro."),
});

function note(box: Element, cls: string, text: string) {
  let n = box.querySelector<HTMLElement>("[data-syn-na]");
  if (!n) {
    n = document.createElement("div");
    n.setAttribute("data-syn-na", "");
    n.className = cls;
    box.append(n);
  }
  if (n.textContent !== text) n.textContent = text;
}
function lock(b: HTMLButtonElement, on: boolean) {
  if (b.disabled === on) return;
  b.disabled = on;
  if (on) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
  b.style.opacity = on ? ".48" : "";
  b.style.pointerEvents = on ? "none" : "";
}

/** Đánh dấu các mục đang có trong root (tài liệu, hay shadow root của Dock). */
export function markNa(root: ParentNode, why: Record<string, string>) {
  for (const [key, text] of Object.entries(why)) {
    for (const row of root.querySelectorAll(`.prism-row[data-prism-key="${key}"]`)) {
      const sw = row.querySelector<HTMLButtonElement>('[role="switch"]');
      if (sw) lock(sw, sw.getAttribute("aria-checked") !== "true");
      const meta = row.querySelector<HTMLElement>(".prism-row-meta");
      // Dòng lý do dài xuống hàng trong cột chữ, công tắc vẫn ở bên phải như các dòng khác.
      if (meta) { meta.style.flex = "1 1 0"; meta.style.minWidth = "0"; }
      note(meta ?? row, "ctrl-override-hint", text);
    }
    for (const card of root.querySelectorAll(`.dock-mod-card[data-module-id="${key}"]`)) {
      const sw = card.querySelector<HTMLButtonElement>('[data-dock-action="module-toggle"]');
      if (sw) lock(sw, sw.getAttribute("aria-checked") !== "true");
      note(card, "ctrl-override-hint", text);
    }
    for (const row of root.querySelectorAll(`[data-ag-cs-row="${key}"]`)) {
      const on = row.querySelector<HTMLButtonElement>('button[data-ag-cs-val=\'"on"\']');
      if (on) lock(on, on.getAttribute("aria-pressed") !== "true");
      note(row.querySelector('[data-k="d"]')?.parentElement ?? row, "cs-na-note", text);
    }
  }
}

export function usePrismNa() {
  const ver = useLangVer();
  useEffect(() => {
    const why = reasons();
    let dock: ShadowRoot | null = null, inDock: MutationObserver | null = null;
    const scan = () => {
      const sr = document.querySelector(DOCK)?.shadowRoot ?? null;
      if (sr !== dock) {
        inDock?.disconnect();
        dock = sr; inDock = null;
        if (sr) {
          inDock = new MutationObserver(() => markNa(sr, why));
          inDock.observe(sr, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-checked"] });
          markNa(sr, why);
        }
      }
      markNa(document, why);
    };
    const stop = watch(scan, { types: ["childList", "attributes"], attrs: ["aria-pressed"] });
    scan();
    return () => { stop(); inDock?.disconnect(); };
  }, [ver]);
}
