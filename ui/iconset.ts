"use client";
// Bộ icon riêng của một không gian: nơi nào cần hình và nét khác bộ icon chung (Levitate giữ hình vẽ của nó khi bộ icon
// của Synchro đổi) thì bọc IconSetContext quanh cây React của nó. Hộp thoại và menu mở qua portal cũng nhận theo.
// ui/icons.tsx, ui/phicon.tsx và ui/morphfly.tsx hỏi bộ này trước, thiếu icon nào thì dùng bộ chung. Icon vẽ từ bộ
// riêng mang data-ph (tên hình) để CSS của không gian đó đặt được cỡ.
import { createContext, useContext } from "react";
import type { IconName } from "./phosphor-data";

export type Glyph = [string, Record<string, string>][];
export type IconSet = {
  /** Tên icon trong app → tên hình trong glyphs. */
  names: Partial<Record<IconName, string>>;
  glyphs: Record<string, Glyph>;
  /** Viền thêm quanh nét, đơn vị trên lưới 256. */
  stroke: number;
};
export const IconSetContext = createContext<IconSet | null>(null);
export const useIconSet = () => useContext(IconSetContext);
