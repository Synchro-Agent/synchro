"use client";
// Danh mục ElevenLabs ở trình duyệt: model, định dạng, tùy chọn mới, model thay thế và công cụ mới. Một bản dùng chung
// cho cả mục Speech; màn hình đầu dùng bản dựng sẵn (seed.ts) nên không chờ, máy chủ trả lời thì thay ngay.
import { useEffect, useSyncExternalStore } from "react";
import { getLang } from "../i18n";
import { seedCatalog } from "../../shared/speech/follow/seed";
import type { Catalog, Cost, ModelInfo, MoreFact, MoreTool, Swap, ToolInfo,
  ToolKey } from "../../shared/types/speechfollow";
import { api, usePlan, type Credits } from "./plan";
import type { Item } from "./client";

type State = { cat: Catalog; ready: boolean; failed: boolean };
const START: State = { cat: seedCatalog(), ready: false, failed: false };
let state = START, loading: Promise<void> | null = null, lang = "";
const subs = new Set<() => void>();
const put = (s: State) => { state = s; subs.forEach((f) => f()); };

/** Tải lại danh mục. Lỗi thì giữ bản đang có: trang vẫn dùng được, chỉ failed đổi. */
export function reloadCatalog(): Promise<void> {
  const now = getLang();
  loading ??= api<Catalog>(`catalog?lang=${now}`)
    .then((cat) => { lang = now; put({ cat, ready: true, failed: false }); })
    .catch((e) => { console.warn("[speech] chưa đọc được danh mục:", e); put({ ...state, failed: true }); })
    .finally(() => { loading = null; });
  return loading;
}
const watch = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** ready: máy chủ đã trả lời ít nhất một lần; failed: lần đọc gần nhất hỏng. */
export function useCatalogState(enabled = true): State {
  const s = useSyncExternalStore(watch, () => state, () => START), rev = usePlan(enabled)?.rev, now = getLang();
  useEffect(() => {
    if (enabled && (!s.ready || (rev !== undefined && rev !== s.cat.rev) || lang !== now)) void reloadCatalog();
    // Chỉ hỏi lại khi số bản đổi: danh mục mới về mà vẫn khác số (hai lần đổi liền nhau) thì lần đọc gói sau hỏi tiếp.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, rev, now]);
  return s;
}
export const useCatalog = (enabled = true): Catalog => useCatalogState(enabled).cat;
export const catalogNow = (): Catalog => state.cat;

const NONE: ToolInfo = { models: [], def: null, formats: [], extras: [], limits: {} };
export const toolInfo = (cat: Catalog, tool: ToolKey): ToolInfo => cat.tools[tool] ?? NONE;
/**
 * Model đang có hiệu lực của một lựa chọn đã lưu: còn dùng được thì giữ; đã ngừng thì sang model thay thế, kèm swap để
 * hiện một dòng và ghi lại lựa chọn; trống hoặc lạ thì mặc định.
 */
export function savedModel(cat: Catalog, tool: ToolKey, saved: string | null | undefined): { model: ModelInfo | null;
  swap?: Swap } {
  const t = toolInfo(cat, tool), ok = (id: string | null | undefined) => t.models.find((m) => m.id === id && !m.need);
  const def = ok(t.def) ?? t.models.find((m) => !m.need) ?? null, kept = ok(saved);
  if (!saved || kept) return { model: kept ?? def };
  const heir = cat.replaced[saved], model = ok(heir?.to) ?? def, locked = t.models.find((m) => m.id === saved);
  if (!model || (!heir && !locked)) return { model };
  return { model, swap: { kind: "model", from: locked?.name ?? saved, to: model.name, toId: model.id,
    why: locked ? "plan" : "gone" } };
}
/** Tùy chọn mới của công cụ hợp với model đang chọn. Giá trị của tùy chọn bị ẩn vẫn giữ, chỉ không gửi. */
export const extrasFor = (t: ToolInfo, model: string | null | undefined) =>
  t.extras.filter((c) => !c.models?.length || (!!model && c.models.includes(model)));
/** Chỉ những giá trị người dùng đã đổi khỏi mặc định: lời gọi không đổi gì thì giống hệt trước. */
export function extraValues(t: ToolInfo, model: string | null | undefined, values: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const c of extrasFor(t, model)) {
    const v = values[c.name];
    if (v !== undefined && v !== "" && v !== c.def && !(c.kind === "toggle" && !v
      && c.def === undefined)) out[c.name] = v;
  }
  return out;
}
/** Credit ước tính cho một lượng (ký tự, giây, phút hoặc lần tùy cost.per); null khi chưa rõ giá. */
export const creditsFor = (cost: Cost | null | undefined, amount: { chars?: number; sec?: number }): number | null => {
  if (!cost) return null;
  const n = cost.per === "char" ? amount.chars : cost.per === "sec" ? amount.sec : cost.per === "min"
    ? (amount.sec ?? 0) / 60 : 1;
  return n ? Math.max(1, Math.round(n * cost.credits)) : 0;
};

// ---- công cụ mới dựng từ mô tả API ----
export type MoreAnswer = { item?: Item; facts?: MoreFact[]; credits?: Credits };
/** Mã của một lần bấm: gửi lại cùng mã thì nhận lại kết quả đầu, không trả tiền hai lần. */
export const newRun = () => crypto.randomUUID();
export function runMore(tool: MoreTool, values: Record<string, unknown>, files: Record<string, File>, run: string) {
  const fd = new FormData();
  fd.set("tool", tool.id); fd.set("ver", tool.ver); fd.set("run", run); fd.set("values", JSON.stringify(values));
  for (const [k, f] of Object.entries(files)) fd.set(`f:${k}`, f, f.name);
  return api<MoreAnswer>("more/run", { method: "POST", body: fd });
}
export const moreJob = (item: string) => api<{ item: Item }>(`more/job?id=${encodeURIComponent(item)}`);
