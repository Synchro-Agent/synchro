"use client";
// Tìm giọng: lọc danh sách của tài khoản, hỏi thư viện theo trang, và nhận một Voice ID dán vào ô tìm. Trang Giọng,
// danh sách chọn của trang chữ và các công cụ khác dùng chung.
import { useEffect, useRef, useState } from "react";
import { AGES, GENDERS } from "../../shared/speech/data";
import { trc } from "../i18n";
import { fold } from "../listbox";
import { SpeechError, api } from "./plan";
import { reloadVoices, useMyVoices, voicesError, type Voice } from "./client";

export type VoiceMode = "pick" | "manage" | "library";
export type VoiceFilter = { chip: string; age: string; use: string; kind: string; lang: string };
export const NO_FILTER: VoiceFilter = { chip: "", age: "", use: "", kind: "", lang: "" };

/** Voice ID là chuỗi chữ và số dài; tên giọng không bao giờ có dạng này. */
export const looksLikeId = (q: string) => /^[A-Za-z0-9]{16,40}$/.test(q.trim());

// Vùng của giọng Việt nằm trong nhãn accent của ElevenLabs, viết theo nhiều cách.
const NORTH = /north|ha ?noi|bắc|hà nội/i, SOUTH = /south|sai ?gon|ho chi minh|nam bộ|miền nam|sài gòn/i;
export const regionOf = (v: Pick<Voice, "accent" | "desc">): "north" | "south" | "" => {
  const t = `${v.accent} ${v.desc}`;
  return NORTH.test(t) ? "north" : SOUTH.test(t) ? "south" : "";
};
// Nhãn vùng hay gặp của ElevenLabs. Nhãn khác để nguyên: người tự đặt có thể ghi tên thành phố.
const PLACES = new Map([["northern", "Miền Bắc"], ["southern", "Miền Nam"], ["central", "Miền Trung"],
  ["american", "Mỹ"], ["british", "Anh"], ["australian", "Úc"], ["indian", "Ấn Độ"]]);
export const placeOf = (v: Pick<Voice, "accent" | "langCode">) => {
  // Giọng nhân bản có khi ghi kèm mã tiếng: "vi-northern".
  const name = PLACES.get(v.accent.trim().toLowerCase().replace(/^[a-z]{2}-/, ""));
  // "Southern" ở giọng tiếng Anh là miền Nam nước Mỹ, không phải miền Nam Việt Nam.
  return name && (!name.startsWith("Miền") || v.langCode.startsWith("vi")) ? trc(name, "Speech") : v.accent;
};
export const kindOf = (v: Pick<Voice, "category" | "lib">) =>
  v.lib ? "library" : v.category === "premade" ? "premade" : v.category === "generated" ? "designed" : "cloned";

const label = (of: [string, string][], id: string) => of.find((x) => x[1] === id)?.[0];
/** Giọng này có qua được bộ lọc không. Giới tính, tuổi, cách dùng: máy chủ trả nhãn tiếng Việt. */
export function voiceFits(v: Voice, f: VoiceFilter): boolean {
  const c = f.chip;
  if (c === "own" && v.category === "premade") return false;
  if ((c === "female" || c === "male") && v.gender !== label(GENDERS, c)) return false;
  if ((c === "vi" || c === "en") && !v.langCode.toLowerCase().startsWith(c)) return false;
  if ((c === "north" || c === "south") && regionOf(v) !== c) return false;
  if (f.lang && !v.langCode.toLowerCase().startsWith(f.lang)) return false;
  if (f.age && v.age !== label(AGES, f.age)) return false;
  if (f.use && v.use !== f.use) return false;
  return !f.kind || kindOf(v) === f.kind;
}
/** Mỗi chữ gõ vào phải có trong tên, chất giọng, vùng, tiếng hoặc cách dùng. Gõ không dấu vẫn tìm ra. */
export function voiceMatches(v: Voice, q: string): boolean {
  const text = `${v.name} ${v.desc} ${v.accent} ${placeOf(v)} ${v.lang} ${v.gender} ${v.age} ${v.use}`.toLowerCase();
  const plain = fold(text);
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w)
    || (fold(w) === w && plain.includes(w)));
}

export type IdState = { k: "none" } | { k: "wait" } | { k: "ok"; voice: Voice } | { k: "missing" } | { k: "net" }
  | { k: "plan"; text: string };
/** Hỏi một Voice ID. Giọng riêng của người khác và mã sai cho cùng một câu trả lời, để không lộ gì. */
export function useVoiceId(q: string): IdState {
  const id = looksLikeId(q) ? q.trim() : "";
  const [got, setGot] = useState<{ id: string; s: IdState } | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    const t = setTimeout(() => {
      api<{ voice: Voice }>(`voices?id=${encodeURIComponent(id)}`).then(
        (j) => live && setGot({ id, s: { k: "ok", voice: j.voice } }),
        (e: SpeechError) => {
          if (!live) return;
          const s: IdState = e.code === "plan" ? { k: "plan", text: e.message }
            : e.code === "net" || !e.status || e.status >= 500 ? { k: "net" } : { k: "missing" };
          setGot({ id, s });
        });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [id]);
  if (!id) return { k: "none" };
  return got?.id === id ? got.s : { k: "wait" };
}

type Page = { key: string; voices: Voice[]; next: number; more: boolean; err?: string };
// Lọc theo vùng làm ở đây (thư viện không nhận điều kiện này), nên một trang có thể chẳng còn giọng nào: đọc tiếp vài
// trang.
const LOOK = 5;
/** Thư viện cộng đồng theo từng trang. add: đọc thêm khi cuộn tới cuối. */
export function useLibrary(on: boolean, q: string, f: VoiceFilter) {
  const g = f.chip === "female" || f.chip === "male" ? f.chip : "";
  const region = f.chip === "north" || f.chip === "south";
  const ask = new URLSearchParams({
    lib: "1", q: q.trim(), lang: region ? "vi" : f.lang, gender: g, age: f.age, use: f.use,
    ...(f.chip === "new" ? { sort: "created_date" } : {}),
  }).toString();
  const key = on ? `${ask}|${region ? f.chip : ""}` : "";
  const [page, setPage] = useState<Page | null>(null), [busy, setBusy] = useState(false);
  const now = useRef(key);
  now.current = key;
  const read = async (from: Page | null) => {
    setBusy(true);
    let p: Page = from ?? { key, voices: [], next: 0, more: true };
    try {
      for (let i = 0, had = p.voices.length; i < LOOK && p.more && p.voices.length < had + 12; i++) {
        const j = await api<{ voices: Voice[]; more?: boolean }>(`voices?${ask}&page=${p.next}`);
        if (now.current !== key) return;
        const seen = new Set(p.voices.map((v) => v.id));
        const fresh = j.voices.filter((v) => !seen.has(v.id) && (!region || regionOf(v) === f.chip));
        p = { key, voices: [...p.voices, ...fresh], next: p.next + 1, more: !!j.more };
      }
    } catch (e) {
      if (now.current !== key) return;
      p = { ...p, more: false, err: (e as Error).message };
    }
    setBusy(false);
    setPage(p);
  };
  useEffect(() => {
    if (!key) return;
    const t = setTimeout(() => void read(null), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read đọc đúng các giá trị đã nằm trong key
  }, [key]);
  const mine = page?.key === key ? page : null;
  const mark = (id: string, p: Partial<Voice>) =>
    setPage((x) => x && { ...x, voices: x.voices.map((v) => (v.id === id ? { ...v, ...p } : v)) });
  return { voices: mine?.voices ?? null, err: mine?.err, more: !!mine?.more, busy, mark,
    add: () => { if (mine?.more && !busy) void read(mine); }, again: () => void read(null) };
}

/** Trạng thái của một danh sách giọng: chữ tìm, bộ lọc, và danh sách đã lọc. */
export function useVoiceFind(mode: VoiceMode, enabled = true) {
  const lib = mode === "library";
  const [q, setQ] = useState(""), [f, setF] = useState<VoiceFilter>({ ...NO_FILTER, lang: lib ? "vi" : "" });
  const mine = useMyVoices(enabled && !lib), id = useVoiceId(enabled ? q : "");
  const shelf = useLibrary(enabled && lib && id.k === "none", q, f);
  const list = lib ? shelf.voices : mine?.filter((v) => voiceFits(v, f) && voiceMatches(v, q)) ?? null;
  // Còn giọng đã đọc từ trước thì cứ hiện, chỉ báo lỗi khi không có gì để hiện.
  const err = lib ? shelf.err : mine && !mine.length ? voicesError() : "";
  const again = lib ? shelf.again : () => void reloadVoices();
  return { mode, q, setQ, f, setF, id, list, mine, shelf, err, again };
}
export type VoiceFind = ReturnType<typeof useVoiceFind>;
