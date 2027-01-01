"use client";
// Chân danh sách: chỉ hiện khi có điều kiện chạy đang thiếu.
import { tf, tr } from "../i18n";
import * as I from "../icons";
import { useApp } from "../store";
import type { Caps, Chrome } from "./api";
import type { Task } from "./types";

// Tên ngắn của khả năng: chân danh sách chỉ có một dòng.
const CAPS = [["browse", "Điều khiển trình duyệt"], ["code", "Chạy code"], ["net", "Truy cập mạng"]];

/** Chỉ hiện khi có điều kiện đang thiếu: Chrome của người dùng, hay khả năng họ đã tự tắt (không kể thứ quản trị viên
 *  khóa, vì bấm vào cũng không bật được). */
export function Foot({ tasks, chrome, caps }: { tasks: Task[]; chrome: Chrome | null; caps: Caps | null }) {
  const { openSettings } = useApp(), wants = tasks.some((t) => t.enabled && t.browser === "user");
  const away = !!chrome?.allowed && !chrome.connected && (wants || chrome.devices.length > 0);
  const off = caps ? CAPS.filter(([k]) => !caps.caps[k] && !caps.locks[k] && (k !== "net" || caps.caps.code)) : [];
  if (!tasks.length || (!away && !off.length)) return null;
  // Chỉ mỗi điều khiển trình duyệt đang tắt: công tắc đó ở mục Extension.
  const offAt = off.length === 1 && off[0][0] === "browse" ? "Extension" : "Capabilities";
  return <div className="au-ft">
    {away && <button type="button" className={wants ? "warn" : ""} onClick={() => openSettings?.("Extension")}>
      <I.AppWindow size={14} /><span>{tr("Chrome chưa kết nối")}</span></button>}
    {off.length > 0 && <button type="button" onClick={() => openSettings?.(offAt)}><I.Globe size={14} />
      <span>{tf("Đang tắt: {name}", { name: off.map(([, l]) => tr(l)).join(", ") })}</span></button>}
  </div>;
}
