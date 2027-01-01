// Ô tìm trong Cài đặt: tên từng dòng cài đặt theo mục, để gõ "mật khẩu" ra đúng chỗ thay vì danh sách trống. Tên dòng viết như chữ gốc trong settings.tsx
// (tests/api/settings-index.test.mjs đối chiếu); từ khóa thêm cho những việc người dùng hay gọi tên khác.
export const SETTINGS_INDEX: Record<string, { rows: string[]; also?: string[] }> = {
  General: {
    rows: [
      "Theme", "Chat font", "Transcript text size", "Backdrop", "Motion", "Transcript width", "Language", "Voice", "Speed",
      "Response completions",
    ],
    also: ["dark mode", "giao diện tối", "ngôn ngữ", "phông chữ", "thông báo", "giọng nói", "notifications", "hình nền", "nền động"],
  },
  Account: { rows: ["Profile photo", "Full name", "What should Synchro call you?", "Date of birth", "What best describes your work?", "Email", "Sign-in methods", "Log out of all devices", "Delete your account", "Account ID", "Password", "Two-step verification", "Passkeys"], also: ["mật khẩu", "quên mật khẩu", "forgot password", "đăng xuất", "ảnh đại diện", "xóa tài khoản", "phiên đăng nhập", "active sessions", "bảo mật", "security", "khóa truy cập", "passkey", "vân tay", "fingerprint", "xác minh hai bước", "2FA"] },
  Privacy: { rows: ["Export data", "Download everything on the server", "Shared chats", "Uploaded files", "Your feedback", "Memory preferences", "Privacy policy", "Terms of Service"], also: ["xuất dữ liệu", "chia sẻ", "tệp đã tải lên", "điều khoản"] },
  Capabilities: {
    rows: [
      "Artifacts", "AI-powered artifacts", "Inline visualizations", "Critic council", "Browser control",
      "Code execution and file creation", "Allow network egress", "Reach the whole public web", "Your Mac",
    ],
    also: ["biểu đồ", "chạy code", "hội đồng phản biện", "Synchro Desktop", "máy Mac", "terminal"],
  },
  "This Mac": {
    rows: [
      "Ask before acting", "Allow from your other devices", "Remembered permissions", "Folders", "Activity",
      "Open at login", "Hide Dock icon", "Quick ask shortcut", "Pause shortcut", "Updates",
    ],
    also: ["Synchro Desktop", "máy Mac", "thư mục", "hoạt động", "cập nhật", "hỏi trước", "phím tắt"],
  },
  Usage: { rows: [], also: ["mức dùng", "hạn mức", "giới hạn", "limits", "token"] },
  Brain: {
    rows: ["Include sensitive topics in memory", "Import memory from other AI providers"],
    also: ["bộ nhớ", "bộ não", "memory", "ký ức"],
  },
  Providers: { rows: [], also: ["Claude", "ChatGPT", "Gemini", "Grok", "gói", "plan", "đăng nhập gói", "khóa API", "API key", "model"] },
  // Hai mục dưới là trang riêng (hashnav.ts settingsPage): ô tìm vẫn ra, bấm thì đóng Cài đặt và mở trang đó.
  "Skill Hub": { rows: [], also: ["skill", "kỹ năng", "thư viện", "plugin", "library"] },
  Connectors: { rows: [], also: ["connector", "kết nối", "MCP"] },
  Extension: {
    rows: [
      "Browser control", "Kết nối Web và Desktop", "Ưu tiên Chrome của bạn", "Tiện ích Synchro",
      "Thêm trình duyệt", "Nhóm tab Synchro", "Mọi tab đang mở", "Hoạt động gần đây", "Keep cookies", "Clear browsing data", "Ask before using new sites",
      "Allowed and blocked sites",
    ],
    also: ["Chrome", "Edge", "Brave", "trình duyệt", "browser", "tiện ích", "ghép nối", "pair", "mã ghép nối", "cookie"],
  },
  // Hai mục Báo lỗi viết chữ gốc tiếng Việt (bugreportui.tsx, buginbox.tsx): dòng ở đây là chữ đúng như trên trang.
  "Report a bug": {
    rows: ["Đính kèm thông tin kỹ thuật", "Báo cáo đã gửi"],
    also: ["báo lỗi", "lỗi", "bug", "góp ý", "phản hồi", "feedback", "ảnh chụp màn hình", "screenshot", "ảnh lỗi",
      "sự cố", "problem"],
  },
  "Bug reports": {
    rows: [],
    also: ["báo lỗi", "lỗi", "bug", "góp ý", "phản hồi", "feedback", "hộp thư", "inbox", "ảnh lỗi", "screenshot"],
  },
  "Shared models and keys": {
    rows: ["Model picker", "Default model", "Usage limits", "AI voice credit per day", "Replicate images per day",
      "Other shared API keys", "New models", "CLI updates", "Test a model"],
    also: ["ElevenLabs", "Replicate", "khóa API", "API key", "bảng giá", "hạn mức", "admin", "quản trị"],
  },
  Administrator: { rows: ["Users", "Access", "Sign-in", "New sign-ups", "Audit log"], also: ["quản trị", "người dùng", "users", "admin"] },
};

const folded = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

/** Dòng cài đặt khớp từ khóa: so với chữ gốc, chữ đang hiện (lb: dịch theo ngôn ngữ giao diện) và từ khóa thêm, không cần gõ dấu. Trả về mỗi mục các dòng khớp; khớp tên mục hay từ khóa của mục thì rows rỗng. */
export function searchSettings(q: string, tabs: string[], lb: (s: string) => string): { tab: string; rows: string[] }[] {
  const w = folded(q.trim());
  if (!w) return tabs.map((tab) => ({ tab, rows: [] }));
  const hit = (s: string) => folded(s).includes(w) || folded(lb(s)).includes(w);
  return tabs.flatMap((tab) => {
    const x = SETTINGS_INDEX[tab];
    const rows = (x?.rows ?? []).filter(hit);
    return rows.length || hit(tab) || x?.also?.some(hit) ? [{ tab, rows }] : [];
  });
}
