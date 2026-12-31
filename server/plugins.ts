// Plugin (chỉ chạy ở máy chủ): một gói nhiều skill cài một lần, giống Plugins của Claude, nâng cấp thêm:
// - Cài cả repo (hoặc nhiều repo) một lần, tự tìm mọi SKILL.md, bỏ bản trùng, giữ nguồn và commit để cập nhật / quay lại.
// - Trước khi cài: xem từng skill, giấy phép (chặn skill độc quyền), mức rủi ro của script (gọi mạng, chạy lệnh, đọc bí mật).
// - Hai phạm vi: "org" (quản trị viên cài một lần cho mọi tài khoản) và cá nhân (mỗi người tự cài).
// - Gắn plugin với một "studio" (Thiết kế / Trình bày / Tài liệu): bấm nút là model có cả thư viện skill đó.
// - Không làm phình prompt: skill của plugin chỉ vào cuộc trò chuyện khi studio đang bật, hoặc khi plugin được bật "dùng mọi nơi".
import "server-only";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import JSZip from "jszip";
import { checkEntries, measureZip, SKILL_ZIP_MAX } from "../scripts/zipguard.mjs";
import { db, findByEmail, OWNER_EMAILS } from "./authstore";
import { queueSkillEmbed, registerSkillVecSource } from "./vecstore";
import { download, enabledSkillsByIds, isAllowed, isText, lenientSkillMd, parseEntries, parseSkillMd, ROOT, type Entry, type Skill } from "./skillstore";
import { GH_API } from "./github";
import { registerMemStat } from "./memstat";
import { fold, indexAside, useIndex, warmSkillIndex } from "./skillroute";
import {
  bumpTags, classify, classifyCatalog, dropAutoTags, dropPluginTags, dropTag, holdTags, keepPluginTags, onTags,
  pluginDetected, pluginKey, pluginTagRows, refine, tagRev, userStudioIds,
} from "./skillstudio";
import { dirStudios } from "./claudedir"; // D4: nhãn mục Artifacts xếp sẵn lúc đồng bộ (claudedir chỉ import type của plugins nên không vòng lặp lúc chạy).

// Kiểu dùng chung với phía bên kia: shared/types/plugins.ts.
import type { Studio, StudioMode, Source, PluginDef, Risk, SkillReport, LicenseKind, Preview, PluginSkill, PublicPlugin, PluginSummary, StudioInfo } from "../shared/types/plugins";
export type { Studio, StudioMode, Source, PluginDef, Risk, SkillReport, LicenseKind, Preview, PluginSkill, PublicPlugin, PluginSummary, StudioInfo } from "../shared/types/plugins";
export const STUDIOS: Studio[] = ["design", "slides", "docs"];

// Như Claude: không giới hạn số thư viện hay số skill được cài (Claude không đặt mức này; thứ bị giới hạn là phần liệt kê skill trong prompt,
// xem skillruntime.ts LIST_BUDGET và mục lục ngành nghề ở chatengine.ts). Chỉ giữ các mức bảo vệ máy chủ: zip / pluginBytes / skillBytes
// (repo tải về tối đa 500MB, giữ lại tối đa 400MB skill, mỗi skill 60MB) và dung lượng đĩa mỗi tài khoản 4GB, thư viện chung của tổ chức
// 40GB (đủ cho toàn bộ danh mục skill của Claude, ~3.100 thư viện, ~18.000 skill). Trước đây: 200 skill mỗi plugin, 200 plugin mỗi tài khoản.
export const PLUGIN_LIMITS = { skills: Infinity, filesPerSkill: 5000, skillBytes: 60 * 1024 * 1024, pluginBytes: 400 * 1024 * 1024, zip: 500 * 1024 * 1024, perOwner: Infinity, ownerBytes: 4 * 1024 * 1024 * 1024,
  orgPlugins: Infinity, orgBytes: 40 * 1024 * 1024 * 1024 };
const capOf = (owner: string) => (owner === "org" ? { n: PLUGIN_LIMITS.orgPlugins, b: PLUGIN_LIMITS.orgBytes } : { n: PLUGIN_LIMITS.perOwner, b: PLUGIN_LIMITS.ownerBytes });
const PROOT = () => path.join(ROOT, "_plugins");
export class PluginError extends Error { constructor(m: string, public status = 400) { super(m); } }
const fail = (m: string, status = 400): never => { throw new PluginError(m, status); };

// Bảng plugins, plugin_skills, plugin_prefs, plugin_removed, skill_studio_user, plugin_meta: db/migrations/001_baseline.sql, 002_reconcile.columns.json.
// Cột plugins.auto_tag cho "Không xếp mục": cột studio chỉ chứa mục thật, nơi khác coi studio có giá trị là studio thật. Dòng cũ studio NULL
// trở thành Tự động nhận diện (mặc định 1), đúng việc chúng vẫn làm.
function init() {
  return db();
}

// ---------------------------------------------------------------- chặn thêm skill trùng link
/**
 * Khóa so trùng của một link repo: cùng một link (cả repo, hoặc cùng thư mục skill trong repo) thì cùng khóa, bất kể cách viết:
 * bỏ https / www / .git / dấu "/" cuối / ?… #…, không phân biệt hoa thường ở tên miền, chủ sở hữu và repo, bỏ tên nhánh
 * (…/tree/main/x và …/tree/master/x là cùng một thư mục), link tới tệp SKILL.md tính như link thư mục chứa nó,
 * raw.githubusercontent.com tính như github.com. Link không đọc được thì null.
 */
export function linkKey(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  let host = u.host.toLowerCase().replace(/^www\./, "");
  const segs = u.pathname.split("/").filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  let base: string[], rest: string[];
  if (host === "raw.githubusercontent.com") { host = "github.com"; base = segs.slice(0, 2); rest = segs.slice(3); }
  else if (host === "github.com") { base = segs.slice(0, 2); rest = segs[2] === "tree" || segs[2] === "blob" ? segs.slice(4) : []; }
  else {
    // GitLab: <nhóm>/<repo>/-/tree|blob/<nhánh>/<thư mục>; Gitea / Codeberg: <chủ>/<repo>/src/branch|tag|commit/<nhánh>/…; Bitbucket: …/src/<nhánh>/….
    const dash = segs.indexOf("-"), src = segs.indexOf("src");
    if (dash > 0) { base = segs.slice(0, dash); rest = /^(tree|blob)$/.test(segs[dash + 1] ?? "") ? segs.slice(dash + 3) : []; }
    else if (src >= 2) { base = segs.slice(0, src); rest = segs.slice(src + (/^(branch|tag|commit)$/.test(segs[src + 1] ?? "") ? 3 : 2)); }
    else { base = segs; rest = []; }
  }
  if (!base.length || !host) return null;
  base = base.map((x, i) => (i === base.length - 1 ? x.replace(/\.git$/i, "") : x).toLowerCase());
  if (/^SKILL\.md$/i.test(rest[rest.length - 1] ?? "")) rest = rest.slice(0, -1);
  return [host, ...base, ...rest].join("/");
}
/** Khóa so trùng của một nguồn thư viện (cả repo hoặc một thư mục); nguồn chỉ lấy vài skill chọn lọc (include) không tính là cả link. */
const sourceKey = (s: Source) => (s.include?.length ? null : linkKey(`https://github.com/${s.repo}${s.path ? `/tree/${s.ref ?? "HEAD"}/${s.path}` : ""}`));
export type LinkDup = { name: string; where: "skill" | "personal" | "org" };
/**
 * Link đã được dùng để thêm skill trước đây chưa: trong Skill của bạn, Thư viện của bạn, hoặc Thư viện cho mọi người (quản trị viên thêm).
 * Áp cho mọi tài khoản: quản trị viên so với skill riêng của mình và thư viện cho mọi người; tài khoản thường so với skill / thư viện
 * của chính mình và thư viện cho mọi người. Chỉ trùng nguyên link mới tính (thư mục khác trong cùng repo là skill khác).
 */
export function findLinkDup(uid: string, raw: string): LinkDup | null {
  const key = linkKey(raw);
  if (!key) return null;
  const d = init();
  const sk = d.prepare("SELECT name FROM skills WHERE user_id = ? AND source = ?").get(uid, key) as { name: string } | undefined;
  if (sk) return { name: sk.name, where: "skill" };
  for (const p of d.prepare("SELECT name, owner, sources, homepage FROM plugins WHERE owner = ? OR owner = 'org' ORDER BY owner = 'org' DESC").all(uid) as { name: string; owner: string; sources: string; homepage: string | null }[]) {
    const srcs = JSON.parse(p.sources) as Source[];
    // Skill lẻ đưa vào thư viện cho mọi người (không theo dõi repo): link gốc lưu ở homepage.
    const keys = srcs.length ? srcs.map(sourceKey) : [p.homepage ? linkKey(p.homepage) : null];
    if (keys.includes(key)) return { name: p.name, where: p.owner === "org" ? "org" : "personal" };
  }
  return null;
}
const WHERE: Record<LinkDup["where"], string> = { skill: "Skill của bạn", personal: "Thư viện của bạn", org: "Thư viện cho mọi người" };
/** Thông báo khi link đã được thêm (giao diện hiện nguyên câu này). */
export const linkDupMessage = (d: LinkDup) => `Skill từ link này đã có: "${d.name}" trong ${WHERE[d.where]}. Synchro không thêm skill trùng.`;

// ---------------------------------------------------------------- tải repo GitHub
const SEG = /^[A-Za-z0-9._-]{1,100}$/;
export function parseRepo(raw: string): Source {
  const t = raw.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\.git$/, "").replace(/\/+$/, "");
  const [owner, repo, kind, ref, ...rest] = t.split("/");
  if (!owner || !repo || !SEG.test(owner) || !SEG.test(repo)) fail("Hãy dán link repo GitHub dạng https://github.com/<chủ>/<repo> (có thể kèm /tree/<nhánh>/<thư mục>).");
  if (kind && kind !== "tree" && kind !== "blob") fail("Link GitHub không hợp lệ.");
  if (ref && !SEG.test(ref)) fail("Tên nhánh không hợp lệ.");
  const p = rest.join("/").replace(/\/SKILL\.md$/i, "");
  return { repo: `${owner}/${repo}`, ...(ref ? { ref } : {}), ...(p ? { path: p } : {}) };
}

// GitHub giả lập của dev:mock (GITHUB_API_URL / GITHUB_CODELOAD_URL): repo có trên đó thì lấy ở đó, không có thì đi GitHub thật như máy chủ thật.
const API_HOSTS = [...new Set([GH_API, "https://api.github.com"])];
const CODELOAD_HOSTS = [...new Set([(process.env.GITHUB_CODELOAD_URL ?? "https://codeload.github.com").replace(/\/$/, ""), "https://codeload.github.com"])];

// Commit hiện tại của nhánh (để ghi nhận phiên bản và kiểm tra cập nhật). Lỗi API (giới hạn lượt gọi) thì dùng tên nhánh.
async function resolveCommit(repo: string, ref = "HEAD"): Promise<string> {
  // Đã ghim đúng commit (danh mục của Claude ghi commit Anthropic đã duyệt): không cần hỏi API (giới hạn 60 lượt/giờ khi không có token).
  if (/^[0-9a-f]{40}$/.test(ref)) return ref;
  let missing = 0;
  for (const host of API_HOSTS) {
    try {
      const r = await fetch(`${host}/repos/${repo}/commits/${encodeURIComponent(ref)}`, { headers: { Accept: "application/vnd.github.sha", "User-Agent": "Synchro", ...(process.env.GITHUB_TOKEN && host === "https://api.github.com" ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) }, signal: AbortSignal.timeout(15_000) });
      const t = (await r.text()).trim();
      if (r.ok && /^[0-9a-f]{40}$/.test(t)) return t;
      if (r.status === 404 || r.status === 422) missing++;
    } catch {}
  }
  if (missing === API_HOSTS.length) fail(`Không tìm thấy repo hoặc nhánh ${repo}${ref !== "HEAD" ? `@${ref}` : ""} (chỉ hỗ trợ repo công khai).`, 404);
  return ref;
}
/** Lỗi mạng tạm thời (thử lại được), khác lỗi của chính gói (giấy phép, không có SKILL.md…). */
export const isNetErr = (m: string) => /fetch failed|timeout|aborted|ECONN|ETIMEDOUT|EAI_AGAIN|socket|other side closed|GitHub trả lỗi (429|403|5\d\d)|^Mạng tới GitHub/i.test(m);
// Gói vừa tải (xem trước rồi cài ngay sau đó không phải tải lại): giữ tối đa 10 phút và 50 MB. Hết hạn thì bỏ cả khi không ai đọc lại (hẹn giờ unref),
// xong cài hàng loạt thì bỏ hết: giới hạn cũ chỉ xét lúc thêm gói mới nên tới 300 MB gói của lần cài hàng loạt cuối nằm lại mãi.
const ZIP_TTL = Number(process.env.SYNCHRO_ZIP_TTL_MS) || 10 * 60_000, ZIP_CAP = 50 * 1048576;
const zipCache = new Map<string, { at: number; buf: Buffer }>();
let zipTimer: ReturnType<typeof setTimeout> | null = null;
function trimZips(now = Date.now(), keep?: string) {
  let total = 0;
  for (const [k, v] of [...zipCache].reverse()) { total += v.buf.length; if (now - v.at >= ZIP_TTL || (total > ZIP_CAP && k !== keep)) zipCache.delete(k); }
  if (zipTimer) { clearTimeout(zipTimer); zipTimer = null; }
  if (zipCache.size) { const oldest = Math.min(...[...zipCache.values()].map((v) => v.at)); zipTimer = setTimeout(() => trimZips(), Math.max(1000, oldest + ZIP_TTL - now)); zipTimer.unref?.(); }
}
/** Gói đang giữ trong bộ nhớ (theo dõi bộ nhớ, kiểm thử). */
export const zipCacheStats = () => { let bytes = 0; for (const v of zipCache.values()) bytes += v.buf.length; return { n: zipCache.size, bytes }; };
registerMemStat("pluginZips", () => { const s = zipCacheStats(); return { n: s.n, MB: Math.round(s.bytes / 1048576) }; });
async function repoZip(repo: string, commit: string) {
  const key = `${repo}@${commit}`;
  const c = zipCache.get(key);
  if (c && Date.now() - c.at < ZIP_TTL) return c.buf;
  if (c) zipCache.delete(key);
  const [o, r] = repo.split("/");
  let buf: Buffer | null = null;
  // Lỗi mạng / GitHub quá tải (cài hàng loạt hàng nghìn repo): thử lại sau 3, 10, 30 giây rồi mới báo lỗi mạng (plugjob.ts thử lại sau).
  for (let t = 0; !buf; t++) {
    let err: Error | null = null, missing = 0;
    for (const host of CODELOAD_HOSTS) {
      if (buf) break;
      try { const b = await download(`${host}/${o}/${r}/zip/${encodeURIComponent(commit)}`, PLUGIN_LIMITS.zip); if (b) buf = b; else missing++; }
      catch (e) { if (e instanceof PluginError && !isNetErr(e.message)) throw e; err = e as Error; }
    }
    if (buf) break;
    if (missing === CODELOAD_HOSTS.length) return fail(`Không tải được ${repo} từ GitHub.`, 404);
    if (t >= 3) return fail(`Mạng tới GitHub lỗi khi tải ${repo}: ${err?.message ?? "không rõ"}`, 503);
    await new Promise((ok) => setTimeout(ok, [3000, 10_000, 30_000][t]));
  }
  zipCache.set(key, { at: Date.now(), buf });
  trimZips(Date.now(), key);
  return buf;
}

// ---------------------------------------------------------------- đọc gói: tìm mọi skill, giấy phép, rủi ro
type Found = { dir: string; entries: Entry[]; report: SkillReport; parsed?: ReturnType<typeof parseEntries> };
const SKIP_SEG = new Set([".git", ".github", "__MACOSX", "node_modules", ".DS_Store", ".venv", "venv", "__pycache__", "dist", "build"]);
const okSeg = (s: string) => !SKIP_SEG.has(s) && (!s.startsWith(".") || s === ".claude" || s === ".agents" || s === ".claude-plugin" || s === ".codex");

export function licenseKind(text: string): { kind: LicenseKind; name: string } {
  const t = text.slice(0, 4000);
  if (/MIT License|Permission is hereby granted, free of charge/i.test(t)) return { kind: "open", name: "MIT" };
  if (/Apache License/i.test(t)) return { kind: "open", name: "Apache-2.0" };
  if (/BSD (2|3)-Clause|Redistribution and use in source and binary forms/i.test(t)) return { kind: "open", name: "BSD" };
  if (/ISC License/i.test(t)) return { kind: "open", name: "ISC" };
  if (/Mozilla Public License/i.test(t)) return { kind: "open", name: "MPL-2.0" };
  if (/Creative Commons|CC BY/i.test(t)) return { kind: "open", name: "CC" };
  if (/^\s*MIT\s*$/m.test(t)) return { kind: "open", name: "MIT" };
  // "UNLICENSED" (cách npm ghi: không cấp quyền gì) khác hẳn "The Unlicense" (trả về công cộng): phân biệt chữ hoa.
  if (/\bUNLICENSED\b/.test(t)) return { kind: "proprietary", name: "Độc quyền" };
  if (/All rights reserved|may not[\s\S]{0,80}(reproduce|distribute|copy)/i.test(t)) return { kind: "proprietary", name: "Độc quyền" };
  return { kind: "unknown", name: "Không rõ" };
}

// Quét nội dung để báo rủi ro trước khi cài. Script chỉ chạy trong sandbox cô lập, nhưng người dùng vẫn nên biết skill làm gì.
const RULES: [RegExp, string, Risk][] = [
  [/\b(curl|wget)\s+(-\S+\s+)*https?:|requests\.(get|post|put)|urllib\.request|\bfetch\(\s*["'`]https?:|axios\.|http\.request\(/, "Gọi mạng", "medium"],
  [/\bsubprocess\.|os\.system\(|child_process|\bexecSync\(|\bspawn\(/, "Chạy lệnh hệ thống", "medium"],
  [/rm\s+-rf\s+[~/$]|shutil\.rmtree\(|fs\.rmSync\(/, "Xóa thư mục", "medium"],
  [/~\/\.ssh|\.aws\/credentials|id_rsa|keychain|\.netrc/, "Đọc khóa / mật khẩu cục bộ", "high"],
  [/base64\s+(-d|--decode)\s*\|\s*(ba)?sh|eval\(\s*atob\(|String\.fromCharCode\([^)]{80,}/, "Mã bị làm rối", "high"],
];
const RANK: Record<Risk, number> = { none: 0, low: 1, medium: 2, high: 3 };
function scan(entries: Entry[]) {
  const flags = new Set<string>();
  let risk: Risk = "none";
  const scripts = entries.filter((e) => /\.(py|sh|bash|js|mjs|cjs|ts)$/i.test(e.path));
  if (scripts.length) risk = "low";
  for (const e of scripts) {
    const t = e.data.toString("utf8").slice(0, 400_000);
    for (const [re, label, r] of RULES) if (re.test(t)) { flags.add(label); if (RANK[r] > RANK[risk]) risk = r; }
  }
  return { risk, flags: [...flags], scripts: scripts.length };
}

// Giấy phép độc quyền kiểu Anthropic ("© … Anthropic, PBC. All rights reserved." rồi điều khoản dịch vụ): không được sao chép ra ngoài dịch vụ của họ.
// Skill Office (docx, pdf, pptx, xlsx) của anthropics/skills từng dùng giấy phép này; từ commit 2c5958e (11/2026) LICENSE.txt của chúng là Apache-2.0.
const PROPRIETARY_HINT = /Anthropic[\s\S]{0,40}All rights reserved/i;

async function readPackage(repo: string, commit: string, src: Source): Promise<Found[]> {
  const zip = await JSZip.loadAsync(await repoZip(repo, commit));
  const files = Object.values(zip.files).filter((f) => !f.dir).map((f) => {
    const p = f.name.replace(/\\/g, "/").split("/").slice(1).join("/"); // bỏ thư mục gốc "<repo>-<commit>/"
    return { f, p };
  }).filter(({ p }) => p && !p.split("/").includes("..") && p.split("/").every(okSeg));
  const base = (src.path ?? "").replace(/^\/+|\/+$/g, "");
  const inBase = files.filter(({ p }) => !base || p === base || p.startsWith(base + "/"));
  const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
  let roots = inBase.filter(({ p }) => path.posix.basename(p) === "SKILL.md").map(({ p }) => dirOf(p));
  roots = roots.filter((r) => !roots.some((o) => o !== r && (o === "" || r.startsWith(o + "/"))));
  const lic = new Map<string, string>();
  for (const { f, p } of files) if (/^(LICEN[CS]E|COPYING)(\.(md|txt))?$/i.test(path.posix.basename(p))) lic.set(dirOf(p), (await f.async("nodebuffer")).toString("utf8"));
  // README có mục "License" ngắn (vd. "MIT") khi repo không có file LICENSE.
  if (!lic.has("")) { const rd = files.find(({ p }) => /^readme\.md$/i.test(p)); if (rd) { const m = /##\s*Licen[cs]e\s*\n+([^\n]+)/i.exec((await rd.f.async("nodebuffer")).toString("utf8")); if (m) lic.set("", m[1]); } }
  const licenseFor = (dir: string) => { for (let d = dir; ; d = dirOf(d)) { if (lic.has(d)) return lic.get(d)!; if (!d) return ""; } };
  const out: Found[] = [];
  for (const dir of roots) {
    const rel = (p: string) => (dir ? p.slice(dir.length + 1) : p);
    const mine = inBase.filter(({ p }) => (dir ? p.startsWith(dir + "/") : true) && !roots.some((o) => o !== dir && o.startsWith(dir ? dir + "/" : "") && p.startsWith(o + "/")));
    const entries: Entry[] = [];
    let size = 0;
    for (const { f, p } of mine) {
      const r = rel(p);
      if (r !== "SKILL.md" && !isAllowed(r)) continue;
      const data = await f.async("nodebuffer");
      size += data.length;
      entries.push({ path: r, data });
    }
    const md = entries.find((e) => e.path === "SKILL.md")!;
    let name = path.posix.basename(dir) || repo.split("/")[1], description = "", blocked: string | undefined;
    try { const fm = parseSkillMd(md.data.toString("utf8")); name = fm.name; description = fm.description; }
    catch (e) {
      // SKILL.md lệch chuẩn (thiếu name, name "plugin:skill", mô tả quá dài…): sửa nhẹ rồi cài, như Claude vẫn dùng được.
      const fixed = lenientSkillMd(md.data.toString("utf8"), name);
      try { if (!fixed) throw e; const fm = parseSkillMd(fixed); md.data = Buffer.from(fixed); name = fm.name; description = fm.description; }
      catch { blocked = (e as Error).message; }
    }
    const lt = licenseFor(dir);
    const lk = licenseKind(lt);
    if (lk.kind === "proprietary" || PROPRIETARY_HINT.test(lt)) blocked = "Giấy phép độc quyền: tác giả không cho sao chép skill này ra ngoài dịch vụ của họ.";
    else if (/^template(-skill)?$/.test(name)) blocked = "Đây là mẫu trống để tạo skill, không phải skill dùng được.";
    else if (size > PLUGIN_LIMITS.skillBytes) blocked = `Skill quá lớn (${(size / 1048576).toFixed(1)}MB, tối đa ${PLUGIN_LIMITS.skillBytes / 1048576}MB).`;
    else if (entries.length > PLUGIN_LIMITS.filesPerSkill + 1) blocked = `Quá nhiều file (${entries.length}, tối đa ${PLUGIN_LIMITS.filesPerSkill}).`;
    const sc = scan(entries);
    if (src.include?.length && !src.include.some((x) => x === name || x === dir || dir.endsWith("/" + x))) continue;
    if (src.exclude?.some((x) => x === name || x === dir || dir.endsWith("/" + x))) continue;
    out.push({ dir, entries, report: { name, description, dir, repo, files: entries.length, size, scripts: sc.scripts, license: lk.name, licenseKind: PROPRIETARY_HINT.test(lt) ? "proprietary" : lk.kind, risk: sc.risk, flags: sc.flags, ...(blocked ? { blocked } : {}) } });
  }
  return out;
}

// Gom mọi nguồn của plugin, bỏ skill trùng tên (giữ bản đầu tiên, ưu tiên thư mục .claude/skills và skills/).
async function collect(def: PluginDef) {
  const commits: Record<string, string> = {};
  const all: Found[] = [];
  for (const s of def.sources) {
    const commit = commits[s.repo] ?? (commits[s.repo] = await resolveCommit(s.repo, s.ref));
    all.push(...(await readPackage(s.repo, commit, s)));
  }
  const pref = (f: Found) => (/(^|\/)\.claude\/skills\//.test(f.dir + "/") ? 0 : /(^|\/)skills\//.test(f.dir + "/") ? 1 : 2);
  all.sort((a, b) => pref(a) - pref(b));
  const seen = new Map<string, Found>();
  for (const f of all) {
    const prev = seen.get(f.report.name);
    if (prev && !f.report.blocked) { f.report.duplicateOf = `${prev.report.repo}/${prev.dir}`; continue; }
    if (!prev) seen.set(f.report.name, f);
  }
  return { commits, found: all };
}

export async function previewPlugin(def: PluginDef): Promise<Preview> {
  const { commits, found } = await collect(def);
  const ok = found.filter((f) => !f.report.blocked && !f.report.duplicateOf);
  return { def, skills: found.map((f) => f.report), commits, size: ok.reduce((a, f) => a + f.report.size, 0), installable: ok.length };
}

// ---------------------------------------------------------------- cài / cập nhật / gỡ
type Row = { id: string; owner: string; slug: string; catalog_id: string | null; name: string; description: string; author: string | null; homepage: string | null; color: string | null;
  studio: string | null; auto_tag: number; everywhere: number; enabled: number; sources: string; commits: string; size: number; created_at: number; updated_at: number; checked_at: number | null; latest: string | null };
type SRow = { id: string; plugin_id: string; name: string; description: string; body: string; storage_path: string; files: string; report: string; enabled: number; use_count: number; last_used_at: number | null };

const slugOk = (s: string) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(s);
export async function installPlugin(owner: string, def: PluginDef, opts: { skip?: string[]; by?: string } = {}) {
  const d = init();
  if (!slugOk(def.slug)) fail("Tên plugin không hợp lệ.");
  const existing = d.prepare("SELECT * FROM plugins WHERE owner = ? AND slug = ?").get(owner, def.slug) as Row | undefined;
  const used = d.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM plugins WHERE owner = ?").get(owner) as { n: number; b: number };
  const who = owner === "org" ? "Thư viện chung của tổ chức" : "Tài khoản của bạn";
  const cap = capOf(owner);
  if (!existing && used.n >= cap.n) fail(`${who} đã có ${used.n} plugin, mức tối đa là ${cap.n}. Gỡ bớt plugin không dùng trong Kho kỹ năng (⋯ › Gỡ) rồi cài lại.`);
  const { commits, found } = await collect(def);
  // Skill người quản lý đã xóa khỏi thư viện (Quét skill rác → Xóa) không quay lại khi cập nhật từ repo.
  const removed = new Set(existing ? (d.prepare("SELECT name FROM plugin_removed WHERE plugin_id = ?").all(existing.id) as { name: string }[]).map((r) => r.name) : []);
  const keep = found.filter((f) => !f.report.blocked && !f.report.duplicateOf && !opts.skip?.includes(f.report.name) && !removed.has(f.report.name)).slice(0, PLUGIN_LIMITS.skills);
  if (!keep.length) {
    const why = [...new Set(found.map((f) => f.report.blocked ?? (f.report.duplicateOf ? `trùng ${f.report.duplicateOf}` : "")).filter(Boolean))];
    fail(found.length ? `Không có skill nào cài được trong gói này: ${why.join(" ") || "đã bỏ chọn hoặc đã xóa hết."}` : "Không tìm thấy SKILL.md nào trong gói này.");
  }
  const size = keep.reduce((a, f) => a + f.report.size, 0);
  if (size > PLUGIN_LIMITS.pluginBytes) fail(`Plugin quá lớn (${(size / 1048576).toFixed(0)}MB, tối đa ${PLUGIN_LIMITS.pluginBytes / 1048576}MB). Hãy bỏ bớt skill.`);
  if (used.b - (existing?.size ?? 0) + size > cap.b) fail(`${who} đã dùng ${(used.b / 1073741824).toFixed(1)}GB cho plugin, cài thêm gói này (${(size / 1048576).toFixed(0)}MB) sẽ vượt mức ${cap.b / 1073741824}GB. Gỡ bớt plugin không dùng trong Kho kỹ năng (⋯ › Gỡ) rồi cài lại.`);
  const id = existing?.id ?? "pl_" + crypto.randomBytes(8).toString("hex");
  const stamp = Date.now().toString(36);
  const prevSkills = existing ? (d.prepare("SELECT name, enabled, use_count, last_used_at FROM plugin_skills WHERE plugin_id = ?").all(id) as { name: string; enabled: number; use_count: number; last_used_at: number | null }[]) : [];
  // Skill tải lên thủ công (Thêm skill từ file zip) được giữ qua lần cài lại (restoreUploads): tệp của chúng cũng phải còn trên đĩa.
  const uploadDirs = new Set(existing ? uploadsOf(id).map((u) => u.storage_path.split("/")[2]) : []);
  const rows: SRow[] = [];
  for (const f of keep) {
    const p = parseEntries(f.entries, [], PLUGIN_LIMITS.filesPerSkill);
    const rel = path.posix.join("_plugins", id, stamp, p.name);
    const dir = path.join(ROOT, rel);
    for (const e of p.entries) {
      const dest = path.join(dir, e.path);
      if (!dest.startsWith(dir + path.sep)) fail("Đường dẫn không an toàn trong gói.");
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, e.data);
    }
    const old = prevSkills.find((x) => x.name === p.name);
    rows.push({ id: crypto.randomUUID(), plugin_id: id, name: p.name, description: p.description, body: p.body, storage_path: rel, files: JSON.stringify(p.files), report: JSON.stringify(f.report), enabled: old ? old.enabled : 1, use_count: old?.use_count ?? 0, last_used_at: old?.last_used_at ?? null });
  }
  const now = Date.now();
  d.transaction(() => {
    if (existing) {
      d.prepare("UPDATE plugins SET name = ?, description = ?, author = ?, homepage = ?, color = ?, sources = ?, commits = ?, size = ?, updated_at = ?, checked_at = ?, latest = NULL WHERE id = ?")
        .run(def.name, def.description, def.author ?? null, def.homepage ?? null, def.color ?? null, JSON.stringify(def.sources), JSON.stringify(commits), size, now, now, id);
      d.prepare("DELETE FROM plugin_skills WHERE plugin_id = ?").run(id);
    } else {
      d.prepare(`INSERT INTO plugins (id, owner, slug, catalog_id, name, description, author, homepage, color, studio, everywhere, enabled, sources, commits, size, created_at, updated_at, checked_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`)
        .run(id, owner, def.slug, def.catalogId ?? null, def.name, def.description, def.author ?? null, def.homepage ?? null, def.color ?? null, def.studio ?? null, def.everywhere ? 1 : 0, JSON.stringify(def.sources), JSON.stringify(commits), size, now, now, now);
    }
    const ins = d.prepare("INSERT INTO plugin_skills (id, plugin_id, name, description, body, storage_path, files, report, enabled, use_count, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    for (const r of rows) ins.run(r.id, r.plugin_id, r.name, r.description, r.body, r.storage_path, r.files, r.report, r.enabled, r.use_count, r.last_used_at);
    // Skill bỏ chọn lúc cài cũng không quay lại khi cập nhật (trước đây "Cập nhật" cài lại cả những skill người dùng đã bỏ chọn).
    for (const n of opts.skip ?? []) if (found.some((f) => f.report.name === n)) d.prepare("INSERT OR IGNORE INTO plugin_removed (plugin_id, name, at) VALUES (?, ?, ?)").run(id, n, now);
  })();
  // Xóa bản cũ trên đĩa sau khi bản mới đã ghi xong.
  for (const e of await fs.readdir(path.join(PROOT(), id)).catch(() => [] as string[])) if (e !== stamp && !uploadDirs.has(e)) await fs.rm(path.join(PROOT(), id, e), { recursive: true, force: true });
  tagPlugin(id, opts.by ?? (owner === "org" ? undefined : owner));
  touch();
  return getPlugin(id)!;
}

// Skill của plugin không gắn studio: Synchro tự xếp vào Tài liệu / Trình bày / Thiết kế (skillstudio.ts) để chúng vào thư viện của mục đó
// ở trang Artifacts. Plugin studio giữ đúng danh sách đã chọn, không tự thêm sang mục khác. by: tài khoản có model để xếp lại ở nền.
// Thư viện của danh mục Claude (~18.000 skill) chỉ qua bộ luật chặt: nhờ model từng skill là đốt gói của người dùng.
const REFINE_MAX = 5;
function tagOne(id: string, by?: string) {
  const d = init();
  const pl = d.prepare("SELECT studio, catalog_id, auto_tag FROM plugins WHERE id = ?").get(id) as { studio: string | null; catalog_id: string | null; auto_tag: number } | undefined;
  if (!pl) return;
  // Không xếp mục: bỏ nhãn tự động, giữ mục người dùng tự chọn cho từng skill.
  if (!pl.studio && !pl.auto_tag) { keepPluginTags(id, (d.prepare("SELECT name FROM plugin_skills WHERE plugin_id = ?").all(id) as { name: string }[]).map((r) => r.name)); dropAutoTags(id); return; }
  if (pl.catalog_id?.startsWith("cd:") && !pl.studio) { const st = dirStudios(pl.catalog_id); classifyCatalog(id, d.prepare("SELECT name, description FROM plugin_skills WHERE plugin_id = ?").all(id) as { name: string; description: string }[], st ? (n) => st[n] ?? null : undefined); return; }
  const rows = d.prepare("SELECT name, description, body FROM plugin_skills WHERE plugin_id = ?").all(id) as { name: string; description: string; body: string }[];
  keepPluginTags(id, rows.map((r) => r.name));
  if (pl.studio) return;
  // Nhờ model từng skill là tốn lượt của gói người dùng và họ không hề biết: chỉ làm với thư viện nhỏ, thư viện lớn hay thư viện chung giữ kết quả bộ luật.
  const ask = !!by && rows.length <= REFINE_MAX;
  const unsure = rows.map((r) => ({ key: pluginKey(id, r.name), r })).filter((x) => classify(x.key, x.r, !ask));
  if (ask) for (const x of unsure) refine(by!, x.key, x.r);
}
function tagPlugin(id: string, by?: string) { if (holdTags(() => tagOne(id, by))) bumpTags(); }
/** Xếp mục cho mọi skill của plugin chưa xếp, một lần sau mỗi lần khởi động (kể cả sau deploy, không ai phải bấm gì). Chữ ký không đổi thì bỏ qua, nên các lần sau rất nhanh.
 *  Mỗi đợt tối đa ~12 ms rồi nhường vòng lặp sự kiện (luồng chữ của mọi người không dừng theo), ghi cả đợt trong một giao dịch.
 *  Chỉ báo đổi nhãn một lần sau cùng: báo giữa chừng là bộ đệm skill của chat phải dựng lại liên tục. */
export async function ensurePluginTags() {
  const d = init();
  const ids = (d.prepare("SELECT id FROM plugins WHERE studio IS NULL AND auto_tag = 1").all() as { id: string }[]).map((r) => r.id);
  let i = 0, changed = false;
  while (i < ids.length) {
    const t0 = Date.now();
    if (holdTags(() => d.transaction(() => { while (i < ids.length && Date.now() - t0 < 12) tagOne(ids[i++]); })())) changed = true;
    await new Promise((ok) => setImmediate(ok));
  }
  if (changed) bumpTags();
}

// Thêm skill từ file zip tải lên (vd. bộ skill không có trên GitHub) vào một plugin có sẵn.
export async function addZipToPlugin(id: string, buf: Buffer) {
  const d = init();
  const pl = d.prepare("SELECT * FROM plugins WHERE id = ?").get(id) as Row | undefined;
  if (!pl) fail("Không tìm thấy plugin.", 404);
  if (buf.length > PLUGIN_LIMITS.zip) fail("File zip quá lớn.");
  try { checkEntries(buf); } catch { fail("Gói có quá nhiều tệp. Hãy bỏ bớt rồi tải lên lại."); }
  const zip = await JSZip.loadAsync(buf).catch(() => fail("Không đọc được file zip."));
  await measureZip(zip, SKILL_ZIP_MAX).catch(() => fail("Dung lượng sau khi giải nén quá lớn hoặc file nén bị hỏng"));
  const files = Object.values(zip.files).filter((f) => !f.dir).map((f) => ({ f, p: f.name.replace(/\\/g, "/") })).filter(({ p }) => !p.split("/").includes("..") && !p.startsWith("/") && p.split("/").every(okSeg));
  const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
  let roots = files.filter(({ p }) => path.posix.basename(p) === "SKILL.md").map(({ p }) => dirOf(p));
  roots = roots.filter((r) => !roots.some((o) => o !== r && (o === "" || r.startsWith(o + "/"))));
  if (!roots.length) fail("Không tìm thấy SKILL.md trong file zip.");
  const added: string[] = [];
  const stamp = "up" + Date.now().toString(36);
  for (const dir of roots) {
    const entries: Entry[] = [];
    for (const { f, p } of files) {
      if (dir && !p.startsWith(dir + "/")) continue;
      const r = dir ? p.slice(dir.length + 1) : p;
      if (r !== "SKILL.md" && !isAllowed(r)) continue;
      entries.push({ path: r, data: await f.async("nodebuffer") });
    }
    const p = parseEntries(entries, [], PLUGIN_LIMITS.filesPerSkill);
    const sc = scan(entries);
    const rel = path.posix.join("_plugins", id, stamp, p.name);
    for (const e of p.entries) { const dest = path.join(ROOT, rel, e.path); await fs.mkdir(path.dirname(dest), { recursive: true }); await fs.writeFile(dest, e.data); }
    const report: SkillReport = { name: p.name, description: p.description, dir: dir || ".", repo: "upload", files: entries.length, size: entries.reduce((a, e) => a + e.data.length, 0), scripts: sc.scripts, license: "Tải lên", licenseKind: "unknown", risk: sc.risk, flags: sc.flags };
    d.prepare(`INSERT INTO plugin_skills (id, plugin_id, name, description, body, storage_path, files, report, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(plugin_id, name) DO UPDATE SET description = excluded.description, body = excluded.body, storage_path = excluded.storage_path, files = excluded.files, report = excluded.report`)
      .run(crypto.randomUUID(), id, p.name, p.description, p.body, rel, JSON.stringify(p.files), JSON.stringify(report));
    added.push(p.name);
  }
  // Ghi nhớ để lần cập nhật từ GitHub không làm mất skill tải lên.
  const srcs = JSON.parse(pl!.sources) as Source[];
  d.prepare("UPDATE plugins SET sources = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(srcs), Date.now(), id);
  tagPlugin(id, pl!.owner === "org" ? undefined : pl!.owner);
  touch();
  return { added, plugin: getPlugin(id)! };
}

/**
 * Thêm một skill (đã kiểm tra, tệp nằm ở data/skills/…) vào "Thư viện cho mọi người": một thư viện một skill của tổ chức, mọi tài khoản dùng
 * được như các thư viện khác. Tạo skill mới (dán link, tải lên, Synchro viết, lưu cách làm) chọn "cho mọi người" thì đi đường này.
 * Cùng tên thì cập nhật thư viện đó. by: người thêm (hiện ở dòng "từ …"); source: link gốc nếu có.
 */
export async function publishSkill(s: Skill, by: { name: string; source?: string }) {
  const d = init();
  const base = path.join(ROOT, s.storage_path);
  const entries: Entry[] = [];
  const walk = async (dir: string) => {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full);
      else entries.push({ path: path.relative(base, full).split(path.sep).join("/"), data: await fs.readFile(full) });
    }
  };
  await walk(base).catch(() => fail("Không còn tệp của skill này trên máy chủ.", 410));
  const p = parseEntries(entries, [], PLUGIN_LIMITS.filesPerSkill);
  const slug = `skill-${p.name}`.slice(0, 41).replace(/-+$/, "");
  const existing = d.prepare("SELECT * FROM plugins WHERE owner = 'org' AND slug = ?").get(slug) as Row | undefined;
  if (!existing && (d.prepare("SELECT COUNT(*) AS n FROM plugins WHERE owner = 'org'").get() as { n: number }).n >= PLUGIN_LIMITS.orgPlugins) fail(`Thư viện cho mọi người đã đủ ${PLUGIN_LIMITS.orgPlugins} mục.`);
  const id = existing?.id ?? "pl_" + crypto.randomBytes(8).toString("hex");
  const stamp = "sk" + Date.now().toString(36);
  const rel = path.posix.join("_plugins", id, stamp, p.name);
  for (const e of p.entries) {
    const dest = path.join(ROOT, rel, e.path);
    if (!dest.startsWith(path.join(ROOT, rel) + path.sep)) fail("Đường dẫn không an toàn trong skill.");
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, e.data);
  }
  const sc = scan(p.entries);
  const size = p.entries.reduce((a, e) => a + e.data.length, 0);
  const report: SkillReport = { name: p.name, description: p.description, dir: ".", repo: by.source ?? "synchro", files: p.entries.length, size, scripts: sc.scripts, license: "Thêm từ Kho kỹ năng", licenseKind: "unknown", risk: sc.risk, flags: sc.flags };
  const title = /^#\s+(.+)$/m.exec(p.body)?.[1]?.replace(/[*_`]/g, "").trim().slice(0, 80) || p.name;
  const now = Date.now();
  d.transaction(() => {
    if (existing) {
      d.prepare("UPDATE plugins SET name = ?, description = ?, author = ?, homepage = ?, size = ?, updated_at = ? WHERE id = ?").run(title, p.description, by.name, by.source ?? null, size, now, id);
      d.prepare("DELETE FROM plugin_skills WHERE plugin_id = ?").run(id);
    } else {
      d.prepare(`INSERT INTO plugins (id, owner, slug, catalog_id, name, description, author, homepage, color, studio, everywhere, enabled, sources, commits, size, created_at, updated_at, checked_at)
        VALUES (?, 'org', ?, NULL, ?, ?, ?, ?, NULL, NULL, 0, 1, '[]', '{}', ?, ?, ?, ?)`).run(id, slug, title, p.description, by.name, by.source ?? null, size, now, now, now);
    }
    d.prepare("INSERT INTO plugin_skills (id, plugin_id, name, description, body, storage_path, files, report, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)")
      .run(crypto.randomUUID(), id, p.name, p.description, p.body, rel, JSON.stringify(p.files), JSON.stringify(report));
  })();
  for (const e of await fs.readdir(path.join(PROOT(), id)).catch(() => [] as string[])) if (e !== stamp) await fs.rm(path.join(PROOT(), id, e), { recursive: true, force: true });
  tagPlugin(id, s.user_id);
  touch();
  return getPlugin(id)!;
}

/** Xóa hẳn một số skill khỏi thư viện (tệp trên đĩa, mục ở Artifacts) và ghi nhớ để lần cập nhật từ repo không thêm lại.
 *  Thư viện không còn skill nào thì gỡ luôn thư viện (uninstalled). */
export async function removePluginSkills(id: string, names: string[]) {
  const d = init();
  const rows = (d.prepare("SELECT name, storage_path, report FROM plugin_skills WHERE plugin_id = ?").all(id) as { name: string; storage_path: string; report: string }[]).filter((r) => names.includes(r.name));
  if (!rows.length) return { removed: [] as string[], uninstalled: false };
  const now = Date.now();
  d.transaction(() => {
    for (const r of rows) {
      d.prepare("DELETE FROM plugin_skills WHERE plugin_id = ? AND name = ?").run(id, r.name);
      d.prepare("INSERT OR REPLACE INTO plugin_removed (plugin_id, name, at) VALUES (?, ?, ?)").run(id, r.name, now);
      dropTag(pluginKey(id, r.name));
    }
  })();
  const base = path.join(PROOT(), id);
  touch();
  for (const r of rows) { const dir = path.join(ROOT, r.storage_path); if (dir.startsWith(base + path.sep)) await fs.rm(dir, { recursive: true, force: true }); }
  const left = d.prepare("SELECT report FROM plugin_skills WHERE plugin_id = ?").all(id) as { report: string }[];
  if (!left.length) { await removePlugin(id); return { removed: rows.map((r) => r.name), uninstalled: true }; }
  d.prepare("UPDATE plugins SET size = ?, updated_at = ? WHERE id = ?").run(left.reduce((a, r) => a + ((JSON.parse(r.report) as SkillReport).size ?? 0), 0), now, id);
  return { removed: rows.map((r) => r.name), uninstalled: false };
}

export async function removePlugin(id: string) {
  init().prepare("DELETE FROM plugins WHERE id = ?").run(id);
  touch();
  dropPluginTags(id);
  await fs.rm(path.join(PROOT(), id), { recursive: true, force: true });
}

// Kiểm tra cập nhật: commit mới nhất của từng nguồn khác commit đã cài thì ghi lại để giao diện hiện nút "Cập nhật".
export async function checkUpdate(id: string) {
  const d = init();
  const pl = d.prepare("SELECT * FROM plugins WHERE id = ?").get(id) as Row | undefined;
  if (!pl) return fail("Không tìm thấy plugin.", 404);
  const srcs = JSON.parse(pl.sources) as Source[];
  const cur = JSON.parse(pl.commits) as Record<string, string>;
  const latest: Record<string, string> = {};
  for (const s of srcs) latest[s.repo] ??= await resolveCommit(s.repo, s.ref);
  const changed = Object.entries(latest).filter(([r, c]) => cur[r] && /^[0-9a-f]{40}$/.test(c) && c !== cur[r]).map(([r]) => r);
  d.prepare("UPDATE plugins SET checked_at = ?, latest = ? WHERE id = ?").run(Date.now(), changed.length ? JSON.stringify(latest) : null, id);
  touch();
  return { changed };
}
export async function updatePlugin(id: string) {
  const pl = init().prepare("SELECT * FROM plugins WHERE id = ?").get(id) as Row | undefined;
  if (!pl) return fail("Không tìm thấy plugin.", 404);
  const uploads = uploadsOf(id);
  const out = await installPlugin(pl.owner, { catalogId: pl.catalog_id ?? undefined, slug: pl.slug, name: pl.name, description: pl.description, author: pl.author ?? undefined, homepage: pl.homepage ?? undefined, color: pl.color ?? undefined, studio: (pl.studio as Studio) ?? null, everywhere: !!pl.everywhere, sources: JSON.parse(pl.sources) });
  restoreUploads(id, uploads, pl.owner);
  return out;
}
// Giữ skill tải lên thủ công (không có trên GitHub) qua lần cài lại từ GitHub.
const uploadsOf = (id: string) => init().prepare("SELECT * FROM plugin_skills WHERE plugin_id = ? AND report LIKE '%\"repo\":\"upload\"%'").all(id) as SRow[];
function restoreUploads(id: string, uploads: SRow[], owner: string) {
  if (!uploads.length) return;
  const ins = init().prepare("INSERT OR IGNORE INTO plugin_skills (id, plugin_id, name, description, body, storage_path, files, report, enabled, use_count, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  for (const u of uploads) ins.run(u.id, u.plugin_id, u.name, u.description, u.body, u.storage_path, u.files, u.report, u.enabled, u.use_count, u.last_used_at);
  touch();
  tagPlugin(id, owner === "org" ? undefined : owner);
}

// ---------------------------------------------------------------- đọc
type Pref = { enabled: number | null; everywhere: number | null };
const mineOf = (r: Pick<Row, "everywhere">, pref?: Pref) => ({ enabled: pref?.enabled === null || pref?.enabled === undefined ? true : !!pref.enabled, everywhere: pref?.everywhere === null || pref?.everywhere === undefined ? !!r.everywhere : !!pref.everywhere });
const prefsOf = (uid: string) => new Map((init().prepare("SELECT plugin_id, enabled, everywhere FROM plugin_prefs WHERE user_id = ?").all(uid) as (Pref & { plugin_id: string })[]).map((p) => [p.plugin_id, p]));
const modeOf = (r: Pick<Row, "studio" | "auto_tag">): StudioMode => (r.studio as Studio | null) ?? (r.auto_tag ? "auto" : "none");
function head(r: Row, pref?: Pref): Omit<PublicPlugin, "skills" | "risk" | "licenses"> {
  return {
    id: r.id, scope: r.owner === "org" ? "org" : "personal", slug: r.slug, catalogId: r.catalog_id, name: r.name, description: r.description, author: r.author, homepage: r.homepage, color: r.color,
    studio: (r.studio as Studio) ?? null, studioMode: modeOf(r), everywhere: !!r.everywhere, enabled: !!r.enabled, mine: mineOf(r, pref),
    sources: JSON.parse(r.sources), commits: JSON.parse(r.commits), size: r.size, updatedAt: r.updated_at, checkedAt: r.checked_at, updateAvailable: !!r.latest,
  };
}
function pub(r: Row, uid?: string): PublicPlugin {
  const skills = (init().prepare("SELECT * FROM plugin_skills WHERE plugin_id = ? ORDER BY name").all(r.id) as SRow[]).map((s) => ({ id: s.id, name: s.name, description: s.description, enabled: !!s.enabled, report: JSON.parse(s.report) as SkillReport, useCount: s.use_count, lastUsed: s.last_used_at }));
  const pref = uid ? (init().prepare("SELECT enabled, everywhere FROM plugin_prefs WHERE user_id = ? AND plugin_id = ?").get(uid, r.id) as Pref | undefined) : undefined;
  const risk = skills.reduce<Risk>((a, s) => (RANK[s.report.risk] > RANK[a] ? s.report.risk : a), "none");
  return { ...head(r, pref), skills, risk, licenses: [...new Set(skills.map((s) => s.report.license))], detected: pluginDetected(r.id, !r.auto_tag) };
}
export const getPlugin = (id: string, uid?: string) => { const r = init().prepare("SELECT * FROM plugins WHERE id = ?").get(id) as Row | undefined; return r ? pub(r, uid) : null; };
export const pluginOwner = (id: string) => (init().prepare("SELECT owner FROM plugins WHERE id = ?").get(id) as { owner: string } | undefined)?.owner ?? null;
// Plugin người này thấy: của tổ chức (quản trị viên cài) và của riêng họ. Đọc một lượt (không truy vấn từng plugin); mức rủi ro và giấy phép
// của từng thư viện tính sẵn trong bộ đệm.
// Thư viện của danh mục Claude ("cd:…", ~3.000) không nằm trong danh sách này: xem và quản lý ở tab Khám phá (theo trang). Gửi cả danh mục
// mỗi lần mở Kho kỹ năng là 4MB+ và trang chờ 1,5 giây. catalogInstalled() đếm số đã cài để hiện một dòng tóm tắt.
const isCatRow = (r: Row) => !!r.catalog_id?.startsWith("cd:");
export function listPlugins(uid: string): PluginSummary[] {
  const c = snap(), prefs = prefsOf(uid);
  return c.rows.filter((r) => (r.owner === "org" || r.owner === uid) && !isCatRow(r)).map((r) => ({ ...head(r, prefs.get(r.id)), ...c.meta.get(r.id)!, skills: c.lite.get(r.id) ?? [] }));
}
export function catalogInstalled(uid: string): { libraries: number; skills: number } {
  const c = snap();
  const rows = c.rows.filter((r) => (r.owner === "org" || r.owner === uid) && isCatRow(r));
  return { libraries: rows.length, skills: rows.reduce((a, r) => a + (c.lite.get(r.id)?.length ?? 0), 0) };
}

/** Bản rút gọn (trang chủ, bảng lệnh, menu + ở ô chat): chỉ tên, trạng thái và số skill — không có danh sách skill (vài MB với cả danh mục). */
export type PluginLite = Pick<
  PluginSummary, "id" | "scope" | "slug" | "catalogId" | "name" | "studio" | "enabled" | "mine"
> & { skillCount: number; /** Tên skill khớp câu tìm, khi tên thư viện không khớp. */ hit?: string };
// Thư viện từ danh mục có thể lên tới hơn 3.000 tên: không gửi hết (hơn 100 KB mỗi lần mở bảng lệnh), chỉ tìm khi người
// dùng gõ (q). Câu tìm khớp tên một skill bên trong thì cũng ra thư viện đó, kể cả thư viện ngoài danh mục.
export function listPluginsLite(uid: string, q?: string): PluginLite[] {
  const c = snap(), prefs = prefsOf(uid), words = q ? fold(q).split(/\s+/).filter(Boolean) : null;
  const all = (t: string) => !!words && words.every((w) => t.includes(w));
  const out: PluginLite[] = [];
  for (const r of c.rows) {
    if (r.owner !== "org" && r.owner !== uid) continue;
    const skills = c.lite.get(r.id) ?? [];
    let hit: string | undefined;
    if (!words) { if (isCatRow(r)) continue; }
    else if (out.length >= 60) break;
    else if (all(fold(r.name)) || all(r.slug.toLowerCase())) { if (!isCatRow(r)) continue; }
    else if (!(hit = skills.find((s) => all(s.name.toLowerCase()))?.name)) continue;
    out.push({
      id: r.id, scope: r.owner === "org" ? "org" : "personal", slug: r.slug, catalogId: r.catalog_id, name: r.name,
      studio: (r.studio as Studio) ?? null, enabled: !!r.enabled, mine: mineOf(r, prefs.get(r.id)),
      skillCount: skills.length, ...(hit ? { hit } : {}),
    });
  }
  return out;
}

/** Nội dung mọi skill trong các thư viện người này thấy, kể cả skill đang tắt (Kho kỹ năng → Quét skill rác). keep: chỉ đọc các thư viện này. */
export function pluginSkillsOf(uid: string, keep: (p: PluginSummary) => boolean = () => true): { p: PluginSummary; rows: { name: string; description: string; body: string; files: number; enabled: boolean }[] }[] {
  const st = init().prepare("SELECT name, description, body, files, enabled FROM plugin_skills WHERE plugin_id = ? ORDER BY name");
  return listPlugins(uid).filter(keep).map((p) => ({ p, rows: (st.all(p.id) as Pick<SRow, "name" | "description" | "body" | "files" | "enabled">[]).map((r) => ({ name: r.name, description: r.description, body: r.body, files: (JSON.parse(r.files) as unknown[]).length, enabled: !!r.enabled })) }));
}

// studio: "auto" | "none" | tên mục. null (bản cũ của trang) nghĩa là Tự động nhận diện: đúng việc plugin không gắn studio vẫn làm từ trước.
export function setPlugin(id: string, patch:{ enabled?: boolean; everywhere?: boolean; studio?: StudioMode | null; skills?: Record<string, boolean> }) {
  const d = init();
  if (typeof patch.enabled === "boolean") d.prepare("UPDATE plugins SET enabled = ? WHERE id = ?").run(patch.enabled ? 1 : 0, id);
  if (typeof patch.everywhere === "boolean") d.prepare("UPDATE plugins SET everywhere = ? WHERE id = ?").run(patch.everywhere ? 1 : 0, id);
  const m = patch.studio;
  if (m === null || m === "auto" || m === "none" || (typeof m === "string" && STUDIOS.includes(m))) {
    d.prepare("UPDATE plugins SET studio = ?, auto_tag = ? WHERE id = ?").run(m === null || m === "auto" || m === "none" ? null : m, m === "none" ? 0 : 1, id);
    // Không truyền tài khoản: đổi menu chỉ chạy bộ luật, không tiêu gói của người dùng cho từng skill mà không báo trước. Model xếp lại khi cài hoặc cập nhật plugin.
    tagPlugin(id);
  }
  if (patch.skills && typeof patch.skills === "object") for (const [n, on] of Object.entries(patch.skills)) d.prepare("UPDATE plugin_skills SET enabled = ? WHERE plugin_id = ? AND name = ?").run(on ? 1 : 0, id, n);
  touch();
}
// Lựa chọn riêng của một người với plugin của tổ chức (tắt cho mình, dùng mọi nơi hay không).
export function setPref(uid: string, id: string, p: { enabled?: boolean; everywhere?: boolean }) {
  const d = init();
  const cur = d.prepare("SELECT enabled, everywhere FROM plugin_prefs WHERE user_id = ? AND plugin_id = ?").get(uid, id) as Pref | undefined;
  d.prepare("INSERT INTO plugin_prefs (user_id, plugin_id, enabled, everywhere) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, plugin_id) DO UPDATE SET enabled = excluded.enabled, everywhere = excluded.everywhere")
    .run(uid, id, typeof p.enabled === "boolean" ? (p.enabled ? 1 : 0) : cur?.enabled ?? null, typeof p.everywhere === "boolean" ? (p.everywhere ? 1 : 0) : cur?.everywhere ?? null);
  bumpPrefs();
}

// ---------------------------------------------------------------- bộ đệm thư viện (dùng trong chat)
// Như Claude: model chỉ thấy tên và mô tả, nội dung skill (body, danh sách tệp) chỉ đọc từ cơ sở dữ liệu khi model mở skill đó. Trước đây
// mỗi lượt chat đọc lại toàn bộ nội dung mọi skill của mọi thư viện, vài lần (mỗi studio một lần) — với cả danh mục của Claude là hàng trăm MB
// mỗi lượt. Giờ cả kho (không có nội dung) nằm sẵn trong bộ nhớ, chỉ dựng lại khi thư viện đổi (touch) hoặc nhãn mục đổi (tagRev).
// Trùng tên giữa các thư viện: thư viện cài trước (studio trước hết) giữ tên gốc, thư viện sau gọi theo kiểu Claude "thư-viện:skill",
// nên mọi skill đều gọi được bằng một tên duy nhất.
type CRow = { id: string; plugin_id: string; name: string; description: string; storage_path: string; use_count: number; enabled: number; report: string; last_used_at: number | null };
type Cache = { seq: number; rev: number; tags: number; at: number; rows: Row[]; meta: Map<string, { risk: Risk; licenses: string[] }>; lite: Map<string, PluginSummary["skills"]>;
  skills: Map<string, Skill[]>; tagged: Record<Studio, Map<string, Skill[]>>;
  // Thứ khác tính từ đúng bản này (bộ skill của từng người, chat/skillset.ts): bản này bị thay là bỏ theo.
  memo: Map<string, unknown> };
const CG = globalThis as unknown as { __plSeq?: number; __plRev?: number; __plCache?: Cache | null; __plBulk?: boolean;
  __plBuild?: Promise<void> | null; __plSoon?: ReturnType<typeof setTimeout>; __plUsed?: boolean };
// Cài hàng loạt (plugjob.ts) đặt __plBulk: hàng nghìn thư viện được thêm liên tục trong vài giờ, dựng lại bộ đệm sau mỗi thư viện thì lượt chat
// nào cũng phải chờ dựng lại cả kho. Khi đó giữ bộ đệm cũ tối đa 60 giây (thư viện mới vào chat chậm tối đa một phút), chat vẫn mượt.
const touch = () => { CG.__plRev = (CG.__plRev ?? 0) + 1; if (!CG.__plBulk) { CG.__plCache = null; rebuildSoon(); } };
// D4: đăng ký nguồn embed kho skill một lần. enumerate đọc bộ đệm skill hiện tại; payer là chủ sở hữu (chịu chi phí embed).
const SV = globalThis as unknown as { __skillVecReg?: boolean };
function ensureSkillVec() {
  if (SV.__skillVecReg) return;
  SV.__skillVecReg = true;
  registerSkillVecSource(
    () => [...(CG.__plCache?.skills.values() ?? [])].flat().map((k) => ({ item: k.name, text: `${k.name} ${k.description}`, srcAt: CG.__plRev ?? 0 })),
    () => { for (const e of OWNER_EMAILS) { const u = findByEmail(e); if (u) return u.id; } return null; },
  );
}
export const setBulk = (on: boolean) => {
  CG.__plBulk = on;
  if (on) return;
  // Cài xong mà không có gì mới (mọi thư viện đã có sẵn): bản đang giữ vẫn đúng.
  if (CG.__plCache && !sameData(CG.__plCache)) { CG.__plCache = null; rebuildSoon(); }
  zipCache.clear(); trimZips();
};
// Hàm đọc nội dung chỉ giữ id của skill, không giữ cả hàng cơ sở dữ liệu (hàng có report JSON của bản kiểm tra): ~18.000 closure giữ cả hàng là vài chục MB chết.
function lazySkill(r: Pick<CRow, "id" | "plugin_id" | "description" | "storage_path" | "use_count">, name: string, untrusted = false): Skill {
  const id = r.id;
  let full: { body: string; files: Skill["files"] } | null = null;
  const load = () => {
    if (!full) { const x = init().prepare("SELECT body, files FROM plugin_skills WHERE id = ?").get(id) as { body: string; files: string } | undefined; full = { body: x?.body ?? "", files: x ? JSON.parse(x.files) : [] }; }
    return full;
  };
  return {
    id: r.id, user_id: r.plugin_id, name, description: r.description, storage_path: r.storage_path, enabled: true, version: 1, versions: [1],
    created_at: "", updated_at: "", warnings: [], projects: [], use_count: r.use_count, last_used_at: null, source: null,
    // D6: skill của danh mục Claude (cd:…) là bên thứ ba, đánh dấu chưa kiểm chứng để hạ quyền ghi khi nó được đọc trong lượt.
    ...(untrusted ? { untrusted: true } : {}),
    get body() { return load().body; }, get files() { return load().files; },
  };
}
const SNAP_MS = 6 * 3600_000;
const sameData = (c: Cache) => c.rev === (CG.__plRev ?? 0) && c.tags === tagRev();
/** Bản đang giữ dùng được ngay không. Cài hàng loạt thì chấp nhận bản cũ tối đa 60 giây. */
const usable = (c: Cache) => (sameData(c) && Date.now() - c.at < SNAP_MS)
  || (!!CG.__plBulk && Date.now() - c.at < 60_000);
// Dựng ở nền thì có lúc hai bản của kho cùng nằm trong bộ nhớ (~100 MB mỗi bản). Máy sắp hết RAM: để lượt cần tới tự
// dựng như trước, bản cũ đã bỏ rồi mới dựng bản mới. freemem trên macOS không tính bộ đệm tệp nên chỉ xét Linux.
export const roomForSkills = () => process.platform !== "linux" || os.freemem() > 800 * 1048576;
/** Bản cả kho cho chỗ gọi đồng bộ. Lượt chat gọi skillsReady() trước nên hiếm khi phải dựng ở đây. */
function snap(): Cache {
  const c = CG.__plCache;
  if (c && usable(c)) return c;
  // touch() và tagRev() đã báo mọi thay đổi trong tiến trình này; hạn 6 giờ chỉ để phòng thay đổi từ script chạy ngoài,
  // nên hết hạn thì vẫn dùng bản đang có, bản mới dựng ở nền.
  if (c && sameData(c) && roomForSkills()) { void rebuild(); return c; }
  const it = build();
  let step = it.next();
  while (!step.done) step = it.next();
  const cache = install(step.value);
  // Dựng sẵn chỉ mục của bộ định tuyến skill ở nền, không để lượt chat kế tiếp phải chờ.
  void warmSkillIndex([...cache.skills.values()].flat()).catch(() => {});
  return cache;
}
function install(cache: Cache): Cache {
  CG.__plCache = cache;
  CG.__plUsed = true;
  // D4: embed kho skill cho bộ chọn theo nghĩa. Mặc định TẮT (SYNCHRO_SKILL_EMBED != "1") để không thêm tải / chi phí
  // lên VPS đang chạy; chỉ chạy ở nền khi quản trị viên bật và đã nhập khóa embedding. embedPending bỏ qua skill đã
  // embed và không đổi nội dung.
  if (process.env.SYNCHRO_SKILL_EMBED === "1") { ensureSkillVec(); queueSkillEmbed(); }
  return cache;
}
/** Đọc và dựng cả kho, nhường ở mỗi thư viện: chạy một mạch (snap) hay từng lát ở nền (rebuild) đều ra cùng kết quả. */
function* build(): Generator<undefined, Cache> {
  const d = init(), rev = CG.__plRev ?? 0, t = tagRev();
  const rows = d.prepare("SELECT * FROM plugins ORDER BY owner = 'org' DESC, name").all() as Row[];
  // Giữ tên gốc: studio trước, rồi thư viện chọn lọc / người dùng tự cài, sau cùng thư viện của danh mục Claude ("cd:…").
  const isCat = (r: Row) => (r.catalog_id?.startsWith("cd:") ? 1 : 0);
  const order = [...rows].sort((a, b) => (a.studio ? 0 : 1) - (b.studio ? 0 : 1) || isCat(a) - isCat(b) || a.created_at - b.created_at);
  // Đọc theo từng thư viện, không mở một con trỏ trên cả bảng: con trỏ còn mở thì không ai khác dùng được kết nối.
  const ofPlugin = d.prepare(`SELECT id, plugin_id, name, description, storage_path, use_count, enabled, report,
    last_used_at FROM plugin_skills WHERE plugin_id = ? ORDER BY name`);
  const meta = new Map<string, { risk: Risk; licenses: string[] }>(), lite = new Map<string, PluginSummary["skills"]>(), skills = new Map<string, Skill[]>();
  const taken = new Set<string>();
  for (const p of order) {
    const ss = ofPlugin.all(p.id) as CRow[];
    let risk: Risk = "none"; const lic = new Set<string>();
    for (const s of ss) { const rep = JSON.parse(s.report) as SkillReport; if (RANK[rep.risk] > RANK[risk]) risk = rep.risk; lic.add(rep.license); }
    meta.set(p.id, { risk, licenses: [...lic] });
    lite.set(p.id, ss.map((s) => ({ id: s.id, name: s.name, enabled: !!s.enabled, useCount: s.use_count })));
    // Chỉ thư viện của danh mục được đổi tên khi trùng; trùng tên giữa thư viện chọn lọc / người dùng tự cài giữ như cũ (một tên, nhiều thư viện).
    const cat = isCat(p) === 1;
    skills.set(p.id, ss.filter((s) => s.enabled).map((s) => { const name = cat && taken.has(s.name) ? `${p.slug}:${s.name}` : s.name; taken.add(name); return lazySkill(s, name, cat); }));
    yield;
  }
  // Skill đã xếp mục của từng thư viện, tính sẵn một lần: studioSkills chạy 3–4 lần mỗi lượt chat, không tra lại nhãn của từng skill trong ~18.000 skill.
  const tags = new Map(pluginTagRows().map((r) => [r.key, r]));
  const tagged: Cache["tagged"] = { design: new Map(), slides: new Map(), docs: new Map() };
  for (const p of rows) {
    for (const k of skills.get(p.id) ?? []) {
      const row = tags.get(pluginKey(p.id, rawName(k, p.slug)));
      // Plugin ở Không xếp mục: nhãn model còn lưu nhưng không dùng, chỉ giữ mục người dùng tự chọn.
      if (!row || (!p.auto_tag && row.src !== "manual")) continue;
      for (const st of JSON.parse(row.studios) as Studio[]) { const m = tagged[st]; if (!m) continue; const l = m.get(p.id); if (l) l.push(k); else m.set(p.id, [k]); }
    }
    yield;
  }
  const seq = (CG.__plSeq = (CG.__plSeq ?? 0) + 1);
  return { seq, rev, tags: t, at: Date.now(), rows, meta, lite, skills, tagged, memo: new Map() };
}
// Mỗi lát ngắn hơn một khung hình: chữ đang chạy của người khác không khựng khi kho được dựng lại.
const SLICE_MS = 8, TRIES = 5;
/** Dựng lại kho ở nền rồi thay cả bản lẫn chỉ mục tìm skill trong một lần. Nhiều nơi cùng cần thì chờ chung một lần
 *  dựng. Kho đổi giữa chừng thì làm lại từ đầu; đổi liên tục (đang cài hàng loạt) thì nhận bản vừa đọc. */
function rebuild(): Promise<void> {
  const run = async () => {
    const t0 = Date.now();
    for (let n = 1; ; n++) {
      const rev = CG.__plRev ?? 0, tags = tagRev(), it = build();
      const moved = () => n < TRIES && !CG.__plBulk && (rev !== (CG.__plRev ?? 0) || tags !== tagRev());
      let step = it.next(), at = performance.now();
      while (!step.done && !moved()) {
        if (performance.now() - at > SLICE_MS) { await new Promise((ok) => setImmediate(ok)); at = performance.now(); }
        step = it.next();
      }
      if (!step.done) continue;
      const cache = step.value, all = [...cache.skills.values()].flat();
      const ix = await indexAside(all, SLICE_MS, moved);
      if (!ix) continue;
      // Chỗ gọi đồng bộ đã tự dựng đúng bản này trong lúc chờ: giữ bản đó, bộ skill của từng người đang gắn vào nó.
      const now = CG.__plCache;
      if (now && now.at >= t0 && sameData(now)) return;
      install(cache);
      useIndex(ix);
      console.log(`[timing] skills rebuild=${Date.now() - t0}ms skills=${all.length} tries=${n}`);
      return;
    }
  };
  return (CG.__plBuild ??= run()
    // Lỗi đọc cơ sở dữ liệu: chỗ cần kho sẽ tự dựng bằng snap() và báo lỗi thật của nó.
    .catch((e: Error) => { console.error("[plugins] dựng kho skill ở nền:", e.message); })
    .finally(() => { CG.__plBuild = null; }));
}
/** Kho vừa đổi: dựng lại ngay ở nền để lượt chat kế tiếp có sẵn. Đổi dồn dập thì gộp làm một. Chưa ai dùng kho trong
 *  tiến trình này thì thôi. */
function rebuildSoon() {
  if (!CG.__plUsed || CG.__plBulk) return;
  clearTimeout(CG.__plSoon);
  CG.__plSoon = setTimeout(() => {
    if (roomForSkills() && !(CG.__plCache && usable(CG.__plCache))) void rebuild();
  }, 150);
  CG.__plSoon.unref?.();
}
onTags(rebuildSoon);
/** Lượt chat gọi trước khi đọc kho skill: chờ bản đang dựng thay vì dựng chặn cả máy. Bản chỉ hết hạn 6 giờ thì dùng
 *  luôn; thư viện hay nhãn mục vừa đổi thì chờ bản mới. */
export async function skillsReady(): Promise<void> {
  const c = CG.__plCache;
  if (c && (usable(c) || sameData(c))) return;
  if (roomForSkills()) await rebuild();
}
/** Chỗ nhớ thứ tính từ kho hiện tại; kho đổi là có chỗ mới, trống. */
export const skillMemo = () => snap().memo;
// Tên gốc của skill (bỏ tiền tố "thư-viện:" khi trùng tên) để tra nhãn mục.
const rawName = (k: Skill, slug: string) => (k.name.startsWith(slug + ":") ? k.name.slice(slug.length + 1) : k.name);
type Active = { id: string; slug: string; name: string; description: string; studio: Studio | null; everywhere: boolean; cat: boolean };
/** Thư viện đang bật của một người: một lượt chat tính một lần rồi đưa cho các hàm bên dưới. */
export function active(uid: string): Active[] {
  const prefs = prefsOf(uid);
  return snap().rows.filter((r) => (r.owner === "org" || r.owner === uid) && r.enabled && mineOf(r, prefs.get(r.id)).enabled)
    .map((r) => ({ id: r.id, slug: r.slug, name: r.name, description: r.description, studio: (r.studio as Studio) ?? null, everywhere: mineOf(r, prefs.get(r.id)).everywhere, cat: isCatRow(r) }));
}
const skillsOfPlugin = (id: string) => snap().skills.get(id) ?? [];
export const MINE_LABEL = "Kho kỹ năng của bạn";
// Thư viện của một studio (khi người dùng bấm Thiết kế / Trình bày / Tài liệu, và mục lục studio trong chat thường): skill của các plugin
// gắn với studio, cộng skill Synchro tự nhận diện thuộc mục này — skill của người dùng (Kho kỹ năng) và skill của plugin không gắn studio.
// Trùng tên: skill của người dùng trước, rồi plugin studio, rồi plugin khác, sau cùng thư viện của danh mục Claude. auto: những skill được tự thêm (from: nguồn),
// tối đa AUTO_LIST mục, đủ số ở autoTotal. curated: skills.slice(0, curated) là skill người dùng tự cài và chọn lọc, phần sau là của danh mục.
// plugins: tên các nguồn chọn lọc (không kể hàng nghìn thư viện của danh mục: catalogLibs là số thư viện đó).
const AUTO_LIST = 30;
// Bộ luật xếp nhầm thì mỗi người tự sửa được cho riêng mình: thêm hay bỏ từng skill ở từng mục, không đụng tới nhãn chung của thư viện dùng chung.
const overrideDb = () => init();
const overridesOf = (uid: string, studio: Studio) => {
  const rows = overrideDb().prepare("SELECT name, added FROM skill_studio_user WHERE user_id = ? AND studio = ?").all(uid, studio) as { name: string; added: number }[];
  return { add: rows.filter((r) => r.added).map((r) => r.name), drop: new Set(rows.filter((r) => !r.added).map((r) => r.name)) };
};
/** on: true thêm vào mục, false bỏ khỏi mục, null trả về như Synchro tự xếp. */
export function setStudioOverride(uid: string, studio: Studio, name: string, on: boolean | null) {
  const d = overrideDb();
  if (on === null) d.prepare("DELETE FROM skill_studio_user WHERE user_id = ? AND studio = ? AND name = ?").run(uid, studio, name);
  else d.prepare("INSERT OR REPLACE INTO skill_studio_user (user_id, studio, name, added, at) VALUES (?, ?, ?, ?, ?)").run(uid, studio, name, on ? 1 : 0, Date.now());
  bumpPrefs();
}
export function studioSkills(uid: string, studio: Studio, act = active(uid)): { skills: Skill[]; plugins: string[]; auto: { name: string; from: string }[]; autoTotal: number; curated: number; catalogLibs: number } {
  const tagged = snap().tagged[studio];
  const ps = act.filter((p) => p.studio === studio);
  const mine = enabledSkillsByIds(uid, userStudioIds(uid, studio));
  const others = act.flatMap((p) => { const skills = p.studio ? undefined : tagged.get(p.id); return skills ? [{ p, skills }] : []; });
  const skills: Skill[] = [], auto: { name: string; from: string }[] = [], seen = new Set<string>();
  let autoTotal = 0;
  const over = overridesOf(uid, studio);
  const add = (k: Skill, from?: string) => { if (seen.has(k.name) || over.drop.has(k.name)) return; seen.add(k.name); skills.push(k); if (from) { autoTotal++; if (auto.length < AUTO_LIST) auto.push({ name: k.name, from }); } };
  for (const k of mine) add(k, MINE_LABEL);
  if (over.add.length) { const want = new Set(over.add); for (const p of act) { if (!want.size) break; for (const k of skillsOfPlugin(p.id)) if (want.delete(k.name)) add(k, p.name); } }
  for (const p of ps) for (const k of skillsOfPlugin(p.id)) add(k);
  const own = others.filter((o) => !o.p.cat), cat = others.filter((o) => o.p.cat);
  for (const o of own) for (const k of o.skills) add(k, o.p.name);
  const curated = skills.length;
  for (const o of cat) for (const k of o.skills) add(k, o.p.name);
  return { skills, plugins: [...ps.map((p) => p.name), ...(mine.length ? [MINE_LABEL] : []), ...own.map((o) => o.p.name)], auto, autoTotal, curated, catalogLibs: cat.length };
}
// Trang Artifacts hỏi lại mỗi lần mở; mỗi lần tính lại là duyệt cả ~18.000 skill của danh mục cho ba mục (vài chục tới hơn trăm ms chặn cả
// máy chủ). Kết quả giữ theo (người dùng, plRev, tagRev, prefsRev): thư viện, nhãn mục hay lựa chọn riêng (plugin_prefs, thêm / bỏ skill ở
// từng mục) đổi thì bỏ hết. Skill riêng của người dùng (Kho kỹ năng) không đi qua các mốc đó: so thêm dấu của bảng skills (số skill, đang bật,
// lần sửa cuối), và bộ đệm thư viện (snap) đã dựng lại (hạn 6 giờ, cài hàng loạt) thì cũng tính lại. Tối đa SUMMARY_MAX người.
type StudioSummary = Partial<Record<Studio, StudioInfo>>;
type SummaryMemo = { revs: string; map: Map<string, { cache: Cache; fp: string; v: StudioSummary }> };
const SG = globalThis as unknown as { __prefsRev?: number; __sumMemo?: SummaryMemo };
export const prefsRev = () => SG.__prefsRev ?? 0;
const bumpPrefs = () => { SG.__prefsRev = prefsRev() + 1; };
const SUMMARY_MAX = 500;
const userSkillsSig = (uid: string) => {
  const r = init().prepare("SELECT COUNT(*) AS n, COALESCE(SUM(enabled), 0) AS e, COALESCE(MAX(updated_at), 0) AS u FROM skills WHERE user_id = ?").get(uid) as { n: number; e: number; u: number };
  return `${r.n}:${r.e}:${r.u}`;
};
/** Dấu của mọi thứ quyết định bộ skill một người thấy trong chat: kho đã dựng, thư viện tự bật / tắt, skill thêm bớt ở
 *  từng mục, skill tự viết và skill bật riêng cho dự án. Đọc từ cơ sở dữ liệu, không từ bộ đếm trong tiến trình: lúc
 *  đổi bản hai máy chủ cùng chạy, người dùng đổi ở máy chủ này thì máy chủ kia cũng thấy. */
export function skillsStamp(uid: string, project: string | null): string {
  const d = init();
  const over = d.prepare("SELECT studio, name, added FROM skill_studio_user WHERE user_id = ? ORDER BY studio, name");
  const mine = d.prepare(`SELECT skill_id FROM skill_enablement WHERE scope = 'project' AND scope_id = ?
    AND skill_id IN (SELECT id FROM skills WHERE user_id = ?) ORDER BY skill_id`);
  return JSON.stringify([snap().seq, userSkillsSig(uid), [...prefsOf(uid).values()], over.all(uid), project,
    project ? mine.all(project, uid) : []]);
}
function computeSummary(uid: string): StudioSummary {
  const act = active(uid);
  return Object.fromEntries(STUDIOS.map((s) => { const r = studioSkills(uid, s, act); return [s, { name: r.plugins.slice(0, 6).join(", "), skills: r.skills.length, autoTotal: r.autoTotal, catalogLibs: r.catalogLibs, auto: r.auto }]; })
    .filter(([, v]) => (v as StudioInfo).skills > 0)) as StudioSummary;
}
/** Cho trang Artifacts (?view=meta, gửi mỗi lần mở trang nên phải nhỏ): mỗi studio có bao nhiêu skill, từ đâu, vài skill được tự thêm; đủ số ở autoTotal, cả danh sách ở studioPage. */
export function studioSummary(uid: string): StudioSummary {
  const revs = `${CG.__plRev ?? 0}|${tagRev()}|${prefsRev()}`;
  let m = SG.__sumMemo;
  if (!m || m.revs !== revs) m = SG.__sumMemo = { revs, map: new Map() };
  const cache = snap(), fp = userSkillsSig(uid), hit = m.map.get(uid);
  if (hit && hit.cache === cache && hit.fp === fp) { m.map.delete(uid); m.map.set(uid, hit); return hit.v; }
  const v = computeSummary(uid);
  // computeSummary có thể đã dựng lại bộ đệm thư viện: ghi theo bản nó đã dùng.
  m.map.delete(uid);
  m.map.set(uid, { cache: snap(), fp, v });
  if (m.map.size > SUMMARY_MAX) { const oldest = m.map.keys().next().value; if (oldest !== undefined) m.map.delete(oldest); }
  return v;
}
/** Như studioSummary nhưng chỉ đọc kết quả đã tính sẵn, không bao giờ dựng lại bộ đệm thư viện hay duyệt ~18.000 skill (việc đồng bộ có thể
 *  mất hàng trăm ms tới vài giây sau mỗi lần khởi động lại). Trang chủ dựng HTML ở máy chủ (app/page.tsx) dùng bản này: chưa có sẵn thì
 *  trả null, trình duyệt tự hỏi /api/plugins?view=meta như trước, HTML không phải chờ. */
export function studioSummaryCached(uid: string): StudioSummary | null {
  const m = SG.__sumMemo, hit = m?.map.get(uid), c = CG.__plCache;
  if (!m || !hit || !c || m.revs !== `${CG.__plRev ?? 0}|${tagRev()}|${prefsRev()}`) return null;
  // Cùng điều kiện "bộ đệm còn dùng được" của snap(), không gọi snap() (nó tự dựng lại khi hết hạn).
  if (hit.cache !== c || c.rev !== (CG.__plRev ?? 0) || c.tags !== tagRev() || Date.now() - c.at >= 6 * 3600_000) return null;
  return hit.fp === userSkillsSig(uid) ? hit.v : null;
}
/** Số người đang có kết quả studioSummary trong bộ nhớ (kiểm thử). */
export const studioSummaryMemoSize = () => SG.__sumMemo?.map.size ?? 0;
const PAGE = 40;
/** Danh sách skill của một studio theo trang, có tìm kiếm: một mục có thể có hàng nghìn skill, không gửi hết về trình duyệt. */
export function studioPage(uid: string, studio: Studio, q = "", offset = 0) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  const all = studioSkills(uid, studio).skills;
  const match = (k: Skill) => { const t = fold(`${k.name} ${k.description}`); return words.every((w) => t.includes(w)); };
  const hit = words.length ? all.filter(match) : all;
  // Đang tìm: kèm vài skill đúng từ khóa của các thư viện đã cài mà chưa nằm trong mục này, để người dùng tự thêm vào.
  const inShelf = new Set(all.map((k) => k.name)), more: { name: string; description: string }[] = [];
  if (words.join("").length >= 2 && !offset) for (const p of active(uid)) { if (more.length >= 8) break; for (const k of skillsOfPlugin(p.id)) if (more.length < 8 && !inShelf.has(k.name) && match(k)) { inShelf.add(k.name); more.push({ name: k.name, description: k.description.slice(0, 240) }); } }
  return { total: all.length, matched: hit.length, offset, skills: hit.slice(offset, offset + PAGE).map((k) => ({ name: k.name, description: k.description.slice(0, 240) })), more };
}
// Skill của plugin bật "dùng trong mọi cuộc trò chuyện".
export function everywhereSkills(uid: string, act?: Active[]): Skill[] {
  // Đường nhanh hỏi trước mỗi câu: phần lớn không có thư viện nào như vậy, trả lời ngay, không cần kho đã dựng.
  if (!act && !init().prepare(`SELECT 1 FROM plugins p LEFT JOIN plugin_prefs f ON f.plugin_id = p.id AND f.user_id = ?
    WHERE p.owner IN ('org', ?) AND p.enabled AND COALESCE(f.enabled, 1) AND COALESCE(f.everywhere, p.everywhere)
    LIMIT 1`).get(uid, uid)) return [];
  return (act ?? active(uid)).filter((p) => p.everywhere).flatMap((p) => skillsOfPlugin(p.id));
}
// Plugin không gắn studio và chưa bật "mọi cuộc trò chuyện": vào chat thường dưới dạng một thư viện riêng, model tự mở khi cần.
// catalogId: thư viện cài từ danh mục của Claude ("cd:…") được gom theo mục ngành nghề (chatengine.ts).
export function libraryPlugins(uid: string, act = active(uid)): { slug: string; name: string; description: string; catalogId: string | null; skills: Skill[] }[] {
  const cat = new Map(snap().rows.map((r) => [r.id, r.catalog_id]));
  return act.filter((p) => !p.studio && !p.everywhere)
    .map((p) => ({ slug: p.slug, name: p.name, description: p.description, catalogId: cat.get(p.id) ?? null, skills: skillsOfPlugin(p.id) }))
    .filter((l) => l.skills.length);
}
export function recordPluginUse(ids: string[]) {
  const st = init().prepare("UPDATE plugin_skills SET use_count = use_count + 1, last_used_at = ? WHERE id = ?");
  for (const id of ids) st.run(Date.now(), id);
}
export const studioOf = (v: unknown): Studio | null => (typeof v === "string" && (STUDIOS as string[]).includes(v) ? (v as Studio) : null);
export async function removeUserPlugins(uid: string) {
  const ids = (init().prepare("SELECT id FROM plugins WHERE owner = ?").all(uid) as { id: string }[]).map((x) => x.id);
  for (const id of ids) await removePlugin(id);
  init().prepare("DELETE FROM plugin_prefs WHERE user_id = ?").run(uid);
  overrideDb().prepare("DELETE FROM skill_studio_user WHERE user_id = ?").run(uid);
  bumpPrefs();
}
export { isText };

// ---------------------------------------------------------------- cài sẵn 3 studio cho cả tổ chức (một lần)
// Chạy khi máy chủ khởi động (instrumentation.ts). Đã cài xong một lần thì ghi nhớ, quản trị viên gỡ đi cũng không tự cài lại.
// Lỗi mạng thì thử lại ở lần khởi động sau. Tắt bằng SYNCHRO_DEFAULT_PLUGINS=0.
export async function ensureDefaultPlugins() {
  const d = init();
  const { PLUGIN_DIR } = await import("../shared/plugindir");
  const studios = PLUGIN_DIR.filter((p) => p.category === "studio");
  if (!d.prepare("SELECT 1 FROM plugin_meta WHERE key = 'defaults'").get()) {
    let ok = true;
    for (const def of studios) {
      if (d.prepare("SELECT 1 FROM plugins WHERE owner = 'org' AND catalog_id = ?").get(def.catalogId)) continue;
      try { await installPlugin("org", def); console.log(`[plugins] đã cài sẵn ${def.name}`); }
      catch (e) { ok = false; console.error(`[plugins] chưa cài được ${def.name}:`, (e as Error).message); }
    }
    if (ok) d.prepare("INSERT OR REPLACE INTO plugin_meta (key, value) VALUES ('defaults', ?)").run(String(Date.now()));
  }
  await syncStudioCatalog();
}
export async function syncStudioCatalog() {
  const d = init();
  const { PLUGIN_DIR } = await import("../shared/plugindir");
  const studios = PLUGIN_DIR.filter((p) => p.category === "studio");
  // Danh mục studio có thêm skill (vd. sau một lượt rà các repo): cập nhật plugin studio đã cài của tổ chức theo nguồn mới, giữ studio,
  // lựa chọn bật / tắt từng skill và skill tải lên. Chỉ khi nguồn đã cài khác danh mục; quản trị viên đã gỡ thì thôi; lỗi mạng thì thử lại lần sau.
  for (const def of studios) {
    const row = d.prepare("SELECT * FROM plugins WHERE owner = 'org' AND catalog_id = ?").get(def.catalogId) as Row | undefined;
    if (!row || row.sources === JSON.stringify(def.sources)) continue;
    try {
      const uploads = uploadsOf(row.id);
      await installPlugin("org", { ...def, studio: (row.studio as Studio) ?? null, everywhere: !!row.everywhere });
      restoreUploads(row.id, uploads, "org");
      console.log(`[plugins] đã cập nhật ${def.name} theo danh mục mới`);
    } catch (e) { console.error(`[plugins] chưa cập nhật được ${def.name}:`, (e as Error).message); }
  }
}
