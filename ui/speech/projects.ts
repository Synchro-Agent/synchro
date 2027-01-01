"use client";
// Podcast, Sách nói và Nhúng web chạy lâu ở ElevenLabs: danh sách của một loại, dự án đang mở, và hỏi lại tới khi xong.
import { useState } from "react";
import { tr } from "../i18n";
import { useApp } from "../store";
import { userScope } from "../userscope";
import { del, itemTitle, running, useItems, usePoll, type Item } from "./client";
import type { Lane } from "./deck";
import { itemLane } from "./made";
import { useGift } from "./place";
import { player } from "./player";

type Kind = "podcast" | "book" | "native";
const NATIVE_EVERY = 12_000;
// Rời công cụ rồi quay lại vẫn ở dự án đang làm.
const last = new Map<string, string>();
export function useProjects(kind: Kind, say: (m: string) => void) {
  const app = useApp(), key = `${userScope()}:${kind}`, [items, setItems] = useItems([kind]);
  const [id, setId] = useState(() => last.get(key) ?? "");
  usePoll(items, setItems, kind === "native" ? "native" : "project", kind === "native" ? NATIVE_EVERY : undefined);
  const show = (to: string) => { last.set(key, to); setId(to); };
  // Danh sách có thể đang tải dở khi mở một dự án: giữ riêng nó để trang không trống.
  const [held, setHeld] = useState<Item | null>(null);
  const open = (it: Item) => { setHeld(it); show(it.id); setItems((l) => l
    && (l.some((x) => x.id === it.id) ? l : [it, ...l])); };
  useGift(kind, (g) => { if (g.item) open(g.item); });
  const cur = items?.find((x) => x.id === id) ?? (held?.id === id ? held : null);
  const remove = (it: Item) => app.confirm("Xóa bản này?", "Bản này và tệp của nó sẽ bị xóa, không hoàn tác được.",
    "Xóa",
    () => del("items", it.id).then(() => {
      if (it.url && player.now().src === it.url) player.close();
      setItems((l) => l?.filter((x) => x.id !== it.id) ?? null);
      setHeld(null); show("");
    }).catch((e: Error) => say(e.message)));
  return { cur, open, close: () => show(""), remove };
}
/** Cả dự án là một làn: ElevenLabs giao một tệp chung cho mọi chương. */
export const projectLane = (it: Item, o: { name: string; note: string; fail: string; onDelete: () => void }): Lane =>
  itemLane(it, { name: o.name, title: itemTitle(it), onDelete: o.onDelete,
    ...(running(it) ? { run: { part: null, note: `${o.note} ${tr("Rời trang vẫn chạy.")}` } }
      : it.meta.status === "failed" ? { src: undefined, err: { text: String(it.meta.error || o.fail) } } : {}) });
export type Chapter = { name: string; state?: string };
export const chaptersOf = (it: Item) => (Array.isArray(it.meta.chapters) ? it.meta.chapters as Chapter[] : []);
