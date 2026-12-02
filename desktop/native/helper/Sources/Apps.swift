// Ứng dụng và cửa sổ: liệt kê, mở, đưa lên trước, ẩn, thoát, và tìm app nằm dưới một điểm trên màn hình.
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

enum Selfs {
  // Tiến trình của chính Synchro: helper không bao giờ click hay gõ vào đây (quy tắc R13), dù tiến trình chính có xin.
  static var pids: Set<pid_t> = [getppid()]
  static var bundles: Set<String> = []

  static func isSelf(pid: pid_t, bundleId: String?) -> Bool {
    if pids.contains(pid) { return true }
    if let b = bundleId, bundles.contains(b.lowercased()) { return true }
    return false
  }
}

struct AppInfo {
  let pid: pid_t
  let bundleId: String?
  let name: String
  let path: String?

  var dict: [String: Any] {
    var d: [String: Any] = ["pid": Int(pid), "name": name]
    if let b = bundleId { d["bundleId"] = b }
    if let p = path { d["path"] = p }
    d["self"] = Selfs.isSelf(pid: pid, bundleId: bundleId)
    return d
  }

  static func of(pid: pid_t) -> AppInfo {
    let app = NSRunningApplication(processIdentifier: pid)
    let name = app?.localizedName ?? app?.bundleURL?.deletingPathExtension().lastPathComponent ?? "pid \(pid)"
    return AppInfo(pid: pid, bundleId: app?.bundleIdentifier, name: name, path: app?.bundleURL?.path)
  }
}

enum Apps {
  static func running() -> [[String: Any]] {
    return NSWorkspace.shared.runningApplications
      .filter { $0.activationPolicy == .regular }
      .map { app in
        var d = AppInfo.of(pid: app.processIdentifier).dict
        d["active"] = app.isActive
        d["hidden"] = app.isHidden
        return d
      }
  }

  static func installed() -> [[String: Any]] {
    let fm = FileManager.default
    var roots = ["/Applications", "/Applications/Utilities", "/System/Applications", "/System/Applications/Utilities"]
    // Keychain Access, Directory Utility… nằm ở đây; cần thấy để mức "bị chặn" khớp đúng theo tên.
    roots.append("/System/Library/CoreServices/Applications")
    roots.append(NSHomeDirectory() + "/Applications")
    var seen = Set<String>()
    var out: [[String: Any]] = []
    for root in roots {
      guard let items = try? fm.contentsOfDirectory(atPath: root) else { continue }
      for item in items where item.hasSuffix(".app") {
        let path = root + "/" + item
        if seen.contains(path) { continue }
        seen.insert(path)
        let bundle = Bundle(path: path)
        let info = bundle?.infoDictionary ?? [:]
        let fallback = (item as NSString).deletingPathExtension
        let name = (info["CFBundleDisplayName"] as? String) ?? (info["CFBundleName"] as? String) ?? fallback
        var d: [String: Any] = ["name": name, "path": path, "file": fallback]
        if let b = bundle?.bundleIdentifier { d["bundleId"] = b }
        out.append(d)
      }
    }
    return out
  }

  // Tìm app theo bundle id, đường dẫn .app, hoặc tên (tên hiển thị hay tên tệp, không phân biệt hoa thường).
  static func resolve(_ p: Params) throws -> URL {
    if let b = p.str("bundleId"), let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: b) {
      return url
    }
    if let path = p.str("path"), path.hasSuffix(".app"), FileManager.default.fileExists(atPath: path) {
      return URL(fileURLWithPath: path)
    }
    if let name = p.str("name")?.lowercased() {
      for app in installed() {
        let n = (app["name"] as? String)?.lowercased()
        let f = (app["file"] as? String)?.lowercased()
        if n == name || f == name, let path = app["path"] as? String { return URL(fileURLWithPath: path) }
      }
    }
    throw HelperError("not_found", "Không tìm thấy ứng dụng trên máy")
  }

  static func info(_ p: Params) throws -> [String: Any] {
    let url = try resolve(p)
    let bundle = Bundle(url: url)
    let info = bundle?.infoDictionary ?? [:]
    let fallback = url.deletingPathExtension().lastPathComponent
    let name = (info["CFBundleDisplayName"] as? String) ?? (info["CFBundleName"] as? String) ?? fallback
    var d: [String: Any] = ["name": name, "path": url.path]
    if let b = bundle?.bundleIdentifier { d["bundleId"] = b }
    return d
  }

  static func open(_ p: Params) throws -> [String: Any] {
    try Gate.check(p)
    let cfg = NSWorkspace.OpenConfiguration()
    cfg.activates = !p.bool("background")
    cfg.hides = p.bool("hidden")
    let sem = DispatchSemaphore(value: 0)
    var opened: NSRunningApplication?
    var failure: Error?
    let done: (NSRunningApplication?, Error?) -> Void = { app, err in
      opened = app
      failure = err
      sem.signal()
    }
    let hasApp = p.str("bundleId") != nil || p.str("path") != nil || p.str("name") != nil
    let appURL = hasApp ? try resolve(p) : nil
    let appBundle = appURL.flatMap { Bundle(url: $0) }?.bundleIdentifier ?? ""
    if Selfs.bundles.contains(appBundle.lowercased()) {
      throw HelperError("self_target", "Không mở lại chính Synchro")
    }
    var targets: [URL] = []
    if let file = p.str("file") { targets.append(URL(fileURLWithPath: file)) }
    if let u = p.str("url"), let url = URL(string: u) { targets.append(url) }
    if !targets.isEmpty {
      if let app = appURL {
        NSWorkspace.shared.open(targets, withApplicationAt: app, configuration: cfg, completionHandler: done)
      } else if targets.count == 1 {
        NSWorkspace.shared.open(targets[0], configuration: cfg, completionHandler: done)
      } else {
        throw HelperError("bad_request", "Mở nhiều đích thì phải chỉ rõ ứng dụng")
      }
    } else if let app = appURL {
      NSWorkspace.shared.openApplication(at: app, configuration: cfg, completionHandler: done)
    } else {
      throw HelperError("bad_request", "Thiếu ứng dụng, tệp hoặc URL cần mở")
    }
    if sem.wait(timeout: .now() + 30) == .timedOut { throw HelperError("timeout", "Ứng dụng chưa mở xong sau 30 giây") }
    if let e = failure { throw HelperError("open_failed", e.localizedDescription) }
    guard let app = opened else { return ["opened": true] }
    return AppInfo.of(pid: app.processIdentifier).dict
  }

  static func find(_ p: Params) throws -> NSRunningApplication {
    if let pid = p.num("pid"), let app = NSRunningApplication(processIdentifier: pid_t(pid)) { return app }
    if let b = p.str("bundleId"), let app = NSRunningApplication.runningApplications(withBundleIdentifier: b).first {
      return app
    }
    if let name = p.str("name")?.lowercased() {
      let match = NSWorkspace.shared.runningApplications.first { ($0.localizedName ?? "").lowercased() == name }
      if let app = match { return app }
    }
    throw HelperError("not_found", "Ứng dụng này đang không chạy")
  }

  static func control(_ p: Params, _ action: String) throws -> [String: Any] {
    try Gate.check(p)
    let app = try find(p)
    if Selfs.isSelf(pid: app.processIdentifier, bundleId: app.bundleIdentifier) {
      throw HelperError("self_target", "Không thao tác trên cửa sổ của chính Synchro")
    }
    var ok = false
    switch action {
    case "focus":
      if #available(macOS 14.0, *) {
        ok = app.activate(from: NSRunningApplication.current, options: [.activateAllWindows])
        if !ok { ok = app.activate(options: [.activateAllWindows]) }
      } else {
        ok = app.activate(options: [.activateAllWindows, .activateIgnoringOtherApps])
      }
    case "hide":
      ok = app.hide()
    case "quit":
      ok = app.terminate()
    default:
      throw HelperError("bad_request", "Không rõ thao tác \(action)")
    }
    var d = AppInfo.of(pid: app.processIdentifier).dict
    d["ok"] = ok
    return d
  }

  static func windows(_ p: Params) -> [[String: Any]] {
    let opts: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
    let list = (CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]]) ?? []
    let wantPid = p.num("pid").map { pid_t($0) }
    let rule = HideRule(p)
    var out: [[String: Any]] = []
    for w in list {
      guard (w[kCGWindowLayer as String] as? Int) == 0 else { continue }
      guard let pidNum = w[kCGWindowOwnerPID as String] as? Int else { continue }
      let pid = pid_t(pidNum)
      if let want = wantPid, want != pid { continue }
      let info = AppInfo.of(pid: pid)
      // Tiêu đề cửa sổ của app bị chặn (mật khẩu, ngân hàng) không bao giờ rời máy.
      if rule.hides(bundleId: info.bundleId, name: info.name) { continue }
      var d = info.dict
      d["id"] = w[kCGWindowNumber as String] as? Int ?? 0
      if let title = w[kCGWindowName as String] as? String, !title.isEmpty { d["title"] = title }
      if let b = w[kCGWindowBounds as String] as? [String: Any],
         let r = CGRect(dictionaryRepresentation: b as CFDictionary) {
        d["frame"] = [r.origin.x, r.origin.y, r.size.width, r.size.height]
      }
      out.append(d)
    }
    return out
  }

  // App nhận click tại điểm (x, y) theo tọa độ màn hình (điểm, gốc trên trái). Ưu tiên phép thử của Trợ năng (đúng như
  // máy chủ cửa sổ định tuyến chuột, bỏ qua cửa sổ xuyên chuột như viền "Synchro đang điều khiển"); không có quyền thì
  // dựa vào danh sách cửa sổ, bỏ những cửa sổ tiến trình chính khai là xuyên chuột.
  //
  // Phép thử Trợ năng có thể trả về chính viền xuyên chuột của Synchro (luôn trên cùng). Khi kết quả là tiến trình của
  // Synchro, dò lại theo danh sách cửa sổ, bỏ các cửa sổ xuyên chuột đã khai: dưới viền là app thật thì lấy app đó, còn
  // cửa sổ thật của Synchro (cửa sổ chính, tấm duyệt) vẫn trả về Synchro để bị từ chối.
  static func whoAt(x: Double, y: Double, skip: Set<Int>) -> AppInfo? {
    if AXIsProcessTrusted() {
      var el: AXUIElement?
      let sys = AXUIElementCreateSystemWide()
      if AXUIElementCopyElementAtPosition(sys, Float(x), Float(y), &el) == .success, let found = el {
        var pid: pid_t = 0
        if AXUIElementGetPid(found, &pid) == .success {
          let who = AppInfo.of(pid: pid)
          if !Selfs.isSelf(pid: who.pid, bundleId: who.bundleId) { return who }
        }
      }
    }
    let opts: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
    let list = (CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]]) ?? []
    let pt = CGPoint(x: x, y: y)
    for w in list {
      let id = w[kCGWindowNumber as String] as? Int ?? 0
      if skip.contains(id) { continue }
      let layer = w[kCGWindowLayer as String] as? Int ?? 0
      if layer < 0 || layer > 1000 { continue }
      if let alpha = w[kCGWindowAlpha as String] as? Double, alpha < 0.01 { continue }
      guard let b = w[kCGWindowBounds as String] as? [String: Any],
            let r = CGRect(dictionaryRepresentation: b as CFDictionary), r.contains(pt) else { continue }
      guard let pidNum = w[kCGWindowOwnerPID as String] as? Int else { continue }
      return AppInfo.of(pid: pid_t(pidNum))
    }
    return nil
  }

  static func frontmost() -> AppInfo? {
    guard let app = NSWorkspace.shared.frontmostApplication else { return nil }
    return AppInfo.of(pid: app.processIdentifier)
  }

  // App đang nhận bàn phím. Khác app ở trước khi một bảng không kích hoạt (Spotlight, Alfred, Raycast, hộp nhập của bộ
  // gõ) giữ tiêu điểm: phím gửi đi vào bảng đó, nên mức và expectPid phải xét theo app này.
  static func focused() -> AppInfo? {
    if AXIsProcessTrusted() {
      let sys = AXUIElementCreateSystemWide()
      var v: AnyObject?
      if AXUIElementCopyAttributeValue(sys, kAXFocusedApplicationAttribute as CFString, &v) == .success,
         let raw = v, CFGetTypeID(raw) == AXUIElementGetTypeID() {
        var pid: pid_t = 0
        // swiftlint:disable:next force_cast
        if AXUIElementGetPid(raw as! AXUIElement, &pid) == .success, pid > 0 { return AppInfo.of(pid: pid) }
      }
    }
    return frontmost()
  }

  // App mặc định mở một tệp hay liên kết, để tiến trình chính xét mức của app thật sự sẽ nhận tệp (Terminal cho
  // .command, Python Launcher cho .py…), và tệp có quyền chạy hay không.
  static func handler(_ p: Params) throws -> [String: Any] {
    let target: URL
    if let f = p.str("file") {
      target = URL(fileURLWithPath: f)
    } else if let u = p.str("url"), let url = URL(string: u) {
      target = url
    } else {
      throw HelperError("bad_request", "Thiếu tệp hoặc liên kết")
    }
    guard let app = NSWorkspace.shared.urlForApplication(toOpen: target) else {
      throw HelperError("not_found", "Không có ứng dụng nào mở được tệp này")
    }
    var d = try info(["path": app.path])
    if target.isFileURL {
      var dir: ObjCBool = false
      let exists = FileManager.default.fileExists(atPath: target.path, isDirectory: &dir)
      d["executable"] = exists && !dir.boolValue && FileManager.default.isExecutableFile(atPath: target.path)
    }
    return d
  }
}
