// Trạng thái phiên macOS và quyền: màn hình khóa thì không làm gì (quy tắc R3), helper tự kiểm trước mỗi thao tác,
// không chỉ tin tiến trình chính.
import ApplicationServices
import CoreGraphics
import Foundation

enum Session {
  static func locked() -> Bool {
    guard let dict = CGSessionCopyCurrentDictionary() as? [String: Any] else {
      // Không đọc được phiên (ví dụ chạy ngoài phiên đồ họa): coi như khóa, an toàn hơn là thao tác mù.
      return true
    }
    if let v = dict["CGSSessionScreenIsLocked"] as? NSNumber, v.boolValue { return true }
    if let on = dict["kCGSSessionOnConsoleKey"] as? NSNumber, !on.boolValue { return true }
    return false
  }

  static func perms() -> [String: Any] {
    return ["screen": CGPreflightScreenCaptureAccess(), "ax": AXIsProcessTrusted()]
  }

  static func request(_ kind: String) -> [String: Any] {
    if kind == "screen" {
      _ = CGRequestScreenCaptureAccess()
    } else if kind == "ax" {
      let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
      _ = AXIsProcessTrustedWithOptions(opts)
    }
    return perms()
  }

  static func requireAx() throws {
    if !AXIsProcessTrusted() {
      throw HelperError("no_ax_permission", "Synchro chưa có quyền Trợ năng (Accessibility) trong Cài đặt hệ thống")
    }
  }

  // Quyền Apple Events với một app: không hỏi người dùng ở đây (ask=false) trừ khi được yêu cầu rõ.
  static func automation(bundleId: String, ask: Bool) -> String {
    var addr = AEAddressDesc()
    let bytes = Array(bundleId.utf8)
    let made = bytes.withUnsafeBufferPointer { buf in
      AECreateDesc(typeApplicationBundleID, buf.baseAddress, buf.count, &addr)
    }
    if made != noErr { return "unknown" }
    defer { AEDisposeDesc(&addr) }
    let st = AEDeterminePermissionToAutomateTarget(&addr, typeWildCard, typeWildCard, ask)
    switch st {
    case noErr: return "granted"
    case OSStatus(errAEEventNotPermitted): return "denied"
    case OSStatus(errAEEventWouldRequireUserConsent): return "ask"
    case OSStatus(procNotFound): return "not_running"
    default: return "unknown"
    }
  }
}
