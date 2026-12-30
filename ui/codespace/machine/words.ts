// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Một bước điều khiển máy hay Chrome nói bằng lời thường: "Đang chọn Lưu ở Ghi chú", không phải tên công cụ.
import type { ToolStep } from "../../agentui";
import { tf, tr } from "../../i18n";
import { macText } from "../desk/macsteps";

const COMPUTER: Record<string, string> = {
  screenshot: "Đang xem màn hình", zoom: "Đang xem kỹ một góc màn hình", cursor: "Đang xem vị trí con trỏ",
  wait: "Đang chờ màn hình đổi", move: "Đang di chuột", click: "Đang bấm trên màn hình",
  double_click: "Đang bấm đúp trên màn hình", right_click: "Đang bấm chuột phải", drag: "Đang kéo thả",
  scroll: "Đang cuộn màn hình", type: "Đang gõ chữ", key: "Đang bấm phím",
};
const APP: Record<string, string> = {
  tree: "Đang đọc giao diện", press: "Đang bấm nút", set_value: "Đang điền ô", menu: "Đang chọn trong menu",
};
const APPS: Record<string, string> = {
  running: "Đang xem các ứng dụng đang chạy", installed: "Đang xem các ứng dụng đã cài",
  open: "Đang mở ứng dụng", focus: "Đang chuyển sang", hide: "Đang ẩn ứng dụng", quit: "Đang thoát ứng dụng",
  windows: "Đang xem các cửa sổ",
};
const NAMES: Record<string, string> = {
  mac_notes: "Đang dùng Ghi chú", mac_calendar: "Đang dùng Lịch", mac_reminders: "Đang dùng Lời nhắc",
  mac_mail: "Đang dùng Mail", mac_photos: "Đang dùng Ảnh", mac_music: "Đang dùng Nhạc",
  mac_browser: "Đang dùng trình duyệt của máy", mac_finder: "Đang dùng Finder",
  mac_spotlight: "Đang tìm bằng Spotlight", clipboard: "Đang dùng bộ nhớ tạm", notify_user: "Đang gửi thông báo",
};
const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 60) : "");
/** app: ứng dụng của lần đọc giao diện gần nhất; bấm nút, điền ô không ghi lại tên ứng dụng. */
export function macWords(s: ToolStep, app = ""): string {
  const { input: i } = s, act = text(i.action), at = text(i.app) || app;
  if (s.name === "computer") return tr(COMPUTER[act] ?? "Đang dùng màn hình");
  if (s.name === "app_ui") {
    const what = tr(APP[act] ?? "Đang dùng ứng dụng");
    const path = Array.isArray(i.path) ? i.path.map(text).filter(Boolean).at(-1) : "";
    const verb = path ? tf("Đang chọn {name}", { name: path }) : what;
    return at ? tf("{verb} ở {app}", { verb, app: at }) : verb;
  }
  if (s.name === "apps") {
    const verb = tr(APPS[act] ?? "Đang dùng ứng dụng");
    return at ? `${verb} ${at}` : verb;
  }
  if (s.name === "applescript_run") {
    return at ? tf("Đang điều khiển {app}", { app: at }) : tr("Đang điều khiển ứng dụng");
  }
  if (NAMES[s.name]) return tr(NAMES[s.name]);
  return s.summary ? macText(s.summary) : tr("Đang dùng máy Mac");
}
const site = (u: string) => u.replace(/^https?:\/\//, "").split("/")[0];
/** Một thao tác tiện ích đã báo ("Bấm Gửi"); now: đang làm ngay lúc này. */
export function chromeWords(kind: string, label: string, now = false): string {
  const name = kind === "navigate" ? site(label) : label;
  if (now) {
    switch (name && kind) {
      case "navigate": return tf("Đang mở {name} trong Chrome", { name });
      case "click": return tf("Đang bấm {name} trong Chrome", { name });
      case "type": return tf("Đang gõ “{name}” trong Chrome", { name });
      case "key": return tf("Đang nhấn {name} trong Chrome", { name });
      case "select": return tf("Đang chọn “{name}” trong Chrome", { name });
      case "upload": return tf("Đang tải tệp {name} lên trong Chrome", { name });
      default: return tr("Đang làm trong Chrome của bạn");
    }
  }
  switch (name && kind) {
    case "navigate": return tf("Mở {name}", { name });
    case "click": return tf("Bấm {name}", { name });
    case "type": return tf("Gõ “{name}”", { name });
    case "key": return tf("Nhấn {name}", { name });
    case "select": return tf("Chọn “{name}”", { name });
    case "hover": return tf("Rê chuột {name}", { name });
    case "drag": return tf("Kéo thả {name}", { name });
    case "upload": return tf("Tải tệp {name}", { name });
    default: return name || tr("Thao tác trên trang");
  }
}
