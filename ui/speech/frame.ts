"use client";
// Thứ khung Speech (view.tsx) đưa xuống mọi công cụ: bề rộng đang có, tab đang mở, tấm bên đang hiện gì.
import { createContext, useContext } from "react";
import type { Tab } from "./tabs";

export type Frame = {
  tab: Tab;
  /** Điện thoại (tới 760 px): bố cục riêng. */
  phone: boolean;
  /** Vùng làm việc từ 860 px: giá đứng cạnh trang. Hẹp hơn thì giá thành tấm. */
  wide: boolean;
  /** Đang đọc gói: giá hiện các vạch chờ. */
  loading: boolean;
  /** Hàng tên công cụ. */
  tabs: React.ReactNode;
  /** Thứ đang thay chỗ giá (Đã tạo, Cách dùng) và phần chân của nó. */
  aside: { body: React.ReactNode; act?: React.ReactNode } | null;
  /** Nút "?" ở cuối hàng tên công cụ. */
  help: React.ReactNode;
  /** Tiếng của công cụ khác đang phát. */
  other: React.ReactNode;
  say: (m: string) => void;
  announce: (m: string) => void;
};
const NONE: Frame = {
  tab: { k: "tts", job: "read", name: "", tool: "tts", icon: "" }, phone: false, wide: true, loading: false,
  tabs: null, aside: null, help: null, other: null, say: () => {}, announce: () => {},
};
export const FrameCtx = createContext<Frame>(NONE);
export const useFrameInfo = () => useContext(FrameCtx);
