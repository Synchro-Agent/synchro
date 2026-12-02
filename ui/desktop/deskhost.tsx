"use client";
// Phần của trang chính chỉ chạy trong Synchro Desktop, tải chậm (ui/home.tsx dựng nó khi biết đang ở trong app), để
// trang đầu của web không mang mã của nó:
// - DeskHost: hàng trên cùng của cửa sổ, báo app đoạn chat đang mở / ngôn ngữ / giao diện, nhận nội dung từ nhập nhanh
//   (⌥Space) và menu gốc của app;
// - DeskWatch: thư mục đã gắn và số máy chủ MCP cục bộ của đoạn chat, cho ô soạn tin.
import { useEffect, useRef } from "react";
import { getLang, tf, useLangVer } from "../i18n";
import { desk, useDeskFolders, useDeskPluginCount, type FolderChip } from "./bridge";
import { BIG_FILE, useDeskCompose, type Composed } from "./compose";
import { DeskRow } from "./deskrow";

export function DeskHost({ chat, theme, say, onCompose }: {
  chat: string; theme: string; say: (m: string) => void; onCompose: (c: Composed) => void;
}) {
  const langVer = useLangVer();
  useEffect(() => {
    const th = theme === "dark" || theme === "light" ? theme : "system";
    desk()?.setView({ chat, lang: getLang() === "en" ? "en" : "vi", theme: th });
  }, [chat, theme, langVer]);
  useDeskCompose((c) => {
    for (const n of c.big) say(tf(BIG_FILE, { name: n }));
    onCompose(c);
  });
  return <DeskRow />;
}

export function DeskWatch({ chat, onFolders, onPlugins }: {
  chat: string; onFolders: (l: FolderChip[]) => void; onPlugins: (n: number) => void;
}) {
  const folders = useDeskFolders(chat);
  const plugins = useDeskPluginCount(chat);
  // Hàm báo của ô soạn tin đổi theo mỗi lần vẽ; chỉ báo khi số liệu đổi.
  const report = useRef({ onFolders, onPlugins });
  report.current = { onFolders, onPlugins };
  useEffect(() => report.current.onFolders(folders), [folders]);
  useEffect(() => report.current.onPlugins(plugins), [plugins]);
  // Rời đoạn chat (hay rời app): ô soạn tin không giữ thư mục của đoạn chat cũ.
  useEffect(() => () => { report.current.onFolders([]); report.current.onPlugins(0); }, []);
  return null;
}
