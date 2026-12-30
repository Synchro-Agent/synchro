// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Thao tác với tệp trong thư mục của phiên: đưa tệp lên (chọn hay kéo thả, cả thư mục), tải về, đường dẫn.
import { tf, tr } from "../../i18n";
import { json, wsOp } from "../../wsclient";
import { readEntry } from "../attach";

export type Ent = { name: string; path: string; dir: boolean; size: number };
export type Up = { name: string; file: File };
export const ROOT = ".";
export const joinPath = (dir: string, name: string) => (dir === ROOT ? name : `${dir}/${name}`);
export const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ROOT);
const UP_MAX = 100 * 1048576;

/** Tên người dùng gõ cho tệp, thư mục: vì sao chưa dùng được, null là dùng được. */
export function nameFault(v: string): string | null {
  if (!v) return tr("Chưa có tên");
  if (v.split("/").some((x) => !x || x === "." || x === "..")) return tr("Tên không hợp lệ");
  return v.length > 300 ? tr("Tên quá dài") : null;
}

export async function download(sid: number, path: string) {
  // Hỏi trước bằng một yêu cầu riêng thì tệp vừa bị xóa báo ngay trong trang, không thành trang lỗi của trình duyệt.
  await wsOp("read", sid, { path });
  const a = document.createElement("a");
  a.href = `/api/ws/file?sid=${sid}&path=${encodeURIComponent(path)}`;
  a.download = path.split("/").pop() ?? path;
  document.body.append(a);
  a.click();
  a.remove();
}

/** Những gì được thả vào khung, thư mục thì gồm cả tệp bên trong. Phải gọi ngay trong sự kiện thả: đợi một nhịp là
 *  trình duyệt đã dọn dữ liệu. */
export async function dropped(d: DataTransfer): Promise<Up[]> {
  const ents = [...d.items].map((i) => i.webkitGetAsEntry?.()).filter((x): x is FileSystemEntry => !!x);
  if (!ents.length) return [...d.files].map((file) => ({ name: file.name, file }));
  const out: { path: string; file: File }[] = [];
  for (const e of ents) await readEntry(e, "", out);
  return out.map((x) => ({ name: x.path, file: x.file }));
}

/** Đưa lần lượt từng tệp lên; tệp nào hỏng thì kể tên, các tệp còn lại vẫn đi tiếp. Trả về đường dẫn đã có. */
export async function upload(sid: number, dir: string, list: Up[], on: (n: number) => void) {
  const done: string[] = [], bad: string[] = [];
  let why = "";
  for (const [i, u] of list.entries()) {
    on(i + 1);
    try {
      if (u.file.size > UP_MAX) throw new Error(tr("Tệp quá lớn (tối đa 100 MB)."));
      const q = new URLSearchParams({ sid: String(sid), dir, name: u.name });
      const r = await fetch(`/api/ws/file?${q}`, { method: "POST", body: u.file });
      done.push((await json<{ path: string }>(r)).path);
    } catch (e) {
      console.warn("[code-space] không đưa được tệp lên", e);
      bad.push(u.name); why = (e as Error).message;
    }
  }
  const note = !bad.length ? tf("Đã đưa lên {n} tệp", { n: done.length })
    : tf("Chưa đưa lên được {names}: {why}", { why: tr(why),
      names: bad.slice(0, 3).join(", ") + (bad.length > 3 ? ` +${bad.length - 3}` : "") });
  return { done, note };
}
