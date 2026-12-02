// Cổng dừng của helper: tiến trình chính gửi "cancel" (hủy lượt, ⌃⌘Esc, người dùng giành quyền) hay "pause" (tạm dừng
// từ khay, khóa máy) thẳng tới luồng đọc stdin, không xếp hàng sau việc đang chạy. Mỗi yêu cầu mang số "kỷ nguyên" lúc
// nhận; thao tác dài (gõ, kéo, chạy script) kiểm cổng trước từng đoạn, nên dừng ngay giữa chừng chứ không làm nốt.
import Foundation

enum Gate {
  private static let lock = NSLock()
  private static var epochValue = 0
  private static var pausedValue = false

  static func epoch() -> Int {
    lock.lock()
    defer { lock.unlock() }
    return epochValue
  }

  static func cancel() {
    lock.lock()
    epochValue += 1
    lock.unlock()
    Script.killRunning()
  }

  static func setPaused(_ on: Bool) {
    lock.lock()
    pausedValue = on
    lock.unlock()
    if on { cancel() }
  }

  static func paused() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return pausedValue
  }

  /// Lý do phải dừng ngay, hoặc nil nếu được làm tiếp: tạm dừng, đã hủy sau khi nhận yêu cầu, màn hình khóa.
  static func stopReason(_ p: Params) -> HelperError? {
    lock.lock()
    let isPaused = pausedValue
    let now = epochValue
    lock.unlock()
    if isPaused { return HelperError("paused", "Synchro Desktop đang tạm dừng") }
    if let e = p.num("__epoch"), Int(e) != now {
      return HelperError("cancelled", "Thao tác đã bị dừng (người dùng giành quyền, bấm ⌃⌘Esc hoặc hủy lượt)")
    }
    if Session.locked() { return HelperError("locked", "Màn hình đang khóa hoặc đã đổi người dùng macOS") }
    return nil
  }

  static func check(_ p: Params) throws {
    if let e = stopReason(p) { throw e }
  }
}
