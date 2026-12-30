// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Dự án của người dùng trong Levitate. Cùng dự án với khung chat và luôn sửa trên bản ở máy chủ: đọc bản mới nhất, sửa
// đúng mục cần sửa rồi ghi lại, nên trang chat đang mở ở thẻ khác nhận bản mới về mà không mất phần nó vừa thêm.
import { create } from "zustand";
import { serialProject } from "../../chatsynccore";
import type { Project } from "../../store";
import { json } from "../../wsclient";

/** Dự án của một phiên: đủ để hiện tên khi chưa tải danh sách. */
export type ProjRef = { id: number; name: string };
/** Dự án ghi trong phiên đã lưu (hay bản nháp); thứ gì khác thì coi như không có. */
export const asProj = (v: unknown): ProjRef | null => {
  const p = v as Partial<ProjRef> | null | undefined;
  return typeof p?.id === "number" && typeof p.name === "string" ? { id: p.id, name: p.name } : null;
};
type Store = { list: Project[] | null; failed: boolean };
export const useProjects = create<Store>(() => ({ list: null, failed: false }));
type Row = { id: string; data: string | null; deleted?: number };
const put = (body: { items: unknown[] }) => fetch("/api/chats", { method: "PUT",
  headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  .then((r) => json<{ results: { ok: boolean }[] }>(r))
  .then((r) => { if (!r.results.every((x) => x.ok)) throw new Error("Dự án vừa được sửa ở nơi khác. Hãy thử lại."); });

/** Danh sách nhẹ (không kèm chữ trong tệp dự án). */
export async function loadProjects() {
  try {
    const { projects } = await json<{ projects: Project[] }>(
      await fetch("/api/chats?view=projects", { cache: "no-store" }));
    useProjects.setState({ list: projects, failed: false });
  } catch (e) {
    console.warn("[code-space] danh sách dự án:", e);
    useProjects.setState({ failed: true });
  }
}
/** Một dự án đủ nội dung; null khi đã bị xóa. */
export async function readProject(id: number): Promise<Project | null> {
  const { items } = await json<{ items: Row[] }>(await fetch(`/api/chats?keys=project:${id}`, { cache: "no-store" }));
  return items[0]?.data && !items[0].deleted ? JSON.parse(items[0].data) as Project : null;
}
const keep = (p: Project) => useProjects.setState((s) => ({ list: [
  { ...p, ctx: p.ctx?.map(({ text: _t, chunks: _c, ...x }) => x) }, ...(s.list ?? []).filter((x) => x.id !== p.id)] }));

export async function createProject(name: string, desc: string): Promise<ProjRef> {
  const id = Date.now(), p: Project = { id, name, desc, upd: id, pinned: true };
  await put({ items: [{ kind: "project", id: String(id), upd: id, data: serialProject(p) }] });
  keep(p);
  return { id, name };
}
// Hai lần sửa liền nhau của cùng dự án (thêm hai tệp) phải nối đuôi, không cùng đọc một bản cũ.
let last: Promise<unknown> = Promise.resolve();
/** Sửa một dự án, trả về bản sau khi sửa. */
export function patchProject(id: number, f: Partial<Project>): Promise<Project> {
  const run = last.then(async () => {
    const cur = await readProject(id);
    if (!cur) throw new Error("Dự án này đã bị xóa.");
    const next: Project = { ...cur, ...f, upd: Math.max(Date.now(), (cur.upd ?? 0) + 1) };
    await put({ items: [{ kind: "project", id: String(id), upd: next.upd, data: serialProject(next) }] });
    keep(next);
    return next;
  });
  last = run.catch(() => { /* nơi gọi đã báo lỗi; lần sửa sau vẫn chạy */ });
  return run;
}
export async function deleteProjects(ids: number[]) {
  await put({ items: ids.map((id) => ({ kind: "project", id: String(id), upd: Date.now(), deleted: true })) });
  useProjects.setState((s) => ({ list: s.list?.filter((p) => !ids.includes(p.id)) ?? null }));
}
