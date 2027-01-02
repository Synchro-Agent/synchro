// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Mở khung Xem trước từ bất cứ đâu trong Levitate, và những máy chủ thử đang chạy của từng phiên. Nhẹ để nạp cùng
// trang; khung thật tải khi mở lần đầu.
import { create } from "zustand";

/** path: tệp trong thư mục của phiên. url: trang do máy chủ thử dựng. */
export type PreviewAsk = { path?: string; url?: string };
/** Tệp cần lưu thành artifact. text, files: nội dung app gửi kèm, khi thư mục nằm trên máy Mac. */
export type KeepAsk = { path: string; text?: string; files?: File[] };
type Store = { ask: PreviewAsk | null; keep: KeepAsk | null; ports: Record<number, number[]> };
export const useStudio = create<Store>(() => ({ ask: null, keep: null, ports: {} }));
export const keepArt = (keep: KeepAsk) => useStudio.setState({ keep });
export const openPreview = (ask: PreviewAsk = {}) => useStudio.setState({ ask });
export const setPorts = (sid: number, list: number[]) =>
  useStudio.setState((s) => ({ ports: { ...s.ports, [sid]: list } }));

const SEEN = /\.(?:html?|svg|pdf|docx|xls[xm]|csv|pptx|png|jpe?g|webp|avif|gif)$/i,
  UI = /\.(?:css|scss|jsx|tsx|vue|svelte|astro|mdx?)$/i;
export const canSee = (p: string) => SEEN.test(p);
/** Tệp nên mở trước trong số tệp một lượt vừa đổi: trang HTML, rồi tới hình và PDF. */
export const seeOf = (paths: string[]) => paths.find((p) => /\.html?$/i.test(p)) ?? paths.find(canSee);
export const isUi = (p: string) => SEEN.test(p) || UI.test(p);
export const portUrl = (port: number) => `http://localhost:${port}/`;
