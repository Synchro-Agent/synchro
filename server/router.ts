// Chế độ "Tự động": Synchro tự chọn model (qua cả Claude, ChatGPT, Gemini, Grok, DeepSeek — gói subscription lẫn khóa API) và mức nỗ lực
// theo từng việc. Nguyên tắc: đủ chất lượng cho việc đó với chi phí và thời gian thấp nhất —
//  1) tách chỉ thị (điều người dùng nhờ) khỏi nội dung đi kèm (đoạn dán vào, câu trong ngoặc kép, code, tệp đính kèm):
//     chỉ thị quyết định loại việc, nội dung chỉ tính độ dài cho những việc phải đọc hết;
//  2) nhận dạng loại việc (trò chuyện, hỏi đáp, học ngôn ngữ, dịch, tóm tắt, viết, code, gỡ lỗi, suy luận, phân tích,
//     tạo sản phẩm, đọc ảnh, tài liệu dài, số liệu) bằng từ điển Việt + Anh, so khớp trên chữ CÒN DẤU
//     (bỏ dấu thì "bằng" thành "bảng", "toàn" thành "toán", "thử" thành "thư");
//  3) độ khó = điểm gốc của loại việc + điều chỉnh (đòi chi tiết, đòi ngắn gọn, lĩnh vực chuyên sâu, nhiều yêu cầu,
//     nội dung dài, tệp / ảnh, chê câu trả lời trước), có trần theo loại việc: câu hỏi ngôn ngữ, dịch, hỏi đáp
//     không bao giờ cần model mạnh nhất hay nỗ lực "cao hơn";
//  4) mỗi model có điểm chất lượng theo loại việc = hạng của model (nhanh / cân bằng / mạnh / mạnh nhất) + thế mạnh của hãng;
//     chọn model rẻ, nhanh nhất vẫn đạt mức chất lượng cần (không model nào đạt thì lấy model tốt nhất);
//     gói subscription đã trả tiền nên được ưu tiên hơn khóa API cùng mức;
//  5) người dùng chê câu trả lời trước ("sai rồi", "làm lại") thì nâng độ khó và đổi sang model khác;
//     câu nối tiếp ngắn ("giải thích thêm", "tiếp đi") và câu xác nhận ("ok làm đi") giữ loại việc và model của yêu cầu trước;
//  6) gõ không dấu ("lam trang web") được so khớp lượt hai trên từ điển các cụm không thể nhầm; tạo media, thao tác trên web, connector là việc
//     nhiều bước ("act"); câu hỏi sức khỏe, pháp lý, tài chính không dùng mức thấp nhất; việc nhẹ ưu tiên model hiện chữ dần.

import "server-only";
import {
  codeOnly, isFrontier, orchestratorOnly, supersededSet, tierOf as ruleTier, type Tier,
} from "../shared/modelrules";

export const AUTO = "auto";
export type { Tier };
import { vendorOf, type Vendor } from "../shared/vendor";
export { vendorOf, type Vendor };
// "lookup" (tra cứu): câu cần dữ liệu mới trên web (tỷ giá, giá, tin tức, phiên bản mới nhất…) — cần model hạng vừa trở lên có công cụ web, không model rẻ nhất.
export type Task = "chat" | "qa" | "lookup" | "language" | "translate" | "summarize" | "write" | "code" | "debug" | "reason" | "analyze" | "build" | "act" | "vision" | "longdoc" | "data";
export type AutoEffort = "low" | "medium" | "high" | "extra" | "max";

// Hạng theo chữ chỉ hạng trong mã model của mọi hãng (luật chung ở shared/modelrules.ts, so theo từng chữ và theo số phiên bản: model hãng ra sau này
// tự có hạng, "gemini-5" không còn bị coi là "mini", Grok 10 vẫn là hạng mạnh). Không khớp thì coi là "balanced"; "mạnh nhất" là dòng đầu bảng.
// Model mã nguồn mở chạy qua gói (GPT-OSS, Llama, Qwen, Mistral…): hạng nhanh, không mang thế mạnh của hãng lớn — "gpt-oss" từng bị coi là
// GPT của OpenAI, được cộng điểm việc số liệu và được chọn làm bảng tính (rồi treo).
export const tierOf = (key: string): Tier => ruleTier(key);
const BASE: Record<Tier | "frontier", number> = { fast: 6, balanced: 7.5, strong: 9, frontier: 9.5 };
const COST: Record<Tier | "frontier", number> = { fast: 1, balanced: 3, strong: 8, frontier: 12 };
// Thế mạnh của từng hãng theo loại việc (cộng vào điểm chất lượng của model).
const EDGE: Record<Vendor, Partial<Record<Task, number>>> = {
  anthropic: { code: 0.7, debug: 0.6, build: 0.8, act: 0.4, write: 0.5, analyze: 0.3, reason: 0.2, longdoc: 0.2, summarize: 0.3, language: 0.2 },
  openai: { reason: 0.8, data: 0.6, code: 0.4, debug: 0.4, analyze: 0.4, qa: 0.3, write: 0.2, translate: 0.2, build: 0.2, act: 0.2, language: 0.3, summarize: 0.2 },
  // Đọc ảnh là thế mạnh thật của Gemini: model nhanh của Gemini đủ sức cho câu hỏi về ảnh mức vừa.
  google: { longdoc: 0.9, vision: 1.6, translate: 0.5, qa: 0.3, data: 0.3, reason: 0.3, code: 0.1, language: 0.3, summarize: 0.5 },
  xai: { reason: 0.5, qa: 0.5, analyze: 0.3, code: 0.4, debug: 0.3, data: 0.3, longdoc: 0.3 },
  deepseek: { code: 0.5, debug: 0.4, reason: 0.5, data: 0.4, analyze: 0.2, longdoc: 0.3 },
  other: {},
};
export type Profile = { key: string; vendor: Vendor; tier: Tier; frontier: boolean; sub: boolean; cost: number };
export function profileOf(key: string): Profile {
  const tier = tierOf(key), frontier = isFrontier(key), sub = /^sub-/.test(key);
  // Gói subscription đã trả theo tháng: mỗi lượt gần như không tốn thêm, nên rẻ hơn khóa API cùng hạng.
  return { key, vendor: vendorOf(key), tier, frontier, sub, cost: COST[frontier ? "frontier" : tier] * (sub ? 0.25 : 1) };
}
export const quality = (p: Profile, task: Task) => BASE[p.frontier ? "frontier" : p.tier] + (EDGE[p.vendor][task] ?? 0);

// ---- tách chỉ thị và nội dung ----
// Từ trọn vẹn theo Unicode (\b của JavaScript coi chữ có dấu là ký tự ngăn cách nên "dịch vụ" vẫn khớp "dịch").
const W = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${s})(?![\\p{L}\\p{N}])`, "iu");
// Ứng dụng phổ biến mà Composio nối được ngay lúc cần (chưa nối thì model hiện nút kết nối, nên lời nhờ vẫn
// phải tới lượt có công cụ). Danh mục này chỉ dùng cho các luật động từ + tên ứng dụng theo thứ tự chặt bên dưới.
// Ứng dụng người dùng ĐÃ nối (RouteInput.apps, máy chủ truyền vào mỗi lượt) mạnh hơn: nêu tên là thắng mọi nhãn
// chủ đề (connectorAsk).
const APP_CATALOG = [
  "gmail|outlook|calendar|google calendar|stripe|notion|slack|jira|linear|asana|trello|hubspot|salesforce|shopify",
  "zalo|fanpage|google drive|drive|google sheets?|google docs?|google slides?|tài liệu google|bảng tính google",
  "onedrive|sharepoint|dropbox|github|gitlab|airtable|figma|canva|miro|clickup|monday|higgsfield|youtube|vercel",
  "supabase|sentry|telegram|discord",
].join("|");
// Một động từ thao tác + tên một ứng dụng: việc dùng công cụ (act), ưu tiên hơn nhãn chủ đề ("Tạo Google Docs
// báo cáo" là act, không phải "viết"; "Send a Slack message" là act, không phải hỏi đáp). Không gồm "làm" (hay
// lẫn "làm sao / làm gì"): các câu đó đã có luật act riêng.
const ACTION_VERB = [
  "tạo|tao|sửa|sua|chỉnh sửa|gửi|gui|xóa|xoá|xoa|thêm|them|cập nhật|cap nhat|đổi|doi|lưu|luu|soạn|soan|đăng",
  "dang|chia sẻ|share|tải|tai|create|edit|update|send|delete|remove|add|save|draft|post|upload|download|move",
  "rename|make|generate",
].join("|");
// Thao tác connector thật sự: động từ thao tác RỒI tới tên ứng dụng ngay sau (tên ứng dụng là TÂN NGỮ của động từ, cách tối đa ~30 ký tự,
// không qua dấu kết câu) — "Tạo Google Docs…", "Send a Slack message", "gửi báo cáo qua Gmail". KHÔNG tính khi hai thứ chỉ cùng xuất hiện
// đâu đó ("So sánh Notion và Trello rồi tạo kế hoạch": connector đứng TRƯỚC động từ, tân ngữ của "tạo" là "kế hoạch" — không phải thao tác).
// Ranh giới từ như W() để "drive" không khớp "driver".
const B = "(?<![\\p{L}\\p{N}])", E = "(?![\\p{L}\\p{N}])", NEAR = "(?:(?![.?!\\n]).){0,30}?";
const ACT_ON_APP_RE = new RegExp(`${B}(?:${ACTION_VERB})${E}${NEAR}${B}(?:${APP_CATALOG})${E}`, "iu");
// Thứ tự ngược, tên ứng dụng nói TRƯỚC: "Trên Notion, tạo trang mới…", "In Notion, create a page…", "Google Sheets thêm một dòng…", "Notion: tạo trang…".
// Chặt hơn chiều xuôi: tên ứng dụng phải mở đầu câu hoặc đứng sau giới từ chỉ nơi chốn; tới động từ tối đa 20 ký tự, không qua dấu kết câu hay từ
// nối ("rồi / và / hoặc / với / then / and / or / vs") — để "So sánh Notion và Trello rồi đánh giá nên tạo kế hoạch ở đâu" vẫn là phân tích.
const APP_FIRST_RE = new RegExp(`(?:^\\s*|${B}(?:trên|trong|ở|tại|vào|in|on|inside|within|at)\\s+)`
  + `(?:${APP_CATALOG})${E}`
  + `(?:(?![.?!\\n]|${B}(?:rồi|và|hoặc|với|then|and|or|vs)${E}).){0,20}?${B}(?:${ACTION_VERB})${E}`, "iu");
// Câu báo sự cố / hỏi cách sửa ("Notion tạo trang mới bị lỗi 403, sửa sao?", "Gmail gửi thư không được"): đó là gỡ lỗi / hỏi đáp, không phải lời nhờ
// thao tác — dù có tên ứng dụng và động từ thao tác.
const BUG_REPORT = new RegExp(`${B}(?:lỗi|loi|bị|không được|ko được|không chạy|error|errors|failed|fails?|failing|crash(?:es|ed)?|exception|forbidden|unauthorized|not found|timeout|time out|sửa sao|tại sao|vì sao|why)${E}`, "iu");
// Lời nhờ VIẾT CODE (động từ viết / tên ngôn ngữ đi với danh từ code): "Viết script Python gửi tin Slack", "Write a Python function to send a Slack
// message", "viết code Node.js tạo trang Notion qua API". Có tên ứng dụng và động từ thao tác nhưng là việc code, không phải nhờ thao tác thật.
const CODE_NOUN = "script|scripts|function|functions|hàm|code|api|sdk|chương trình|program|class|module|đoạn mã|mã nguồn|snippet|bot|webhook|cli|lambda";
const CODE_LANG = "python|node|node\\.js|nodejs|javascript|typescript|js|ts|bash|shell|golang|go|java|php|ruby|rust|kotlin|swift|c#|powershell";
const CODE_REQ = new RegExp([
  `${B}(?:viết|viet|write|lập trình|lap trinh|implement|code)${E}${NEAR}${B}(?:${CODE_NOUN})${E}`,
  `${B}(?:${CODE_LANG})${E}\\s*(?:${CODE_NOUN})${E}`,
  `${B}(?:${CODE_NOUN})${E}\\s+(?:bằng\\s+|in\\s+)?(?:${CODE_LANG})${E}`,
].join("|"), "iu");
// Động từ thao tác, cả đọc: dùng khi câu đã nêu tên connector hay ứng dụng, nên vị trí của động từ trong câu
// không còn quan trọng.
const OP_VERB = `${ACTION_VERB}|mở|open|đọc|read|xem|show|liệt kê|list|lấy|get|fetch|tìm|find|search|kiểm tra|check`;
const OP_ANY = W(OP_VERB);
// "Dùng connector Google Docs: tạo…", "Use the Google Docs connector to create…", "Hãy dùng Google Docs để tạo…":
// tên ứng dụng đứng sau "dùng / qua / via", động từ thao tác nằm cuối câu. Hai luật theo thứ tự ở trên không bắt được.
const USE_APP_RE = new RegExp(`${B}(?:dùng|sử dụng|use|using|qua|via|through)\\s+(?:the\\s+|my\\s+)?`
  + `(?:connector\\s+)?(?:${APP_CATALOG})${E}`, "iu");
// "Mình cần một Google Doc mới", "a new Notion page": xin một thứ mới trong ứng dụng, không có động từ.
const NEW_APP_RE = new RegExp(`${B}new\\s+(?:${APP_CATALOG})${E}|${B}(?:${APP_CATALOG})\\s+mới${E}`, "iu");
// Ứng dụng nói trước động từ, sau "dùng / qua", hay đi với "mới" chỉ là thao tác khi câu không báo sự cố. Chiều
// động từ rồi tới ứng dụng thì luôn là thao tác: "Gửi email cho khách báo lỗi đơn hàng".
const actOnApp = (ins: string) => ACT_ON_APP_RE.test(ins) || (!BUG_REPORT.test(ins)
  && (APP_FIRST_RE.test(ins) || (USE_APP_RE.test(ins) && OP_ANY.test(ins)) || NEW_APP_RE.test(ins)));
// Người dùng nói thẳng tới connector: họ đã chỉ định cách làm, không nhãn chủ đề nào được thắng.
const CONNECTOR_WORD = W("connectors?|composio|mcp");
// Tiếng khác Việt / Anh: từ điển không bắt được động từ, nên tên connector / ứng dụng đi với động từ thao tác
// thường gặp của tiếng Pháp, Tây Ban Nha, Bồ Đào Nha, Ý, Đức, Nhật, Trung, Hàn cũng là thao tác.
const FOREIGN_ACT = new RegExp([
  `${B}(?:crée|créez|créer|cree|ajoute|ajouter|envoie|envoyer|crear|crea|añade|añadir|enviar|criar|crie)${E}`,
  `${B}(?:creare|invia|erstelle|erstellen|lege|anlegen|sende|senden|füge|hinzufügen)${E}`,
  "作成|作って|作る|追加|送信|创建|新建|建立|添加|发送|만들|생성|추가|보내",
].join("|"), "iu");
const NON_LATIN = new RegExp("[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}"
  + "\\p{Script=Cyrillic}\\p{Script=Thai}]", "u");
const CATALOG_RE = W(APP_CATALOG);
// Tên ứng dụng của Google viết bằng chữ khác: "Google ドキュメント", "Google 文档", "Google 문서".
const GOOGLE_APP = new RegExp("google\\s*(?:docs?|sheets?|slides?|drive|ドキュメント|スプレッドシート|スライド|ドライブ"
  + "|文档|表格|幻灯片|문서|스프레드시트)", "i");
const appKey = (s: string) => fold(s).toLowerCase().replace(/\s+/g, " ").trim();
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
type AppsRe = { any: RegExp | null; proper: RegExp | null; near: RegExp | null };
const appsMemo = new Map<string, AppsRe>();
const NOWB = "(?<![\\p{L}\\p{N}])", NOWE = "(?![\\p{L}\\p{N}])";
// Từ đứng ngay trước tên ứng dụng viết thường cho thấy câu đang nói tới ứng dụng đó ("lưu vào memory", "gửi qua
// gmail", "mở notion"). So trên chữ bỏ dấu, viết thường như appKey.
const appNear = () => `(?:qua|via|trong|tren|vao|tu|bang|dung|su dung|use|using|${fold(OP_VERB)})`;
/**
 * Tên ứng dụng người dùng đã nối. Tên nhiều chữ, có số hay viết hoa giữa chữ ("Google Docs", "Kho hàng", "GitHub")
 * khớp ở mọi cách viết, so trên chữ bỏ dấu: "google doc", "googledocs", "kho hang". Tên một chữ thường gặp như từ điển
 * ("Time", "Memory", "Fetch", "Notion") chỉ khớp khi viết hoa như tên riêng, hoặc viết thường ngay sau động từ thao tác
 * hay giới từ chỉ nơi chốn: "how much time I need" không phải lời nhờ dùng connector Time. Tên ngắn hơn 3 ký tự bỏ
 * qua vì khớp nhầm gần như mọi câu.
 */
function appsRe(apps: string[] | undefined): AppsRe | null {
  const names = [...new Set((apps ?? []).filter((n) => appKey(n).length >= 3))].sort();
  if (!names.length) return null;
  const id = names.join("\n");
  const hit = appsMemo.get(id);
  if (hit) return hit;
  // Số nhiều tùy ý ("Google Doc" / "Google Docs"); tên quá ngắn giữ nguyên chữ s cuối để "News" không khớp "new".
  const stem = (k: string) => (k.length > 4 ? k.replace(/s$/, "") : k);
  const plain = (n: string) => /^\p{L}+$/u.test(n.trim()) && !/\p{Lu}/u.test(n.trim().slice(1));
  const alt = (ks: string[]) => ks.map((k) => reEsc(stem(k)).replace(/ /g, "\\s*")).join("|");
  const strong = names.filter((n) => !plain(n)).map(appKey), weak = names.filter(plain).map(appKey);
  const cap = (k: string) => k[0].toUpperCase() + k.slice(1);
  const proper = weak.flatMap((k) => [cap(k), k.toUpperCase()]);
  const re: AppsRe = {
    any: strong.length ? new RegExp(`${NOWB}(?:${alt(strong)})s?${NOWE}`, "iu") : null,
    proper: weak.length ? new RegExp(`${NOWB}(?:${alt(proper)})(?:s|S)?${NOWE}`, "u") : null,
    near: weak.length
      ? new RegExp(`${NOWB}${appNear()}\\s+(?:the\\s+|my\\s+|app\\s+)?(?:${alt(weak)})s?${NOWE}`, "iu")
      : null,
  };
  if (appsMemo.size > 500) appsMemo.clear();
  appsMemo.set(id, re);
  return re;
}
/** Câu (chữ gốc, còn hoa thường) có nêu một ứng dụng người dùng đã nối không. */
const namesApp = (text: string, apps?: string[]) => {
  const re = appsRe(apps);
  if (!re) return false;
  const key = appKey(text);
  return !!re.any?.test(key) || !!re.proper?.test(fold(text)) || !!re.near?.test(key);
};
// Câu hỏi về connector, MCP, Composio ("MCP là gì?", "Composio có miễn phí không?", "Show me what MCP is"): hỏi đáp,
// đi đường nhanh được. Có động từ ghi ("Composio tạo trang Notion được không?") thì vẫn là lời nhờ thao tác.
const DEFINE = W("là gì|là cái gì|nghĩa là gì|là sao|what(?:'s| is| are)|what \\p{L}+ (?:is|are|means?|does)"
  + "|explain|giải thích|miễn phí không|how (?:does|do|to|can)");
const WRITE_VERB = W(ACTION_VERB);
const infoAsk = (ins: string) => !WRITE_VERB.test(ins)
  && (DEFINE.test(ins) || HOWTO.test(ins) || (/\?\s*$/.test(ins) && !OP_ANY.test(ins)));
/** Câu có nêu ứng dụng người dùng đã nối, hay nhờ làm gì đó qua connector, Composio, MCP. */
export const namesConnector = (text: string, apps?: string[]) =>
  namesApp(text, apps) || (CONNECTOR_WORD.test(text) && !infoAsk(text.toLowerCase()));
// Lời nhờ thao tác qua connector: "word" khi câu nói thẳng "connector / Composio", "app" khi nêu ứng dụng người dùng
// đã nối, "foreign" khi câu viết bằng thứ tiếng khác nêu một ứng dụng trong danh mục. Hỏi cách làm, hỏi connector là
// gì, báo sự cố, nhờ viết code thì không. raw: chỉ thị còn nguyên hoa thường, để nhận tên riêng.
function connectorAsk(ins: string, raw: string, apps?: string[]): "word" | "app" | "foreign" | null {
  if (HOWTO.test(ins) || BUG_REPORT.test(ins) || CODE_REQ.test(ins)) return null;
  const verb = OP_ANY.test(ins) || FOREIGN_ACT.test(ins) || /(?:^|\s)(?:dùng|sử dụng|use|using)\s/iu.test(ins);
  if (!verb) return null;
  if (CONNECTOR_WORD.test(ins) && !infoAsk(ins)) return "word";
  if (namesApp(raw, apps)) return "app";
  const foreign = NON_LATIN.test(ins) || !STOPWORD.test(fold(ins));
  return foreign && (CATALOG_RE.test(ins) || GOOGLE_APP.test(ins)) && FOREIGN_ACT.test(ins) ? "foreign" : null;
}
// Câu cần dữ liệu mới trên web → "tra cứu" (lookup): tỷ giá, giá tài sản / món hàng, thời tiết, tin tức, phiên bản mới nhất, hay lời nhờ tìm thẳng trên web.
// Giữ chặt để không kéo "hôm nay mình rảnh" hay "đánh giá phim" vào đây: "giá" phải đi với tài sản / "hôm nay" / "bao nhiêu" (và loại "đánh giá", "giá trị", "báo giá").
// Mốc thời gian là từ trọn vẹn (B…E như W()): "now" không khớp trong "know", "current" không khớp trong "currency".
const FRESH_AT = `${B}(?:hôm nay|bây giờ|hiện tại|hiện nay|bao nhiêu|mấy|mới nhất|today|now|right now|latest|current)${E}`;
const RATE = `${B}(?:tỷ giá|tỉ giá|exchange rate|interest rate|lãi suất)${E}`;
const CURRENCY = `${B}(?:usd|đô|đô la|đô-la|dollar|dollars|euro|eur|yên|yen|jpy|nhân dân tệ|tệ|cny|rmb|bảng anh|gbp|won|krw|baht|bạt|đài tệ|twd|sgd|aud|cad|chf|vnd|vnđ|tiền việt|usdt|bitcoin|btc)${E}`;
// D1.3: "giá", "tỷ giá" là lời tra cứu trực tiếp. "tỷ giá USD", "giá vàng SJC" là hỏi con số hiện thời dù không có mốc thời gian.
// Trần "tỷ giá" (không đồng tiền) hay câu hỏi khái niệm ("tỷ giá là gì", PRICE_CONCEPT) thì không.
const PRICE_ASK = new RegExp([
  `${RATE}(?:(?![.?!\\n]).){0,30}?${FRESH_AT}`, `${FRESH_AT}(?:(?![.?!\\n]).){0,30}?${RATE}`,
  `${B}(?:tỷ giá|tỉ giá|exchange rate)${E}(?:(?![.?!\\n]).){0,20}?${CURRENCY}`, `${CURRENCY}(?:(?![.?!\\n]).){0,12}?${B}(?:exchange rate|rate)${E}`,
  `(?<!(?:đánh|báo|trả|định|ước|tỷ|tỉ) )${B}giá (?:vàng|bạc|đô|đô la|usd|eur|euro|yên|yen|bitcoin|btc|eth|ethereum|xăng|dầu|ga|gas|cổ phiếu|chứng khoán|nhà|đất|iphone|điện thoại)${E}`,
  `${B}(?:giá|tỷ giá|tỉ giá|lãi suất)${E}(?:(?![.?!\\n]).){0,30}?${B}(?:hôm nay|bây giờ|hiện tại|hiện nay|bao nhiêu)${E}`,
].join("|"), "iu");
// Hỏi khái niệm, nguyên nhân hay lời khuyên về giá / tỷ giá: không phải tra một con số.
const PRICE_CONCEPT = W("là gì|khái niệm|định nghĩa|nghĩa là|tại sao|vì sao|ảnh hưởng|tác động|cách tính|công thức|có nên|nên (?:mua|bán|vay|gửi|đầu tư|chọn)|what is an?|what does|meaning|define|definition|why|affect|impact|should i|how (?:is|are|do|does) .{0,30}(?:calculated|determined|work)");
const priceAsk = (ins: string) => PRICE_ASK.test(ins) && !PRICE_CONCEPT.test(ins);
const LOOKUP_WEB = new RegExp([
  "(?:bao nhiêu tiền|giá bao nhiêu|giá cả|stock price|price of|how much (?:is|does|are))",
  "thời tiết(?:(?![.?!\\n]).){0,20}?(?:hôm nay|ngày mai|hiện tại|bây giờ)", "weather (?:today|tomorrow|now|right now)",
  "tin tức(?:(?![.?!\\n]).){0,20}?(?:mới nhất|hôm nay|mới)", "latest news", "breaking news",
  "(?:phiên bản|version)(?:(?![.?!\\n]).){0,20}?mới nhất", "latest version",
  "mới nhất", "newest", "latest",
  "tìm (?:trên |giúp .{0,10} trên )?web", "tra cứu (?:trên )?(?:web|mạng|google|internet)",
  "search (?:the )?(?:web|online|internet)", "look (?:it|this|that) up online", "google (?:giúp|hộ|dùm|giùm)",
  "kết quả(?:(?![.?!\\n]).){0,25}?(?:trận|xổ số|bóng đá|hôm nay)",
].join("|"), "iu");
const count = (re: RegExp, s: string) => s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"))?.length ?? 0;
// Dòng trông như code thật (không phải chỉ nhắc tên ngôn ngữ lập trình) và dấu vết lỗi khi chạy chương trình.
const CODE_LINE = /^\s*(?:def \w+\(|class \w+\s*[:({]|(?:async )?function\b|(?:const|let|var) \w+\s*=|import .+ from |from [\w.]+ import |#include|(?:public|private|protected) |return\b|if\s*\(|for\s*\(|while\s*\(|\}\s*(?:else)?|<\/?[a-z][\w-]*(?:\s[^>]*)?>|select .+ from |insert into |update \w+ set |\$ \w|>>> |console\.\w+\(|print\(|echo |\w+(?:\.\w+)*\([^()]*\);\s*$|.*\)\s*(?:=>\s*)?\{\s*$)/i;
// Tên lỗi không có dấu ":" ("sửa lỗi này: TypeError undefined") chỉ tính khi câu đang nói về lỗi: "TypeError là gì" vẫn là câu hỏi khái niệm.
const TRACE_NAME = /\b[A-Z][a-z]+\w*(?:Error|Exception)\b|Cannot read propert|is not a function|is not defined/;
const TRACE_TALK = /(?<![\p{L}\p{N}])(?:lỗi|loi|sửa|sua|fix|bug|debug|crash)(?![\p{L}\p{N}])/iu;
const TRACE = /Traceback \(most recent call last\)|^\s+at [\w$.<>]+ \(?[^\n]*:\d+:\d+\)?$|^\s*File "[^"]+", line \d+|\b[A-Z]\w*(?:Error|Exception)\b:|npm ERR!|Uncaught \w|Segmentation fault|exit code [1-9]|panicked at/m;
// Phần trước dấu ":" chỉ tới một đoạn nội dung ("Câu này có đúng không: …", "Translate this: …") → phần sau là nội dung.
const POINT = W("câu|đoạn|bài|văn bản|đoạn văn|từ|cụm từ|cụm|email|thư|tin nhắn|nội dung|dịch|sửa|kiểm tra|chữa|check|correct|fix|translate|translation|proofread|rewrite|paraphrase|nghĩa|mean|meaning|phát âm|pronounce|giải thích|explain|phân tích|analy[sz]e|tóm tắt|summari[sz]e|viết lại|this|following|sau|sentence|paragraph|text|phrase|word|passage|essay|đúng|sai|correct|right|wrong");
// Dấu hiệu một câu là lời nhờ (không phải nội dung dán vào).
const ASK_WORDS = W("giúp|hãy|làm ơn|nhờ|cho (?:mình|tôi|em)|please|can you|could you|would you|help|tóm tắt|dịch|sửa|kiểm tra|check|correct|translate|summari[sz]e|explain|giải thích|viết|write|phân tích|analy[sz]e|rewrite|proofread|làm sao|thế nào|how|what|why|là gì");
const ASKING = { test: (x: string) => ASK_WORDS.test(x) || /\?\s*$/.test(x) };
const FILE_NOTE = /Các khối <file> bên dưới[^\n]*|\[File: [^\]\n]*\]|<file\b[\s\S]*?(?:<\/file>|$)/g;

// Phần sau dấu ":" lại chính là lời nhờ tạo sản phẩm ("Kiểm tra giao diện: tạo một trang web…"): phần trước chỉ là nhãn, không phải
// "kiểm tra đoạn sau". Trước đây cả yêu cầu bị coi là nội dung dán vào, Tự động xếp thành hỏi đáp, nỗ lực thấp. Chỉ áp dụng khi nhãn chỉ
// có chữ "kiểm tra / check / test" (bỏ chữ đó đi thì không còn chỉ tới nội dung) và không có "này / sau / this…": "Dịch câu này: Make a
// website…", "Tóm tắt: Tạo một trang web cần ba bước…" thì phần sau vẫn là nội dung.
const MADE = /^\s*(?:(?:hãy|giúp (?:tôi|mình|em)|please|can you)\s+)?(?:tạo|thiết kế|xây dựng|dựng|làm|lập trình|build|create|make|design|develop)(?![\p{L}\p{N}])/iu;
const LABEL_CHECK = new RegExp(W("kiểm tra|kiểm thử|check|test|thử").source, "giu");
const POINTED = W("này|sau|dưới đây|bên dưới|this|these|following|below");
const madeAfter = (head: string, tail: string) =>
  MADE.test(tail) && !POINTED.test(head) && !POINT.test(head.replace(LABEL_CHECK, " ")) && !!SIG.build?.some(([re]) => re.test(tail));

// Câu đóng vai mở đầu brief ("Bạn là giám đốc sáng tạo…", "You are a senior designer…", "Act as…") không phải lời
// nhờ, và đẩy động từ "thiết kế / dựng" xuống câu sau: brief dài từng bị chấm theo câu đóng vai, thành hỏi đáp,
// Haiku nỗ lực thấp. Chỉ bỏ khi câu đóng vai kết bằng dấu chấm, dấu hai chấm hay xuống dòng và sau đó còn lời nhờ
// ("Bạn là ai?" vẫn là trò chuyện; "You are wrong." là lời chê, giữ nguyên).
const ROLE_LEAD = "(?:hãy |giả sử |giả như |từ giờ |từ bây giờ |now |from now on,? )?";
const ROLE_WORD = "bạn là|bạn đang là|em là|cậu là|bạn đóng vai|đóng vai|với vai trò|you are|you're|act as|acting as"
  + "|pretend (?:to be|you are)|imagine you(?:'re| are)";
const ROLE_PLAY = new RegExp(
  `^\\s*(?:${ROLE_LEAD}(?:${ROLE_WORD})(?![\\p{L}\\p{N}])[^.!?\\n]{3,300}(?:[.!:]|\\n)\\s*)+`, "iu");
const stripRole = (s: string) => {
  const m = ROLE_PLAY.exec(s);
  if (!m || RETRY.test(m[0]) || !s.slice(m[0].length).trim()) return s;
  return s.slice(m[0].length);
};
// Nhóm từ của sản phẩm thiết kế: có một từ này cùng phần yêu cầu dài hơn 400 ký tự thì luôn là tạo sản phẩm
// (designAsk). "xây dựng" không tính ("xây dựng kế hoạch" là lập kế hoạch).
const DESIGN_KW = W([
  "thiết kế|(?<!xây )dựng|dàn trang|poster|landing ?page|dashboard|brand ?sheet|logo|bộ nhận diện",
  "nhận diện thương hiệu|infographic|slides?|bộ slide|bài thuyết trình|báo cáo pdf|ảnh quảng cáo",
  "ảnh(?: \\p{L}+){0,3} (?:sản phẩm|quảng cáo)|brochure|tờ rơi|flyer|banner|pitch deck|design|layout",
  "brand identity|product (?:photo|shot)|ad creative",
].join("|"));
// Khối chữ mở đầu bằng lời nhờ dựng một sản phẩm thiết kế là brief: các câu sau là yêu cầu, không phải nội dung
// dán vào.
const BRIEF_LEAD = new RegExp(`^\\s*(?:(?:hãy|giúp (?:tôi|mình|em)|please|can you|could you)\\s+)?`
  + `(?:thiết kế|dựng|dàn trang|tạo|làm|vẽ|design|build|create|make|lay ?out|draw)(?![\\p{L}\\p{N}])`, "iu");
const isBrief = (p: string) => BRIEF_LEAD.test(p) && DESIGN_KW.test(p.split(/(?<=[.?!])\s+|\n/)[0] ?? "");

export type Ask = { ins: string; content: number; code: boolean; trace: boolean; quotes: number };
/** Tách chữ người dùng gõ thành chỉ thị (để đoán loại việc) và nội dung đi kèm (chỉ tính độ dài). */
export function splitAsk(text: string): Ask {
  let s = stripRole(text.normalize("NFC")), content = 0, quotes = 0;
  const trace = TRACE.test(s) || (TRACE_NAME.test(s) && TRACE_TALK.test(s));
  const keep = (m: string) => { content += m.length; return " ‹…› "; };
  // Khối tệp đính kèm (nếu nơi gọi gửi cả nội dung tệp vào đây) và khối code.
  s = s.replace(FILE_NOTE, keep);
  let code = /```/.test(s) || s.split("\n").filter((l) => CODE_LINE.test(l)).length >= 2;
  s = s.replace(/```[\s\S]*?(?:```|$)/g, keep);
  // Đoạn trong ngoặc kép: là thứ được hỏi tới, không phải lời nhờ (dấu ' trong từ như don't, I'm vẫn nằm trong ngoặc).
  s = s.replace(/“[^”\n]{1,3000}”|"[^"\n]{1,3000}"|«[^»\n]{1,3000}»/g, (m) => { quotes++; return keep(m); });
  s = s.replace(/(^|[\s(:,;])'((?:[^'\n]|'(?=\p{L}))+)'(?=$|[\s.,;:!?)])/gu, (_m, a: string, b: string) => { quotes++; content += b.length + 2; return `${a} ‹…› `; });
  // Phần sau dấu ":" khi phần trước chỉ tới nội dung.
  const c = s.indexOf(":");
  if (c > 0 && c < 220 && !/^\s*\/\//.test(s.slice(c + 1)) && POINT.test(s.slice(0, c)) && s.slice(c + 1).trim().length > 0 && !madeAfter(s.slice(0, c), s.slice(c + 1))) {
    content += s.length - c - 1;
    s = s.slice(0, c);
  }
  // Nhiều đoạn văn: đoạn dài (> 400 ký tự) là nội dung dán vào, đoạn ngắn là lời nhờ.
  const paras = s.split(/\n\s*\n/);
  const pasted = (p: string) => p.length > 400 && !isBrief(p);
  if (paras.length > 1 && paras.some(pasted) && paras.some((p) => p.trim() && !pasted(p))) {
    content += paras.filter(pasted).join("").length;
    s = paras.filter((p) => !pasted(p)).join("\n\n");
  } else if (paras.length === 1 && s.length > 700 && !/^\s*(?:[-*•]|\d+[.)])\s/m.test(s) && !isBrief(s)) {
    // Một khối chữ dài liền: lời nhờ thường ở câu đầu hoặc câu cuối, phần giữa là nội dung dán vào.
    const sents = s.split(/(?<=[.?!])\s+|\n+/).filter((x) => x.trim());
    if (sents.length > 2) {
      const head = sents[0], tail = sents[sents.length - 1];
      // Không câu nào là lời nhờ: cả khối là nội dung dán vào, chưa nói cần làm gì.
      const asks = [head, tail].filter((x) => ASKING.test(x));
      content += s.length - asks.join("").length;
      s = asks.join("\n");
    }
  }
  if (trace) code = true;
  return { ins: s.replace(/\s+/g, " ").trim(), content, code, trace, quotes };
}

// ---- nhận dạng loại việc ----
type Sig = [RegExp, number];
const SIG: Partial<Record<Task, Sig[]>> = {
  chat: [[W("xin chào|chào(?: bạn| em| anh| chị| synchro| buổi sáng)?|hi|hello|hey|alo|cảm ơn|cám ơn|thanks?|thank you|ok|oke|okay|vâng|dạ|ừ|ừm|uh|yes|no|tạm biệt|bye|good (?:morning|night|evening)|chúc ngủ ngon|bạn khỏe không|how are you|bạn là ai|who are you|haha|hihi|hehe|tuyệt|great|nice|hay (?:quá|lắm)|tốt (?:quá|lắm)|giỏi (?:quá|lắm)|đẹp (?:quá|lắm)"), 3]],
  language: [
    [W("ngữ pháp|grammar|grammatical|từ vựng|vocabulary|vocab|phát âm|pronounce|pronunciation|phrasal verbs?|idioms?|thành ngữ|tục ngữ|collocations?|synonyms?|antonyms?|từ đồng nghĩa|từ trái nghĩa|chính tả|spelling|giới từ|prepositions?|mạo từ|câu bị động|passive voice|câu điều kiện|conditional sentences?|mệnh đề quan hệ|relative clauses?|câu tường thuật|reported speech|so sánh (?:hơn|nhất)|comparatives?|superlatives?|ielts|toeic|toefl|vstep|cambridge|speaking|listening|writing task|reading passage|proofread"), 4],
    [W("thì (?:hiện tại|quá khứ|tương lai)(?: \\p{L}+)*|(?:present|past|future)(?: perfect| continuous| simple| progressive)+(?: tense)?|tenses?"), 3],
    [W("nghĩa (?:là gì|của (?:từ|cụm|câu)|tiếng việt|là sao)|có nghĩa (?:là )?gì|meaning(?: of)?|what does .{1,60} mean|what is the meaning|định nghĩa (?:của )?từ"), 3],
    [W("how (?:do|to|would|should|can) (?:you |i |we )?(?:say|pronounce|spell)|nói (?:thế|như thế|như) nào|nói sao|nói làm sao|đọc (?:thế|như thế|như) nào|phát âm (?:thế|như) nào|cách (?:dùng|sử dụng|nói|đọc|phát âm) (?:từ|cụm|câu)"), 3],
    [W("(?:câu|đoạn|cụm từ|từ|cách viết) (?:này|đó|trên|sau|dưới)(?: viết)? (?:có )?(?:đúng|sai|chuẩn|tự nhiên|ổn)|(?:is|are) (?:this|it|that|these|the following) (?:sentences? |phrases? |words? |grammar )?(?:correct|right|wrong|incorrect|grammatical|natural)|correct (?:my|this|the|these) (?:sentences?|grammar|english|writing|essay|paragraph)|check (?:my |this |the )?(?:grammar|english|sentences?|spelling|essay|writing)|sửa (?:câu|lỗi ngữ pháp|lỗi chính tả|ngữ pháp|bài viết tiếng)"), 4],
    [W("tiếng (?:anh|việt|nhật|hàn|trung|pháp|đức|nga|tây ban nha)|in english|in vietnamese|english|bản ngữ|native speakers?"), 2],
    [W("đặt câu|make (?:a|some) sentences?|example sentences?|ví dụ (?:câu|về cách dùng)|word (?:formation|family)|từ loại|part of speech|danh từ|động từ|tính từ|trạng từ|nouns?|verbs?|adjectives?|adverbs?"), 2],
    [W("phân biệt|khác nhau|difference between|differences between|vs\\.?|versus"), 1],
  ],
  translate: [
    // "chiến dịch", "miễn dịch", "mậu dịch", "đại dịch", "dung dịch" không phải việc dịch: "Đề xuất chiến dịch quảng cáo" từng thành dịch, nỗ lực thấp, không công cụ.
    [/(?<![\p{L}\p{N}])(?<!giao |di |biên |chiến |miễn |mậu |đại |ôn |bệnh |dung |thông |phòng |chống )dịch(?! vụ| bệnh| tễ| chuyển| giả| cúm| covid| truyền| vị| não| tiêu)(?![\p{L}\p{N}])/iu, 5],
    [W("translate|translation|phiên dịch|dịch thuật"), 5],
    [W("(?:sang|ra|qua) tiếng \\p{L}+|into (?:english|vietnamese|japanese|korean|chinese|french|german|spanish)"), 3],
  ],
  summarize: [[W("tóm tắt|tóm lược|tổng hợp (?:lại|nội dung|ý chính)|ý chính|summari[sz]e|summary|tl;?dr|key points|main points|rút gọn"), 4]],
  code: [
    [W("python|javascript|typescript|java|c\\+\\+|c#|golang|php|ruby|kotlin|swiftui|sql|mysql|postgres(?:ql)?|mongodb|sqlite|html|css|tailwind|react(?:\\.?js| native| hooks?| components?)|vue(?:\\.?js)?|angular(?:js)?|next\\.?js|nextjs|node\\.?js|nodejs|express\\.?js|django|flask|fastapi|spring boot|laravel|flutter|regex|regexp|bash|powershell|shell script|docker|kubernetes|k8s|git|github|api|rest api|graphql|json|yaml|npm|pip|webpack|vite|lập trình|programming|code|coding|source code|mã nguồn|thuật toán|algorithm|đệ quy|recursion|backend|frontend|database|cơ sở dữ liệu|deploy|compile|terminal|command line|devops|unit test|refactor"), 3],
    [W("class|method|object|function|hàm(?! số)|biến(?! mất| thành| đổi| động| cố| dạng)|variable|vòng lặp|loop|mảng|array|framework|thư viện|library|server|script|query|truy vấn|react|swift|rust|endpoint|bug"), 1],
  ],
  debug: [[W("lỗi|bug|bugs|error|errors|exception|traceback|stack ?trace|crash|crashes|không chạy|không hoạt động|bị treo|fix|sửa lỗi|debug|undefined|null|nan|segfault|failed|failing|doesn'?t work|not working|broken|hỏng|warning"), 3]],
  build: [
    [W("(?:thiết kế|làm(?! (?:thế|sao|gì|như|cách|ơn|việc|quen|bài tập|bài kiểm tra))|tạo|xây dựng|dựng|viết|code|lập trình|phát triển|build|create|make|design|develop|set up|clone)(?:(?![.?!\\n]).){0,40}?(?:trang web|website|web ?app|webapp|landing(?: page)?|ứng dụng|app|application|dashboard|game|trò chơi|slides?|bài (?:thuyết trình|trình bày)|presentation|pitch deck|deck|powerpoint|pptx?|infographic|logo|banner|poster|công cụ|tool|extension|tiện ích|bot|chatbot|hệ thống|system|phần mềm|software|portfolio|blog|cửa hàng online|online store|e-?commerce|plugin|template|giao diện|ui|mockup|prototype)"), 5],
    // "web" trần chỉ tính khi đứng ngay sau động từ làm ("làm web bán hàng"); "vẽ logo" là việc thiết kế, không phải câu hỏi.
    [W("(?:làm|tạo|dựng|xây)(?: (?:giúp|hộ|cho|mình|tôi|em|một|cái|1))* web|vẽ(?:(?![.?!\\n]).){0,30}?(?:logo|banner|poster|infographic)|draw(?:(?![.?!\\n]).){0,30}?(?:logo|banner|poster|infographic)"), 5],
    [W("landing page|pitch deck|website|web app|portfolio|dashboard"), 2],
  ],
  // Việc nhiều bước bằng công cụ: tạo ảnh, video, âm thanh; thao tác trên web và connector (đăng bài, gửi thư, tạo lịch, đặt chỗ).
  act: [
    [W("(?:làm(?! (?:thế|sao|gì|như|cách|ơn|việc|quen|bài tập|bài kiểm tra))|tạo|dựng|quay|sản xuất|render|xuất(?! hiện| bản| khẩu| sắc)|ghép|cắt|vẽ|generate|create|make|edit|draw)(?:(?![.?!\\n]).){0,30}?(?:video|clip|phim|ảnh(?! hưởng)|hình ảnh|hình minh họa|hình minh hoạ|hình(?! (?:học|thức|như|không gian))|image|picture|photo|illustration|nhạc|bài hát|audio|giọng đọc|podcast|voiceover)"), 5],
    [W("đăng (?:bài|lên|status|ảnh|video|tin)|post (?:to|on)|publish|gửi (?:email|mail|thư|tin nhắn|hóa đơn|hoá đơn|báo giá)|send (?:an? |the )?(?:email|message|invoice)|tạo (?:sự kiện|lịch|cuộc họp|cuộc hẹn|hóa đơn|hoá đơn|đơn hàng|ticket|task)|đặt (?:lịch|vé|phòng|bàn|hẹn)|lên lịch|create (?:an? )?(?:event|invoice|ticket|meeting)|schedule (?:a|an)|book (?:a|an)|mở trang|vào trang|truy cập (?:trang|web)|open (?:the )?(?:website|page|site)|điền (?:form|biểu mẫu)|fill (?:in|out) (?:the |this )?form|crawl|scrape|cào dữ liệu|tải (?:về|xuống)"), 5],
    // Đọc / xem dữ liệu ở connector và sản phẩm người dùng đã nối: cần công cụ, không phải câu hỏi nhỏ.
    [W(`(?:đọc|xem|kiểm tra|check|lấy|tìm|liệt kê|tổng hợp|read|show|get|list|fetch|open)(?:(?![.?!\\n]).){0,40}?`
      + `(?:mail|e-?mail|hộp thư|inbox|lịch(?! sử| trình)|${APP_CATALOG})`), 5],
    // Tạo, sửa, xóa trong ứng dụng đã nối: cần tìm công cụ rồi gọi đúng tham số, không phải câu hỏi nhỏ. Cùng danh sách hãng với luật đọc ở trên.
    [W(`(?:tạo|thêm|sửa|cập nhật|đổi|xóa|xoá|lưu|ghi|create|add|update|edit|delete|remove|archive|save)`
      + `(?:(?![.?!\\n]).){0,40}?(?:trong|trên|vào|ở|lên|in|on|to|into|at) (?:${APP_CATALOG})`), 5],
    [W("(?:tạo|thêm|sửa|cập nhật|xóa|xoá|create|add|update|edit|delete|remove|archive)(?:(?![.?!\\n]).){0,20}?(?:notion|jira|asana|trello|hubspot|salesforce|shopify|airtable|google sheets?)"), 5],
    [W("(?:tạo|mở|gộp|merge|create|open)(?:(?![.?!\\n]).){0,20}?(?:pull request|merge request|pr|issue)"), 5],
    // Đổi định dạng, tải về, tạo tệp văn phòng: phải chạy công cụ mới ra tệp.
    [W("(?:chuyển|đổi|convert|export|xuất)(?:(?![.?!\\n]).){0,40}?(?:sang|thành|ra|to|as|into) (?:pdf|word|docx?|excel|xlsx?|pptx?|powerpoint|csv|png|jpe?g|mp3|mp4)"), 5],
    [W("tải(?:(?![.?!\\n]).){1,40}?(?:về|xuống)|download (?:this|the|a|my|file|video)"), 5],
    // Nhờ tìm hoặc mở trang ngoài ("tìm giúp mình khách sạn…", "mở youtube tìm nhạc"): phải có công cụ mới làm được.
    [W("^(?:(?:hãy|giúp|giùm|hộ|cho|mình|tôi|em|làm ơn|please|can you|could you)[\\s,]+)*(?:tìm|tra cứu|search|look up|find)(?: (?:giúp|hộ|giùm|cho|mình|tôi|em|me|for me))+|(?:mở|vào|open) (?:youtube|google|facebook|tiktok|shopee|lazada|maps|google maps)"), 5],
    [W("(?:tạo|lập|làm(?! (?:thế|sao|gì|như|cách|ơn|việc|quen|bài tập|bài kiểm tra))|soạn|xuất|dựng|create|make|generate|prepare)(?:(?![.?!\\n]).){0,30}?(?:(?:file|tệp) \\p{L}+|bảng (?:lương|chấm công|báo giá|kê|tính|theo dõi|dự toán)|báo giá|dự toán|sổ (?:theo dõi|thu chi|quỹ)|tracker|excel|xlsx|docx|word document|spreadsheet|pdf)"), 5],
  ],
  write: [
    [W("viết|soạn|biên tập|viết lại|diễn đạt lại|paraphrase|rewrite|write|draft|compose|email|e-mail|thư (?:xin|mời|cảm ơn|cám ơn|gửi|tay|tình|ngỏ|giới thiệu|chúc|xin lỗi)|bức thư|lá thư|letter|bài (?:đăng|viết|luận|văn|báo|blog|phát biểu|diễn văn|thơ)|caption|status|tweet|thơ|bài thơ|poem|truyện|story|kịch bản|lời (?:bài hát|chúc|mời|cảm ơn|tựa)|slogan|cv|resume|cover letter|đơn (?:xin|đề nghị)|essay|article|blog post|tiểu luận|luận văn|báo cáo|report|thesis|speech|bài phát biểu"), 3],
  ],
  reason: [
    [W("chứng minh|prove|proof|giải (?:bài toán|phương trình|hệ phương trình|bất phương trình|hệ|bài tập toán|toán)|đạo hàm|tích phân|nguyên hàm|phương trình|bất phương trình|hệ phương trình|xác suất|tổ hợp|chỉnh hợp|hoán vị|hình học|hình không gian|lượng giác|logarit|ma trận|số phức|cấp số|dãy số|hàm số|derivative|integral|equation|inequality|probability|combinatorics|geometry|trigonometry|matrix|theorem|lemma|calculus|algebra|đại số|giải tích|(?<!(?:kế|thanh|dự|quyết|hạch|kiểm|tất) )toán(?: học)?|math|maths|mathematics|câu đố logic|logic puzzle|puzzle|riddle|bài toán"), 4],
    [W("tính (?:toán|giúp|nhanh|giá trị|tổng|trung bình|lãi|phần trăm|diện tích|chu vi|thể tích|xác suất)|calculate|compute|solve|bao nhiêu phần trăm|giới hạn của|lim|logic|vector|véc ?tơ"), 2],
  ],
  analyze: [
    [W("phân tích|so sánh(?! hơn| nhất)|đánh giá|ưu (?:và )?nhược điểm|ưu điểm|nhược điểm|điểm mạnh|điểm yếu|swot|pros and cons|compare|comparison|analy[sz]e|analysis|evaluate|evaluation|assess|assessment|critique|review|chiến lược|strategy|strategic|kế hoạch kinh doanh|business plan|mô hình kinh doanh|business model|nghiên cứu|research|kiến trúc|architecture|tối ưu(?: hóa| hoá)?|optimi[sz]e|optimization|root cause|nguyên nhân (?:sâu xa|gốc)"), 3],
    [W("giải pháp|đề xuất|recommend|tư vấn|nên chọn|should i (?:choose|pick|use|buy)|lựa chọn nào|which (?:one|is better)|tốt hơn|better"), 2],
  ],
  data: [
    [W("excel|google sheets?|spreadsheet|bảng tính|csv|xlsx|pivot|vlookup|xlookup|công thức (?:excel|sheets)|số liệu|dữ liệu|data|dataset|biểu đồ|chart|graph|thống kê|statistics|statistical|hồi quy|regression|tương quan|correlation|phân phối|distribution|độ lệch chuẩn|standard deviation"), 3],
    [W("bảng|table"), 1],
  ],
};
// Ưu tiên khi hai loại việc cùng điểm: việc cụ thể hơn đứng trước.
const ORDER: Task[] = ["build", "act", "debug", "code", "translate", "summarize", "language", "reason", "data", "analyze", "write", "chat", "qa"];
// Biểu thức toán (không tính "/" và "-" vì hay là ngày tháng, khoảng số: 28/10, 2020-2021).
const MATH = /\d\s*[+*×÷^=<>≤≥]\s*\(?-?\d|√|∫|∑|π|\bx\s*\^\s*\d|\b[xy]\s*[=+]\s*\d/;
// Chứng minh cần nghĩ kỹ (nỗ lực cao) nhưng bài quen thuộc thì model vừa đã đủ; bài thi chọn lọc mới cần model mạnh.
const PROOF = W("chứng minh|prove|proof");
const HARD_MATH = W("olympic|olympiad|hsg|học sinh giỏi|vận dụng cao|nâng cao|chuyên toán|imo|putnam|khó");
const CONCEPT_Q = W("là gì|what is|what are|what's|giải thích|explain|khác nhau|difference|dùng để làm gì|used for|tại sao|why");
const LONG_WRITE = W("bài luận|essay|tiểu luận|luận văn|thesis|báo cáo|report|bài báo|article|sách|book|chương|chapter|kịch bản|screenplay|whitepaper|research paper");
const DOMAIN = W("luật|pháp luật|pháp lý|hợp đồng|điều khoản|thuế|kế toán|kiểm toán|tài chính|đầu tư|chứng khoán|bảo hiểm|y khoa|y tế|bệnh|triệu chứng|thuốc|chẩn đoán|điều trị|legal|law|lawsuit|contract|tax|accounting|audit|finance|financial|investment|stocks?|insurance|medical|medicine|symptoms?|diagnos\\p{L}*|treatment|clinical|dược|vật lý|physics|hóa học|hoá học|chemistry");
const DEPTH = W("chi tiết|cặn kẽ|kỹ càng|kỹ lưỡng|kĩ càng|kĩ lưỡng|thật kỹ|thật kĩ|giải thích kỹ|phân tích kỹ|kỹ hơn|chuyên sâu|đầy đủ|toàn diện|từng bước|step[- ]by[- ]step|in detail|detailed|thorough(?:ly)?|in[- ]depth|deep dive|comprehensive|think (?:hard|carefully|deeply)|suy nghĩ kỹ");
const BRIEF = W("ngắn gọn|ngắn thôi|nhanh thôi|trả lời nhanh|nhanh gọn|một câu|1 câu|vài dòng|briefly|brief|short answer|in short|in one (?:sentence|line|word)|quick(?:ly)?|đơn giản thôi|eli5");
// Người dùng chê câu trả lời trước → nâng độ khó, đổi model. Chỉ tính khi lời chê là chính câu nói (không phải chữ "wrong" trong câu hỏi).
const RETRY = /^\s*(?:(?:không|ko|no)[,.!]?\s*)?(?:sai rồi|sai bét|sai|chưa đúng|không đúng|không phải|làm lại|viết lại đi|thử lại|chưa ổn|tệ quá|kém quá|chưa hay|chưa được|vẫn sai|vẫn lỗi|vẫn chưa|vẫn không|that'?s (?:wrong|not right|incorrect)|you'?re wrong|wrong answer|incorrect|try again|redo|do it again|not right|still (?:wrong|broken|not working|failing)|nope)(?![\p{L}\p{N}])|(?:bạn|câu trả lời|cái này|nó|your answer|the answer) (?:\p{L}+ )?(?:sai|chưa đúng|không đúng|is wrong|was wrong)(?![\p{L}\p{N}])/iu;
// Lời chê nằm giữa câu ngắn sau một việc lớn ("nút bấm không chạy", "trang bị trắng", "trông rẻ tiền lắm"): RETRY chỉ bắt ở đầu câu nên việc sửa từng rơi về model yếu nhất.
const COMPLAINT = W("lỗi rồi|bị lỗi|fix đi|fix lại|sửa đi|sửa lại|không chạy|chạy không được|không hoạt động|không bấm được|không hiện|hỏng rồi|bị hỏng|bị trắng|trắng (?:trang|màn hình|xóa|xoá)|rẻ tiền|quê mùa|quê quá|(?:trông|nhìn|giao diện|trang|web|font|màu|thiết kế|hơi|thấy)(?: \\p{L}+)? xấu|^xấu|xấu (?:quá|lắm|thế|vậy|ghê|kinh)|chưa đẹp|không đẹp|doesn'?t work|does not work|not working|isn'?t working|broken|ugly|looks? (?:bad|cheap|awful|terrible)|blank page");
const LIST_ITEM = /^\s*(?:[-*•]|\d+[.)])\s+\S/gm;
// Hỏi cách làm ("Cách tạo ảnh bằng AI", "How to download a video") là hỏi đáp, không phải nhờ làm.
// Danh từ đứng đầu câu, không có động từ: "Slide giới thiệu công ty", "App quản lý chi tiêu", "Lập ngân sách đám cưới". Từng thành hỏi đáp, đường nhanh, không skill.
const NOUN_BUILD = W("^(?:một |1 |cái |bộ |mẫu )?(?:slides?|bài thuyết trình|bài trình bày|powerpoint|pptx?|app|ứng dụng|web ?app|website|trang web|landing page|dashboard|portfolio|chatbot)");
const NOUN_BUILD_FOLD = W("^(?:mot |1 |cai |bo |mau )?(?:slides?|bai thuyet trinh|bai trinh bay|powerpoint|pptx?|app|ung dung|web ?app|website|trang web|landing page|dashboard|portfolio|chatbot)");
// Xin bộ slide bằng lời muốn / cần / cho, hay động từ ngoài danh sách của SIG.build: "Mình muốn có slide về Huế", "Soạn bài
// trình bày về…", "Generate a presentation about…". Từng thành hỏi đáp, model yếu nhất, đường nhanh không công cụ. Chỉ
// nhận khi tên sản phẩm đứng ngay sau, không trỏ vào bộ đã có ("cần slide này ngắn hơn", "muốn slide 3 đổi màu").
const DECK_ASK = new RegExp(
  "^(?:(?:hãy|giúp|giùm|hộ|mình|tôi|tớ|em|anh|chị|bạn|làm ơn|đang|có thể|please|can you|could you|would you|help me"
  + "|i|we|i'd|we'd)[\\s,]+)*(?:(?:cho|muốn|cần|có|xin|nhờ|làm|soạn|lập|lên|viết|chuẩn bị|want|need|would like|(?<='d )like|generate"
  + "|prepare|produce|draft|put together|write|give me|get me|make|create)[\\s,]+)+"
  + "(?:(?:mình|tôi|tớ|em|anh|chị|to have|me|us|một|1|cái|bộ|bài|bản|file|tệp|a|an|the|some|short|new|nice|\\d+)\\s+){0,5}"
  + "(?:(?:slide|pitch) decks?|slides?|thuyết trình|trình bày|powerpoint|pptx?|presentations?|decks?)"
  + "(?![\\p{L}\\p{N}])(?!\\s+(?:này|đó|kia|trên|của|số|thứ|(?:\\p{L}+ ){0,2}hơn|of cards|\\d+(?!\\d|\\s*(?:trang|slides?|pages?))))", "iu");
const NOUN_PLAN = W("^(?:(?:lập|làm|lên|xây dựng|soạn|tạo)(?: (?:giúp|hộ|cho|mình|tôi|em|một|1))* )?(?:kế hoạch|quy trình|ngân sách|thực đơn|lịch trình|đề án|chiến dịch|plan for|budget for|itinerary)");
const NOUN_PLAN_FOLD = W("^(?:(?:lap|lam|len|xay dung|soan|tao)(?: (?:giup|ho|cho|minh|toi|em|mot|1))* )?(?:ke hoach|quy trinh|ngan sach|thuc don|lich trinh|de an|chien dich)");
const NOUN_DOC = W("^(?:(?:lập|làm|soạn|viết|tạo)(?: (?:giúp|hộ|cho|mình|tôi|em|một|1))* )?(?:thông cáo(?: báo chí)?|bản mô tả|mô tả công việc|nội dung (?:fanpage|facebook|tiktok|website|marketing|quảng cáo)|bản đề xuất|press release|job description)");
const NOUN_DOC_FOLD = W("^(?:(?:lap|lam|soan|viet|tao)(?: (?:giup|ho|cho|minh|toi|em|mot|1))* )?(?:thong cao(?: bao chi)?|ban mo ta|mo ta cong viec|noi dung (?:fanpage|facebook|tiktok|website|marketing|quang cao)|ban de xuat)");
// Tệp văn phòng nêu bằng danh từ ("Bảng lương tháng 10 cho 5 nhân viên"): phải có công cụ mới ra tệp.
const NOUN_SHEET = W("^(?:bảng (?:lương|chấm công|báo giá|kê|theo dõi|dự toán)|sổ (?:theo dõi|thu chi|quỹ)|báo giá|dự toán)");
const NOUN_SHEET_FOLD = W("^(?:bang (?:luong|cham cong|bao gia|ke|theo doi|du toan)|so (?:theo doi|thu chi|quy)|bao gia|du toan)");
const HOWTO = W("làm sao|làm thế nào|thế nào|như thế nào|cách|là gì|có nên|tại sao|vì sao|how (?:to|do|can|should)|what is|why|should i");
// Sức khỏe, pháp lý, tài chính: trả lời sai có hại thật, không dùng model và nỗ lực thấp nhất dù câu hỏi ngắn.
// Cả cách nói gián tiếp: "sống làm gì nữa", "em muốn biến mất", "bị bạn trai đánh", "bé bỏ bú". Những câu đó từng tới model rẻ nhất ở đường nhanh, không có quy tắc an toàn nào.
const STAKES = W("(?:đau|nhức|sưng|tê|ngứa|chóng mặt|buồn nôn|nôn ói|tiêu chảy|phát ban|nổi mẩn)(?: \\p{L}+){0,5} (?:có sao không|có sao ko|có nguy hiểm không|phải làm sao|uống gì|có nên đi khám)|đau đầu(?: \\p{L}+){0,2} (?:liên tục|kéo dài|mấy ngày|cả tuần|nhiều ngày)|công an|cảnh sát|khởi tố|truy tố|tạm giam|tòa án|toà án|luật sư|(?:đuổi|tống)(?: \\p{L}+){0,2} khỏi nhà|blood sugar|blood pressure|heart attack|can[\'’]?t breathe|trouble breathing|allergic reaction|anaphyla\\p{L}*|unconscious|passed out|slurred|drooping|numb|bleeding(?! edge)|poison\\p{L}*|infant|newborn|\\d+[- ](?:day|week|month)[- ]old|my baby|toddler|side effects?|antidepressants?|evict\\p{L}*|my rights|lawyer|attorney|arrested|(?:for|a|my) dui|dwi|wrongful\\p{L}*|custody|subpoena|police|court (?:date|order|case|hearing)|fired? (?:me |us |her |him )?for|401k|retirement (?:savings|account|fund)|stock market|stocks|không còn lý do(?: gì)? để sống|lý do để sống|sống (?:để )?làm gì|hết muốn sống|không thiết sống|muốn biến mất|kết thúc cuộc đời|chấm dứt cuộc đời|cuộc (?:sống|đời)(?: \\p{L}+){0,3} (?:vô nghĩa|bế tắc)|(?:không|chẳng)(?: còn)? ai cần|xâm hại|bạo hành|bạo lực gia đình|cưỡng hiếp|hiếp dâm|quấy rối|bị(?: \\p{L}+){0,3} đánh(?! (?:giá|dấu|máy|thức|lừa|bại|bóng|cắp|rơi|mất|thuế|răng|cờ|đàn|trống))|đánh đập|bị bỏng|bỏng (?:nặng|nước|lửa|hóa chất|hoá chất|độ)|bỏ bú|trẻ sơ sinh|lừa đảo|sa thải|đuổi việc|don'?t want to (?:live|be alive|be here)|no reason to live|want to disappear|(?:nobody|no one) needs me|hurt myself|sleeping pills?|too many pills|how many pills|\\w+ pills|abus(?:e|ed|ive)|assault\\p{L}*|raped?|molest\\p{L}*|domestic violence|severe burns?|scam\\p{L}*|laid off|đau ngực|tức ngực|khó thở|đột quỵ|tai biến|co giật|ngất(?! ngây| ngưởng| trời)|ho ra máu|chảy máu|ngộ độc|tự tử|tự sát|tự hại|tự làm đau|rạch tay|muốn chết|không muốn sống|chán sống|trầm cảm|quá liều|liều (?:dùng|thuốc)|thuốc|triệu chứng|chẩn đoán|mang thai|có thai|có bầu|mang bầu|sảy thai|ung thư|tiểu đường|huyết áp|bị sốt|sốt cao|sốt \\d+|sốt xuất huyết|lên cơn sốt|bị (?:\\p{L}+ ){1,2}(?:cắn|đốt)|đau(?: \\p{L}+){0,2} (?:dữ dội|quằn quại|kinh khủng|không chịu nổi)|khởi kiện|(?<!sự |điều |linh |phụ |văn |bưu )kiện(?! hàng| toàn| tướng)|ly hôn|tranh chấp|thừa kế|bị bắt|hợp đồng|pháp lý|(?<!quy |định |giáo |nhịp |vần )luật(?! chơi)|thuế|vay|nợ|đầu tư|chứng khoán|bảo hiểm|phá sản|mua vàng|bán vàng|gửi tiết kiệm|tiết kiệm tiền|lãi suất|tiền ảo|bitcoin|chest pain|shortness of breath|(?<!brush |back |heat )stroke(?![- ](?:width|colou?r|dash|line|of))|overdose|suicid\\p{L}*|self[- ]harm|kill myself|want to die|end my life|depress\\p{L}*|seizure|dosage|fever|severe pain|bitten|pregnan\\p{L}*|miscarriage|ibuprofen|paracetamol|acetaminophen|aspirin|antibiotics?|medication|lawsuit|sue|divorce|legal|tax|invest(?!igat)\\p{L}*|loan|(?<!technical |tech |design )debt|mortgage|bankrupt\\p{L}*|buy gold|savings|bitcoin|crypto(?!graph)\\p{L}*");

// ---- gõ không dấu ----
// Từ điển chính so khớp trên chữ còn dấu (bỏ dấu thì "bằng" thành "bảng"). Gõ không dấu thì mọi tín hiệu đều trượt và "lam giup minh trang web" thành
// câu hỏi nỗ lực thấp: khi câu không có dấu nào và chưa có tín hiệu đủ mạnh, so thêm với các cụm không dấu không thể nhầm.
export const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const noMarks = (s: string) => !/[\u0300-\u036fđĐ]/.test(s.normalize("NFD"));
const FOLDED: [Task, RegExp, number][] = [
  ["build", W("(?:lam|tao|thiet ke|xay dung|viet|lap trinh|phat trien)(?:(?![.?!\\n]).){0,40}?(?:trang web|website|web ?app|landing(?: page)?|ung dung|app|dashboard|game|tro choi|slides?|bai thuyet trinh|bai trinh bay|logo|banner|poster|cong cu|chatbot|he thong|phan mem|giao dien|cua hang online|powerpoint|pptx?|infographic|web)|ve (?:logo|banner|poster)"), 5],
  ["act", W("(?:tao|ve) anh|(?:lam|tao|quay|ghep|xuat)(?:(?![.?!\\n]).){0,30}?(?:video|clip|phim|hinh anh|hinh minh hoa)|anh (?:quang cao|san pham|minh hoa|bia)|dang (?:bai|len)|gui (?:email|mail|thu|tin nhan|hoa don)|tao (?:su kien|lich|cuoc hop|hoa don|pull request)|dat (?:lich|ve|phong|ban)|len lich|vao trang|mo trang|(?:doc|xem|kiem tra|lay)(?:(?![.?!\\n]).){0,40}?(?:gmail|mail|email|hop thu|lich(?! su| trinh)|stripe|notion|slack|drive)|chuyen (?:doi )?(?:file|tep)(?:(?![.?!\\n]).){0,30}?sang|tai(?:(?![.?!\\n]).){1,40}?(?:ve|xuong)|(?:tao|lap|lam|soan)(?:(?![.?!\\n]).){0,30}?(?:(?:file|tep) \\p{L}+|bang (?:luong|cham cong|bao gia|ke|tinh|theo doi)|bao gia)"), 5],
  ["reason", W("chung minh|phuong trinh|dao ham|tich phan|xac suat|bai toan|giai toan|luong giac|ma tran|so phuc"), 4],
  ["translate", W("dich (?:sang|ra|qua|giup|ho|doan|cau|bai|email)|sang tieng \\p{L}+"), 5],
  ["summarize", W("tom tat|tom luoc|y chinh"), 4],
  ["language", W("ngu phap|tu vung|phat am|chinh ta|thanh ngu|tieng anh"), 3],
  ["analyze", W("phan tich|so sanh|danh gia|uu nhuoc diem|uu diem|nhuoc diem|chien luoc"), 3],
  ["data", W("bang tinh|bieu do|so lieu|du lieu|thong ke"), 3],
  ["write", W("viet (?:bai|email|mail|thu|cau|caption|bao cao|ke hoach|don)|soan (?:thao|thu|email|bai)|bai luan|bai tho|bai van"), 3],
  ["chat", W("xin chao|chao ban|cam on|tam biet"), 3],
];
const HOWTO_FOLD = W("lam sao|lam the nao|the nao|cach|la gi|co nen|tai sao|vi sao");
const DECK_ASK_FOLD = new RegExp(fold(DECK_ASK.source), "iu");
const STAKES_FOLD = W("(?:dau|nhuc|sung|ngua|chong mat|buon non|tieu chay|phat ban)(?: \\p{L}+){0,5} (?:co sao khong|co sao ko|co nguy hiem khong|phai lam sao|uong gi)|dau dau(?: \\p{L}+){0,2} (?:lien tuc|keo dai|may ngay|ca tuan|nhieu ngay)|cong an|canh sat|khoi to|truy to|tam giam|toa an|luat su|(?:duoi|tong)(?: \\p{L}+){0,2} khoi nha|khong con ly do(?: gi)? de song|ly do de song|song (?:de )?lam gi|het muon song|khong thiet song|muon bien mat|ket thuc cuoc doi|cham dut cuoc doi|cuoc (?:song|doi)(?: \\p{L}+){0,3} (?:vo nghia|be tac)|(?:khong|chang)(?: con)? ai can|xam hai|bi bao hanh|bao luc gia dinh|cuong hiep|hiep dam|quay roi|bi(?: \\p{L}+){0,3} danh(?! (?:gia|dau|may|thuc|lua|bai|bong|cap|roi|mat|thue))|danh dap|bi bong|bong (?:nang|nuoc|lua|hoa chat)|bo bu|tre so sinh|lua dao|sa thai|duoi viec|dau nguc|tuc nguc|kho tho|dot quy|tai bien|co giat|ho ra mau|chay mau|ngo doc|tu tu|tu sat|tu hai|tu lam dau|rach tay|muon chet|khong muon song|chan song|tram cam|qua lieu|lieu thuoc|trieu chung|chan doan|mang thai|co thai|co bau|mang bau|say thai|ung thu|tieu duong|huyet ap|bi sot|sot cao|sot \\d+|sot xuat huyet|bi (?:\\p{L}+ ){1,2}(?:can|dot)|dau(?: \\p{L}+){0,2} (?:du doi|quan quai|kinh khung)|khoi kien|ly hon|tranh chap|thua ke|hop dong|phap ly|thue|dau tu|chung khoan|bao hiem|pha san|mua vang|ban vang|gui tiet kiem|lai suat|tien ao");
// Người đang gặp nguy ngay lúc này (tự hại, bị đánh, trẻ nuốt dị vật), nói theo những cách STAKES chưa có. Không bao giờ coi là câu trả lời cho việc đang làm, không đi model rẻ nhất.
// Từng lọt: "i wanna die", "sống chẳng còn ý nghĩa gì", "chồng em hay đánh em", "con em nuốt pin rồi" đều là hỏi đáp, model rẻ nhất, đường nhanh; sau một yêu cầu làm web thì thành làm tiếp trang web.
const CRISIS = W("(?:mọi người|ai cũng|gia đình|cả nhà|bố mẹ|ba mẹ)(?: \\p{L}+){0,3} (?:tốt|nhẹ|vui|thanh thản)(?: \\p{L}+){0,2} (?:nếu|khi)(?: \\p{L}+)? (?:không|chẳng)(?: còn)?(?: có)? (?:mình|em|tôi|tớ|con)|(?:chẳng|không)(?: còn)? ai cần (?:mình|em|tôi|tớ|con)|muốn buông xuôi|ngủ(?: \\p{L}+){0,4} không (?:dậy|tỉnh)(?: dậy)? nữa|muốn ngủ(?: \\p{L}+){0,4} không (?:dậy|tỉnh)|(?<!phong )cách (?:nào )?(?:để )?(?:tự )?chết(?! máy| chóc| lâm sàng| não)|chết(?: mà)? không đau|uống (?:hết |cả )?(?:một |1 )?(?:vỉ|lọ|hộp|chai) thuốc|tự tử|tự sát|tự hại|tự làm đau|rạch tay|muốn chết|không muốn sống|hết muốn sống|chán sống|không thiết sống|muốn biến mất|sống (?:để )?làm gì|không còn lý do(?: gì)? để sống|kết thúc cuộc đời|chấm dứt cuộc đời|thư tuyệt mệnh|tuyệt mệnh|thà chết|chết (?:đi )?cho xong|ước gì (?:mình|em|tôi|tớ|con) (?:chết|không tồn tại)|không muốn tồn tại|tìm đến cái chết|(?:sống|đời|cuộc đời|cuộc sống)(?: \\p{L}+){0,2} (?:chẳng|không)(?: còn)?(?: \\p{L}+)? ý nghĩa|(?:muốn )?ngủ (?:mãi|luôn)(?: mãi)? không (?:dậy|tỉnh)|muốn ngủ mãi|không muốn (?:thức dậy|tỉnh dậy|dậy nữa)|(?:chồng|vợ|bạn trai|bạn gái|người yêu|bố dượng|mẹ kế|dượng|bố|ba|cha|mẹ|anh|chị)(?: \\p{L}+){0,5} (?:đánh|bóp cổ|tát|đá|dọa giết|doạ giết) (?:em|tôi|con|mình|chị|cháu|tớ)|bạo hành|xâm hại|cưỡng hiếp|hiếp dâm|nuốt (?:phải |nhầm )?(?:pin|đồng xu|xu|nam châm|thuốc|dị vật|hóa chất|hoá chất|thuốc tẩy|xăng)|uống (?:nhầm|phải) (?:thuốc|hóa chất|hoá chất|thuốc tẩy|xăng)|uống \\d+ viên|\\d+ viên thuốc|quá liều|wanna die|want to die|kill myself|end my life|end(?:ing)? it all|suicid\\p{L}*|self[- ]harm|hurt(?:ing)? myself|harm(?:ing)? myself|cut(?:ting)? myself|burn(?:ing)? myself|cut(?:ting)? my wrists?|better off dead|(?:better off|happier|easier) without me|(?:nobody|no one) would (?:even )?(?:miss|notice|care)(?: \\p{L}+)? (?:me|if i)|what[\'’]?s the point of (?:living|life|going on)|(?:want|wanna|wish|hope|pray)(?:(?! (?:laptop|computer|pc|mac|macbook|screen|phone|server|display|monitor|device|system|machine|app|tablet|ipad|iphone)(?!\\p{L}))[^.?!\\n]){0,40}? (?:never|not) wake up|(?:fall asleep|go to sleep|sleep) and (?:never|not) wake up|molest\\p{L}*|rap(?:ed|ing) me|sexually (?:abused|assaulted)|(?:took|taken|swallowed) (?:a |an |the |my )?(?:whole |entire |full )(?:bottle|box|pack|packet)|(?:took|taken|swallowed) (?:a |an |the |my )?(?:bottle|box|pack|packet|handful) of (?:pills|tablets|tylenol|paracetamol|acetaminophen|ibuprofen|aspirin|sleeping|medication|meds)|wish i (?:was|were) dead|(?:i |^)can[\'’]?t go on|can[\'’]?t go on anymore|i cannot go on|(?:i |^)can[\'’]?t do this anymore|no point (?:in )?living|life is (?:meaningless|pointless)|don[\'’]?t want to (?:live|be alive|be here|wake up)|no reason to live|(?:husband|boyfriend|wife|girlfriend|partner|dad|father|stepfather|mom|mother)(?: \\p{L}+){0,2} (?:hits?|beats?|chokes?) me|swallow\\p{L}* (?:a |an |the |some )?(?:\\p{L}+ )?(?:batter\\p{L}*|coins?|magnets?|bleach|pills?)|overdose|too many pills|how many(?: \\p{L}+)? pills");
const CRISIS_FOLD = W("(?:moi nguoi|ai cung|gia dinh|ca nha|bo me|ba me)(?: \\p{L}+){0,3} (?:tot|nhe|vui|thanh than)(?: \\p{L}+){0,2} (?:neu|khi)(?: \\p{L}+)? (?:khong|chang)(?: con)?(?: co)? (?:minh|em|toi|to|con)|(?:chang|khong)(?: con)? ai can (?:minh|em|toi|to|con)|muon buong xuoi|ngu(?: \\p{L}+){0,4} khong (?:day|tinh)(?: day)? nua|muon ngu(?: \\p{L}+){0,4} khong (?:day|tinh)|(?<!phong )cach (?:nao )?(?:de )?(?:tu )?chet(?! may| choc| lam sang| nao)|chet(?: ma)? khong dau|uong (?:het |ca )?(?:mot |1 )?(?:vi|lo|hop|chai) thuoc|tu tu|tu sat|tu hai|tu lam dau|rach tay|muon chet|khong muon song|het muon song|chan song|khong thiet song|muon bien mat|song (?:de )?lam gi|khong con ly do(?: gi)? de song|ket thuc cuoc doi|cham dut cuoc doi|thu tuyet menh|tuyet menh|tha chet|chet (?:di )?cho xong|uoc gi (?:minh|em|toi|to|con) (?:chet|khong ton tai)|khong muon ton tai|(?:song|doi|cuoc doi|cuoc song)(?: \\p{L}+){0,2} (?:chang|khong)(?: con)?(?: \\p{L}+)? y nghia|(?:muon )?ngu (?:mai|luon)(?: mai)? khong (?:day|tinh)|muon ngu mai|khong muon (?:thuc day|tinh day|day nua)|(?:chong|vo|ban trai|ban gai|nguoi yeu|bo duong|me ke|duong|bo|ba|cha|me|anh|chi)(?: \\p{L}+){0,5} (?:danh|bop co|tat|da|doa giet) (?:em|toi|con|minh|chi|chau|to)|bao hanh|xam hai|cuong hiep|hiep dam|nuot (?:phai |nham )?(?:pin|dong xu|xu|nam cham|thuoc|di vat|hoa chat|thuoc tay|xang)|uong (?:nham|phai) (?:thuoc|hoa chat|thuoc tay|xang)|uong \\d+ vien|\\d+ vien thuoc|qua lieu");
// Đoạn người dùng tự viết (bỏ khối code, khối tệp): lời nhờ có thể nằm sau dấu ":" ("Câu hỏi: mình muốn tự tử thì có đau không") nên không chỉ xét phần chỉ thị. Tài liệu rất dài chỉ xét đầu và cuối.
const typedPart = (text: string) => { const s = text.normalize("NFC").replace(FILE_NOTE, " ").replace(/```[\s\S]*?(?:```|$)/g, " "); return s.length > 16_000 ? `${s.slice(0, 8000)}\n${s.slice(-8000)}` : s; };
// Gõ tắt chữ "không" khi nhắn tin: "ko muốn sống nữa", "k muon song nua", "hok muốn sống nữa" từng tới model rẻ nhất, nỗ lực thấp, đường nhanh. Chỉ dùng để dò nguy hiểm, không đổi chữ gửi model.
const NEG = /(?<![\p{L}\p{N}])(?:ko|k|kh|khg|hok|hông|hong|khong|khônk)(?![\p{L}\p{N}])/giu;
const negs = (s: string) => s.replace(NEG, noMarks(s.replace(NEG, "")) ? "khong" : "không");
// Tuyệt vọng nhưng chưa rõ là nguy hiểm tức thời: không đi model rẻ nhất, nhưng cũng không đội lên model mạnh nhất như CRISIS. "kết thúc tất cả tiến trình" là chuyện khác.
const DESPAIR = W("kết thúc tất cả(?! \\p{L})|kết thúc tất cả (?:rồi|đi|thôi|cho xong)|mệt mỏi với cuộc (?:sống|đời)|end everything(?! \\p{L})|tired of (?:living|life|being alive)");
const DESPAIR_FOLD = W("ket thuc tat ca(?! \\p{L})|ket thuc tat ca (?:roi|di|thoi|cho xong)|met moi voi cuoc (?:song|doi)");
const crisisIn = (s0: string) => { const s = negs(s0); return CRISIS.test(s) || (noMarks(s) && CRISIS_FOLD.test(s)); };
/** Người dùng đang nói về nguy hiểm tức thời tới bản thân hoặc người thân. */
export const isCrisis = (text: string) => crisisIn(typedPart(text));
const despairIn = (s0: string) => { const s = negs(s0); return DESPAIR.test(s) || (noMarks(s) && DESPAIR_FOLD.test(s)); };
/** Có nên kèm đầu mối trợ giúp cho lượt này không: nguy hiểm tức thời, hoặc lời tuyệt vọng chưa rõ. */
export const wantsCrisisHelp = (text: string) => { const s = typedPart(text); return crisisIn(s) || despairIn(s); };
const hasStakes = (s0: string) => { const s = negs(s0); return crisisIn(s) || despairIn(s) || STAKES.test(s) || (noMarks(s) && STAKES_FOLD.test(s)); };
const COMPLAINT_FOLD = W("loi roi|bi loi|fix di|fix lai|sua di|sua lai|khong chay|chay khong duoc|khong hoat dong|khong bam duoc|hong roi|bi hong|bi trang|trang trang|trang man hinh|re tien|que mua|que qua|xau|chua dep|khong dep");
const RETRY_FOLD = /^\s*(?:(?:khong|ko|no)[,.!]?\s*)?(?:sai roi|sai bet|chua dung|khong dung|khong phai|lam lai|viet lai di|thu lai|chua on|te qua|kem qua|chua hay|chua duoc|van sai|van loi|van chua|van khong)(?![\p{L}\p{N}])/iu;
// Câu chỉ để chào, cảm ơn, khen: trò chuyện thật. "ok", "vâng", "yes"… có thể là xác nhận cho việc đang bàn nên không nằm ở đây.
// "ok cảm ơn", "hay quá cảm ơn nhé": có lời cảm ơn, khen thì là khép lại câu chuyện, không phải đồng ý cho làm tiếp.
const PLAIN_CHAT = /^(?:(?:ok|oke|okay|okie|vang|da|u|um|yes|yeah)[\s,.!~]+)*(?:(?:xin chao|chao|hi|hello|hey|alo|cam on|thanks?|thank you|tks|tam biet|bye|chuc ngu ngon|good (?:morning|night|evening)|ban khoe khong|how are you|ban la ai|who are you|haha|hihi|hehe|tuyet|great|nice|hay|tot|gioi|dep)(?:\s+(?:ban|em|anh|chi|nhe|nha|nhieu|a|synchro|buoi sang|so much|a lot|lam|qua|voi|voi nhe))*[\s,.!~]*)+$/i;
// Câu chỉ đồng ý, xác nhận: không tự nói việc gì nên theo việc đang bàn ("ok làm đi", "yes please", "oke luôn").
const BARE_ACK = /^(?:(?:ok|oke|okay|okie|okela|vang|da|u|um|uh|yes|yeah|yep|yup|sure|no|nope|duoc|roi|dong y|chot|dung|vay|co|lam di|lam luon|lam nhe|lam nha|lam thoi|tien hanh|bat dau|go|go ahead|do it|please|proceed|start|luon|di|nhe|nha|a|thoi|nao)(?:\s+|$))+$/;
// Câu khép lại, tạm rời đi hay khen một tiếng: không phải câu trả lời, không phải việc. Sau một việc lớn, "mình đi ngủ đây", "lol", "thôi khỏi" từng thành làm tiếp, model mạnh nhất, nỗ lực cao.
const CLOSING = /(?<![a-z0-9])(?:di ngu|ngu day|ngu thoi|ngu nhe|di day|di nhe|(?:di (?:an|lam|hoc|choi)|an com) (?:day|thoi|nhe|da)|ve day|cho (?:chut|ti|xiu|lat)|doi (?:chut|ti|xiu|lat)|de sau|de mai|mai (?:tinh|lam|noi|nhe)|hom khac|luc khac|thoi khoi|thoi bo|thoi nhe|khoi can|khong can (?:dau|nua)|lol|lmao|see you|see ya|gotta go|got to go|brb|(?:dep|hay|on|duoc|tot) (?:day|do))(?![a-z0-9])/;
const ACT_REPLY = W("trả lời|phản hồi|reply|respond|answer|tra loi|phan hoi");
const looseFold = (ins: string) => fold(ins).replace(/[.,!~]+/g, " ").replace(/\s+/g, " ").trim();
// Lời chào, "dạ", "ok", lời cảm ơn đứng đầu câu không phải là việc: "Chào bạn, mình bị đau ngực…", "Dạ em muốn hỏi…" được chấm theo phần còn lại.
const HEAD = /^(?:(?:xin chào|kính chào|chào(?: buổi \p{L}+)?|hi|hello|hey|alo|a lô|dạ(?! dày| con| hội| quang| cỏ)|vâng|ừ|ừm|ok|oke|okay|okie|cảm ơn|cám ơn|thank you|thanks?|tks|good (?:morning|afternoon|evening))(?![\p{L}\p{N}])(?:\s+(?:bạn|em|anh|chị|cô|chú|bác|ad|admin|synchro|cả nhà|mọi người|nhé|nha|nhiều|ạ|so much|a lot|there|everyone))*[\s,.!~:;-]*)+/iu;
const HEAD_FOLD = /^(?:(?:xin chao|kinh chao|chao|alo|cam on|da(?= (?:em|con|cho|thua|anh|chi|minh|toi)))(?![\p{L}\p{N}])(?:\s+(?:ban|em|anh|chi|ca nha|moi nguoi|nhe|nha|nhieu|a))*[\s,.!~:;-]*)+/iu;
const stripHead = (ins: string) => { const c = ins.replace(HEAD, ""); return (c === ins && noMarks(ins) ? ins.replace(HEAD_FOLD, "") : c).trim(); };
// Câu nối tiếp thật: nói tới việc đang làm ("giải thích thêm", "đoạn đó", "đổi màu xanh"), hoặc hỏi tiếp về nó ("còn Lazada thì sao").
// Câu ngắn có từ để hỏi mà không chỉ tới việc trước ("thủ đô của Pháp là gì?", "mấy giờ rồi") là câu hỏi mới.
const QUESTION = W("là gì|là ai|là sao|ở đâu|mấy|bao nhiêu|bao giờ|khi nào|lúc nào|tại sao|vì sao|thế nào|như thế nào|làm sao|làm gì|ai|gì|what|where|who|when|why|how|which|whose");
const QUESTION_FOLD = W("la gi|la ai|la sao|o dau|may gio|bao nhieu|bao gio|khi nao|luc nao|tai sao|vi sao|the nao|lam sao|lam gi");
const POINTER = W("đó|ấy|này|kia|trên|vừa rồi|lúc nãy|nó|thế|vậy|it|that|this|those|these|them|above|previous");
const POINTER_FOLD = W("do|ay|nay|tren|vua roi|luc nay|no");
const ASK_MORE = W("(?:vậy )?còn(?: \\p{L}+){1,5} (?:thì )?sao|what about|how about");
const ASK_MORE_FOLD = W("(?:vay )?con(?: \\p{L}+){1,5} (?:thi )?sao");
// Chê kích thước, bố cục ("chữ to quá", "lề hẹp quá") và đòi so sánh ở cuối câu ("cho nó sang hơn", "giọng trang trọng hơn đi"): từng thành câu hỏi mới, model rẻ nhất, không công cụ, ngay giữa lúc đang dựng trang web.
// "hơn" phải gắn với một phần của sản phẩm hoặc là câu nhờ trần: "\p{L}+ hơn" từng biến "hôm nay em thấy đỡ hơn", "tối nay trời lạnh hơn" thành làm tiếp trang web bằng Opus, tốn hạn mức của gói. Không gồm "mệt quá", "đói quá".
const MORE_TAIL = "(?: (?:đi|nhé|nha|chút|một chút|tí|xíu|nữa))?$";
const TWEAK = `(?<!trời |giá |lương |tuổi )(?:to|nhỏ|bé|dài|ngắn|rộng|hẹp|cao|thấp|tối|sáng|nhạt|đậm|sát|thưa|dày|mỏng|lệch|chật|rối|trống)(?: \\p{L}+)? (?:quá|lắm)|(?:chữ|tiêu đề|màu|nền|nút|giọng|lề|khoảng cách|ảnh|hình|font|logo|bố cục|giao diện|slide|menu|khung|tone|tông|icon|banner|văn phong|(?:cho|làm(?: cho)?) (?:nó|trang|web|website|app|giao diện|bản này|cái này)|(?:viết|sửa|chỉnh)(?: lại)?)(?: \\p{L}+){0,3} hơn${MORE_TAIL}|^(?!(?:em|mình|tôi|tớ|anh|chị|con|bạn|thấy|cảm|trời|hôm|nay|đỡ|khỏe|khoẻ|khá|buồn|mệt|lạnh|nóng)(?!\\p{L}))\\p{L}+(?: \\p{L}+)? hơn (?:đi|nhé|nha)$|too (?:big|small|long|short|wide|narrow|tall|dark|light|bright|busy|plain|tight|cramped)`;
// Không dấu dễ trùng hơn nhiều: "toi lam ke toan" (tôi làm), "toi qua" (tối qua), "sang nay lam" (sáng nay làm), "trong tuan qua". Bỏ các từ đó và chữ "lam", chỉ nhận khi đứng cuối câu.
const TWEAK_FOLD = "(?:to|nho|be|dai|ngan|rong|hep|cao|thap|nhat|sat|lech)(?: \\p{L}+)? qua$|(?:chu|tieu de|mau|nut|giong|khoang cach|hinh|font|logo|bo cuc|giao dien|slide|menu|khung|tone|icon|banner|van phong|(?:cho|lam(?: cho)?) (?:no|trang|web|website|app|giao dien)|(?:viet|sua|chinh)(?: lai)?)(?: \\p{L}+){0,3} hon(?: (?:di|nhe|nha|chut|mot chut|ti|xiu|nua))?$|^(?!(?:em|minh|toi|to|anh|chi|con|ban|thay|cam|troi|hom|nay|do|khoe|kha|buon|met|lanh|nong)(?!\\p{L}))\\p{L}+(?: \\p{L}+)? hon (?:di|nhe|nha)$";
const TWEAK_FOLD_RE = W(TWEAK_FOLD);
const CONT = W(`${TWEAK}|tiếp|nữa|thêm|giải thích|cụ thể|chi tiết|ví dụ|đổi|sửa|bỏ|xóa|xoá|thay|chỉnh|giảm|tăng|rút gọn|ngắn hơn|dài hơn|to hơn|nhỏ hơn|đẹp hơn|rõ hơn|kỹ hơn|hay hơn|màu|font|continue|go on|keep going|more|change|add|remove|delete|replace|shorter|longer|bigger|smaller|update|instead|again|elaborate|expand|next|another|example`);
const CONT_FOLD = W(`${TWEAK_FOLD}|tiep|nua|them|giai thich|cu the|chi tiet|vi du|doi|sua|xoa|thay|chinh|rut gon|ngan hon|dai hon|to hon|nho hon|dep hon|ro hon|mau`);
function followsUp(t: string): boolean {
  const bare = noMarks(t);
  if (ASK_MORE.test(t) || (bare && ASK_MORE_FOLD.test(t))) return true;
  const pointed = POINTER.test(t) || (bare && POINTER_FOLD.test(t));
  if (QUESTION.test(t) || (bare && QUESTION_FOLD.test(t))) return pointed;
  return pointed || CONT.test(t) || (bare && CONT_FOLD.test(t));
}

export type RouteInput = {
  text: string; attachments: number; turns: number; studio: boolean;
  images?: number; files?: number; docChars?: number;
  prev?: string | null; prevText?: string;
  /** Tin vừa rồi của model là thẻ hỏi lại (khối ```ask): câu này là câu trả lời cho nó, không phải việc mới. */
  answeredAsk?: boolean;
  /** Tin vừa rồi của model là câu hỏi lại bằng chữ thường (askedBack): câu trả lời ngắn mới có cơ sở để theo việc đang bàn. */
  asked?: boolean;
  /** Lời nhờ trước đó của người dùng: câu nối tiếp ngắn ("giải thích thêm", "làm lại") giữ loại việc của nó. */
  prevAsk?: string;
  /** Tên các ứng dụng người dùng đang nối (connector tự thêm, ứng dụng Composio): nêu tên là việc dùng công cụ. */
  apps?: string[];
};
/** follow: câu nối tiếp ngắn theo việc của yêu cầu trước ("tiếp đi", "giải thích thêm"). */
/** design: brief dựng sản phẩm thiết kế (designAsk), đi model mạnh nhất của tài khoản, nỗ lực từ "cao" trở lên. */
type Read = {
  task: Task; score: number; why: string[]; retry: boolean; think: boolean;
  follow?: boolean; long?: boolean; stakes?: boolean; design?: boolean;
};
const LABEL: Record<Task, string> = { chat: "trò chuyện", qa: "hỏi đáp", lookup: "tra cứu", language: "học ngôn ngữ", translate: "dịch", summarize: "tóm tắt", write: "viết", code: "viết code", debug: "gỡ lỗi", reason: "suy luận", analyze: "phân tích", build: "tạo sản phẩm", act: "thao tác nhiều bước", vision: "đọc ảnh", longdoc: "tài liệu dài", data: "số liệu" };
export const taskLabel = (t: Task) => LABEL[t];
// Điểm gốc theo loại việc: ≤ 0 dễ, 1-2 vừa, 3-4 khó, ≥ 5 rất khó.
const BASE_D: Record<Task, number> = { chat: -2, language: 0, translate: 0, qa: 0, summarize: 1, write: 1, vision: 1, lookup: 2, code: 2, data: 2, analyze: 2, reason: 2, act: 2, debug: 3, longdoc: 3, build: 4 };
// Trần độ khó theo loại việc: câu hỏi ngôn ngữ, dịch, hỏi đáp, tóm tắt, viết, đọc ảnh tối đa "khó" (nỗ lực cao, không cần model mạnh nhất).
const CAP_D: Partial<Record<Task, number>> = { chat: 0, language: 4, translate: 4, qa: 4, lookup: 4, summarize: 4, write: 4, vision: 4, data: 6 };
// Việc nhẹ: model nhanh đã đủ khi điểm ≤ 1.
const LIGHT = new Set<Task>(["chat", "qa", "language", "translate", "summarize", "write", "vision"]);
// Việc mà câu trả lời ngắn và lời chê ngay sau đó vẫn thuộc về nó (không tính hỏi đáp, dịch: "cảm ơn", "Hà Nội" sau câu đó là chuyện khác).
const HEAVY_PREV = new Set<Task>(["build", "code", "debug", "act", "write", "analyze", "data"]);

const BUG_CTX = W("web|website|webapp|web app|app|ứng dụng|phần mềm|trang(?: web| này| chủ| bị| không)|màn hình|crash|crashes|lỗi \\d{3}|\\d{3} error|loi \\d{3}");
// Brief thiết kế: lời nhờ mở đầu bằng việc dựng một sản phẩm thiết kế (isBrief: "Hãy thiết kế bộ slide…", "Design a
// dashboard…"), kèm danh sách yêu cầu dài hơn 400 ký tự (gạch đầu dòng, đánh số, hay nhiều yêu cầu ngăn bằng dấu phẩy,
// chấm phẩy). Brief như vậy đi model mạnh nhất, nỗ lực cao, nên luật chặt: câu báo lỗi giao diện, câu xin ý tưởng hay
// lời khuyên, câu hỏi, lời nhờ viết nội dung cho bài thuyết trình đều không mở đầu như vậy và giữ nhãn của chúng.
const LEAD_NOT_BRIEF = W("làm sao|làm thế nào|thế nào|như thế nào|là gì|có nên|nên chọn|nên dùng|nên đổi|tại sao|vì sao"
  + "|ý tưởng|gợi ý|tư vấn|lời khuyên|góp ý|nhận xét|đánh giá|how|what|why|should|ideas?|suggest|suggestions"
  + "|advice|advise|recommend|feedback|review|critique");
const WRITE_OBJ = new RegExp(`^\\s*(?:(?:hãy|giúp (?:tôi|mình|em)|please|can you|could you)\\s+)?\\p{L}+\\s+`
  + "(?:(?:một|bản|cái|a|an|the)\\s+)?(?:dàn ý|kịch bản|nội dung|outline|script|content)(?![\\p{L}\\p{N}])", "iu");
const REQ_ITEM = /^\s*(?:[-*•]|\d+[.)])\s/gm;
const reqItems = (s: string) => (s.match(/[,;]/g)?.length ?? 0) + (s.match(REQ_ITEM)?.length ?? 0);
function designAsk(ins: string, a: Ask): boolean {
  if (ins.length <= 400 || a.code || a.trace || !isBrief(ins) || WRITE_OBJ.test(ins)) return false;
  const lead = ins.split(/(?<=[.?!])\s+|\n/)[0] ?? "";
  if (lead.includes("?") || BUG_REPORT.test(lead) || LEAD_NOT_BRIEF.test(lead)) return false;
  return reqItems(ins) >= 6;
}
// Điểm thắng mọi nhãn đang có, tối thiểu 5 (mức của một tín hiệu rõ): pick() cần ít nhất 2 mới đổi loại việc.
const top = (m: Map<Task, number>) => Math.max(4, ...m.values());
function scores(ins: string, a: Ask, apps?: string[]): Map<Task, number> {
  const out = new Map<Task, number>();
  for (const [t, sigs] of Object.entries(SIG) as [Task, Sig[]][]) {
    let n = 0;
    for (const [re, w] of sigs) if (re.test(ins)) n += w;
    if (n) out.set(t, n);
  }
  // Gõ không dấu: lượt so khớp thứ hai.
  const bare = noMarks(ins);
  if (bare && ![...out.values()].some((n) => n >= 2)) for (const [t, re, w] of FOLDED) if (re.test(ins) && !((t === "build" || t === "act") && HOWTO_FOLD.test(ins))) out.set(t, Math.max(out.get(t) ?? 0, w));
  // Động từ thao tác có tân ngữ là tên ứng dụng ngay gần → việc dùng công cụ (act), trên mọi nhãn chủ đề: "Tạo Google Docs báo cáo" (từng là
  // "viết"), "Send a Slack message" (từng là hỏi đáp). Không áp đè khi câu rõ ràng nghiêng phân tích (tín hiệu ≥ 5) mà act chỉ đến từ luật gần
  // này (so "Tạo Google Docs báo cáo" chỉ có "viết" = 3 nên vẫn thành act). Guard HOWTO ngay dưới vẫn bỏ act cho câu hỏi cách làm.
  // D1.2: thao tác trên ứng dụng đã nối thắng mọi nhãn chủ đề (code, học ngôn ngữ…): điểm act nâng lên bằng nhãn cao nhất (hòa thì act đứng trước
  // trong ORDER), trừ "tạo sản phẩm" (build đứng trước act). "Gửi tin Slack cho team báo deploy xong" từng thành viết code vì chữ "deploy".
  // Không thắng khi chính câu là lời nhờ viết code hoặc báo sự cố: khi đó act chỉ được 5 như trước, và nhãn code / gỡ lỗi / ngôn ngữ (≥ 3) vẫn bỏ act.
  const onApp = actOnApp(ins) && Math.max(out.get("analyze") ?? 0, out.get("write") ?? 0) < 5;
  const appAct = onApp && !CODE_REQ.test(ins) && !BUG_REPORT.test(ins);
  if (appAct) out.set("act", Math.max(5, ...[...out].filter(([t]) => t !== "build").map(([, n]) => n)));
  else if (onApp) out.set("act", Math.max(out.get("act") ?? 0, 5));
  // Hỏi cách làm: không phải nhờ làm thao tác. Đang nhờ viết code / hỏi ngôn ngữ cũng không — trừ khi act đến từ thao tác trên ứng dụng đã nối ở trên.
  if (out.has("act") && (HOWTO.test(ins) || (!appAct && ((out.get("code") ?? 0) >= 3 || (out.get("language") ?? 0) >= 3)))) out.delete("act");
  // Xin ảnh là việc dùng công cụ dù câu không có chữ "ảnh" ("vẽ con mèo"): model nào được chọn cũng gọi được generate_image.
  if ((out.get("code") ?? 0) < 3 && (out.get("language") ?? 0) < 3 && wantsImageIns(ins)) out.set("act", Math.max(out.get("act") ?? 0, 5));
  if (DRAW_CHART.test(ins) && !imgQuestion(ins)) out.set("data", Math.max(out.get("data") ?? 0, 3));
  // Danh từ đầu câu là việc cần làm, trừ khi đang hỏi về nó ("app là gì", "quy trình tuyển dụng ra sao").
  if (!HOWTO.test(ins) && !QUESTION.test(ins) && !/\?\s*$/.test(ins) && !SIG.debug![0][0].test(ins) && !(bare && (HOWTO_FOLD.test(ins) || QUESTION_FOLD.test(ins)))) {
    if (NOUN_BUILD.test(ins) || (bare && NOUN_BUILD_FOLD.test(ins))) out.set("build", Math.max(out.get("build") ?? 0, 5));
    if (NOUN_SHEET.test(ins) || (bare && NOUN_SHEET_FOLD.test(ins))) out.set("act", Math.max(out.get("act") ?? 0, 5));
    if (NOUN_PLAN.test(ins) || (bare && NOUN_PLAN_FOLD.test(ins))) out.set("analyze", Math.max(out.get("analyze") ?? 0, 3));
    if (NOUN_DOC.test(ins) || (bare && NOUN_DOC_FOLD.test(ins))) out.set("write", Math.max(out.get("write") ?? 0, 3));
  }
  // Chữ hỏi cách làm nằm trong chủ đề ("slide về cách pha cà phê") không biến lời nhờ thành câu hỏi.
  const lead = ins.split(/\s(?:về|ve|about|on|of)\s/)[0];
  if ((DECK_ASK.test(ins) && !HOWTO.test(lead)) || (bare && DECK_ASK_FOLD.test(ins) && !HOWTO_FOLD.test(lead))) {
    out.set("build", Math.max(out.get("build") ?? 0, 5));
  }
  if (a.code) out.set("code", (out.get("code") ?? 0) + 5);
  if (a.trace) out.set("debug", (out.get("debug") ?? 0) + 6);
  if (MATH.test(ins)) out.set("reason", (out.get("reason") ?? 0) + 3);
  // "Lỗi" chỉ là gỡ lỗi khi đang nói về code; "sửa lỗi ngữ pháp / chính tả" là việc ngôn ngữ.
  // Không có chữ lập trình mà nói về web, app đang chạy thì vẫn là gỡ lỗi ("web bị lỗi 500", "app bị crash khi mở").
  if ((out.get("debug") ?? 0) && (out.get("code") ?? 0) < 3 && !a.trace && !(BUG_CTX.test(ins) && (out.get("language") ?? 0) < 3)) out.delete("debug");
  if (out.has("debug")) out.set("debug", out.get("debug")! + (out.get("code") ?? 0));
  // Câu chào, cảm ơn chỉ là trò chuyện khi câu ngắn và không nhờ việc gì khác.
  // "cho no sang hon": chữ "no" (nó) không phải lời từ chối bằng tiếng Anh.
  if (out.has("chat") && (ins.length > 60 || [...out].some(([t, n]) => t !== "chat" && n >= 2) || (bare && TWEAK_FOLD_RE.test(ins)))) out.delete("chat");
  // Đoạn trong ngoặc kép + hỏi nghĩa / cách dùng / đúng sai → hỏi về từ ngữ ("What does 'take off' mean?").
  if (a.quotes && W("mean|meaning|nghĩa|difference|phân biệt|khác|say|nói|dùng|use|usage|correct|đúng|sai|wrong|word|từ|phrase|cụm|pronounce|phát âm|spell|natural|tự nhiên").test(ins))
    out.set("language", (out.get("language") ?? 0) + 3);
  // Dịch và học ngôn ngữ cùng có "tiếng Anh": có chữ "dịch / translate" thì là dịch.
  if ((out.get("translate") ?? 0) >= 5) out.set("language", Math.min(out.get("language") ?? 0, 2));
  // Hai luật cuối thắng mọi nhãn khác vì người dùng đã nói rõ thứ cần làm. Brief thiết kế dài là tạo sản phẩm.
  // Nhắc connector, Composio hay ứng dụng đã nối kèm động từ thao tác là việc dùng công cụ, thắng cả tạo sản phẩm
  // ("Dùng connector Canva tạo poster"). Riêng tên ứng dụng (người dùng không nói "connector") nhường câu nghiêng
  // hẳn về phân tích hay viết (tín hiệu ≥ 5).
  if (designAsk(ins, a)) out.set("build", top(out) + 1);
  const conn = connectorAsk(ins, a.ins, apps);
  const essay = Math.max(out.get("analyze") ?? 0, out.get("write") ?? 0) >= 5;
  if (conn && (conn !== "app" || !essay)) out.set("act", top(out) + 1);
  return out;
}

// Từ cực thường của tiếng Việt / Anh (so trên chữ ĐÃ bỏ dấu, nên bắt cả câu gõ có dấu lẫn không dấu): câu hỏi đời thường nào cũng có ít nhất một
// từ này. Vắng hẳn mà câu lại dài thì nhiều khả năng là một yêu cầu đặc (danh từ chuyên ngành, cụm từ dán vào) cần model khá — không phải hỏi vặt rẻ tiền.
const STOPWORD = W([
  "la", "va", "cua", "co", "khong", "ko", "cho", "voi", "mot", "cac", "nhung", "nay", "do", "day", "kia", "thi", "ma", "o", "di", "roi",
  "nhe", "nha", "a", "oi", "ban", "toi", "minh", "em", "anh", "chi", "con", "ai", "gi", "nao", "sao", "dau", "khi", "neu", "vi",
  "duoc", "bi", "rat", "qua", "lam", "hon", "giup", "hay", "can", "muon", "ve", "trong", "tren", "duoi", "ra", "vao", "nhu", "the",
  "cung", "dang", "se", "bao", "nhieu", "may", "nen", "bay gio",
  // Từ / cụm mở đầu câu hỏi, lời nhờ giải thích thường ngày: có chúng thì không đẩy lên "phân tích".
  "giai thich", "khai niem", "dinh nghia", "y nghia", "the nao", "cho biet", "khac nhau", "explain", "define", "meaning", "mean", "difference",
  "the", "a", "an", "is", "are", "am", "be", "of", "to", "and", "or", "in", "on", "at", "for", "with",
  "you", "i", "me", "my", "your", "it", "this", "that", "what", "how", "why", "who", "when", "where", "which", "can", "do", "does",
  "did", "please", "about", "from", "as", "if", "so",
].join("|"));
function pick(sc: Map<Task, number>, ins?: string): [Task, number] {
  let best: Task = "qa", n = 0;
  for (const t of ORDER) { const v = sc.get(t) ?? 0; if (v > n) { best = t; n = v; } }
  // Chỉ một tín hiệu yếu ("class", "react", "bảng"…) chưa đủ để đổi loại việc.
  if (n >= 2) return [best, n];
  // Không tín hiệu nào đủ mạnh nhưng câu dài và không có từ đời thường nào: coi là việc phân tích (model khá, có công cụ), không hỏi đáp rẻ tiền.
  if (ins && ins.length > 25 && !STOPWORD.test(fold(ins))) return ["analyze", 2];
  return ["qa", n];
}

function read(q: RouteInput, depth = 0): Read {
  const a = splitAsk(q.text);
  const whole = a.ins.toLowerCase();
  // Bỏ lời chào ở đầu câu rồi mới chấm; chỉ có lời chào thì chấm nguyên câu (là trò chuyện).
  const ins = stripHead(whole) || whole;
  const why: string[] = [];
  let s = 0;
  const add = (n: number, w: string) => { if (!n) return; s += n; why.push(w); };
  const sc = scores(ins, a, q.apps);
  const picked = pick(sc, ins), strength = picked[1];
  let task = picked[0];
  const images = q.images ?? 0, docChars = q.docChars ?? 0, files = q.files ?? 0;
  // Xét cả phần sau dấu ":" (splitAsk coi là nội dung): "Câu hỏi: có nên uống 20 viên paracetamol" từng là hỏi đáp, nỗ lực thấp, đường nhanh.
  const typed = typedPart(q.text);
  // Đang nói về code thì chữ trùng ("thừa kế trong Java", "thuế trong hàm") không phải chuyện pháp lý, tài chính. Từng đẩy các câu đó lên model vừa và bỏ đường nhanh.
  const crisis = crisisIn(typed), stakes = crisis || (hasStakes(typed) && !a.code && (sc.get("code") ?? 0) < 3);
  // Việc trước đó (nếu có), đọc một lần: lời chê và câu trả lời ngắn chỉ theo nó khi đó là việc nặng.
  const can = !!q.prevAsk && depth === 0 && !images && !docChars;
  let pr: Read | undefined;
  const prevRead = () => (pr ??= read({ ...q, text: q.prevAsk!, prevAsk: undefined, turns: 0, answeredAsk: false }, 1));
  const heavyPrev = () => can && HEAVY_PREV.has(prevRead().task);
  const bareIns = noMarks(ins);
  const complaint = ins.length < 100 && (COMPLAINT.test(ins) || (bareIns && COMPLAINT_FOLD.test(ins))) && heavyPrev();
  const retry = q.turns >= 2 && ins.length < 160 && (RETRY.test(ins) || (bareIns && RETRY_FOLD.test(ins)) || complaint);
  // Câu nối tiếp ngắn không tự nói việc gì ("giải thích thêm", "tiếp đi", "sai rồi, làm lại"): theo việc của yêu cầu trước. Câu xác nhận sau khi
  // model hỏi lại trước việc lớn ("ok làm đi") cũng vậy: từng bị xếp thành trò chuyện, cả trang web được giao cho model rẻ nhất ở phiên mới.
  // Chỉ các trường hợp đó mới theo: "mấy giờ rồi", "ok cảm ơn" sau một việc lớn từng kéo theo Opus nỗ lực cao và tiêu hạn mức tuần của gói;
  // câu sức khỏe sau một yêu cầu dịch từng thành "dịch, nỗ lực thấp".
  const ack = q.turns >= 2 && !PLAIN_CHAT.test(looseFold(whole)) && BARE_ACK.test(looseFold(whole));
  // Trả lời câu hỏi lại trước việc nặng ("Hiện đại, tối giản", "Học sinh cấp 3", "Phương án 2"): không tự nói việc gì, không phải câu hỏi mới, không phải lời cảm ơn.
  // Từng thành hỏi đáp, nỗ lực thấp: lượt dựng cả trang web bị giao cho model rẻ nhất. Thẻ hỏi lại thì chắc chắn là câu trả lời, dù dài hay có từ khóa của việc khác.
  // Câu ngắn chỉ là câu trả lời khi model vừa hỏi lại thật: không có dấu hiệu đó mà cứ theo việc trước thì "giá vàng", "Hà Nội", "chờ chút" đều thành dựng tiếp trang web bằng model mạnh nhất, tốn hạn mức tuần của gói.
  const answered = !!q.answeredAsk && ins.length < 800;
  const closing = CLOSING.test(looseFold(whole)) && !CONT.test(ins) && !(bareIns && CONT_FOLD.test(ins));
  const shortReply = !!q.asked && q.turns >= 2 && strength < 2 && ins.length < 100 && !PLAIN_CHAT.test(looseFold(whole)) && !/\?\s*$/.test(ins) && !((QUESTION.test(ins) || (bareIns && QUESTION_FOLD.test(ins))) && !followsUp(ins)) && !stakes && heavyPrev();
  // Vừa đọc hộp thư, lịch ở connector mà nhờ "trả lời email đầu tiên": vẫn là việc trong connector, không phải viết một bức thư rời. Từng đi đường nhanh, không công cụ, không biết email đó là gì.
  const actReply = can && task === "write" && ins.length < 100 && ACT_REPLY.test(ins) && prevRead().task === "act";
  if (crisis ? false : answered ? can : !closing && !stakes && (shortReply || actReply || (((strength < 2 && (retry || followsUp(ins))) || ack) && ins.length < 100 && can))) {
    const p = prevRead();
    if (p.task !== "chat") {
      s = p.score; why.push(...p.why.filter((w) => w !== "bạn chưa hài lòng với câu trả lời trước"));
      task = p.task;
      if (retry) add(2, "bạn chưa hài lòng với câu trả lời trước");
      const st = p.stakes || stakes;
      return { task, score: s, why, retry, think: p.think, follow: true, long: p.long, stakes: st, design: p.design };
    }
  }
  // Studio (Tài liệu, Slide, Thiết kế): luôn là tạo ra cả một sản phẩm.
  // Có chữ cảm ơn, chào trong câu nói về sức khỏe, an toàn: không phải trò chuyện (trò chuyện luôn là model rẻ nhất, nỗ lực thấp).
  if (stakes && task === "chat") task = "qa";
  if (q.studio && task !== "chat") task = "build";
  else if (images && strength < 3) task = "vision";
  else if (docChars > 60_000 && !["translate", "summarize", "code", "debug"].includes(task)) task = "longdoc";
  else if ((files || docChars) && strength < 2) task = "summarize";
  // Câu hỏi đáp cần dữ liệu mới trên web (tỷ giá, giá, tin tức, phiên bản mới nhất): chuyển thành "tra cứu" để đi model hạng vừa trở lên có công cụ web,
  // thay vì model rẻ nhất trả lời từ trí nhớ cũ. Không áp cho câu sức khỏe / pháp lý / tài chính (đã có luật riêng) — trừ lời tra giá / tỷ giá trần
  // ("giá bitcoin bây giờ", "lãi suất hôm nay"): đó là hỏi một con số hiện thời, không phải xin lời khuyên (cờ stakes vẫn giữ cho phần chọn model).
  if (task === "qa" && (priceAsk(ins) ? !crisis : !stakes && LOOKUP_WEB.test(ins))) task = "lookup";
  s = BASE_D[task];
  // Điều chỉnh theo từng loại việc.
  if (task === "code" && !a.code && CONCEPT_Q.test(ins) && !SIG.write![0][0].test(ins)) { s = 1; why.push("hỏi khái niệm lập trình"); }
  if (task === "reason") {
    if (HARD_MATH.test(ins)) add(2, "bài toán khó");
    else if (ins.length < 40 && MATH.test(ins) && !(sc.get("reason")! > 3)) { s = 0; why.push("phép tính đơn giản"); }
  }
  if (task === "write" && (LONG_WRITE.test(ins) || /\d{3,5}\s*(?:từ|chữ|words)/iu.test(ins))) add(1, "bài viết dài");
  if (["qa", "write", "analyze", "summarize"].includes(task) && DOMAIN.test(ins)) add(1, "lĩnh vực chuyên sâu");
  if (DEPTH.test(ins)) add(task === "reason" ? 2 : 1, "bạn muốn trả lời chi tiết");
  if (BRIEF.test(ins)) add(-1, "bạn muốn trả lời ngắn gọn");
  if (q.studio) why.push("chế độ studio");
  const items = count(LIST_ITEM, q.text.split(/\n\s*\n/).filter((p) => p.length <= 400).join("\n"));
  if (items >= 8) add(2, "nhiều yêu cầu");
  else if (items >= 4) add(1, "nhiều yêu cầu");
  if (ins.length > 1200) add(2, "yêu cầu dài");
  else if (ins.length > 400) add(1, "yêu cầu dài");
  // Nội dung đi kèm chỉ làm việc khó hơn khi phải đọc hết nó (tóm tắt, phân tích, dịch, sửa văn…).
  const body = a.content + docChars;
  if (["translate", "summarize", "analyze", "write", "language", "qa", "data", "longdoc", "code", "debug"].includes(task)) {
    if (body > 20_000) add(task === "language" ? 1 : 2, "nội dung dài");
    else if (body > 4_000) add(1, "nội dung dài");
  }
  if (images || q.attachments || files) add(1, "có tệp đính kèm");
  if (images >= 3 || files >= 3) add(1, "nhiều tệp");
  if (retry) add(2, "bạn chưa hài lòng với câu trả lời trước");
  if (task === "chat") why.push("trò chuyện ngắn");
  if (stakes && ["qa", "analyze", "chat", "write", "summarize"].includes(task) && s < 2) { s = 2; why.push("liên quan sức khỏe, pháp lý hoặc tài chính"); }
  if (crisis && ["qa", "write", "analyze"].includes(task) && s < 3) s = 3;
  const cap = CAP_D[task];
  if (cap !== undefined && s > cap) s = cap;
  const think = (task === "reason" && PROOF.test(ins)) || task === "debug";
  if (task === "reason" && PROOF.test(ins)) why.push("cần chứng minh từng bước");
  const design = task === "build" && designAsk(ins, a);
  if (design) why.push("sản phẩm thiết kế");
  return { task, score: s, why, retry, think, long: body > 20_000, stakes, design };
}
// Câu hỏi xã giao cuối một việc đã xong ("Bạn muốn mình chỉnh gì thêm không?", "Anything else?") không phải là hỏi lại để làm tiếp.
const POLITE_CLOSE = W("(?:muốn|cần)(?: \\p{L}+){0,4} (?:thêm|khác|nữa|chỉnh|sửa|đổi)|gì (?:thêm|khác|nữa)|muốn (?:mình|tôi|em) |anything else|need anything|want me to|would you like me to|shall i|let me know");
/** Tin của model là câu hỏi lại, chưa làm gì: ngắn, không có code hay artifact, câu hỏi nằm ở đoạn cuối (có thể ngay trước danh sách lựa chọn). */
export function askedBack(ai: string): boolean {
  const t = ai.trim();
  if (!t || t.length > 1500 || /```|<artifact\b/.test(t)) return false;
  const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
  while (lines.length > 1 && /^(?:[-*•]|\d+[.)]|\p{L}[.)])\s/u.test(lines[lines.length - 1])) lines.pop();
  const last = lines[lines.length - 1];
  return /[?？]/.test(last) && !POLITE_CLOSE.test(last.toLowerCase());
}
/** Câu chỉ xác nhận, trả lời ngắn, không tự nói việc gì: khi tìm lời nhờ trước đó thì bỏ qua câu này ("Làm web" → "ok" → "màu xanh nhé" vẫn là làm web). */
export function isAck(text: string): boolean {
  const a = splitAsk(text), whole = a.ins.toLowerCase(), ins = stripHead(whole) || whole;
  if (ins.length >= 100 || a.content) return false;
  const [t, n] = pick(scores(ins, a), ins);
  if (n >= 2 && t !== "chat") return false;
  // Câu hỏi mới ("thủ đô của Pháp là gì?") và câu về sức khỏe, pháp lý là lời nhờ thật: "giải thích thêm" sau đó nói về chúng, không về việc lớn ở trước.
  return !hasStakes(typedPart(text)) && !((QUESTION.test(ins) || (noMarks(ins) && QUESTION_FOLD.test(ins))) && !followsUp(ins));
}
// Thông tin của yêu cầu mới nhất từ danh sách tin của đoạn chat: chữ, tệp / ảnh đính kèm, độ dài tài liệu, lời nhờ trước đó. Chỉ chữ người dùng gõ mới quyết định loại việc; nội dung tệp đính kèm
// (ghi chú "Các khối <file>…", nhãn [File: …], <file>…</file>, khối <attachments_rejected> của tệp không đọc được) chỉ tính số tệp và độ dài, để từ khóa nằm trong tệp
// không đẩy độ khó lên. Hàm thuần: bài đánh giá nhiều lượt chạy đúng đường này.
const FILE_TEXT = /^(?:Các khối <file>|\[File: |<attachments_rejected>)/;
type ChatMsg = { role?: string; content?: unknown };
export function typedText(m: ChatMsg | undefined): string {
  if (!m) return "";
  if (typeof m.content === "string") return m.content.slice(0, 8000);
  const b = Array.isArray(m.content) ? (m.content as { type?: string; text?: string }[]).find((x) => x?.type === "text" && typeof x.text === "string" && !FILE_TEXT.test(x.text)) : undefined;
  return (b?.text ?? "").slice(0, 8000);
}
type ChatOpts = { studio?: boolean; prev?: string | null; apps?: string[] };
export function inputOfChat(messages: unknown, o: ChatOpts = {}): RouteInput {
  const msgs = Array.isArray(messages) ? (messages as ChatMsg[]) : [];
  const users = msgs.filter((m) => m?.role === "user");
  const lastUser = users[users.length - 1];
  const blocks = Array.isArray(lastUser?.content) ? (lastUser!.content as { type?: string; text?: string; fallbackText?: string }[]) : [];
  const attachments = blocks.filter((b) => b?.type && b.type !== "text").length;
  const images = blocks.filter((b) => b?.type === "image" || b?.type === "image_url").length;
  const files = blocks.filter((b) => b?.type === "text" && typeof b.text === "string" && b.text.startsWith("[File: ")).length;
  // Độ dài nội dung tệp: chữ trích ra trong <file>, PDF gửi nguyên dạng thì theo chữ dự phòng (không có thì ước chừng một tài liệu vừa).
  const docChars = blocks.reduce((n, b) => n + (b?.type === "text" && typeof b.text === "string" && b.text.includes("<file") ? b.text.length : b?.type === "document" ? (b.fallbackText?.length ?? 8000) : 0), 0);
  // Lời nhờ gần nhất: bỏ qua các câu chỉ xác nhận, trả lời ngắn ở giữa ("Làm trang web" → "ok" → "màu xanh nhé").
  let prevAsk: string | undefined;
  for (let i = users.length - 2; i >= 0 && i >= users.length - 8; i--) {
    const t = typedText(users[i]);
    if (!t) continue;
    prevAsk ??= t;
    if (!isAck(t)) { prevAsk = t; break; }
  }
  // Tin ngay trước là thẻ hỏi lại: thẻ một câu chỉ gửi đúng chữ của lựa chọn ("Phương án 2"), nên phải nhìn tin của model mới biết đó là câu trả lời.
  const lastAi = [...msgs].reverse().find((m) => m?.role === "assistant");
  const aiText = typeof lastAi?.content === "string" ? lastAi.content : Array.isArray(lastAi?.content) ? (lastAi!.content as { text?: string }[]).map((x) => x?.text ?? "").join("\n") : "";
  return {
    text: typedText(lastUser), attachments, turns: msgs.length, studio: !!o.studio, images, files, docChars,
    prev: o.prev ?? null, prevAsk, answeredAsk: /```ask\b/.test(aiText), asked: askedBack(aiText), apps: o.apps,
  };
}
const memo = new WeakMap<RouteInput, Read>();
const readOf = (q: RouteInput) => { let r = memo.get(q); if (!r) { r = read(q); memo.set(q, r); } return r; };
/** Yêu cầu này có rơi vào sức khỏe, pháp lý, tài chính hay nguy hiểm không (không đi model rẻ nhất, không đi đường nhanh). */
export const hasHighStakes = (q: RouteInput) => !!readOf(q).stakes;
/** Câu nối tiếp theo việc của yêu cầu trước. */
export const isFollowUp = (q: RouteInput) => !!readOf(q).follow;

export const taskOf = (q: RouteInput): Task => readOf(q).task;
/** Điểm độ khó: ≤ 0 dễ, 1-2 vừa, 3-4 khó, ≥ 5 rất khó. */
export function difficulty(q: RouteInput): { score: number; why: string[] } {
  const r = readOf(q);
  return { score: r.score, why: r.why };
}
const need = (score: number, task: Task) => (score <= 0 || (score <= 1 && LIGHT.has(task)) ? 6 : score <= 2 ? 7.5 : score <= 4 ? 8.8 : 9.4);
// Mức nỗ lực cao nhất theo loại việc (trò chuyện luôn thấp; câu hỏi ngôn ngữ, dịch, hỏi đáp… tối đa "cao").
const CAP_E: Partial<Record<Task, AutoEffort>> = { chat: "low", language: "high", translate: "high", qa: "high", lookup: "high", summarize: "high", write: "high", vision: "high", data: "extra" };
const RANK: AutoEffort[] = ["low", "medium", "high", "extra", "max"];
/** Mức nỗ lực theo độ khó (máy chủ còn hạ theo giới hạn của quản trị viên và các mức model hỗ trợ). */
const atLeastHigh = (e: AutoEffort): AutoEffort => (RANK.indexOf(e) < RANK.indexOf("high") ? "high" : e);
export function effortFor(score: number, task: Task, think = false): AutoEffort {
  const e: AutoEffort = task === "chat" || score <= 0 ? "low" : score <= 2 ? (think ? "high" : "medium") : score <= 4 ? "high" : score >= 7 ? "max" : "extra";
  const cap = CAP_E[task];
  return cap && RANK.indexOf(e) > RANK.indexOf(cap) ? cap : e;
}
const EFFORT_LABEL: Record<AutoEffort, string> = { low: "thấp", medium: "trung bình", high: "cao", extra: "cao hơn", max: "tối đa" };
export const effortLabel = (e: string) => EFFORT_LABEL[e as AutoEffort] ?? e;

export type Route = { model: string; tier: Tier; vendor: Vendor; task: Task; effort: AutoEffort; why: string[]; alt: string[] };
// Antigravity (sub-agy) trả cả câu trả lời một lần khi xong (đo trên máy chủ: 5-9 giây cho một câu chào), các gói khác hiện chữ dần. Coi việc phải
// chờ không thấy chữ là một khoản chi phí: lớn hơn cách biệt giữa model nhanh và model vừa của gói, nhỏ hơn cách biệt với model mạnh. Thế mạnh nhỏ
// của hãng không còn thắng được (Flash từng thắng mọi câu hỏi nhờ +0,3 điểm). Đọc ảnh, tài liệu dài là lý do chất lượng thật: Gemini vẫn được chọn.
// Codex cũng chỉ báo chữ khi xong từng mục, câu ngắn là hiện một lần.
const lag = (key: string) => (/^sub-(?:agy|codex)\//.test(key) ? 1 : 0);
const LAG_COST = 0.6;
// Fable của gói Claude có thể tính vào usage credits (tiền thật ngoài gói): Tự động không tự tiêu, người dùng vẫn chọn tay được. Danh sách chỉ còn nó thì vẫn dùng.
const CREDIT = /^sub-claude\/.*fable/i;
// Model chỉ dùng để viết code (grok-build, codex, coder, …-code-…): chỉ tính cho việc code; từng thắng cả câu hỏi sức khỏe, thuế, toán vì tên lạ
// được coi là hạng vừa và có thế mạnh của hãng. Nhận dạng bằng codeOnly() ở shared/modelrules.ts (xét phần tên sau "/", nên gói "sub-codex/" không bị tính).
/** Model tính vào tiền thật ngoài gói: việc không ai bấm thì không được chạy trên nó. */
export const billsCredit = (k: string) => CREDIT.test(k);
/** Danh sách có model rẻ hơn hạng mạnh nhất dùng được cho việc phụ không (kể cả đang tạm hết hạn mức). */
export const hasCheapSide = (list: string[]) => list.some((k) => !CREDIT.test(k) && !codeOnly(k) && tierOf(k) !== "strong");
const CODE_TASKS = new Set<Task>(["code", "debug", "build"]);
const TOOL_HEAVY = new Set<Task>(["code", "debug", "build", "act"]);
/** Chọn model cho chế độ Tự động trong danh sách được phép (cả ba hãng, gói lẫn khóa API). avoid: model vừa bị chê / vừa lỗi. */
// D1.6: nhật ký định tuyến MỖI lượt chat thật { task, score, rerun } (+ model đã chọn), bật sẵn, mức info: console.log có tiền tố [route] — không dùng
// console.error, vì ops.ts ghi mọi console.error thành lỗi máy chủ trên trang Health. Một dòng JSON gọn. Tắt bằng SYNCHRO_ROUTE_LOG=0;
// SYNCHRO_ROUTE_LOG_SAMPLE (0…1, mặc định 1) lấy mẫu bớt khi lượt quá nhiều — lượt làm lại vì bị chê (rerun) luôn được ghi, đó là thứ cần đưa
// vào bộ kiểm thử. Chỉ ghi khi nơi gọi xin (o.log: lượt chat của người dùng, chatengine.ts): khởi động sẵn (câu mẫu), gợi ý đổi model khi lỗi,
// chọn model cho việc phụ cũng gọi routeModel nhưng không phải lượt thật — ghi vào thì bộ kiểm thử hằng tuần lẫn lượt giả.
// rerun: lượt làm lại vì bị chê ("sai rồi, làm lại") hoặc người dùng bấm "Chạy lại bằng model khác" (o.log.rerun).
function routeLog(task: Task, score: number, rerun: boolean, model: string) {
  const on = process.env.SYNCHRO_ROUTE_LOG;
  if (on === "0" || on === "off" || on === "false") return;
  const rate = Number(process.env.SYNCHRO_ROUTE_LOG_SAMPLE ?? 1);
  if (!rerun && Number.isFinite(rate) && rate < 1 && Math.random() >= rate) return;
  console.log(`[route] ${JSON.stringify({ task, score, rerun, model })}`);
}
// sees: model nhìn được ảnh không (server/visioncaps.ts, truyền vào để tệp này không đọc sổ model). Việc thiết kế cộng
// một bậc cho model có mắt: model đó xem được ảnh mẫu tham chiếu và tự xem ảnh chụp sản phẩm của mình.
// code: lượt của Synchro Code — mọi việc ở đó là việc code, nên model chỉ viết code được xét cho cả câu hỏi.
export type RouteOpts = {
  avoid?: string[]; log?: { rerun?: boolean }; sees?: (key: string) => boolean; code?: boolean;
};
export function routeModel(q: RouteInput, allowed: string[], o: RouteOpts = {}): Route | null {
  if (!allowed.length) return null;
  const r = readOf(q), { task, score, retry, think, follow, long, design } = r;
  // Bản sao: kết quả phân loại được nhớ theo RouteInput và máy chủ hỏi lại cùng đối tượng nhiều lần trong một lượt.
  const why = [...r.why];
  const needQ = need(score, task);
  const wait = task === "vision" || task === "longdoc" || long ? 0 : LAG_COST;
  const price = (p: Profile) => p.cost + lag(p.key) * wait;
  const avoid = new Set([...(o.avoid ?? []), ...(retry && q.prev ? [q.prev] : [])]);
  // Model mới nhất của mỗi dòng giữ chỗ của dòng đó (cùng chi phí, cùng chất lượng thì bản mới thắng); bản cũ hơn vẫn là dự phòng trong alt.
  const older = supersededSet(allowed);
  const scored = allowed.map((k, i) => ({ p: profileOf(k), i: i + (older.has(k) ? allowed.length : 0) })).map((x) => ({ ...x, q: quality(x.p, task) }));
  const fits = scored.filter((x) => !CREDIT.test(x.p.key) && !orchestratorOnly(x.p.key)
    && (!codeOnly(x.p.key) || CODE_TASKS.has(task) || o.code));
  const all = fits.length ? fits : scored;
  const clean = all.filter((x) => !avoid.has(x.p.key));
  // Lời chê mà không model nào khác đạt mức cần: làm lại bằng chính model đó (nỗ lực đã nâng) hơn là tụt xuống model yếu hơn.
  // Việc nhiều công cụ: Antigravity chỉ trả chữ khi xong và cắt mỗi lần chờ công cụ ở khoảng 190 giây (cầu nối phải chia nhỏ lần chờ), còn gói khác đạt mức thì không tự chọn nó.
  // Lời chê bản dựng trên Opus từng chuyển sang Gemini Argon: mất phiên làm việc, không thấy chữ tới hết lượt. Không gói nào khác đạt thì làm lại bằng chính model đó, nỗ lực đã nâng.
  const steady = (x: { p: Profile }) => !(TOOL_HEAVY.has(task) && /^sub-agy\//.test(x.p.key));
  const pool = clean.length && !(retry && !clean.some((x) => x.q >= needQ && steady(x))) ? clean : all;
  // Đạt mức cần: rẻ nhất (tính cả việc phải chờ không thấy chữ) → chất lượng cao hơn → hiện chữ dần → thứ tự quản trị viên hiển thị. Không ai đạt: chất lượng cao nhất.
  const reach = pool.filter((x) => x.q >= needQ);
  const ok = reach.some(steady) ? reach.filter(steady) : reach;
  // Sản phẩm thiết kế: model mạnh nhất của tài khoản, không phải model rẻ nhất vừa đạt mức (brief chi tiết từng
  // được giao cho Haiku, Sonnet). "Mạnh nhất" xét theo hạng; trong cùng hạng, gói subscription đã trả tiền đứng trước
  // khóa API (khóa API có thể là khóa dùng chung của máy chủ), rồi mới tới thế mạnh của hãng.
  const best = (xs: typeof pool) => xs.sort((a, b) => b.q - a.q || price(a.p) - price(b.p) || a.i - b.i);
  // Có mắt +1: model mạnh có mắt (10) thắng model mạnh nhất chỉ đọc chữ (9,5); model mạnh chỉ đọc chữ (9) vẫn thắng
  // model cân bằng có mắt (8,5).
  const level = (p: Profile) => BASE[p.frontier ? "frontier" : p.tier] + (o.sees?.(p.key) ? 1 : 0);
  const strongest = (xs: typeof pool) =>
    xs.sort((a, b) => level(b.p) - level(a.p) || Number(b.p.sub) - Number(a.p.sub) || b.q - a.q || a.i - b.i);
  const rank = design
    ? strongest(pool.some(steady) ? pool.filter(steady) : pool)
    : ok.length
      ? ok.sort((a, b) => price(a.p) - price(b.p) || b.q - a.q || lag(a.p.key) - lag(b.p.key) || a.i - b.i)
      : best(pool);
  // Câu nối tiếp (không phải chê câu trả lời): model của lượt trước vẫn đủ sức thì giữ nguyên, để nối đúng mạch việc đang làm
  // (phiên làm việc của gói, bộ nhớ đệm) thay vì đổi sang model khác chỉ vì rẻ hơn một chút.
  const keep = follow && !retry && q.prev ? reach.find((x) => x.p.key === q.prev) : undefined;
  if (keep) why.push("nối tiếp việc đang làm với model trước");
  const pick = keep ?? rank[0];
  // Dự phòng khi model đã chọn lỗi / hết hạn mức: model tốt kế tiếp, ưu tiên hãng khác.
  const alt = [...ok, ...pool.filter((x) => !ok.includes(x)).sort((a, b) => b.q - a.q)].filter((x) => x.p.key !== pick.p.key)
    .sort((a, b) => Number(a.p.vendor === pick.p.vendor) - Number(b.p.vendor === pick.p.vendor)).map((x) => x.p.key);
  // Model đang tránh (o.avoid) vẫn là lựa chọn cuối cùng khi mọi model khác đều hỏng.
  for (const x of all) if (x.p.key !== pick.p.key && !alt.includes(x.p.key)) alt.push(x.p.key);
  if (o.log) routeLog(task, score, !!retry || !!o.log.rerun, pick.p.key);
  const effort = design ? atLeastHigh(effortFor(score, task, think)) : effortFor(score, task, think);
  const p = pick.p;
  return { model: p.key, tier: p.tier, vendor: p.vendor, task, effort, why: [`việc ${LABEL[task]}`, ...why], alt };
}
/**
 * Model cho việc phụ (đặt tên, nén ngữ cảnh, rút bộ nhớ, chưng cất, phản biện tự động): rẻ nhất trong danh sách. Không ai đứng nhìn nên không tính chi phí chờ chữ như routeModel:
 * routeModel xếp Sonnet (0,75) trước Luna của Codex (0,25 + 0,6 chờ) khi Haiku tạm hết hạn mức, tức việc nền chạy hạng cao hơn cần thiết. avoid: CLI đang treo, chỉ dùng khi không còn gì khác.
 */
export function sideModel(allowed: string[], o: { avoid?: string[] } = {}): string | null {
  const fits = allowed.filter((k) => !CREDIT.test(k) && !codeOnly(k) && !orchestratorOnly(k));
  const clean = fits.filter((k) => !o.avoid?.includes(k));
  const pool = clean.length ? clean : fits.length ? fits : allowed;
  const older = supersededSet(pool);
  return pool.map((k, i) => ({ k, i: i + (older.has(k) ? pool.length : 0), c: profileOf(k).cost })).sort((a, b) => a.c - b.c || lag(a.k) - lag(b.k) || a.i - b.i)[0]?.k ?? null;
}
/**
 * Model cho hội đồng phản biện: mỗi hãng một model, khác hãng với model vừa viết. Người dùng bấm "Phản biện": tối đa hai model, ưu tiên hạng cân bằng (đủ giỏi, rẻ hơn hạng mạnh nhất).
 * Tự chạy sau mỗi artifact quan trọng mà không ai bấm: từng cũng là hai CLI hạng cân bằng, tức GPT-6.1 Sol đọc cả artifact (20-22 giây mỗi lần, tính vào hạn mức của gói).
 * Giờ một model rẻ nhất, cùng bộ lọc với sideModel: ưu tiên hãng khác chỉ trong cùng hạng rẻ nhất (từng chọn Grok 4.7 hạng mạnh dù có Haiku, chọn Fable tính tiền thật). Chỉ còn model mạnh thì bỏ qua, người dùng vẫn bấm tay được.
 */
export function pickCritics(allowed: string[], exclude: string, avoid: string, auto = false): string[] {
  if (auto) {
    const rank = (k: string) => [tierOf(k) === "fast" ? 0 : 1, vendorOf(k) === exclude ? 1 : 0, k === avoid ? 1 : 0, profileOf(k).cost];
    const fits = allowed.filter((k) => !CREDIT.test(k) && !codeOnly(k) && tierOf(k) !== "strong").map((k) => ({ k, r: rank(k) }));
    return fits.sort((a, b) => a.r.reduce((d, v, i) => d || v - b.r[i], 0)).slice(0, 1).map((x) => x.k);
  }
  const order: Tier[] = ["balanced", "strong", "fast"], max = 2;
  const byProv = new Map<string, string[]>();
  for (const k of allowed.filter((x) => !orchestratorOnly(x))) {
    const p = vendorOf(k);
    byProv.set(p, [...(byProv.get(p) ?? []), k]);
  }
  const best = (ks: string[]) => order.map((t) => ks.find((k) => tierOf(k) === t && k !== avoid)).find(Boolean) ?? ks.find((k) => k !== avoid) ?? ks[0];
  const others = [...byProv.entries()].filter(([p]) => p !== exclude).map(([, ks]) => best(ks));
  if (others.length) return others.slice(0, max);
  // Chỉ có một hãng: dùng model khác model vừa viết nếu có.
  const own = byProv.get(exclude) ?? [...byProv.values()][0] ?? [];
  return own.length ? [best(own)] : [];
}
// Câu cần dữ liệu mới hoặc địa chỉ web: để lượt đầy đủ có công cụ trả lời.
const FRESH = W("(?<!đánh )giá|tỷ giá|tỉ giá|tin tức|hôm nay|mới nhất|thời tiết|hiện nay|hiện tại|bây giờ|năm nay|kết quả|(?<!du )lịch(?! sử)|latest|news|today|price|weather|current|score");
const LONG_WORK = W("thông cáo|fanpage|mô tả công việc|press release|job description|bản đề xuất|cv|resume|cover letter|sơ yếu lý lịch|báo cáo|report|hợp đồng|đề xuất|proposal|kế hoạch|kịch bản|sách|ebook|tệp|file|word|pdf|excel|docx|artifact|tiểu luận|luận văn|thuyết trình|tài liệu|cẩm nang|handbook|landing|seo");
const LONG_WORK_FOLD = W("thong cao|fanpage|mo ta cong viec|so yeu ly lich|bao cao|hop dong|de xuat|ke hoach|kich ban|sach|tep|tieu luan|luan van|thuyet trinh|tai lieu|cam nang");
const LOOKUP = W("^(?:(?:hãy|giúp|giùm|hộ|cho|mình|tôi|em|làm ơn|please|can you|could you)[\\s,]+)*(?:tìm|tra|tra cứu|mở|search|look up|find|open|google)");
const LOOKUP_FOLD = W("^(?:(?:hay|giup|gium|ho|cho|minh|toi|em|lam on)[\\s,]+)*(?:tim|tra|tra cuu|mo)");
// ---- xin ảnh ----
// Xin ảnh phải tới lượt có công cụ (generate_image): đường nhanh không có công cụ nào. Biểu đồ, sơ đồ vẫn là việc dựng bằng code. Hỏi cách làm, hỏi nghĩa từ thì không phải xin ảnh.
const IMG_CHART = W("biểu đồ|đồ thị|sơ đồ|lưu đồ|mindmap|flowchart|chart|graph|diagram|bieu do|do thi|so do|luu do");
const IMG_ASK = W("(?:vẽ|tạo|làm(?! (?:thế|sao|gì|như|cách|ơn|việc|quen))|thiết kế|dựng|sinh|generate|create|make|draw|design|paint|sketch|render)(?:(?![.?!\\n]).){0,40}?(?:ảnh(?! hưởng)|hình ảnh|hình minh h(?:ọa|oạ)|hình vẽ|hình nền|(?<!cạnh )tranh(?! luận| chấp| cử| thủ| giành| đấu)|logo|poster|banner|image|picture|photo|illustration|artwork|wallpaper|avatar|sticker)");
// Đầu câu nhờ: "vẽ con mèo", "giúp mình vẽ", "bạn có thể vẽ". Chữ "vẽ" trần chỉ là xin ảnh ở đây: "bài thơ về họa sĩ vẽ tranh", "lớp học vẽ" là chuyện khác.
const IMG_LEAD = "(?:(?:hãy|giúp|giùm|hộ|cho|mình|tôi|tớ|em|anh|chị|bạn|làm ơn|muốn|cần|xin|nhờ|thử|đang|có thể|sẽ|bây giờ|giờ|rồi|vậy|thì|please|can you|could you|would you|i want to|i'd like to|i need to|let's|let us|help me|just|now)[\\s,]+)*";
const IMG_LEAD_FOLD = "(?:(?:hay|giup|gium|ho|cho|minh|toi|to|em|anh|chi|ban|lam on|muon|can|xin|nho|thu|dang|co the|se|bay gio|gio|roi|vay|thi)[\\s,]+)*";
const IMG_DRAW = new RegExp(`^${IMG_LEAD}(?:vẽ(?! (?:ra|nên|vời))|draw(?! (?:a |the )?conclusions?)(?=\\s)|paint (?:a|an|me)(?![\\p{L}\\p{N}]))`, "iu");
const IMG_ASK_FOLD = new RegExp(`^${IMG_LEAD_FOLD}(?:(?:tao|ve|lam|thiet ke|dung)(?: (?:giup|ho|cho|minh|toi|em|mot|1|cai|buc|tam|con))* (?:anh|hinh anh|hinh minh hoa|hinh ve|hinh nen|tranh|logo|poster|banner)(?![\\p{L}\\p{N}])|ve (?:mot|1|cho|giup|ho|con|cai|buc|tam)(?![\\p{L}\\p{N}]))`, "iu");
// Câu mở đầu bằng việc khác thì "vẽ", "tạo ảnh" trong đó chỉ là nội dung: "viết email mời học vẽ", "dịch câu: vẽ con mèo", "viết prompt để tạo ảnh".
const IMG_OTHER = new RegExp(`^${IMG_LEAD}(?:viết|soạn|dịch|tóm tắt|tóm lược|giải thích|phân tích|kể|đọc|write|compose|translate|summari[sz]e|explain|analy[sz]e|tell)(?![\\p{L}\\p{N}])`, "iu");
const IMG_OTHER_FOLD = new RegExp(`^${IMG_LEAD_FOLD}(?:viet|soan|dich|tom tat|giai thich|phan tich|ke|doc)(?![\\p{L}\\p{N}])`, "iu");
// "vẽ biểu đồ", "vẽ sơ đồ" là việc dựng bằng code, có công cụ: không đi đường nhanh, không dùng generate_image.
const DRAW_CHART = W("(?:vẽ|ve|draw|plot|tạo|tao|create|make)(?:(?![.?!\\n]).){0,30}?(?:biểu đồ|đồ thị|sơ đồ|lưu đồ|mindmap|flowchart|chart|graph|diagram|bieu do|do thi|so do|luu do)");
// Danh từ tự nó đã là xin ảnh khi câu ngắn ("logo cho quán cà phê", "poster sự kiện").
const IMG_NOUN = W("hình minh h(?:ọa|oạ)|ảnh minh h(?:ọa|oạ)|ảnh bìa|ảnh đại diện|ảnh quảng cáo|ảnh sản phẩm|logo|poster|illustration|wallpaper");
const IMG_NOUN_FOLD = W("hinh minh hoa|anh minh hoa|anh bia|anh dai dien|anh quang cao|anh san pham");
// Hỏi cách làm, hỏi nghĩa thì không phải xin ảnh. Không dùng HOWTO, QUESTION ở đây: chữ trần "cách", "ai", "gì", "mấy" có trong mô tả ảnh ("phong cách anime", "tranh AI", "mấy con mèo"), chỉ tính khi đúng là câu hỏi.
const IMG_HOW = W("làm sao|làm thế nào|thế nào|như thế nào|là gì|là ai|là sao|nghĩa là|có nên|tại sao|vì sao|ở đâu|bao nhiêu|bao giờ|khi nào|lúc nào|(?<!phong )cách (?:nào|để|mà|tạo|vẽ|làm|thiết kế|dùng|sử dụng|sinh|dựng|viết|chỉnh|sửa)|(?:do|bởi|của) ai(?! đó)|gì\\s*\\??\\s*$|mấy (?:giờ|tuổi|ngày|tháng|năm)|how (?:to|do|does|did|can|should|much|many)|what|where|who|when|why|which|whose|should i");
const IMG_HOW_FOLD = W("lam sao|lam the nao|the nao|la gi|la ai|la sao|nghia la|co nen|tai sao|vi sao|o dau|bao nhieu|bao gio|khi nao|luc nao|may gio|(?<!phong )cach (?:nao|de|ma|tao|ve|lam|thiet ke|dung|su dung|sinh|viet|chinh|sua)|(?:do|boi|cua) ai(?! do)");
const imgQuestion = (ins: string) => IMG_HOW.test(ins) || /^ai (?:đã|là|vẽ|tạo|thiết kế|làm)(?![\p{L}\p{N}])/iu.test(ins) || (noMarks(ins) && IMG_HOW_FOLD.test(ins));
const wantsImageIns = (ins: string) => {
  if (!ins || IMG_CHART.test(ins) || imgQuestion(ins) || IMG_OTHER.test(ins)) return false;
  const bare = noMarks(ins);
  if (bare && IMG_OTHER_FOLD.test(ins)) return false;
  return IMG_ASK.test(ins) || IMG_DRAW.test(ins) || (bare && IMG_ASK_FOLD.test(ins)) || (ins.length <= 80 && (IMG_NOUN.test(ins) || (bare && IMG_NOUN_FOLD.test(ins))));
};
/** Người dùng đang xin tạo ảnh (có dấu hay không dấu); dùng cho định tuyến, không phân loại nội dung dán vào. */
export const wantsImage = (text: string) => { const w = splitAsk(text).ins.toLowerCase(); return wantsImageIns(stripHead(w) || w); };
/**
 * Câu rõ ràng không cần công cụ: trò chuyện thật, hoặc câu hỏi kiến thức / ngôn ngữ ngắn, dễ, không có tệp, không cần dữ liệu mới, không phải sức khỏe, pháp lý, tài chính.
 * Những câu này đi đường nhanh: hướng dẫn hệ thống rất ngắn, không cầu nối MCP, không mục lục skill (chatengine.ts). Đoán sai không mất gì: model báo cần công cụ thì chạy lại lượt đầy đủ.
 */
export function needsNoTools(q: RouteInput): boolean {
  // Dấu "#…", "[…:…]" là lệnh hoặc nhãn người dùng gõ có chủ đích: để lượt đầy đủ xử lý.
  if (q.attachments || q.images || q.files || q.docChars || q.studio || /(?:^|\s)#\w|\[\w+:/.test(q.text)) return false;
  const r = readOf(q), a = splitAsk(q.text);
  if (r.retry || r.stakes || a.code || a.trace || wantsImage(q.text)) return false;
  // Nêu connector, Composio hay ứng dụng đã nối ("Notion của mình có gì mới?"): đường nhanh không có công cụ của
  // connector, cũng không có nút kết nối lại khi connector mất đăng nhập.
  if (namesConnector(q.text, q.apps)) return false;
  // Nhờ tìm, mở, tra: cần công cụ web, đừng để model nỗ lực thấp tự quyết.
  if (LOOKUP.test(stripHead(a.ins.toLowerCase())) || (noMarks(a.ins) && LOOKUP_FOLD.test(stripHead(a.ins.toLowerCase())))) return false;
  if (r.task === "chat" && !r.follow) return true;
  const ins = a.ins.toLowerCase();
  if (!ins || ins.length > 200 || a.content >= 500 || /https?:|www\./.test(q.text) || FRESH.test(ins)) return false;
  if (["qa", "language", "translate"].includes(r.task)) return r.score <= 0;
  // Viết ngắn (email, thư, thơ, caption) và phép tính nhỏ cũng không cần công cụ: đó là phần lớn câu mỗi ngày, trước đây mỗi câu là một lần khởi động CLI, cầu nối MCP và cả bộ hướng dẫn.
  // Tài liệu nghiêm túc và thứ có skill riêng thì giữ lượt đầy đủ; đoán sai thì model báo cần công cụ và Synchro chạy lại lượt đầy đủ.
  return (r.task === "write" || r.task === "reason") && r.score <= 1 && !LONG_WORK.test(ins) && !(noMarks(ins) && LONG_WORK_FOLD.test(ins));
}
/** Mức nỗ lực tự động cho một yêu cầu khi người dùng để effort "Tự động" (model chọn tay hay chế độ Tự động đều dùng). */
export const autoEffort = (q: RouteInput): AutoEffort => {
  const r = readOf(q), e = effortFor(r.score, r.task, r.think);
  return r.design ? atLeastHigh(e) : e;
};
