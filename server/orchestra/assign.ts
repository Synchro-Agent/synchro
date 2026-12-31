// Giao việc cho từng thành viên của Orchestra: chọn trưởng nhóm, quản lý, rồi mỗi nhánh việc cho model hợp nhất trong
// các model người dùng đang dùng được. Hàm thuần (danh sách model và hồ sơ năng lực truyền vào) để kiểm thử không cần
// máy chủ. Nguyên tắc: thứ bậc theo sức thật (không ai mạnh hơn trưởng nhóm, trừ khi trưởng nhóm là model người dùng
// đã chọn); việc nặng, khó cho model lớn; việc nhỏ (kiểm tra, tra cứu, định dạng…) cho model nhỏ giỏi đúng loại đó,
// để hạn mức của model lớn dành cho kế hoạch, phần khó và câu trả lời cuối. Gói subscription đã trả tiền đứng trước
// khóa API (khóa API thường là khóa chung của máy chủ); gói sắp hết hạn mức chỉ nhận việc khi không còn ai khác.
import "server-only";
import { fitOf, type Caps, type Skill } from "./profile";
import type { PlanTask, Size } from "./plan";
import { orchestratorOnly, supersededSet } from "../../shared/modelrules";
import type { OrchRole, OrchSurface } from "../../shared/orchestra";

/**
 * Một model dùng được trong lượt này. cli: gói nào (null là khóa API); usdPer1k: tiền ước tính mỗi 1.000 token (gói thì
 * 0); low: gói đang gần chạm hạn mức (phần còn lại dành cho tin nhắn của chính người dùng); level: hạng 0 nhanh, 1 cân
 * bằng, 2 mạnh, 3 mạnh nhất. base: hồ sơ gốc chưa cộng phần học được (không ghi thì coi như caps).
 */
export type Member = {
  key: string; vendor: string; cli: string | null; level: number; caps: Caps; usdPer1k: number; low: boolean;
  credit: boolean; codeOnly: boolean; steady: boolean; base?: Caps;
  /** Model đọc được ảnh người dùng gửi (visioncaps); không ghi thì đoán theo hồ sơ năng lực. */
  sees?: boolean;
};
/**
 * surface: nơi nhóm chạy. Synchro Code lấy thành viên trong đội hình code (model chỉ viết code là thành viên chính, làm
 * được cả trưởng nhóm, quản lý, mọi nhánh); khung chat thì model chỉ viết code chỉ nhận nhánh code. images: lượt có ảnh
 * người dùng gửi, trưởng nhóm phải đọc được ảnh (chỉ nó thấy ảnh, lúc viết câu trả lời cuối). level: hạng trưởng nhóm
 * việc này cần (decide.ts leadLevel), mặc định hạng mạnh.
 */
export type TeamOpts = { surface?: OrchSurface; images?: boolean; level?: number };
const sees = (m: Member) => m.sees ?? m.caps.vision >= 6.5;
/** locked: trưởng nhóm là model định sẵn cho lượt (chọn tay, phiên Code), có thể yếu hơn thành viên khác. */
export type Team = { boss: string; manager: string; locked?: boolean };
export type Assignment = { model: string; alt: string[] };

type Worker = Exclude<OrchRole, "boss">;
const NEED: Record<Worker, Record<Size, number>> = {
  manager: { s: 7.5, m: 8, l: 8.5 },
  staff: { s: 6, m: 7, l: 8.2 },
  intern: { s: 5, m: 5.5, l: 6 },
};
// Hạng model hợp với từng cỡ việc [thấp nhất, cao nhất]. Điểm năng lực một mình luôn nghiêng về model lớn (nó giỏi hơn
// ở mọi thứ), nên cần cả trần: việc nhỏ và vừa giao cho hạng mạnh nhất là đốt hạn mức mà kết quả gần như không khác.
const BAND: Record<Worker, Record<Size, [number, number]>> = {
  manager: { s: [1, 2], m: [2, 2], l: [2, 3] },
  staff: { s: [0, 1], m: [1, 2], l: [2, 3] },
  intern: { s: [0, 1], m: [0, 1], l: [1, 2] },
};
// Trọng số chi phí theo vai trò: việc thực tập phải rẻ, việc của quản lý cần chất lượng hơn tiền.
const COST_W: Record<Worker, number> = { manager: 0.15, staff: 0.35, intern: 0.6 };

// Thế mạnh hiếm: model yếu hẳn ở đây thì gần như không làm được nhánh cần nó, dù điểm chung cao.
const RARE = new Set<Skill>(["vision", "search", "longctx"]);
const FRONTIER = 3;

/** Model không bao giờ tự nhận việc: tính tiền thật ngoài gói (usage credits), hay model điều phối của hãng. */
const usable = (m: Member) => !m.credit && !orchestratorOnly(m.key);
const top = (list: Member[]) => list.reduce((a, m) => Math.max(a, m.level), -1);
/** Năng lực chung để dẫn nhóm và duyệt: suy luận, code, viết. */
const head = (m: Member) => (m.caps.reason + m.caps.code + m.caps.write_vi) / 3;

/**
 * Model đời cũ của một dòng đã có đời mới trong nhóm (GPT-6.2 Astra khi có GPT-6.3 Astra): chỉ làm dự phòng, hai đời
 * của cùng một dòng không cùng là thành viên. Trưởng nhóm định sẵn là đời cũ thì chính nó giữ chỗ của dòng.
 */
function olderOf(pool: Member[], boss?: Member): Set<string> {
  const keys = pool.filter(usable).map((m) => m.key);
  const old = supersededSet(keys);
  if (!boss || !old.has(boss.key)) return old;
  for (const k of keys) if (k !== boss.key && supersededSet([k, boss.key]).size) old.add(k);
  old.delete(boss.key);
  return old;
}

/**
 * Trưởng nhóm trong các gói: hạng thấp nhất đạt mức việc cần (việc vừa không đốt hạn mức của hạng mạnh nhất), không
 * gói nào đạt thì hạng cao nhất đang có. Trong cùng hạng, model bộ định tuyến đã chọn cho lượt này thắng. Model chạy
 * một lượt mỗi lúc và chỉ trả chữ khi xong (steady false) chỉ dẫn nhóm khi không model nào khác đủ hạng.
 */
function leadOf(plans: Member[], want: number, prefer?: string): Member | undefined {
  const reach = plans.filter((m) => m.level >= want);
  const from = reach.length ? reach : plans.filter((m) => m.level === top(plans));
  const calm = from.some((m) => m.steady) ? from.filter((m) => m.steady) : from;
  const level = Math.min(...calm.map((m) => m.level));
  const same = calm.filter((m) => m.level === level);
  return same.find((m) => m.key === prefer) ?? [...same].sort((a, b) => head(b) - head(a))[0];
}

/**
 * Trưởng nhóm viết kế hoạch và câu trả lời cuối, nên phải mạnh ít nhất bằng mọi thành viên (assign không giao việc cho
 * ai mạnh hơn nó). Tự động: model của gói có hạng việc này cần (leadOf); model bộ định tuyến chọn chỉ thắng khi ngang
 * hạng, vì nó chọn model rẻ nhất vừa đủ cho một câu trả lời chứ không tính tới người dẫn cả nhóm. Gói trước khóa API:
 * lượt đang chạy trên gói mà không gói nào khác đủ sức thì giữ chính nó, không đẩy câu trả lời cuối (nỗ lực "cao") sang
 * khóa API chung. Khóa API chỉ khi lượt vốn đã chạy bằng khóa API, và khi đó giữ model đã chọn, không đủ hạng thì
 * model rẻ nhất đủ hạng đứng trước model mạnh nhất.
 * Quản lý: xem reviewer.
 */
export function pickTeam(pool: Member[], prefer?: string, lock = false, o: TeamOpts = {}): Team | null {
  const code = o.surface === "code";
  const all = pool.filter((m) => usable(m) && (code || !m.codeOnly));
  if (!all.length) return null;
  // Người dùng chọn tay model: model đó là trưởng nhóm và viết câu trả lời cuối, kể cả khi có model mạnh hơn, vì họ
  // đã chọn ai trả lời. Nhóm chỉ làm các nhánh phụ cho nó. Model chọn tay không có trong danh sách (chỉ viết code,
  // tính tiền ngoài gói) thì vẫn giữ: lượt không chia đã chạy đúng model đó.
  const locked = lock && prefer ? pool.find((m) => m.key === prefer) : undefined;
  // Lượt có ảnh: trưởng nhóm phải đọc được ảnh. Model chọn tay không đọc được thì không chia (lượt chạy đúng model đó
  // như khi không có Orchestra), vì không ai khác trong nhóm thấy ảnh.
  if (o.images && locked && !sees(locked)) return null;
  const old = olderOf(all);
  const seeing = o.images ? all.filter(sees) : all;
  if (!seeing.length) return null;
  // Đời cũ chỉ dẫn nhóm khi đời mới của dòng không đọc được ảnh mà lượt cần.
  const leads = seeing.some((m) => !old.has(m.key)) ? seeing.filter((m) => !old.has(m.key)) : seeing;
  const steady = leads.some((m) => m.steady) ? leads.filter((m) => m.steady) : leads;
  const routed = seeing.find((m) => m.key === prefer);
  const strong = (m: Member) => m.level >= 1 && !m.low;
  const kept = routed && strong(routed) ? routed : undefined;
  // Bộ định tuyến đã lên hạng cao hơn mức của việc (sản phẩm thiết kế): không hạ xuống dưới hạng đó.
  const plan = leadOf(leads.filter((m) => strong(m) && !!m.cli), Math.max(o.level ?? 2, kept?.level ?? 0), prefer);
  // Khóa API: rẻ nhất trong các model đủ hạng, vì câu trả lời cuối chạy nỗ lực "cao" trên khóa chung.
  const cheap = () => steady.filter((m) => strong(m) && !m.cli)
    .sort((a, b) => a.usdPer1k - b.usdPer1k || b.level - a.level || head(b) - head(a))[0];
  const boss = locked
    ?? (plan && (!kept || kept.cli || plan.level >= kept.level) ? plan : undefined)
    ?? kept
    ?? (routed?.cli ? undefined : cheap())
    ?? routed
    ?? [...steady].sort((a, b) => Number(!a.cli) - Number(!b.cli) || Number(a.low) - Number(b.low)
      || b.level - a.level || head(b) - head(a))[0];
  const team = { boss: boss.key, ...(locked ? { locked: true } : {}) };
  return { ...team, manager: reviewer(all, boss, !!locked) };
}

/**
 * Quản lý duyệt bài của thành viên: không bao giờ là model hạng nhanh, kém người nộp bài mạnh nhất (staff: hạng của
 * người đó) không quá một hạng, ưu tiên hãng khác để nhìn bằng con mắt khác. Duyệt chỉ là một lời gọi ngắn nên hạng
 * mạnh nhất bị trừ điểm, và không vượt trưởng nhóm khi có người khác vừa sức. Gói trước khóa API: trưởng nhóm chạy
 * trên gói mà không còn gói nào khác duyệt được thì tự duyệt, không gọi khóa API chung chỉ để duyệt.
 */
function reviewer(all: Member[], boss: Member, locked: boolean, staff = 0): string {
  const old = olderOf(all, boss);
  const others = all.filter((m) => m.key !== boss.key && !old.has(m.key) && m.level >= Math.max(1, staff - 1)
    && (locked || m.level <= boss.level));
  const plans = others.filter((m) => m.cli && !m.low);
  const list = plans.length ? plans : boss.cli ? [] : others;
  const score = (m: Member) => head(m) + (m.vendor !== boss.vendor ? 0.5 : 0) + (m.cli ? 0.4 : 0) - (m.low ? 1.5 : 0)
    + 0.15 * m.caps.cost - (m.level === FRONTIER ? 1 : 0) - 1.5 * Math.max(0, m.level - boss.level);
  return [...list].sort((a, b) => score(b) - score(a))[0]?.key ?? boss.key;
}

/**
 * Quản lý sau khi đã giao việc: giữ người chọn lúc đầu, chỉ đổi khi có thành viên hơn người đó quá một hạng (trưởng
 * nhóm định sẵn là model nhỏ, phần khó giao cho hạng mạnh nhất). staff: các model đã nhận việc.
 */
export function reviewerFor(pool: Member[], team: Team, staff: string[], surface?: OrchSurface): string {
  const level = (k: string) => pool.find((m) => m.key === k)?.level ?? 0;
  const boss = pool.find((m) => m.key === team.boss);
  const best = Math.max(0, ...staff.filter((k) => k !== team.boss).map(level));
  if (!boss || level(team.manager) >= best - 1) return team.manager;
  const all = pool.filter((m) => usable(m) && (surface === "code" || !m.codeOnly));
  return reviewer(all, boss, !!team.locked, best);
}

/**
 * Người duyệt bài do chính quản lý làm: trưởng nhóm, hoặc (trưởng nhóm cũng là người làm) một thành viên đủ sức khác.
 * null: nhóm không còn ai khác đọc được.
 */
export function otherReader(pool: Member[], team: Team, by: string, surface?: OrchSurface): string | null {
  if (team.boss !== by) return team.boss;
  const boss = pool.find((m) => m.key === by);
  const all = pool.filter((m) => usable(m) && (surface === "code" || !m.codeOnly));
  const k = boss && reviewer(all, boss, !!team.locked);
  return k && k !== by ? k : null;
}

/** Trưởng nhóm không lập được kế hoạch (gói hết hạn mức, treo): model mạnh kế tiếp cùng cách trả tiền, không tự chuyển từ
 * gói của người dùng sang khóa API chung. null: người dùng đã chọn trưởng nhóm, hoặc không còn ai đủ sức. */
export function nextLead(pool: Member[], team: Team, o: TeamOpts = {}): Team | null {
  const was = pool.find((m) => m.key === team.boss);
  if (team.locked || !was) return null;
  const rest = pool.filter((m) => m.key !== was.key && (!was.cli || (!!m.cli && m.cli !== was.cli)));
  const next = pickTeam(rest, undefined, false, { ...o, level: was.level });
  return next && (rest.find((m) => m.key === next.boss)?.level ?? 0) >= Math.max(1, was.level - 1) ? next : null;
}

type TaskShape = Pick<PlanTask, "needs" | "role" | "size">;
/** Phần lớn hay khó: cần ít nhất hạng mạnh. */
const isHard = (t: TaskShape) => BAND[t.role][t.size][0] >= 2;
const rareOk = (c: Caps, t: TaskShape) => t.needs.every((k) => !RARE.has(k) || c[k] >= 5.5);
const enough = (c: Caps, t: TaskShape) => fitOf(c, t.needs) >= NEED[t.role][t.size] && rareOk(c, t);
/** Làm được nhánh này: đủ điểm cho vai và cỡ việc, không yếu hẳn ở thế mạnh hiếm việc cần, chưa gần hết hạn mức. */
const can = (m: Member, t: TaskShape) => !m.low && enough(m.caps, t);
/**
 * Gói làm được nhánh này nếu bỏ qua chi phí và tốc độ: hai thứ đó để chọn giữa các gói, không phải lý do gọi khóa API.
 * Gói chỉ có model lớn thì việc nhỏ vẫn về nó, vì gói đã trả tiền còn khóa API tính tiền từng lượt.
 */
const planCan = (m: Member, t: TaskShape) => {
  const needs = t.needs.filter((k) => k !== "cost" && k !== "speed");
  return !!m.cli && !m.low && (can(m, t) || (!needs.length && !!t.needs.length) || enough(m.caps, { ...t, needs }));
};

/**
 * Điểm của một model cho một nhánh việc: chỉ theo thế mạnh, chi phí, tốc độ, hạn mức; so giữa các model cùng bậc hợp
 * việc (orderOf). Số việc model đã nhận không nằm ở đây: một model giỏi hẳn một loại việc thì nhận hết các nhánh loại
 * đó (assign chỉ chia khi các model gần bằng điểm nhau).
 */
export function scoreFor(m: Member, t: TaskShape, team: Team): number {
  const fit = fitOf(m.caps, t.needs);
  const need = NEED[t.role][t.size];
  // Phần lớn, khó: chất lượng quyết, hạn mức gần như không cân nhắc (như việc của quản lý).
  const hard = isHard(t), thrift = hard ? COST_W.manager : COST_W[t.role];
  let s = fit + thrift * m.caps.cost + 0.1 * m.caps.speed + (m.cli ? 0.6 : 0);
  if (fit < need) s -= (need - fit) * 2;
  if (m.low) s -= 1.5;
  // Trưởng nhóm giữ sức cho câu trả lời cuối: chỉ tự làm phần lớn, khó.
  if (m.key === team.boss && !hard) s -= 2;
  // Quản lý nên duyệt bài của người khác: việc nhỏ và vừa nhường cho ai cùng bậc hợp việc, trừ khi kém hẳn.
  else if (m.key === team.manager && !hard) s -= 1;
  // Việc thực tập giao cho model hạng trên là phí: trừ theo hạng.
  if (t.role === "intern") s -= 0.6 * m.level;
  // Việc cần thế mạnh hiếm (đọc ảnh, tài liệu dài, tìm web) mà model yếu hẳn ở đó: gần như loại.
  for (const k of t.needs) if (RARE.has(k) && m.caps[k] < 5.5) s -= 3;
  return s;
}

/**
 * Bậc hợp việc của một model cho một nhánh, nhỏ là xét trước; điểm (scoreFor) chỉ so trong cùng bậc. Tách khỏi điểm vì
 * đây là luật, không phải cân nhắc: phần lớn, khó không về model dưới hạng mạnh khi còn hạng mạnh; việc nhỏ và vừa
 * không về hạng mạnh nhất khi còn ai khác làm được.
 * Việc nhỏ xét cả hồ sơ gốc: vài lần hỏng (phần học được) làm model vừa tụt dưới ngưỡng thì nó vẫn đứng trước hạng
 * mạnh nhất, nếu không cả loại việc đó dồn lên model lớn.
 */
function orderOf(m: Member, t: TaskShape, team: Team): number {
  const [lo, hi] = BAND[t.role][t.size];
  const late = m.low ? 10 : 0, under = Math.max(0, lo - m.level);
  if (isHard(t)) {
    if (under) return late + 2 + under / 2;
    if (!rareOk(m.caps, t)) return late + 4;
    return late + (m.level > hi ? 1.5 : enough(m.caps, t) ? 0 : 1);
  }
  const good = enough(m.caps, t), apt = good || enough(m.base ?? m.caps, t);
  if (m.level === FRONTIER) return late + (good ? 4 : 6);
  if (!good) return late + (apt ? 3 : 5);
  if (m.level > hi) return late + 2;
  return late + Math.max(under / 4, m.key === team.boss ? 1 : 0);
}

/**
 * Khoảng điểm coi là ngang nhau. Trong khoảng này mới tính số việc đã nhận để chia cho nhiều model chạy song song;
 * cách xa hơn thì model mạnh hơn nhận luôn, dù nó đã nhận nhánh khác: kết quả tốt hơn đáng hơn vài giây chạy song song,
 * và đẩy việc sang model yếu hơn chỉ để chia đều làm câu trả lời kém đi. 0,3 điểm nhỏ hơn khoảng cách giữa hai hạng
 * model hay giữa gói và khóa API (0,6), nên chỉ các model thật sự ngang sức mới chia nhau.
 */
export const NEAR = 0.3;

/**
 * Giao từng nhánh: theo tầng, mỗi nhánh một model chính và tối đa hai model dự phòng (cùng bậc hợp việc thì ưu tiên
 * gói / hãng khác model chính, và luôn có một model như vậy khi có, để lỗi của một gói không kéo cả ba lần thử cùng
 * hỏng). Trong bậc hợp việc tốt nhất, model điểm cao nhất nhận việc; chỉ khi vài model gần bằng điểm (trong NEAR) thì
 * model đang nhận ít việc hơn trong tầng được chọn.
 * Không ai mạnh hơn trưởng nhóm nhận việc. Trưởng nhóm định sẵn (team.locked) thì model mạnh hơn chỉ nhận phần lớn,
 * khó, hay việc không ai trong tầm trưởng nhóm làm được.
 * Gói đã trả tiền trước: có gói làm được nhánh này thì model khóa API (thường là khóa chung của máy chủ) không vào danh
 * sách, kể cả dự phòng; khóa API chỉ nhận nhánh không gói nào làm được.
 */
export function assign(
  tasks: PlanTask[], order: string[][], pool: Member[], team: Team, surface?: OrchSurface,
): Record<string, Assignment> {
  const code = surface === "code";
  const boss = pool.find((m) => m.key === team.boss);
  const ceiling = boss?.level ?? FRONTIER;
  const old = olderOf(pool, boss);
  const fits = (t: PlanTask) => pool.filter((m) => usable(m) && (code || !m.codeOnly || t.needs.includes("code")));
  const inReach = (t: PlanTask, list: Member[]) => {
    const within = list.filter((m) => m.level <= ceiling);
    if (!within.length || (team.locked && (isHard(t) || !within.some((m) => can(m, t))))) return list;
    return within;
  };
  const out: Record<string, Assignment> = {};
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const layer of order) {
    const load = new Map<string, number>();
    for (const id of layer) {
      const t = byId.get(id)!;
      const all = fits(t).length ? fits(t) : pool.filter(usable);
      const open = inReach(t, all), fresh = open.filter((m) => !old.has(m.key));
      const plansOnly = open.some((m) => planCan(m, t));
      const paid = (m: Member) => !plansOnly || !!m.cli;
      const ranked = (fresh.length ? fresh : open).filter(paid)
        .map((m) => ({ m, g: orderOf(m, t, team), s: scoreFor(m, t, team) })).sort((a, b) => a.g - b.g || b.s - a.s);
      if (!ranked.length) continue;
      // Trong nhóm ngang sức: ít việc hơn trước, cùng số việc thì điểm cao hơn (thứ tự đã xếp).
      const near = ranked.filter((x) => x.g === ranked[0].g && x.s >= ranked[0].s - NEAR);
      const pick = near.reduce((a, x) => ((load.get(x.m.key) ?? 0) < (load.get(a.m.key) ?? 0) ? x : a)).m;
      load.set(pick.key, (load.get(pick.key) ?? 0) + 1);
      out[id] = { model: pick.key, alt: spares(pick, t, team, open.filter(paid), all.filter(paid), old) };
    }
  }
  return out;
}

/**
 * Model dự phòng của một nhánh. list: các model được nhận nhánh này; wide: cả model mạnh hơn trưởng nhóm, chỉ dùng khi
 * không còn ai khác (có người làm lại vẫn hơn bỏ nhánh).
 */
function spares(
  pick: Member, t: TaskShape, team: Team, list: Member[], wide: Member[], old: Set<string>,
): string[] {
  const home = (m: Member) => m.cli ?? `api:${m.vendor}`;
  const away = (m: Member) => home(m) !== home(pick);
  const rank = (ms: Member[]) => ms.filter((m) => m !== pick)
    // Đời cũ đứng ngay sau các model cùng bậc: cùng sức nhưng thường cùng gói với đời mới vừa lỗi.
    .map((m) => ({ m, g: orderOf(m, t, team) + (old.has(m.key) ? 0.1 : 0), s: scoreFor(m, t, team) }))
    .sort((a, b) => a.g - b.g || Number(away(b.m)) - Number(away(a.m)) || b.s - a.s).map((x) => x.m);
  const near = rank(list), ranked = near.length ? near : rank(wide);
  const two = ranked.slice(0, 2);
  const other = ranked.find(away);
  if (other && !two.some(away)) two[1] = other;
  return two.map((m) => m.key);
}

const RANK: Record<OrchRole, number> = { intern: 0, staff: 1, manager: 2, boss: 3 };
/**
 * Vai hiện trên sơ đồ của từng model. Vai trong kế hoạch nói về việc ("thực tập": việc nhỏ), không nói về người: model
 * mạnh nhận một việc nhỏ mà ghi là thực tập, dưới một model yếu hơn ghi là nhân viên, thì thứ bậc trông như bị ngược.
 * Mỗi model một vai: vai cao nhất trong các việc của nó, và không thấp hơn vai của bất kỳ ai yếu hơn nó.
 */
export function seats(pool: Member[], team: Team, work: { model: string; role: OrchRole }[]): Map<string, OrchRole> {
  const level = (k: string) => pool.find((m) => m.key === k)?.level ?? 0;
  const own = new Map<string, OrchRole>();
  const lift = (map: Map<string, OrchRole>, k: string, r: OrchRole) => {
    const now = map.get(k);
    if (!now || RANK[r] > RANK[now]) map.set(k, r);
  };
  for (const w of work) if (w.model !== team.boss) lift(own, w.model, w.role);
  if (team.manager !== team.boss) lift(own, team.manager, "manager");
  const out = new Map(own);
  for (const k of own.keys()) for (const [k2, r] of own) if (level(k2) < level(k)) lift(out, k, r);
  return out.set(team.boss, "boss");
}

/**
 * Nhóm có thành viên mạnh hơn trưởng nhóm không: khi trưởng nhóm là model định sẵn, hay khi chỉ còn gói sắp hết hạn mức
 * (không được dẫn nhóm) làm dự phòng.
 */
export function outranked(pool: Member[], team: Team, models: string[]): boolean {
  const level = (k: string) => pool.find((m) => m.key === k)?.level ?? 0;
  return models.some((k) => level(k) > level(team.boss));
}

/** Thế mạnh hiếm trong yêu cầu mà không model nào của người dùng có (để trưởng nhóm biết khi lập kế hoạch). */
export const missing = (pool: Member[], skills: Skill[]) =>
  skills.filter((s) => !pool.some((m) => usable(m) && m.caps[s] >= 6.5));
