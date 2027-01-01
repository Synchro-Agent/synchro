# Biến môi trường

Mọi biến mà máy chủ web đọc, xếp theo việc. Trang này chỉ ghi tên, mặc định và ý nghĩa, không bao giờ ghi giá trị thật.
Máy chủ đọc `.env.production` trong thư mục app; máy dev đọc `.env.local` (mẫu: `.env.example`). Đổi xong phải khởi động
lại. Biến của các script vận hành (`ops/`) nằm ở `docs/van-hanh.md`.

`tests/api/env-docs.test.mjs` so trang này với mã: thêm hay bỏ một biến mà không sửa bảng thì kiểm thử đỏ.

Phần lớn biến chỉ để chỉnh trên máy yếu hay để kiểm thử. Máy chủ thật cần nhất nhóm "Bắt buộc".

## Bắt buộc ở máy chủ thật

| Biến | Mặc định | Để làm gì |
|---|---|---|
| `APP_URL` | trống | Địa chỉ công khai, ví dụ `https://synchro.net.nz`. Dùng cho liên kết trong thư, đăng nhập Google / GitHub / Apple và chặn giả mạo yêu cầu. Thiếu thì máy chủ tin tên máy trong yêu cầu, kém an toàn. |
| `DATA_KEY` | tự tạo ở `<DATA_DIR>/secret.key` | Bí mật. Khóa mã hóa token và khóa API đã lưu. Mất hay đổi khóa thì mọi kết nối phải đăng nhập lại, nên bản sao lưu phải có nó. |
| `ADMIN_EMAILS` | email chủ dự án | Email quản trị viên, cách nhau bằng dấu phẩy. |
| `OWNER_EMAILS` | email đầu của `ADMIN_EMAILS` | Chủ sở hữu: người duy nhất đổi được vai trò quản trị và hạn mức chung. |
| `DATA_DIR` | `./data` | Thư mục cơ sở dữ liệu và tệp người dùng. |
| `WS_AGENT_URL` | trống | Địa chỉ nội bộ của dịch vụ workspace (Levitate, chạy mã). Trống là tắt. `ops/app-secrets.sh` tự đặt (trừ staging). |
| `WS_AGENT_SECRET` | trống | Bí mật. Khóa chung giữa web và dịch vụ workspace. `ops/app-secrets.sh` tự tạo trước khi bản mới khởi động (trừ staging). |
| `DESKTOP_SECRET` | trống | Bí mật. Khóa ký kết nối của Synchro Desktop. `ops/app-secrets.sh` tự tạo trước khi bản mới khởi động; thiếu thì Desktop không đăng nhập được. |

## An toàn

| Biến | Mặc định | Để làm gì |
|---|---|---|
| `SYNCHRO_ALLOWED_ORIGINS` | trống | Tên máy khác cũng được gửi yêu cầu (ngoài `APP_URL` và bản `www`), cách nhau bằng dấu phẩy. |
| `SYNCHRO_REQUIRE_APP_URL` | tắt | `1`: không khởi động khi thiếu `APP_URL`. |
| `SYNCHRO_ENGINE_BWRAP` | tắt | `1`: mỗi CLI của gói chạy trong hộp riêng, chỉ thấy thư mục của tài khoản mình (cần `bubblewrap`). |
| `SYNCHRO_REQUIRE_BWRAP` | tắt | `1`: không chạy CLI khi hộp riêng chưa bật. |
| `SYNCHRO_ENGINE_USER` | trống | Người dùng Linux riêng để chạy CLI (`ops/setup-engine-user.sh`). |
| `SYNCHRO_GIT_CRED_STDIN` | tắt | `1`: đưa token GitHub cho git qua stdin thay vì dòng lệnh (cần `git credential-cache` trong container). |
| `SYNCHRO_CSP_ENFORCE` | tắt | `1`: chặn thật theo chính sách nội dung (CSP). Tắt thì chỉ ghi vi phạm. |
| `SYNCHRO_VERIFY_GATE_DEFAULT` | bật | `0`: tài khoản mới không cần xác minh email, khi quản trị viên chưa chọn trong Cài đặt. |
| `SYNCHRO_APPROVAL_TTL_MS` | 30 phút | Thẻ hỏi trước khi dùng công cụ chờ bao lâu. |

## Đăng nhập và thư

| Biến | Mặc định | Để làm gì |
|---|---|---|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | trống | Đăng nhập Google (khóa thứ hai là bí mật). Trống thì ẩn nút. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | trống | Đăng nhập GitHub và kết nối repo (khóa thứ hai là bí mật). |
| `GITHUB_APP_SLUG` | trống | Tên GitHub App, để mở đúng trang chọn repo. |
| `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | trống | Đăng nhập Apple (khóa cuối là bí mật). |
| `SMTP_URL` | trống | Bí mật. Gửi thư qua một dịch vụ SMTP. Trống thì gửi thẳng tới máy chủ thư của người nhận. |
| `MAIL_FROM` | `Synchro <no-reply@tên miền>` | Người gửi trong thư. |
| `MAIL_HELO` | tên máy | Tên máy chủ xưng khi gửi thư. |
| `SUPPORT_EMAIL` | trống | Email hỗ trợ hiện cho người dùng. |

## Model, tìm kiếm và dịch vụ ngoài

Khóa API nên nhập ở Cài đặt → Providers (được mã hóa). Các biến dưới đây là đường dự phòng.

| Biến | Mặc định | Để làm gì |
|---|---|---|
| `LLM_PROVIDER` | `anthropic` | Loại khóa dự phòng: `anthropic` hoặc `openai`. |
| `LLM_API_KEY` | trống | Bí mật. Khóa model dự phòng. |
| `LLM_BASE_URL` | địa chỉ của hãng | Máy chủ tương thích OpenAI khác. |
| `ANTHROPIC_WORKSPACE_ID` | trống | Workspace của khóa Anthropic dự phòng. |
| `NEXT_PUBLIC_LLM_ENDPOINT` | `/api/llm` | Địa chỉ trình duyệt gửi lượt chat tới. |
| `ELEVENLABS_API_KEY` | trống | Bí mật. Khóa giọng nói dự phòng. |
| `ELEVENLABS_VOICE_MODE_VOICE` | giọng mặc định | Giọng của chế độ nói chuyện. |
| `SPEECH_FALLBACK_BASE`, `SPEECH_FALLBACK_KEY` | trống | Nhà cung cấp giọng nói thứ hai, dùng khi nhà thứ nhất lỗi (khóa là bí mật). |
| `SPEECH_FALLBACK_ID`, `SPEECH_FALLBACK_LABEL`, `SPEECH_FALLBACK_HEADER` | `fallback`, tên chung, `xi-api-key` | Mã, tên hiện ra và header khóa của nhà thứ hai. |
| `SYNCHRO_SPEECH_FOLLOW` | bật | `0`: không tự đọc model, công cụ và giá của ElevenLabs; danh mục đứng yên ở lần đọc gần nhất. |
| `SYNCHRO_SPEECH_FOLLOW_MS` | 7200000 (2 giờ) | Nhịp đọc model của tài khoản. Ba nguồn công khai đọc thưa hơn. |
| `SPEECH_FOLLOW_SPEC`, `SPEECH_FOLLOW_DOCS`, `SPEECH_FOLLOW_LIVE` | địa chỉ của ElevenLabs | Chỉ cho máy dev, cần `MCP_ALLOW_PRIVATE=1`: đọc ba nguồn công khai từ máy chủ giả lập. |
| `REPLICATE_API_TOKEN` | trống | Bí mật. Khóa Replicate dự phòng (tạo ảnh). |
| `SYNCHRO_REPLICATE_TIMEOUT_SEC`, `SYNCHRO_REPLICATE_POLL_MS` | 300, 2000 | Chờ tối đa và nhịp hỏi của Replicate. |
| `FIRECRAWL_API_KEY`, `JINA_API_KEY` | trống | Bí mật. Dịch vụ đọc trang web, dùng trước cách đọc có sẵn. |
| `SYNCHRO_EMBED_MODEL` | tự chọn theo khóa có sẵn | Model tìm theo nghĩa, dạng `openai/tên`. `off` là tắt. |
| `SYNCHRO_EMBED_DAY_USD` | 0.05 | Trần chi mỗi ngày cho việc tìm theo nghĩa. |
| `SYNCHRO_VEC_RAM_MB` | 96 | Bộ nhớ của chỉ mục tìm theo nghĩa. |
| `SYNCHRO_VEC_MIN_COS`, `SYNCHRO_VEC_VAGUE_COS` | theo model | Ngưỡng giống nhau để nhận một kết quả. |
| `SYNCHRO_SKILL_EMBED` | tắt | `1`: tìm skill theo nghĩa. |
| `SYNCHRO_MODEL_CHECK` | bật | `0`: không tự dò model mới. |
| `SYNCHRO_MODEL_CHECK_MS` | 6 giờ | Nhịp dò model mới. |
| `SYNCHRO_MODEL_TEST_PER_RUN`, `SYNCHRO_MODEL_TEST_PER_DAY` | 8, 60 | Số lần thử model mỗi lượt dò và mỗi ngày. |
| `CONNECTOR_PREFLIGHT` | bật | `0`: không dò trước trang đăng nhập của connector. |
| `GITHUB_TOKEN` | trống | Bí mật. Nâng giới hạn khi tải plugin và skill từ GitHub. |
| `HTTPS_PROXY` | trống | Proxy ra ngoài, chuyển cho trình duyệt ẩn và việc tải. |

## Lượt chat, Levitate và gói đăng ký

| Biến | Mặc định | Để làm gì |
|---|---|---|
| `SYNCHRO_TURNS_PER_ACCOUNT` | 4 | Số lượt chạy cùng lúc của một tài khoản ở mỗi làn. |
| `SYNCHRO_TURNS_ACCOUNT_TOTAL` | 6 | Tổng số lượt của một tài khoản trên mọi làn. |
| `SYNCHRO_TURNS_GLOBAL` | theo RAM | Tổng số lượt của cả máy. |
| `SYNCHRO_TURN_QUEUE` | 8 | Số lượt được chờ của một tài khoản. |
| `SYNCHRO_SERVER_RESERVE_MB`, `SYNCHRO_CLI_BUDGET_MB` | 2560, 400 | RAM chừa cho máy chủ và ước tính cho mỗi lượt, để tính mức theo RAM. |
| `SYNCHRO_MIN_FREE_RAM_MB` | 300 | RAM trống ít nhất để nhận thêm lượt. |
| `SYNCHRO_TURN_MAX_MIN`, `SYNCHRO_TURN_IDLE_MIN` | 180, 40 | Một lượt CLI dài nhất, và im lặng lâu nhất (phút). |
| `SYNCHRO_WATCH_SEC` | theo model | Giây chờ chữ đầu tiên trước khi đổi model. |
| `SYNCHRO_FAST_CHAT` | bật | `0`: câu đơn giản cũng đi đường đủ công cụ. |
| `SYNCHRO_ROUTE_LOG`, `SYNCHRO_ROUTE_LOG_SAMPLE` | bật, 1 | Ghi model đã chọn (không ghi nội dung) và tỉ lệ ghi. |
| `SYNCHRO_ASK_WAIT_MS` | 30 phút | Lượt chờ người dùng trả lời câu hỏi. |
| `SYNCHRO_QUESTION_WAIT_MS` | 25 phút, 20 phút | Lượt Levitate chờ câu trả lời; chờ duyệt công cụ connector. |
| `SYNCHRO_AGENT_KEEP_MS`, `SYNCHRO_AGENT_SAVED_KEEP_MS` | 1 giờ, 5 phút | Giữ kết quả lượt Levitate trong bộ nhớ khi chưa lưu và đã lưu. |
| `SYNCHRO_EPHEMERAL_MS` | 10 phút | Thời gian giữ lượt của đoạn chat tạm. |
| `SYNCHRO_PARTIAL_MS` | 15000 | Nhịp ghi phần chữ đang viết xuống đĩa, để máy chủ chết đột ngột không làm mất. |
| `SYNCHRO_REMOTE_POLL_MS` | 1500 | Nhịp đọc lệnh Dừng từ tiến trình kia lúc đổi bản. |
| `SYNCHRO_ENGINE_HOME` | `<DATA_DIR>/engine` | Nhà của các CLI. |
| `SYNCHRO_CLI_TURN_HOME` | bật | `0`: các lượt dùng chung một thư mục nhà. |
| `SYNCHRO_TURN_HOME_COPY`, `SYNCHRO_TURN_HOME_SPAWN`, `SYNCHRO_TURN_HOME_SYNC_MS` | tắt, tắt, 2000 | Cách dựng và nhịp đồng bộ thư mục nhà của từng lượt. |
| `SYNCHRO_CLAUDE_POOL_MAX` | theo RAM | Số tiến trình Claude giữ sẵn. `0` là tắt. |
| `SYNCHRO_CLAUDE_POOL_FIRST_SEC` | 12 hoặc 20 | Giây chờ dòng đầu của tiến trình giữ sẵn. |
| `SYNCHRO_CLAUDE_QUIET` | tắt | `1`: Claude CLI không gọi dịch vụ phụ lúc khởi động. |
| `SYNCHRO_CODEX_SERVER`, `SYNCHRO_CODEX_SERVER_MAX` | bật, theo mã | `0`: Codex chạy mỗi lượt một tiến trình. Số tiến trình giữ sẵn. |
| `SYNCHRO_WARM_SESSIONS`, `SYNCHRO_WARM_GAP_MS` | tắt, 15000 | Mở sẵn phiên CLI (tốn một lượt của gói) và khoảng cách giữa hai lần khởi động sẵn. |
| `SYNCHRO_AGY_TICK_MS`, `SYNCHRO_AGY_PEEK_MS` | 15000, 2000 | Nhịp báo tiến độ của Antigravity CLI. |
| `SYNCHRO_CLI_AUTOUPDATE` | bật | `0`: tắt việc Synchro cập nhật CLI hằng tuần (kể cả nút Cập nhật ngay); CLI tự cập nhật. |
| `SYNCHRO_CLI_UPDATE_EVERY_MS`, `SYNCHRO_CLI_UPDATE_TICK_MS`, `SYNCHRO_CLI_UPDATE_COOLDOWN_H` | 7 ngày, 15 phút, 72 | Nhịp tìm bản CLI mới, nhịp kiểm tra, và số giờ một bản phải ra mắt trước khi được cài. |
| `SYNCHRO_NPM_REGISTRY` | npm chính thức | Kho tải CLI. |
| `SYNCHRO_GROK_VERSION` | mới nhất | Ghim phiên bản Grok CLI. Claude và Codex cũng ghim được bằng `SYNCHRO_CLAUDE_VERSION`, `SYNCHRO_CODEX_VERSION`. |
| `SYNCHRO_INTERNAL_URL`, `PORT` | `http://127.0.0.1:<PORT>`, 3000 | Địa chỉ CLI trên cùng máy gọi về Synchro. |
| `SYNCHRO_HELPER_STOP_PCT` | 70 | Ngừng việc phụ khi gói đã dùng tới mức này (%). |
| `SYNCHRO_HELPER_BASE`, `SYNCHRO_HELPER_PER_TURN`, `SYNCHRO_HELPER_DAY_MAX` | 4, 2, 30 | Số việc phụ mỗi ngày: gốc, thêm theo mỗi tin nhắn, tối đa. |
| `SYNCHRO_BG_STRONG_PER_HOUR` | 6 | Việc nền mỗi giờ của tài khoản chỉ có model mạnh. |
| `SYNCHRO_BG_YIELD_MS` | 60000 | Việc nền nhường lượt đang chờ chữ đầu tiên, tối đa ngần này mili giây. |
| `SYNCHRO_ORCH_MAX_USD`, `SYNCHRO_ORCH_MAX_CALLS`, `SYNCHRO_ORCH_PARALLEL` | 0.4, 16, 3 | Trần chi, số lời gọi và số nhánh song song của một nhóm Orchestra. |
| `SYNCHRO_ORCH_DEADLINE_MS`, `SYNCHRO_ORCH_TASK_DAY` | 8 phút (Autopilot 15), 2 | Hạn giờ của nhóm; số lần chia nhóm mỗi ngày cho một việc Autopilot. |
| `SYNCHRO_PRISM_HEAP_MB`, `SYNCHRO_PRISM_LOCAL_PORTS` | 384, trống | Bộ nhớ của tiến trình Levitate; cổng model chạy tại chỗ được phép gọi. |
| `CODE_RUN` | tự chọn | Nơi chạy mã: `workspace`, `e2b`, `local` hoặc `off`. |
| `E2B_API_KEY` | trống | Bí mật. Dùng sandbox E2B để chạy mã. |
| `WS_PUBLIC_URL` | `<APP_URL>/ws-agent` | Địa chỉ WebSocket trình duyệt nối tới workspace. |

## Trí nhớ, Autopilot, bộ công cụ

| Biến | Mặc định | Để làm gì |
|---|---|---|
| `SYNCHRO_RECALL_BUDGET_MS` | 600 | Thời gian tối đa tìm trí nhớ trước mỗi lượt. |
| `SYNCHRO_LLM_RERANK` | bật | `0`: không nhờ model nhỏ xếp lại trí nhớ tìm được. |
| `SYNCHRO_BRAIN_IDLE_MS`, `SYNCHRO_BRAIN_WAIT_MS` | 45000, 20000 | Nghỉ bao lâu sau một lượt thì học; chờ bao lâu khi tài khoản bận. |
| `SYNCHRO_BRAIN_REDISTILL_TURNS`, `SYNCHRO_BRAIN_REDISTILL_MS` | 4, 20 phút | Khi nào học lại một đoạn chat đã học. |
| `SYNCHRO_TASK_TICK_MS`, `SYNCHRO_TASK_RETRY_MS` | 30000, 10 phút | Nhịp bộ hẹn giờ và khoảng thử lại của Autopilot. |
| `SYNCHRO_CHROME_WAIT_MS` | 12 giờ | Việc cần Chrome của người dùng chờ máy mở lại bao lâu. |
| `SYNCHRO_PR_TICK_MS` | 90000 | Nhịp xem pull request đang theo dõi. |
| `SYNCHRO_DEFAULT_PLUGINS` | bật | `0`: không cài sẵn thư viện skill mặc định. |
| `SYNCHRO_DESIGNKIT`, `SYNCHRO_DOCKIT`, `SYNCHRO_FEATKIT`, `SYNCHRO_VIDEOKIT` | bật | `0`: tắt bộ hướng dẫn thiết kế, tài liệu, tính năng, video. |
| `SKILLS_DIR` | `<DATA_DIR>/skills` | Nơi lưu skill. |
| `CLAUDE_DIR_FILE`, `DESIGN_REFS_DIR` | trong `catalog/` | Danh mục skill và thư viện mẫu thiết kế. |

## Tệp, ảnh và giới hạn đĩa

| Biến | Mặc định | Để làm gì |
|---|---|---|
| `SYNCHRO_UPLOAD_QUOTA_MB`, `SYNCHRO_OUTPUT_QUOTA_MB` | 2000, 5000 | Hạn mức tệp tải lên và tệp đã tạo của mỗi tài khoản. |
| `SYNCHRO_UPLOADS_USER`, `SYNCHRO_UPLOADS_HOST` | 30, 200 | Số tệp lớn (trên 8 MB, gửi theo khúc) đang tải lên cùng lúc của mỗi người và của cả máy. |
| `SYNCHRO_MIN_FREE_MB` | 2000 | Đĩa trống ít hơn thì không nhận tệp mới. |
| `SYNCHRO_PARSE_MAX`, `SYNCHRO_PARSE_MS`, `SYNCHRO_PARSE_WAIT_MS`, `SYNCHRO_PARSE_HEAP_MB` | 2, 2 phút, 90 giây, 1024 | Đọc tệp: số tệp cùng lúc, hạn giờ, chờ lượt, bộ nhớ. |
| `SYNCHRO_CONVERT_MAX`, `SYNCHRO_CONVERT_WAIT_MS`, `SYNCHRO_CONVERT_ALL_WAIT` | 2, 10 phút, 24 | Đổi tệp Office: số tệp cùng lúc, chờ lượt, hàng chờ tối đa. |
| `SYNCHRO_SOFFICE_BIN` | trống | LibreOffice, để đọc `.doc`, `.xls`, `.ppt`. Trống thì báo người dùng lưu lại định dạng mới. |
| `SYNCHRO_OCR`, `SYNCHRO_OCR_BUDGET_MS` | tắt, 45000 | `1`: đọc chữ trong trang PDF scan; thời gian tối đa. |
| `LLM_PDF_NATIVE` | theo `LLM_PROVIDER` | `1`: gửi thẳng PDF cho model thay vì chỉ gửi chữ. |
| `PDF_MAX_PAGES`, `PDF_TEXT_PAGES`, `PDF_NATIVE_PAGES` | 20, 600, 100 | Số trang lấy ảnh, lấy chữ và gửi thẳng. |
| `PYTHON_BIN`, `MARKITDOWN_BIN` | trong `.mkvenv` | Python và markitdown. |
| `SYNCHRO_HEIF_BIN`, `SYNCHRO_HEIF_MEM_MB` | tự tìm, 1536 | Chương trình đổi ảnh HEIC và bộ nhớ của nó. |
| `SYNCHRO_D2_BIN`, `SYNCHRO_D2_MEM_MB`, `SYNCHRO_D2_DISK_MAX` | `d2`, 48, 5000 | Vẽ sơ đồ D2: chương trình, bộ nhớ đệm, số tệp đệm. |
| `PUPPETEER_EXECUTABLE_PATH` | `/usr/bin/chromium` | Trình duyệt ẩn để tự kiểm tra artifact. |
| `SYNCHRO_IMAGE_HOUR_MAX`, `SYNCHRO_IMAGE_MAX_MB` | 40, 25 | Số ảnh mỗi giờ và cỡ ảnh tối đa. |
| `SYNCHRO_IMAGE_TIMEOUT_SEC`, `SYNCHRO_IMAGE_BUDGET_SEC`, `SYNCHRO_IMAGE_TICK_MS` | 180, 90, 10000 | Chờ một ảnh, tổng thời gian tạo ảnh của một lượt, nhịp báo tiến độ. |
| `SYNCHRO_ARTIMG_TTL_MS`, `SYNCHRO_ICON_DISK_MAX`, `SYNCHRO_ZIP_TTL_MS` | 30 phút, 3000, 10 phút | Bộ nhớ đệm ảnh trong artifact, biểu tượng trang web, gói plugin. |

## Vận hành và đổi bản

| Biến | Mặc định | Để làm gì |
|---|---|---|
| `SYNCHRO_ROLE`, `SYNCHRO_COLOR` | trống | Vai trò và màu của tiến trình khi deploy xanh/lam (`ecosystem.config.cjs` đặt). |
| `SYNCHRO_LIVE_FILE`, `SYNCHRO_PRIMARY_LOCK`, `SYNCHRO_ROLE_POLL_MS` | trong `/var/lib/synchro-ops`, trong `DATA_DIR`, 3000 | Tệp màu đang sống, khóa của tiến trình chính, nhịp đọc. |
| `SYNCHRO_DRAIN_MS` | 25 giây | Chờ lượt đang chạy trước khi bản cũ thoát. |
| `NEXT_MANUAL_SIG_HANDLE` | trống | Để Synchro tự lo tín hiệu dừng thay cho Next (cần cho dòng trên). |
| `NEXT_DIST_DIR` | `.next` | Thư mục bản build. |
| `SYNCHRO_OPS_DIR` | `/var/lib/synchro-ops` | Kết quả sao lưu và watchdog mà trang Sức khỏe đọc. |
| `LITESTREAM_BIN` | tự tìm | Chương trình sao lưu liên tục. Khóa R2 nhập trong Cài đặt, không đặt ở đây. |
| `SYNCHRO_LOOP_LOG_MS` | 60000 | Nhịp ghi độ trễ của máy chủ. |
| `SYNCHRO_OTEL_LOG` | bật | `0`: không ghi vết thời gian của lượt. |
| `SYNCHRO_FIXED_LANG` | trống | Ép một ngôn ngữ cho mọi người. |

## Chỉ cho máy dev và kiểm thử

Không đặt ở máy chủ thật. Ba biến đầu không có tác dụng khi `APP_URL` là trang công khai (`server/devflags.ts`).

| Biến | Mặc định | Để làm gì |
|---|---|---|
| `SYNCHRO_RELAX_LIMITS` | tắt | `1`: nới mọi giới hạn số lần 50 lần. |
| `MCP_ALLOW_PRIVATE`, `GIT_ALLOW_PRIVATE` | tắt | `1`: cho gọi địa chỉ nội bộ (máy chủ giả lập). |
| `MAIL_CAPTURE_DIR` | trống | Ghi thư ra tệp thay vì gửi. |
| `SYNCHRO_LITESTREAM_FILE_REPLICA`, `SYNCHRO_R2_ENDPOINT` | trống | Thay R2 bằng thư mục hoặc máy chủ giả. |
| `SYNCHRO_CLI_UPDATE_SOURCE` | trống | Nguồn bản CLI giả. |
| `GITHUB_API_URL`, `GITHUB_WEB_URL`, `GITHUB_GIT_URL`, `GITHUB_CODELOAD_URL` | GitHub thật | Trỏ sang GitHub giả lập. |
| `COMPOSIO_CONNECT_URL`, `COMPOSIO_LOGO_URL`, `ZAPIER_MCP_URL` | dịch vụ thật | Trỏ sang máy chủ giả lập. |
| `FAVICON_BASE`, `TURNSTILE_VERIFY_URL` | dịch vụ thật | Trỏ sang máy chủ giả lập. |
