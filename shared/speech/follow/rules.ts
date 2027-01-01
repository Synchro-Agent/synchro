// Quy tắc theo ElevenLabs: từ dữ kiện các nguồn ra sổ theo dõi, giai đoạn của từng model, model thay thế, model mặc
// định, giá và danh mục. Thuần tính toán; giờ giấc và gói do nơi gọi đưa vào.
import type { AdminModel, Catalog, Control, Cost, FollowChange, ModelInfo, Swap, ToolInfo,
  ToolKey } from "../../types/speechfollow";
import { type Param, type Desc, modelsIn, stamp } from "./form";
import type { LiveFacts, ModelFact, SourceKey, SpecFacts, Facts } from "./parse";
import { FORMAT_TOOLS, SEED, SEED_DEFAULT, SEED_FORMATS, SEED_LIMITS, canOf, seedOf } from "./seed";
import { TOOL_KEYS, TTS_TOOLS, isUpgrade, lineage, newer, parseFormat, prettyId, sortFormats } from "./tools";

const HOUR = 3_600_000, DAY = 24 * HOUR;
export const NEW_DAYS = 14, SETTLE = 48 * HOUR, MISSES = 3, MISS_SPAN = 12 * HOUR;

export type Miss = { n: number; since: number };
/** Một dòng của sổ: thấy từ bao giờ, vắng mấy lần, và điều biết được lần cuối. */
export type Row = { first: number; last: number; miss?: Miss; gone?: number; fact: ModelFact;
  /** Nguồn cho biết model thuộc công cụ nào: chỉ nguồn này vắng mới tính là vắng. */
  from: SourceKey | null;
  /** Cũ với hãng ngay lần đầu thấy: không đưa ra cho người dùng. */
  hide?: true };
export type Source = { ok: number | null; count: number; bad?: { n: number; since: number; why: string; told?: true } };
export type State = {
  v: 1; start: number; rows: Record<string, Row>;
  facts: { models?: Facts; docs?: Facts; spec?: Omit<SpecFacts, "posts">; live?: LiveFacts };
  src: Partial<Record<SourceKey, Source>>;
  /** prev: mặc định trước đó, trả lời thay khi mặc định mới bị từ chối. */
  defs: Partial<Record<ToolKey, { id: string; at: number; prev?: string }>>;
  /** Trường và định dạng thấy lần đầu lúc nào: "music:sign_with_c2pa", "tts:=wav_48000". */
  seen: Record<string, number>;
  /** was: tên và đường dẫn lúc hãng bỏ, để quản trị viên còn biết đó là gì. */
  more: Record<string, { first: number; miss?: Miss; gone?: number; was?: Pick<Desc, "path" | "name" | "desc"> }>;
  /** Mọi endpoint POST của lần đọc trước, dạng dấu ngắn: để nhận ra endpoint mới. */
  posts: string[];
  tier?: string;
  /** Giá đo được đã báo, để chỉ báo khi lại đổi. */
  priced: Record<string, number>;
};
export const newState = (now: number): State =>
  ({ v: 1, start: now, rows: {}, facts: {}, src: {}, defs: {}, seen: {}, more: {}, posts: [], priced: {} });

export type Refusal = { until: number | null; why: Swap["why"]; need?: string; admin?: true };
/**
 * Những gì danh mục phụ thuộc mà không phải do hãng công bố: gói, lời từ chối, giá đo được, lựa chọn của quản trị viên.
 */
export type Env = {
  now: number; paid: boolean;
  /** Tên gói cần có cho mức min; null khi gói hiện tại đủ. */
  needs: (min: string) => string | null;
  /** Khóa: "model:<mã>", "format:<công cụ>:<mã>", "param:<công cụ>:<model>:<trường>". */
  refused: Record<string, Refusal>;
  costs: Record<string, number[]>; pins: Partial<Record<ToolKey, string>>;
  /** Bản dịch của chữ lấy từ hãng: tiếng Anh → tiếng Việt. */
  vi: Record<string, string>;
};

// ---- gộp các nguồn ----
export const PRIMARY = (id: string, tools: ToolKey[]): SourceKey | null =>
  !tools.length ? null : tools.some((t) => t === "tts" || t === "changer") ? "models"
    : tools.includes("stt") ? "docs" : tools.includes("live") ? "live" : "spec";
/** Mọi điều các nguồn đang nói về từng model. Công cụ thì chỉ nguồn chính của công cụ đó mới có quyền nói. */
export function merge(facts: State["facts"]): Map<string, ModelFact> {
  const out = new Map<string, ModelFact>();
  const put = (l: ModelFact[] | undefined, drop: ToolKey[]) => {
    for (const m of l ?? []) {
      const old = out.get(m.id), tools = m.tools.filter((t) => !drop.includes(t));
      out.set(m.id, { ...m, ...old, ...(old?.dep || m.dep ? { dep: true } : {}),
        tools: [...new Set([...(old?.tools ?? []), ...tools])] });
    }
  };
  put(facts.models?.models, []);
  // Chép trực tiếp: mô tả kênh là nguồn chính, trang tài liệu chỉ thay khi chưa đọc được mô tả kênh lần nào.
  put(facts.live?.models, []);
  put(facts.docs?.models, facts.live ? ["live"] : []);
  put(facts.spec?.models, []);
  return out;
}
const nameOf = (id: string, fact?: ModelFact) => seedOf(id)?.name ?? fact?.name ?? prettyId(id);
const day = (now: number) => new Date(now).toISOString().slice(0, 10);
const goneBy = (f: ModelFact, now: number) => !!f.removed || (!!f.endsOn && f.endsOn <= day(now));
export const TOOL_NAME: Record<ToolKey, string> = {
  tts: "Đọc văn bản", dialogue: "Hội thoại", speak: "Đọc to", stt: "Chép lời", live: "Chép lời trực tiếp",
    agent: "Voice Agent",
  sfx: "Tiếng động", music: "Nhạc", videoMusic: "Nhạc cho video", stems: "Tách stem", isolate: "Lọc tạp âm",
    changer: "Đổi giọng",
  design: "Thiết kế giọng", remix: "Remix giọng", dub: "Lồng tiếng", podcast: "Podcast", book: "Sách nói",
    native: "Audio Native",
  align: "Căn phụ đề",
};
type Change = FollowChange["items"][number];
const absent = (old: Miss | undefined, now: number): Miss => ({ n: (old?.n ?? 0) + 1, since: old?.since ?? now });
const confirmed = (m: Miss, now: number) => m.n >= MISSES && now - m.since >= MISS_SPAN;

export type Reads = Partial<{ models: Facts; docs: Facts; spec: SpecFacts; live: LiveFacts }>;
/**
 * Đưa các nguồn vừa đọc tốt vào sổ. Trả sổ mới và những gì đã đổi; lần đầu chỉ kể thứ mới với người dùng Synchro, không
 * kể cả danh sách cũ của hãng.
 */
export function apply(old: State, reads: Reads, now: number): { state: State; items: Change[] } {
  const state: State = structuredClone(old), items: Change[] = [];
  const firstOf = (k: SourceKey) => !old.facts[k];
  if (reads.models) state.facts.models = reads.models;
  if (reads.docs) state.facts.docs = reads.docs;
  if (reads.live) state.facts.live = reads.live;
  if (reads.spec) { const { posts, ...rest } = reads.spec; void posts; state.facts.spec = rest; }
  const all = merge(state.facts);
  for (const [id, fact] of all) {
    const from = PRIMARY(id, fact.tools), row = state.rows[id];
    // Chỉ có tên ở trang tài liệu, giờ nguồn chính mới nói nó làm được gì: coi như lần đầu thấy.
    if (!row || (!row.from && from)) {
      const seed = seedOf(id), was = !!seed && !seed.fresh && (seed.tools.length > 0 || !!seed.gone);
      // Lần đầu đọc một nguồn: chỉ coi là mới khi đời cao hơn model đã biết cùng dòng. Còn lại là đồ cũ của hãng.
      const news = seed ? !!seed.fresh : firstOf(from ?? "models") ? SEED.some((s) => !s.gone && isUpgrade(s.id, id))
        : true;
      const r: Row = { first: news && !was ? now : 0, last: now, fact, from };
      if ((fact.dep || goneBy(fact, now)) && !seed?.tools.length) r.hide = true;
      state.rows[id] = r;
      if (from && r.first && !r.hide) items.push(say("model", "new", fact, now));
      if (from && !r.hide && fact.endsOn && !goneBy(fact, now)) items.push(say("model", "ending", fact, now));
      if (goneBy(fact, now)) r.gone = now;
      continue;
    }
    const before = row.fact, wasGone = row.gone;
    // Nguồn chính không còn nói tới nó, chỉ còn trang tài liệu nhắc tên: vẫn là vắng mặt, giữ điều đã biết trong lúc
    // chờ.
    const here = !!from || !row.from;
    row.fact = here ? fact : { ...before, ...fact, tools: before.tools };
    if (here) { row.from = from ?? row.from; row.last = now; delete row.miss; }
    if (goneBy(fact, now)) {
      if (!wasGone) { row.gone = now; if (!row.hide) items.push(say("model", "gone", fact, now, heirOf(state, id))); }
      continue;
    }
    if (wasGone && !here) continue;
    if (wasGone) { delete row.gone; if (!row.hide) items.push(say("model", "back", fact, now)); }
    if (!row.hide && ((fact.dep && !before.dep) || (fact.endsOn && fact.endsOn !== before.endsOn))) {
      items.push(say("model", "ending", fact, now, heirOf(state, id)));
    }
    const more = (fact.langs?.length ?? 0) - (before.langs?.length ?? 0);
    if (before.langs && more > 0) items.push({ kind: "model", what: "changed",
      text: `${nameOf(id, fact)}: thêm ${more} ngôn ngữ` });
    if (before.max && fact.max && fact.max !== before.max) {
      items.push({ kind: "model", what: "changed",
        text: `${nameOf(id, fact)}: mỗi lần tối đa ${num(fact.max)} ký tự (trước là ${num(before.max)})` });
    }
  }
  for (const [id, row] of Object.entries(state.rows)) {
    if (all.has(id) && all.get(id)!.tools.length) continue;
    // Chỉ đếm khi chính nguồn của nó vừa đọc tốt mà không thấy. Dữ kiện cũ giữ nguyên trong lúc chờ.
    if (!row.from || !reads[row.from] || row.gone) continue;
    row.miss = absent(row.miss, now);
    if (confirmed(row.miss, now)) { row.gone = now; if (!row.hide) items.push(say("model", "gone", row.fact, now,
      heirOf(state, id))); }
  }
  if (reads.spec) applySpec(old, state, reads.spec, now, items);
  return { state, items };
}
const num = (n: number) => n.toLocaleString("vi-VN");
const vnDay = (d: string) => d.split("-").reverse().map(Number).join("/");
function say(kind: "model", what: Change["what"], f: ModelFact, now: number, heir?: string | null): Change {
  const name = nameOf(f.id, f), tool = f.tools[0], where = f.tools.length ? ` (${TOOL_NAME[tool]})` : "",
    to = heir ? `, thay bằng ${nameOf(heir)}` : "";
  const text = what === "new" ? `Model mới: ${name}${where}` : what === "back" ? `Dùng lại được: ${name}${where}`
    : what === "gone" ? `Đã ngừng: ${name}${where}${to}`
      : `Sắp ngừng: ${name}${where}${f.endsOn ? `, ngày ${vnDay(f.endsOn)}` : ""}${to}`;
  return { kind, what, ...(tool ? { tool } : {}), text };
}
function applySpec(old: State, state: State, spec: SpecFacts, now: number, items: Change[]) {
  const first = !old.facts.spec;
  for (const k of TOOL_KEYS) {
    const t = spec.tools[k], was = old.facts.spec?.tools[k];
    if (!t) continue;
    const fresh = t.extras.filter((p) => !state.seen[`${k}:${p.name}`]);
    for (const p of fresh) state.seen[`${k}:${p.name}`] = now;
    if (fresh.length && !first) items.push({ kind: "param", what: "new", tool: k,
      text: `${TOOL_NAME[k]}: tùy chọn mới ${fresh.map((p) => p.label).slice(0, 4).join(", ")}` });
    if (!first && was) {
      const lost = was.extras.filter((p) => !t.extras.some((x) => x.name === p.name));
      if (lost.length) items.push({ kind: "param", what: "gone", tool: k,
        text: `${TOOL_NAME[k]}: bỏ tùy chọn ${lost.map((p) => p.label).slice(0, 4).join(", ")}` });
      const moved = Object.keys(t.limits).filter((n) => !n.includes("@") && was.limits[n] !== undefined
        && was.limits[n] !== t.limits[n])
        .map((n) => `${LIMIT_NAME[n] ?? n} ${num(was.limits[n])} → ${num(t.limits[n])}`).join(", ");
      if (moved) items.push({ kind: "param", what: "changed", tool: k,
        text: `${TOOL_NAME[k]}: giới hạn đổi, ${moved}` });
      const odd = t.odd.filter((o) => !was.odd.some((x) => x.name === o.name)).map((o) => `${o.name} (${o.why})`)
        .slice(0, 3).join("; ");
      if (odd) items.push({ kind: "param", what: "new", tool: k,
        text: `${TOOL_NAME[k]}: trường mới chưa dùng được, ${odd}` });
    }
    if (FORMAT_TOOLS.includes(k)) {
      const add = t.formats.filter((f) => !state.seen[`${k}:=${f}`]);
      for (const f of add) state.seen[`${k}:=${f}`] = SEED_FORMATS.includes(f) ? 1 : now;
      if (add.length && !first && was) items.push({ kind: "format", what: "new", tool: k,
        text: `${TOOL_NAME[k]}: định dạng mới ${add.map((f) => parseFormat(f)?.label ?? f).slice(0, 4).join(", ")}` });
    }
  }
  const posts = new Set(state.posts), marks = spec.posts.map(stamp);
  state.facts.spec!.listed = spec.listed.filter((l) => !l.denied || (!first && !posts.has(stamp(l.path)))
    || old.facts.spec?.listed.some((x) => x.path === l.path)).slice(0, 80);
  state.posts = marks;
  for (const t of spec.more) {
    const row = state.more[t.id];
    if (!row) { state.more[t.id] = { first: now }; items.push(moreItem("new", t)); continue; }
    delete row.miss;
    if (row.gone) { delete row.gone; delete row.was; items.push(moreItem("back", t)); }
  }
  for (const [id, row] of Object.entries(state.more)) {
    if (row.gone || spec.more.some((t) => t.id === id)) continue;
    const was = old.facts.spec?.more.find((t) => t.id === id);
    // Còn endpoint mà không đủ điều kiện nữa (thêm trường bắt buộc lạ): về danh sách chỉ xem, có lý do. Không phải đã
    // bỏ.
    if (spec.listed.some((l) => l.id === id)) continue;
    row.miss = absent(row.miss, now);
    if (confirmed(row.miss, now)) {
      row.gone = now;
      if (was) { row.was = { path: was.path, name: was.name, desc: was.desc }; items.push(moreItem("gone", was)); }
    }
    else if (was && !state.facts.spec!.more.some((t) => t.id === id)) state.facts.spec!.more.push(was);
  }
}
const moreItem = (what: Change["what"], t: Desc): Change =>
  ({ kind: "tool", what,
    text: `${what === "new" ? "Công cụ mới" : what === "back" ? "Công cụ có lại" : "Công cụ đã bỏ"}: ${t.name}` });
const LIMIT_NAME: Record<string, string> = { chars: "số ký tự", minChars: "ký tự ít nhất", minSec: "giây ngắn nhất",
  maxSec: "giây dài nhất",
  speakers: "số người nói", keyterms: "số từ khóa", editChars: "ký tự của yêu cầu sửa", voices: "số giọng",
    minGuide: "mức bám ít nhất",
  maxGuide: "mức bám nhiều nhất" };

// ---- từng model ----
type M = { id: string; row: Row | null; fact: ModelFact };
/** Model của từng công cụ, kể cả loại chưa dùng được; model đọc văn bản dùng cho mọi công cụ đọc chữ. */
function rowsOf(state: State, tool: ToolKey): M[] {
  const base: ToolKey = TTS_TOOLS.includes(tool) ? "tts" : tool, src: SourceKey = base === "tts" || base === "changer"
    ? "models"
    : base === "stt" ? "docs" : base === "live" ? "live" : "spec";
  if (base === "dub") return [seedFact("dubbing_v1")];
  const read = !!state.facts[src] || (base === "live" && !!state.facts.docs);
  if (!read) return SEED.filter((s) => s.tools.includes(base)).map((s) => seedFact(s.id));
  return Object.entries(state.rows).filter(([, r]) => !r.hide
    && r.fact.tools.includes(base)).map(([id, row]) => ({ id, row, fact: row.fact }));
}
function seedFact(id: string): M {
  const s = seedOf(id)!;
  return { id, row: null, fact: { id, tools: s.tools, name: s.name, ...(s.langs ? { langs: s.langs } : {}),
    ...(s.max ? { max: s.max } : {}),
    ...(s.dep ? { dep: true } : {}), ...(s.endsOn ? { endsOn: s.endsOn } : {}), ...(s.heir ? { heir: s.heir } : {}),
    style: !!s.can?.includes("s"), boost: !!s.can?.includes("b") } };
}
/**
 * Khả năng của một model: đã biết thì theo bảng; đời sau của một dòng đã biết thì như đời trước; còn lại chỉ theo hãng
 * nói.
 */
export function abilities(id: string, fact?: ModelFact): ModelInfo["can"] & { latency: boolean } {
  let s = seedOf(id);
  if (!s) {
    const mine = lineage(id);
    const kin = SEED.filter((x) => isUpgrade(x.id, id)).sort((a, b) => newer(lineage(b.id)!, lineage(a.id)!));
    s = mine ? kin[0] : undefined;
  }
  const base = canOf(s?.can);
  return { ...base, style: fact?.style ?? base.style, boost: fact?.boost ?? base.boost,
    latency: !!s?.can?.includes("l") };
}
const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b), i = s.length >> 1;
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
/** Giá đo được: trung vị, chỉ khi có ít nhất 3 trong 5 lần gần nhất lệch nhau không quá 10%. */
export function measured(list: number[] | undefined): number | null {
  const l = (list ?? []).slice(-5);
  if (l.length < 3) return null;
  const mid = median(l), near = l.filter((x) => Math.abs(x - mid) <= mid * 0.1);
  return near.length >= 3 ? Math.round(median(near) * 1e4) / 1e4 : null;
}
export function costOf(env: Pick<Env, "costs">, tool: ToolKey, id: string, fact?: ModelFact): Cost | null {
  const base = TTS_TOOLS.includes(tool) ? "tts" : tool, s = seedOf(id)?.cost, m = measured(env.costs[`${base}:${id}`]);
  const per: Cost["per"] = s?.[0] ?? (base === "tts" || base === "design" || base === "remix" ? "char" : base === "sfx"
    || base === "music"
    || base === "videoMusic" ? "sec" : "min");
  if (m !== null) return { per, credits: m, from: "measured" };
  if (s) return { per: s[0], credits: s[1], from: "table" };
  // Hệ số hãng báo tính theo ký tự; đời sau của model hệ số báo sai (báo 1, thật 0,4) thì vẫn là con số duy nhất đang
  // có.
  return fact?.factor && base === "tts" ? { per: "char", credits: fact.factor, from: "vendor" } : null;
}

const refusedNow = (env: Env, key: string): Refusal | null => {
  const r = env.refused[key];
  return r && (r.until === null || r.until > env.now) ? r : null;
};
function infoOf(state: State, env: Env, tool: ToolKey, m: M): ModelInfo {
  const { latency, ...can } = abilities(m.id, m.fact); void latency;
  const seed = seedOf(m.id), max = !env.paid && m.fact.free ? Math.min(m.fact.free, m.fact.max ?? Infinity) : m.fact.max
    ?? seed?.max ?? null;
  const no = refusedNow(env, `model:${m.id}`);
  return {
    id: m.id, name: nameOf(m.id, m.fact), stage: m.fact.dep ? "deprecated" : m.fact.preview ? "preview" : "stable",
    isNew: m.row ? m.row.first > 0 && env.now - m.row.first < NEW_DAYS * DAY : !!seed?.fresh,
    ...(m.fact.endsOn ? { endsOn: m.fact.endsOn } : {}), langs: m.fact.langs ?? seed?.langs ?? null, maxChars: max,
    cost: costOf(env, tool, m.id, m.fact), ...(no?.why === "plan" ? { need: no.need ?? "gói cao hơn" } : {}), can,
  };
}
const usable = (env: Env, m: ModelInfo) => !m.need && !refusedNow(env, `model:${m.id}`);
/** Model của công cụ, còn hiệu lực, xếp: dùng tốt trước, thử nghiệm, rồi sắp ngừng; cùng loại thì đời mới trước. */
export function modelsOf(state: State, env: Env, tool: ToolKey): ModelInfo[] {
  const list = rowsOf(state, tool).filter((m) => !m.row?.gone && !goneBy(m.fact, env.now)).map((m) => infoOf(state, env,
    tool, m))
    .filter((m) => !env.refused[`model:${m.id}`]?.admin)
    .filter((m) => (tool === "dialogue" ? m.can.dialogue : tool === "speak" ? fast(m.id) : true));
  const rank = { stable: 0, preview: 1, deprecated: 2 };
  const age = (id: string) => lineage(id)?.ver ?? [0, 0];
  return list.map((m, i) => ({ m, i })).sort((a, b) => rank[a.m.stage] - rank[b.m.stage]
    || (TTS_TOOLS.includes(tool) ? 0 : age(b.m.id)[0] - age(a.m.id)[0] || age(b.m.id)[1] - age(a.m.id)[1])
      || a.i - b.i).map((x) => x.m);
}
/** Model trả lời nhanh, dùng cho đọc to và trò chuyện. */
const fast = (id: string) => /_(?:turbo|flash|conversational|lite|instant)(?:_|$)/.test(id);

// ---- model thay thế ----
/** Theo chuỗi thay thế của hãng (vòng thì dừng); không có thì đời cao hơn cùng dòng. ok: model đó dùng được không. */
export function heirOf(state: State, id: string, ok: (id: string) => boolean = (x) => !!state.rows[x]
  && !state.rows[x].gone): string | null {
  const been = new Set([id]);
  let at = id, last: string | null = null;
  for (;;) {
    const next: string | undefined = state.rows[at]?.fact.heir ?? seedOf(at)?.heir;
    if (!next || been.has(next)) break;
    been.add(next); at = next; last = next;
    if (ok(next) && !state.rows[next]?.fact.dep) return next;
  }
  if (last && ok(last)) return last;
  const kin = Object.keys(state.rows).filter((x) => isUpgrade(id, x) && ok(x)).sort((a, b) => newer(lineage(b)!,
    lineage(a)!));
  return kin[0] ?? null;
}

// ---- model mặc định ----
const cheaperOrSame = (n: Cost | null, c: Cost | null) => !!n && !!c && n.per === c.per
  && n.credits <= c.credits * 1.001;
/** Công cụ mà model phải biết tiếng: đọc, chép và trò chuyện. Nhạc, tiếng động, đổi giọng thì không. */
const SPOKEN = new Set<ToolKey>([...TTS_TOOLS, "stt", "live", "agent", "dub"]);
function knows(tool: ToolKey, n: ModelInfo, c: Pick<ModelInfo, "langs">, fact: ModelFact | undefined): boolean {
  if (!SPOKEN.has(tool)) return true;
  if (n.langs && c.langs) { const has = new Set(n.langs); return c.langs.every((l) => has.has(l)); }
  const said = n.langs ?? fact?.states ?? [];
  return said.includes("vi") && said.includes("en");
}
/** Mặc định của một công cụ sau lượt đọc này. Trả lại cái đang có khi chưa đủ điều kiện dời. */
export function nextDefault(state: State, env: Env, tool: ToolKey): { id: string; prev?: string; dear?: true } | null {
  const list = modelsOf(state, env, tool), good = list.filter((m) => usable(env, m)),
    cur = state.defs[tool]?.id ?? SEED_DEFAULT[tool];
  if (!good.length) return null;
  const c = good.find((m) => m.id === cur), steady = good.filter((m) => m.stage === "stable");
  const settled = (m: ModelInfo) => { const r = state.rows[m.id]; return !r || !r.first || env.now - r.first >= SETTLE
    || !!seedOf(m.id); };
  if (c) {
    if (!TOOL_FREE.has(tool)) return { id: c.id, prev: state.defs[tool]?.prev };
    const named = heirOf(state, c.id);
    const next = steady.filter((m) => m.id !== c.id && (isUpgrade(c.id, m.id)
      || (c.stage === "deprecated" && m.id === named)))
      .filter((m) => settled(m) && knows(tool, m, c, state.rows[m.id]?.fact) && cheaperOrSame(m.cost, c.cost))
      .sort((a, b) => newer(lineage(b.id)!, lineage(a.id)!));
    return next[0] ? { id: next[0].id, prev: c.id } : { id: c.id, prev: state.defs[tool]?.prev };
  }
  // Model đang là mặc định không còn dùng được. Bị từ chối tạm thời thì model trước đó trả lời thay, sổ không đổi.
  if (cur && refusedNow(env, `model:${cur}`) && !state.rows[cur]?.gone) {
    const back = good.find((m) => m.id === state.defs[tool]?.prev) ?? good.find((m) => m.id === heirOf(state, cur))
      ?? steady.filter((m) => isUpgrade(m.id, cur)).sort((a, b) => newer(lineage(b.id)!, lineage(a.id)!))[0]
        ?? pickBest(steady, good);
    return { id: back.id, prev: state.defs[tool]?.prev };
  }
  const was = cur ? costOf(env, tool, cur, state.rows[cur]?.fact) : null;
  const heir = cur ? good.find((m) => m.id === heirOf(state, cur, (x) => good.some((g) => g.id === x))) : undefined;
  if (heir && (!was || cheaperOrSame(heir.cost, was))) return { id: heir.id };
  const pool = steady.length ? steady : good, able = pool.filter((m) => knows(tool, m, { langs: ["vi", "en"] },
    state.rows[m.id]?.fact));
  const priced = (able.length ? able : pool).filter((m) => m.cost).sort((a,
    b) => a.cost!.credits - b.cost!.credits);
  if (cur && was && priced.length) {
    const fit = priced.filter((m) => cheaperOrSame(m.cost, was)), best = fit.length ? pickBest(fit, fit) : priced[0];
    return { id: best.id, ...(fit.length ? {} : { dear: true as const }) };
  }
  return { id: (heir ?? pickBest(able, pool)).id };
}
/** Lồng tiếng giữ nguyên tới khi quản trị viên chọn: đời mới đắt hơn nhiều lần. */
const TOOL_FREE = new Set<ToolKey>(TOOL_KEYS.filter((t) => t !== "dub"));
const pickBest = (steady: ModelInfo[], good: ModelInfo[]): ModelInfo => [...(steady.length ? steady : good)].sort((a,
  b) =>
  Number(!!b.cost) - Number(!!a.cost) || (b.langs?.length ?? 0) - (a.langs?.length ?? 0)
    || newer(lineage(b.id) ?? NIL, lineage(a.id) ?? NIL))[0];
const NIL = { family: "", ver: [0, 0], key: "" };

/** Dời mặc định của mọi công cụ khi đủ điều kiện, và ghi lại. Mặc định bị từ chối tạm thời thì không ghi. */
export function moveDefaults(state: State, env: Env, now: number): Change[] {
  const items: Change[] = [];
  for (const k of TOOL_KEYS) {
    const cur = state.defs[k]?.id ?? SEED_DEFAULT[k], next = nextDefault(state, env, k);
    if (!next || !cur || next.id === cur || (refusedNow(env, `model:${cur}`) && !state.rows[cur]?.gone)) continue;
    const seeded = !state.defs[k] && !state.rows[cur];
    state.defs[k] = { id: next.id, at: now, ...(state.rows[cur]?.gone || seeded ? {} : { prev: cur }) };
    if (env.pins[k] || seeded) continue;
    const c = costOf(env, k, next.id, state.rows[next.id]?.fact), price = next.dear && c
      ? `, giá ${num(c.credits)} credit mỗi ${PER[c.per]}` : "";
    const was = nameOf(cur, state.rows[cur]?.fact), to = nameOf(next.id, state.rows[next.id]?.fact);
    items.push({ kind: "default", what: "changed", tool: k,
      text: `${TOOL_NAME[k]}: mặc định chuyển từ ${was} sang ${to}${price}` });
  }
  return items;
}
export const PER: Record<Cost["per"], string> = { char: "ký tự", sec: "giây", min: "phút", run: "lần" };
/** Giá đo được lệch bảng giá quá 10%: báo quản trị viên một lần cho mỗi mức. */
export function priceNews(state: State, env: Env): Change[] {
  const items: Change[] = [];
  for (const [key, list] of Object.entries(env.costs)) {
    const m = measured(list), [tool, id] = key.split(":") as [ToolKey, string], table = seedOf(id)?.cost;
    const was = state.priced[key] ?? table?.[1];
    if (m === null || (was && Math.abs(m - was) <= was * 0.1)) continue;
    state.priced[key] = m;
    const per = PER[costOf(env, tool, id)?.per ?? "run"];
    items.push({ kind: "price", what: was ? "changed" : "new", tool, text: was
      ? `${nameOf(id)}: giá đo được ${num(m)} credit mỗi ${per}, trước là ${num(was)}`
        : `${nameOf(id)}: giá đo được ${num(m)} credit mỗi ${per}` });
  }
  return items;
}

// ---- danh mục ----
const tr = (env: Env, s: string | undefined) => (s && env.vi[s]) || s;
function extrasOf(state: State, env: Env, tool: ToolKey, params: Param[], all: { id: string; name: string }[],
  mine: string[]): Control[] {
  const out: Control[] = [];
  for (const { cond, query, ...p } of params) {
    void query;
    let models: string[] | undefined;
    if (cond?.only) {
      const l = modelsIn(cond.only, all);
      if (l.length) { models = l.filter((id) => mine.includes(id)); if (!models.length) continue; }
      // Nói tới một model mà Synchro không biết là model nào: không đưa ra còn hơn để người dùng gặp lỗi.
      else if (/\bmodels?\b|\bv\d/i.test(cond.only)) continue;
    }
    if (cond?.not) { const no = modelsIn(cond.not, all);
      if (no.length) models = (models ?? mine).filter((id) => !no.includes(id)); }
    const free = (models ?? (mine.length ? mine : [""])).filter((id) => !refusedNow(env,
      `param:${tool}:${id}:${p.name}`));
    if (!free.length) continue;
    if (free.length < (models ?? mine).length) models = free;
    const first = state.seen[`${tool}:${p.name}`] ?? 0;
    out.push({ ...p, ...(models ? { models } : {}), ...controlText(env, p), isNew: env.now - first < NEW_DAYS * DAY });
  }
  return out;
}
/** Nhãn và lời giải thích của một ô theo tiếng Việt đã dịch, bản tiếng Anh giữ trong en. */
export function controlText(env: Pick<Env, "vi">, p: Pick<Control, "label" | "help" | "options">): Partial<Control> {
  const t = (s: string | undefined) => tr(env as Env, s);
  return { label: t(p.label)!, ...(p.help ? { help: t(p.help) } : {}),
    ...(p.options ? { options: p.options.map((o) => ({ value: o.value, label: t(o.label)! })) } : {}) };
}
/** Danh mục cho người dùng, trừ công cụ mới (máy chủ thêm theo quyền của người xem). */
export function build(state: State, env: Env): Omit<Catalog, "rev" | "checkedAt" | "more"> {
  const tools: Catalog["tools"] = {};
  const all = [...new Set([...Object.keys(state.rows), ...SEED.map((s) => s.id)])].map((id) => ({
    id, name: nameOf(id, state.rows[id]?.fact) }));
  for (const k of TOOL_KEYS) {
    const models = modelsOf(state, env, k), t = state.facts.spec?.tools[k], pin = env.pins[k];
    const def = (pin && models.some((m) => m.id === pin && usable(env, m)) ? pin : nextDefault(state, env, k)?.id)
      ?? null;
    const ids = FORMAT_TOOLS.includes(k) ? (t?.formats.length ? t.formats : SEED_FORMATS) : [];
    const formats: ToolInfo["formats"] = sortFormats(ids.flatMap((f) => parseFormat(f) ?? [])).flatMap((f) => {
      const no = refusedNow(env, `format:${k}:${f.id}`), need = env.needs(f.min)
        ?? (no?.why === "plan" ? no.need ?? "gói cao hơn" : null);
      return no && no.why !== "plan" ? [] : [{ id: f.id, label: f.label, ...(need ? { need } : {}) }];
    });
    tools[k] = { models, def, formats, limits: { ...SEED_LIMITS[k], ...t?.limits },
      extras: extrasOf(state, env, k, t?.extras ?? [], all, models.map((m) => m.id)) };
  }
  return { tools, replaced: replacements(state, env, tools) };
}
function replacements(state: State, env: Env, tools: Catalog["tools"]): Catalog["replaced"] {
  const out: Catalog["replaced"] = {}, live = new Set(Object.values(tools).flatMap((t) => t!.models.map((m) => m.id)));
  const gone = [...SEED.filter((s) => s.gone || (s.tools.length && !live.has(s.id))).map((s) => s.id),
    ...Object.entries(state.rows).filter(([id, r]) => r.gone || r.hide
      || env.refused[`model:${id}`]?.admin).map(([id]) => id)];
  for (const id of new Set(gone)) {
    if (live.has(id)) continue;
    const tool = state.rows[id]?.fact.tools[0] ?? seedOf(id)?.tools[0], home = tool ? tools[tool] : undefined;
    const to = heirOf(state, id, (x) => live.has(x) && (!home || home.models.some((m) => m.id === x))) ?? home?.def;
    if (to) out[id] = { to, name: home?.models.find((m) => m.id === to)?.name ?? nameOf(to, state.rows[to]?.fact) };
  }
  return out;
}

/** Model thật sự dùng cho một lời gọi. Lựa chọn đã ngừng, cần gói cao hơn hay vừa bị từ chối thì đổi, kèm lý do. */
export function resolve(cat: Pick<Catalog, "tools" | "replaced">, tool: ToolKey, want: string | null | undefined,
  blocked: (id: string) => boolean)
  : { model: ModelInfo | null; swap?: Swap } {
  const t = cat.tools[tool], list = t?.models ?? [],
    ok = (id: string | null | undefined) => list.find((m) => m.id === id && !m.need && !blocked(m.id));
  const def = ok(t?.def) ?? list.find((m) => !m.need && !blocked(m.id)) ?? null;
  const kept = ok(want);
  if (!want || kept) return { model: kept ?? def };
  const known = list.find((m) => m.id === want), heir = ok(cat.replaced[want]?.to) ?? def;
  if (!heir || (!known && !cat.replaced[want])) return { model: heir };
  return { model: heir, swap: { kind: "model", from: known?.name ?? nameOf(want), to: heir.name, toId: heir.id,
    why: !known ? "gone" : known.need ? "plan" : "refused" } };
}

/** Danh sách cho quản trị viên: mọi model đã thấy, kể cả loại không vào công cụ nào. */
export function adminModels(state: State, env: Env): AdminModel[] {
  return Object.entries(state.rows).map(([id, r]): AdminModel => {
    const no = refusedNow(env, `model:${id}`), heir = r.gone || r.fact.dep ? heirOf(state, id) : null,
      tools = r.fact.tools;
    return { id, name: nameOf(id, r.fact), tools, stage: r.gone ? "retired" : r.fact.dep ? "deprecated" : r.fact.preview
      ? "preview" : "stable",
      firstSeen: r.first || null, ...(r.fact.endsOn ? { endsOn: r.fact.endsOn } : {}), ...(heir ? { heir } : {}),
      ...(no ? { blocked: { until: no.until, byAdmin: !!no.admin, why: no.admin ? "Quản trị viên đã chặn"
        : no.why === "plan"
        ? `Cần ${no.need ?? "gói cao hơn"}` : "ElevenLabs vừa từ chối" } } : {}),
      ...(!tools.length ? { why: "Chưa thuộc công cụ nào của Synchro" } : r.hide
        ? { why: "Đã cũ từ trước, không đưa ra" } : {}) };
  }).sort((a, b) => (b.firstSeen ?? 0) - (a.firstSeen ?? 0) || a.id.localeCompare(b.id));
}
