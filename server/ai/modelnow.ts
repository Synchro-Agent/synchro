// Model người dùng đã chọn (đoạn chat, việc tự động, phiên Code) mà hãng không còn cho chạy: tìm model thay nó cho đúng
// người này. Dùng ở mọi nơi giữ lựa chọn model, để hãng thay đội hình thì việc vẫn chạy mà không ai phải vào sửa.
import "server-only";
import { canModel, type UserRow } from "../authstore";
import { splitKey } from "../../shared/catalog";
import { routeModel, type RouteInput } from "../router";
import { seesImages } from "../visioncaps";
import { activeKeys, discoverModels, heirOf, isRetired, regName } from "../modelreg";
import { refreshProvider } from "../providers";
import { usableModels } from "./anymodel";
import { forgetSubModels, planLacks, subCli } from "./subs";

/** was, name: tên model cũ và model thay; to null: hãng đã gỡ mà không có model nào thay đúng được. */
export type Moved = { was: string; to: string | null; name: string };

/** Đã biết model này không còn chạy được với người này, không phải hỏi hãng hay CLI nào. */
export const knownGone = (user: UserRow, key: string) => (subCli(key) ? planLacks(user.id, key) : isRetired(key));

/**
 * Model thay cho model đã chọn; null: model vẫn còn, hay chưa có gì chứng tỏ nó mất (gói chưa đăng nhập, CLI không đọc
 * được danh sách). Danh sách của chính gói người dùng quyết định, không phải sổ chung: hai gói cùng hãng có thể khác
 * nhau. Không bao giờ chuyển từ gói sang khóa API hay ngược lại. refused: hãng vừa từ chối model này trong lượt thật.
 * ask: khóa API gỡ hẳn cả dòng thì chọn model hợp với câu hỏi trong các model còn lại của khóa đó (không có ask: null).
 */
export async function movedModel(
  user: UserRow, key: string, o: { refused?: boolean; ask?: RouteInput } = {},
): Promise<Moved | null> {
  const { allowed, usable, groups } = await usableModels(user), cli = subCli(key);
  if (!o.refused && (allowed.includes(key) || !(isRetired(key) || knownGone(user, key)))) return null;
  const home = splitKey(key).provider;
  const mine = (list: string[]) => list
    .filter((k) => splitKey(k).provider === home && k !== key && !k.endsWith("/default"));
  const pool = mine(usable).length ? mine(usable) : mine(allowed);
  // Khóa API: bản cùng dòng đời trước không còn ở bộ chọn nhưng vẫn chạy được, gần với lựa chọn cũ hơn dòng khác.
  const older = cli ? [] : activeKeys(home).filter((k) => canModel(user, k));
  const to = heirOf(key, pool, !!cli) ?? heirOf(key, older, false)
    ?? (o.ask ? routeModel(o.ask, pool, { sees: seesImages })?.model ?? null : null);
  const name = (k: string) => groups.flatMap((g) => g.models).find((m) => m.key === k)?.name ?? regName(k)
    ?? splitKey(k).id;
  return { was: regName(key) ?? name(key), to, name: to ? name(to) : "" };
}

// Hãng vừa từ chối một model: đọc lại danh sách ngay, không chờ lần dò kế tiếp (tới sáu giờ). Mỗi model tối đa một lần
// mỗi năm phút: một model đã gỡ mà nhiều người cùng chọn không được làm Synchro hỏi hãng ở từng lượt.
const REREAD_MS = 5 * 60_000;
const g = globalThis as { __synchroReread?: Map<string, number> };
const reread = (g.__synchroReread ??= new Map());
/** Lượt thật vừa bị từ chối vì model không còn: đọc lại danh sách của gói (người này) hay của khóa API đó. */
export async function rereadModels(user: UserRow, key: string) {
  const cli = subCli(key), home = splitKey(key).provider;
  if (cli) { forgetSubModels(cli, user.id); return; }
  if (Date.now() - (reread.get(key) ?? 0) < REREAD_MS) return;
  if (reread.size > 500) reread.clear();
  reread.set(key, Date.now());
  await refreshProvider(home).catch((e: Error) => console.warn(`[models] đọc lại ${home}:`, e.message));
  // Model mới của hãng phải thử xong mới dùng được: làm luôn ở nền để lượt sau có bản mới nhất.
  if (process.env.SYNCHRO_MODEL_CHECK !== "0") void discoverModels("timer");
}
