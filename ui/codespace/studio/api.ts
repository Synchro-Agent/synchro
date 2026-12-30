// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Máy chủ của khung Xem trước: danh sách trang, mã xem có hạn, đọc và ghi tệp của phiên cho phần chỉnh tay, và các bản
// cũ để xem lại.
import type { Project, Pick } from "../../../shared/visualedit/types";
import type { Store } from "../../../shared/visualedit/engine";
import { json, WsError, wsOp, type FileNow } from "../../wsclient";

export type Page = { path: string; at: number; size: number };
export type Dev = { dir: string; cmd: string };
export type At = { side: "before" | "after" } & ({ node: number } | { edit: string });
export type Edited = { id: string; n: number; page: string; paths: string[] };

const site = async <T,>(sid: number, op: string, b: Record<string, unknown> = {}): Promise<T> =>
  json<T>(await fetch("/api/ws/site", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, sid, ...b }) }));

const bases = new Map<string, { base: Promise<string>; at: number }>();
export const siteApi = {
  /** Gốc địa chỉ để xem trang; mã trong đó sống 6 giờ nên xin lại sau 5 giờ. */
  base: (sid: number, at?: At): Promise<string> => {
    const k = `${sid}|${JSON.stringify(at ?? null)}`, had = bases.get(k);
    if (had && Date.now() - had.at < 5 * 3_600_000) return had.base;
    const base = site<{ base: string }>(sid, "base", { at }).then((r) => r.base);
    bases.set(k, { base, at: Date.now() });
    base.catch(() => bases.delete(k));
    return base;
  },
  pages: (sid: number) => site<{ pages: Page[]; dev: Dev[] }>(sid, "pages"),
  ports: (sid: number) => site<{ ports: number[] }>(sid, "ports").then((r) => r.ports),
  stamp: (sid: number, page: string) => site<{ stamp: string }>(sid, "stamp", { page }).then((r) => r.stamp),
  edits: (sid: number) => site<{ edits: Edited[]; shots: string[] }>(sid, "edits"),
  shot: (sid: number, id: string, side: "before" | "after", jpeg: string) =>
    site(sid, "shot", { id, side, jpeg: jpeg.slice(jpeg.indexOf(",") + 1) }),
  shots: (sid: number, id: string) => site<{ before: string; after: string }>(sid, "shots", { id }),
  turns: (sid: number) => wsOp<{ turns: number[] }>("snap.turns", sid).then((r) => r.turns),
  upload: async (sid: number, dir: string, f: File | Blob, name: string) => json<{ path: string }>(await fetch(
    `/api/ws/file?${new URLSearchParams({ sid: String(sid), dir: dir || ".", name })}`, { method: "POST", body: f }))
    .then((r) => r.path),
};
export const pathUrl = (base: string, path: string) => base + path.split("/").map(encodeURIComponent).join("/");

/** Một lần chỉnh: giữ bản trước và sau của từng tệp đã đụng tới, gửi lên máy chủ sau mỗi đợt ghi. */
export class EditLog {
  readonly id = String(Date.now());
  private files: Record<string, { before: string; after: string }> = {};
  private n = 0;
  private t = 0;
  constructor(private sid: number, private page: () => string, private saved: () => void) {}
  wrote(path: string, before: string, after: string) {
    this.files[path] = { before: this.files[path]?.before ?? before, after };
    this.n++;
    clearTimeout(this.t);
    this.t = window.setTimeout(() => this.flush(), 1200);
  }
  flush() {
    clearTimeout(this.t);
    if (!this.n) return;
    site(this.sid, "keep", { id: this.id, n: this.n, page: this.page(), files: this.files })
      .then(this.saved, (e: unknown) => console.warn("[studio] chưa giữ được bản trước khi chỉnh", e));
  }
}

/** Tệp của phiên cho phần ghi (shared/visualedit/engine.ts). page rỗng: trang do máy chủ thử dựng. */
export function cloudStore(sid: number, page: () => string, log: EditLog): Store {
  const seen = new Map<string, string>();
  return {
    async load(p: Pick | null): Promise<Project> {
      const at = page(), needles = p ? [...p.texts, ...p.cls, ...Object.values(p.attrs)] : [];
      const r = await site<{ files: { path: string; text: string }[]; more: boolean }>(sid, "sources",
        { page: at, needles });
      return { files: r.files, more: r.more, ...(at ? { page: at } : {}) };
    },
    async read(path) {
      const f = await wsOp<FileNow>("read", sid, { path });
      if (f.gone || f.truncated || f.content === undefined) return null;
      seen.set(path, f.content);
      return { text: f.content, hash: f.hash };
    },
    async write(path, text, base) {
      try {
        const r = await wsOp<{ hash: string }>("write", sid, { path, content: text, base });
        log.wrote(path, seen.get(path) ?? "", text);
        return { hash: r.hash };
      } catch (e) {
        if (e instanceof WsError && e.extra.conflict) return "moved";
        throw e;
      }
    },
  };
}
