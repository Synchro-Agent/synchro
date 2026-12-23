// Model của Synchro Code theo từng tài khoản (luật ở shared/codemodels.ts): agent viết code của hãng trước, chỉ khi tài
// khoản không dùng được mới tới model thường. Chỉ đọc điều Synchro đã biết (đăng nhập gói, tên gói, danh sách model của
// gói, lời từ chối đã ghi, quyền dùng khóa API): không gọi hãng nào để dò, không tốn hạn mức của ai.
import "server-only";
import { canModel, type UserRow } from "./authstore";
import { ALL, codeGroups, type ProviderInfo } from "../shared/catalog";
import { codeFallback as fallbackOf, codeInfo, codePool, VENDOR_CLI } from "../shared/codemodels";
import { catalog, shownModels } from "./providers";
import { agentBlock, mergedProviders, subCli } from "./ai/subs";
import { find, type Cli } from "./ai/cli_runtime";
import { usableModels } from "./ai/anymodel";

/** Model khóa API mà tài khoản dùng được, theo hãng (model quản trị viên cho hiện, quyền, luật khóa dùng chung). */
async function apiModels(user: UserRow, api?: ProviderInfo[]) {
  const main = shownModels();
  const list = api ?? (await catalog()).map((p) => ({
    ...p, models: p.models.filter((m) => main.includes(ALL) || main.includes(m.key)),
  }));
  return (vendor: string) => list.filter((p) => p.kind === vendor).flatMap((p) => p.models)
    .filter((m) => canModel(user, m.key));
}

/**
 * Gắn cách chạy ở Synchro Code (CodeInfo) vào từng nhóm hãng của bộ chọn model. merged: nhóm theo hãng như chat
 * (mergedProviders); api: nhóm khóa API đã lọc theo model quản trị viên cho hiện.
 */
export async function withCode(user: UserRow, merged: ProviderInfo[], api?: ProviderInfo[]): Promise<ProviderInfo[]> {
  const of = await apiModels(user, api);
  // Khóa API thứ hai của một hãng mà tài khoản đã có nhóm gói: không nhắc đăng nhập gói ở nhóm đó.
  const planned = new Set(merged.filter((p) => p.source === "plan").map((p) => p.kind));
  return Promise.all(merged.map(async (p) => {
    const cli = (p.plan?.cli ?? VENDOR_CLI[p.kind]) as Cli | undefined;
    const blocked = p.source === "plan" && cli ? await agentBlock(cli, user.id) : [];
    const facts = { installed: !!cli && !!find(cli), blocked, api: of(p.kind), planned: planned.has(p.kind) };
    return { ...p, code: codeInfo(p, facts) };
  }));
}

/** Nhóm model của Synchro Code cho tài khoản (như bộ chọn của Code thấy). */
async function codeGroupsFor(user: UserRow) {
  const main = shownModels();
  const api = (await catalog()).map((p) => ({
    ...p, models: p.models.filter((m) => main.includes(ALL) || main.includes(m.key)),
  })).filter((p) => p.models.length);
  const merged = await mergedProviders(user, api).catch((e) => {
    console.warn("[code] gộp nhóm gói", (e as Error).message);
    return api;
  });
  return codeGroups(await withCode(user, merged, api));
}

/**
 * Model cho chế độ Tự động của Synchro Code: chỉ model chạy trong agent viết code của hãng, model riêng cho code của
 * khóa API, hay model thường của hãng khi tài khoản không có hai thứ trên. usable: bỏ model đang hết hạn mức hay cần
 * đăng nhập lại (hết hạn mức không làm Code chuyển sang khóa API: đó là giới hạn của hãng, không phải gói thiếu agent).
 */
export async function codeModels(
  user: UserRow,
): Promise<{ allowed: string[]; usable: string[]; names: Map<string, string> }> {
  const [groups, chat] = await Promise.all([codeGroupsFor(user), usableModels(user)]);
  const off = new Set(chat.allowed.filter((k) => !chat.usable.includes(k)));
  const allowed = codePool(groups, (k) => !!subCli(k) || canModel(user, k));
  // Tên như bộ chọn của Code hiện: model chỉ Code thấy (codex của khóa API) không có trong danh sách của chat.
  const names = new Map([...chat.groups, ...groups].flatMap((g) => g.models).map((m) => [m.key, m.name]));
  return { allowed, usable: allowed.filter((k) => !off.has(k)), names };
}

/** Model thường thay cho model gói khi gói của tài khoản không có agent / model đó (null: hãng không có model khác). */
export async function codeFallback(user: UserRow, planKey: string): Promise<string | null> {
  const cli = subCli(planKey);
  if (!cli) return null;
  const vendor = Object.keys(VENDOR_CLI).find((v) => VENDOR_CLI[v] === cli) ?? "";
  return fallbackOf(planKey, (await apiModels(user))(vendor));
}
