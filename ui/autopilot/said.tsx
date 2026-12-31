"use client";
// Câu trả lời ở đầu trang (bao nhiêu việc chờ bạn, hôm nay đã chạy ra sao) và chân danh sách khi thiếu điều kiện chạy.
import { tf, tr } from "../i18n";
import * as I from "../icons";
import { useApp } from "../store";
import type { Caps, Chrome, View } from "./api";
import { dayOf } from "./time";
import type { Task } from "./types";

// Tên ngắn của khả năng: chân danh sách chỉ có một dòng.
const CAPS = [["browse", "Điều khiển trình duyệt"], ["code", "Chạy code"], ["net", "Truy cập mạng"]];

/** n: số việc cần người dùng; null: chưa biết. Chưa có dữ liệu thì không nói con số nào. */
export function Said({ n, failed, view }: { n: number | null; failed: boolean; view: View | null }) {
  if (n === null && !failed) return <div className="au-say" aria-busy="true"><i /><i /></div>;
  const today = dayOf(Date.now()), runs = view?.marks.filter((m) => dayOf(m.at) === today) ?? [];
  const a = runs.filter((m) => m.status === "done").length, b = runs.filter((m) => m.status === "error").length;
  const ran = a ? tf("Hôm nay {n} lần xong", { n: a }) + (b ? tf(", {b} lần chưa xong", { b }) : "")
    : b ? tf("Hôm nay {n} lần chưa xong", { n: b })
      // Chỉ có lần đang chạy hay đã dừng: danh sách bên dưới có dòng của nó nên không nói là chưa chạy.
      : runs.length ? tr("Hôm nay chưa có lần nào chạy xong") : tr("Hôm nay chưa có lần chạy nào");
  return <div className="au-say" aria-live="polite">
    <h2>{n === null ? tr("Chưa tải đủ") : n ? tf("{n} việc chờ bạn", { n }) : tr("Không có gì chờ bạn")}</h2>
    {view && <p>{ran}</p>}</div>;
}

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
