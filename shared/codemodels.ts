// Model ở Synchro Code: mỗi hãng dùng agent / model riêng cho code trước, chỉ khi tài khoản không dùng được mới tới
// model thường của hãng. Tự nhận ra theo tài khoản, không hỏi người dùng (luật dùng chung cho máy chủ, trình duyệt và
// kiểm thử).
//  - Agent viết code của hãng chính là CLI của gói: Claude Code, Codex, Antigravity, Grok Build. Gói đã đăng nhập và
//    gói có agent thì nhóm của hãng chạy trong agent đó (mọi model của gói đều chạy qua agent).
//  - Gói không có agent (Claude Free không có Claude Code; hãng từ chối vì gói chưa gồm agent — lời từ chối không tốn
//    hạn mức): nhóm của hãng ở Code đổi sang model của khóa API cùng hãng, kèm một dòng ghi chú ngắn.
//  - Khóa API: hãng có model riêng cho code (codex, build, coder…, nhận bằng codeOnly) thì chỉ các model đó ở đội hình;
//    không có thì model thường, ghi rõ là model thường.
//  - Hết hạn mức, giới hạn tốc độ KHÔNG phải "không có agent": không đổi model để né giới hạn của hãng.
import { equivalentModel, type CodeInfo, type ModelInfo, type ProviderInfo } from "./catalog";
import { codeOnly, parseId, tierOf, versionCmp, type Tier } from "./modelrules";

/** Agent viết code của gói mỗi hãng (tên chính thức). DeepSeek, nhà cung cấp tương thích không có gói nên không có. */
export const CODE_AGENT: Record<string, string> = {
  claude: "Claude Code", codex: "Codex", agy: "Antigravity", grok: "Grok Build",
};
/**
 * Tên gói của mỗi agent như hãng gọi (ghi chú ở bộ chọn của Code nói "gói Claude", "gói ChatGPT"): không lấy tên nhóm
 * khóa API, quản trị viên tự đặt tên đó ("OpenAI Org").
 */
export const PLAN_NAME: Record<"claude" | "codex" | "agy" | "grok", string> = {
  claude: "Claude", codex: "ChatGPT", agy: "Gemini", grok: "Grok",
};
/** Gói (CLI) của mỗi hãng tích hợp sẵn. */
export const VENDOR_CLI: Record<string, "claude" | "codex" | "agy" | "grok"> = {
  anthropic: "claude", openai: "codex", google: "agy", xai: "grok",
};

/**
 * Điều máy chủ biết về một nhóm hãng của một tài khoản, không gọi hãng nào:
 * installed: máy chủ có CLI của agent (người dùng đăng nhập được gói);
 * blocked: gói không dùng được agent — "all" cả agent, hoặc mã các model gói hãng đã từ chối riêng;
 * api: model khóa API cùng hãng mà tài khoản dùng được (để thay khi gói không có agent);
 * planned: tài khoản đã có nhóm gói của hãng này (nhóm khóa API thứ hai của hãng thì không nhắc đăng nhập gói).
 */
export type CodeFacts = { installed: boolean; blocked: "all" | string[]; api: ModelInfo[]; planned?: boolean };

/**
 * Cách nhóm hãng chạy ở Synchro Code (CodeInfo ở shared/catalog.ts). coding: nhóm thuộc phần "model viết code" mà
 * Tự động của Code chọn trong đó (chạy trong agent, hay có model riêng cho code), để mô tả Tự động chỉ kể các nhóm ấy.
 */
export function codeInfo(p: ProviderInfo, f: CodeFacts): CodeInfo {
  const out = codeWay(p, f), list = out.models ?? p.models;
  return out.on || list.some((m) => codeOnly(m.key)) ? { ...out, coding: true } : out;
}
function codeWay(p: ProviderInfo, f: CodeFacts): CodeInfo {
  const cli = p.plan?.cli ?? VENDOR_CLI[p.kind];
  const agent = cli ? CODE_AGENT[cli] : undefined;
  const ownCode = p.models.some((m) => codeOnly(m.key));
  // "Hãng chưa có model riêng cho code" chỉ đúng với hãng không có agent (DeepSeek, nhà cung cấp tương thích).
  if (!cli || !agent) return ownCode ? {} : { why: "none" };
  const plan = PLAN_NAME[cli];
  if (p.source === "plan") {
    if (f.blocked === "all") return { agent, plan, why: "upgrade", models: f.api };
    const left = p.models.filter((m) => !f.blocked.includes(m.id));
    // Hãng đã từ chối lần lượt mọi model của gói: như gói không có agent, không để hãng biến khỏi bộ chọn.
    if (!left.length) return { agent, plan, why: "upgrade", models: f.api };
    return left.length < p.models.length ? { agent, plan, on: true, models: left } : { agent, plan, on: true };
  }
  // Người dùng đã chọn dùng khóa API thay gói lúc gói hết hạn mức: đó là lựa chọn của họ, ghi chú của gói đã nói rõ.
  if (p.plan || f.planned) return { agent, plan };
  // Máy chủ không có CLI của agent: người dùng không đăng nhập được gói ở đây, nên không nhắc; hãng vẫn có agent nên
  // cũng không ghi "chưa có model riêng cho code".
  return f.installed ? { agent, plan, why: "login" } : { agent, plan };
}

/**
 * Model chế độ Tự động của Code được chọn trong đó: model viết code (mọi model của nhóm chạy trong agent, model riêng
 * cho code của khóa API) khi tài khoản có; chỉ khi không có cái nào mới tới model thường. can: tài khoản được dùng
 * model này không. Model viết code đang hết hạn mức vẫn ở đây: hết hạn mức không làm Tự động né sang model thường.
 */
export function codePool(groups: ProviderInfo[], can: (key: string) => boolean): string[] {
  const coding: string[] = [], normal: string[] = [];
  for (const p of groups) {
    const keys = p.models.map((m) => m.key).filter(can), code = keys.filter(codeOnly);
    if (p.code?.on) coding.push(...keys);
    else if (code.length) coding.push(...code);
    else normal.push(...keys);
  }
  return coding.length ? coding : normal;
}

const RANK: Record<Tier, number> = { fast: 0, balanced: 1, strong: 2 };
/**
 * Model thường thay cho một model gói khi gói không có agent: model riêng cho code của khóa API cùng hãng nếu có, cùng
 * bậc với model gói (model gói mạnh không bị thay bằng bản mini), bậc gần nhất khi không có cùng bậc, rồi bản mới
 * nhất; không có model code thì model tương đương (cùng dòng: Opus → Claude Opus của khóa API). Không có model nào thì
 * null. Thứ tự hãng liệt kê không làm đổi kết quả.
 */
export function codeFallback(planKey: string, api: ModelInfo[]): string | null {
  if (!api.length) return null;
  const code = api.filter((m) => codeOnly(m.key));
  if (!code.length) return equivalentModel(planKey, api);
  const want = RANK[tierOf(planKey)];
  const gap = (m: ModelInfo) => Math.abs(RANK[tierOf(m.key)] - want);
  const best = [...code].sort((a, b) => gap(a) - gap(b)
    || RANK[tierOf(b.key)] - RANK[tierOf(a.key)]
    || versionCmp(parseId(b.id).version, parseId(a.id).version) || a.key.localeCompare(b.key));
  return best[0].key;
}

/**
 * Lời từ chối của hãng chỉ nói về một model ("this model", "Opus is not available on your plan") thì chỉ model đó không
 * dùng được trong agent; không thì cả agent. family: các chữ trong tên dòng của model gói ("opus", "sol").
 */
export function refusedScope(message: string, family: string[]): "model" | "agent" {
  const m = message.toLowerCase();
  if (/\bthis model\b|\bthe model\b|\bmodel [`'"]|[`'"][\w.:-]+[`'"] model\b/.test(m)) return "model";
  return family.some((w) => w.length > 2 && new RegExp(`\\b${w}\\b`).test(m)) ? "model" : "agent";
}

/**
 * Lời báo ngắn khi lượt của Code chạy bằng model thường vì gói chưa có agent / model đã chọn (sự kiện "swap"). Dùng ở
 * nơi không có người ngồi xem (Autopilot, tự sửa PR) để việc chuyển sang khóa API vẫn hiện trong nhật ký.
 */
type Swap = { plan: string; missing: string; name: string; gone?: boolean; behind?: boolean };
export const swapNote = (e: Swap) => (e.gone
  ? `Hãng đã gỡ ${e.missing} nên lượt này dùng ${e.name}.`
  : e.behind ? `${e.missing} cần bản CLI mới hơn nên lượt này dùng ${e.name}.`
  : `Gói ${e.plan} của bạn chưa có ${e.missing} nên lượt này dùng ${e.name}.`);
