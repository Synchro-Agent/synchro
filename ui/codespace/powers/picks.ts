// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phần thuần của việc chọn connector, kỹ năng, ghi chú Brain và dự án cho một tin: kiểu, tìm không dấu, phần gửi lên
// máy chủ (server/agentpowers.ts nhận đúng các trường này) và lời dặn cho lượt không có workspace.
import { fold } from "../../listbox";

/** id: mã gửi đi của kỹ năng (tên, hay lib-… cho cả thư viện); connector và ghi chú gửi bằng tên. */
export type Pick = { k: "conn" | "skill" | "note"; id: string; label: string };
export const PICK_MAX = 8;
export const samePick = (a: Pick, b: Pick) => a.k === b.k && a.id === b.id;
export const togglePick = (list: Pick[], p: Pick): Pick[] => (list.some((x) => samePick(x, p))
  ? list.filter((x) => !samePick(x, p)) : [...list, p].slice(-PICK_MAX));

export function pickBody(list?: Pick[]) {
  if (!list?.length) return undefined;
  const of = (k: Pick["k"], f: (p: Pick) => string) => list.filter((p) => p.k === k).map(f);
  return { connectors: of("conn", (p) => p.label), skills: of("skill", (p) => p.id),
    notes: of("note", (p) => p.label) };
}
/** Lượt không có workspace đi qua đường chat: kỹ năng có trường riêng, còn connector và ghi chú thì dặn bằng lời. */
export function pickSys(list?: Pick[]): string {
  const b = pickBody(list);
  if (!b) return "";
  return [b.connectors.length && `Connector người dùng chọn cho tin này: ${b.connectors.join(", ")}. Dùng công cụ của `
    + "nó.",
    b.notes.length && `Ghi chú Brain người dùng chọn: ${b.notes.map((t) => `"${t}"`).join(", ")}. `
      + "Đọc bằng brain_read trước khi trả lời."].filter(Boolean).join("\n");
}

type Row = { label: string; desc?: string };
/** Hàng khớp mọi từ đã gõ (không cần dấu); khớp ngay đầu tên đứng trước. byName: không tìm trong mô tả. */
export function matchRows<T extends Row>(rows: T[], q: string, max: number, byName = false): T[] {
  const words = fold(q).split(/[\s_]+/).filter(Boolean);
  if (!words.length) return rows.slice(0, max);
  const hit = rows.flatMap((r) => {
    const name = fold(r.label), all = byName ? name : `${name} ${fold(r.desc ?? "")}`;
    if (!words.every((w) => all.includes(w))) return [];
    return [{ r, at: name.startsWith(words[0]) ? 0 : words.every((w) => name.includes(w)) ? 1 : 2 }];
  });
  return hit.sort((a, b) => a.at - b.at).slice(0, max).map((x) => x.r);
}
