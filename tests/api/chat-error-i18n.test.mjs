// Mọi câu lỗi và dòng báo mà một lượt chat trả được phải đọc được trên giao diện tiếng Anh. Trên máy chủ thật, người
// dùng tiếng Anh chỉ thấy "The model reported an error": câu của máy chủ không có trong từ điển nên thẻ lỗi che nó đi.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 400));
};
const { chaterror: E, "i18n-dict": D, stall: ST, llmcall: LC, limitmsg: LM, "ai/errors": ER } =
  await loadTs(["chaterror", "i18n-dict", "stall", "llmcall", "limitmsg", "ai/errors"]);
const VI = new RegExp("[ăâđêôơưàảãạáằẳẵặắầẩẫậấèẻẽẹéềểễệếìỉĩịíòỏõọóồổỗộốờởỡợớùủũụúừửữựứỳỷỹỵý]", "i");
// Cùng thứ tự tra của tr(): câu nguyên văn trước, rồi các luật.
const en = (t) => {
  if (Object.prototype.hasOwnProperty.call(D.VI2EN, t)) return D.VI2EN[t];
  for (const [re, f] of D.RULES_EN) { const m = t.match(re); if (m) return f(m); }
  return t;
};
/** Câu người dùng tiếng Anh thấy trên thẻ lỗi. */
const card = (raw) => en(E.chatError(raw, (s) => E.isForeign(s, en(s), "en")).text);

const PLANS = ["Claude", "ChatGPT", "Antigravity", "Grok"];
const each = (f) => PLANS.map(f);
const friendly = [
  "prompt is too long", "unknown model gpt-x", "ECONNRESET", "internal server error", "argument list too long",
  "API error (status 403 Forbidden): permission-denied: I'm sorry, I can't help with that request.",
].map((m) => ER.friendlyError(m, "Grok"));
const ERRS = [
  ...friendly, LC.NET_LOST, ST.EMPTY_ERR, LC.REFUSED,
  ...[[400, "bad"], [401, "x"], [402, "x"], [404, "x"], [413, "x"], [429, "slow down"], [503, "down"],
    [529, "Overloaded"]].map(([s, m]) => LC.vendorSay(new LC.HttpErr(s, m, { kind: "vendor" }))),
  ST.deniedError(["mcp_synchro_run_code", "mcp_tool"]), ST.deniedError(["run_command"]),
  ...each((p) => `Gói ${p} của bạn chưa có Claude Code.`),
  ...each((p) => `Gói ${p} của bạn đã hết hạn mức.`),
  ...each((p) => `Opus 5.5 đã hết hạn mức. Các model khác của gói ${p} vẫn dùng được.`),
  ...each((p) => `Phiên đăng nhập gói ${p} không còn hợp lệ. Đăng nhập lại ở Cài đặt → Providers.`),
  ...each((p) => `Bạn chưa đăng nhập gói ${p}. Đăng nhập ở Cài đặt → Providers.`),
  ...each((p) => `${p} CLI chưa được cài trên máy chủ. Quản trị viên cài ở Cài đặt → Providers.`),
  ...each((p) => `${p} đang giới hạn tốc độ hoặc quá tải. Hãy thử lại sau ít phút hoặc chọn model khác.`),
  ...each((p) => `${p} đang giới hạn tốc độ hoặc quá tải. Hãy thử lại sau 30 giây hoặc chọn model khác.`),
  ...each((p) => `${p} không phản hồi sau 90 giây. Hãy thử lại hoặc chọn model khác.`),
  ...each((p) => `${p} không có tiến triển trong 5 phút. Hãy nhắn "tiếp tục" hoặc chọn model khác.`),
  ...each((p) => `Một lượt ${p} khác của tài khoản này đang chạy lâu nên lượt này chưa bắt đầu được. `
    + "Hãy thử lại sau khi lượt đó xong hoặc chọn model khác."),
  ...each((p) => `Không nối được công cụ của Synchro với ${p} nên lượt này chưa chạy. `
    + "Hãy thử lại hoặc chọn model khác."),
  ...each((p) => `Không chuyển được tệp đính kèm cho ${p}: EACCES: permission denied`),
  "Hạn mức model Claude / GPT trong gói Google (Antigravity) đã hết. Model Gemini của gói vẫn dùng được.",
  "Codex định chạy lệnh trực tiếp trên máy chủ nên Synchro đã dừng lượt này để bảo vệ dữ liệu. Hãy nhắn lại, "
    + "hoặc dùng model khác.",
  "Không chuẩn bị được cấu hình công cụ cho Claude Code: ENOSPC", "Không chuyển được hướng dẫn cho Claude Code: ENOSPC",
  "Không chuẩn bị được cấu hình công cụ cho Codex: ENOSPC", "Không chuyển được tin nhắn cho Grok: ENOSPC",
  "Claude từ chối đăng nhập (401): phiên đăng nhập không còn hợp lệ. Đăng nhập lại trong Cài đặt → Providers.",
  "CLI claude chưa được cài trên máy chủ.", "Codex báo lỗi.", "Gói subscription báo lỗi.",
  "Các gói đã kết nối đều đã hết hạn mức.", "Máy chủ đang bận. Hãy thử lại sau ít phút.",
  "Kết nối tới model bị ngắt giữa chừng.", "Yêu cầu chờ duyệt đã hết hạn. Hãy gửi lại tin nhắn.",
  "Model này từ chối làm tiếp yêu cầu (bộ lọc an toàn của hãng: cyber). Hãy chọn model khác hoặc diễn đạt lại.",
  "Khóa API bị từ chối (401): invalid x-api-key", "Khóa API đã hết số dư, cần nạp thêm ở trang của nhà cung cấp "
    + "(402): no credit", "Không tìm thấy model hoặc địa chỉ API (404): model: x",
  "Nhà cung cấp đang giới hạn lượt gọi hoặc hết hạn mức (429): slow down",
  "Synchro chưa được kết nối với model nào. Quản trị viên cần nhập khóa API ở Cài đặt → Providers.",
  "Model này mới ra và Synchro chưa thử xong nên chưa dùng được. Hãy chọn model khác.",
  "Model này không còn dùng được (khóa API của nhà cung cấp đã bị gỡ). Hãy chọn model khác.",
  "Tài khoản của bạn chưa được dùng model nào. Hãy liên hệ quản trị viên.", "Thiếu tin nhắn của người dùng.",
  "Nội dung gửi tới model không hợp lệ.", "Artifact dùng AI đang tắt. Bật trong Cài đặt → Khả năng.",
  "Quản trị viên chưa cho phép tài khoản của bạn dùng Levitate.", E.GENERIC_ERR, E.FOREIGN_ERR,
];
console.log("1. Câu lỗi: giao diện tiếng Anh thấy lý do thật, không còn chữ Việt, không thành câu chung");
const hidden = en(E.FOREIGN_ERR);
for (const t of new Set(ERRS)) {
  const c = card(t), real = t === E.FOREIGN_ERR || t === E.GENERIC_ERR || c !== hidden;
  ok(typeof t === "string" && real && !VI.test(c), `${String(t).slice(0, 70)} → ${c.slice(0, 80)}`, c);
}

console.log("2. Dòng tiến trình và lời báo đổi model");
const WHY = ["từ chối nội dung này", "trả lời rỗng", "không có trong gói của bạn", "đã hết hạn mức",
  "đang giới hạn tốc độ", "cần đăng nhập lại", "đang chạy lượt khác", "không phản hồi", "đang gặp lỗi"];
const reset = LM.planResetMsg("plan", "Claude", Date.now() + 3_600_000);
for (const w of WHY) for (const t of [
  `Grok 4.7 ${w}, chuyển sang GPT-6.1 Sol`, `Grok 4.7 ${w}, chuyển phần còn lại sang GPT-6.1 Sol`,
  `Grok 4.7 ${w}, nên Synchro đã trả lời bằng GPT-6.1 Sol.`,
]) ok(!VI.test(en(t)) && /Grok 4\.7/.test(en(t)) && /GPT-6\.1 Sol/.test(en(t)), en(t), t);
const withReset = en(`Opus 5.5 đã hết hạn mức, nên Synchro đã trả lời bằng GPT-6.1 Sol. ${reset}`);
ok(!VI.test(withReset), withReset, withReset);
for (const t of ["Mất kết nối tới model khi đang viết, Synchro đang nối lại",
  "Máy chủ vừa khởi động lại, Synchro đang chạy lại lượt này",
  "Synchro đang làm việc đã duyệt, kết quả vào Autopilot.",
  "Mất kết nối tới ChatGPT giữa chừng, Synchro đang nối lại để làm tiếp",
  "Claude im lặng quá lâu giữa chừng, Synchro nhắc làm tiếp trong cùng phiên",
  "Dùng model khác: {name}", "Dùng Tự động", "Thử lại bằng Tự động", "Thử lại"]) ok(!VI.test(en(t)), en(t), t);

console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
