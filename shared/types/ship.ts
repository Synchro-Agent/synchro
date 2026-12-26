// Dữ liệu qua lại của "Đưa lên web" (app/api/codeship/route.ts ↔ ui/codespace/ship/).
import type { Hit } from "../shipprep";

export type ShipSite = {
  id: string; path: string; title: string; visibility: "link" | "org" | "private"; at: number; opens: number;
  /** Lựa chọn đã đưa lên lần trước ("d:dist", "p:demo.html", "t:html"). */
  source: string; blocked: boolean;
};
export type ShipCheck = {
  hash: string; id: string; choice: string; title: string; pages: number; files: number; bytes: number; hits: Hit[];
  outside: string[]; left: string[]; list: string[]; preview: string;
};
export type ShipBuildState = {
  state: "none" | "run" | "ok" | "fail" | "stop" | "slow"; log: string; step: string; ms: number;
};
