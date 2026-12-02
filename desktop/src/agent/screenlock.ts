// Màn hình của người dùng này có đang khóa không, đọc một lần lúc app khởi động. powerMonitor của Electron chỉ báo
// lúc khóa / mở khóa xảy ra (lock-screen, unlock-screen), còn getSystemIdleState chỉ biết "locked" nếu đã nghe được
// thông báo khóa từ trước: app mở khi máy đang khóa (chạy lại sau khi thoát, mở từ xa) không tự tạm dừng, và lượt từ
// thiết bị khác chạy được tệp, shell trên máy Mac đang khóa. Hỏi phiên đăng nhập của macOS qua ioreg (IOConsoleUsers):
// không cần quyền nào và không bật hộp hỏi gì.
import { execFile } from "node:child_process";

/** Các phiên trong dòng IOConsoleUsers của `ioreg -n Root -d1` (mỗi phiên một từ điển phẳng {"khóa"=giá trị,…}). */
function sessions(ioreg: string): string[] {
  const line = ioreg.split("\n").find((l) => l.includes('"IOConsoleUsers"'));
  return line ? (line.match(/\{[^{}]*\}/g) ?? []) : [];
}

/**
 * Phiên của uid đang khóa màn hình, hoặc không còn ở trước màn hình (đã đổi sang người dùng macOS khác): cả hai đều
 * là "khóa" (Synchro tạm dừng như khi khóa máy). Không thấy phiên nào của uid (chạy không qua cửa sổ đăng nhập)
 * thì không kết luận là khóa.
 */
export function screenLockedIn(ioreg: string, uid: number): boolean {
  const mine = sessions(ioreg).find((s) => new RegExp(`"kCGSSessionUserIDKey"=${uid}(?!\\d)`).test(s));
  if (!mine) return false;
  return /"CGSSessionScreenIsLocked"=Yes/.test(mine) || /"kCGSSessionOnConsoleKey"=No/.test(mine);
}

/** Đọc trạng thái khóa của người dùng đang chạy app; ioreg lỗi thì ghi log và coi như không khóa (như trước đây). */
export function screenLockedNow(): Promise<boolean> {
  const uid = process.getuid?.() ?? -1;
  return new Promise((done) => {
    execFile("/usr/sbin/ioreg", ["-n", "Root", "-d1"], { timeout: 5000, maxBuffer: 1 << 20 }, (e, out) => {
      if (e) {
        console.error("[agent] không đọc được trạng thái khóa màn hình:", e.message);
        done(false);
        return;
      }
      done(screenLockedIn(String(out), uid));
    });
  });
}
