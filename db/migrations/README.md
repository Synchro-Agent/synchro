# Migration cơ sở dữ liệu

Mọi bảng, chỉ mục, trigger và cột của `data/synchro.db` khai ở đây. `db/migrate.mjs` chạy các tệp theo số thứ tự khi máy chủ mở cơ sở dữ liệu (`server/db/db.ts`) và khi chạy `ops/create-admin.mjs`. Số phiên bản đã áp dụng nằm ở `PRAGMA user_version`.

- `NNN_tên.sql`: câu lệnh SQL.
- `NNN_tên.columns.json`: `[{ "table", "column", "def" }]`. Bộ chạy thêm cột nếu bảng chưa có cột đó (`PRAGMA table_info`).

Cả lượt chạy là một giao dịch `BEGIN IMMEDIATE`. Tiến trình thứ hai (deploy xanh/lam dùng chung một cơ sở dữ liệu) đợi tiến trình đầu xong, rồi đọc lại `user_version` trong giao dịch của mình. Lỗi thì `ROLLBACK`, máy chủ không khởi động, deploy quay lại bản cũ. Cơ sở dữ liệu mới hơn mã (đã quay lại bản trước) thì bộ chạy ghi nhật ký rồi chạy tiếp, không hạ phiên bản.

Một tệp mà mọi thứ nó khai đã có sẵn thì bộ chạy chỉ ghi `user_version`, không chạy câu nào. Nhờ vậy cơ sở dữ liệu có từ trước khi có bộ chạy này (phiên bản 0) lên phiên bản mới mà không dữ liệu nào bị đụng tới.

## Quy tắc cho mọi migration mới (`tests/api/migrations.test.mjs` kiểm tra)

1. **Chỉ thêm, không sửa, không bỏ.** Trong lúc deploy xanh/lam, bản cũ và bản mới dùng chung một cơ sở dữ liệu. Quay lại bản trước cũng giữ nguyên cơ sở dữ liệu đã migrate. Vì vậy bản cũ phải chạy được trên lược đồ mới. Muốn đổi tên hay bỏ một cột thì làm ba bước qua ba lần phát hành: thêm cột mới và ghi cả hai cột → phát hành → chuyển sang chỉ đọc cột mới → phát hành → bỏ cột cũ ở một lần phát hành SAU.
2. Tệp `.sql` chỉ chứa `CREATE TABLE | INDEX | UNIQUE INDEX | TRIGGER … IF NOT EXISTS` và `DROP INDEX IF EXISTS`. Không có `DROP TABLE`, `ALTER`, `UPDATE`, `DELETE`, `INSERT`.
3. Cột thêm qua `.columns.json` phải cho phép NULL hoặc có `DEFAULT` hằng số (SQLite chỉ cho `ADD COLUMN` như vậy với bảng đã có dòng). Không dùng `PRIMARY KEY` hay `UNIQUE`.
4. Không sửa tệp đã phát hành. Thay đổi mới là tệp mới, số tiếp theo, không bỏ số. Số đã phát hành là số trên nhánh
   `main`: hai nhánh cùng lấy một số thì nhánh gộp sau đổi sang số tiếp theo, vì cơ sở dữ liệu đang chạy bỏ qua mọi số nó
   đã ghi.
5. Việc sửa dữ liệu (dọn dòng cũ, chuyển dữ liệu một lần) không đặt ở đây. Việc đó nằm trong mô-đun dùng bảng, có cờ trong `settings` nếu chỉ chạy một lần, ví dụ `run_events_migrated` của `server/runs/store-sqlite.ts`.

## Các tệp hiện có

- `001_baseline.sql`: lược đồ của mã trước khi có bộ chạy, gồm `db/schema.sql` cũ cộng phần mỗi mô-đun tự tạo lúc dùng lần đầu. Có 80 bảng, 42 chỉ mục, 1 trigger. Cột xếp đúng thứ tự như cơ sở dữ liệu đang chạy. `tests/fixtures/schema-v0.sql` là bản dump lược đồ đó, dùng để so sánh.
- `002_reconcile.columns.json`: 54 cột mà bản cũ thêm sau bằng `ALTER TABLE`. Bảng tạo từ bản rất cũ còn thiếu cột nào thì nhận cột đó.
- `003_design.sql`: thư viện mẫu thiết kế: bản trộn của từng sản phẩm thiết kế (`design_history`) và phong cách người
  dùng đưa vào (`design_styles`).
- `004_desktop.sql`: máy Mac đã ghép nối với tài khoản (Synchro Desktop) và lượt đăng nhập qua trình duyệt hệ thống.
- `005_desk_taint.sql`: đoạn chat đã đọc nội dung bên ngoài; máy Mac hỏi lại cả việc đã cho phép trong phiên.
- `006_bug_reports.sql`: báo lỗi người dùng gửi cho chủ sở hữu (`bug_reports`) và ảnh đính kèm đã bỏ EXIF
  (`bug_report_images`).
- `007_ext_surface.columns.json`: trình duyệt đã ghép nối và mã ghép nối thuộc Web hay Desktop (`surface`, trống là
  web), và mã của bản tiện ích (`install`) để ghép lại thì thay dòng cũ.
- `008_browser_surface.sql`: lựa chọn dùng Chrome của người dùng theo từng nơi, Web và Desktop (`browser_surface`).
- `009_code_usage.sql`: token của từng lời gọi model trong một phiên Levitate, gắn với phiên và agent con
  (`code_usage`), nguồn bản ghi mà Home Studio của Prism đọc theo phiên.
- `010_code_usage_timing.columns.json`: thời gian của từng lời gọi model trong `code_usage` (`ms`: từ lúc gửi tới lúc có
  đủ câu trả lời; `ttft`: tới chữ đầu tiên khi lời gọi chạy dạng luồng). NULL là không đo được (bản ghi cũ, gói đăng
  nhập). Prism tính tốc độ sinh (token/giây) từ hai số này như từ thời gian chủ nhà gốc báo.
- `011_rate_limits.sql`: số lần thử đăng nhập, đăng ký, đặt lại mật khẩu (`rate_limits`), dùng chung giữa hai tiến trình
  lúc đổi bản và còn nguyên sau khi khởi động lại. Khóa được băm, dòng hết hạn tự xóa.
- `012_chat_folders.sql`: thư mục trên máy Mac kết nối với một đoạn chat (Synchro Desktop): bản quét tên tệp đi theo
  đoạn chat, phần đổi giữa hai lượt đưa cho model.
- `013_plan_limits.sql`: hạn mức của gói đăng nhập (`plan_limits`) và lần hãng từ chối vì hết hạn mức (`plan_blocks`),
  theo người dùng và hãng, để khởi động lại không mất số và không thử lại gói đang bị chặn.
- `014_artifacts_gone.sql`: artifact người dùng đã xóa ở trang Artifacts trong khi đoạn chat vẫn còn (`artifacts_gone`),
  để mở đoạn chat không đưa nó trở lại.
- `015_speech_owner.sql`: người tạo từng từ điển phát âm (`speech_dict_owner`) và khoản credit tạm giữ của phiên nói trực
  tiếp, tính lại theo thời lượng khi đóng (`speech_holds`).
- `016_task_hold.columns.json`: việc tự động ghim một gói mà hãng đã từ chối phiên đăng nhập (`tasks.hold`): số lần bị từ
  chối, và việc đã tự tạm dừng vì thế để đăng nhập lại là chạy tiếp.
- `017_ext_label.columns.json`: tên người dùng tự đặt cho một trình duyệt đã ghép nối (`browser_devices.label`); trống
  thì dùng tên tiện ích tự báo.
- `018_task_effort.columns.json`: mức nỗ lực riêng của một việc tự động (`tasks.effort`); trống là Tự động, mức theo độ khó
  của việc như trong chat.
- `019_task_send.columns.json`: việc tự động có được tự gửi ra ngoài không (`tasks.send`): 1 là được, 0 là phải chờ
  người dùng duyệt từng lần; trống là việc có từ trước khi có lựa chọn này.
- `020_user_prefs.sql`: lựa chọn hiển thị và giọng đọc theo tài khoản (`user_prefs`), mỗi lựa chọn một dòng. `at` là lúc
  người dùng đổi, để bản đổi sau thắng; 0 là lựa chọn có sẵn trên máy từ trước, chỉ ghi khi tài khoản chưa có gì.
- `021_app_files.sql`: tệp của trang đưa lên web từ Levitate (`app_files`), mỗi lần cập nhật một bản.
- `022_ship.columns.json`: trang nhiều tệp trong `apps` (`kind`, `rev`, `rev_at`, `entry`, `source`, `draft`: bản đang
  xem trước chưa công khai, `blocked_at`: quản trị viên đã gỡ), hạn và số lượt xem của liên kết chia sẻ (`shares`), loại
  của báo cáo (`share_reports.kind`, trống là phiên chia sẻ).
- `023_pr_watch.columns.json`: việc trông một pull request (`code_prs`): bình luận và nhận xét đã đọc tới đâu
  (`seen_issue`, `seen_line`, `seen_review`), số lượt sửa hỏng liền nhau (`fails`) và lúc thử lại
  (`retry_at`).
- `024_ship_hash.columns.json`: mã của danh sách tệp nguồn lúc đưa lên web (`apps.source_hash`), để biết dự án đã đổi
  sau lần đó chưa; trống là không so được.
