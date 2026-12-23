# Kiến trúc Synchro

Trang này trả lời: một việc chạy qua những tệp nào, và mã mới nên đặt ở đâu. Danh sách thư mục nằm ở `README.md`, cách
vận hành ở `docs/van-hanh.md`, biến môi trường ở `docs/bien-moi-truong.md`.

## Các tiến trình

| Tiến trình | Mã | Việc |
|---|---|---|
| Web (Next.js, Node 22) | `app/`, `server/`, `ui/` | Giao diện, API, lượt model, bộ hẹn giờ. Production có hai màu, chỉ một màu là tiến trình chính (`server/role.ts`). |
| Dịch vụ workspace | `workspace/agent.mjs` | Container riêng của từng tài khoản: terminal, tệp, git, trình duyệt. Web gọi qua `server/workspace.ts`. |
| CLI của gói đăng ký | `server/ai/` | Claude, Codex, Antigravity, Grok bản gốc của hãng, mỗi lượt một thư mục nhà riêng (`server/ai/turnhome.ts`). |
| Tiến trình đọc tệp | `server/fileproc/sandbox.ts` | Đọc PDF, Office, zip ngoài tiến trình web, có trần thời gian và bộ nhớ. |
| Synchro Desktop | `desktop/` | Ứng dụng macOS. Nối về máy chủ qua `server/desktop/relay.ts` để model dùng công cụ trên máy người dùng. |

Dữ liệu nằm trong một tệp SQLite (`server/db/db.ts`) và thư mục `DATA_DIR`. Token và khóa API được mã hóa bằng
`DATA_KEY` hoặc `DATA_DIR/secret.key` (`sealSecret` trong `server/providers.ts`).

## Một lượt chat

1. Trình duyệt gửi `POST /api/llm` (`ui/llm.ts`, `ui/turnretry.ts` tự gửi lại khi máy chủ đang đổi bản).
2. `server/runs/service.ts` tạo lượt, lưu vào SQLite và chạy ở nền. Rời trang hay tải lại không dừng lượt; chỉ nút Dừng
   mới dừng. Trình duyệt theo dõi ở `/api/runs/<mã lượt>` (SSE, `server/runs/stream.ts`).
3. `server/turngate.ts` giữ chỗ: mỗi tài khoản và cả máy chỉ chạy một số lượt cùng lúc.
4. `server/usage.ts` xem hạn mức; `server/router.ts` chọn model khi người dùng để Tự động.
5. `server/chat/routing.ts` chọn đường chạy: gói đăng ký (CLI), khóa API, hay đường nhanh cho câu đơn giản.
   `server/chat/prompt.ts` dựng lời nhắc, `server/brain.ts` tìm trí nhớ, `server/skillroute.ts` chọn skill.
6. Việc nhiều nhánh thì `server/orchestra/` chia cho nhiều model rồi gộp lại.
7. `server/chat/tools.ts` chạy vòng lặp công cụ. CLI gọi cùng bộ công cụ qua `server/mcpbridge.ts`.
   `server/chat/approvals.ts` hỏi người dùng trước việc có tác dụng ra ngoài.

Lượt của Levitate đi qua `app/api/agent/route.ts` → `server/agentturn.ts` → `server/agentcore.ts`, dùng chung bước 2,
3 và cầu nối MCP; công cụ của nó bị `server/agentgate.ts` chặn theo chế độ quyền. Autopilot (`server/tasks.ts`) tạo
lượt theo lịch và đi lại đúng các bước trên.

## Tài khoản và an toàn

- `server/auth/`: đăng ký, đăng nhập, phiên, vai trò. Nơi khác nhập qua `server/authstore.ts`.
- Route bọc bằng `handle()` hoặc `route()` để lỗi luôn trả JSON có câu giải thích. Route ghi dữ liệu gọi `sameOrigin()`
  và đọc thân yêu cầu bằng `bodyOf()`.
- `limit()` đếm trong bộ nhớ, đủ cho việc gửi dồn. `limitKept()` đếm trong SQLite, dùng cho mọi chỗ dò được mật khẩu
  hay mã (`server/ratelimit.ts`).
- Gọi địa chỉ do người dùng nhập thì dùng `safeFetch` (`server/safefetch.ts`), không dùng `fetch`.
- Xóa tài khoản đi qua `server/purge.ts`. Bảng mới có dữ liệu người dùng phải được xóa ở đó.

## Mã mới đặt ở đâu

| Muốn thêm | Đặt ở |
|---|---|
| Bảng, cột | Tệp mới trong `db/migrations/`, chỉ thêm, không sửa tệp cũ |
| Công cụ cho model | `server/chat/tools.ts` (chat), `server/agentcore.ts` (Levitate) |
| Chữ trên giao diện | Viết tiếng Việt trong mã, bản tiếng Anh trong `shared/i18n-*.ts` |
| Cờ, hạn mức chỉnh được | Cài đặt của quản trị viên; chỉ dùng biến môi trường cho việc của máy chủ |
| Việc chạy nền | `instrumentation-node.ts`, chỉ ở tiến trình chính |
| Việc kéo dài trong một yêu cầu | Bọc `longJob()` (`server/drain.ts`): đổi bản chờ việc đó tối đa 5 phút; phần đã trừ của người dùng đăng ký hoàn lại bằng `onCut()` |

## Quy tắc viết mã

- Dòng dài tối đa 120 ký tự. Chú thích tiếng Việt nói **vì sao**, không kể lại mã làm gì.
- Sửa ở gốc. Không thêm lớp trừu tượng cho một chỗ dùng, không thêm nhánh chỉ dành cho kiểm thử.
- `catch` thì ghi nhật ký, hoặc có chú thích nói vì sao bỏ qua được.
- Kiểm thử chạy mã thật và xem kết quả, không dò chữ trong mã nguồn. `loadTs()` (`tests/lib/ts.mjs`) nạp mô-đun máy
  chủ mà không cần bật máy chủ.
- Lần tải đầu của trang chủ không quá 350 KB JS (`tools/budget.mjs`): phần ít dùng thì nạp muộn.
- Lần ghi git: tiêu đề tiếng Việt tối đa 72 ký tự, mỗi lần một việc.
