"use client";
// Giọng đang dùng, chung cho mọi công cụ của Speech và nhớ theo tài khoản: rời trang hay tải lại vẫn là giọng đã chọn.
// Người chưa chọn bao giờ thì giữ giọng tiếng Việt gặp đầu tiên, để giọng mới của ElevenLabs không tự chen vào chỗ đó.
import { useEffect, useState } from "react";
import { ls } from "../userscope";
import { defaultVoice, type Voice } from "./client";

const KEY = "sp:voice";
export function useVoiceChoice(mine: Voice[] | null) {
  const [picked, setPicked] = useState<Voice | null>(null), [kept, setKept] = useState(() => ls.get(KEY));
  const saved = mine?.find((v) => v.id === kept) ?? null, first = saved ?? defaultVoice(mine);
  const keep = (id: string) => {
    setKept(id);
    if (!ls.set(KEY, id)) console.warn("[speech] trình duyệt không cho nhớ giọng đã chọn");
  };
  const pin = !picked && !saved && first?.langCode.startsWith("vi") ? first.id : "";
  useEffect(() => { if (pin) keep(pin); }, [pin]);
  return [picked ?? first, (v: Voice) => { setPicked(v); keep(v.id); }] as const;
}
