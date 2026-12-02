// Chuột và bàn phím bằng CGEvent. Mọi sự kiện mang dấu MARK trong eventSourceUserData và đi từ nguồn trạng thái riêng
// (privateState), để Watch phân biệt thao tác của Synchro với thao tác thật của người dùng, và phím bổ trợ người dùng
// đang giữ không lẫn vào phím Synchro gửi. Trước từng đoạn gõ, từng bước kéo: kiểm cổng dừng (Gate) và app nhận phím.
import AppKit
import Carbon.HIToolbox
import CoreGraphics
import Foundation

enum Input {
  static let MARK: Int64 = 0x5359_4E43
  static var lastPost = Date.distantPast
  private static let source = CGEventSource(stateID: .privateState)

  private static func post(_ e: CGEvent?) {
    guard let ev = e else { return }
    ev.setIntegerValueField(.eventSourceUserData, value: MARK)
    ev.post(tap: .cghidEventTap)
    lastPost = Date()
  }

  // Trước mỗi thao tác: máy không khóa, có quyền Trợ năng, đích không phải Synchro, và đích vẫn là app mà tiến trình
  // chính đã duyệt (expectPid). App đổi giữa lúc duyệt và lúc làm thì từ chối, không đoán.
  static func guardPoint(_ p: Params, x: Double, y: Double) throws -> AppInfo {
    try Gate.check(p)
    let skip = Set(p.ints("skipWindows"))
    guard let who = Apps.whoAt(x: x, y: y, skip: skip) else {
      throw HelperError("not_found", "Không có cửa sổ nào ở điểm này")
    }
    if Selfs.isSelf(pid: who.pid, bundleId: who.bundleId) {
      throw HelperError("self_target", "Điểm này nằm trên cửa sổ của Synchro; Synchro không tự bấm vào chính mình")
    }
    if let want = p.num("expectPid"), pid_t(want) != who.pid {
      throw HelperError("target_changed", "Cửa sổ dưới điểm này vừa đổi sang \(who.name)")
    }
    try Session.requireAx()
    return who
  }

  // Phím đi vào app đang giữ tiêu điểm bàn phím (Apps.focused), không phải app ở trước: Spotlight, Alfred, Raycast giữ
  // tiêu điểm mà không lên trước.
  static func guardFront(_ p: Params) throws -> AppInfo {
    try Gate.check(p)
    guard let front = Apps.focused() else { throw HelperError("not_found", "Không có ứng dụng nào nhận bàn phím") }
    if Selfs.isSelf(pid: front.pid, bundleId: front.bundleId) {
      throw HelperError("self_target", "Synchro đang giữ bàn phím; Synchro không gõ vào chính mình")
    }
    if let want = p.num("expectPid"), pid_t(want) != front.pid {
      throw HelperError("target_changed", "Bàn phím vừa chuyển sang \(front.name)")
    }
    try Session.requireAx()
    return front
  }

  // Giữa hai đoạn gõ hay hai lần nhấn: cổng còn mở và bàn phím vẫn ở đúng app đã duyệt.
  static func step(_ p: Params, _ target: AppInfo) throws {
    try Gate.check(p)
    guard let now = Apps.focused(), now.pid == target.pid else {
      let who = Apps.focused()?.name ?? "ứng dụng khác"
      throw HelperError("target_changed", "Bàn phím vừa chuyển từ \(target.name) sang \(who); Synchro dừng gõ")
    }
  }

  // Phím tắt mở trình khởi chạy (Spotlight, Alfred, Raycast, tìm trong Finder): từ đó gõ được lệnh shell hay mở app
  // bị chặn mà không qua thẻ duyệt mở app. Mở app thì dùng công cụ apps.
  static func isLauncherCombo(_ parts: [String]) -> Bool {
    guard parts.last == "space", parts.count > 1 else { return false }
    let mods = Set(parts.dropLast())
    return !mods.isDisjoint(with: ["cmd", "command", "meta", "super", "ctrl", "control", "alt", "option", "opt"])
  }

  static func cursor() -> [String: Any] {
    let loc = CGEvent(source: nil)?.location ?? .zero
    return ["x": loc.x, "y": loc.y]
  }

  static func mouse(_ p: Params) throws -> [String: Any] {
    let action = try p.reqStr("action")
    let x = try p.reqNum("x")
    let y = try p.reqNum("y")
    let pt = CGPoint(x: x, y: y)
    if action == "move" {
      try Gate.check(p)
      try Session.requireAx()
      post(CGEvent(mouseEventSource: source, mouseType: .mouseMoved, mouseCursorPosition: pt, mouseButton: .left))
      return ["x": x, "y": y]
    }
    let who = try guardPoint(p, x: x, y: y)
    let right = p.str("button") == "right"
    let button: CGMouseButton = right ? .right : .left
    let downT: CGEventType = right ? .rightMouseDown : .leftMouseDown
    let upT: CGEventType = right ? .rightMouseUp : .leftMouseUp
    let flags = modifierFlags(p.strings("mods"))
    switch action {
    case "click":
      let count = max(1, min(3, Int(p.num("count") ?? 1)))
      post(CGEvent(mouseEventSource: source, mouseType: .mouseMoved, mouseCursorPosition: pt, mouseButton: button))
      usleep(30_000)
      for i in 1...count {
        try Gate.check(p)
        let down = CGEvent(mouseEventSource: source, mouseType: downT, mouseCursorPosition: pt, mouseButton: button)
        let up = CGEvent(mouseEventSource: source, mouseType: upT, mouseCursorPosition: pt, mouseButton: button)
        down?.setIntegerValueField(.mouseEventClickState, value: Int64(i))
        up?.setIntegerValueField(.mouseEventClickState, value: Int64(i))
        down?.flags = flags
        up?.flags = flags
        post(down)
        usleep(20_000)
        post(up)
        usleep(40_000)
      }
    case "drag":
      let tx = try p.reqNum("toX")
      let ty = try p.reqNum("toY")
      // Điểm thả cũng phải là app đã duyệt (kéo sang app khác có thẻ duyệt riêng cho app đó).
      if let wantEnd = p.num("expectEndPid") {
        let skip = Set(p.ints("skipWindows"))
        guard let end = Apps.whoAt(x: tx, y: ty, skip: skip), end.pid == pid_t(wantEnd) else {
          throw HelperError("target_changed", "Cửa sổ ở điểm thả vừa đổi")
        }
        if Selfs.isSelf(pid: end.pid, bundleId: end.bundleId) {
          throw HelperError("self_target", "Điểm thả nằm trên cửa sổ của Synchro")
        }
      }
      let steps = 12
      post(CGEvent(mouseEventSource: source, mouseType: .mouseMoved, mouseCursorPosition: pt, mouseButton: .left))
      post(CGEvent(mouseEventSource: source, mouseType: .leftMouseDown, mouseCursorPosition: pt, mouseButton: .left))
      for i in 1...steps {
        if let stop = Gate.stopReason(p) {
          // Nhả chuột trước khi dừng để không để nút trái bị giữ.
          let up = CGEventType.leftMouseUp
          post(CGEvent(mouseEventSource: source, mouseType: up, mouseCursorPosition: pt, mouseButton: .left))
          throw stop
        }
        let f = Double(i) / Double(steps)
        let q = CGPoint(x: x + (tx - x) * f, y: y + (ty - y) * f)
        let drag = CGEventType.leftMouseDragged
        post(CGEvent(mouseEventSource: source, mouseType: drag, mouseCursorPosition: q, mouseButton: .left))
        usleep(16_000)
      }
      let end = CGPoint(x: tx, y: ty)
      post(CGEvent(mouseEventSource: source, mouseType: .leftMouseUp, mouseCursorPosition: end, mouseButton: .left))
    case "scroll":
      let dx = Int32(p.num("dx") ?? 0)
      let dy = Int32(p.num("dy") ?? 0)
      post(CGEvent(mouseEventSource: source, mouseType: .mouseMoved, mouseCursorPosition: pt, mouseButton: .left))
      let ev = CGEvent(scrollWheelEvent2Source: source, units: .pixel, wheelCount: 2, wheel1: dy, wheel2: dx, wheel3: 0)
      post(ev)
    default:
      throw HelperError("bad_request", "Không rõ thao tác chuột \(action)")
    }
    return ["target": who.dict]
  }

  static func modifierFlags(_ mods: [String]) -> CGEventFlags {
    var f: CGEventFlags = []
    for m in mods {
      switch m.lowercased() {
      case "cmd", "command", "meta", "super": f.insert(.maskCommand)
      case "shift": f.insert(.maskShift)
      case "alt", "option", "opt": f.insert(.maskAlternate)
      case "ctrl", "control": f.insert(.maskControl)
      case "fn": f.insert(.maskSecondaryFn)
      default: continue
      }
    }
    return f
  }

  static let named: [String: Int] = [
    "return": kVK_Return, "enter": kVK_Return, "tab": kVK_Tab, "space": kVK_Space, "delete": kVK_Delete,
    "backspace": kVK_Delete, "forwarddelete": kVK_ForwardDelete, "escape": kVK_Escape, "esc": kVK_Escape,
    "left": kVK_LeftArrow, "right": kVK_RightArrow, "up": kVK_UpArrow, "down": kVK_DownArrow,
    "home": kVK_Home, "end": kVK_End, "pageup": kVK_PageUp, "pagedown": kVK_PageDown,
    "f1": kVK_F1, "f2": kVK_F2, "f3": kVK_F3, "f4": kVK_F4, "f5": kVK_F5, "f6": kVK_F6, "f7": kVK_F7,
    "f8": kVK_F8, "f9": kVK_F9, "f10": kVK_F10, "f11": kVK_F11, "f12": kVK_F12,
  ]

  // Mã phím của một ký tự theo bố cục bàn phím đang dùng (QWERTY, AZERTY, Telex của macOS…), để ⌘C đúng là ⌘C.
  static func keyCode(for ch: String) -> Int? {
    guard let src = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(),
          let raw = TISGetInputSourceProperty(src, kTISPropertyUnicodeKeyLayoutData) else { return ansi[ch] }
    let data = Unmanaged<CFData>.fromOpaque(raw).takeUnretainedValue() as Data
    return data.withUnsafeBytes { buf -> Int? in
      guard let layout = buf.baseAddress?.assumingMemoryBound(to: UCKeyboardLayout.self) else { return nil }
      for code in 0..<128 {
        var dead: UInt32 = 0
        var len = 0
        var chars = [UniChar](repeating: 0, count: 4)
        let st = UCKeyTranslate(layout, UInt16(code), UInt16(kUCKeyActionDown), 0, UInt32(LMGetKbdType()),
                                OptionBits(kUCKeyTranslateNoDeadKeysBit), &dead, 4, &len, &chars)
        if st == noErr, len > 0, String(utf16CodeUnits: chars, count: len).lowercased() == ch { return code }
      }
      return nil
    } ?? ansi[ch]
  }

  static let ansi: [String: Int] = [
    "a": kVK_ANSI_A, "b": kVK_ANSI_B, "c": kVK_ANSI_C, "d": kVK_ANSI_D, "e": kVK_ANSI_E, "f": kVK_ANSI_F,
    "g": kVK_ANSI_G, "h": kVK_ANSI_H, "i": kVK_ANSI_I, "j": kVK_ANSI_J, "k": kVK_ANSI_K, "l": kVK_ANSI_L,
    "m": kVK_ANSI_M, "n": kVK_ANSI_N, "o": kVK_ANSI_O, "p": kVK_ANSI_P, "q": kVK_ANSI_Q, "r": kVK_ANSI_R,
    "s": kVK_ANSI_S, "t": kVK_ANSI_T, "u": kVK_ANSI_U, "v": kVK_ANSI_V, "w": kVK_ANSI_W, "x": kVK_ANSI_X,
    "y": kVK_ANSI_Y, "z": kVK_ANSI_Z, "0": kVK_ANSI_0, "1": kVK_ANSI_1, "2": kVK_ANSI_2, "3": kVK_ANSI_3,
    "4": kVK_ANSI_4, "5": kVK_ANSI_5, "6": kVK_ANSI_6, "7": kVK_ANSI_7, "8": kVK_ANSI_8, "9": kVK_ANSI_9,
    "-": kVK_ANSI_Minus, "=": kVK_ANSI_Equal, "[": kVK_ANSI_LeftBracket, "]": kVK_ANSI_RightBracket,
    ";": kVK_ANSI_Semicolon, "'": kVK_ANSI_Quote, ",": kVK_ANSI_Comma, ".": kVK_ANSI_Period,
    "/": kVK_ANSI_Slash, "\\": kVK_ANSI_Backslash, "`": kVK_ANSI_Grave,
  ]

  // "cmd+shift+t", "return", "ctrl+c": phần cuối là phím, phần trước là phím bổ trợ.
  static func key(_ p: Params) throws -> [String: Any] {
    let combo = try p.reqStr("keys").lowercased()
    let parts = combo.split(separator: "+").map { String($0).trimmingCharacters(in: .whitespaces) }
    guard let last = parts.last, !last.isEmpty else { throw HelperError("bad_request", "Phím trống") }
    if isLauncherCombo(parts) {
      throw HelperError("blocked", "Phím tắt mở Spotlight hay trình khởi chạy bị chặn; mở ứng dụng bằng công cụ apps")
    }
    let flags = modifierFlags(Array(parts.dropLast()))
    guard let code = named[last] ?? keyCode(for: last) else {
      throw HelperError("bad_request", "Không biết phím \(last)")
    }
    let front = try guardFront(p)
    let repeatN = max(1, min(50, Int(p.num("repeat") ?? 1)))
    for _ in 0..<repeatN {
      try step(p, front)
      let down = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(code), keyDown: true)
      let up = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(code), keyDown: false)
      down?.flags = flags
      up?.flags = flags
      post(down)
      usleep(12_000)
      post(up)
      usleep(12_000)
    }
    return ["target": front.dict]
  }

  // Gõ chữ Unicode (kể cả tiếng Việt có dấu) không phụ thuộc bộ gõ: gửi thẳng chuỗi qua
  // CGEventKeyboardSetUnicodeString.
  static func type(_ p: Params) throws -> [String: Any] {
    guard let text = p.str("text") else { throw HelperError("bad_request", "Thiếu chữ cần gõ") }
    let front = try guardFront(p)
    let units = Array(text.utf16)
    var i = 0
    while i < units.count {
      try step(p, front)
      if units[i] == 0x0A || units[i] == 0x0D {
        post(CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(kVK_Return), keyDown: true))
        post(CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(kVK_Return), keyDown: false))
        i += 1
        usleep(10_000)
        continue
      }
      var end = i
      while end < units.count, end - i < 16, units[end] != 0x0A, units[end] != 0x0D { end += 1 }
      // Không cắt đôi một cặp UTF-16 (emoji, ký tự ngoài BMP).
      if end < units.count, end > i + 1, UTF16.isLeadSurrogate(units[end - 1]) { end -= 1 }
      var chunk = Array(units[i..<end])
      let down = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: true)
      let up = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: false)
      down?.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: &chunk)
      up?.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: &chunk)
      post(down)
      post(up)
      usleep(12_000)
      i = end
    }
    return ["target": front.dict, "typed": units.count]
  }
}
