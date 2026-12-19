// Hợp đồng giữa bộ điều nhịp (boot.ts) và từng phông WebGL (silk.ts, horizon.ts, glyph.ts).
import type { Ev, Geo } from "./page";
import type { Prog } from "./gl";

export type Box = { x: number; y: number; w: number; h: number };
// Nhịp vẽ: burst (vừa gửi / xong / lỗi), stream (đang trả lời), typing, idle, rest (lâu không thao tác),
// still (giảm chuyển động: một khung hình tĩnh), off (không ai nhìn, dưới lớp che, thanh bên đang trượt).
export type State = "burst" | "stream" | "typing" | "idle" | "rest" | "still" | "off";

export type Frame = { E: Ev; G: Geo; now: number; t: number; stream: number; plateT: number | null };

export type Variant = {
  /** Cần bản tĩnh dưới tấm thanh bên (phông phủ cả cửa sổ). */
  plate: boolean;
  /** Mép trái mờ dần của lớp sống, px CSS. */
  feather?: number;
  /** Số px bộ đệm trên mỗi px CSS. */
  scale(dpr: number): number;
  maxPx?: [number, number];
  fps: Record<Exclude<State, "still" | "off">, number>;
  box(G: Geo): Box;
  calmK(G: Geo): number;
  flow(S: Frame): number;
  /** Trả hộp mới khi phông cần đổi chỗ vẽ (chân trời dời theo trang). */
  beforeDraw?(S: Frame, dt: number): Box | null;
  /** false khi hình còn đang dời sau một lần đổi trang: bản tĩnh dưới thanh bên đợi hình đứng yên rồi mới chụp. */
  settled?(): boolean;
  render(S: Frame, common: (p: Prog) => void, box: Box): void;
  dispose(): void;
};

export type VariantModule = { create(gl: WebGL2RenderingContext): Promise<Variant> };
