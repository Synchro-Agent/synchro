// Model người dùng đã chọn (đoạn chat, việc tự động, phiên Code) mà hãng không còn cho chạy: tìm model thay nó cho đúng
// người này. Dùng ở mọi nơi giữ lựa chọn model, để hãng thay đội hình thì việc vẫn chạy mà không ai phải vào sửa.
import "server-only";
import { canModel, type UserRow } from "../authstore";
import { ALL, splitKey } from "../../shared/catalog";
import { routeModel, type RouteInput } from "../router";
import { seesImages } from "../visioncaps";
import {
  absentNow, activeKeys, adoptNow, discoverModels, heirOf, heirsOf, isRetired, noteRefused, pendingKeys, refusedNow,
  regName, type Refused,
} from "../modelreg";
import { refreshProvider, shownModels } from "../providers";
import { usableModels } from "./anymodel";
import { agentBlock, forgetSubModels, planLacks, subCli } from "./subs";

/**
 * was, name: tên model cũ và model thay; to null: không có model nào thay đúng được. why: hãng gỡ hẳn, gói của người
 * này không chạy được nó (hạ bậc, hay CLI cũ còn trỏ tới bản đã gỡ: hãng trả cùng một câu), hay cần bản CLI mới hơn.
 */
export type Moved = { was: string; to: string | null; name: string; why: "gone" | "plan" | "off" | "cli" };
/** Nửa sau của câu "<model> …, nên Synchro đã trả lời bằng <model>." (bản tiếng Anh ở shared/i18n-chaterr.ts). */
export const MOVED_WHY: Record<Moved["why"], string> = {
  gone: "không còn được hãng cung cấp", plan: "không có trong gói của bạn",
  off: "hiện không chạy được bằng gói của bạn", cli: "cần bản CLI mới hơn",
};
/** Một lượt được chuyển model tối đa chừng này lần: bản thay thế cũng có thể đã bị gỡ hay cần CLI mới hơn. */
export const MOVES = 3;
// Model mới phải thử xong mới dùng được: lượt đang chờ đợi lần thử tối đa chừng này rồi dùng model khác nếu có.
const ADOPT_WAIT_MS = 45_000;

/** Đã có bằng chứng model này không chạy được (hãng vừa từ chối, hay sổ đã kết luận): khỏi thử lại nó trước. */
export const knownGone = (user: UserRow, key: string) => !!refusedNow(user.id, key) || isRetired(key);

/**
 * Model thay cho model đã chọn; null: chưa có gì chứng tỏ nó mất. Vắng trong danh sách của gói không đủ: danh sách đọc
 * về có khi bị cụt mà model vẫn chạy, nên bên gọi cứ thử model đã chọn, hãng từ chối thật (rereadModels ghi lại) mới
 * chuyển. Không bao giờ chuyển từ gói sang khóa API hay ngược lại. ask: khóa API gỡ hẳn cả dòng thì chọn model hợp với
 * câu hỏi trong các model còn lại của khóa đó (không có ask: null).
 */
export async function movedModel(user: UserRow, key: string, ask?: RouteInput): Promise<Moved | null> {
  const { allowed } = await usableModels(user), cli = subCli(key), said = refusedNow(user.id, key);
  // Lời từ chối của gói được nhớ một ngày cho Synchro Code (agentBlock), lâu hơn trí nhớ chung của các lượt.
  const blocked = async () => !!cli && planLacks(user.id, key)
    && (await agentBlock(cli, user.id)).includes(splitKey(key).id);
  if (!said && !(isRetired(key) && !allowed.includes(key)) && !await blocked()) return null;
  const { to, names } = await heirFor(user, key, ask);
  const name = (k: string) => names.get(k) ?? regName(k) ?? splitKey(k).id;
  const why = said === "cli" ? "cli" : !cli || isRetired(key) ? "gone" : said === "gone" ? "off" : "plan";
  return { was: regName(key) ?? name(key), to, name: to ? name(to) : "", why };
}

/** Model này có thật với Synchro không: đang ở bộ chọn của người này, hay từng có trong sổ (đã gỡ, đang bị ẩn). */
export const knownModel = async (user: UserRow, key: string) =>
  !!regName(key) || (await usableModels(user)).allowed.includes(key);

async function heirFor(user: UserRow, key: string, ask?: RouteInput) {
  const cli = subCli(key), home = splitKey(key).provider;
  const look = async () => {
    const { allowed, usable, groups } = await usableModels(user), main = shownModels();
    const names = new Map(groups.flatMap((g) => g.models).map((m) => [m.key, m.name] as const));
    const live = (k: string) => k !== key && splitKey(k).provider === home && !k.endsWith("/default")
      && !refusedNow(user.id, k);
    const mine = usable.some(live) ? usable.filter(live) : allowed.filter(live);
    if (cli) return { names, near: heirOf(key, mine, true), rest: [] };
    // Model vắng trong danh sách mới nhất của hãng dễ đã bị gỡ cùng lúc: chỉ dùng khi không còn model nào khác.
    const listed = (ks: string[]) => (ks.some((k) => !absentNow(k)) ? ks.filter((k) => !absentNow(k)) : ks);
    // Bản cùng dòng đời trước không còn ở bộ chọn nhưng vẫn chạy được, gần với lựa chọn cũ hơn dòng khác.
    const own = activeKeys(home).filter((k) => live(k) && canModel(user, k));
    const near = heirOf(key, listed(mine), false) ?? heirOf(key, listed(own), false);
    // Gói của cùng hãng che nhóm khóa API ở bộ chọn, nhưng lựa chọn cũ là khóa API thì vẫn chạy bằng khóa đó.
    const others = mine.length ? mine : own.filter((k) => main.includes(ALL) || main.includes(k));
    return { names, near, rest: listed(others) };
  };
  let r = await look();
  if (!r.near && !cli) {
    const wait = pendingKeys(home).filter((k) => canModel(user, k) && !refusedNow(user.id, k));
    // Còn model khác chạy được thì chỉ chờ thử model cùng dòng; không còn gì thì thử cả đội hình mới.
    const next = r.rest.length ? heirsOf(key, wait, false) : heirsOf(key, wait, true);
    if (next.length && await within(adoptNow(next), ADOPT_WAIT_MS)) r = await look();
  }
  const to = r.near ?? (ask ? routeModel(ask, r.rest, { sees: seesImages })?.model ?? null : null);
  return { to, names: r.names };
}
/** Chờ p tối đa ms; quá giờ thì null (việc vẫn chạy tiếp ở nền). */
async function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((r) => { timer = setTimeout(() => r(null), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

// Hãng vừa từ chối một model: đọc lại danh sách ngay, không chờ lần dò kế tiếp (tới sáu giờ). Mỗi model tối đa một lần
// mỗi năm phút: một model đã gỡ mà nhiều người cùng chọn không được làm Synchro hỏi hãng ở từng lượt.
const REREAD_MS = 5 * 60_000;
const g = globalThis as { __synchroReread?: Map<string, number> };
const reread = (g.__synchroReread ??= new Map());
/**
 * Lượt thật vừa bị từ chối vì model: ghi lại để các lượt sau tránh nó, và đọc lại danh sách của gói (người này) hay của
 * khóa API đó. said "plan": gói nói không gồm model này; danh sách của gói vẫn còn nó thì đó là giới hạn của gói, để
 * người dùng tự chọn, nên không ghi.
 */
export async function rereadModels(user: UserRow, key: string, said: Refused) {
  const cli = subCli(key), home = splitKey(key).provider;
  if (said !== "plan") noteRefused(user.id, key, said);
  if (cli) {
    forgetSubModels(cli, user.id);
    if (said !== "plan") return;
    await usableModels(user);
    if (planLacks(user.id, key)) noteRefused(user.id, key, said);
    return;
  }
  if (Date.now() - (reread.get(key) ?? 0) < REREAD_MS) return;
  if (reread.size > 500) reread.clear();
  reread.set(key, Date.now());
  await refreshProvider(home).catch((e: Error) => console.warn(`[models] đọc lại ${home}:`, e.message));
  // Model mới của hãng phải thử xong mới dùng được: làm luôn ở nền để lượt sau có bản mới nhất.
  if (process.env.SYNCHRO_MODEL_CHECK !== "0") void discoverModels("timer");
}
