import { sharedKeyBlock } from "../../../server/auth/sharedkey";
import { handle, isAdmin, requireUser } from "../../../server/authstore";
import { monthCosts, usageState } from "../../../server/usage";
import { isGeminiId, mergedProviders, subCli, subUsage, SUB } from "../../../server/ai/subs";
import { nextAutoModel } from "../../../server/ai/anymodel";
import { vendorOf } from "../../../server/router";
import { AGY_GROUPS, apiPct, planPct, type NextSource, type WinLite } from "../../../shared/usagenext";
import { ALL } from "../../../shared/catalog";
import { catalog, shownModels } from "../../../server/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// DeepSeek chỉ có khóa API (không có gói đăng nhập).
const VENDORS = [
  ["anthropic", "claude"], ["openai", "codex"], ["google", "agy"], ["xai", "grok"], ["deepseek", null],
] as const;

// Mức dùng của tài khoản: hạn mức chi phí khóa API (phiên 5 giờ, tuần, ngày), chi phí tháng này và số dư đã nạp của
// hãng đang chọn (?provider=anthropic). Model của gói (?provider=sub-claude): kèm hạn mức của gói do hãng báo về.
// ?all=1: từng hãng tự nhận đang chạy bằng gói đã đăng nhập hay khóa API, kèm hạn mức tương ứng (chế độ Tự động và Cài
// đặt → Mức dùng), kèm next: nguồn sẽ chạy lượt kế tiếp của chế độ Tự động (null: không còn nguồn nào).
// Đọc hạn mức gói Gemini phải mở CLI nên có thể lâu: bảng mọi hãng không chờ, một hãng thì chờ ONE_WAIT_MS; chưa xong
// thì trả số đang có kèm sub.reading, giao diện hỏi lại sau ít giây.
// ?tz=: độ lệch múi giờ của trình duyệt (phút), để "tháng này" bắt đầu đúng nửa đêm của người xem.
const ONE_WAIT_MS = 3000;
export const GET = handle(async (req: Request) => {
  const { user } = requireUser(req);
  const q = new URL(req.url).searchParams, p = q.get("provider");
  const o = { fresh: q.get("fresh") === "1", idle: q.get("idle") === "1" };
  const spent = monthCosts(user.id, Number(q.get("tz")) || 0);
  if (q.get("all") === "1") {
    // Model mà khóa API chung không cho tài khoản này dùng thì không tính là hãng đã kết nối (như bộ chọn model).
    const main = shownModels(), admin = isAdmin(user);
    const mine = (key: string) => (main.includes(ALL) || main.includes(key)) && !sharedKeyBlock(user.id, admin, key);
    const api = (await catalog()).map((x) => ({ ...x, models: x.models.filter((m) => mine(m.key)) }))
      .filter((x) => x.models.length);
    const merged = await mergedProviders(user, api).catch((e: Error) => {
      console.warn(`[usage] không gộp được gói đã đăng nhập: ${e.message}`);
      return api;
    });
    const byKey = (id: string) => ({
      mode: "api" as const, provider: id, cost: spent[id] ?? 0, credit: usageState(user, id).credit,
    });
    const own = VENDORS.map(([vendor, cli]) => ({ vendor, cli, g:
      merged.find((x) => x.kind === vendor && cli && (x.source === "plan" || x.plan?.cli === cli))
      ?? merged.find((x) => x.kind === vendor) }));
    const vendors: VendorRow[] = await Promise.all(own.map(async ({ vendor, cli, g }) => {
      const base = { vendor, cli, name: cli ? SUB[cli].name : "DeepSeek", models: g?.models.length ?? 0 };
      if (g?.source === "plan" && cli)
        return { ...base, mode: "plan" as const, provider: null, sub: await subUsage(user, cli, { ...o, waitMs: 0 }) };
      if (!g) return { ...base, mode: "none" as const, provider: null };
      // Gói đã đăng nhập nhưng người dùng đồng ý tạm dùng khóa API (gói hết hạn mức): báo kèm hạn mức của gói.
      return { ...base, ...byKey(g.id), sub: g.plan && cli ? await subUsage(user, cli, { waitMs: 0 }) : undefined };
    }));
    // Khóa API khác (hãng tương thích OpenAI, khóa thứ hai của cùng một hãng): mỗi khóa một dòng.
    const seen = new Set(own.map((x) => x.g?.id));
    for (const x of merged) if (!seen.has(x.id))
      vendors.push({ vendor: x.id, cli: null, name: x.name, logo: x.logo, models: x.models.length, ...byKey(x.id) });
    const st = usageState(user);
    // Không tính được thì bỏ trống (vòng tròn hiện như trước), không trả null: null nghĩa là đã hết mọi nguồn và vòng
    // tròn tô đỏ.
    const pick = await nextAutoModel(user).then((m) => ({ m }), (e: Error) => {
      console.warn(`[usage] không tính được nguồn của lượt kế tiếp: ${e.message}`);
      return null;
    });
    const next = pick ? nextSource(pick.m, vendors, st.limits) : undefined;
    return Response.json({ ...st, vendors, next }, { headers: { "cache-control": "no-store" } });
  }
  const provider = p && /^[a-z0-9-]{1,40}$/.test(p) ? p : undefined;
  const cli = provider ? subCli(`${provider}/x`) : null;
  const st = usageState(user, cli ? undefined : provider);
  const more = cli ? { sub: await subUsage(user, cli, { ...o, waitMs: ONE_WAIT_MS }) }
    : { cost: provider ? spent[provider] ?? 0 : 0 };
  return Response.json({ ...st, ...more }, { headers: { "cache-control": "no-store" } });
});

type VendorRow = {
  vendor: string; cli: string | null; name: string; logo?: string; models: number; mode: "plan" | "api" | "none";
  provider: string | null; sub?: { windows: WinLite[] }; cost?: number; credit?: { pct: number } | null;
};
type LimitRow = { pct: number; limit: number | null };
/**
 * Nguồn của model Tự động sẽ chọn và phần trăm đã dùng của đúng nguồn đó (gói: nhóm hạn mức của model; khóa API: hạn
 * mức chi phí).
 */
function nextSource(model: string | null, vendors: VendorRow[], limits: LimitRow[]): NextSource | null {
  if (!model) return null;
  const cli = subCli(model), id = model.slice(model.indexOf("/") + 1);
  if (cli) {
    const v = vendors.find((x) => x.cli === cli);
    const group = cli === "agy" ? (isGeminiId(id) ? AGY_GROUPS.gemini : AGY_GROUPS.other) : undefined;
    const pct = planPct(v?.sub?.windows ?? [], group, id);
    return { model, vendor: v?.vendor ?? vendorOf(model), mode: "plan", pct, ...(group ? { group } : {}) };
  }
  const provider = model.split("/")[0];
  const api = vendors.filter((x) => x.mode === "api");
  const v = api.find((x) => x.provider === provider) ?? api.find((x) => x.vendor === vendorOf(model));
  return { model, vendor: v?.vendor ?? vendorOf(model), mode: "api", pct: apiPct(limits, v?.credit) };
}
