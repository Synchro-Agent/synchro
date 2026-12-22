// Đội hình model ở bộ chọn model: mỗi hãng chỉ hiện vài bậc đang dùng (nhẹ → chuẩn → khó), như ứng dụng
// của chính hãng, thay vì mọi model gói hay khóa API trả về. Dùng chung cho trình duyệt và kiểm thử; chế độ
// Tự động ở máy chủ vẫn chọn trên cả danh mục.
//  - Mỗi hãng có các ô (slot) theo bậc; dòng model vào ô theo chữ trong mã ("haiku", "luna", "hydrogen"…).
//  - Mỗi ô giữ một model, xét lần lượt: người dùng dùng được (không khóa, không hết hạn mức) trước; dòng chính
//    của bậc (Luna, Helium…) trước dòng phụ cùng ô (mini, flash…), dòng phụ trước dòng lạ chỉ vào ô theo
//    hạng chung; rồi số phiên bản; rồi thứ tự chữ trong ô, là thứ tự đời (Helium trước Hydrogen); rồi bản chính trước
//    bản phụ và bản xem trước của nó (Helium trước Helium Lite); rồi ngày ra mắt / lần đầu thấy.
//    Tên không ghi số ("gemini-helium") coi như cùng đời với dòng nó thay, nên không thua vì thiếu số.
//    Không dựa vào thứ tự hãng liệt kê: API Gemini không xếp theo đời và sổ model có thể ghi cùng một
//    ngày cho mọi model của một lần đọc. Model mới vì thế THAY model cùng ô, không xếp thêm vào cuối.
//  - Model hãng ra sau (late: không thuộc danh sách nền của sổ model) có chữ chỉ hạng và đời chính lớn hơn dòng chính
//    của ô thì giữ ô đó ("gemini-5-pro" thay Gemini 4 Carbon). Cùng đời thì không: "gpt-6.2-mini" chỉ là bản rẻ hơn.
//  - Dòng lạ không cho biết hạng (tên mới, hay "gpt-7" trống) thì không được đẩy ai ra: đoán sai là giấu mất model
//    chuẩn. Nó đứng thành một dòng thêm chừng nào còn mới hơn model chuẩn, mỗi hãng nhiều nhất một dòng như vậy.
//  - Mọi model đang mang nhãn "Mới" mà không giữ ô cũng là dòng thêm: đã báo "có model mới" thì phải thấy ngay ở danh
//    sách chính. Trừ khi bản mới hơn cùng dòng đã hiện.
//  - Model còn lại (đời cũ, bản phụ, model điều phối…) vẫn chọn được qua "Xem tất cả model"; model đang
//    chọn luôn hiện.
import { vendorOf } from "./catalog";
import {
  codeOnly, compareModels, familyKey, knownTier, modelFamily, OPEN_WEIGHT, orchestratorOnly, parseId, successorLine,
  tierOf, versionCmp, type Tier,
} from "./modelrules";

/** late: hãng ra sau khi sổ model đã có danh sách nền của hãng (server/modelreg.ts), không hết như isNew. */
export type LineupModel = {
  key: string; id: string; name: string; since?: number; blockedUntil?: number; isNew?: boolean; late?: boolean;
};
/**
 * words: dòng chính của bậc, theo thứ tự đời (tên đời mới đứng trước, thắng khi cùng phiên bản hay không ghi số);
 * alt: dòng phụ cùng bậc, chỉ thắng khi không có dòng chính; base: dòng chính không có chữ chỉ bậc (Grok);
 * tier: hạng chung, dùng cho dòng model lạ của hãng.
 */
type Slot = { id: string; words: string[]; alt?: string[]; base?: boolean; tier?: Tier };
/** hide: dòng đã biết nhưng không thuộc đội hình chính của hãng (chỉ hiện ở "Xem tất cả model"). */
type VendorLineup = { slots: Slot[]; hide?: string[] };

// Thứ tự ô là thứ tự hiện, từ việc nhẹ đến việc khó. Chỉ sửa khi hãng đổi cách đặt tên bậc;
// đời mới của một dòng đã có thì tự thay bản cũ.
export const LINEUPS: Record<string, VendorLineup> = {
  anthropic: { slots: [
    { id: "light", words: ["haiku"], tier: "fast" },
    { id: "standard", words: ["sonnet"], tier: "balanced" },
    { id: "hard", words: ["opus"], tier: "strong" },
    { id: "frontier", words: ["fable", "mythos"] },
  ] },
  // Terra là bản phụ giữa các bậc, ứng dụng của hãng không đưa vào đội hình chính.
  openai: { slots: [
    { id: "light", words: ["luna"], alt: ["mini", "nano"], tier: "fast" },
    { id: "standard", words: ["sol"], tier: "balanced" },
    { id: "hard", words: ["astra"], alt: ["pro"], tier: "strong" },
  ], hide: ["terra"] },
  // Helium thay Hydrogen (nhẹ), Neon thay Argon (chuẩn), Carbon (khó). Flash / Pro đời trước là dòng phụ cùng ô.
  google: { slots: [
    { id: "light", words: ["helium", "hydrogen"], alt: ["flash", "lite"], tier: "fast" },
    { id: "standard", words: ["neon", "argon"], tier: "balanced" },
    { id: "hard", words: ["carbon"], alt: ["pro", "ultra"], tier: "strong" },
  ] },
  xai: { slots: [
    { id: "light", words: ["fast", "mini"], tier: "fast" },
    { id: "standard", words: [], base: true, tier: "balanced" },
    { id: "heavy", words: ["heavy"], tier: "strong" },
  ] },
  deepseek: { slots: [
    { id: "light", words: ["flash"], tier: "fast" },
    { id: "standard", words: ["chat"], tier: "balanced" },
    { id: "hard", words: ["pro", "reasoner"], tier: "strong" },
  ] },
};
/**
 * Ô của model chỉ viết code (grok-build, codex…) ở nhóm chạy trong agent viết code của hãng: chỉ có ở Synchro Code,
 * đứng đầu vì Code ưu tiên nó. Nhóm khóa API thì model code vào đúng ô bậc của hãng (codex-mini → nhẹ, codex-max →
 * khó) để đội hình ở Code vẫn có đủ bậc như ở chat.
 */
const CODE_SLOT = "code";
// Chữ chỉ "model viết code" trong tên dòng: bỏ khi xếp model code vào ô bậc ("gpt-codex-mini" xếp theo "mini").
const CODE_WORDS = new Set(["build", "codex", "coder", "code", "codestral", "devstral"]);
// Tên hãng đứng đầu mã và chữ chỉ cách chạy (không phải bậc) bị bỏ khi xếp ô:
// "grok-4.20-reasoning" là dòng chính của Grok, "claude-opus-4-6-thinking" vẫn là Opus.
const PREFIX = new Set(["claude", "gpt", "gemini", "grok", "deepseek"]);
const QUALIFIERS = new Set(["reasoning", "non", "thinking", "multi", "agent"]);
// Bản phụ cho một việc riêng (bảo mật, tắt suy luận, nhiều tác tử) của mọi hãng: cùng bậc nhưng không phải
// bản ứng dụng của hãng đưa ra cho việc chung, nên chỉ ở "Xem tất cả model".
const SIDE = ["cyber", "non-reasoning", "multi-agent"];
// Hạng của cách vào ô: dòng chính, dòng phụ, dòng lạ vào theo hạng chung.
const MAIN = 0, ALT = 1, BY_TIER = 2;
// Dòng phụ đời mới giữ ô của dòng chính: đứng sau mọi tên có trong ô khi trùng số phiên bản.
const LAST_WORD = 99;

/**
 * Hãng thật của một mã model theo tên (model Claude / GPT mà gói Google cung cấp kèm qua Antigravity).
 * "open": model mã nguồn mở (GPT-OSS, Llama…), không thuộc đội hình hãng nào. Không nhận ra thì null.
 */
export function realVendor(id: string): string | null {
  const s = id.toLowerCase().split("/").pop() ?? "";
  if (OPEN_WEIGHT.test(s)) return "open";
  if (/^claude-/.test(s)) return "anthropic";
  if (/^(gpt-|chatgpt|o\d)/.test(s)) return "openai";
  if (/^gemini-/.test(s)) return "google";
  if (/^grok-/.test(s)) return "xai";
  if (/^deepseek-/.test(s)) return "deepseek";
  return null;
}

/**
 * cd: 1 khi là model riêng cho code xếp vào ô bậc (nhóm khóa API ở Code): thắng model thường cùng ô.
 * known: mã model cho biết hạng; false là dòng lạ, vào ô chuẩn chỉ vì không biết gì hơn.
 * side: số chữ thừa ngoài chữ của ô ("helium-lite", "astra-mini"): 0 là chính model của ô.
 */
type Place = { slot: string; via: number; word: number; cd: number; known: boolean; side: number };
/**
 * Ô của một model trong đội hình hãng và cách nó vào ô; null khi chỉ hiện ở "Xem tất cả model".
 * code: ở Synchro Code; agent: nhóm chạy trong agent viết code của hãng.
 */
function placeOf(m: { key: string; id: string; name?: string }, vendor: string, code: boolean,
  agent = false): Place | null {
  const t = LINEUPS[vendor];
  if (!t) return null;
  const p = parseId(m.id);
  if (p.alias || orchestratorOnly(m.id) || orchestratorOnly(m.name ?? "")) return null;
  const cd = codeOnly(m.key) ? 1 : 0;
  if (cd && (!code || agent)) return code ? { slot: CODE_SLOT, via: MAIN, word: 0, cd: 0, known: true, side: 0 } : null;
  const fam = `-${p.family}-`;
  if ([...SIDE, ...(t.hide ?? [])].some((h) => fam.includes(`-${h}-`))) return null;
  const words = p.family.split("-")
    .filter((w) => w && !PREFIX.has(w) && !QUALIFIERS.has(w) && !(cd && CODE_WORDS.has(w)));
  for (const [via, of] of [[MAIN, (s: Slot) => s.words], [ALT, (s: Slot) => s.alt ?? []]] as const) {
    for (const s of t.slots) {
      const word = of(s).findIndex((w) => words.includes(w));
      if (word >= 0) return { slot: s.id, via, word, cd, known: true, side: words.length - 1 };
    }
  }
  const base = words.length ? null : t.slots.find((s) => s.base);
  if (base) return { slot: base.id, via: MAIN, word: 0, cd, known: true, side: 0 };
  const tier = tierOf(m.key);
  const s = t.slots.find((x) => x.tier === tier);
  // Model code không có chữ chỉ bậc ("gpt-7-codex") là bậc chuẩn của hãng, như dòng chính không chữ bậc.
  const at = s ?? (cd ? t.slots.find((x) => x.tier === "balanced") : undefined);
  if (!at) return null;
  return { slot: at.id, via: s ? BY_TIER : MAIN, word: 0, cd, known: knownTier(m.key) !== null, side: words.length };
}
/** Ô của một model trong đội hình hãng, hoặc null khi chỉ hiện ở "Xem tất cả model". code: ở Synchro Code. */
export const slotOf = (m: { key: string; id: string; name?: string }, vendor: string, code = false, agent = false) =>
  placeOf(m, vendor, code, agent)?.slot ?? null;

const order = (vendor: string, slot: string) =>
  (slot === CODE_SLOT ? -1 : LINEUPS[vendor]?.slots.findIndex((s) => s.id === slot) ?? 0);

type At<T> = { m: T; i: number };
type Cand<T> = At<T> & { p: Place; use: number; ver: number[] };
/**
 * Phiên bản và cách vào ô để so trong một hãng, tính một lần trước khi so (so từng cặp với ngoại lệ thì kết quả đổi
 * theo thứ tự danh sách). Tên dòng chính không ghi số: cùng đời với dòng nó thay trong ô, không có thì đời của hãng.
 * Chỉ tính các đời mà hãng nói là được thay (successorLine): Hydrogen đời 5 ra sau Helium là model mới.
 */
function settle<T extends LineupModel>(cands: Cand<T>[]) {
  const top = (xs: Cand<T>[]) => xs.reduce<number[]>((v, x) => (versionCmp(x.ver, v) > 0 ? x.ver : v), []);
  const named = cands.filter((c) => c.p.via === MAIN && c.ver.length);
  for (const c of cands.filter((x) => x.p.via === MAIN && !x.ver.length)) {
    const prior = (x: Cand<T>) => x.p.slot === c.p.slot && x.p.word > c.p.word;
    const older = top(named.filter((x) => prior(x) && successorLine(x.m.id)));
    c.ver = older.length ? older : top(named.filter((x) => !prior(x))).slice(0, 1);
  }
  const mains = cands.filter((c) => c.p.via === MAIN);
  for (const c of cands) {
    if (c.p.via === MAIN || !c.m.late || !c.p.known || parseId(c.m.id).preview) continue;
    const now = top(mains.filter((x) => x.p.slot === c.p.slot));
    if (now.length && (c.ver[0] ?? 0) > now[0]) c.p = { ...c.p, via: MAIN, word: LAST_WORD };
  }
}
/** Bản giữ ô của mỗi ô (thứ tự xét ở đầu tệp), xếp theo thứ tự ô; phần còn lại trả về riêng. */
function pick<T extends LineupModel>(list: At<T>[], vendor: string, code: boolean, agent: boolean,
  ok: (k: string) => boolean) {
  const since = new Map(list.map(({ m }) => [m.key, m.since ?? null]));
  // 0: dùng được ngay; 1: hết hạn mức (tạm thời); 2: quản trị viên chưa cho phép.
  const access = (m: T) => (!ok(m.key) ? 2 : m.blockedUntil ? 1 : 0);
  const newer = (a: Cand<T>, b: Cand<T>) => (b.p.via - a.p.via) || versionCmp(a.ver, b.ver) || (b.p.word - a.p.word)
    || (b.p.side - a.p.side) || (Number(parseId(b.m.id).preview) - Number(parseId(a.m.id).preview))
    || compareModels(a.m.key, b.m.key, (k) => since.get(k) ?? null) || (b.i - a.i);
  const better = (a: Cand<T>, b: Cand<T>) => (b.use - a.use) || (a.p.cd - b.p.cd) || newer(a, b);
  const best = new Map<string, Cand<T>>();
  const cands: Cand<T>[] = [], rest: At<T>[] = [];
  for (const x of list) {
    const p = placeOf(x.m, vendor, code, agent);
    if (p) cands.push({ ...x, p, use: access(x.m), ver: parseId(x.m.id).version }); else rest.push(x);
  }
  settle(cands);
  for (const c of cands) {
    const cur = best.get(c.p.slot);
    if (!cur) { best.set(c.p.slot, c); continue; }
    if (better(c, cur) > 0) { rest.push(cur); best.set(c.p.slot, c); } else rest.push(c);
  }
  const main = [...best.entries()].sort((a, b) => order(vendor, a[0]) - order(vendor, b[0])).map(([, x]) => x);
  // Nhường ô cho bản mới hơn cùng dòng hay dòng hãng cho thay (Argon → Neon): bị thay thật, không phải vì khóa, hết hạn
  // mức hay một bản khác dòng thắng ô.
  const passed = new Set(cands.filter((c) => {
    const hold = best.get(c.p.slot)!;
    const heir = familyKey(hold.m.key) === familyKey(c.m.key) || successorLine(c.m.id) === modelFamily(hold.m.id);
    return hold !== c && heir && c.p.via === MAIN && hold.p.cd === c.p.cd && newer(hold, c) > 0;
  }).map((c) => c.m));
  return { main, rest, passed, line: unplaced(cands, main) };
}
/**
 * Dòng lạ không rõ hạng, hãng ra sau và mới hơn model đang giữ ô chuẩn: số phiên bản lớn hơn, hoặc (cùng số, không ghi
 * số) thấy sau mọi model đang giữ ô. Nhiều dòng như vậy thì lấy dòng mới nhất.
 */
function unplaced<T extends LineupModel>(cands: Cand<T>[], main: Cand<T>[]): T | null {
  const at = (x: Cand<T>) => x.m.since ?? 0;
  const last = Math.max(0, ...main.map(at));
  const newer = (c: Cand<T>) => {
    const hold = main.find((x) => x.p.slot === c.p.slot);
    if (!hold || hold === c) return false;
    const d = c.ver.length && hold.ver.length ? versionCmp(c.ver, hold.ver) : 0;
    return d > 0 || (d === 0 && at(c) > last);
  };
  const lines = cands.filter((c) => c.m.late && !c.p.known && !c.p.cd && !parseId(c.m.id).preview && newer(c));
  return lines.sort((a, b) => versionCmp(b.ver, a.ver) || at(b) - at(a))[0]?.m ?? null;
}

export type Lineup<T> = { main: T[]; via: T[]; rest: T[] };
/**
 * selected: model đang chọn (chat cũ ghim vào model đời trước) luôn ở danh sách chính.
 * code: đang ở Synchro Code (thêm ô model chỉ viết code, đứng đầu).
 * agent: nhóm chạy trong agent viết code của hãng (gói): mọi bậc đều là model của agent nên vẫn hiện đủ. Nhóm khóa API
 *   có model riêng cho code thì mỗi bậc ở Code là model code của bậc đó; bậc không có model code bị bỏ, model thường
 *   sang "Xem tất cả model" (Tự động của Code cũng chỉ chọn model code, shared/codemodels.ts codePool).
 * ownPlans: các hãng người dùng có gói riêng.
 * kind: loại nhà cung cấp của nhóm (khóa API thứ hai của cùng hãng có mã nhóm khác tên hãng).
 * ok: người dùng được phép dùng model này không (quản trị viên giới hạn model); không có thì coi như được.
 */
export type LineupOpts = {
  selected?: string; code?: boolean; agent?: boolean; ownPlans?: Set<string>; kind?: string;
  ok?: (key: string) => boolean;
};
/**
 * Đội hình một nhóm model của bộ chọn (một hãng): main (đội hình, rồi các dòng thêm: model mới chưa có ô, model đang
 * chọn), via (model hãng khác đi kèm gói),
 * rest (chỉ ở "Xem tất cả model", theo thứ tự hãng liệt kê).
 * Model hãng khác đi kèm gói (Claude qua Antigravity) chỉ được tách thành mục riêng khi người dùng không có
 * gói của chính hãng đó: đó là cách duy nhất của họ để dùng hãng ấy. Có gói rồi thì nó chỉ làm danh sách dài thêm.
 * Hãng chưa có đội hình (nhà cung cấp tương thích OpenAI…) thì hiện đủ như trước.
 */
export function lineup<T extends LineupModel>(models: T[], o: LineupOpts = {}): Lineup<T> {
  const vendor = o.kind && LINEUPS[o.kind] ? o.kind : models[0] ? vendorOf(models[0].key) : "";
  if (!LINEUPS[vendor]) return { main: [...models], via: [], rest: [] };
  const own: At<T>[] = [], rest: At<T>[] = [], foreign = new Map<string, At<T>[]>();
  models.forEach((m, i) => {
    const rv = realVendor(m.id) ?? vendor;
    if (rv === vendor) own.push({ m, i });
    else if (rv === "open" || !LINEUPS[rv] || o.ownPlans?.has(rv)) rest.push({ m, i });
    else foreign.set(rv, [...(foreign.get(rv) ?? []), { m, i }]);
  });
  const ok = o.ok ?? (() => true);
  const mine = pick(own, vendor, !!o.code, !!o.agent, ok);
  if (o.code && !o.agent && mine.main.some((x) => x.p.cd)) {
    rest.push(...mine.main.filter((x) => !x.p.cd));
    mine.main = mine.main.filter((x) => x.p.cd);
  }
  rest.push(...mine.rest);
  const via: At<T>[] = [], passed = new Set(mine.passed);
  for (const [rv, list] of foreign) {
    const r = pick(list, rv, !!o.code, !!o.agent, ok);
    for (const m of r.passed) passed.add(m);
    via.push(...r.main);
    rest.push(...r.rest);
  }
  const main = mine.main.map((x) => x.m), viaM = via.map((x) => x.m);
  // Dòng thêm: model mới không giữ ô nào, và dòng lạ mới hơn đội hình. Bản thay nó đã hiện thì thôi.
  const shown = [...main, ...viaM];
  const old = (m: T) => passed.has(m)
    || shown.some((x) => familyKey(x.key) === familyKey(m.key) && compareModels(x.key, m.key) > 0);
  const restM: T[] = [];
  for (const { m } of rest.sort((a, b) => a.i - b.i)) {
    if (!(m.isNew && !old(m)) && m !== mine.line) restM.push(m);
    else if (foreign.has(realVendor(m.id) ?? vendor)) viaM.push(m);
    else main.push(m);
  }
  const sel = restM.find((m) => m.key === o.selected);
  if (!sel) return { main, via: viaM, rest: restM };
  const others = restM.filter((m) => m !== sel);
  // Model hãng khác đang có mục riêng (Claude đời trước qua Antigravity) đứng trong mục đó, không lẫn vào
  // đội hình của hãng chính.
  if (foreign.has(realVendor(sel.id) ?? vendor)) return { main, via: [...viaM, sel], rest: others };
  return { main: [...main, sel], via: viaM, rest: others };
}
