// Vẽ một icon Phosphor tĩnh (tên Phosphor) từ ui/phosphor-data.ts: hình tô gốc trên lưới 256 + viền thêm để nét dày bằng 1,1 lần thân chữ
// đứng cạnh, ở mọi cỡ icon. Dùng chung cho ui/icons.tsx (icon tĩnh) và ui/morph.tsx (lúc đứng yên trước / sau khi biến hình).
import React from "react";
import { PH } from "./phosphor-data";
import { useIconSet } from "./iconset";

/** Bề dày nét so với cỡ chữ đứng cạnh (em); --icon-line trong app/_shell/globals.css dùng cùng số. */
const LINE_EM = 0.093;

/** Viền thêm (đơn vị trên lưới 256) cho icon vẽ ở cỡ size px cạnh chữ cỡ text px. Nét gốc của Phosphor Regular là 16. Trong app, CSS tính
 *  lại theo cỡ chữ thật; số này dùng khi không có CSS đó. */
export const iconStroke = (size: number, text = 14) =>
  +Math.min(13, Math.max(0, (LINE_EM * text * 256) / size - 16)).toFixed(2);

/** --ic: cỡ vẽ của icon, để CSS tính viền thêm (svg.ph, svg.mph). */
export const iconVars = (size: number) => ({ "--ic": size }) as React.CSSProperties;

type P = { size?: number; svgRef?: React.Ref<SVGSVGElement> };

/** Khung svg của icon trên lưới 256: mọi icon Phosphor của app, kể cả hình khai báo riêng, vẽ qua đây để cùng độ dày.
 *  Không gian có bộ icon riêng (ui/iconset.ts) thì lấy nét của bộ đó và ghi tên hình ở data-ph. */
export function PhSvg({ size = 18, svgRef, ph, children }: P & { ph?: string; children: React.ReactNode }) {
  const set = useIconSet();
  return (
    <svg ref={svgRef} width={size} height={size} viewBox="0 0 256 256" fill="currentColor" stroke="currentColor"
      strokeWidth={set?.stroke ?? iconStroke(size)} strokeLinejoin="round" aria-hidden className="ph"
      style={iconVars(size)} data-ph={set ? ph : undefined}>
      {children}
    </svg>
  );
}

export function PhIcon({ ph, ...p }: P & { ph: string }) {
  const els = useIconSet()?.glyphs[ph] ?? PH[ph] ?? [];
  return (
    <PhSvg {...p} ph={ph}>
      {els.map(([tag, attrs], i) => React.createElement(tag, { key: i, ...attrs }))}
    </PhSvg>
  );
}
