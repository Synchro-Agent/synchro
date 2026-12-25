// Bản dịch cho Kho kỹ năng, Connectors, Composio, Zapier và GitHub: chữ trên màn hình và mọi câu lỗi máy chủ trả về ở
// phần này (tests/api/connect-errors-i18n.test.mjs kiểm từng câu).
export const CONN_VI2EN: Record<string, string> = {
  // Cài đặt → Sức khỏe hệ thống: cách Synchro tự chọn skill
  "Tự chọn skill": "Automatic skill choice",
  "Theo từ khóa ‹chọn skill›": "By keywords",
  "Theo nghĩa ‹chọn skill›": "By meaning",
  "Chưa có khóa embedding nên Synchro chọn skill theo bảng từ khóa, dễ sót cách diễn đạt lạ.":
    "There is no embedding key, so Synchro picks skills from a keyword table and may miss unusual wording.",
  "Thêm khóa OpenAI hoặc Gemini ở Cài đặt → Providers để chọn theo nghĩa.":
    "Add an OpenAI or Gemini key in Settings → Providers to pick by meaning.",
  "Synchro so nghĩa của yêu cầu với {n} skill đã lập chỉ mục.":
    "Synchro compares the meaning of a request with {n} indexed skills.",
};
export const CONN_RULES_EN: [RegExp, (m: RegExpMatchArray) => string][] = [];
