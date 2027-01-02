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
mới hỏi một lần. Phiên Levitate có thêm mức Toàn quyền, bật một lần cho cả máy bằng thẻ của chính app
(`ui/fullaccess/`): sau khi đọc nội dung web hay thư cũng không hỏi, trừ nhóm việc không lấy lại được. Trang, máy chủ và
model chỉ đọc được mức đang dùng, hạ xuống hoặc xin cho thẻ hiện, không tự bật được; việc giao từ xa và việc tự động
không bao giờ chạy ở mức này (`src/agent/policy.ts`). Quyền macOS (Ghi màn hình, Trợ năng, Tự động hóa) do chính macOS hỏi ở lần đầu cần. Cài đặt của máy
nằm trong Cài đặt của trang Synchro (mục This Mac, chỉ có trong app); máy chủ MCP cục bộ là mục tùy chọn ở Connectors →
Nâng cao → Trên máy này. Khi không tải được trang Synchro, app chỉ còn trang dự phòng gốc: máy chủ, thử lại, đăng nhập,
thoát.

## Chạy và kiểm thử

```sh
export PATH=~/.tools/node-v22.11.0-darwin-arm64/bin:$PATH
cd desktop
(cd .. && npm ci)                             # ô sửa mã của khung Tệp (Monaco) lấy từ node_modules của web
npm ci
node --experimental-require-module node_modules/electron/install.js   # chỉ khi Node < 22.12 và chưa có Electron
npm run dev                                   # máy chủ chính thức
SYNCHRO_URL=http://localhost:3200 npm run dev # dev-mock (Cài đặt → Máy Mac này có dòng "Máy chủ thử nghiệm")
native/sim/build.sh                           # synchro-sim, để xem máy giả lập trực tiếp trong app dev
npm run typecheck
npm test                                      # node:test, bundle bằng esbuild
npm run test:app                              # mở app thật bằng Playwright (_electron); SHOTS=<thư mục> lưu ảnh
MOCK_URL=http://localhost:3200 npm run test:web  # app thật + trang Synchro thật của npm run dev:mock (menu +, lệnh /)
MOCK_URL=http://localhost:3200 npm run test:e2e  # cả ba phần thật với dev-mock: đăng nhập (tự nối máy), tệp,
                                                 # shell, MCP từ hello.mcpb, computer use, tạm dừng từ khay,
                                                 # thẻ Toàn quyền và lượt sau khi đọc web (fullaccess.e2e.mjs)
```

Kiểm máy giả lập thật (dựng app mẫu, đo hình và độ trễ), chỉ với một máy tạo riêng cho việc này:
`SIM_LIVE=<UDID> npm test -- xcode/live.test`. `SIM_LIVE_REBOOT=1` thử thêm việc tắt rồi bật máy từ bên ngoài.

`SYNCHRO_URL` chỉ có tác dụng khi chạy từ mã nguồn. Bản đóng gói bỏ qua biến môi trường, không có DevTools, và thoát
ngay nếu mở kèm cờ gỡ lỗi hay đổi mạng của Chromium (`--remote-debugging-port`, `--host-resolver-rules`…,
`src/main/cmdguard.ts`). Máy chủ thử nghiệm của bản đóng gói đặt bằng trường `server` trong `prefs.json`; lần mở sau app
hỏi xác nhận bằng hộp thoại gốc trước khi tải bất cứ gì.

## Dựng dmg

```sh
npm run dist:mac                 # bản thử, ký ad-hoc: out/Synchro-<phiên bản>-<arch>.dmg (+ zip), arm64 và x64
ARCH=arm64 npm run dist:mac      # chỉ một kiến trúc (nhanh hơn, ít RAM hơn)
npm run dist:mac -- --sign       # ký Developer ID, chưa công chứng: máy khác vẫn chặn
npm run dist:mac -- --notarize   # bản phát hành: ký, gửi Apple công chứng, đóng dấu, xếp vào out/release/
```

`scripts/fuses.cjs` (afterPack) lật fuse của Electron trước khi ký: tắt RunAsNode, `NODE_OPTIONS`, `--inspect`; bật
mã hóa cookie, kiểm toàn vẹn `app.asar`, chỉ nạp app từ asar; bỏ đặc quyền `file://`. `scripts/check-fuses.mjs` đọc
lại dây fuse và chữ ký của bản vừa dựng, sai thì `dist:mac` dừng.

Kiểm bản đóng gói trên máy dựng mà không chạm máy chủ chính thức: mở bằng `--user-data-dir=<thư mục tạm>` có
`prefs.json` đặt `"server": "http://127.0.0.1:<cổng>"`; app hỏi xác nhận máy chủ trước khi tải gì, nguồn cập nhật cũng
nằm trên máy chủ đó.

Bản ad-hoc chạy được trên máy dựng; máy khác mở bằng chuột phải → Mở, hoặc
`xattr -dr com.apple.quarantine /Applications/Synchro.app`. Với bản ad-hoc, macOS gắn quyền Screen Recording và
Accessibility theo mã băm của bản dựng, nên mỗi lần dựng lại phải cấp lại quyền.

## Phát hành

Máy dựng cần: chứng chỉ "Developer ID Application" của đội `K5C4WXPPPG` trong chuỗi khóa, và Xcode đã đăng nhập tài
khoản của đội (Settings → Accounts). Không cần mật khẩu Apple, khóa API hay biến môi trường nào. Đội khai ở một chỗ:
`scripts/notary-export-options.plist`.

1. Tăng `version` trong `package.json`. electron-updater so số này, và không phát hai nội dung khác nhau dưới một số:
   tệp dmg, zip được giữ trong bộ đệm theo tên.
2. `npm run dist:mac -- --notarize`. Với từng kiến trúc, script làm theo thứ tự:
   ký app bằng mã SHA-1 của chứng chỉ (chuỗi khóa có nhiều mục trùng tên) → `check-fuses.mjs` → `check-signing.sh` (mọi
   tệp chạy được đều ký đúng đội, có dấu thời gian) → `notarize.sh` → kiểm lại bản Xcode trả về → dmg và zip từ app đã
   đóng dấu → ký dmg → giải nén thử zip → `check-gatekeeper.sh` (gắn cờ quarantine như tệp tải về rồi hỏi Gatekeeper)
   → `release-files.mjs` (`latest-mac.yml`, `release.json`). Bước nào sai thì dừng, không có bản nửa vời.
3. Chép `out/release/` vào `data/desktop-releases/stable/` trên máy chủ web (bản thử nghiệm: `beta/`), dmg và zip trước,
   hai tệp mô tả sau cùng, để không ai thấy bản mới khi tệp còn chép dở:

   ```sh
   D=<máy chủ>:<app>/data/desktop-releases/stable/   # thư mục thuộc user chạy web
   rsync -t --partial out/release/*.dmg out/release/*.zip "$D"
   rsync -t out/release/latest-mac.yml out/release/release.json "$D"
   ```

Không phải deploy hay khởi động lại web: `server/releases.ts` đọc thư mục này ở mỗi yêu cầu. Trang `/download` hiện nút
tải khi `release.json` hợp lệ và các dmg đủ cỡ; app đã cài hỏi `/desktop/releases/<kênh>/latest-mac.yml` lúc mở và mỗi 6
giờ. Chưa có bản nào thì trang không có nút tải và app coi như không có bản mới. Gỡ một bản: bỏ hai tệp mô tả, hoặc chép
lại hai tệp mô tả của bản trước (giữ dmg, zip cũ trên máy chủ). App đã cập nhật thì không tự lùi: sửa lỗi bằng bản có số
cao hơn.

Cập nhật tự động chỉ thay được app đã ký Developer ID; bản chưa ký chỉ báo có bản mới và mở trang tải. App chạy thẳng
từ dmg đề nghị chuyển vào Applications (`src/main/moveapp.ts`), vì trên ổ chỉ đọc thì không tự cập nhật được.

## Cấu trúc

- `src/main/`: tiến trình chính: cửa sổ và bố cục, gia cố view web, `app://local`, IPC theo vùng, khay, phím tắt,
  nhập nhanh, liên kết sâu, menu, cập nhật, mở Cài đặt của trang (`websettings.ts`), hộp chọn.
- `src/preload/`: `web.ts` (chỉ `window.synchroDesktop`), `local.ts` (`window.synchroLocal` cho trang cục bộ).
- `src/agent/`: cầu nối, quyền, duyệt, tệp, shell của máy.
- `src/mcpcu/`: MCP cục bộ, `.mcpb`, computer use, ứng dụng, công cụ có sẵn cho Ghi chú, Lịch, Lời nhắc, Mail, Ảnh,
  Nhạc, Safari / Chrome, Finder, Spotlight (`apps/macapps.ts`).
- `src/xcode/`: Xcode và máy giả lập iOS. Hình và thao tác đi đường sống trước (`live.ts` + `native/sim`), không được
  thì tới ảnh chụp của simctl và trình điều khiển XCUITest (`driver.ts`, dựng lúc cần).
- `native/helper/`, `native/sim/`: hai tiến trình con viết riêng, dựng bằng `build.sh` của từng thư mục (Command Line
  Tools là đủ). `synchro-sim` nạp CoreSimulator, SimulatorKit từ Xcode của người dùng lúc chạy, không kèm tệp nào của
  Xcode; chỉ nói chuyện qua stdin và stdout, thoát khi app đóng.
- `ui/`: trang cục bộ: mỗi trang là `ui/<đường>/index.html` + `main.ts` (+ `style.css`); bộ thành phần ở `ui/kit/`.
- `build/`: biểu tượng (`npm run icons`), entitlements, lời xin quyền tiếng Việt / tiếng Anh.
- `scripts/`: `bundle.mjs` (esbuild; chép token, màu, phông của web), `build-dmg.sh`, `after-sign.cjs` và `fuses.cjs`
  (hook đóng gói), `check-fuses.mjs`, `check-signing.sh`, `notarize.sh`, `check-gatekeeper.sh`, `release-files.mjs`,
  `make-icons.mjs`.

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
