// Bộ skill của một lượt chat (tách từ routing.ts): skill đang bật, thư viện studio và plugin, mục lục đưa vào prompt,
// gợi ý định tuyến theo câu mới nhất. Phần không phụ thuộc câu hỏi (SkillBase) dựng một lần cho mỗi người rồi dùng lại
// tới khi kho, lựa chọn hay skill của họ đổi; mỗi lượt chỉ chấm điểm và viết gợi ý.
import "server-only";
import { can, type UserRow } from "../authstore";
import { skillsOn } from "../caps";
import { dirCats, dirStamp } from "../claudedir";
import { registerMemStat } from "../memstat";
import {
  active, everywhereSkills, libraryPlugins, roomForSkills, skillMemo, skillsReady, skillsStamp, STUDIOS, studioSkills,
  type Studio,
} from "../plugins";
import { typedText } from "../router";
import { prepareCandidates, rank, suggestSemantic, type Candidate, type Hit } from "../skillroute";
import { enabledSkills, type Skill } from "../skillstore";
import { ruleStudios } from "../studiorules";
import { embeddingsConfigured, nearestSkills } from "../vecstore";
import { PLUGIN_CATS, STUDIO_LABEL } from "../../shared/plugindir";
import type { Lib } from "./tools";

// Gợi ý định tuyến cho lượt này: skill hợp nhất với yêu cầu (tìm trong toàn bộ kho, cả skill bên trong thư viện)
// và skill các lượt trước đã dùng. Model đọc thẳng skill bằng tên, không phải mở thư viện trước; không hợp thì bỏ qua.
function routingPrompt(hits: Hit[], recent: { name: string; lib?: Lib }[], picked: string[] = [], open?: { lib: Lib; skills: Skill[] }) {
  const picks = (open?.skills ?? []).filter((k) => !hits.some((h) => h.skill.name === k.name));
  if (!hits.length && !recent.length && !picked.length && !picks.length) return "";
  const where = (l?: Lib) => (l ? ` (thư viện ${l.label} · ${l.key})` : "");
  return `<skill_routing>
${picked.length ? `Người dùng đã tự chọn skill cho tin nhắn này (menu + ở ô chat): ${picked.join(", ")}. Bắt buộc đọc các skill này bằng load_skill trước khi trả lời và làm theo hướng dẫn trong đó.` : ""}
${hits.length ? `Hệ thống đã đối chiếu yêu cầu mới nhất với toàn bộ kho skill. Các skill có vẻ liên quan nhất (gợi ý tự động, có thể chưa đúng):
${hits.map((h) => `- ${h.skill.name}${where(h.lib)}: ${h.skill.description.replace(/\s+/g, " ").slice(0, 180)}`).join("\n")}` : ""}
${picks.length ? `Trong thư viện ${open!.lib.label} đang mở (${open!.lib.key}), các skill hợp yêu cầu này nhất:
${picks.map((k) => `- ${k.name}: ${k.description.replace(/\s+/g, " ").slice(0, 140)}`).join("\n")}` : ""}
${recent.length ? `Các lượt trước trong đoạn chat này đã dùng: ${recent.map((r) => `${r.name}${where(r.lib)}`).join(", ")}. Nếu yêu cầu mới sửa hoặc tiếp tục sản phẩm đó, hãy đọc lại các skill này để giữ cùng phong cách và nguyên tắc.` : ""}
Bạn tự quyết định: đọc ngay các skill hợp bằng load_skill (gọi thẳng tên skill, không cần mở thư viện), bỏ qua skill không hợp, hoặc dùng search_skills để tìm thêm.
</skill_routing>`.replace(/\n{2,}/g, "\n");
}

// Chế độ studio: model là chuyên gia của lĩnh vực, tự chọn skill trong thư viện và làm luôn, không hỏi lại những gì tự quyết được.
const STUDIO_TASK: Record<Studio, string> = {
  design: "Thiết kế (giao diện, trang web, ứng dụng, logo, banner, minh họa, chuyển động). Kết quả là artifact chạy được ngay (HTML, React hoặc SVG); ảnh chụp hay tranh đặt trong thiết kế thì tạo bằng generate_image rồi dùng đúng địa chỉ công cụ đó trả về trong src hay url(...), không để ảnh giữ chỗ.",
  slides: "Trình bày (bản trình bày, pitch deck, slide báo cáo). Kết quả mặc định là artifact HTML, mỗi slide một <section class=\"slide\"> 16:9 (Synchro tự lo chuyển slide, trình chiếu, xuất PDF), ảnh minh họa tạo bằng generate_image rồi dùng đúng địa chỉ công cụ đó trả về; khi người dùng cần tệp PowerPoint thì tạo .pptx bằng run_code, ảnh đã tạo nằm ở inputs/.",
  docs: "Tài liệu (báo cáo, đề xuất, kế hoạch, thư, quy trình). Kết quả mặc định là artifact Markdown trình bày đẹp; khi người dùng cần Word hoặc PDF thì tạo tệp bằng run_code. Markdown không hiện ảnh: tài liệu cần ảnh do AI tạo thì làm Word / PDF bằng run_code (ảnh đã tạo nằm ở inputs/) hoặc artifact HTML.",
};
// Thư viện lớn hơn số này thì available_skills chỉ có skill chọn lọc đầu thư viện (studioListed), skill hợp yêu cầu của từng lượt đi ở skill_routing (studioPicks), phần còn lại tìm bằng search_skills.
const STUDIO_DIRECT = 20;
export const STUDIO_RULES = (s: Studio, plugins: string[], n: number) => `<studio name="${s}">
Người dùng đang ở chế độ ${STUDIO_TASK[s]}
${n ? `Bạn có thư viện ${n} skill chuyên môn${plugins.length ? ` (từ ${plugins.slice(0, 6).join(", ")})` : ""}${n > STUDIO_DIRECT ? `: available_skills chỉ có một phần thư viện, skill hợp nhất với yêu cầu mới nhất (nếu có) nằm trong skill_routing cạnh tin nhắn. Chưa thấy skill hợp thì gọi search_skills với từ khóa và library="studio-${s}" để tìm trong cả thư viện` : " trong available_skills"}. Trước khi làm, tự chọn 1-3 skill hợp nhất với yêu cầu và gọi load_skill để đọc (đọc thêm tài liệu tham khảo nếu skill chỉ dẫn), rồi áp dụng đúng nguyên tắc của skill.` : "Chưa có thư viện skill cho studio này: dùng kiến thức chuyên môn tốt nhất của bạn."}
Đừng hỏi lại người dùng về phong cách, màu sắc, bố cục hay giọng văn: hãy tự đưa ra lựa chọn có chủ đích, nhất quán và đẹp, rồi làm luôn bản hoàn chỉnh. Chỉ hỏi khi thiếu thông tin không thể tự đoán (ví dụ tên thương hiệu thật).
Sau sản phẩm, nêu ngắn gọn 2-3 quyết định chính bạn đã chọn và gợi ý hướng chỉnh sửa.
</studio>`;

// Mục "studio-…" trong available_skills của chat thường: mở ra là danh sách skill của thư viện kèm cách dùng.
const STUDIO_WHEN: Record<Studio, string> = {
  design: "thiết kế giao diện, trang web, landing page, ứng dụng, logo, banner, poster, minh họa, bảng màu, font, chuyển động / animation, UX",
  slides: "bản trình bày, slide, pitch deck, thuyết trình, báo cáo dạng slide",
  docs: "viết tài liệu, đề xuất, báo cáo, kế hoạch, thư, thông báo nội bộ, quy trình, văn bản cần trình bày đẹp",
};
// Nội dung chỉ dựng khi model mở thư viện. Cả thư viện dài quá CAT_BODY_MAX thì chỉ liệt kê skill chọn lọc: skill của danh mục Claude đứng sau theo tên thư viện,
// không theo độ hợp với yêu cầu, liệt kê tới hết giới hạn chỉ là ~10.000 token phần lớn không liên quan. Phần còn lại tìm bằng search_skills.
function studioIndex(s: Studio, plugins: string[], lib: Skill[], curated = lib.length): Skill {
  const body = () => {
    const line = (k: Skill) => `- ${k.name}: ${k.description.slice(0, 220)}`;
    const fits = lib.reduce((n, k) => n + line(k).length, 0) <= CAT_BODY_MAX;
    const lines: string[] = [];
    let size = 0;
    for (const k of fits ? lib : lib.slice(0, curated)) {
      const l = line(k);
      if (size + l.length > CAT_BODY_MAX) break;
      lines.push(l); size += l.length;
    }
    if (lines.length < lib.length) lines.push(`- … và ${lib.length - lines.length} skill nữa: gọi search_skills với từ khóa của việc cần làm và library="studio-${s}" để tìm trong cả thư viện.`);
    return `${STUDIO_RULES(s, plugins, lib.length)}

Thư viện gồm ${lib.length} skill (gọi load_skill với đúng tên để đọc skill bạn chọn):
${lines.join("\n")}`;
  };
  return indexSkill(`studio-${s}`, `Thư viện ${lib.length} skill chuyên môn cho ${STUDIO_WHEN[s]}. Khi yêu cầu thuộc loại này, gọi load_skill("studio-${s}") trước để chọn skill phù hợp trong thư viện.`, body);
}
// Bấm nút studio mà thư viện lớn: phần liệt kê trong prompt cố định, không phụ thuộc tin nhắn. Phần này nằm ở đầu prompt: đổi theo từng câu là mất bộ đệm của cả prompt lẫn lịch sử phía sau,
// đoạn chat mới không dùng lại được phần đầu của đoạn chat khác, và gói qua CLI phải gửi lại cả khối skill mỗi lượt. Không sắp theo số lần dùng vì số đó đổi theo từng lượt.
const studioListed = (st: ReturnType<typeof studioSkills>) => (st.skills.length <= STUDIO_DIRECT ? st.skills : st.skills.slice(0, Math.min(st.curated, STUDIO_DIRECT)));
// Skill hợp nhất với yêu cầu mới nhất (cùng cách chấm với định tuyến), đi ở skill_routing cạnh tin nhắn. Luôn chừa chỗ cho skill khớp trong danh mục Claude,
// để việc mà thư viện chọn lọc không có vẫn thấy skill đúng. Không có skill khớp thì không thêm gì: mỗi dòng ở đây còn lại trong lịch sử của đoạn chat.
const STUDIO_PICKS = 8, CATALOG_SLOTS = 4;
function studioPicks(typed: string, st: ReturnType<typeof studioSkills>): Skill[] {
  if (st.skills.length <= STUDIO_DIRECT) return [];
  const own = new Set(st.skills.slice(0, st.curated));
  const hits = rank(typed, st.skills.map((skill) => ({ skill, weight: own.has(skill) ? 1 : 0.5 })), STUDIO_PICKS * 3).map((h) => h.skill);
  const cat = hits.filter((k) => !own.has(k)).slice(0, CATALOG_SLOTS);
  return [...hits.filter((k) => own.has(k)).slice(0, STUDIO_PICKS - cat.length), ...cat];
}
// Plugin không gắn studio: một mục "lib-…" mô tả plugin và tên các skill bên trong. Plugin nhỏ (≤ 2 skill) hiện thẳng từng skill.
function libIndex(l: { slug: string; name: string; description: string; skills: Skill[] }): Skill {
  const names = l.skills.map((k) => k.name);
  // Nội dung chỉ dựng khi model mở thư viện: thư viện chung có thể có hàng nghìn thư viện, phần lớn không được mở trong một lượt.
  const body = () => `<library name="${l.slug}">
Thư viện skill của plugin ${l.name}. Chọn 1-3 skill hợp nhất với yêu cầu, gọi load_skill với đúng tên để đọc (đọc thêm tài liệu tham khảo nếu skill chỉ dẫn), rồi áp dụng đúng nguyên tắc của skill.
</library>

Thư viện gồm ${l.skills.length} skill:
${l.skills.map((k) => `- ${k.name}: ${k.description.slice(0, 220)}`).join("\n")}`;
  return indexSkill(`lib-${l.slug}`, `${l.description.slice(0, 240)} Thư viện ${names.length} skill: ${names.slice(0, 14).join(", ")}${names.length > 14 ? "…" : ""}. Khi yêu cầu liên quan, gọi load_skill("lib-${l.slug}") trước để chọn skill phù hợp.`, body);
}
// Thư viện cài từ danh mục skill của Claude: gom theo mục ngành nghề như thư mục của Claude, mỗi mục một dòng "cat-…" trong prompt
// (cả danh mục ~3.100 thư viện, liệt kê từng thư viện là hàng trăm nghìn token). Mở mục → danh sách thư viện của mục; mở thư viện → skill.
const CAT_BODY_MAX = 30_000;
function catIndex(key: string, label: string, ls: { slug: string; name: string; description: string; skills: Skill[] }[]): Skill {
  const n = ls.reduce((a, l) => a + l.skills.length, 0);
  const body = () => {
    const lines: string[] = [];
    let size = 0;
    for (const l of ls) {
      const line = l.skills.length <= 3 ? `- ${l.name}: ${l.description.slice(0, 140)} — skill: ${l.skills.map((k) => k.name).join(", ")}` : `- lib-${l.slug} (${l.name}, ${l.skills.length} skill): ${l.description.slice(0, 140)}`;
      if (size + line.length > CAT_BODY_MAX) { lines.push(`- … và ${ls.length - lines.length} thư viện nữa: gọi search_skills với từ khóa của việc cần làm để tìm trong cả mục.`); break; }
      lines.push(line); size += line.length;
    }
    return `<category name="${key}">
Mục ${label}: ${ls.length} thư viện, ${n} skill (danh mục skill của Claude). Chọn thư viện hoặc skill hợp nhất với yêu cầu: gọi load_skill("lib-…") để xem skill trong thư viện, hoặc load_skill với tên skill để đọc thẳng. Không thấy thứ phù hợp thì gọi search_skills.
</category>

${lines.join("\n")}`;
  };
  // Mô tả ngắn: cả 55 mục cùng nằm trong prompt (Claude cũng chỉ dành ~1% ngữ cảnh cho phần liệt kê skill).
  const top = ls.slice(0, 3).map((l) => l.name.slice(0, 24));
  return indexSkill(`cat-${key}`, `${label}: ${ls.length} thư viện, ${n} skill (${top.join(", ")}${ls.length > 3 ? "…" : ""})`, body);
}
const indexSkill = (name: string, description: string, body: string | (() => string)): Skill => {
  let b = typeof body === "string" ? body : null;
  return { id: name, user_id: "studio", name, description, get body() { return (b ??= (body as () => string)()); },
    storage_path: "", enabled: true, version: 1, versions: [1], created_at: "", updated_at: "", files: [], warnings: [], projects: [], use_count: 0, last_used_at: null, source: null };
};

/** Phần của bộ skill không phụ thuộc câu hỏi. Nhiều lượt dùng chung một bản: chỉ đọc, không sửa mảng nào trong này. */
type SkillBase = {
  list: Skill[]; visible: Skill[]; libs: Record<string, Lib[]>;
  // list với phần đang hiện trong prompt đứng trước (công cụ load_skill, search_skills).
  all: Skill[];
  // Tên trong list; tên mở được bằng load_skill: thêm cả thư viện (lib-…, studio-…).
  names: Set<string>; known: Set<string>;
  // Skill người dùng tự bật; id của skill và mục lục thuộc danh mục Claude; ứng viên định tuyến; tên ứng viên riêng.
  own: Set<string>; catIds: Set<string>; cands: Candidate[]; keep: Set<string>;
  st: ReturnType<typeof studioSkills> | null;
};
async function buildBase(uid: string, on: boolean, project: string | null, studio: Studio | null): Promise<SkillBase> {
  const mine = on ? await enabledSkills(uid, project) : [];
  // Từ đây tới hết hàm chạy liền một mạch, nên mọi phần đọc cùng một bản của kho.
  const act = on || studio ? active(uid) : [];
  const st = studio ? studioSkills(uid, studio, act) : null;
  const list: Skill[] = [], names = new Set<string>();
  const add = (k: Skill) => { if (names.has(k.name)) return; names.add(k.name); list.push(k); };
  for (const k of mine) add(k);
  if (on) for (const k of everywhereSkills(uid, act)) add(k);
  // Skill người dùng tự bật / dùng ở mọi nơi (kể cả skill tự xếp vào một studio): không bao giờ bị bộ lọc studio bên dưới bỏ khỏi gợi ý.
  const own = new Set(names);
  // Skill của studio luôn có khi người dùng chủ động bấm nút studio. Skill cá nhân trùng tên được ưu tiên.
  // Thư viện lớn: prompt chỉ có phần cố định; cả thư viện vẫn nằm trong list (ẩn) để load_skill và search_skills dùng được.
  const direct = st ? studioListed(st) : [];
  for (const k of direct) add(k);
  // Mọi thư viện đã cài đều tự dùng được: mỗi studio là một mục "studio-…", mỗi plugin khác là một mục "lib-…" trong available_skills.
  // Model tự mở thư viện khi việc cần tới (load_skill), rồi chọn skill cụ thể bên trong. Prompt chỉ thêm một dòng mỗi thư viện,
  // các skill trong thư viện không chiếm chỗ cho tới khi được mở. Khi bấm nút studio, thư viện của studio đó đã mở sẵn.
  const visible = [...list];
  const hidden = (ks: Skill[]) => { for (const k of ks) add(k); };
  // Một skill có thể nằm trong nhiều thư viện (theme-factory ở cả Thiết kế và Trình bày): giữ đủ để gán đúng thư viện đã mở.
  const libs: Record<string, Lib[]> = {};
  // Skill của danh mục Claude: lớp dự phòng rộng; khi cùng hợp, skill người dùng tự cài / studio được ưu tiên trong gợi ý định tuyến.
  const catIds = new Set<string>();
  const tag = (lib: Lib, ks: Skill[]) => { libs[lib.key] = [lib]; for (const k of ks) (libs[k.name] ??= []).push(lib); };
  if (studio) {
    tag({ key: `studio-${studio}`, label: STUDIO_LABEL[studio] }, st!.skills);
    // Thư viện đang bấm không có mục lục riêng trong prompt: mọi yêu cầu đều thuộc thư viện này nên mô tả "mở trước" sẽ khiến model đọc mục lục ở mọi lượt. Lối xem phần chưa liệt kê là search_skills (STUDIO_RULES).
    if (direct.length < st!.skills.length) hidden(st!.skills);
  }
  if (on) {
    for (const s of STUDIOS) {
      const lib = s === studio ? null : studioSkills(uid, s, act);
      if (!lib?.skills.length) continue;
      visible.push(studioIndex(s, lib.plugins, lib.skills, lib.curated));
      hidden(lib.skills);
      tag({ key: `studio-${s}`, label: STUDIO_LABEL[s] }, lib.skills);
    }
    const cats = new Map<string, { slug: string; name: string; description: string; skills: Skill[] }[]>();
    for (const l of libraryPlugins(uid, act)) {
      const fresh = l.skills.filter((k) => !names.has(k.name));
      // Như thư mục của Claude, một thư viện nằm ở mọi mục của nó (mục chính trước), với đủ skill — kể cả skill Synchro đã xếp thêm
      // vào một studio (Tài liệu / Trình bày / Thiết kế).
      const lc = dirCats(l.catalogId);
      if (lc.length) {
        tag({ key: `lib-${l.slug}`, label: l.name }, l.skills);
        const idx = libIndex(l);
        // Mọi skill của danh mục đều tính nhẹ trong định tuyến, kể cả skill đã xếp vào một studio (nằm ngoài fresh): không để hàng trăm skill của danh mục chen trước thư viện chọn lọc.
        for (const k of [idx, ...l.skills]) catIds.add(k.id);
        for (const cat of lc) { const g = cats.get(cat) ?? []; cats.set(cat, g); g.push(l); }
        hidden([idx]); hidden(fresh); continue;
      }
      if (!fresh.length) continue;
      tag({ key: `lib-${l.slug}`, label: l.name }, fresh);
      if (fresh.length <= 2) { visible.push(...fresh); hidden(fresh); continue; }
      visible.push(libIndex({ ...l, skills: fresh }));
      hidden(fresh);
    }
    const label = new Map(PLUGIN_CATS.map((x) => [x.key, x.label]));
    for (const [key, ls] of [...cats].sort((a, b) => b[1].length - a[1].length)) {
      const idx = catIndex(key, label.get(key) ?? key, ls);
      visible.push(idx);
      libs[idx.name] = [{ key: idx.name, label: label.get(key) ?? key }];
    }
  }
  // Không có gì để liệt kê thì không có công cụ skill: giữ một mục để model vẫn tìm được trong thư viện đang bấm.
  if (studio && !visible.length && st!.skills.length) visible.push(studioIndex(studio, st!.plugins, st!.skills, st!.curated));
  const prep = prepareCandidates(list.map((skill) => ({ skill })));
  const cands = prep.names.map((n) => prep.byName.get(n)!);
  const shown = new Set(visible);
  return {
    list, visible, libs, own, catIds, cands, st, names, all: [...visible, ...list.filter((k) => !shown.has(k))],
    known: new Set([...names, ...Object.values(libs).flat().map((l) => l.key)]),
    keep: new Set(cands.filter((x) => !catIds.has(x.skill.id)).map((x) => x.skill.name)),
  };
}

// Mỗi bản vài MB (danh sách và bảng thư viện của ~18.000 skill): giữ của ít người dùng gần nhất, và bỏ hết khi máy sắp
// hết RAM. Bản nào cũng gắn với đúng kho đã dựng ra nó (skillMemo): kho thay thì bỏ cả loạt.
const BASES = 12;
const isBase = (k: string) => k.startsWith("base\0");
const G = globalThis as unknown as { __skillBases?: number };
registerMemStat("skillBases", () => ({ n: G.__skillBases ?? 0 }));
/** Bộ skill dùng chung giữa các lượt của một người. Khóa: người dùng, dự án, studio, quyền, dấu của mọi thứ họ đổi được. */
async function baseOf(user: UserRow, on: boolean, project: string | null, studio: Studio | null): Promise<SkillBase> {
  if (!on && !studio) return buildBase(user.id, false, null, null);
  await skillsReady();
  const who = ["base", user.id, String(on), studio ?? "", project ?? ""];
  const key = [...who, skillsStamp(user.id, project), dirStamp()].join("\0");
  const memo = skillMemo() as Map<string, SkillBase>;
  const hit = memo.get(key);
  if (hit) { memo.delete(key); memo.set(key, hit); return hit; }
  const base = await buildBase(user.id, on, project, studio);
  // Kho vừa được thay trong lúc dựng: bản này vẫn đúng cho lượt đang chạy, chỉ không cất vào kho mới.
  if (skillMemo() !== memo) return base;
  const old = [...memo.keys()].filter(isBase);
  // Bản cũ của chính lựa chọn này (skill vừa đổi) không bao giờ được dùng lại.
  const same = `${who.join("\0")}\0`;
  const drop = roomForSkills() ? old.filter((k) => k.startsWith(same)) : old;
  for (const k of drop) memo.delete(k);
  const left = old.filter((k) => memo.has(k));
  for (const k of left.slice(0, Math.max(0, left.length - BASES + 1))) memo.delete(k);
  if (roomForSkills()) memo.set(key, base);
  G.__skillBases = memo.size;
  return base;
}
const skillsFor = (user: UserRow, skills: unknown) => !!skills && can(user, "skills") && skillsOn(user);
/** Mở trang, đổi model: dựng sẵn bộ skill để câu đầu tiên không phải chờ. */
export async function warmSkillSet(user: UserRow) {
  if (skillsFor(user, true) && roomForSkills()) await baseOf(user, true, null, null);
}

// Bộ skill của một lượt: skill đã bật (dự án, mọi nơi), thư viện studio và plugin (mục lục, mở khi cần), gợi ý định tuyến theo yêu cầu mới nhất.
// Dùng chung cho model khóa API (vòng lặp công cụ) và gói subscription (cầu nối MCP).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function skillSet(user: UserRow, body: Record<string, any>, messages: unknown, studio: Studio | null) {
  const base = await baseOf(user, skillsFor(user, body.skills), body.project ? String(body.project) : null, studio);
  const { list, visible, libs, all, known, st } = base;
  // Chỉ chữ người dùng gõ: từ khóa nằm trong tệp đính kèm không được kéo theo skill và studio không liên quan.
  const typed = typedText((Array.isArray(messages) ? (messages as { role?: string; content?: unknown }[]) : []).filter((m) => m?.role === "user").pop());
  // Định tuyến: chấm điểm toàn bộ kho skill theo yêu cầu mới nhất. Skill có ở nhiều thư viện được gán vào thư viện
  // mà các gợi ý khác cùng thuộc về (đề xuất dự án → Tài liệu, không phải Trình bày).
  let route = "";
  let ownSuggested = false;
  const prefer: Record<string, string> = {};
  if (list.length) {
    // Yêu cầu thuộc rõ một studio ("làm slide thuyết trình" → Trình bày): skill của studio đó được cộng thêm, skill của danh mục Claude
    // giảm bớt, để thư viện chọn lọc đứng trước hàng nghìn skill na ná của danh mục.
    const want = ruleStudios("", typed).scores;
    const isCat = (k: Skill) => base.catIds.has(k.id);
    const inStudio = (k: Skill) => (libs[k.name] ?? []).some((l) => l.key.startsWith("studio-") && want[l.key.slice(7) as Studio] > 0);
    // Câu chỉ thuộc một studio ("Soạn kế hoạch ra mắt sản phẩm mới" → Tài liệu): skill chỉ nằm trong thư viện của studio khác không được gợi ý,
    // dù trùng chữ — "product" trong mô tả UI/UX Pro Max từng đưa skill Thiết kế lên đầu và model trả trang web thay cho tài liệu.
    // Chỉ bỏ khỏi gợi ý: thư viện studio kia vẫn có trong available_skills, model tự mở được (load_skill / search_skills).
    // Không lọc: skill riêng của người dùng (own), skill của studio đang bấm, skill của plugin khác và của danh mục Claude;
    // câu thuộc nhiều studio (hoặc không rõ) thì không lọc.
    const asked = STUDIOS.filter((k) => want[k] > 0);
    const offStudio = (k: Skill) => asked.length === 1 && !base.own.has(k.name) && !!libs[k.name]?.length
      && libs[k.name]!.every((l) => l.key.startsWith("studio-") && l.key !== `studio-${asked[0]}` && l.key !== `studio-${studio}`);
    const cands = base.cands.filter((b) => !offStudio(b.skill))
      .map((b) => ({ skill: b.skill, weight: (isCat(b.skill) ? 0.5 : 1) * (inStudio(b.skill) ? 1.3 : 1) }));
    // Có provider embedding: lấy ~50 skill gần nhất theo nghĩa rồi chấm lại; không có thì suggestSemantic tự lùi về bộ chấm từ khóa. Skill riêng (không thuộc danh mục) luôn được giữ.
    const nearest = embeddingsConfigured()
      ? (q: string, _names: string[], k: number) => nearestSkills(user.id, q, k) : undefined;
    const raw = await suggestSemantic(typed, cands, { keep: base.keep, nearest });
    // Có gợi ý từ skill riêng (không thuộc danh mục Claude): skillsPrompt bỏ mục lục ngành nghề cat-… cho lượt này.
    ownSuggested = raw.some((h) => !isCat(h.skill));
    const votes = new Map<string, number>();
    for (const h of raw) for (const l of libs[h.skill.name] ?? []) votes.set(l.key, (votes.get(l.key) ?? 0) + h.score / (libs[h.skill.name]!.length));
    // Skill ở nhiều thư viện (Synchro tự xếp một skill vào 2–3 mục) mà phiếu ngang nhau: nghiêng về mục chính câu yêu cầu nói tới
    // ("làm slide thuyết trình" → Trình bày). Điểm nhỏ, chỉ để phân định khi gần bằng nhau.
    for (const k of STUDIOS) if (want[k] > 0) votes.set(`studio-${k}`, (votes.get(`studio-${k}`) ?? 0) + want[k] * 0.01);
    const pick = (n: string) => (libs[n] ?? []).slice().sort((a, b) => (votes.get(b.key) ?? 0) - (votes.get(a.key) ?? 0))[0];
    const hits = raw.map((h) => ({ ...h, lib: pick(h.skill.name) }));
    for (const h of hits) if (h.lib) prefer[h.skill.name] = h.lib.key;
    const texts = (v: unknown) => [...new Set(Array.isArray(v) ? v.filter((n): n is string => typeof n === "string") : [])];
    const recent = texts(body.recentSkills).slice(0, 6)
      .filter((n) => base.names.has(n) && !hits.some((h) => h.skill.name === n)).map((n) => ({ name: n, lib: libs[n]?.[0] }));
    // Skill người dùng tự chọn ở menu + (tên skill, hoặc lib-… để mở cả thư viện): chỉ nhận tên có trong kho đang bật.
    const picked = texts(body.pickedSkills).filter((n) => known.has(n)).slice(0, 8);
    route = routingPrompt(hits, recent, picked, studio ? { lib: libs[`studio-${studio}`][0], skills: studioPicks(typed, st!) } : undefined);
  }
  return { list, visible, libs, all, known, st, prefer, route, ownSuggested };
}
