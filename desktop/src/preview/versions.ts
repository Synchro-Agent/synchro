// Các bản của trang đang xem, chỉ để nhìn: chọn một bản thì chụp trang lúc đó và lúc kế tiếp, đặt cạnh nhau. Trang tĩnh
// dựng lại từ các điểm khôi phục của phiên; trang do máy chủ dev dựng không dựng lại được bản cũ, nên giữ ảnh trước và
// sau mỗi lần chỉnh trong lúc app đang mở.
import type { ShellHooks } from "../contracts";
import type { EditCore } from "./editing";
import type { Page, Pages, Shot } from "./pages";
import type { Sites } from "./site";

export type Version = { id: string; at: number; label: string };
/** null: lúc đó chưa có trang này. */
export type Compared = { before: string | null; after: string | null; w: number; h: number };
type Kept = Version & { chat: string; url: string; before: Shot; after: Shot | null };
const KEEP = 12;
const src = (s: Shot | null) => s && `data:image/jpeg;base64,${s.data}`;

export function registerVersions(h: ShellHooks, core: EditCore, d: { page(p: unknown): Page; sites: Sites;
  pages: Pages }) {
  const kept: Kept[] = [];
  const points = async (p: Page) => {
    const at = d.sites.find(p.url());
    // Điểm khôi phục chỉ có ở thư mục của phiên.
    const list = at ? await core.code.points(p.chat).catch((e: Error) => {
      console.warn("[preview] các bản của trang:", e.message);
      return [];
    }) : [];
    return { at, list };
  };
  h.ipc.handle("preview:versions", ["preview"], async (raw): Promise<Version[]> => {
    const p = d.page(raw), { at, list } = await points(p);
    if (at) return list;
    return kept.filter((k) => k.chat === p.chat && k.url === p.url() && k.after)
      .map(({ id, at: t, label }) => ({ id, at: t, label }));
  });
  h.ipc.handle("preview:compare", ["preview"], async (raw): Promise<Compared> => {
    const p = d.page(raw), id = String((raw as { id?: unknown }).id ?? ""), { at, list } = await points(p);
    if (!at) {
      const k = kept.find((x) => x.id === id && x.chat === p.chat);
      if (!k?.after) throw new Error("Bản này không còn.");
      return { before: src(k.before), after: src(k.after), w: k.before.w, h: k.before.h };
    }
    const i = list.findIndex((x) => x.id === id);
    if (i < 0) throw new Error("Bản này không còn.");
    const see = async (point: string) => {
      if (point && !await core.code.at(p.chat, point, at.path)) return null;
      return d.pages.shoot(d.sites.url(p.chat, at.root, at.path, point), p);
    };
    const before = await see(list[i].id), after = await see(list[i - 1]?.id ?? "");
    const one = before ?? after;
    return { before: src(before), after: src(after), w: one?.w ?? 0, h: one?.h ?? 0 };
  });
  // Bật rồi tắt chỉnh trên trang của máy chủ dev: hai ảnh là một bản.
  h.ipc.handle("preview:snap", ["preview"], async (raw) => {
    const p = d.page(raw), id = String((raw as { id?: unknown }).id ?? "").slice(0, 40);
    if (d.sites.find(p.url()) || !id) return;
    const had = kept.find((k) => k.id === id), shot = await p.shot(82);
    if (had) { had.after = shot; return; }
    kept.unshift({ id, at: Date.now(), label: "Bạn chỉnh trên trang", chat: p.chat, url: p.url(), before: shot,
      after: null });
    kept.length = Math.min(kept.length, KEEP);
  });
}
