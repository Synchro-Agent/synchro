"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Ngôn ngữ hiện trên /code theo ngôn ngữ đang chọn trong Prism, để giao diện không lẫn hai thứ tiếng:
//   - Prism để "auto" thì theo lựa chọn của Synchro (Prism đọc lựa chọn đó ở ui/codespace/hostlocale.ts);
//   - Prism chọn hẳn một ngôn ngữ thì /code hiện tiếng Việt khi đó là tiếng Việt, còn lại hiện tiếng Anh, vì Synchro
//     chỉ có hai bản.
// Chỉ đổi chữ của trang đang mở: lựa chọn ngôn ngữ đã lưu của Synchro và cài đặt của Prism đều không bị ghi, nên Prism
// về "auto" là /code trở lại đúng ngôn ngữ của Synchro.
import { useEffect } from "react";
import { setPageLang, useLangVer, type Lang } from "../i18n";
import { relang } from "./prismhost";

type Runtime = { getState?: () => { cfg?: { language?: unknown } } };

/** Ngôn ngữ /code phải hiện khi Prism đang chọn lang; null là theo lựa chọn của Synchro. */
export const pageLangOf = (lang: unknown): Lang | null =>
  (typeof lang !== "string" || !lang || lang === "auto" ? null : lang === "vi" ? "vi" : "en");

export function usePrismLang() {
  const ver = useLangVer();
  useEffect(() => { relang(); }, [ver]);
  useEffect(() => {
    const root = document.documentElement;
    // Prism ghi data-ag-cs-lang mỗi khi áp cấu hình; đọc lựa chọn (có thể là "auto") từ cấu hình lúc đó.
    const read = () => {
      const p = (window as unknown as { __agPrism?: Runtime }).__agPrism;
      setPageLang(pageLangOf(p?.getState?.().cfg?.language));
    };
    const o = new MutationObserver(read);
    o.observe(root, { attributes: true, attributeFilter: ["data-ag-cs-lang"] });
    read();
    return () => { o.disconnect(); setPageLang(null); };
  }, []);
}
