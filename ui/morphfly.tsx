"use client";
// Một lần biến hình giữa hai icon cùng dáng, bằng morphicons (MIT). Tách khỏi ui/morph.tsx vì thư viện nặng chừng 20 KB
// gzip: ui/morph.tsx tải tệp này lúc trang rảnh, chưa về thì icon vẫn đổi theo kiểu mềm.
import { useLayoutEffect, useRef } from "react";
import { MorphIcon, type MorphHandle } from "morphicons/react";
import { svgToIcon } from "morphicons/adapters";
import { type Glyph, useIconSet } from "./iconset";
import { iconVars } from "./phicon";
import { PH } from "./phosphor-data";

type Data = ReturnType<typeof svgToIcon>;
const SPRING = { stiffness: 240, damping: 31 }; // ζ ≈ 1: tắt dần, không vọt quá; lặng sau ~0,55 giây
// Khóa là chính mảng nét: hai bộ icon có thể vẽ khác nhau dưới cùng một tên.
const cache = new WeakMap<Glyph, Data>();
const NONE: Glyph = [];
const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
/** Icon ở dạng dữ liệu của morphicons, đọc một lần. */
function iconData(els: Glyph): Data {
  let d = cache.get(els);
  if (!d) {
    const body = els.map(([tag, attrs]) =>
      `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(" ")} />`).join("");
    d = svgToIcon(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor">${body}</svg>`);
    cache.set(els, d);
  }
  return d;
}

/** from → to (tên Phosphor): gắn với from rồi morphTo(to) ngay sau khi vẽ. */
export function Flight({ from, to, size }: { from: string; to: string; size: number }) {
  const set = useIconSet();
  const glyph = (ph: string): Glyph => set?.glyphs[ph] ?? (PH[ph] as Glyph | undefined) ?? NONE;
  const ref = useRef<MorphHandle>(null);
  const end = glyph(to);
  useLayoutEffect(() => { ref.current?.morphTo(iconData(end), SPRING); }, [end]);
  return (
    <MorphIcon ref={ref} icon={iconData(glyph(from))} size={size} reducedMotion="user" className="ph mph"
      style={iconVars(size)} />
  );
}
