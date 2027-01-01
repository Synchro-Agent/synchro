// Một lời gọi công cụ ElevenLabs với những gì người dùng đã chọn: model, định dạng, tùy chọn, giọng. Thứ nào hãng từ
// chối thì chỉ thứ đó bị đổi và lời gọi gửi lại, không ai gặp ngõ cụt; mỗi thứ đã đổi thành một dòng cho người dùng.
// Yêu cầu bị từ chối không tốn credit, nên cả chuỗi chỉ trả tiền một lần: người gọi tính tiền sau khi có kết quả.
import "server-only";
import type { UserRow } from "./authstore";
import { SpeechErr, lock, plan, type Feat, type Odd } from "./speechapi";
import { catalog, inQuery, refusal, refuse, useModel } from "./speechfollow";
import { replaceVoice, voiceFor, type Hint } from "./speechvoices";
import { valueBad, type Json, type Values } from "../shared/speech/follow/form";
import { BASE_FORMAT, parseFormat } from "../shared/speech/follow/tools";
import type { Control, ModelInfo, Swap, ToolKey } from "../shared/types/speechfollow";

export type Asked = { model?: unknown; format?: unknown; extra?: unknown;
  /** Mã giọng của lời gọi; "" là để Synchro chọn. */
  voices?: string[]; hint?: Hint; feat?: Feat };
export type Picked = { model: ModelInfo | null; format: string;
  /** Tùy chọn người dùng đã đổi khỏi mặc định, đã kiểm: thân yêu cầu và địa chỉ. */
  extra: Values; query: Values;
  /** Giọng thật sự dùng cho một mã đã chọn. */
  voice: (id: string) => string;
  /** Đưa cho el() để lời từ chối chỉ khóa đúng thứ bị chê. */
  odd: Odd };

/** Định dạng thật sự dùng. Không được phép thì định dạng tốt nhất cùng kiểu nén, không có nữa thì MP3 thường. */
export function useFormat(tool: ToolKey, want: unknown): { format: string; swap?: Swap } {
  const list = (catalog().tools[tool]?.formats ?? []).filter((f) => !refusal(`format:${tool}:${f.id}`));
  if (typeof want !== "string" || !want || want === BASE_FORMAT) return { format: BASE_FORMAT };
  const hit = list.find((f) => f.id === want), mine = parseFormat(want);
  if (hit && !hit.need) return { format: want };
  if (!mine) return { format: BASE_FORMAT };
  const kin = list.filter((f) => !f.need).flatMap((f) => parseFormat(f.id) ?? []).filter((f) => f.codec === mine.codec)
    .sort((a, b) => b.rate - a.rate || b.kbps - a.kbps)[0];
  const to = kin ?? parseFormat(BASE_FORMAT)!;
  return { format: to.id, swap: { kind: "format", from: mine.label, to: to.label, toId: to.id,
    why: hit?.need || refusal(`format:${tool}:${want}`)?.why === "plan" ? "plan" : hit ? "refused" : "gone" } };
}
/**
 * Tùy chọn của công cụ hợp với model đang dùng. Tùy chọn của model khác, hay hãng vừa bỏ, thì bỏ qua: trang có thể mở
 * từ trước. Giá trị sai kiểu hay ngoài khoảng là lỗi, kèm tên ô.
 */
export function useExtras(tool: ToolKey, model: string | null, raw: unknown): { list: Control[]; values: Values } {
  let o = raw;
  if (typeof raw === "string" && raw) {
    try { o = JSON.parse(raw); } catch {
      throw new SpeechErr("Tùy chọn gửi lên không đọc được. Tải lại trang rồi thử lại.", 400, "input"); }
  }
  const out: Values = {}, list: Control[] = [];
  if (!o || typeof o !== "object" || Array.isArray(o)) return { list, values: out };
  const sent = o as Record<string, Json>;
  for (const c of catalog().tools[tool]?.extras ?? []) {
    const v = Object.hasOwn(sent, c.name) ? sent[c.name] : undefined;
    if (v === undefined || v === null || v === "" || v === c.def || (c.kind === "toggle" && v === false
      && c.def === undefined)) continue;
    if (c.models?.length && !(model && c.models.includes(model))) continue;
    const why = valueBad(c, v);
    if (why) { const e = new SpeechErr(`${c.label}: ${why}`, 400, "input"); e.field = c.name; throw e; }
    out[c.name] = v as string; list.push(c);
  }
  return { list, values: out };
}

/** Ghép hai lần đổi của cùng một thứ: người dùng chỉ cần biết từ cái đã chọn sang cái thật sự dùng. */
function add(swaps: Swap[], s: Swap | undefined) {
  if (!s) return;
  const was = s.kind === "param" ? -1 : swaps.findIndex((x) => x.kind === s.kind && x.to === s.from);
  if (was < 0) { swaps.push(s); return; }
  if (swaps[was].from === s.to) swaps.splice(was, 1); else swaps[was] = {
    ...s, from: swaps[was].from, why: swaps[was].why };
}
const MOST_TRIES = 8;
/** send nhận đúng những gì sẽ gửi; có thể được gọi lại với thứ đã đổi, nên dựng thân yêu cầu mới mỗi lần. */
export async function callTool<T>(u: UserRow | null, tool: ToolKey, asked: Asked, send: (p: Picked) => Promise<T>)
  : Promise<{ out: T; used: Picked; swaps: Swap[] }> {
  const swaps: Swap[] = [], want = typeof asked.model === "string" ? asked.model : "", p = await plan(),
    spare = !p.spare ? undefined : tool === "stt" ? SPARE_STT : p.tts.map((m) => m.id);
  const first = pick(tool, want, spare);
  let model = first.model;
  add(swaps, first.swap);
  const f = useFormat(tool, asked.format);
  let format = f.format;
  add(swaps, f.swap);
  const map = new Map<string, string>();
  if (u) for (const id of new Set(asked.voices ?? [])) {
    const v = await voiceFor(u, id, asked.hint);
    map.set(id, v.id); add(swaps, v.swap);
  }
  const dropped = new Set<string>(), tried = new Set<string>();
  for (let n = 1; ; n++) {
    const { list, values } = useExtras(tool, model?.id ?? null, asked.extra);
    const extra: Values = {}, query: Values = {};
    for (const [k, v] of Object.entries(values)) if (!dropped.has(k)) (inQuery(tool, k) ? query : extra)[k] = v;
    const params = [...Object.keys(extra), ...Object.keys(query)];
    const used: Picked = { model, format, extra, query, voice: (id) => map.get(id) ?? id,
      odd: { tool, ...(model ? { model: model.id } : {}), format, params, voices: [...map.values()] } };
    try { return { out: await send(used), used, swaps }; } catch (e) {
      const no = e instanceof SpeechErr ? e.refused : undefined;
      if (!no || n >= MOST_TRIES || tried.has(`${no.kind}:${no.id}`)) throw e;
      tried.add(`${no.kind}:${no.id}`);
      const why: Swap["why"] = no.plan ? "plan" : "refused";
      if (no.kind === "param") {
        refuse(`param:${tool}:${model?.id ?? ""}:${no.id}`, { why });
        dropped.add(no.id);
        swaps.push({ kind: "param", from: list.find((c) => c.name === no.id)?.label ?? no.id, to: "", why });
      } else if (no.kind === "format") {
        refuse(`format:${tool}:${no.id}`, { why });
        const next = useFormat(tool, no.id);
        if (next.format === format) throw e;
        format = next.format;
        add(swaps, next.swap && { ...next.swap, why });
      } else if (no.kind === "model") {
        const was = model!;
        refuse(`model:${no.id}`, { why });
        const next = pick(tool, want, spare).model;
        if (!next || tried.has(`model:${next.id}`)) { if (no.plan && asked.feat) lock(asked.feat, (e as Error).message);
          throw e; }
        model = next;
        add(swaps, { kind: "model", from: was.name, to: next.name, toId: next.id, why });
      } else if (u) {
        // Hãng không nói giọng nào thì đổi lần lượt từng giọng chưa đổi.
        const at = [...map].find(([id, now]) => (no.id ? now === no.id : !tried.has(`voice-done:${id}`)));
        if (!at) throw e;
        if (!no.id) tried.delete("voice:");
        tried.add(`voice-done:${at[0]}`);
        const next = await replaceVoice(u, at[1], asked.hint ?? {}, no.plan ? "plan" : "gone");
        if (next.id === at[1]) throw e;
        map.set(at[0], next.id); add(swaps, next.swap);
      } else throw e;
    }
  }
}
/**
 * Khi chỉ còn nhà cung cấp dự phòng, danh mục của ElevenLabs không nói được nó có model nào: dùng danh sách tối thiểu.
 */
const SPARE_STT = ["scribe_v2"];
function pick(tool: ToolKey, want: string, spare?: string[]): ReturnType<typeof useModel> {
  const all = useModel(tool, want);
  if (!spare?.length) return all;
  const own = (catalog().tools[tool]?.models ?? []).filter((m) => spare.includes(m.id));
  return { model: own.find((m) => m.id === want) ?? own[0] ?? all.model };
}
export const withQuery = (path: string, q: Record<string, string | number | boolean | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.size ? `${path}?${s}` : path;
};
