# Synchro Desktop

Ứng dụng macOS của Synchro (Electron). Cửa sổ chính tràn viền, không có thanh tiêu đề: trang Synchro thật nằm trong
một view đã khóa chặt (vùng web) phủ từ mép trên, đèn giao thông của macOS nổi trên trang (trang tự chừa chỗ và tự khai
vùng kéo cửa sổ). Mọi thứ có quyền trên máy (khung Terminal / Tệp / Màn hình, tấm duyệt, nhập nhanh) là trang cục bộ
`app://local/…` đóng gói trong app (vùng cục bộ). Trang web chỉ thấy `window.synchroDesktop`
(`shared/desktop/webapi.ts`): không đọc tệp, không gõ vào terminal, không trả lời thẻ duyệt. Thanh công cụ khung ở góc
phải trên của trang chỉ xin mở / đóng một khung theo id; trạng thái kết nối, tên máy, tạm dừng nằm trong Cài đặt → Máy
Mac này. Tiếp tục sau khi tạm dừng luôn qua hộp thoại gốc mà trang không bấm thay được.

Tải về là dùng được ngay: đăng nhập Synchro trong app là máy tự nối với tài khoản (khóa Ed25519 trong Keychain, không
nút, không mã). Mặc định là chế độ Tự động; chỉ ngay sau khi model đọc nội dung từ web hay email, việc thật sự nguy hiểm
mới hỏi một lần. Quyền macOS (Ghi màn hình, Trợ năng, Tự động hóa) do chính macOS hỏi ở lần đầu cần. Cài đặt của máy
nằm trong Cài đặt của trang Synchro (mục This Mac, chỉ có trong app); máy chủ MCP cục bộ là mục tùy chọn ở Connectors →
Nâng cao → Trên máy này. Khi không tải được trang Synchro, app chỉ còn trang dự phòng gốc: máy chủ, thử lại, đăng nhập,
thoát.

## Chạy và kiểm thử

```sh
export PATH=~/.tools/node-v22.11.0-darwin-arm64/bin:$PATH
cd desktop
npm ci
node --experimental-require-module node_modules/electron/install.js   # chỉ khi Node < 22.12 và chưa có Electron
npm run dev                                   # máy chủ chính thức
SYNCHRO_URL=http://localhost:3200 npm run dev # dev-mock (Cài đặt → Máy Mac này có dòng "Máy chủ thử nghiệm")
npm run typecheck
npm test                                      # node:test, bundle bằng esbuild
npm run test:app                              # mở app thật bằng Playwright (_electron); SHOTS=<thư mục> lưu ảnh
MOCK_URL=http://localhost:3200 npm run test:web  # app thật + trang Synchro thật của npm run dev:mock (menu +, lệnh /)
MOCK_URL=http://localhost:3200 npm run test:e2e  # cả ba phần thật với dev-mock: đăng nhập (tự nối máy), tệp,
                                                 # shell, MCP từ hello.mcpb, computer use, tạm dừng từ khay
```

`SYNCHRO_URL` chỉ có tác dụng khi chạy từ mã nguồn. Bản đóng gói bỏ qua biến môi trường, không có DevTools, và thoát
ngay nếu mở kèm cờ gỡ lỗi hay đổi mạng của Chromium (`--remote-debugging-port`, `--host-resolver-rules`…,
`src/main/cmdguard.ts`). Máy chủ thử nghiệm của bản đóng gói đặt bằng trường `server` trong `prefs.json`; lần mở sau app
hỏi xác nhận bằng hộp thoại gốc trước khi tải bất cứ gì.

## Dựng dmg

```sh
npm run dist:mac            # arm64 và x64: out/Synchro-<phiên bản>-<arch>.dmg (+ zip, latest-mac.yml cho cập nhật)
ARCH=arm64 npm run dist:mac # chỉ một kiến trúc (máy 8 GB: nhanh hơn)
```

`scripts/fuses.cjs` (afterPack) lật fuse của Electron trước khi ký: tắt RunAsNode, `NODE_OPTIONS`, `--inspect`; bật
mã hóa cookie, kiểm toàn vẹn `app.asar`, chỉ nạp app từ asar; bỏ đặc quyền `file://`. `scripts/check-fuses.mjs` đọc
lại dây fuse và chữ ký của bản vừa dựng, sai thì `dist:mac` dừng.

Kiểm bản đóng gói trên máy dựng mà không chạm máy chủ chính thức: mở bằng `--user-data-dir=<thư mục tạm>` có
`prefs.json` đặt `"server": "http://127.0.0.1:<cổng>"`; app hỏi xác nhận máy chủ trước khi tải gì, nguồn cập nhật cũng
nằm trên máy chủ đó.

Không có chứng chỉ thì app được ký ad-hoc: chạy được trên máy dựng; máy khác mở bằng chuột phải → Mở, hoặc
`xattr -dr com.apple.quarantine /Applications/Synchro.app`. Với bản ad-hoc, macOS gắn quyền Screen Recording và
Accessibility theo mã băm của bản dựng, nên mỗi lần dựng lại phải cấp lại quyền.

### Các bước chủ dự án làm để có bản ký và công chứng

1. Đăng ký Apple Developer Program (99 USD/năm).
2. Xcode → Settings → Accounts → Manage Certificates → tạo "Developer ID Application", xuất ra tệp `.p12`.
3. App Store Connect → Users and Access → Integrations → Keys: tạo khóa API quyền Developer, tải tệp `.p8`.
4. Trên máy dựng đặt biến môi trường: `CSC_LINK=/đường/dẫn.p12`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY=/đường/dẫn.p8`,
   `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` (hoặc `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`).
5. Chạy `npm run dist:mac`. Có `CSC_LINK` thì ký Developer ID; có thêm khóa API thì công chứng và đóng dấu.

Cập nhật tự động (electron-updater) chỉ thay được app đã ký Developer ID; đưa `latest-mac.yml`, zip và dmg lên
`<máy chủ>/desktop/releases/stable/` (bản beta: `…/beta/`). Bản chưa ký chỉ báo có bản mới và mở trang tải.
Trước khi phát bản đầu tiên, máy chủ chính thức phải phục vụ đường `/desktop/releases/` (nhánh này chưa có route hay
chỗ chứa nào cho nó); thiếu thì mục Cập nhật (Cài đặt → This Mac) báo lỗi HTTP 404 ở mỗi lần kiểm.

## Cấu trúc

- `src/main/`: tiến trình chính: cửa sổ và bố cục, gia cố view web, `app://local`, IPC theo vùng, khay, phím tắt,
  nhập nhanh, liên kết sâu, menu, cập nhật, mở Cài đặt của trang (`websettings.ts`), hộp chọn.
- `src/preload/`: `web.ts` (chỉ `window.synchroDesktop`), `local.ts` (`window.synchroLocal` cho trang cục bộ).
- `src/agent/`: cầu nối, quyền, duyệt, tệp, shell của máy.
- `src/mcpcu/`: MCP cục bộ, `.mcpb`, computer use, ứng dụng, công cụ có sẵn cho Ghi chú, Lịch, Lời nhắc, Mail, Ảnh,
  Nhạc, Safari / Chrome, Finder, Spotlight (`apps/macapps.ts`).
- `ui/`: trang cục bộ: mỗi trang là `ui/<đường>/index.html` + `main.ts` (+ `style.css`); bộ thành phần ở `ui/kit/`.
- `build/`: biểu tượng (`npm run icons`), entitlements, lời xin quyền tiếng Việt / tiếng Anh.
- `scripts/`: `bundle.mjs` (esbuild; chép token, màu, phông của web), `build-dmg.sh`, `after-sign.cjs` và `fuses.cjs`
  (hook đóng gói), `check-fuses.mjs`, `make-icons.mjs`.

## Quy ước cho trang cục bộ và kênh IPC

- Kênh đăng ký qua `ShellHooks.ipc.handle(channel, views, fn)`. View là thư mục của trang (`dock`,
  `panels/terminal`); tên ngắn `terminal` khớp `panels/terminal`.
  Kênh `desk:*` thêm `"web"` vào `views` mới cho trang web gọi; mọi kênh khác trang web không gọi được.
- Mỗi lời gọi được kiểm: webContents do app tạo, khung chính (không iframe), URL thật của khung khớp view đã gắn.
- MessagePort từ trang cục bộ: `openPort(channel, payload)` trong `ui/kit` ở trang, `Ipc.onPort(channel, views, fn)`
  ở tiến trình chính (cùng các bước kiểm như `handle`).
- Kênh `desk:*` mà cầu nối hay mcpcu đã đăng ký thì bản của họ được dùng; shell chỉ thêm bản mặc định cho kênh chưa ai
  đăng ký (dựa trên `AgentHandle` / `McpcuHandle`).
- Màn hình chào (chỉ lần đầu, khi chưa đăng nhập) gọi `agent:signin` (view `welcome`, do cầu nối đăng ký) và
  `shell:welcome` `{ step: "done" }` khi người dùng chọn đăng nhập bằng email ngay trong cửa sổ.
- Tấm duyệt (`ui/approval/`) báo chiều cao thẻ bằng `shell:approval.size` `{ height }`; trang mở trong cửa sổ duyệt nổi
  có `?float=1`.
