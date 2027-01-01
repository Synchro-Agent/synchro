// Việc của Synchro Desktop mà ô soạn tin gọi cả ngoài menu + (⌘U, lệnh /thu-muc): Thêm tệp hoặc ảnh (hộp chọn gốc),
// Thêm thư mục (thành chip, cấp quyền cho đoạn chat). Tải chậm như các mục của menu + (plusmenu.tsx): chỉ app dùng.
"use client";
import { tf } from "../i18n";
import { desk, pickedToFiles } from "./bridge";
import type { SlashId } from "./slash";

type Say = (m: string) => void;

/**
 * Hộp chọn tệp gốc: tệp nhỏ vào luồng đính kèm sẵn có; tệp quá 100 MB, hay vượt tổng 500 MB của một tin, thì nhắc thêm
 * thư mục chứa nó.
 */
export async function pickDeskFiles(attach: (f: File[]) => void, say: Say, images = false): Promise<void> {
  const d = desk();
  if (!d) return;
  try {
    const { files, big } = pickedToFiles(await d.pickFiles({ images }));
    if (files.length) attach(files);
    if (big.length) {
      say(tf("{name} quá lớn để đính kèm vào một tin: hãy thêm thư mục chứa tệp để Synchro đọc trực tiếp trên máy",
        { name: big[0].name }));
    }
  } catch (e) {
    console.warn("[desk] pickFiles:", e);
    say("Không mở được hộp chọn tệp");
  }
}

export async function addDeskFolder(chat: string, say: Say): Promise<void> {
  const d = desk();
  if (!d) return;
  try {
    const f = await d.addFolder(chat);
    if (f) say(tf("Synchro làm việc được trong thư mục {name}", { name: f.name }));
  } catch (e) {
    console.warn("[desk] addFolder:", e);
    say("Chưa thêm được thư mục, hãy thử lại");
  }
}

/** Lệnh gạch chéo của máy (/thu-muc, /tam-dung, mở khung Terminal, Tệp, Màn hình). */
export function runDeskSlash(id: SlashId, chat: string | null, say: Say): void {
  const d = desk();
  if (!d) return;
  if (id === "thu-muc") {
    if (chat) void addDeskFolder(chat, say);
  } else if (id === "tam-dung") {
    d.pause().then(() => say("Đã tạm dừng Synchro trên máy này"))
      .catch((e: unknown) => { console.warn("[desk] pause:", e); say("Chưa tạm dừng được"); });
  } else if (id === "terminal") d.openPanel("terminal");
  else if (id === "tep") d.openPanel("files");
  else if (id === "man-hinh") d.openPanel("computer");
}
