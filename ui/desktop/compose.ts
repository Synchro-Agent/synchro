// Nội dung gửi từ ngoài trang vào ô soạn tin: cửa sổ nhập nhanh (⌥Space) và menu gốc của app (Thêm tệp, Thêm thư mục).
// send = true: mở đoạn chat mới rồi gửi ngay; false: chỉ đính kèm vào tin đang soạn.
"use client";
import { useEffect, useRef } from "react";
import type { ComposeRequest } from "../../shared/desktop/webapi";
import { desk, pickedToFiles } from "./bridge";

/** Lời nhắc khi tệp quá lớn để đính kèm (cùng chữ với hộp chọn tệp ở plusitems.tsx). */
export const BIG_FILE =
  "{name} quá lớn để đính kèm vào một tin: hãy thêm thư mục chứa tệp để Synchro đọc trực tiếp trên máy";

export type Composed = {
  text: string;
  files: File[];
  big: string[];
  send: boolean;
  chat?: string;
  folder: string | null;
  ship?: string;
  keep?: ComposeRequest["keep"];
};

export function useDeskCompose(fn: (c: Composed) => void): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const d = desk();
    if (!d) return;
    return d.onCompose((c: ComposeRequest) => {
      const { files, big } = pickedToFiles(c.files);
      ref.current({ text: c.text, files, big: big.map((b) => b.name), send: c.send, chat: c.chat,
        folder: c.folder?.name ?? null, ship: c.ship, keep: c.keep });
    });
  }, []);
}
