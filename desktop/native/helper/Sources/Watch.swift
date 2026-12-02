// Nhận biết người dùng giành lại chuột hay bàn phím trong lúc Synchro điều khiển, kể cả giữa một lần gõ dài hay một lần
// kéo. Cách chính: event tap chỉ nghe ở phiên, bỏ qua sự kiện mang dấu Input.MARK (do Synchro gửi); sự kiện không mang
// dấu là của người dùng. Thấy là đóng cổng ngay tại helper (Gate.cancel, không chờ tiến trình chính) rồi báo
// user_input.
// Không tạo được tap (thiếu quyền): đọc thời điểm sự kiện phần cứng gần nhất của hidSystemState, bỏ qua khoảng ngay sau
// lần Synchro gửi.
import CoreGraphics
import Foundation

enum Watch {
  private static let lock = NSLock()
  private static var on = false
  private static var tap: CFMachPort?
  private static var source: CFRunLoopSource?
  private static var timer: DispatchSourceTimer?
  private static var reported = Date.distantPast

  static func set(_ want: Bool) -> [String: Any] {
    var mode = "off"
    // Nguồn của tap gắn vào run loop chính (luồng chính của helper chỉ chạy run loop).
    DispatchQueue.main.sync {
      stop()
      lock.lock()
      on = want
      lock.unlock()
      guard want else { return }
      if startTap() {
        mode = "tap"
      } else {
        startPoll()
        mode = "poll"
      }
    }
    return ["watching": want, "mode": mode]
  }

  private static func stop() {
    if let t = tap { CGEvent.tapEnable(tap: t, enable: false) }
    if let s = source { CFRunLoopRemoveSource(CFRunLoopGetMain(), s, .commonModes) }
    tap = nil
    source = nil
    timer?.cancel()
    timer = nil
  }

  private static func startTap() -> Bool {
    let types: [CGEventType] = [
      .mouseMoved, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseDragged, .rightMouseDragged,
      .scrollWheel, .keyDown, .flagsChanged,
    ]
    var mask: CGEventMask = 0
    for t in types { mask |= CGEventMask(1) << CGEventMask(t.rawValue) }
    let cb: CGEventTapCallBack = { _, type, event, _ in
      Watch.seen(type, event)
      return Unmanaged.passUnretained(event)
    }
    guard let t = CGEvent.tapCreate(
      tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
      eventsOfInterest: mask, callback: cb, userInfo: nil) else { return false }
    let s = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, t, 0)
    CFRunLoopAddSource(CFRunLoopGetMain(), s, .commonModes)
    CGEvent.tapEnable(tap: t, enable: true)
    tap = t
    source = s
    return true
  }

  private static func seen(_ type: CGEventType, _ event: CGEvent) {
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
      // macOS tắt tap khi callback chậm; bật lại để không mất khả năng nhận biết.
      if let t = tap { CGEvent.tapEnable(tap: t, enable: true) }
      return
    }
    if event.getIntegerValueField(.eventSourceUserData) == Input.MARK { return }
    let key = type == .keyDown || type == .flagsChanged
    userInput(key ? "key" : "mouse")
  }

  private static func startPoll() {
    let t = DispatchSource.makeTimerSource(queue: DispatchQueue(label: "synchro.helper.watch"))
    t.schedule(deadline: .now() + 0.3, repeating: 0.1)
    t.setEventHandler { tick() }
    t.resume()
    timer = t
  }

  private static func tick() {
    let any = CGEventType(rawValue: ~0)!
    let mouse = CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: .mouseMoved)
    let key = CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: .keyDown)
    let anyIdle = CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: any)
    let lastInput = Date().addingTimeInterval(-anyIdle)
    // Khoảng đệm 0,35 giây: sự kiện của chính Synchro có thể tới hàng đợi muộn hơn lúc gửi một chút.
    guard lastInput.timeIntervalSince(Input.lastPost) > 0.35 else { return }
    userInput(key < mouse ? "key" : "mouse")
  }

  private static func userInput(_ kind: String) {
    lock.lock()
    let watching = on
    let fresh = Date().timeIntervalSince(reported) > 1
    if watching && fresh { reported = Date() }
    lock.unlock()
    guard watching else { return }
    // Dừng ngay việc đang làm trong helper, không đợi tiến trình chính nhận sự kiện rồi gửi cancel.
    Gate.cancel()
    if fresh { Out.event("user_input", ["kind": kind]) }
  }
}
