// Lớp bọc window.synchroDesktop (preload của Synchro Desktop, shared/desktop/webapi.ts). Trên web thường không có gì:
// mọi hàm trả null / rỗng, hook trả null, nên các điểm móc trong giao diện chỉ hiện khi chạy trong desktop.
"use client";
import { useEffect, useState } from "react";
import type { DeskStatus, FolderChip, PickedFile, SynchroDesktopWebApi } from "../../shared/desktop/webapi";

export type { DeskStatus, FolderChip, PickedFile };

/** API của desktop nếu trang đang chạy trong Synchro Desktop (đúng phiên bản API 1). */
export function desk(): SynchroDesktopWebApi | null {
  if (typeof window === "undefined") return null;
  const d = window.synchroDesktop;
  return d && d.api === 1 ? d : null;
}

/**
 * Có desktop không, đọc sau khi gắn vào trang: bản dựng ở máy chủ không có window, đọc ngay lúc vẽ đầu sẽ lệch với HTML
 * máy chủ gửi (lỗi hydration).
 */
export function useDesk(): SynchroDesktopWebApi | null {
  const [d, setD] = useState<SynchroDesktopWebApi | null>(null);
  useEffect(() => setD(desk()), []);
  return d;
}

export function useDeskStatus(): DeskStatus | null {
  const d = useDesk();
  const [s, setS] = useState<DeskStatus | null>(null);
  useEffect(() => {
    if (!d) return;
    let live = true;
    d.status().then((x) => { if (live) setS(x); }).catch((e: unknown) => console.warn("[desk] status:", e));
    const off = d.onStatus(setS);
    return () => { live = false; off(); };
  }, [d]);
  return s;
}

/** Thư mục đã gắn vào đoạn chat (chip trong ô soạn tin); cập nhật khi thêm, gỡ, hay đổi khóa đoạn chat. */
export function useDeskFolders(chat: string | null): FolderChip[] {
  const d = useDesk();
  const [list, setList] = useState<FolderChip[]>([]);
  useEffect(() => {
    if (!d || !chat) { setList([]); return; }
    let live = true;
    d.folders(chat).then((x) => { if (live) setList(x); }).catch((e: unknown) => console.warn("[desk] folders:", e));
    const off = d.onFolders((c, l) => { if (c === chat) setList(l); });
    return () => { live = false; off(); };
  }, [d, chat]);
  return list;
}

/**
 * Số máy chủ MCP cục bộ / tiện ích đã cài trên máy (cho đoạn chat này). Không có cái nào thì menu + và lệnh gạch chéo
 * không hiện mục của chúng: MCP cục bộ là việc nâng cao, chỉ quản lý ở Connectors → Nâng cao.
 */
export function useDeskPluginCount(chat: string | null): number {
  const d = useDesk();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!d || !chat) { setN(0); return; }
    let live = true;
    const load = () => d.plugins(chat).then((l) => { if (live) setN(l.length); },
      (e: unknown) => console.warn("[desk] plugins:", e));
    load();
    const off = d.mcp.onChange(load);
    return () => { live = false; off(); };
  }, [d, chat]);
  return n;
}

// Mở Cài đặt → Connectors với mục Nâng cao → Trên máy này đã trải sẵn và cuộn tới (từ menu Plugin trên máy): một cờ
// dùng một lần, mục LocalMcp đọc khi dựng hay khi nhận sự kiện (Cài đặt đang mở sẵn ở Connectors).
let wantLocal = false;
export const LOCAL_MCP_EVENT = "synchro:local-mcp";
export function askLocalMcp(): void {
  wantLocal = true;
  window.dispatchEvent(new Event(LOCAL_MCP_EVENT));
}
export function takeLocalMcp(): boolean {
  const w = wantLocal;
  wantLocal = false;
  return w;
}

/** Khóa nháp cho đoạn chat chưa có id: thư mục gắn trước khi gửi tin đầu được chuyển sang id thật bằng rebindChat. */
export const newDraftKey = (): string => `new:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Thân yêu cầu của lượt chat: { device } khi máy này đã kết nối, để máy chủ đưa công cụ của máy vào lượt. */
export async function deskTurn(chat: string): Promise<{ device: string } | null> {
  const d = desk();
  if (!d) return null;
  try {
    return await d.turn(chat);
  } catch (e) {
    console.warn("[desk] turn:", e);
    return null;
  }
}

/**
 * Trước mỗi lượt: quét lại thư mục đã kết nối với đoạn chat và gửi bản quét lên máy chủ (ui/desktop/folderlive.ts,
 * tải chậm). Lỗi không chặn lượt: model vẫn tự xem thư mục bằng công cụ của máy.
 */
export async function deskSync(chat: string, incognito = false): Promise<void> {
  if (!desk()?.scanFolders) return;
  try {
    await (await import("./folderlive")).syncBeforeTurn(chat, incognito);
  } catch (e) {
    console.warn("[desk] quét thư mục trước lượt:", e);
  }
}

/** Lượt vừa xong: hàng thư mục đọc lại máy chủ (dòng "tệp mới" tắt khi model đã được báo). Chạy nền, không chờ. */
export function deskAfterTurn(chat: string): void {
  if (!desk()?.scanFolders) return;
  import("./folderlive")
    .then((m) => m.afterTurn(chat))
    .catch((e: unknown) => console.warn("[desk] đồng bộ thư mục sau lượt:", e));
}

export function deskRebind(from: string, to: string): void {
  desk()?.rebindChat(from, to).catch((e: unknown) => console.warn("[desk] rebindChat:", e));
}

/** Tệp từ hộp chọn gốc sang File của trình duyệt (vào luồng đính kèm sẵn có). Tệp quá lớn (chỉ có ref) để riêng. */
export function pickedToFiles(list: PickedFile[]): { files: File[]; big: PickedFile[] } {
  const files: File[] = [];
  const big: PickedFile[] = [];
  for (const p of list) {
    if (p.bytes) files.push(new File([p.bytes], p.name, { type: p.mime }));
    else big.push(p);
  }
  return { files, big };
}
