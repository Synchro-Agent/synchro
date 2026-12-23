// Phân loại lỗi của engine: quota (hết hạn mức thật của gói), rate (giới hạn tốc độ / quá tải ngắn hạn, chờ chút là hết),
// auth (chưa đăng nhập, phiên hết hạn, 401/403), plan (gói không gồm agent / model này: hãng từ chối trước khi chạy,
// không tốn hạn mức), model (hãng không còn model này, hay bản CLI quá cũ so với nó), refusal (hãng từ chối nội dung
// của yêu cầu; đăng nhập và gói vẫn tốt), other. Engine chuyển sang khóa API dự phòng khi gặp quota; gặp auth thì báo người dùng đăng nhập lại.
// Giới hạn tốc độ không được coi là hết gói: "rate limit" thoáng qua từng khóa cả gói 30 phút và báo sai "Gói của bạn đã hết hạn mức".

import "server-only";
export type ErrKind = "quota" | "rate" | "auth" | "plan" | "model" | "refusal" | "other";

const QUOTA = /usage[ _-]?limit|quota|resource[ _-]?exhausted|(hit|reached) your ([\w-]+ ){0,3}limit|weekly limit|subscription_sharing_usage_limit|credit balance (is )?too low|insufficient[ _-]?(quota|balance)|out of credits?/i;
// Giới hạn chi tiêu của gói (Grok trả HTTP 403 với chữ này): là hết hạn mức, không phải mất đăng nhập. Xét trước mã 401 / 403: từng khiến Grok biến khỏi Tự động và người dùng bị bảo đăng nhập lại.
export const PLAN_SPENT = /spending[- ]limit|personal-team-blocked|out of extra usage/i;
// Gói không gồm agent viết code hay model này ("Claude Code is not available on the Free plan", "Upgrade to ChatGPT
// Plus to use Codex"). Hãng thường trả 403 cho lỗi này: xét trước mã 401 / 403, không thì người dùng bị bảo đăng nhập
// lại vô ích. Câu báo hết hạn mức cũng hay có chữ "upgrade" ("/upgrade to increase your usage limit"): chỉ tính khi
// không phải hạn mức.
export const NOT_IN_PLAN = new RegExp([
  String.raw`not (?:included|available|supported|enabled) (?:in|on|with|for) (?:your|the|this) (?:current )?`
    + String.raw`(?:[\w+-]+ )?(?:plan|subscription|tier|account|organization|workspace)`,
  String.raw`(?:does ?n[o']t|do ?n[o']t|not) (?:have|include) access to `
    + String.raw`(?:claude code|codex|antigravity|grok build|this model)`,
  String.raw`(?:requires?|needs?) (?:a |an )?(?:paid|pro|plus|max|premium|supergrok|higher|upgraded) `
    + String.raw`(?:plan|subscription|tier)`,
  String.raw`upgrade (?:your (?:plan|subscription|account)|to [\w +-]{2,30}?) to (?:use|access|unlock|start using)`,
  // Codex với tài khoản ChatGPT: "The 'gpt-…' model is not supported when using Codex with a ChatGPT account."
  String.raw`not supported when using codex with an? [\w ]{0,20}account`,
].join("|"), "i");
// Lời từ chối chỉ là "gói không gồm agent / model" khi câu nêu đúng agent viết code hay model. Câu từ chối một tính
// năng ("Web search is not available on your current plan", "Extended thinking is not enabled for this account") mà
// coi là gói không có agent thì cả Claude Code / Codex bị chặn một ngày và lượt Code chuyển sang khóa API dùng chung.
const PLAN_SUBJECT = new RegExp(String.raw`\b(?:claude code|codex|antigravity|grok build|(?:this|the|that) model\b`
  + String.raw`|model [\`'"]|[\`'"][\w.:-]+[\`'"] model\b|opus|sonnet|haiku|fable|mythos|gpt-[\w.-]+|gemini-[\w.-]+`
  + String.raw`|grok-[\w.-]+)`, "i");
const AGENT_NAMED = /\b(?:claude code|codex|antigravity|grok build)\b/i;
const FEATURE = /\b(?:search|thinking|reasoning|tools?|feature|image|vision|voice|browsing|file|upload)s?\b/i;
/** Hãng từ chối vì gói không gồm agent viết code hay model này (không phải một tính năng riêng của gói). */
const notInPlan = (m: string) =>
  NOT_IN_PLAN.test(m) && PLAN_SUBJECT.test(m) && (AGENT_NAMED.test(m) || !FEATURE.test(m));
const RATE = /rate[ _-]?limit|too many requests|overloaded|\b429\b|\b529\b|at capacity|temporarily unavailable due to (load|capacity)/i;
const LIMIT_HIT = /limit (reached|exceeded)|try again (at|after)/i;
// Chờ ngắn hơn mốc này là giới hạn tốc độ; dài hơn là hạn mức của gói ("try again in 2 hours").
const SHORT_WAIT = 10 * 60_000;
// Đăng nhập, phiên, token: câu của CLI và API nói rõ về đăng nhập.
const AUTH = /not logged in|not authenticated|run `?grok login|log ?in (again|required|expired)|please (run )?\/?login|login (expired|required)|authentication[ _-]?(failed|required|error)|invalid (api[ _-]?key|token|credentials?)|oauth (token )?(expired|revoked|invalid)|token (has )?(expired|been revoked)|credentials? (expired|missing)|account (disabled|on hold|suspended)|not_eligible|permission_error/i;
// Token làm mới bị thu hồi, hết hạn hay đã dùng ("Your access token could not be refreshed because your refresh token
// was revoked. Please log out and sign in again."). Thiếu các câu này, bộ cập nhật CLI tưởng bản Codex mới hỏng và trả
// về bản cũ ba lần liền vì đăng nhập của một thành viên.
const AUTH_LOST = new RegExp([
  String.raw`token (?:could ?n[o']t|could not|can ?not|can't) be refreshed`,
  String.raw`refresh[ _-]?token[ _](?:(?:was|is|has) )?(?:already |been )*`
    + String.raw`(?:revoked|expired|invalid(?:ated)?|reused|used)`,
  String.raw`\b(?:log|sign)[ -]?(?:out|off) and (?:log|sign)[ -]?(?:back )?in\b`,
  String.raw`\b(?:log|sign)[ -]?(?:back )?in again\b`,
  String.raw`\binvalid_grant\b|\btoken_(?:expired|revoked|invalidated)\b|\bnot signed in\b`,
].join("|"), "i");
// Tài khoản hay khóa bị hãng khóa hẳn, kể cả khi lý do là vi phạm chính sách: người dùng phải xử lý tài khoản, model
// khác của gói cũng không chạy được, nên không phải "từ chối một yêu cầu".
const SHUT = String.raw` (?:has been|have been|was) (?:\w+ )?(?:disabled|suspended|blocked|banned|terminated`
  + String.raw`|deactivated)\b`;
const LOCKED = new RegExp(String.raw`\b(?:account|organi[sz]ation|api key)(?: \w+)?${SHUT}`, "i");
// "Access to Claude has been suspended due to a violation of our Usage Policy": cũng là khóa tài khoản, nhưng chữ
// "access" còn có trong nhiều câu khác ("network access was disabled") nên chỉ tính khi câu nêu lý do chính sách.
const BARRED = new RegExp(String.raw`\baccess(?: to [\w .-]{1,40}?)?${SHUT}`, "i");
// Hãng từ chối nội dung của yêu cầu. xAI trả lời này kèm HTTP 403 "permission-denied: I'm sorry, I can't help with that
// request." sau 36 phút làm việc: từng bị đọc là mất đăng nhập, gói Grok bị đánh dấu phải đăng nhập lại. Xét trước mã
// 401 / 403. Chỉ nhận câu model tự nói (ngôi thứ nhất) và tên lỗi chính sách của từng hãng, không nhận chữ "blocked"
// hay "rejected" trần: lỗi kỹ thuật cũng dùng các chữ đó.
const POLICY = String.raw`(?:usage|content|safety|acceptable[ -]use|prohibited[ -]use)[ _-]`
  + String.raw`(?:polic(?:y|ies)|guidelines?)`;
const REFUSAL = new RegExp([
  String.raw`\bI (?:can['’]?t|cannot|can not|won['’]?t|(?:am|['’]m) (?:unable|not able) to) (?:\w+ )?`
    + String.raw`(?:help|assist|comply|continue|engage|provide|fulfil+|respond)\b[^.\n]{0,30}\b(?:that|this|request)\b`,
  String.raw`\bI['’]m (?:unable|not able) to (?:help|assist|comply|continue|engage|provide|fulfil+|respond)\b`,
  String.raw`\bviolat\w*[^.\n]{0,60}${POLICY}|${POLICY}[ _-]violation`,
  String.raw`content[ _-]filter(?:ing|ed)?[ _-]policy|\bcontent_filter(?:ed)?\b|\bSAFETY_CHECK_TYPE|\bcyber_policy\b`,
  String.raw`(?:rejected|blocked|flagged)[^.\n]{0,60}(?:safety (?:system|filter|setting|reason)s?|cyber(?:security)? `
    + String.raw`(?:risk|activity))`,
  String.raw`\b(?:block|finish)_?reason\W{1,4}(?:SAFETY|PROHIBITED_CONTENT|BLOCKLIST|SPII|RECITATION)\b`,
  String.raw`\bPROHIBITED_CONTENT\b|\bstop_?reason\W{1,4}refusal\b`,
].join("|"), "i");
/** Hãng khóa cả tài khoản. */
const locked = (m: string) => LOCKED.test(m) || (BARRED.test(m) && REFUSAL.test(m));
/** Hãng từ chối nội dung (không phải khóa tài khoản, mất đăng nhập hay hết hạn mức). */
const refused = (m: string) => REFUSAL.test(m) && !locked(m)
  && ![AUTH_LOST, QUOTA, RATE].some((re) => re.test(m));
// Mã 401 / 403 trần chỉ là lỗi đăng nhập khi chính API của hãng trả về (đầu dòng, "API Error: 401", "status 401"): chữ 403 trong đầu ra của
// một trang web hay công cụ từng làm gói bị coi là hết phiên đăng nhập và biến mất khỏi bộ chọn model.
const AUTH_HTTP = /^\W*(?:error:?\s*)?(?:40[13]\b|unauthori[sz]ed\b|forbidden\b)|api[ _]error\W+(?:status\W+)?40[13]\b|\b(?:status|http)(?: code)?:?\s*40[13]\b/im;

const UNIT: [RegExp, number][] = [[/^(ms|millisec)/i, 1], [/^s/i, 1000], [/^m/i, 60_000], [/^h/i, 3_600_000], [/^d/i, 86_400_000]];
/** Thời gian hãng bảo chờ ("try again in 2 hours 14 minutes", "retry after 30s", "Retry-After: 30"), tính bằng ms; không nói thì null. */
export function retryAfterMs(message: string): number | null {
  const head = /retry-after:?\s*(\d+)\b/i.exec(message);
  if (head) return Number(head[1]) * 1000;
  const m = /(?:try again|retry(?:ing)?|wait|resets?)(?:\s+(?:after|in))?\s+(?:about\s+)?((?:\d+(?:\.\d+)?\s*(?:milliseconds?|ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d)\b[\s,]*(?:and\s+)?)+)/i.exec(message);
  if (!m) return null;
  let ms = 0;
  for (const [, n, u] of m[1].matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)) ms += Number(n) * (UNIT.find(([re]) => re.test(u))?.[1] ?? 0);
  return ms || null;
}

// Hãng nói model không tồn tại (nữa): câu của API Anthropic, OpenAI, xAI, Gemini, DeepSeek và của bốn CLI. Chỉ nhận câu
// nêu chính model: "not_found_error" trần còn là lỗi của tệp hay phiên.
const NEWER_CLI = /\bmodel\b[^\n]{0,60}\brequires? a newer version of\b/i;
// Mã model luôn có số ("Invalid model parameter" không phải); độ dài có trần để chữ dài vô nghĩa không làm chậm.
const MODEL_ID = String.raw`(?<![\w./:-])[\`'"]?[\w./:-]{0,60}\d[\w./:-]{0,60}[\`'"]?`;
const MODEL_LOST = String.raw`(?:does not exist|(?:is |was )?not found`
  + String.raw`|is no longer (?:available|supported|accessible|offered)`
  // "Đã cũ, sẽ gỡ ngày …" chỉ là lời báo trước: model vẫn chạy.
  + String.raw`|has been (?:retired|removed|decommissioned|shut ?down|sunset|discontinued)`
  + String.raw`|has been deprecated(?![^\n]{0,60}\bwill\b)|(?:is|was) deprecated\b[^\n]{0,80}\bno longer\b)`;
const MODEL_GONE = new RegExp([
  String.raw`\bmodel_not_found\b|\bmodel not exist\b|issue with the selected model\b|\bunknown model [\`'"]`,
  String.raw`\b(?:unknown|invalid) model(?: (?:id|name))?:? ${MODEL_ID}(?:[\s.,;]|$)`,
  String.raw`\bno endpoints found for ${MODEL_ID}|${MODEL_ID} is not a valid model\b|[\`'"] model ${MODEL_LOST}`,
  String.raw`\bnot_found_error\b[^\n]{0,60}\bmodel: |\bmodel: [\w.:-]+[^\n]{0,80}\bnot_found_error\b`,
  String.raw`\bmodels?[ /:]{1,2}[\`'"]?[\w.:/-]+[\`'"]? ${MODEL_LOST}`,
].join("|"), "i");
/**
 * Hãng nêu đúng model này trong lời từ chối mà không câu nào ở trên khớp: ghi lại để thêm mẫu, vì người dùng vừa phải
 * thấy thẻ lỗi thay vì được chuyển model. Chỉ ghi câu của hãng, đã che khóa.
 */
export function noteOddRefusal(message: string, model: string | undefined) {
  if (!model || model.length < 4 || !message.toLowerCase().includes(model.toLowerCase())) return;
  console.warn(`[models] hãng từ chối ${model} bằng câu chưa nhận ra: ${redact(message).slice(0, 200)}`);
}
/** Bản CLI đang cài quá cũ để chạy model này: model vẫn sống, cập nhật CLI là chạy được. */
export const needsNewerCli = (m: string) => NEWER_CLI.test(m);

export function classify(message: string, status?: number | null): ErrKind {
  if (PLAN_SPENT.test(message)) return "quota";
  const limit = QUOTA.test(message) || RATE.test(message) || LIMIT_HIT.test(message);
  if (notInPlan(message) && !limit) return "plan";
  if (refused(message)) return "refusal";
  if (!limit && (MODEL_GONE.test(message) || needsNewerCli(message))) return "model";
  if (status === 401 || status === 403) return "auth";
  const wait = retryAfterMs(message);
  if (wait !== null && wait <= SHORT_WAIT && (QUOTA.test(message) || RATE.test(message) || LIMIT_HIT.test(message) || status === 429 || status === 529)) return "rate";
  if (QUOTA.test(message)) return "quota";
  if (wait !== null && wait > SHORT_WAIT && (RATE.test(message) || LIMIT_HIT.test(message) || status === 429)) return "quota";
  if (RATE.test(message)) return "rate";
  if (LIMIT_HIT.test(message)) return "quota";
  if (status === 429 || status === 529) return "rate";
  if (AUTH.test(message) || AUTH_LOST.test(message) || locked(message)
    || AUTH_HTTP.test(message)) return "auth";
  return "other";
}

const NETWORK = new RegExp("ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed|network error"
  + "|connection (error|reset|refused|closed)|stream disconnected", "i");
const VENDOR_DOWN = new RegExp(String.raw`internal server error|bad gateway|service unavailable|gateway time-?out`
  + String.raw`|server_error|\bapi_error\b|\b50[0-4]\b`, "i");
/**
 * Lỗi không do bản CLI đang chạy: đăng nhập, hạn mức, gói, hãng từ chối nội dung, mạng, sự cố phía hãng. Bộ cập nhật
 * CLI không được tính các lỗi này cho bản mới (cliupdate.ts): bản cũ cũng gặp y như vậy.
 */
export const notCliFault = (message: string) =>
  classify(message) !== "other" || NETWORK.test(message) || VENDOR_DOWN.test(message);

/** Lỗi thường gặp của CLI (tiếng Anh, thuật ngữ) → câu ngắn kèm việc người dùng làm được; không nhận ra thì null (chữ gốc vẫn nằm ở detail). */
export function friendlyError(message: string, name: string): string | null {
  if (refused(message)) {
    return `${name} từ chối yêu cầu này theo chính sách nội dung của hãng. Tài khoản vẫn kết nối bình thường. `
      + "Hãy chọn model khác hoặc viết lại yêu cầu.";
  }
  if (/prompt is too long|context[ _-]?length|maximum context|too many tokens|input is too long|exceeds? [^\n]{0,40}context/i.test(message)) return "Đoạn chat đã quá dài với model này. Hãy nén đoạn chat, mở đoạn chat mới hoặc chọn model có ngữ cảnh lớn hơn.";
  if (needsNewerCli(message)) {
    return `Model này cần bản CLI ${name} mới hơn bản đang cài. Synchro sẽ tự cập nhật CLI, trong lúc chờ `
      + "hãy chọn model khác.";
  }
  if (/(unknown|invalid|unsupported) model|model[^\n]{0,40}(not found|not available|not supported|does not exist)|not_found_error/i.test(message)) return `Gói ${name} hiện không có model này. Hãy chọn model khác.`;
  if (NETWORK.test(message)) return `Mất kết nối tới ${name}. Hãy thử lại sau ít phút.`;
  if (VENDOR_DOWN.test(message))
    return `${name} đang gặp sự cố phía hãng. Hãy thử lại sau ít phút hoặc chọn model khác.`;
  if (/E2BIG|argument list too long/i.test(message)) return "Tin nhắn quá dài để gửi cho model này. Hãy rút gọn hoặc mở đoạn chat mới.";
  return null;
}

// Che khóa và token trước khi ghi log hoặc gửi đoạn đầu ra của CLI về trình duyệt.
const SECRET = [
  /sk-ant-[A-Za-z0-9_-]{8,}/g,          // khóa API và token OAuth của Anthropic (sk-ant-api…, sk-ant-oat…)
  /\bsk-(proj-)?[A-Za-z0-9_-]{20,}/g,    // khóa OpenAI
  /\bAIza[0-9A-Za-z_-]{20,}/g,          // khóa Google
  /\bxai-[A-Za-z0-9_-]{20,}/g,          // khóa xAI (Grok)
  /\bya29\.[0-9A-Za-z_-]{20,}/g,        // token OAuth của Google
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, // JWT
  /(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi,
  /((?:CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_API_KEY|OPENAI_API_KEY|GEMINI_API_KEY|XAI_API_KEY|DEEPSEEK_API_KEY)\s*[=:]\s*)\S+/g,
];
export function redact(s: string): string {
  let out = s;
  for (const re of SECRET) out = out.replace(re, (m, p1) => (typeof p1 === "string" && m.startsWith(p1) ? `${p1}[đã che]` : "[đã che]"));
  return out;
}
