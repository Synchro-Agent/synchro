// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Mục của Synchro đang mở trong Levitate và địa chỉ của nó (/code#p=brain). Mở là thêm một bước vào lịch sử của trình
// duyệt nên nút Lùi về đúng phiên; đóng bằng Esc hay nút × thì ghi lại địa chỉ của phiên (space.tsx).
import { create } from "zustand";

export const PLACES = ["connectors", "skills", "brain", "projects", "artifacts"] as const;
export type PlaceKey = (typeof PLACES)[number];
const HASH = /^#p=([a-z]+)(?:\/(\d+))?$/;
/** id: dự án đang xem. */
export type Place = { k: PlaceKey; id?: number };
export function placeOf(hash: string): Place | null {
  const m = HASH.exec(hash), k = PLACES.find((x) => x === m?.[1]);
  return k ? { k, ...(m![2] ? { id: Number(m![2]) } : {}) } : null;
}
export const placeHash = (p: Place) => `#p=${p.k}${p.id ? `/${p.id}` : ""}`;
export const usePlace = create<{ at: Place | null }>(() => ({
  at: typeof location === "undefined" ? null : placeOf(location.hash) }));
export function openPlace(k: PlaceKey, id?: number) {
  const p: Place = { k, ...(id ? { id } : {}) }, cur = usePlace.getState().at;
  if (!cur || cur.k !== k || cur.id !== p.id) history.pushState(null, "", placeHash(p));
  usePlace.setState({ at: p });
}
export const setPlace = (at: Place | null) => usePlace.setState({ at });
