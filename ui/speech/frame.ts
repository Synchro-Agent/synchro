"use client";
// Thứ khung Speech (view.tsx) đưa xuống mọi trang và công cụ: bề rộng đang có, công cụ đang mở, tấm bên đang hiện gì.
import { createContext, useContext } from "react";
import type { Item } from "./client";
import type { Tab } from "./tabs";

export type Frame = {
  tab: Tab;
  /** Điện thoại (tới 760 px): bố cục riêng. */
  phone: boolean;
  /** Vùng làm việc từ 1040 px: tấm bên đứng cạnh thẻ. Hẹp hơn thì tấm nằm trên trang. */
  wide: boolean;
  /** Đang đọc gói: tấm Tùy chỉnh hiện các vạch chờ. */
  loading: boolean;
  /** Nội dung Cách dùng của công cụ đang mở; null: trang này không có. */
  help: React.ReactNode;
  /** Tiếng của công cụ khác đang phát. */
  other: React.ReactNode;
  /** Tấm đang mở: set, help, hay khóa của một tấm do công cụ đưa. Mỗi lúc một tấm. Trống: không có tấm nào. */
  panel: string; setPanel: (k: string) => void;
  /** Mũi tên ở đầu màn công cụ. */
  back: () => void;
  say: (m: string) => void;
  announce: (m: string) => void;
  /** Mở một sản phẩm cũ ở công cụ đã làm ra nó. */
  open: (it: Item) => void;
  /** Hỏi làm gì với tệp này: đưa một bản vừa tạo sang công cụ khác. */
  use: (f: File) => void;
};
const no = () => {};
const NONE: Frame = {
  tab: { k: "tts", group: "say", name: "", about: "", tool: "tts", icon: "" }, phone: false, wide: true,
  loading: false, help: null, other: null, panel: "", setPanel: no, back: no, say: no, announce: no, open: no, use: no,
};
export const FrameCtx = createContext<Frame>(NONE);
export const useFrameInfo = () => useContext(FrameCtx);
