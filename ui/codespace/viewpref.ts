"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Kiểu xem mặc định của phiên Levitate gồm hai lựa chọn tách nhau: bước công cụ gấp hay mở hết (mục Phiên của Cài
// đặt), và có hiện suy nghĩ của model không (công tắc của chủ nhà ở mục Giao diện, Prism Dock cũng bật tắt được). Tách
// ra để tắt suy nghĩ không làm mất lựa chọn Chi tiết. Menu ⋮ của phiên vẫn đổi riêng cho phiên đó bằng một TView.
import type { TView } from "../agentui";
import { usePref } from "../store";

export type StepsView = "normal" | "verbose";

export function useViewPref() {
  const [saved, setSaved] = usePref<TView>("codeView", "normal");
  // Chưa ai bấm công tắc thì suy ra từ kiểu xem đã lưu trước đây (Suy nghĩ và Chi tiết đều hiện suy nghĩ).
  const [own, setOwn] = usePref<boolean | null>("codeThinking", null);
  const steps: StepsView = saved === "verbose" ? "verbose" : "normal";
  const thinking = own ?? saved !== "normal";
  const view: TView = steps === "verbose" ? "verbose" : thinking ? "thinking" : "normal";
  return {
    steps, thinking, view, setThinking: (on: boolean) => setOwn(on),
    setSteps: (k: StepsView) => { setOwn(thinking); setSaved(k); },
  };
}
