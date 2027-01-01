"use client";
// Việc thêm với một bản đã tạo, trong menu của bàn nghe và của trang Đã tạo: đưa sang công cụ khác, lấy phụ đề,
// làm chữ chạy theo tiếng cho bản cũ chưa có mốc từ, kiểm tra tiếng có phải do AI tạo.
import { useState } from "react";
import { STT_CREDIT_PER_MIN } from "../../shared/speech/data";
import { tf, tr, trc } from "../i18n";
import { useApp } from "../store";
import { fmtNum, itemTitle, on, postForm, saveText, usePlan, type Item } from "./client";
import { useFrameInfo } from "./frame";
import { MenuItem } from "./layers";
import { fileOfItem, readItem, secOfItem } from "./made";
import { baseName, cuesOf, placeWords, srt } from "./transcript";
import type { Words } from "./words";

const DETECTOR = "https://elevenlabs.io/ai-speech-classifier";
type Heard = { t: string; s: number; e: number };

/** Mốc từ vừa khớp trong lần mở này, theo mã sản phẩm: máy chủ không lưu cho bản cũ. */
export function useLaneMenu() {
  const { say, use } = useFrameInfo(), app = useApp(), plan = usePlan();
  const [found, setFound] = useState<Record<string, Words>>({});
  const align = async (it: Item, text: string) => {
    try {
      say(tr("Đang khớp chữ với tiếng"));
      const fd = new FormData(), f = await fileOfItem(it);
      fd.set("file", f, f.name); fd.set("text", text);
      const j = await postForm<{ data: { words: Heard[] } }>("align", fd);
      setFound((o) => ({ ...o, [it.id]: placeWords(text, j.data.words) }));
    } catch (e) { say((e as Error).message); }
  };
  /** Danh sách Đã tạo chỉ ghi là bản này có mốc từ: đọc mốc và chữ đủ về rồi mới lưu phụ đề. */
  const fetchSubs = async (it: Item) => {
    try {
      const d = (await readItem<{ words?: Words; text?: string }>(it.id)).data, text = d?.text ?? "";
      const w = d?.words ?? [];
      if (!w.length || !text) { say(tr("Bản này chưa có mốc từ.")); return; }
      subtitles(it, w, text);
    } catch (e) { say((e as Error).message); }
  };
  const subtitles = (it: Item, words: Words, text: string) => saveText(
    `${baseName(itemTitle(it), "phu-de").slice(0, 80)}.srt`,
    srt(cuesOf(words.map(([a, b, s, e]) => ({ t: text.slice(a, b), s, e })))));
  /** words, text: mốc từ và chữ đã đọc của bản này, nếu có. */
  const menu = (it: Item, words?: Words, text?: string) => function LaneMenu(close: () => void) {
    const act = (f: () => void) => () => { close(); f(); };
    const cost = Math.max(1, Math.round(((secOfItem(it) ?? 0) / 60) * STT_CREDIT_PER_MIN));
    return <>
      <MenuItem icon="arrow-right" label="Dùng ở công cụ khác"
        onClick={act(() => { fileOfItem(it).then(use, (e: Error) => say(e.message)); })} />
      {text && (!!words?.length || !!it.meta.timed) && <MenuItem icon="subtitles" label="Lấy phụ đề"
        onClick={act(() => { if (words?.length) subtitles(it, words, text); else void fetchSubs(it); })} />}
      {!words?.length && !it.meta.timed && text && on(plan, "align") &&
        <MenuItem icon="text-aa" label="Làm chữ chạy theo tiếng"
        onClick={act(() => app.confirm(tr("Làm chữ chạy theo tiếng?"),
          tf("ElevenLabs nghe lại bản này để biết từng từ ở giây nào, khoảng {n} credit.", { n: fmtNum(cost) }),
          trc("Tạo", "Speech"), () => void align(it, text)))} />}
      <MenuItem icon="shield-check" label="Kiểm tra tiếng do AI tạo" hint="Trang của ElevenLabs, mở tab mới"
        onClick={act(() => { window.open(DETECTOR, "_blank", "noopener"); })} />
    </>;
  };
  return { found, menu };
}
