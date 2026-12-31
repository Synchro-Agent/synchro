// Danh mục skill của Claude (chỉ chạy ở máy chủ): catalog/claude-directory.json do tools/sync-claude-directory.mjs tạo từ thư mục plugin
// công khai của Anthropic — ~3.100 thư viện, ~18.000 skill, chia theo đúng các mục ngành nghề của Claude. Mỗi thư viện ghim đúng commit
// Anthropic đã duyệt. Tab Khám phá đọc theo trang (không gửi cả danh mục xuống trình duyệt); cài từng thư viện hoặc cài cả mục (plugjob.ts).
// CLAUDE_DIR_FILE: dùng danh mục khác (kiểm thử).
import "server-only";
import fs from "node:fs";
import path from "node:path";
import type { PluginDef } from "./plugins";
import { conceptsIn, HAS_VI, isFiller, looksVi, VI_SYLLABLE } from "./skillroute";

// closed: giấy phép đóng, không cài; alt: thư viện mở thay thế (id trong danh mục). github: repo mở thêm từ GitHub để thay thư viện đóng (altFor).
// studios: D4 — mục Artifacts (docs/slides/design) do bộ phân loại bằng model xếp sẵn lúc đồng bộ (sync-claude-directory.mjs), theo tên skill.
// Không có (sync cũ, hoặc chưa bật phân loại): lúc cài lùi về bộ luật từ khóa (skillstudio.classifyCatalog).
export type DirEntry = { id: string; slug: string; name: string; summary: string; author: string; cats: string[]; license: string; repo: string; path: string; commit: string; homepage: string; skills: string[]; verified?: string;
  closed?: boolean; alt?: string[]; github?: boolean; altFor?: string[]; studios?: Record<string, string[]> };
type File = { synced: string; plugins: DirEntry[] };

const G = globalThis as unknown as { __claudeDir?: { at: number; file: string; data: File; byId: Map<string, DirEntry>; text: Map<string, string>; tok?: Map<string, Set<string>>; df?: Map<string, number>; near?: Map<string, string[]>; weight?: Map<string, number> } };
const fileOf = () => process.env.CLAUDE_DIR_FILE || path.join(process.cwd(), "catalog", "claude-directory.json");
function load() {
  const file = fileOf();
  const c = G.__claudeDir;
  let mt = 0;
  try { mt = fs.statSync(file).mtimeMs; } catch { return null; }
  if (c && c.file === file && c.at === mt) return c;
  const data = JSON.parse(fs.readFileSync(file, "utf8")) as File;
  // "UNLICENSED" (cách ghi của npm) nghĩa là tác giả không cấp giấy phép nào, không phải The Unlicense: danh mục cũ tính nhầm là mở.
  for (const p of data.plugins) if (!p.closed && /^\s*UNLICENSED\s*$/i.test(p.license)) p.closed = true;
  const byId = new Map(data.plugins.map((p) => [p.id, p]));
  const text = new Map(data.plugins.map((p) => [p.id, `${p.name} ${p.summary} ${p.author} ${p.skills.join(" ")}`.toLowerCase()]));
  return (G.__claudeDir = { at: mt, file, data, byId, text });
}

/** Khóa catalogId của thư viện cài từ danh mục Claude. */
export const CD = "cd:";
export const dirEntries = () => load()?.data.plugins ?? [];
export const dirEntry = (catalogId: string) => (catalogId.startsWith(CD) ? load()?.byId.get(catalogId.slice(CD.length)) ?? null : null);
/** Đổi khi tệp danh mục đổi: bên nhớ đệm thứ tính từ danh mục ghép vào khóa. */
export const dirStamp = () => load()?.at ?? 0;
export const dirSynced = () => load()?.data.synced ?? null;
export const dirById = (id: string) => load()?.byId.get(id) ?? null;
/** Lý do không cài thư viện giấy phép đóng, kèm thư viện mở thay thế. */
export const closedReason = (e: DirEntry) => `Giấy phép đóng (${e.license}): tác giả không cho sao chép nên Synchro không cài. ${altsOf(e).length ? `Thay bằng thư viện mở: ${altsOf(e).map((a) => dirById(a)?.name ?? a).join(", ")}.` : "Chưa có thư viện mở làm được việc tương đương."}`;
/** Mục ngành nghề của một thư viện đã cài (theo catalogId). */
export const dirCats = (catalogId: string | null) => (catalogId ? dirEntry(catalogId)?.cats ?? [] : []);
/** D4: mục Artifacts (docs/slides/design) đã xếp sẵn cho skill của một thư viện danh mục (model lúc đồng bộ); null nếu chưa có — lúc cài lùi về bộ luật. */
export const dirStudios = (catalogId: string | null): Record<string, string[]> | null => (catalogId ? dirEntry(catalogId)?.studios ?? null : null);

export function dirDef(e: DirEntry): PluginDef {
  // D5: không cài khi thư viện chưa ghim commit — cài theo HEAD của nhánh là cài một bản không ai duyệt, có thể đổi dưới chân mình.
  // Thư viện của thư mục Claude luôn có reviewed_commit; chỉ repo mở thêm (gh/…) mới có thể trống nếu lúc đồng bộ chưa phân giải được HEAD.
  if (!e.commit) throw new Error(`Thư viện "${e.name}" chưa ghim commit cụ thể nên không cài (không cài theo nhánh HEAD). Chạy lại đồng bộ danh mục để ghim commit, rồi thử lại.`);
  return {
    catalogId: CD + e.id, slug: e.slug, name: e.name, description: e.summary || e.skills.slice(0, 12).join(", "), author: e.author, homepage: e.homepage,
    sources: [{ repo: e.repo, ref: e.commit, ...(e.path ? { path: e.path } : {}) }],
  };
}

// ---------------------------------------------------------------- thư viện mở thay thế tự tìm
// Giấy phép khai rõ là mở (danh mục không ghi giấy phép thì chưa biết, không dùng để gợi ý thay thế: gợi ý phải chắc cài được).
const OPEN_LICENSE = /^\(?\s*(MIT|MIT-0|Apache|BSD|0BSD|ISC|MPL|CC-BY|CC0|Unlicense\b|Zlib|WTFPL|PSF|Python|EPL|BSL-1\.0|LGPL|GPL|AGPL|Artistic|Unicode|BlueOak)/i;
export const openLicense = (l: string) => !!l && !/^\s*UNLICENSED\s*$/i.test(l) && l.split(/\s+(?:OR|AND|WITH)\s+/i).some((x) => OPEN_LICENSE.test(x.trim()));
const NOISE = new Set("the and for with your you from that this skill skills plugin plugins agent agents claude code tool tools using use into via of to in on a an by or is are as at it mcp server official".split(" "));
// Gộp đuôi biến thể tiếng Anh: "invoices" và "invoice", "reconciling" và "reconcile" là một từ; không gộp thì nhiều thư viện cùng việc không khớp nhau.
// Động từ và từ chung thư viện nào cũng có: trùng các từ này không nói lên hai thư viện làm cùng việc (đã qua stem).
const VERBS = new Set("creat manag connect build help workflow review account support work run runs get gets new read writ edit updat add adds list check find search generat track analyz provid assistant integration access directly easily automat your full complet".split(" "));
const stem = (w: string) => (w.length > 4 ? w.replace(/ies$/, "y").replace(/(ing|ed|es|s)$/, "").replace(/e$/, "") : w);
const toks = (e: DirEntry) => new Set(`${e.name} ${e.summary} ${e.skills.join(" ")}`.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !NOISE.has(w)).map(stem).filter((w) => !VERBS.has(w)));
/**
 * Thư viện mở làm việc gần giống nhất với một thư viện không cài được: cùng mục ngành nghề, trùng nhiều từ hiếm trong tên, mô tả và tên skill.
 * Chỉ dùng thư viện khai giấy phép mở. Điểm dưới ngưỡng thì thôi: thà nói chưa có còn hơn gợi ý cho có.
 */
export function similarOpen(e: DirEntry, k = 3): string[] {
  const c = load();
  if (!c) return [];
  if (!c.tok) {
    c.tok = new Map(c.data.plugins.map((p) => [p.id, toks(p)]));
    c.df = new Map();
    for (const t of c.tok.values()) for (const w of t) c.df.set(w, (c.df.get(w) ?? 0) + 1);
    c.near = new Map();
    c.weight = new Map();
  }
  const memo = c.near!.get(e.id);
  if (memo) return memo.slice(0, k);
  const mine = c.tok.get(e.id) ?? toks(e), N = c.data.plugins.length, cats = new Set(e.cats);
  const idf = (w: string) => Math.log(1 + N / (1 + (c.df!.get(w) ?? 0)));
  const self = [...mine].reduce((a, w) => a + idf(w), 0) || 1, weight = c.weight!;
  if (!weight.size) for (const [id, t] of c.tok) weight.set(id, [...t].reduce((a, w) => a + idf(w), 0) || 1);
  const hits = c.data.plugins
    .filter((p) => p.id !== e.id && !p.closed && openLicense(p.license) && p.cats.some((x) => cats.has(x)))
    .map((p) => {
      const t = c.tok!.get(p.id)!;
      let s = 0, n = 0;
      for (const w of mine) if (t.has(w)) { s += idf(w); n++; }
      // cos đo theo cả hai phía: thư viện khổng lồ nhiều từ không thắng chỉ vì chứa đủ mọi từ.
      return { id: p.id, s: s / self, cos: s / Math.sqrt(self * (weight.get(p.id) ?? 1)), n };
    })
    .filter((x) => x.n >= 3 && x.s >= 0.2 && x.cos >= 0.12)
    .sort((a, b) => b.cos - a.cos).slice(0, 6);
  // Bỏ phần đuôi kém xa thư viện gần nhất: gợi ý thêm cho đủ số chỉ làm người ta mất công.
  const near = hits.filter((x) => x.cos >= hits[0].cos * 0.6).map((x) => x.id);
  c.near!.set(e.id, near);
  return near.slice(0, k);
}
/** Thư viện mở thay thế: đã chọn tay trong danh mục thì theo đó (rỗng: đã xem, không có thư viện làm cùng việc), chưa ai xem thì tự tìm. */
export const altsOf = (e: DirEntry, k = 3) => e.alt ?? similarOpen(e, k);

/** Số thư viện và số skill mỗi mục (đếm cả mục phụ, như Claude). */
export function dirCounts() {
  const out: Record<string, { plugins: number; skills: number; closed: number }> = {};
  for (const p of dirEntries()) for (const c of p.cats) { const o = (out[c] ??= { plugins: 0, skills: 0, closed: 0 }); o.plugins++; o.skills += p.skills.length; if (p.closed) o.closed++; }
  return out;
}

// Danh mục viết bằng tiếng Anh: người Việt gõ việc cần làm ("hóa đơn") phải ra đúng thư viện. Cụm dài trước để "tai lieu" không bị tách.
const VI_TERMS: [string, string[]][] = [
  ["hoa don", ["invoice", "billing"]], ["hop dong", ["contract", "agreement"]], ["tai lieu", ["document", "doc"]], ["van ban", ["document", "text"]], ["bao cao", ["report"]],
  ["trinh chieu", ["presentation", "slide"]], ["thuyet trinh", ["presentation", "slide"]], ["bang tinh", ["spreadsheet", "excel"]], ["thiet ke", ["design"]], ["hinh anh", ["image", "photo"]],
  ["ke toan", ["accounting", "bookkeep"]], ["tai chinh", ["finance", "financial"]], ["ngan sach", ["budget"]], ["thue", ["tax"]], ["phap ly", ["legal", "law"]], ["luat", ["legal", "law"]],
  ["nhan su", ["hr", "human resources"]], ["tuyen dung", ["recruit", "hiring"]], ["ban hang", ["sales"]], ["tiep thi", ["marketing"]], ["khach hang", ["customer"]], ["du lieu", ["data"]],
  ["lap trinh", ["code", "coding", "programming"]], ["kiem thu", ["test"]], ["bao mat", ["security"]], ["dich thuat", ["translat"]], ["am thanh", ["audio"]], ["giong noi", ["voice", "speech"]],
  ["hoc tap", ["learning", "study"]], ["giao duc", ["education"]], ["y te", ["health", "medical"]], ["nghien cuu", ["research"]], ["lich", ["calendar", "schedule"]], ["cuoc hop", ["meeting"]], ["bien ban", ["meeting minutes", "minutes"]],
  ["thoi tiet", ["weather"]], ["mau", ["template", "sample", "mau"]],
  ["quan ly kho", ["inventory", "warehouse", "stock"]], ["kho hang", ["inventory", "warehouse", "stock"]],
  ["tieng anh", ["english"]], ["tieng nhat", ["japanese"]], ["tieng trung", ["chinese", "mandarin"]],
  ["tieng han", ["korean"]], ["tieng phap", ["french"]], ["tieng viet", ["vietnamese"]],
];
const foldVi = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
// Chữ người tìm hay gõ thêm mà không giúp phân biệt thư viện nào với thư viện nào.
const FILLER = new Set("skill skills thu vien tim kiem xin hay nhat tot tu dong nhanh free mien phi".split(" "));
/** Câu tìm thành các nhóm từ: mỗi nhóm khớp một trong các cách viết. Có dấu hay không đều như nhau. */
export function searchTerms(q: string): string[][] {
  let rest = foldVi(q.toLowerCase()).replace(/[^\p{L}\p{N}+#.-]+/gu, " ");
  const out: string[][] = [];
  const cut = (phrase: string) => {
    const re = new RegExp(`(?:^|\\s)${phrase}(?=\\s|$)`);
    if (!re.test(rest)) return false;
    rest = rest.replace(re, " ");
    return true;
  };
  for (const [vi, en] of VI_TERMS) if (cut(vi)) out.push(en);
  // Việc không có trong bảng ngắn ở trên: dùng chung bảng khái niệm với việc tự chọn skill. Câu tiếng Anh thì giữ đúng
  // chữ người dùng gõ ("invoice" không mở rộng thành "billing").
  const vi = HAS_VI.test(q) || looksVi(q) || out.length > 0;
  for (const c of vi ? conceptsIn(q) : []) {
    const said = c.said.filter((p) => !c.words.includes(p)).sort((a, b) => b.length - a.length).filter(cut);
    if (said.length) out.push([...said, ...c.words]);
  }
  const left = rest.split(/\s+/).filter(Boolean), vital = left.filter((w) => !isFiller(w) && !FILLER.has(w));
  // Âm tiết tiếng Việt còn lại không có trong danh mục viết bằng tiếng Anh: đã hiểu được phần khác thì bỏ qua chúng.
  const known = vital.filter((w) => !VI_SYLLABLE.test(w));
  const keep = vi && (out.length || known.length) ? known : vital.length ? vital : left;
  return [...out, ...keep.map((w) => [w])];
}
// Từ khóa của ta khớp từ đầu một chữ ("recruit" thấy "recruiting"), từ rất ngắn phải khớp cả chữ ("ui" không khớp
// "build").
const wordRe = new Map<string, RegExp>();
function inText(text: string, w: string): boolean {
  let re = wordRe.get(w);
  if (!re) {
    if (wordRe.size > 4000) wordRe.clear();
    const lit = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    wordRe.set(w, (re = new RegExp(`(?<![a-z0-9])${lit}${w.length < 4 ? "(?![a-z0-9])" : ""}`)));
  }
  return re.test(text);
}
/** Điểm của một thư viện với từng nhóm từ: tên nặng nhất, rồi tên skill, rồi mô tả. 0: nhóm đó không khớp. */
function groupScore(p: DirEntry, text: string, g: string[]): number {
  // Một chữ người dùng gõ: khớp cả khi mới gõ nửa chừng.
  if (g.length === 1) return text.includes(g[0]) ? (p.name.toLowerCase().includes(g[0]) ? 4 : 1) : 0;
  let best = 0;
  g.forEach((w, i) => {
    if (!inText(text, w)) return;
    const at = inText(p.name.toLowerCase(), w) ? 4 : inText(p.skills.join(" ").toLowerCase(), w) ? 2 : 1;
    best = Math.max(best, at * (i < 4 ? 1 : 0.6));
  });
  return best;
}
/** Thư viện khớp mọi nhóm từ, đúng việc nhất đứng trước; không thư viện nào khớp hết thì lấy các thư viện khớp nhiều
 *  nhóm nhất. */
function searchDir(list: DirEntry[], text: Map<string, string>, groups: string[][]): DirEntry[] {
  if (!groups.length) return list;
  const rows = list.map((p) => {
    const s = groups.map((g) => groupScore(p, text.get(p.id)!, g));
    return { p, n: s.filter(Boolean).length, s: s.reduce((a, b) => a + b, 0) };
  }).filter((r) => r.n > 0);
  const most = rows.reduce((m, r) => Math.max(m, r.n), 0);
  return rows.filter((r) => r.n === most).sort((a, b) => b.s - a.s).map((r) => r.p);
}

type DirQuery = {
  cat?: string; q?: string; page?: number; size?: number; status?: (id: string) => string | undefined;
  avail?: (id: string) => boolean; only?: "installed" | "missing" | "unavailable";
};
/** Một trang của danh mục: lọc theo mục và từ khóa (tên, mô tả, tác giả, tên skill). */
export function dirPage(o: DirQuery) {
  const c = load();
  if (!c) return { items: [], total: 0, page: 0, pages: 0 };
  const size = Math.min(Math.max(o.size ?? 24, 1), 100);
  const kept = (id: string) => {
    if (!o.only) return true;
    const got = !!o.status?.(CD + id);
    return o.only === "installed" ? got : !got && (o.avail?.(CD + id) ?? true) === (o.only === "missing");
  };
  const list = c.data.plugins.filter((p) => (!o.cat || p.cats.includes(o.cat)) && kept(p.id));
  const all = searchDir(list, c.text, searchTerms(o.q ?? ""));
  const pages = Math.ceil(all.length / size), page = Math.min(Math.max(o.page ?? 0, 0), Math.max(pages - 1, 0));
  return { items: all.slice(page * size, page * size + size), total: all.length, page, pages };
}
