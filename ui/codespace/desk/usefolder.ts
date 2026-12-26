"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Thư mục trên máy Mac của phiên Levitate: đang mở thư mục nào, nhánh và số dòng đổi, bản làm việc riêng, và mọi việc
// làm được với nó (mở, đổi, hiện trong Finder, ngắt, tách / nhập / bỏ bản riêng). Phần vẽ ở deskbar.tsx.
import { useCallback, useEffect, useState } from "react";
import { tf, tr } from "../../i18n";
import { desk, useDeskFolders, useDeskStatus } from "../../desktop/bridge";
import {
  disconnectFolder, folderState, onFolderState, syncFolders, undrop, type FolderRow, type FolderState,
} from "../../desktop/folderlive";
import type { DeskCode, FolderChip } from "../../../shared/desktop/webapi";

// Lỗi từ app đi qua Electron có thêm một câu tiếng Anh ở đầu: chỉ giữ phần của Synchro.
const why = (e: unknown) =>
  tr(((e as Error)?.message ?? "").replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, ""));

export function useCode(chat: string | null, folders: FolderChip[]): DeskCode | null {
  const [s, setS] = useState<{ chat: string; code: DeskCode } | null>(null);
  const sig = folders.map((f) => f.id + f.path).join();
  useEffect(() => {
    const api = desk()?.code;
    if (!api || !chat || !sig) return;
    let live = true;
    api.status(chat).then((code) => { if (live) setS({ chat, code }); },
      (e: unknown) => console.warn("[code-space] trạng thái thư mục:", e));
    const off = api.onChange((c, code) => { if (c === chat) setS({ chat, code }); });
    return () => { live = false; off(); };
  }, [chat, sig]);
  return s && s.chat === chat && sig ? s.code : null;
}
/** Thư mục máy chủ nhớ cho phiên mà máy này chưa dùng được (mất quyền, hay ở máy Mac khác). */
function useAway(chat: string | null, sig: string): FolderRow | null {
  const [st, setSt] = useState<FolderState | null>(null);
  useEffect(() => {
    setSt(chat ? folderState(chat) : null);
    if (!chat) return;
    const off = onFolderState(chat, setSt);
    syncFolders(chat).catch((e: unknown) => console.warn("[code-space] đồng bộ thư mục:", e));
    return off;
  }, [chat, sig]);
  return st?.rows.find((r) => r.kind === "stale" || r.kind === "other") ?? null;
}
const hereRow = (f: FolderChip): FolderRow => ({ kind: "here", id: f.id, name: f.name, path: f.path, mode: f.mode,
  secrets: !!f.secrets, device: "", deviceName: "", files: null, truncated: false, at: null,
  fresh: { added: 0, changed: 0, removed: 0 } });

export function useFolder({ sid, used, busy, create, say }: {
  sid: number | null;
  /** Phiên đã có hội thoại: mở thư mục thì mở phiên mới, không đổi chỗ làm việc của phiên đang dở. */
  used: boolean; busy: boolean; create: (id: number, title: string) => void; say: (m: string) => void;
}) {
  const chat = sid === null ? null : `code-${sid}`;
  const folders = useDeskFolders(chat);
  const code = useCode(chat, folders);
  const away = useAway(chat, folders.map((f) => f.id).join());
  const pending = useDeskStatus()?.pending ?? 0;
  const [doing, setDoing] = useState(false);
  const folder = folders[0] ?? null;
  const act = useCallback(async (f: () => Promise<void>, fail: string) => {
    setDoing(true);
    try {
      await f();
    } catch (e) {
      console.warn("[code-space] việc trên máy:", e);
      say(why(e) || tr(fail));
    }
    setDoing(false);
  }, [say]);

  const pick = () => act(async () => {
    const d = desk();
    if (!d) return;
    const id = sid === null || (used && !away) ? Date.now() : sid;
    const c = await d.addFolder(`code-${id}`);
    if (!c) return;
    undrop(c.id);
    // Phiên chưa có gì mà đổi thư mục: thư mục trước rời phiên, mỗi phiên chỉ làm trong một chỗ.
    const old = id === sid ? away ?? (folder && hereRow(folder)) : null;
    if (old && old.id !== c.id) await disconnectFolder(`code-${id}`, old);
    if (id !== sid) create(id, c.name);
    say(tf("Phiên làm việc trong thư mục {name}", { name: c.name }));
  }, "Chưa mở được thư mục, hãy thử lại");
  const cut = () => act(async () => {
    if (!chat || !folder) return;
    await disconnectFolder(chat, hereRow(folder));
    say(tr("Đã ngắt thư mục. Lượt sau của phiên chạy trên đám mây"));
  }, "Chưa ngắt kết nối được, hãy thử lại");
  const reveal = () => act(async () => { await desk()?.revealFolder?.(chat!, folder!.id); },
    "Không mở được thư mục trong Finder");
  const tree = (op: "on" | "merge" | "drop") => act(async () => {
    const r = chat ? await desk()?.code?.tree(chat, op) : null;
    if (!r) return;
    if (r.clash?.length) {
      say(tf("Chưa nhập về được: {list} đã đổi khác ở thư mục gốc", { list: r.clash.slice(0, 3).join(", ") }));
    } else if (r.done && op === "on") {
      say(r.left ? tf("Đã tách bản riêng. {n} tệp chưa commit ở lại thư mục gốc", { n: r.left })
        : tr("Đã tách bản làm việc riêng"));
    } else if (r.done && op === "merge") {
      say(r.kept ? tf("Đã nhập {n} tệp về. Các commit còn ở nhánh {b}", { n: r.files ?? 0, b: r.kept })
        : tf("Đã nhập {n} tệp về, chưa commit", { n: r.files ?? 0 }));
    } else if (r.done) say(tr("Đã bỏ bản làm việc riêng"));
  }, "Chưa làm được, hãy thử lại");

  return { chat, folder, away, code, pending, lock: doing || busy, pick, cut, reveal, tree };
}
