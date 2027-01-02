// Kiểu của shared/shipwalk.cjs (mã chạy nơi dự án nằm: workspace trên đám mây, máy Mac).
export type WalkFile = { p: string; s: number; m: number };
export type ShipProject = {
  dir: string; name: string; build: string; deps: string[]; lock: string; modules: boolean;
  config: Record<string, string>; srcAt: number; router: { p: string; line: number; what: string }[];
};
export type ShipOut = { dir: string; base: string; at: number; files: number; bytes: number; more: boolean };
export type ShipLook = {
  files: number; more: boolean; projects: ShipProject[]; outs: ShipOut[]; pages: WalkFile[];
  sign: { p: string; text: string }[]; env: string[];
};
export type HashFile = { p: string; s: number; h: string };
export type ShipChunk = { p: string; o: number; n: number };
export const OUT: string[];
export function look(root: string): ShipLook;
export function walk(root: string, dir: string, all: boolean): { files: WalkFile[]; more: boolean };
export function hash(root: string, rels: string[]): HashFile[];
export function chunks(root: string, items: ShipChunk[]): (string | null)[];
export function inside(root: string, rel: string): string;
