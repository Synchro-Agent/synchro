"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Mở hộp thoại Đưa lên web và Chia sẻ phiên từ bất cứ đâu trong Levitate (thanh xem trước, dòng tóm tắt lượt, bảng
// lệnh), và trạng thái trang của từng phiên. Nhẹ để nạp cùng trang; hộp thoại tải khi mở lần đầu.
import { useEffect } from "react";
import { create } from "zustand";
import type { ShipBuildState, ShipCheck, ShipSite } from "../../../shared/types/ship";
import type { ShipPlan } from "../../../shared/shippack";
import { json } from "../../wsclient";
import { finish, postJson } from "./shareapi";

/** path: tệp đang xem, đứng đầu danh sách. block: trang nằm trong câu trả lời, chưa ghi thành tệp. */
export type ShipAsk = { path?: string; block?: { lang: string; text: string } };
/** node: chia sẻ tới hết câu trả lời này; trống là cả nhánh đang xem. */
export type ShareAsk = { node?: number };
type Store = { ship: ShipAsk | null; share: ShareAsk | null; sites: Record<number, ShipSite | null> };
export const useShipStore = create<Store>(() => ({ ship: null, share: null, sites: {} }));

export const openShip = (a: ShipAsk = {}) => useShipStore.setState({ ship: a, share: null });
export const openShare = (a: ShareAsk = {}) => useShipStore.setState({ share: a, ship: null });
export const closeShip = () => useShipStore.setState({ ship: null, share: null });

const post = async <T,>(body: Record<string, unknown>): Promise<T> => json<T>(await postJson("/api/codeship", body));
export const setSite = (sid: number, site: ShipSite | null) =>
  useShipStore.setState((s) => ({ sites: { ...s.sites, [sid]: site } }));
const keep = async (sid: number, p: Promise<{ site: ShipSite | null }>) => {
  const { site } = await p;
  setSite(sid, site);
  return site;
};
export const shipApi = {
  status: (sid: number) => keep(sid, post({ op: "status", sid })),
  plan: async (sid: number, path?: string) => {
    const r = await post<{ plan: ShipPlan; site: ShipSite | null }>({ op: "plan", sid, path });
    setSite(sid, r.site);
    return r.plan;
  },
  /** Thư mục trên máy Mac: app hỏi người dùng rồi mới gửi tệp, nên có thể phải chờ. */
  check: async (sid: number, x: { choice?: string; lang?: string; text?: string }, signal: AbortSignal) =>
    finish("/api/codeship", sid, await post<ShipCheck | { job: string }>({ op: "check", sid, ...x }), signal),
  publish: (sid: number, x: { choice: string; hash: string; title: string; visibility: string; ticks: string[] }) =>
    keep(sid, post({ op: "publish", sid, ...x })),
  visibility: (sid: number, visibility: string) => keep(sid, post({ op: "visibility", sid, visibility })),
  detach: (sid: number) => post<{ ok: boolean }>({ op: "detach", sid }),
  down: async (sid: number) => { await post({ op: "down", sid }); setSite(sid, null); },
  stale: (sid: number) => post<{ stale: boolean }>({ op: "stale", sid }).then((r) => r.stale),
  build: (sid: number) => post<ShipBuildState>({ op: "build", sid }),
  buildLog: (sid: number, stop = false) => post<ShipBuildState>({ op: stop ? "buildstop" : "buildlog", sid }),
};
/** Trang đã đưa lên web của phiên; undefined khi chưa biết. Hỏi máy chủ một lần mỗi phiên. */
export function useSite(sid: number | null): ShipSite | null | undefined {
  const site = useShipStore((s) => (sid ? s.sites[sid] : null));
  useEffect(() => {
    if (!sid || useShipStore.getState().sites[sid] !== undefined) return;
    shipApi.status(sid).catch((e: unknown) => console.warn("[ship] trạng thái trang", e));
  }, [sid]);
  return site;
}

/** Tệp của giao diện web: lượt đổi những tệp này thì có thứ để đưa lên. */
const WEB = /\.(?:html?|svg|css|scss|jsx|tsx|vue|svelte|astro)$/i;
export const canPublish = (paths: string[]) => paths.some((p) => WEB.test(p));
export const pageOf = (paths: string[]) => paths.find((p) => /\.html?$/i.test(p));
export const siteUrl = (s: ShipSite) => location.origin + s.path;
