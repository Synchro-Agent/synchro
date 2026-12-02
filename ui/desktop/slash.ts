// Lệnh gạch chéo: gõ / ở đầu ô soạn tin mở danh sách lệnh. Lệnh chung (đoạn chat mới, chọn model, skill) có ở cả web và
// desktop; lệnh của máy (thư mục, terminal, tệp, màn hình, tạm dừng) chỉ hiện trong Synchro Desktop; /plugins chỉ hiện
// khi máy đã cài máy chủ MCP cục bộ.
// Trang đầu chỉ mang phần nhận ra chữ "/…" ở đây; danh sách lệnh, cách lọc và menu nằm ở slashmenu.tsx, tải lần đầu
// cần tới (gõ /, hay ngay khi chạy trong Synchro Desktop).
"use client";
import { useEffect, useState } from "react";
import type { IconName } from "../phosphor-data";

export type SlashId = "moi" | "model" | "skill" | "thu-muc" | "terminal" | "tep" | "man-hinh" | "tam-dung" | "plugins";
export type SlashCmd = { id: SlashId; label: string; desc: string; icon: IconName; desk: boolean };

/** Chữ đang gõ là một lệnh dở dang: bắt đầu bằng / và chưa có khoảng trắng hay xuống dòng. */
export function slashQuery(v: string): string | null {
  const m = /^\/([^\s/]{0,24})$/.exec(v);
  return m ? m[1] : null;
}

export type SlashKit = Pick<typeof import("./slashmenu"), "slashMatches" | "SlashMenu">;
// Tải hỏng (mạng chập chờn): coi như không có lệnh nào, để Enter vẫn gửi tin bắt đầu bằng / như chữ thường.
const NO_KIT: SlashKit = { slashMatches: () => [], SlashMenu: () => null };
let loaded: SlashKit | null = null;

/** Danh sách lệnh và menu, tải khi want (lần đầu gõ /); null trong lúc tải. */
export function useSlashKit(want: boolean): SlashKit | null {
  const [kit, setKit] = useState<SlashKit | null>(loaded);
  useEffect(() => {
    if (!want || kit) return;
    let live = true;
    import("./slashmenu").then((m) => m as SlashKit, (e: unknown) => {
      console.warn("[slash] tải menu lệnh:", e);
      return NO_KIT;
    }).then((k) => {
      if (k !== NO_KIT) loaded = k;
      if (live) setKit(k);
    });
    return () => { live = false; };
  }, [want, kit]);
  return kit;
}
