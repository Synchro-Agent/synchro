// Tiếng Anh cho Levitate: điều khiển máy và Chrome, quyền, thẻ Extension.
export const LEV_MACHINE_VI2EN: Record<string, string> = {
  // Mức quyền (machine/permmenu.tsx, permtab.tsx, mode.ts)
  "Toàn quyền ‹mức quyền›": "Full control",
  ["Tệp, lệnh, ứng dụng, màn hình và Chrome của bạn. Đọc trang web hay thư xong chỉ hỏi trước việc "
    + "nguy hiểm."]: "Files, commands, apps, the screen and your Chrome. After web pages or mail it only asks before "
    + "something dangerous.",
  "Tự sửa tệp và chạy lệnh. Đọc trang web hay thư xong thì hỏi lại trước khi thao tác trên máy.":
    "Edits files and runs commands. After web pages or mail it asks again before acting on this Mac.",
  "Cập nhật Synchro trên máy này để dùng Toàn quyền.": "Update Synchro on this Mac to use Full control.",
  "Dùng Chrome của bạn trước, đọc trang web xong không hỏi lại.":
    "Uses your Chrome first and doesn't ask again after reading web pages.",
  "Ứng dụng và màn hình cần Synchro trên máy Mac.": "Apps and the screen need Synchro on a Mac.",
  "Đã bật Toàn quyền trên máy này": "Full control is on for this Mac",
  "Đã bỏ Toàn quyền trên máy này": "Full control is off for this Mac",
  "Toàn quyền trên máy này": "Full control on this Mac",
  "Bỏ toàn quyền trên máy này": "Turn off full control on this Mac",
  "Levitate dùng tệp, lệnh, ứng dụng, màn hình và Chrome của bạn, gần như không hỏi.":
    "Levitate uses your files, commands, apps, screen and Chrome with hardly any questions.",
  "Tạm dừng, nhật ký và nút về Tự động luôn ở trên ô soạn khi nó đang làm.":
    "Pause, the log and the way back to Auto stay above the message box while it works.",
  "Levitate dùng được tệp, lệnh, ứng dụng, màn hình và Chrome của bạn, gần như không hỏi.":
    "Lets Levitate use your files, commands, apps, screen and Chrome with hardly any questions.",
  "Bấm Bật rồi xác nhận trong cửa sổ của app.": "Press Turn on, then confirm in the app's own window.",
  "Bật ‹codeSpace›": "Turn on",
  "Đang bật ‹codeSpace›": "On",
  "Dùng cho phiên không ở Toàn quyền.": "Used by sessions that aren't on Full control.",
  "Toàn quyền: như Tự động, dùng Chrome của bạn trước và đọc trang web xong không hỏi lại.":
    "Full control: like Auto, uses your Chrome first and doesn't ask again after reading web pages.",
  "Đổi riêng cho một phiên ở ô soạn.": "Change it for one session in the message box.",
  // Dòng trạng thái khi đang điều khiển
  "Về Tự động": "Back to Auto",
  "Xem ‹điều khiển máy›": "Watch",
  "Nhật ký ‹điều khiển máy›": "Log",
  "Synchro trên máy này đang tạm dừng": "Synchro on this Mac is paused",
  "Đã tạm dừng trong Chrome của bạn": "Paused in your Chrome",
  "Bạn đã tạm dừng trong Chrome, bấm Tiếp tục ở đó": "You paused it in Chrome. Press Resume there",
  "Đang xem màn hình": "Looking at the screen",
  "Đang xem kỹ một góc màn hình": "Looking closely at part of the screen",
  "Đang xem vị trí con trỏ": "Checking where the pointer is",
  "Đang chờ màn hình đổi": "Waiting for the screen to change",
  "Đang di chuột": "Moving the pointer",
  "Đang bấm trên màn hình": "Clicking on the screen",
  "Đang bấm đúp trên màn hình": "Double-clicking on the screen",
  "Đang bấm chuột phải": "Right-clicking",
  "Đang kéo thả": "Dragging",
  "Đang cuộn màn hình": "Scrolling",
  "Đang gõ chữ": "Typing",
  "Đang bấm phím": "Pressing keys",
  "Đang đọc giao diện": "Reading the window",
  "Đang bấm nút": "Pressing a button",
  "Đang điền ô": "Filling in a field",
  "Đang chọn trong menu": "Choosing from a menu",
  "Đang chọn {name}": "Choosing {name}",
  "{verb} ở {app}": "{verb} in {app}",
  "Đang xem các ứng dụng đang chạy": "Listing running apps",
  "Đang xem các ứng dụng đã cài": "Listing installed apps",
  "Đang mở ứng dụng": "Opening",
  "Đang chuyển sang": "Switching to",
  "Đang ẩn ứng dụng": "Hiding",
  "Đang thoát ứng dụng": "Quitting",
  "Đang xem các cửa sổ": "Listing windows",
  "Đang dùng Ghi chú": "Using Notes",
  "Đang dùng Lịch": "Using Calendar",
  "Đang dùng Lời nhắc": "Using Reminders",
  "Đang dùng Mail": "Using Mail",
  "Đang dùng Ảnh": "Using Photos",
  "Đang dùng Nhạc": "Using Music",
  "Đang dùng trình duyệt của máy": "Using the browser on this Mac",
  "Đang dùng Finder": "Using Finder",
  "Đang tìm bằng Spotlight": "Searching with Spotlight",
  "Đang dùng bộ nhớ tạm": "Using the clipboard",
  "Đang gửi thông báo": "Sending a notification",
  "Đang dùng màn hình": "Using the screen",
  "Đang dùng ứng dụng": "Using an app",
  "Đang điều khiển {app}": "Controlling {app}",
  "Đang điều khiển ứng dụng": "Controlling an app",
  "Đang dùng máy Mac": "Using your Mac",
  "Đang mở {name} trong Chrome": "Opening {name} in Chrome",
  "Đang bấm {name} trong Chrome": "Clicking {name} in Chrome",
  "Đang gõ “{name}” trong Chrome": "Typing “{name}” in Chrome",
  "Đang nhấn {name} trong Chrome": "Pressing {name} in Chrome",
  "Đang chọn “{name}” trong Chrome": "Choosing “{name}” in Chrome",
  "Đang tải tệp {name} lên trong Chrome": "Uploading {name} in Chrome",
  "Đang làm trong Chrome của bạn": "Working in your Chrome",
  "Thao tác trên trang": "Worked on the page",
  "Mở {name}": "Opened {name}",
  "Bấm {name}": "Clicked {name}",
  "Gõ “{name}”": "Typed “{name}”",
  "Nhấn {name}": "Pressed {name}",
  "Chọn “{name}”": "Chose “{name}”",
  "Rê chuột {name}": "Hovered {name}",
  "Kéo thả {name}": "Dragged {name}",
  "Tải tệp {name}": "Uploaded {name}",
  // Khung Trình duyệt
  "Levitate dùng trình duyệt nào": "Which browser Levitate uses",
  "Chrome chưa mở hoặc mất kết nối": "Chrome is closed or disconnected",
  "Đã tạm dừng": "Paused",
  "Levitate đang điều khiển": "Levitate is in control",
  "Đang dùng ở đoạn chat khác": "In use by another chat",
  "Tiện ích trong Chrome chưa nhận được lệnh này. Bấm Tạm dừng ngay trên Chrome.":
    "The extension in Chrome can't take this yet. Press Pause in Chrome itself.",
  "Trình duyệt của Synchro cần workspace trên đám mây.": "Synchro's own browser needs the cloud workspace.",
  "Bạn đã tắt kết nối này. Bật lại để Levitate dùng được Chrome của bạn.":
    "You turned this connection off. Turn it back on to let Levitate use your Chrome.",
  "Mở trình duyệt đã cài tiện ích Synchro, nó tự kết nối lại.":
    "Open the browser that has the Synchro extension and it reconnects by itself.",
  "Lượt đang chạy đứng yên cho tới khi bạn cho chạy tiếp.": "The current turn waits until you let it continue.",
  "Xem trực tiếp ngay trong Chrome: tab đang làm có viền đậm và nút Dừng.":
    "Watch it in Chrome: the tab it works in has a bold outline and a Stop button.",
  "Một đoạn chat khác đang làm trong Chrome của bạn. Phiên này vẫn dùng được.":
    "Another chat is working in your Chrome. This session can still use it.",
  "Cứ nhờ trong phiên này, ví dụ “mở trang quản trị trên Chrome của tôi và chụp lại lỗi”.":
    "Just ask here, for example “open the admin page in my Chrome and capture the error”.",
  "Máy chủ chưa bật dịch vụ nối Chrome của bạn.": "This server hasn't turned on connecting your own Chrome.",
  "Kết nối Chrome của bạn": "Connect your Chrome",
  "Cài tiện ích Synchro một lần. Chat và Levitate dùng chung, với các trang bạn đã đăng nhập.":
    "Install the Synchro extension once. Chat and Levitate share it, with the sites you're signed in to.",
  "Cài đặt Extension": "Extension settings",
  // Mục Extension
  "Tiện ích Synchro cho Chrome, Edge và Brave: chat và Levitate dùng chung một bản.":
    "The Synchro extension for Chrome, Edge and Brave: chat and Levitate share the same one.",
  "Ngoại tuyến, dùng lần cuối {t}": "Offline, last used {t}",
  "dùng lần cuối {t}": "last used {t}",
  "có bản mới": "update available",
  "Bấm lần nữa để ngắt": "Press again to disconnect",
  "Quản trị viên chưa cho tài khoản này dùng Chrome của mình với Synchro.":
    "Your administrator hasn't allowed this account to use its own Chrome with Synchro.",
  ["Phiên ở đây làm trên Chrome của bạn trước, trừ khi bạn nhờ dùng trình duyệt của Synchro. Ở Toàn quyền thì luôn "
    + "như vậy khi Chrome đang nối."]: "Sessions here work in your Chrome first, unless you ask for Synchro's own "
    + "browser. On Full control that's always so while Chrome is connected.",
  "Kết nối Chrome của bạn trước.": "Connect your Chrome first.",
  "Đổi trong Chrome": "Change it in Chrome",
  // Khung Màn hình
  "Màn hình máy Mac ‹khung›": "Mac screen",
  "Màn hình máy Mac": "The Mac's screen",
  "Phiên này ở Toàn quyền: không hỏi trước khi dùng ứng dụng và màn hình.":
    "This session has Full control: it doesn't ask before using apps and the screen.",
  "Phiên này ở Tự động: đọc trang web hay thư xong thì hỏi lại trước khi thao tác.":
    "This session is on Auto: after reading a web page or mail it asks again before acting.",
  "Levitate hỏi bạn trước khi thao tác trên ứng dụng.": "Levitate asks you before acting in apps.",
  "Cập nhật Synchro trên máy này để xem màn hình ở đây.": "Update Synchro on this Mac to see the screen here.",
};
