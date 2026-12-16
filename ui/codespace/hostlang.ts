"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Ngôn ngữ của Synchro và của Prism đi cùng nhau trên /code, để giao diện không lẫn hai thứ tiếng:
//   - Prism để "auto" thì theo Synchro (ui/codespace/hostlocale.ts);
//   - chọn hẳn một ngôn ngữ trong Prism thì Synchro đổi theo: tiếng Việt thành tiếng Việt, mọi ngôn ngữ khác thành
//     tiếng Anh, vì Synchro chỉ có hai bản và phần dịch chữ chủ nhà của Prism (zh-CN, tr) tra từ chữ tiếng Anh;
//   - đổi ngôn ngữ ở Synchro sau đó thì Prism trở về "auto".
// Cặp giá trị khớp gần nhất lưu trong trình duyệt để biết bên nào vừa đổi, kể cả khi đổi ở trang khác của Synchro.
import { useEffect, useState } from "react";
import type { Lang } from "../i18n";
import { usePref } from "../store";
import { ls } from "../userscope";

type Pair = { ui: Lang; prism: string };
type Runtime = {
  getState?: () => { cfg?: { language?: unknown } }; saveSettingsBatch?: (p: Record<string, unknown>) => void;
  sync?: () => void;
};
const KEY = "codePrismLang";

/** Bên phải đổi theo khi Synchro đang là ui, Prism đang là prism; last là cặp khớp gần nhất. */
export function langMove(ui: Lang, prism: string, last: Pair | null): { ui: Lang } | { prism: "auto" } | null {
  if (prism === "auto") return null;
  const want: Lang = prism === "vi" ? "vi" : "en";
  if (want === ui) return null;
  return last && last.prism === prism && last.ui !== ui ? { prism: "auto" } : { ui: want };
}

function lastPair(): Pair | null {
  const raw = ls.get(KEY);
  if (raw === null) return null;
  try { return JSON.parse(raw) as Pair; }
  catch (e) { console.warn("[code-space] cặp ngôn ngữ đã lưu bị hỏng, bỏ", e); return null; }
}

export function usePrismLang() {
  const [ui, setUi] = usePref<Lang>("uilang", "vi");
  // Prism ghi ngôn ngữ đang hiển thị vào thuộc tính này mỗi khi cấu hình đổi.
  const [shown, setShown] = useState("");
  useEffect(() => {
    const root = document.documentElement, read = () => setShown(root.getAttribute("data-ag-cs-lang") ?? "");
    const o = new MutationObserver(read);
    o.observe(root, { attributes: true, attributeFilter: ["data-ag-cs-lang"] });
    read();
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    const p = (window as unknown as { __agPrism?: Runtime }).__agPrism;
    const lang = p?.getState?.().cfg?.language;
    if (!shown || typeof lang !== "string") return;
    const move = langMove(ui, lang, lastPair());
    if (move && "ui" in move) { setUi(move.ui); return; }
    if (move) p?.saveSettingsBatch?.({ language: "auto" });
    ls.set(KEY, JSON.stringify({ ui, prism: move ? "auto" : lang }));
    // "auto": Prism đọc lại ngôn ngữ chủ nhà ở lần đồng bộ kế tiếp.
    if (move || lang === "auto") p?.sync?.();
  }, [ui, shown, setUi]);
}
