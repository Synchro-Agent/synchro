// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Bước nào của lượt là điều khiển máy Mac, bước nào là trình duyệt.
import type { ToolStep } from "../../agentui";

const MAC = new Set(["computer", "app_ui", "applescript_run", "apps", "clipboard", "notify_user", "localmcp_call"]);
/** Bước chạm tới ứng dụng, màn hình hay dữ liệu ngoài thư mục đang mở. */
export const isMacStep = (s: ToolStep) => MAC.has(s.name) || s.name.startsWith("mac_");
export const isWebStep = (s: ToolStep) => s.name.startsWith("browser_");
