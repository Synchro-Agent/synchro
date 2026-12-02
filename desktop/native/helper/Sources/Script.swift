// AppleScript và JXA chạy trong hộp cát: osascript con, bọc bằng sandbox-exec với hồ sơ chỉ cho
// - gửi Apple Events tới đúng các app đích đã được duyệt (allowEvents), không app nào khác;
// - không chạy tiến trình nào (do shell script, «event sysoexec», NSTask đều thất bại), không mở tệp hay URL qua
//   LaunchServices, không ghi tệp ngoài thư mục tạm, không đọc khóa SSH, Keychain, dữ liệu của Synchro, không ra mạng.
// Phân loại tĩnh ở tiến trình chính chỉ quyết định thẻ duyệt; ranh giới thật là hồ sơ này, nên cách viết lách kiểu
// "do shell" & " script" hay Application("Ter"+"minal") cũng không thoát ra được.
import AppKit
import Foundation

enum Script {
  private static let lock = NSLock()
  private static var current: Process?

  static func killRunning() {
    lock.lock()
    let p = current
    lock.unlock()
    if let proc = p, proc.isRunning { proc.terminate() }
  }

  static func run(_ p: Params) throws -> [String: Any] {
    try Gate.check(p)
    let source = try p.reqStr("source")
    let jxa = p.str("lang") == "jxa"
    let targets = p.strings("allowEvents").filter { isBundleId($0) }
    if targets.isEmpty { throw HelperError("bad_request", "Thiếu ứng dụng đích (bundle id) cho script") }
    for t in targets { try ensureRunning(t) }
    let proc = Process()
    proc.executableURL = URL(fileURLWithPath: "/usr/bin/sandbox-exec")
    var args = ["-p", profile(targets, denyRead: p.strings("denyRead")), "/usr/bin/osascript"]
    if jxa { args += ["-l", "JavaScript"] }
    args.append("-")
    proc.arguments = args
    let input = Pipe()
    let output = Pipe()
    let errors = Pipe()
    proc.standardInput = input
    proc.standardOutput = output
    proc.standardError = errors
    var out = Data()
    var err = Data()
    let group = DispatchGroup()
    group.enter()
    DispatchQueue.global().async {
      out = output.fileHandleForReading.readDataToEndOfFile()
      group.leave()
    }
    group.enter()
    DispatchQueue.global().async {
      err = errors.fileHandleForReading.readDataToEndOfFile()
      group.leave()
    }
    do {
      try proc.run()
    } catch {
      throw HelperError("unsupported", "Không chạy được trình chạy script trong hộp cát: \(error.localizedDescription)")
    }
    lock.lock()
    current = proc
    lock.unlock()
    defer {
      lock.lock()
      current = nil
      lock.unlock()
    }
    input.fileHandleForWriting.write(source.data(using: .utf8) ?? Data())
    try? input.fileHandleForWriting.close()
    let deadline = Date().addingTimeInterval((p.num("timeoutMs") ?? 110_000) / 1000)
    var stop: HelperError?
    while proc.isRunning {
      if let why = Gate.stopReason(p) {
        stop = why
      } else if Date() > deadline {
        stop = HelperError("timeout", "Script chạy quá lâu nên đã bị dừng")
      }
      if stop != nil {
        proc.terminate()
        break
      }
      usleep(50_000)
    }
    proc.waitUntilExit()
    group.wait()
    // Gate.cancel có thể đã dừng osascript trước khi vòng chờ kịp thấy: báo đúng lý do dừng, không báo "script lỗi".
    if let s = stop ?? Gate.stopReason(p) { throw s }
    let text = String(data: out, encoding: .utf8)?.trimmingCharacters(in: .newlines) ?? ""
    if proc.terminationStatus != 0 { throw fail(String(data: err, encoding: .utf8) ?? "") }
    return ["result": text]
  }

  static func isBundleId(_ s: String) -> Bool {
    return s.range(of: "^[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)+$", options: .regularExpression) != nil
  }

  // Hộp cát chặn mở app qua LaunchServices, nên helper (ngoài hộp cát) mở sẵn app đích ở chế độ nền.
  private static func ensureRunning(_ bundleId: String) throws {
    if !NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).isEmpty { return }
    guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleId) else {
      throw HelperError("not_found", "Không tìm thấy ứng dụng \(bundleId) trên máy")
    }
    let cfg = NSWorkspace.OpenConfiguration()
    cfg.activates = false
    let sem = DispatchSemaphore(value: 0)
    var failure: Error?
    NSWorkspace.shared.openApplication(at: url, configuration: cfg) { _, e in
      failure = e
      sem.signal()
    }
    if sem.wait(timeout: .now() + 20) == .timedOut {
      throw HelperError("timeout", "Ứng dụng \(bundleId) chưa mở xong sau 20 giây")
    }
    if let e = failure { throw HelperError("open_failed", e.localizedDescription) }
  }

  private static func quote(_ s: String) -> String {
    return "\"" + s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\""
  }

  static func profile(_ targets: [String], denyRead: [String]) -> String {
    let home = NSHomeDirectory()
    let secret = [
      ".ssh", ".aws", ".gnupg", ".kube", ".docker", ".config/gh", ".config/gcloud", ".azure", ".netrc", ".npmrc",
      ".pypirc", ".git-credentials", "Library/Keychains", "Library/Cookies", "Library/Messages",
      "Library/Application Support/com.apple.TCC",
    ].map { home + "/" + $0 } + denyRead.filter { $0.hasPrefix("/") }
    let dest = targets.map { "(appleevent-destination \(quote($0)))" }.joined(separator: " ")
    let reads = secret.map { "(subpath \(quote($0)))" }.joined(separator: " ")
    return [
      "(version 1)",
      "(allow default)",
      "(deny process-exec*)",
      "(allow process-exec (literal \"/usr/bin/osascript\"))",
      "(deny process-fork)",
      "(deny lsopen)",
      "(deny appleevent-send)",
      "(allow appleevent-send \(dest))",
      "(deny file-write*)",
      "(allow file-write* (subpath \"/private/var/folders\") (subpath \"/dev\"))",
      "(deny file-read* \(reads))",
      "(deny network-outbound (remote ip \"*:*\"))",
    ].joined(separator: "\n")
  }

  // osascript báo lỗi trên stderr dạng "0:20: execution error: <lời> (<mã>)".
  static func fail(_ stderr: String) -> HelperError {
    let line = stderr.split(separator: "\n").last.map(String.init) ?? stderr
    var num = 0
    if let r = line.range(of: "\\((-?\\d+)\\)\\s*$", options: .regularExpression) {
      num = Int(line[r].trimmingCharacters(in: CharacterSet(charactersIn: "() \t"))) ?? 0
    }
    var msg = line
    if let r = line.range(of: "execution error: ") { msg = String(line[r.upperBound...]) }
    if num == -1743 {
      return HelperError("no_automation_permission", "macOS chưa cho Synchro điều khiển ứng dụng này (Tự động hóa)")
    }
    if num == 100_013 || num == -54 || num == -5000 || num == -600 {
      return HelperError(
        "script_confined",
        "Script bị chặn vì cố làm việc ngoài ứng dụng đích (chạy lệnh, mở hay điều khiển ứng dụng khác, ghi tệp, " +
          "đọc tệp bí mật, ra mạng). Chỉ nhắm đúng ứng dụng đã duyệt; lệnh shell thì dùng shell_run")
    }
    if num == -1728 || num == -10814 { return HelperError("not_found", msg) }
    return HelperError("script_error", msg.isEmpty ? "Script lỗi" : msg)
  }
}
