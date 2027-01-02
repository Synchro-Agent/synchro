// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Những gì các mảng của Levitate (kỹ năng, máy, xem trước, thay đổi, đưa lên web) cần từ trang: một gói truyền thẳng vào
// từng điểm gắn, để thêm mảng mới không phải sửa space.tsx.
import type { ToolStep } from "../../agentui";
import type { PermMode } from "../../../shared/types/code";
import type { Att, Sent } from "../compose";
import type { AuthUser } from "../../auth";
import type { ProjRef } from "../powers/projects";
import type { PaneKey } from "./panes";

export type SpaceCtx = {
  sid: number | null;
  /** Mã phiên đang mở; màn phiên mới thì tạo phiên trống rồi trả mã của nó. */
  ensureSid: () => number;
  busy: boolean;
  me: AuthUser | null;
  /** Dự án của phiên: tệp, hướng dẫn và kỹ năng của dự án vào mọi lượt. */
  project: ProjRef | null;
  setProject: (p: ProjRef | null) => void;
  /** Các lượt của nhánh đang xem, cũ trước mới sau: mã lượt và tin của người dùng. */
  turns: () => { id: number; text: string; idle?: boolean }[];
  /** Bước công cụ gần nhất của lượt cuối. */
  step: ToolStep | null;
  perm: { mode: PermMode; set: (m: PermMode) => void };
  /** Trang đang chạy trong Synchro Desktop. */
  desk: boolean;
  /** Tên thư mục trên máy Mac mà phiên đang làm việc trong đó, null khi chạy trên đám mây. */
  folder: string | null;
  narrow: boolean;
  say: (m: string) => void;
  /** Gửi một tin (đang chạy thì xếp hàng). files: tệp đã tải lên (ui/filestate.ts). */
  send: (text: string, o?: { atts?: Att[]; files?: Sent[] }) => void;
  /** Điền sẵn vào ô soạn, chưa gửi. */
  seed: (text: string, atts?: Att[]) => void;
  /** Dừng lượt đang chạy. */
  stop: () => void;
  /** Xóa hẳn các phiên, ở đây và trên máy chủ. */
  remove: (...ids: number[]) => void;
  /** Mở phiên khác, null là phiên mới. */
  go: (sid: number | null) => void;
  openPane: (k: PaneKey, arg?: unknown) => void;
  openSettings: (tab?: string) => void;
};
