// Bản dịch cho sổ model tự cập nhật: Cài đặt → Providers → New models (chữ gốc tiếng Anh), thông báo và lỗi của máy chủ (chữ gốc tiếng Việt),
// nhãn "Mới" và đội hình theo bậc ở bộ chọn model, lời báo khi model đã chọn bị hãng gỡ.
export const MODELS_EN2VI: Record<string, string> = {
  "New models": "Model mới", "Claude plan": "Gói Claude", "ChatGPT plan": "Gói ChatGPT", "Gemini plan": "Gói Gemini", "Grok plan": "Gói Grok",
  "Claude API": "Claude API", "ChatGPT API": "ChatGPT API", "Gemini API": "Gemini API", "Grok API": "Grok API", "DeepSeek API": "DeepSeek API",
  "Waiting for test": "Chờ thử", "Test failed, retrying": "Thử chưa đạt, sẽ thử lại", "In use": "Đang dùng", "Superseded": "Đã có bản mới hơn", "Removed by provider": "Hãng đã gỡ",
  "Text": "Chữ", "Tools": "Công cụ", "Images": "Ảnh", "Hidden": "Đã ẩn", "New": "Mới", "Pinned": "Đã ghim",
  "First seen": "Thấy lần đầu", "Released": "Ra mắt", "Replaced by": "Thay bằng", "Next try": "Thử lại", "Tested": "Đã thử",
  "Test again": "Thử lại", "Use now": "Dùng ngay", "Pin": "Ghim", "Unpin": "Bỏ ghim", "Show": "Hiện", "Hide": "Ẩn", "Remove from list": "Xóa khỏi danh sách",
  "New models found. Results are listed below": "Đã thấy model mới. Kết quả ở bên dưới", "No new models since the last check": "Không có model mới kể từ lần kiểm tra trước",
  "Add new models automatically": "Tự thêm model mới",
  "When a provider releases a model, Synchro tests it with one short message, one tool call and one image, then shows it with a New label. Auto picks the newest model of each line; the previous one stays as a fallback.":
    "Khi hãng ra mắt model, Synchro thử nó bằng một câu ngắn, một lần gọi công cụ và một ảnh, rồi hiện nó với nhãn Mới. Chế độ Tự động chọn bản mới nhất của mỗi dòng; bản trước vẫn là dự phòng.",
  ". Synchro checks every 6 hours.": ". Synchro tự kiểm tra mỗi 6 giờ.", "Synchro checks every 6 hours.": "Synchro tự kiểm tra mỗi 6 giờ.",
  "Check now": "Kiểm tra ngay", "Checking…": "Đang kiểm tra…", "Recent changes": "Thay đổi gần đây", "Providers": "Nhà cung cấp",
  "No new models yet. Models found here are tested before anyone can use them.": "Chưa có model mới. Model thấy ở đây được thử trước khi ai đó dùng được.",
};
export const MODELS_VI2EN: Record<string, string> = {
  // Thanh trượt mức nỗ lực (ui/efforttrack.tsx).
  "Tối thiểu": "Min",
  "Gần như không suy nghĩ, trả lời nhanh nhất": "Almost no thinking, fastest replies",
  "Nhanh, ít tốn hạn mức, hợp câu hỏi đơn giản": "Fast and light on your limits, for simple questions",
  "Cân bằng chất lượng, tốc độ và hạn mức": "Balances quality, speed and usage",
  "Suy nghĩ kỹ cho việc khó, chậm và tốn hạn mức hơn": "Thinks hard on difficult work, slower and uses more",
  "Cho việc dài nhiều bước, tốn hạn mức hơn nhiều": "For long, multi-step work, uses much more",
  "Suy nghĩ hết mức: chậm nhất, tốn hạn mức nhất": "Full depth: slowest and uses the most",
  "Suy nghĩ rất sâu: chậm và tốn nhiều hạn mức": "Very deep thinking: slow and uses a lot",
  "Sâu hơn Tối đa, tốn hạn mức hơn hẳn mọi mức khác": 
    "Deeper than Max, uses far more of your limits than any other level",
  "Cho việc rất dài, trên 30 phút, tốn nhiều hạn mức": "For very long work, over 30 minutes, uses a lot",
  "Đáp nhanh, hợp trò chuyện và viết code thường ngày": "Quick replies, good for chat and everyday coding",
  "Cân bằng độ sâu và tốc độ, hợp đa số việc phức tạp": "Balances depth and speed, good for most complex work",
  "Suy luận sâu nhất của Gemini, khi mức Cao chưa đủ": "Gemini's deepest reasoning, for when High isn't enough",
  "Suy luận sâu nhất của Grok, chậm hơn hẳn": "Grok's deepest reasoning, noticeably slower",
  "Mức thường dùng của DeepSeek, suy nghĩ kỹ": "DeepSeek's usual level, thinks carefully",
  "Mức cao nhất model được chọn có, tốn hạn mức nhất": "The highest level the chosen model has, uses the most",
  "Model này không có mức nỗ lực để chọn.": "This model has no effort levels to choose from.",
  "Model này luôn chạy ở mức {level}.": "This model always runs at {level} effort.",
  "Quản trị viên giới hạn model này tối đa ở mức {level}.":
    "Your administrator limits this model to {level} effort at most.",
  "Quản trị viên đã khóa các mức của model này.": "Your administrator has locked this model's effort levels.",
  "Mới": "New", "Hãng vừa ra mắt, Synchro đã thử và cho dùng": "Just released by the provider; Synchro tested it and turned it on",
  // Đội hình model theo bậc ở bộ chọn model (ui/modellist.tsx).
  // Chữ ngắn dịch theo ngữ cảnh (trc): bộ dịch trang không đổi nhầm chữ trùng ở chỗ khác.
  "Xem tất cả model": "Show all models", "Model khác ‹bộ chọn model›": "Other models",
  "Qua Antigravity ‹bộ chọn model›": "Via Antigravity", "Hãng khác ‹bộ chọn model›": "Other providers",
  "Không tìm thấy model này trong sổ.": "This model isn't in the registry.", "Model này không ở trạng thái chờ.": "This model isn't waiting.",
  "Không có khóa API cho nhà cung cấp này.": "There's no API key for this provider.", "Hãng từ chối mọi cách gọi thử.": "The provider rejected every test call.",
  "Model trả lời rỗng.": "The model replied with nothing.", "Model không gọi công cụ khi được yêu cầu.": "The model didn't call the tool when asked.",
  "Model chỉ đọc chữ, ảnh sẽ được thay bằng ghi chú.": "The model reads text only; images will be replaced with a note.", "Không đạt.": "Didn't pass.",
  "Thao tác không hợp lệ.": "Invalid action.", "Chỉ xóa được model hãng đã gỡ.": "Only models the provider removed can be deleted.",
  "Model này mới ra và Synchro chưa thử xong nên chưa dùng được. Hãy chọn model khác.": "This model was just released and Synchro hasn't finished testing it, so it can't be used yet. Choose another model.",
  // Bộ chọn model của Synchro Code (shared/codemodels.ts): agent viết code của hãng trước, model thường khi chưa có.
  "Gói {plan} của bạn chưa có {agent} nên Code dùng model thường.":
    "Your {plan} plan doesn't include {agent}, so Code uses the regular models.",
  "Chưa đăng nhập gói {plan} có {agent} nên Code dùng model thường.":
    "You're not signed in to a {plan} plan that includes {agent}, so Code uses the regular models.",
  "Đăng nhập gói {plan} có {agent} để dùng agent này.": "Sign in to a {plan} plan that includes {agent} to use it.",
  "Hãng chưa có model riêng cho code, đây là model thường.":
    "This provider has no dedicated coding model; these are its regular models.",
  "Hãng đã gỡ {missing} nên lượt này dùng {model}.": "The provider removed {missing}, so this turn uses {model}.",
  "{missing} cần bản CLI mới hơn nên lượt này dùng {model}.":
    "{missing} needs a newer CLI version, so this turn uses {model}.",
  "Gói {plan} của bạn chưa có {missing} nên lượt này dùng {model}.":
    "Your {plan} plan doesn't include {missing}, so this turn uses {model}.",
};
const STEP_EN: Record<string, string> = { "chữ": "text", "công cụ": "tools", "ảnh": "images" };
const stepsEn = (s: string) => s.replace(/(chữ|công cụ|ảnh) (✓|✗)/g, (_, w, k) => `${STEP_EN[w]} ${k}`)
  .replaceAll("model của gói, CLI chính chủ chạy", "plan model, run by the provider's own CLI")
  .replaceAll("chỉ có ở gói của thành viên khác, gói của bạn chưa có", "only in another member's plan, not in yours")
  .replaceAll("chỉ hiện ở Levitate", "shown only in Levitate")
  .replaceAll("chưa hiện: màn hình chính đang giới hạn model (Cài đặt → Providers)",
    "not shown yet: the main screen is limited to chosen models (Settings → Providers)");
export const MODELS_RULES_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Synchro đã thêm model mới: (.+)$/, (m) => `Synchro added new models: ${m[1]}`],
  [/^Model mới chưa dùng được: (.+)$/, (m) => `New models not ready yet: ${m[1]}`],
  [/^([\s\S]+)\nModel mới đã hiện ở bộ chọn model với nhãn Mới, chế độ Tự động ưu tiên bản mới nhất của mỗi dòng\.$/, (m) => `${stepsEn(m[1])}\nThe new models now show in the model picker with a New label, and Auto prefers the newest model of each line.`],
  [/^([\s\S]+)\nSynchro sẽ tự thử lại sau; chat không dùng các model này cho tới khi đạt\.$/, (m) => `${stepsEn(m[1])}\nSynchro will try again later; chats won't use these models until they pass.`],
  [/^(.+) không còn dùng được nên Synchro đã chuyển sang (.+)$/, (m) => `${m[1]} is no longer available, so Synchro switched to ${m[2]}`],
  [/^(.+) đã có bản mới hơn nên Synchro đã chuyển sang (.+)$/, (m) => `${m[1]} has a newer version, so Synchro switched to ${m[2]}`],
  // Tự động ở Synchro Code và lời báo khi gói chưa có agent viết code (máy chủ, ai/subs.ts, agentturn.ts).
  [new RegExp("^Ưu tiên agent và model viết code(?: \\((.*)\\))?: việc dễ dùng model nhanh, "
    + "việc khó dùng model mạnh nhất hợp với việc đó$"),
    (m) => `Prefers coding agents and coding models${m[1] ? ` (${m[1]})` : ""}: quick models for easy `
      + "tasks, the strongest model suited to the job for hard ones"],
  [new RegExp("^Dùng model thường của từng hãng(?: \\((.*)\\))?: "
    + "việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó$"),
    (m) => `Uses each provider's regular models${m[1] ? ` (${m[1]})` : ""}: quick models for easy tasks, `
      + "the strongest model suited to the job for hard ones"],
  // Lời báo đổi model ở nhật ký Autopilot / tự sửa PR (shared/codemodels.ts swapNote), xét trước câu "chưa có …" dưới.
  [/^_?Gói (.+?) của bạn chưa có (.+?) nên lượt này dùng (.+)\.(_?)$/,
    (m) => `${m[4]}Your ${m[1]} plan doesn't include ${m[2]}, so this turn uses ${m[3]}.${m[4]}`],
  [/^_?Hãng đã gỡ (.+?) nên lượt này dùng (.+)\.(_?)$/,
    (m) => `${m[3]}The provider removed ${m[1]}, so this turn uses ${m[2]}.${m[3]}`],
  [/^_?(.+?) cần bản CLI mới hơn nên lượt này dùng (.+)\.(_?)$/,
    (m) => `${m[3]}${m[1]} needs a newer CLI version, so this turn uses ${m[2]}.${m[3]}`],
  [/^(.+) không có trong gói của bạn, nên Synchro đã trả lời bằng (.+)\.$/,
    (m) => `${m[1]} isn't included in your plan, so Synchro answered with ${m[2]}.`],
  [/^(.+) không có trong gói của bạn, chuyển sang (.+)$/,
    (m) => `${m[1]} isn't included in your plan, switching to ${m[2]}`],
  [/^Gói (.+?) của bạn chưa có (.+?)\.( Hãy nâng gói hoặc chọn model khác\.)?$/,
    (m) => `Your ${m[1]} plan doesn't include ${m[2]}.${m[3] ? " Upgrade the plan or choose another model." : ""}`],
];
