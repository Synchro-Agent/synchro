// Phiên mẫu cho tests/ui/levitate-fit.mjs: đủ loại nội dung của một luồng hội thoại Levitate (bước công cụ, suy nghĩ,
// tệp đã đổi, danh sách việc, khối code, bảng, checklist, nhóm Orchestra, lời báo) để bố cục được đo trên nội dung
// thật, không phải trên màn trống. Dữ liệu theo CNode (ui/codespace/session.ts), ghi vào máy chủ qua
// /api/code/sessions.

const MD = `## Nguyên nhân

Hàm \`refreshSession\` đọc mốc hết hạn **trước** khi đồng bộ đồng hồ, nên máy lệch giờ bị đăng xuất sớm.

- Đọc mốc theo giờ máy chủ
- Gia hạn khi còn dưới 5 phút
  - chỉ một lượt gia hạn mỗi lúc

\`\`\`ts
// src/auth/session.ts
export async function refreshSession(s: Session, now = serverNow()) {
  if (s.expires - now > 5 * 60_000) return s;
  return await api.post("/session/refresh", { id: s.id });
}
\`\`\`

| Trường hợp | Trước | Sau |
|---|---|---|
| Máy nhanh 10 phút | Đăng xuất | Giữ phiên |
| Hai thẻ cùng mở | Gia hạn hai lần | Gia hạn một lần |

> Bài thử \`session.test.ts\` đã chạy lại và đạt.

- [x] Sửa hàm gia hạn
- [ ] Thêm bài thử cho hai thẻ
`;
const HTML = "Bản demo:\n\n```html\n<button id=\"b\">Bấm</button>\n<script>khongCoHamNay()</script>\n```\n";
const tool = (id, name, input, more = {}) => ({ k: "tool", id, name, input, done: true, ok: true, ...more });
const node = (id, parent, user, more) => ({ id, parent, user, atts: [], ai: "", done: true, mode: "code", ...more });

const team = (now) => ({ v: 1, id: "fit", phase: "done", title: "Đổi trang đăng nhập sang khóa truy cập",
  surface: "code",
  tokens: 48200, usd: 0, started: now - 184_000, ended: now - 4000,
  members: [
    { role: "boss", model: "anthropic/claude-opus-5-5", name: "Opus 5.5", status: "done", tokens: 18200 },
    { role: "staff", model: "openai/gpt-6-astra", name: "GPT-6 Astra", status: "done", tokens: 21400 },
    { role: "manager", model: "google/gemini-3.8-flash", name: "Gemini 3.8 Flash", status: "failed", tokens: 8600 },
  ],
  tasks: [
    { id: "a", title: "Viết màn đăng ký khóa truy cập", role: "staff", model: "openai/gpt-6-astra", name: "GPT-6 Astra",
      status: "done", deps: [], tokens: 12000, ms: 64_000 },
    { id: "b", title: "Kiểm lại luồng khi máy không có khóa", role: "manager", model: "google/gemini-3.8-flash",
      name: "Gemini 3.8 Flash", status: "fail", deps: ["a"], tokens: 8600, ms: 31_000, note: "Bài thử chưa đạt" },
  ],
  log: [{ at: now - 180_000, k: "assign", t: "a", m: "GPT-6 Astra" }, { at: now - 116_000, k: "done", t: "a" },
    { at: now - 50_000, k: "fail", t: "b", note: "Bài thử chưa đạt" }] });

/** Mọi phiên mẫu: { key, id, title, pinned?, archived?, state?, nodes }. now: mốc thời gian của lần chạy. */
export function sampleSessions(now) {
  const at = (h) => now - Math.round(h * 3600_000);
  const steps = [
    { k: "think", text: "Phiên hết hạn sớm khi đồng hồ máy lệch. Xem lại chỗ đọc mốc hết hạn và bài thử hiện có." },
    tool("t1", "read_file", { path: "src/auth/session.ts" }, { summary: "84 dòng", output: "export type Session = …" }),
    tool("t2", "grep", { pattern: "refreshSession", path: "src" }, { summary: "3 kết quả",
      output: "src/auth/session.ts:12\nsrc/app/layout.tsx:40\nsrc/auth/session.test.ts:8" }),
    { k: "text", text: "Mốc hết hạn đang so với giờ của máy người dùng. Mình đổi sang giờ máy chủ." },
    tool("t3", "edit_file", { path: "src/auth/session.ts", old_string: "Date.now()", new_string: "serverNow()" },
      { diff: { path: "src/auth/session.ts", add: 14, del: 6 }, summary: "Đã sửa" }),
    tool("t4", "bash", { command: "npm test -- session", description: "Chạy bài thử phiên đăng nhập" },
      { output: "✓ session.test.ts (6 tests) 412ms\n\nTest Files  1 passed (1)\n     Tests  6 passed (6)" }),
    tool("t5", "write_file", { path: "src/auth/clock.ts", content: "export const serverNow = …" },
      { diff: { path: "src/auth/clock.ts", add: 9, del: 0 }, summary: "Đã tạo" }),
    { k: "text", text: MD },
  ];
  const plan = [{ content: "Đọc mã phiên đăng nhập", status: "completed" }, { content: "Sửa mốc hết hạn",
    status: "completed" }, { content: "Chạy bài thử", status: "completed" }];
  const long = Array.from({ length: 11 }, (_, i) => node(at(30) + i, i ? at(30) + i - 1 : 0,
    `Bước ${i + 1}: tách tệp cấu hình của môi trường ${["thử", "chạy thật", "máy cá nhân"][i % 3]}`,
    { ai: `Đã tách phần cấu hình thứ ${i + 1} và chạy lại bài thử.`, time: at(30 - i) }));
  return [
    { key: "rich", id: at(1), title: "Sửa lỗi phiên đăng nhập hết hạn sớm khi đồng hồ máy bị lệch", pinned: true,
      nodes: [
      node(at(1), 0, "Người dùng bị đăng xuất sớm dù phiên còn hạn. Tìm nguyên nhân và sửa giúp mình.",
        { steps, plan, time: at(1), took: 96_000, usage: { input: 8200, output: 1900 }, skills: ["code-review"] }),
      node(at(1) + 1, at(1), "Viết giúp mình một trang demo nhỏ", { ai: HTML, time: at(0.9) }),
    ] },
    { key: "long", id: at(30), title: "Tách tệp cấu hình", nodes: long },
    { key: "team", id: at(4), title: "Đăng nhập bằng khóa truy cập", nodes: [
      node(at(4), 0, "Đổi trang đăng nhập sang khóa truy cập", { orch: team(now), time: at(4), took: 180_000,
        ai: "Nhóm đã viết xong màn đăng ký khóa. Nhánh kiểm lại chưa đạt, mình giữ mật khẩu làm đường dự phòng." })] },
    { key: "notes", id: at(26), title: "Lời báo", nodes: [
      node(at(26), 0, "Chạy bài thử của repo", { time: at(26), ai: "Mình chỉ trả lời được phần chữ.", noWs: true }),
      node(at(26) + 1, at(26), "Thử lại với workspace", { time: at(25), ai: "Đang đọc cấu hình bài thử",
        stopped: true }),
      node(at(26) + 2, at(26) + 1, "Chạy lại lần nữa", { time: at(24), wsWait: "Workspace đang bận." })] },
    { key: "old", id: at(300), title: "Nâng cấp thư viện biểu đồ", archived: true,
      nodes: [node(at(300), 0, "Nâng thư viện biểu đồ", { ai: "Đã nâng và chạy lại bài thử.", time: at(300) })] },
    { key: "blocked", id: at(52), title: "Dọn ảnh cũ trong kho", state: "blocked",
      nodes: [node(at(52), 0, "Dọn ảnh cũ", { ai: "Có 14 ảnh không còn dùng.", time: at(52) })] },
  ];
}
