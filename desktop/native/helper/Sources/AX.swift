// Cây Trợ năng (AX) rút gọn của cửa sổ trước và thao tác theo phần tử: đáng tin hơn click theo tọa độ.
import AppKit
import ApplicationServices
import Foundation

enum AX {
  private static var cache: [String: AXUIElement] = [:]
  private static var cachePid: pid_t = 0

  private static func attr(_ el: AXUIElement, _ name: String) -> AnyObject? {
    var v: AnyObject?
    return AXUIElementCopyAttributeValue(el, name as CFString, &v) == .success ? v : nil
  }

  private static func text(_ el: AXUIElement, _ name: String) -> String? {
    if let s = attr(el, name) as? String, !s.isEmpty { return s.count > 120 ? String(s.prefix(120)) + "…" : s }
    if let n = attr(el, name) as? NSNumber { return n.stringValue }
    return nil
  }

  private static func frame(_ el: AXUIElement) -> [Double]? {
    guard let pv = attr(el, kAXPositionAttribute), let sv = attr(el, kAXSizeAttribute) else { return nil }
    var pt = CGPoint.zero
    var sz = CGSize.zero
    // swiftlint:disable force_cast
    AXValueGetValue(pv as! AXValue, .cgPoint, &pt)
    AXValueGetValue(sv as! AXValue, .cgSize, &sz)
    // swiftlint:enable force_cast
    let v: [Double] = [Double(pt.x), Double(pt.y), Double(sz.width), Double(sz.height)]
    return v.map { ($0 * 10).rounded() / 10 }
  }

  private static func target(_ p: Params) throws -> AppInfo {
    if let pid = p.num("pid") { return AppInfo.of(pid: pid_t(pid)) }
    guard let front = Apps.frontmost() else { throw HelperError("not_found", "Không có ứng dụng nào ở trước") }
    return front
  }

  static func tree(_ p: Params) throws -> [String: Any] {
    try Gate.check(p)
    try Session.requireAx()
    let app = try target(p)
    if Selfs.isSelf(pid: app.pid, bundleId: app.bundleId) {
      throw HelperError("self_target", "Không đọc cây giao diện của chính Synchro")
    }
    let root = AXUIElementCreateApplication(app.pid)
    let focused = attr(root, kAXFocusedWindowAttribute) as! AXUIElement?
    let win = focused ?? (attr(root, kAXWindowsAttribute) as? [AXUIElement])?.first
    guard let start = win else { throw HelperError("not_found", "\(app.name) không có cửa sổ nào đang mở") }
    cache = [:]
    cachePid = app.pid
    let maxNodes = Int(p.num("maxNodes") ?? 400)
    let maxDepth = Int(p.num("maxDepth") ?? 14)
    var lines: [String] = []
    var n = 0
    func walk(_ el: AXUIElement, _ depth: Int) {
      if n >= maxNodes || depth > maxDepth { return }
      n += 1
      let id = "e\(n)"
      cache[id] = el
      let role = text(el, kAXRoleAttribute) ?? "?"
      var line = String(repeating: "  ", count: depth) + id + " " + role.replacingOccurrences(of: "AX", with: "")
      if let t = text(el, kAXTitleAttribute) { line += " \"\(t)\"" }
      if let d = text(el, kAXDescriptionAttribute) { line += " desc=\"\(d)\"" }
      if let v = text(el, kAXValueAttribute) { line += " value=\"\(v)\"" }
      if let f = frame(el) { line += " [\(f.map { String(Int($0)) }.joined(separator: ","))]" }
      var names: CFArray?
      if AXUIElementCopyActionNames(el, &names) == .success, let acts = names as? [String], !acts.isEmpty {
        let kept = acts.filter { !$0.hasPrefix("AXShowMenu") || acts.count == 1 }
        let short = kept.map { $0.replacingOccurrences(of: "AX", with: "") }
        line += " {" + short.joined(separator: ",") + "}"
      }
      if let en = attr(el, kAXEnabledAttribute) as? Bool, !en { line += " (tắt)" }
      lines.append(line)
      for child in (attr(el, kAXChildrenAttribute) as? [AXUIElement]) ?? [] { walk(child, depth + 1) }
    }
    walk(start, 0)
    return ["app": app.dict, "tree": lines.joined(separator: "\n"), "nodes": n, "truncated": n >= maxNodes]
  }

  private static func element(_ p: Params) throws -> AXUIElement {
    let id = try p.reqStr("id")
    guard let el = cache[id] else {
      throw HelperError("not_found", "Không còn phần tử \(id); đọc lại cây giao diện (tree) rồi thử lại")
    }
    var pid: pid_t = 0
    AXUIElementGetPid(el, &pid)
    if Selfs.isSelf(pid: pid, bundleId: AppInfo.of(pid: pid).bundleId) {
      throw HelperError("self_target", "Không thao tác trên giao diện của chính Synchro")
    }
    if let want = p.num("expectPid"), pid_t(want) != pid {
      throw HelperError("target_changed", "Phần tử này thuộc ứng dụng khác với ứng dụng đã duyệt")
    }
    return el
  }

  static func press(_ p: Params) throws -> [String: Any] {
    try Gate.check(p)
    try Session.requireAx()
    let el = try element(p)
    for action in [kAXPressAction, "AXPick", kAXConfirmAction] {
      if AXUIElementPerformAction(el, action as CFString) == .success { return ["pressed": true] }
    }
    throw HelperError("ax_failed", "Phần tử này không bấm được")
  }

  static func setValue(_ p: Params) throws -> [String: Any] {
    try Gate.check(p)
    try Session.requireAx()
    let el = try element(p)
    guard let value = p.str("value") else { throw HelperError("bad_request", "Thiếu giá trị") }
    AXUIElementSetAttributeValue(el, kAXFocusedAttribute as CFString, kCFBooleanTrue)
    let st = AXUIElementSetAttributeValue(el, kAXValueAttribute as CFString, value as CFString)
    if st != .success { throw HelperError("ax_failed", "Không đặt được giá trị (mã \(st.rawValue))") }
    return ["set": true]
  }

  private static func norm(_ s: String) -> String {
    return s.replacingOccurrences(of: "…", with: "...").trimmingCharacters(in: .whitespaces).lowercased()
  }

  // Bấm mục menu theo đường dẫn tiêu đề: ["File", "Export…"]. Không cần mở menu ra trước.
  static func menu(_ p: Params) throws -> [String: Any] {
    try Gate.check(p)
    try Session.requireAx()
    let app = try target(p)
    if Selfs.isSelf(pid: app.pid, bundleId: app.bundleId) {
      throw HelperError("self_target", "Không bấm menu của chính Synchro")
    }
    if let want = p.num("expectPid"), pid_t(want) != app.pid {
      throw HelperError("target_changed", "Ứng dụng ở trước vừa đổi sang \(app.name)")
    }
    let path = p.strings("path")
    if path.isEmpty { throw HelperError("bad_request", "Thiếu đường dẫn menu") }
    let root = AXUIElementCreateApplication(app.pid)
    guard let bar = attr(root, kAXMenuBarAttribute) else {
      throw HelperError("not_found", "\(app.name) không có thanh menu")
    }
    // swiftlint:disable:next force_cast
    var cur = bar as! AXUIElement
    for (i, title) in path.enumerated() {
      var kids = (attr(cur, kAXChildrenAttribute) as? [AXUIElement]) ?? []
      // Mục của thanh menu chứa một AXMenu; đi xuống menu đó để tìm mục con.
      if kids.count == 1, text(kids[0], kAXRoleAttribute) == "AXMenu" {
        kids = (attr(kids[0], kAXChildrenAttribute) as? [AXUIElement]) ?? []
      }
      guard let next = kids.first(where: { norm(text($0, kAXTitleAttribute) ?? "") == norm(title) }) else {
        let have = kids.compactMap { text($0, kAXTitleAttribute) }.prefix(30).joined(separator: ", ")
        throw HelperError("not_found", "Không thấy mục menu \"\(title)\". Có: \(have)")
      }
      cur = next
      if i == path.count - 1 {
        if AXUIElementPerformAction(cur, kAXPressAction as CFString) != .success {
          throw HelperError("ax_failed", "Không bấm được mục menu \"\(title)\"")
        }
      }
    }
    return ["pressed": path.joined(separator: " › ")]
  }
}
