"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Ảnh biểu tượng model của chủ nhà: chủ nhà gốc vẽ <img data-testid="model-selector-icon"> màu ở nút chọn model và ở
// mỗi hàng của bảng chọn (14px, một ảnh cho nền sáng và một cho nền tối khi hai bản khác nhau). Từ v2.38 Prism không vẽ
// biểu tượng hãng nữa mà giữ thứ tự [biểu tượng, huy hiệu, nhãn, mũi tên] quanh đúng ảnh đó, nên Levitate (chủ nhà)
// phải tự có ảnh này. Nét vẽ là logo hãng sẵn có của Synchro (ui/brands.tsx); logo một màu đổi màu theo sáng / tối như
// ảnh lightUri / darkUri của chủ nhà gốc.
import { useEffect, useState } from "react";
import { CLAUDE, DEEPSEEK, ELEVENLABS, GEM, GROK, OPENAI } from "../brands";
import { modelLogo, type ProviderHint } from "../../shared/vendorlogo";

// Màu chữ chính của chủ nhà gốc ở nền sáng / tối, cho các logo một màu.
const INK = { light: "#1f1f1f", dark: "#e3e3e3" } as const;
const svg = (body: string) => "data:image/svg+xml;utf8," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`);
const one = (d: string, fill: string, odd = false) =>
  svg(`<path fill="${fill}"${odd ? ' fill-rule="evenodd"' : ""} d="${d}"/>`);
// Bốn lớp màu của logo Gemini như ui/brands.tsx (dải màu đặt id cố định: mỗi ảnh là một tài liệu riêng).
const GEMINI = svg(`<path d="${GEM}" fill="#3186FF"/><path d="${GEM}" fill="url(#a)"/>`
  + `<path d="${GEM}" fill="url(#b)"/><path d="${GEM}" fill="url(#c)"/><defs>`
  + `<linearGradient gradientUnits="userSpaceOnUse" id="a" x1="7" x2="11" y1="15.5" y2="12">`
  + `<stop stop-color="#08B962"/>`
  + `<stop offset="1" stop-color="#08B962" stop-opacity="0"/></linearGradient>`
  + `<linearGradient gradientUnits="userSpaceOnUse" id="b" x1="8" x2="11.5" y1="5.5" y2="11">`
  + `<stop stop-color="#F94543"/>`
  + `<stop offset="1" stop-color="#F94543" stop-opacity="0"/></linearGradient>`
  + `<linearGradient gradientUnits="userSpaceOnUse" id="c" x1="3.5" x2="17.5" y1="13.5" y2="12">`
  + `<stop stop-color="#FABC12"/><stop offset=".46" stop-color="#FABC12" stop-opacity="0"/></linearGradient></defs>`);

type Uris = { light: string; dark: string };
const same = (u: string): Uris => ({ light: u, dark: u });
const ink = (d: string, odd = false): Uris => ({ light: one(d, INK.light, odd), dark: one(d, INK.dark, odd) });
const ICONS: Record<string, Uris> = {
  anthropic: same(one(CLAUDE, "#D97757")), google: same(GEMINI), deepseek: same(one(DEEPSEEK, "#4D6BFE")),
  openai: ink(OPENAI, true), xai: ink(GROK, true), elevenlabs: ink(ELEVENLABS),
};

/** Ảnh biểu tượng của một model (khóa "sub-claude/…", "openai/gpt-…"); null khi hãng không có logo màu: chủ nhà gốc
 *  khi đó chỉ chừa ô trống cùng cỡ để nhãn các hàng thẳng cột. */
export function modelIcon(key: string, p?: ProviderHint | null, name?: string): Uris | null {
  const pick = modelLogo(key, p, name);
  return "id" in pick && Object.hasOwn(ICONS, pick.id) ? ICONS[pick.id] : null;
}

/** Chủ nhà đang tối? Theo data-theme mà hosttheme.ts ghi lên <html>. */
export function useHostDark() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(document.documentElement.dataset.theme === "dark");
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, []);
  return dark;
}
