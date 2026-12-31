// Từ một trường trong mô tả API thành một ô nhập, và từ một endpoint mới thành một công cụ chạy được. Mô tả là dữ liệu
// của bên ngoài: chỉ nhận những dạng đã liệt kê ở đây, thứ gì lạ thì không đưa ra và nói lý do.
import type { Control, MoreTool } from "../../types/speechfollow";
import { FIELD_EN, FIELD_LABEL, TOOL_SPECS, banned } from "./tools";

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Obj = { [k: string]: Json };
export const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const own = (o: Obj | null | undefined, k: string): Json | undefined => (o && Object.hasOwn(o, k) ? o[k] : undefined);
export const str = (x: unknown): string => (typeof x === "string" ? x : "");
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Chữ của hãng thành chữ thường một dòng: không ký tự điều khiển hay đảo chiều, không HTML, Markdown hay liên kết. */
export function plain(raw: unknown, max: number): string {
  let s = str(raw).slice(0, 4000).normalize("NFC").replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ");
  s = s.replace(/!?\[([^\]]{0,200})\]\([^)]{0,500}\)/g, "$1").replace(/<[^>]{0,500}>?/g, " ")
    .replace(/\b(?:https?|ftp|javascript|data):\S*/gi, " ").replace(/\bwww\.\S+/gi, " ").replace(/[`*#<>|\\]+/g, " ");
  s = s.replace(/\s+/g, " ").replace(/ ([.,;:])/g, "$1").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1), at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[,;:. ]+$/, "")}…`;
}
export const human = (name: string) => { const s = name.replace(/_/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1); };

// ---- đọc lược đồ ----
/** Số việc còn được làm cho cả bản mô tả: nhiều endpoint nặng cộng lại cũng không treo được máy chủ. */
export type Work = { left: number };
/** Đọc lược đồ có giới hạn: vòng tham chiếu, lồng sâu hay quá nhiều nút thì dừng, không treo máy. */
export class Reader {
  nodes = 0;
  constructor(private root: Obj, private max = 60_000, private all: Work = { left: max }) {}
  /** Bỏ lớp $ref, và lớp "hoặc null". Quá giới hạn hoặc không đọc được: null. */
  flat(s: Json | undefined, depth = 0): Obj | null {
    if (!isObj(s) || depth > 12 || ++this.nodes > this.max || --this.all.left < 0) return null;
    const ref = own(s, "$ref");
    if (typeof ref === "string") {
      let at: Json | undefined = this.root;
      if (!ref.startsWith("#/") || ref.length > 300) return null;
      for (const p of ref.slice(2).split("/")) at = isObj(at) ? own(at, p.replace(/~1/g, "/").replace(/~0/g, "~"))
        : undefined;
      const hit = this.flat(at, depth + 1);
      return hit && own(s, "description") ? { ...hit, description: s.description } : hit;
    }
    for (const k of ["anyOf", "oneOf", "allOf"] as const) {
      const l = own(s, k);
      if (!Array.isArray(l) || l.length > 60) continue;
      const real = l.filter((x) => !(isObj(x) && own(x, "type") === "null"));
      const { [k]: _, ...rest } = s;
      if (real.length === 1) { const in1 = this.flat(real[0], depth + 1); return in1 && { ...in1, ...rest }; }
      // Một danh sách gợi ý và một ô tự do (enum hoặc chuỗi bất kỳ): lấy danh sách.
      const enums = real.map((x) => this.flat(x, depth + 1)).filter((x) => Array.isArray(own(x, "enum")));
      if (enums.length) return { ...enums[0], ...rest, enum: enums.flatMap((x) => own(x, "enum") as Json[]).slice(0,
        2000) };
    }
    return s;
  }
  props(s: Json | undefined): Obj {
    const p = own(this.flat(s), "properties");
    if (!isObj(p)) return {};
    // Đếm tên trường cũng tốn việc: một đối tượng trăm nghìn trường không được đọc lại ở mỗi endpoint.
    this.all.left -= Object.keys(p).length;
    return this.all.left < 0 ? {} : p;
  }
}
/** Tên trường dùng được làm khóa: không dấu, không phải tên có sẵn của đối tượng. */
export const fieldOk = (name: string) => /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(name) && !(name in {});

// ---- điều kiện theo model: chỉ đọc từ vài mẫu câu cố định ----
export type Cond = { only?: string; not?: string };
const END = "(?=[.;](?:\\s|$)|$)";
const ONLY = new RegExp("(?<!not )\\b(?:only (?:usable|available|supported) (?:with|by|for)|supported (?:only )?by"
  + `|requires) (.{2,160}?)${END}`, "i");
const NOT = new RegExp(`\\bnot supported (?:with|by|for) (.{2,160}?)${END}`, "i");
export function condOf(desc: string): Cond | undefined {
  const s = desc.slice(0, 2000).replace(/\s+/g, " ");
  const only = ONLY.exec(s)?.[1], not = NOT.exec(s)?.[1];
  return only || not ? { ...(only ? { only } : {}), ...(not ? { not } : {}) } : undefined;
}
/** Mã model được nhắc trong một đoạn chữ: theo mã, hoặc theo tên ("Voice Changer v2 models"), tên dài khớp trước. */
export function modelsIn(text: string, all: { id: string; name: string }[]): string[] {
  const out = new Set<string>(), ids = new Set(all.map((m) => m.id));
  for (const m of text.matchAll(/[a-z0-9]+(?:_[a-z0-9.]+)+/g)) { const id = m[0].replace(/\.$/, "");
    if (ids.has(id)) out.add(id); }
  let rest = ` ${text.toLowerCase().replace(/[^a-z0-9.]+/g, " ")} `;
  const names = all.map((m) => ({ id: m.id,
    n: ` ${m.name.toLowerCase().replace(/^eleven /, "").replace(/[^a-z0-9.]+/g, " ").trim()} ` }));
  for (const { id, n } of names.sort((a, b) => b.n.length - a.n.length)) {
    if (n.length > 5 && rest.includes(n)) { out.add(id); rest = rest.replaceAll(n, " | "); }
  }
  return [...out];
}

// ---- một trường thành một ô nhập ----
/** Trường đọc được: điều kiện theo model còn ở dạng chữ, giải khi dựng danh mục (lúc đó mới biết hết tên model). */
export type Param = Omit<Control, "isNew" | "models"> & { cond?: Cond;
  /** Gửi trên địa chỉ, không phải trong thân yêu cầu. */
  query?: true };
type Made = { ok: Param } | { fixed: string | number | boolean } | { why: string };
const bad = (why: string): Made => ({ why });
const clean = (v: Json): v is string => typeof v === "string" && v.length > 0 && v.length <= 60 && plain(v, 60) === v;
const LINKED = /\bhttps?\b|\b(?:url|uri)s?\b|\b(?:public|direct|download) links?\b|\blinks? (?:to|of) (?:the|an?)\b/i;
const ACCEPT: [RegExp, string][] = [[/video/i, "video/*"], [/audio|voice|speech|song|music/i, "audio/*,video/*"],
  [/image|photo|picture/i, "image/*"]];

export function controlOf(name: string, raw: Obj | null, required: boolean): Made {
  if (!raw) return bad("không đọc được kiểu của trường");
  if (!fieldOk(name)) return bad("tên trường không hợp lệ");
  if (banned(name)) return bad("trường không được phép dùng");
  const text = str(own(raw, "description")), type = own(raw, "type"), def = own(raw, "default"),
    list = own(raw, "enum");
  if (own(raw, "deprecated") === true || /^\s*[[(]deprecated/i.test(text)) return bad("trường hãng sắp bỏ");
  if (own(raw, "x-fern-ignore") === true) return bad("hãng chưa công bố trường này");
  const gate = /\bonly (?:meaningful|used|valid|applies|applicable)\b[^.]{0,80}?`([a-z_]+)`/i.exec(text);
  if (gate && banned(gate[1])) return bad("chỉ có nghĩa cùng một trường không được phép dùng");
  if (Object.hasOwn(raw, "const")) {
    const c = raw.const;
    return clean(c) || finite(c) || typeof c === "boolean" ? { fixed: c as string | number | boolean }
      : bad("giá trị cố định không dùng được");
  }
  const lab = Object.hasOwn(FIELD_LABEL, name) ? FIELD_LABEL[name] : null;
  const help = plain(text, 240) || undefined, en = { label: lab ? FIELD_EN[name] : plain(human(name), 60), help };
  const base = { name, label: lab?.vi ?? en.label, en, ...(help ? { help } : {}), required };
  const cond = condOf(text), more = cond ? { cond } : {};
  if (name === "voice_id") return { ok: { ...base, kind: "voice" } };
  if (Array.isArray(list)) {
    if (list.length === 1 && clean(list[0])) return { fixed: list[0] };
    if (list.length < 2 || list.length > 60) return bad("số lựa chọn ngoài mức 2 đến 60");
    if (!list.every(clean) || new Set(list).size !== list.length) return bad("lựa chọn không phải chữ thường");
    if (def !== undefined && def !== null
      && !(list as Json[]).includes(def)) return bad("giá trị mặc định nằm ngoài các lựa chọn");
    const options = (list as string[]).map((value) => ({ value, label: lab?.opts?.[value] ?? human(value) }));
    return { ok: { ...base, kind: "choice", options, ...(typeof def === "string" ? { def } : {}), ...more } };
  }
  if (type === "boolean") return { ok: { ...base, kind: "toggle", ...(typeof def === "boolean" ? { def } : {}),
    ...more } };
  if (type === "integer" || type === "number") {
    const lo = own(raw, "minimum") ?? own(raw, "exclusiveMinimum"), hi = own(raw, "maximum") ?? own(raw,
      "exclusiveMaximum");
    if (!finite(lo) || !finite(hi)) return bad("số không có đủ hai đầu giới hạn");
    if (lo >= hi) return bad("giới hạn số không hợp lệ");
    const span = hi - lo, step = type === "integer" ? 1 : span <= 2 ? 0.01 : span <= 20 ? 0.1 : span <= 200 ? 0.5 : 1;
    const min = own(raw, "minimum") === undefined ? round(lo + step) : lo,
      max = own(raw, "maximum") === undefined ? round(hi - step) : hi;
    if (def !== undefined && def !== null && (!finite(def) || def < min
      || def > max)) return bad("giá trị mặc định nằm ngoài giới hạn");
    return { ok: { ...base, kind: span <= 1000 ? "range" : "number", min, max, step, ...(finite(def) ? { def } : {}),
      ...more } };
  }
  if (type === "string") {
    // Chữ mà hãng coi là địa chỉ để tự tải về: dù tên trường là gì cũng không cho người dùng trỏ máy của hãng đi đâu.
    if (/^(?:uri|url|iri|hostname|ipv)/i.test(str(own(raw, "format"))) || LINKED.test(text.slice(0, 2000))) {
      return bad("trường không được phép dùng");
    }
    if (own(raw, "format") === "binary") {
      const accept = ACCEPT.find(([re]) => re.test(`${name} ${text.slice(0, 200)}`))?.[1];
      return { ok: { ...base, kind: "file", maxMB: 100, ...(accept ? { accept } : {}), ...more } };
    }
    const max = own(raw, "maxLength"), min = own(raw, "minLength");
    if (!finite(max) || max < 1 || max > 100_000) return bad("ô chữ không có giới hạn độ dài");
    const low = finite(min) && min > 0 && min <= max ? { min } : {};
    const own1 = typeof def === "string" && def.length <= max && def === plain(def, 200) ? { def } : {};
    return { ok: { ...base, kind: max <= 200 ? "text" : "longText", maxLength: max, ...low, ...own1, ...more } };
  }
  return bad(type === "array" ? "danh sách không dựng được thành ô nhập" : "kiểu dữ liệu không dựng được thành ô nhập");
}
const round = (n: number) => Math.round(n * 1e6) / 1e6;

// ---- một endpoint mới thành một công cụ ----
export type Job = { id: string; done: string[]; bad: string[];
  /** Lấy kết quả ở đường dẫn con của chính hãng; không có thì kết quả là một liên kết trong câu trả lời. */
  fetch?: string };
export type Desc = { id: string; ver: string; path: string; name: string; desc: string; form: boolean; params: Param[];
  query: string[];
  fixed: Record<string, string | number | boolean>; gives: MoreTool["gives"]; job?: Job;
  /** Mô tả không đòi trường nào: phải có ít nhất một tệp hoặc một đoạn chữ. */
  some?: true };
export type Listed = { id: string; path: string; name: string; desc: string; why: string; denied?: true };

const PATH_RE = /^\/v1\/[a-z0-9-]+(?:\/(?:[a-z0-9-]+|\{voice_id\})){0,4}$/;
const DENY = ["webhook", "workspace", "billing", "subscription", "user", "member", "invite", "key", "secret", "token",
  "share",
  "permission", "usage", "history", "phone", "sip", "agent", "convai", "reception", "support", "production", "flow",
    "asset", "studio",
  "fine-tun", "finetun", "delete", "archive", "publish", "consent", "order", "voices", "dictionar", "payment",
    "account"];
const ACTS = /\b(?:delete|revoke|invite|purchase|subscribe|archive|publish|transfer|pay|grant|rotate)s?\b/i;
/** Tên gọi trong mã của hãng nói việc nó làm, kể cả khi tên hiện ra nghe vô hại. */
const DOES =
  /\b(?:delete|destroy|erase|wipe|reset|revoke|rotate|cancel|upgrade|downgrade|invite|send|email|outbound)\b/i;
/** Mô tả nói endpoint xóa hay đổi thứ của cả tài khoản, đụng tới khóa, gói, hay liên lạc với người ngoài. */
const THINGS = "(?:accounts?|workspaces?|voices?|projects?|items?|histor(?:y|ies)|members?|users?|librar(?:y|ies)"
  + "|dictionar(?:y|ies)|files?)\\b";
const HARM = [
  new RegExp(`\\b(?:delet|eras|wip|revok|rotat|overwrit|cancel)\\w*\\b[^.]{0,60}?\\b${THINGS}`, "i"),
  // "Removes background noise from the voice" là việc bình thường; "Removes every voice" thì không.
  new RegExp("\\b(?:remov|clear|reset|transfer)(?:e?s|ing)?\\s(?:all|every|each|your|the|an?|this)\\b[^.]{0,30}?"
    + `\\b${THINGS}`, "i"),
  /\b(?:up|down)grad\w*\b[^.]{0,40}\b(?:plan|subscription|tier)\b/i,
  /\bapi[ -]?keys?\b|\b(?:password|credential|invoice|payment)s?\b/i,
  /\boutbound\b|\bphone (?:call|number)s?\b|\be-?mails?\b|\bsms\b|\bcontacts\b/i,
];
const VARIANT = /\/(?:stream|with-timestamps|detailed|stream-input|multi-stream-input)(?:\/|$)/;
const KNOWN = new Set(Object.values(TOOL_SPECS).flatMap((t) => t.path));
/** Endpoint Synchro đã tự làm bằng cách khác, hoặc phần chuẩn bị của một công cụ đã có. */
const COVERED = new Set(["/v1/text-to-voice", "/v1/text-to-voice/create-previews", "/v1/dubbing/project",
  "/v1/music/plan",
  "/v1/audio-native/content"]);
const MIMES: [RegExp, MoreTool["gives"]][] = [[/^audio\//, "audio"], [/^video\//, "video"],
  [/^image\/(?:png|jpeg|webp|\*)$/, "image"],
  [/^application\/zip$/, "file"], [/^text\/plain$/, "text"]];
export const slug = (path: string) => path.replace(/^\/v1\//, "").replace(/\{(\w+)\}/g, "$1").replace(/[^a-z0-9]+/g,
  "-");
/** Dấu của một mô tả: đổi bất cứ gì trong biểu mẫu thì dấu đổi, trang đang mở phải tải lại. */
export function stamp(x: unknown): string {
  const s = JSON.stringify(x); let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return `${h.toString(36)}${s.length.toString(36)}`;
}

const SCALAR = new Set(["string", "number", "integer", "boolean"]);
function flatFacts(r: Reader, s: Obj): boolean {
  const all = Object.entries(r.props(s));
  if (!all.length || all.length > 40) return false;
  return all.every(([, v]) => {
    const f = r.flat(v), t = own(f, "type");
    if (SCALAR.has(str(t)) || Array.isArray(own(f, "enum"))) return true;
    const inner = Object.values(r.props(v));
    return t === "object" && inner.length > 0 && inner.length <= 40
      && inner.every((x) => SCALAR.has(str(own(r.flat(x), "type"))));
  });
}
const firstOk = (op: Obj): Obj => {
  const rs = own(op, "responses");
  for (const c of ["200", "201", "202"]) { const x = isObj(rs) ? own(own(rs, c) as Obj, "content") : null;
    if (isObj(x)) return x; }
  return {};
};
const BAD_STATUS = /fail|error|reject|cancel|expired|denied/i,
  DONE_STATUS = /^(?:completed?|done|ready|finished|succeeded|success|dubbed|converted)$/i;

/**
 * Xét một endpoint POST. links: kết quả nằm ở liên kết ngoài máy chủ API có được tải về không (LINK_PREFIXES).
 * Trả công cụ, hoặc lý do chỉ liệt kê, hoặc null khi không đáng liệt kê (biến thể, đã có trong Synchro).
 */
export function toolFrom(r: Reader, paths: Obj, path: string, op: Obj, links: boolean): { tool: Desc } | {
  list: Listed } | null {
  const name = plain(own(op, "summary"), 60) || human(slug(path).replace(/-/g, "_")),
    desc = plain(own(op, "description"), 240);
  const list = (why: string, denied?: true): { list: Listed } => ({ list: {
    id: slug(path).slice(0, 80), path: plain(path, 120), name, desc, why,
    ...(denied ? { denied } : {}) } });
  if (!PATH_RE.test(path) || path.split("{").length > 2) return list("đường dẫn không theo mẫu", true);
  if (KNOWN.has(path) || COVERED.has(path) || VARIANT.test(path)) return null;
  const tags = own(op, "tags"),
    said = `${path} ${Array.isArray(tags) ? tags.map(str).join(" ").slice(0, 500) : ""}`.toLowerCase();
  const code = str(own(op, "operationId")).slice(0, 200).replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[^A-Za-z]+/g, " "),
    about = str(own(op, "description")).slice(0, 4000).replace(/\s+/g, " ");
  if (DENY.some((w) => said.includes(w)) || [name, code].some((x) => ACTS.test(x) || DOES.test(x))
    || HARM.some((re) => re.test(about))) return list("đụng tới tài khoản dùng chung", true);
  if (own(op, "deprecated") === true) return list("hãng sắp bỏ");
  const body = own(own(op, "requestBody") as Obj, "content"), types = isObj(body) ? Object.keys(body) : [];
  const enc = types.find((t) => t === "application/json" || t === "multipart/form-data");
  if (!isObj(body) || !enc) return list("kiểu gửi lên không hỗ trợ");
  const schema = r.flat(own(own(body, enc) as Obj, "schema")), fields = r.props(schema ?? undefined);
  const need = own(schema, "required"), must = new Set(Array.isArray(need) ? need.slice(0, 200).map(str) : []);
  const params: Param[] = [], fixed: Desc["fixed"] = {}, query: string[] = [], names = Object.keys(fields);
  if (names.length > 30) return list("quá nhiều trường");
  for (const k of must) if (!names.includes(k)) return list("mô tả thiếu trường bắt buộc");
  const take = (k: string, s: Obj | null, required: boolean, inQuery: boolean): string | null => {
    const c = controlOf(k, s, required);
    if ("why" in c) return required ? `trường bắt buộc "${plain(k, 40)}": ${c.why}` : null;
    if (inQuery) query.push(k);
    if ("fixed" in c) fixed[k] = c.fixed; else params.push(c.ok);
    return null;
  };
  for (const k of names) { const e = take(k, r.flat(fields[k]), must.has(k), false); if (e) return list(e); }
  const extra = own(op, "parameters");
  for (const p of Array.isArray(extra) ? extra.slice(0, 40) : []) {
    const q = r.flat(p), k = str(own(q, "name"));
    if (!q || own(q, "in") === "header" || (own(q, "in") === "path" && k === "voice_id")) continue;
    const e = take(k, r.flat(own(q, "schema")), own(q, "required") === true, true);
    if (e) return list(e);
  }
  if (path.includes("{voice_id}")) params.unshift(voiceField());
  const ans = firstOk(op), mime = Object.keys(ans).filter((t) => t !== "application/json");
  const kind = mime.length ? MIMES.find(([re]) => re.test(mime[0]))?.[1] : undefined;
  let gives = kind, job: Job | undefined;
  if (!kind) {
    const out = r.flat(own(own(ans, "application/json") as Obj, "schema"));
    if (!out) return list("không rõ câu trả lời");
    const found = jobOf(r, paths, path, out);
    if (found) {
      job = found.job; gives = found.gives;
      if (!job.fetch && !links) return list("kết quả nằm ở liên kết ngoài máy chủ ElevenLabs");
    } else if (flatFacts(r, out)) gives = "facts";
    else return list("câu trả lời không phải tệp hay bảng thông tin nhỏ");
  }
  const some = !must.size && !params.some((p) => p.required);
  if (some && !params.some((p) => p.kind === "file" || p.kind === "text"
    || p.kind === "longText")) return list("không có gì để nhập");
  const tool = { path, name, desc, form: enc !== "application/json", params, query, fixed, gives: gives!,
    ...(job ? { job } : {}),
    ...(some ? { some: true as const } : {}) };
  return { tool: { id: slug(path).slice(0, 80), ver: stamp(tool), ...tool } };
}
const voiceField = (): Param => ({ name: "voice_id", label: "Giọng", en: { label: "Voice" }, kind: "voice",
  required: true });

function jobOf(r: Reader, paths: Obj, path: string, out: Obj): { job: Job; gives: MoreTool["gives"] } | null {
  const fields = r.props(out), status = own(r.flat(own(fields, "status")), "enum");
  const id = Object.keys(fields).find((k) => /^[a-z_]{1,40}_id$/.test(k) && isObj(own(paths, `${path}/{${k}}`)));
  if (!id || !Array.isArray(status) || status.length > 60) return null;
  const states = status.map(str), done = states.filter((s) => DONE_STATUS.test(s)),
    fails = states.filter((s) => BAD_STATUS.test(s));
  if (!done.length) return null;
  // Kết quả tải ở một đường dẫn con của chính hãng thì chắc chắn hơn một liên kết.
  for (const [p, item] of Object.entries(paths)) {
    if (!p.startsWith(`${path}/{${id}}/`) || !/^[a-z-]+$/.test(p.slice(path.length + id.length + 4))) continue;
    const get = own(item as Obj, "get"), mime = isObj(get) ? Object.keys(firstOk(get))[0] ?? "" : "";
    const g = MIMES.find(([re]) => re.test(mime))?.[1];
    if (g) return { job: { id, done, bad: fails, fetch: p.slice(path.length + id.length + 4) }, gives: g };
  }
  return { job: { id, done, bad: fails }, gives: /video|lipsync/.test(path) ? "video" : "audio" };
}

// ---- kiểm giá trị người dùng gửi ----
export type Values = Record<string, string | number | boolean>;
/** Kiểm từng giá trị theo mô tả đã lưu. Trường lạ là lỗi, không phải bỏ qua: trang không bao giờ gửi thừa. */
export function checkValues(params: Param[], raw: unknown, files: string[]): { ok: Values } | { field: string;
  why: string } {
  if (!isObj(raw) || Object.keys(raw).length > 60) return { field: "", why: "Dữ liệu gửi lên không đọc được." };
  const out: Values = {};
  const by = new Map(params.map((p) => [p.name, p]));
  for (const k of [...Object.keys(raw), ...files]) if (!by.has(k)) return {
    field: plain(k, 60), why: "Công cụ này không có trường đó." };
  for (const f of files) if (by.get(f)!.kind !== "file") return { field: f, why: "Trường này không nhận tệp." };
  for (const p of params) {
    const v = own(raw, p.name), none = v === undefined || v === null || v === "";
    if (p.kind === "file") {
      if (v !== undefined) return { field: p.name, why: "Trường này cần một tệp." };
      if (p.required && !files.includes(p.name)) return { field: p.name, why: "Cần chọn một tệp." };
      continue;
    }
    if (none) { if (p.required) return { field: p.name, why: "Ô này không được để trống." }; continue; }
    const why = valueBad(p, v);
    if (why) return { field: p.name, why };
    out[p.name] = v as string;
  }
  return { ok: out };
}
/** Lý do một giá trị không hợp với ô của nó, hoặc null. */
export function valueBad(p: Pick<Param, "kind" | "min" | "max" | "step" | "maxLength" | "options">,
  v: Json | undefined): string | null {
  if (p.kind === "toggle") return typeof v === "boolean" ? null : "Ô này chỉ nhận bật hoặc tắt.";
  if (p.kind === "range" || p.kind === "number") {
    if (!finite(v)) return "Ô này cần một số.";
    if (v < p.min! || v > p.max!) return `Số phải từ ${p.min} đến ${p.max}.`;
    return p.step === 1 && !Number.isInteger(v) ? "Ô này cần số nguyên." : null;
  }
  if (typeof v !== "string") return "Ô này cần chữ.";
  if (p.kind === "choice") return p.options!.some((o) => o.value === v) ? null : "Lựa chọn này không có.";
  if (p.kind === "voice") return /^[A-Za-z0-9]{10,40}$/.test(v) ? null : "Mã giọng không hợp lệ.";
  if (v.length > (p.maxLength ?? 0)) return `Tối đa ${p.maxLength} ký tự.`;
  return p.min && v.trim().length < p.min ? `Cần ít nhất ${p.min} ký tự.` : null;
}
