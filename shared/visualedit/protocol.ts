// Lời nhắn giữa trang đang xem và khung chỉnh. Trang có thể gửi bất cứ thứ gì, nên mọi lời nhắn đi vào đều được dựng
// lại từng trường, cắt độ dài và bỏ thứ lạ. Lời nhắn của trang chỉ báo người dùng chỉ vào đâu và gõ gì; việc ghi tệp
// luôn do khung quyết định trong một lần chỉnh đang mở.
import { STYLE_PROPS, type Pick, type PickNode } from "./types";

export type FromPage =
  | { t: "hi" } | { t: "ready"; rev: string; w: number } | { t: "none" }
  | { t: "pick"; pick: Pick }
  | { t: "did"; prop: string; imp: boolean; value: string }
  | { t: "text"; i: number; value: string }
  | { t: "move"; to: number }
  | { t: "key"; k: "undo" | "redo" | "esc" | "del" }
  | { t: "open"; href: string }
  | { t: "at"; x: number; y: number }
  | { t: "shot"; jpeg: string }
  | { t: "err"; m: string };

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v)
  ? v as Record<string, unknown> : {});
const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
const num = (v: unknown, lo = -1e6, hi = 1e6) => (typeof v === "number" && Number.isFinite(v)
  ? Math.max(lo, Math.min(hi, v)) : 0);
const list = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n) : []);
const TAG = /^[a-z][\w:.-]{0,60}$/;
const tag = (v: unknown) => { const t = str(v, 64).toLowerCase(); return TAG.test(t) ? t : ""; };
const cls = (v: unknown) => list(v, 60).map((c) => str(c, 200)).filter((c) => c && !/\s/.test(c));
const map = (v: unknown, keys: readonly string[]) => {
  const o = rec(v), out: Record<string, string> = {};
  for (const k of keys) if (typeof o[k] === "string") out[k] = str(o[k], 400);
  return out;
};

export function parsePick(v: unknown): Pick | null {
  const o = rec(v), name = tag(o.tag);
  if (!name) return null;
  const r = rec(o.rect), a = rec(o.attrs), attrs: Pick["attrs"] = {};
  for (const k of ["src", "alt", "href"] as const) if (typeof a[k] === "string") attrs[k] = str(a[k], 2000);
  const up = list(o.up, 40).map((u): PickNode => {
    const x = rec(u);
    return { tag: tag(x.tag), id: str(x.id, 200), cls: cls(x.cls), nth: num(x.nth, 0), of: num(x.of, 0) };
  });
  return { tag: name, id: str(o.id, 200), cls: cls(o.cls), same: num(o.same, 0), up, attrs,
    at: typeof o.at === "number" && Number.isInteger(o.at) && o.at >= 0 ? o.at : null,
    texts: list(o.texts, 12).map((t) => str(t, 4000)), path: list(o.path, 80).map((n) => num(n, 0)),
    prev: str(o.prev, 200), next: str(o.next, 200), nth: num(o.nth, 0), of: num(o.of, 0),
    css: map(o.css, [...STYLE_PROPS, "display", "background-image"]), inline: map(o.inline, STYLE_PROPS),
    rect: { x: num(r.x), y: num(r.y), w: num(r.w), h: num(r.h) }, html: str(o.html, 1500),
    url: str(o.url, 2000), vw: num(o.vw, 1, 20000), dark: o.dark === true };
}
export function parseMsg(v: unknown): FromPage | null {
  const o = rec(v);
  switch (o.t) {
    case "hi": case "none": return { t: o.t };
    case "ready": return { t: "ready", rev: str(o.rev, 60), w: num(o.w, 0, 20000) };
    case "pick": { const pick = parsePick(o.pick); return pick && { t: "pick", pick }; }
    case "did": return { t: "did", prop: str(o.prop, 40), imp: o.imp === true, value: str(o.value, 400) };
    case "text": return typeof o.value === "string" ? { t: "text", i: num(o.i, 0, 12), value: str(o.value, 4000) }
      : null;
    case "move": return { t: "move", to: Math.round(num(o.to, 0)) };
    case "key": return o.k === "undo" || o.k === "redo" || o.k === "esc" || o.k === "del" ? { t: "key", k: o.k } : null;
    case "open": return { t: "open", href: str(o.href, 2000) };
    case "at": return { t: "at", x: num(o.x), y: num(o.y) };
    case "shot": return { t: "shot", jpeg: typeof o.jpeg === "string" && o.jpeg.length < 6e6
      && /^data:image\/jpeg;base64,[\w+/=]+$/.test(o.jpeg) ? o.jpeg : "" };
    case "err": return { t: "err", m: str(o.m, 400) };
    default: return null;
  }
}
