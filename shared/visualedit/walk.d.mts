export type SeenPage = { path: string; at: number; size: number };
export type Walker = {
  sources(o?: { page?: string; needles?: string[] }): { files: { path: string; text: string }[]; more: boolean };
  pages(): { pages: SeenPage[]; dev: { dir: string; cmd: string }[] };
  stamp(page: string): { stamp: string };
  first(list: string[]): { path: string; size: number } | null;
};
export function walker(fs: typeof import("node:fs"), path: typeof import("node:path"), root: string): Walker;
