// Đọc bốn nguồn của ElevenLabs thành dữ kiện. Thuần tính toán: không gọi mạng, không ném lỗi vì dữ liệu lạ; không đọc
// được thì trả lý do, máy chủ giữ bản cũ.
import type { ToolKey } from "../../types/speechfollow";
import { type Cond, type Desc, type Json, type Listed, type Obj, type Param, type Work, Reader, controlOf, isObj,
  plain, str, toolFrom } from "./form";
import { ID_RE, TOOL_KEYS, TOOL_SPECS, isLive, parseFormat } from "./tools";

export type SourceKey = "models" | "spec" | "docs" | "live";
export type Read<T> = { ok: T; count: number } | { why: string };
/** Điều một nguồn nói về một model. */
export type ModelFact = {
  id: string; tools: ToolKey[]; name?: string; preview?: true;
  /** Mã ngôn ngữ; states: vài ngôn ngữ được nêu tên khi hãng không cho danh sách. */
  langs?: string[]; states?: string[];
  max?: number;
  /** Độ dài tối đa của gói Free khi khác. */
  free?: number;
  factor?: number; style?: boolean; boost?: boolean;
  dep?: true; endsOn?: string; heir?: string; removed?: true;
};
export type Facts = { models: ModelFact[] };
export type SpecTool = { formats: string[]; limits: Record<string, number>; extras: Param[];
  /** Trường mới không dựng được thành ô nhập, kèm lý do: chỉ quản trị viên thấy. */
  odd: { name: string; why: string }[]; dep?: true };
export type SpecFacts = Facts & { tools: Partial<Record<ToolKey, SpecTool>>; more: Desc[]; listed: Listed[];
  posts: string[] };
export type LiveFacts = Facts & { strategies: string[]; params: string[] };

const IGNORED = new Set(["eleven_v4_exp"]);
const idOk = (x: unknown): x is string => typeof x === "string" && ID_RE.test(x) && !IGNORED.has(x) && !(x in {});
const own = (o: unknown, k: string): Json | undefined => (isObj(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const LANG = /^[a-z]{2,3}$/;
const PREVIEW = /\b(?:preview|alpha|beta|experimental|early access)\b/i;
const json = (text: string): Json | undefined => {
  // Nguồn hỏng (trang lỗi HTML, tải nửa chừng) là chuyện thường: trả undefined, chỗ gọi ghi lý do.
  try { return JSON.parse(text) as Json; } catch (e) { void e; return undefined; }
};

// ---- GET /v1/models ----
export function readModels(text: string): Read<Facts> {
  const list = json(text);
  if (!Array.isArray(list)) return { why: "không phải danh sách JSON" };
  if (!list.length || list.length > 200) return { why: `có ${list.length} mục` };
  const models: ModelFact[] = [];
  for (const m of list) {
    const id = own(m, "model_id");
    if (!idOk(id) || models.some((x) => x.id === id)) continue;
    const name = plain(own(m, "name"), 60), n = (k: string) => { const v = own(m, k);
      return typeof v === "number" && v > 0 ? v : undefined; };
    const langs = own(m, "languages"), codes = (Array.isArray(langs) ? langs.slice(0, 400) : [])
      .map((x) => str(own(x, "language_id")).toLowerCase()).filter((x) => LANG.test(x));
    const tools: ToolKey[] = [];
    if (own(m, "can_do_text_to_speech") === true) tools.push("tts");
    if (own(m, "can_do_voice_conversion") === true) tools.push("changer");
    const max = n("maximum_text_length_per_request") ?? n("max_characters_request_subscribed_user"),
      free = n("max_characters_request_free_user");
    const factor = own(own(m, "model_rates"), "character_cost_multiplier");
    models.push({
      id, tools, ...(name ? { name } : {}), ...(codes.length ? { langs: [...new Set(codes)] } : {}),
      ...(max ? { max } : {}), ...(free && (!max || free < max) ? { free } : {}),
        ...(typeof factor === "number" && factor > 0 ? { factor } : {}),
      style: own(m, "can_use_style") === true, boost: own(m, "can_use_speaker_boost") === true,
      ...(own(m, "requires_alpha_access") === true
        || PREVIEW.test(`${id.replace(/_/g, " ")} ${name} ${str(own(m, "description")).slice(0, 400)}`)
        ? { preview: true as const } : {}),
    });
  }
  return models.some((m) => m.tools.length) ? { ok: { models }, count: models.length }
    : { why: "không có model giọng nói nào" };
}

// ---- mô tả API ----
/** Phải có đủ: thiếu nghĩa là tải nhầm hoặc hãng đổi hẳn cấu trúc. */
export const MUST_PATHS = ["/v1/text-to-speech/{voice_id}", "/v1/text-to-dialogue", "/v1/speech-to-text",
  "/v1/sound-generation",
  "/v1/music", "/v1/text-to-voice/design", "/v1/models", "/v1/user/subscription"];
const LIMITS: Partial<Record<ToolKey, [limit: string, field: string,
  side: "maxLength" | "minLength" | "maximum" | "minimum", by?: number][]>> = {
  sfx: [["chars", "text", "maxLength"], ["minSec", "duration_seconds", "minimum"],
    ["maxSec", "duration_seconds", "maximum"]],
  music: [["chars", "prompt", "maxLength"], ["minSec", "music_length_ms", "minimum", 1000],
    ["maxSec", "music_length_ms", "maximum", 1000]],
  videoMusic: [["chars", "description", "maxLength"]],
  stt: [["speakers", "num_speakers", "maximum"]],
  design: [["minChars", "voice_description", "minLength"], ["chars", "voice_description", "maxLength"],
    ["minGuide", "guidance_scale", "minimum"], ["maxGuide", "guidance_scale", "maximum"]],
  remix: [["minChars", "voice_description", "minLength"], ["chars", "voice_description", "maxLength"],
    ["minGuide", "guidance_scale", "minimum"], ["maxGuide", "guidance_scale", "maximum"]],
};
/** Giới hạn chỉ nêu bằng câu chữ. */
const SAID: Partial<Record<ToolKey, [limit: string, field: string, re: RegExp][]>> = {
  stt: [["keyterms", "keyterms", /keyterms cannot exceed ([\d,]+)/i], ["editChars", "transcript_edit",
    /max(?:imum)?(?: of)? ([\d,]+) characters/i]],
  dialogue: [["voices", "inputs", /maximum number of unique voice IDs is ([\d,]+)/i]],
};
/** Khoảng hẹp hơn của riêng một model, hãng chỉ nêu bằng câu chữ: "With X, values are limited to 2.5 to 7.5". */
const ONLY = /\bwith `?([\w.-]{3,64})`?,? values are limited to (\d+(?:\.\d+)?) to (\d+(?:\.\d+)?)/gi;
const only = (about: string): [id: string, lo: number, hi: number][] =>
  [...about.slice(0, 4000).matchAll(ONLY)]
    .slice(0, 20).map((m): [string, number, number] => [m[1], Number(m[2]), Number(m[3])])
    .filter(([id, lo, hi]) => idOk(id) && lo <= hi);
const bodyOf = (r: Reader, op: Json | undefined): Obj | null => {
  const types = own(own(op, "requestBody"), "content");
  const first = isObj(types) ? Object.values(types)[0] : undefined;
  return r.flat(own(first, "schema"));
};
const enumOf = (s: Obj | null): string[] => {
  const l = own(s, "enum"), c = own(s, "const");
  return (Array.isArray(l) ? l.slice(0, 500) : c === undefined ? []
    : [c]).filter((x): x is string => typeof x === "string");
};

/** Bản thật cần chưa tới 2.000 việc; quá mức này là bản hỏng hay cố tình làm nặng, giữ bản cũ. */
const WORK = 60_000;
export function readSpec(text: string, links: boolean): Read<SpecFacts> {
  const doc = json(text), paths = own(doc, "paths");
  if (!isObj(doc) || !isObj(paths)) return { why: "không phải mô tả API dạng JSON" };
  const names = Object.keys(paths);
  if (names.length < 200) return { why: `chỉ có ${names.length} đường dẫn` };
  const lost = MUST_PATHS.filter((p) => !isObj(own(paths, p)));
  if (lost.length) return { why: `thiếu ${lost.slice(0, 3).join(", ")}` };
  const facts: SpecFacts = { models: [], tools: {}, more: [], listed: [], posts: [] };
  const add = (id: string, tool: ToolKey, dep: boolean) => {
    if (!idOk(id)) return;
    const m = facts.models.find((x) => x.id === id) ?? facts.models[facts.models.push({ id, tools: [] }) - 1];
    if (!m.tools.includes(tool)) m.tools.push(tool);
    if (dep) m.dep = true;
  };
  const work: Work = { left: WORK };
  for (const k of TOOL_KEYS) {
    const spec = TOOL_SPECS[k], op = spec.path.map((p) => own(own(paths, p), "post")).find(isObj);
    if (op) facts.tools[k] = readTool(new Reader(doc, 60_000, work), k, op, add);
  }
  for (const id of enumOf(own(own(own(doc, "components"), "schemas"),
    "RealtimeModel") as Obj)) if (/^eleven_realtime_/.test(id)) add(id, "agent", false);
  for (const path of names.slice(0, 5000)) {
    const op = own(own(paths, path), "post");
    if (!isObj(op) || path.length > 200) continue;
    if (work.left < 0) return { why: "mô tả nặng khác thường" };
    facts.posts.push(path);
    // Mỗi endpoint một bộ đếm riêng: một mô tả cố tình lồng vô tận chỉ làm hỏng chính nó.
    const got = toolFrom(new Reader(doc, 4000, work), paths, path, op, links);
    if (got && "tool" in got && facts.more.length < 40) facts.more.push(got.tool);
    if (got && "list" in got && facts.listed.length < 400) facts.listed.push(got.list);
  }
  return { ok: facts, count: names.length };
}
function readTool(r: Reader, k: ToolKey, op: Obj, add: (id: string, tool: ToolKey, dep: boolean) => void): SpecTool {
  const spec = TOOL_SPECS[k], body = bodyOf(r, op), fields = r.props(body ?? undefined);
  const query: Obj = {}, ps = own(op, "parameters");
  for (const p of Array.isArray(ps) ? ps.slice(0, 60) : []) if (own(p, "in") === "query") query[str(own(p,
    "name"))] = own(p, "schema") ?? null;
  const out: SpecTool = { formats: [], limits: {}, extras: [], odd: [],
    ...(own(op, "deprecated") === true ? { dep: true as const } : {}) };
  out.formats = [...new Set(enumOf(r.flat(own(query, "output_format") ?? own(fields,
    "output_format"))))].filter((f) => parseFormat(f)).slice(0, 60);
  if (spec.model) {
    const f = r.flat(own(fields, spec.model)), marks = own(f, "x-fern-enum");
    for (const id of enumOf(f)) add(id, k, own(own(marks, id), "deprecated") === true);
  }
  for (const [name, field, side, by = 1] of LIMITS[k] ?? []) {
    const f = r.flat(own(fields, field)), v = own(f, side);
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) out.limits[name] = v / by;
    if (side !== "minimum" && side !== "maximum") continue;
    for (const [id, lo, hi] of only(str(own(f, "description")))) {
      out.limits[`${name}@${id}`] = (side === "minimum" ? lo : hi) / by;
    }
  }
  for (const [name, field, re] of SAID[k] ?? []) {
    const m = re.exec(str(own(r.flat(own(fields, field)), "description")).slice(0, 4000)),
      v = Number(m?.[1].replace(/,/g, ""));
    if (v > 0) out.limits[name] = v;
  }
  const required = own(body, "required"), must = new Set(Array.isArray(required) ? required.map(str) : []);
  for (const [name, s] of [...Object.entries(fields), ...Object.entries(query)].slice(0, 200)) {
    if (spec.known.includes(name) || out.extras.length >= 30) continue;
    const c = controlOf(name, r.flat(s), must.has(name));
    // Tùy chọn của công cụ có sẵn đi cùng lời gọi dưới dạng JSON, nên một tệp phụ chưa có đường đi.
    if ("ok" in c && c.ok.kind === "file") out.odd.push({ name, why: "tệp phụ, chưa gửi kèm được" });
    else if ("ok" in c) out.extras.push({ ...c.ok, ...(Object.hasOwn(fields, name) ? {} : { query: true as const }) });
    else if ("why" in c) out.odd.push({ name: plain(name, 60), why: c.why });
  }
  return out;
}

// ---- trang model của tài liệu ----
const MONTHS = "january february march april may june july august september october november december".split(" ");
const dayOf = (s: string): string | undefined => {
  const m = /([A-Za-z]+) (\d{1,2}), (\d{4})/.exec(s), i = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return m && i >= 0 ? `${m[3]}-${String(i + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}` : undefined;
};
const ticks = (cell: string) => [...cell.matchAll(/`([^`\s]{1,64})`/g)].map((m) => m[1]);

export function readDocs(page: string): Read<Facts> {
  const text = page.replace(/\r/g, ""), by = new Map<string, ModelFact>();
  const of = (id: string) => { const m = by.get(id) ?? { id, tools: [] }; by.set(id, m); return m; };
  let head: string[] = [], rows = 0;
  for (const line of text.split("\n")) {
    if (!line.startsWith("|")) { head = []; continue; }
    const cells = line.slice(1).replace(/\|\s*$/, "").split("|").map((c) => c.trim().slice(0, 2000));
    if (!head.length) { head = cells.map((c) => c.toLowerCase()); continue; }
    if (cells.every((c) => /^:?-+:?$/.test(c)) || !/^model id/.test(head[0])) continue;
    const id = ticks(cells[0])[0];
    if (!idOk(id)) continue;
    rows++;
    const m = of(id), cell = (re: RegExp) => { const i = head.findIndex((h) => re.test(h));
      return i > 0 ? cells[i] ?? "" : null; };
    const about = cell(/^description/), langs = cell(/^languages/), heir = cell(/replacement/),
      limit = cell(/character limit/);
    if (heir !== null) { m.dep = true; const to = ticks(heir).find(idOk); if (to) m.heir = to; }
    if (about) {
      const next = /succeeded by `([^`]+)`/i.exec(about)?.[1];
      if (idOk(next)) m.heir ??= next;
      if (PREVIEW.test(about)) m.preview = true;
    }
    if (langs && !/and more|\d\+/.test(langs)) {
      const l = ticks(langs), base = l.find((x) => by.has(x)), codes = l.filter((x) => LANG.test(x));
      // "Mọi ngôn ngữ của model X, thêm hu, no, vi": cộng với danh sách của X, không đọc được X thì bỏ qua.
      if (codes.length && (!/plus|all /i.test(langs) || (base && by.get(base)?.langs))) {
        m.langs = [...new Set([...(base ? by.get(base)?.langs ?? [] : []), ...codes])];
      }
    }
    const max = Number(limit?.replace(/[^\d]/g, ""));
    if (max > 0) m.max = max;
  }
  if (rows < 8) return { why: `chỉ đọc được ${rows} dòng bảng model` };
  const flat = text.replace(/\n>? ?/g, " ").replace(/\*\*/g, "");
  const gone = new RegExp("`([^`\\s]{2,64})` model[^`.]{0,120}?(will be|was|has been|were) removed on"
    + " ([A-Z][a-z]+ \\d{1,2}, \\d{4})", "g");
  for (const m of flat.matchAll(gone)) {
    if (!idOk(m[1])) continue;
    const f = of(m[1]), day = dayOf(m[3]);
    if (day) f.endsOn = day;
    f.dep = true;
    if (m[2] !== "will be") f.removed = true;
  }
  // Model chép lời chỉ có ở trang này: mọi mã scribe_ được nhắc tới, và phần riêng của nó nói biết tiếng nào.
  const parts = text.split(/\n(?=## )/);
  for (const m of flat.matchAll(/`(scribe_[a-z0-9_.]{2,50})`/g)) if (idOk(m[1])) of(m[1]);
  for (const f of by.values()) {
    if (f.id.startsWith("scribe_")) f.tools = [isLive(f.id) ? "live" : "stt"];
    const own1 = parts.find((p) => p.slice(3, 80).split("\n")[0].toLowerCase().replace(/[^a-z0-9]/g,
      "") === f.id.replace(/[^a-z0-9]/g, ""));
    if (!own1) continue;
    f.name ??= plain(own1.slice(3).split("\n")[0], 60);
    if (/available in elevenagents only/i.test(own1)) f.tools = [];
    const states = [/\bVietnamese\b/.test(own1) ? "vi" : "", /\bEnglish\b/.test(own1) ? "en" : ""].filter(Boolean);
    if (states.length && !f.langs) f.states = states;
  }
  return { ok: { models: [...by.values()] }, count: by.size };
}

// ---- mô tả kênh trực tiếp ----
export function readLive(text: string): Read<LiveFacts> {
  const doc = json(text), channels = own(doc, "channels");
  if (!isObj(doc) || !isObj(channels)) return { why: "không phải mô tả kênh dạng JSON" };
  const name = Object.keys(channels).find((k) => k.endsWith("/speech-to-text/realtime"));
  if (!name) return { why: "không có kênh chép lời trực tiếp" };
  const r = new Reader(doc), fields = r.props(own(own(own(own(channels, name), "bindings"), "ws"), "query"));
  const field = r.flat(own(fields, "model_id")), marks = own(field, "x-fern-enum");
  const models = enumOf(field).filter(idOk).map((id): ModelFact => ({ id, tools: ["live"],
    ...(own(own(marks, id), "deprecated") === true ? { dep: true as const } : {}) }));
  if (!models.length) return { why: "không thấy model chép lời trực tiếp nào" };
  return { ok: { models, strategies: enumOf(r.flat(own(fields, "commit_strategy"))).slice(0, 20),
    params: Object.keys(fields).slice(0, 100) },
    count: models.length };
}
export type { Cond, Desc, Listed, Param };
