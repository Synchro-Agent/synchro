"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Ô lọc dự án trên thẻ mức dùng ở trang chủ: Prism ghi tên thư mục của dự án. Thư mục làm việc của một phiên Levitate
// tên là "s<số phiên>", người dùng không nhận ra được, nên chữ của lựa chọn đổi thành tên phiên; giá trị giữ nguyên.
import { useEffect } from "react";
import type { CodeItem } from "../hometypes";
import { watch } from "../domwatch";

const MAX = 44;
const short = (t: string) => (t.length > MAX ? t.slice(0, MAX - 1).trimEnd() + "\u2026" : t);

export function nameProjects(root: ParentNode, titles: Map<string, string>) {
  for (const o of root.querySelectorAll<HTMLOptionElement>("select[data-ag-cs-ws-filter] option")) {
    const title = titles.get(o.value);
    if (title && o.text.includes(o.value)) o.text = o.text.replace(o.value, () => short(title));
  }
}

export function usePrismProjects(list: CodeItem[]) {
  useEffect(() => {
    const titles = new Map(list.map((x) => ["s" + x.id, x.title]));
    const scan = () => nameProjects(document, titles);
    scan();
    return watch(scan, { types: ["childList"] });
  }, [list]);
}
