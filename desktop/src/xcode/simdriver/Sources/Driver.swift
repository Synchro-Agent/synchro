// Chạm, vuốt, gõ vào máy giả lập bằng đúng khung kiểm thử giao diện của Apple, nên chạy được cả khi máy giả lập không
// có cửa sổ nào hay cửa sổ đang bị che, và không động tới chuột của người dùng. Synchro dựng gói này bằng Xcode của
// người dùng rồi giữ nó chạy trong lúc đang xem máy. Nghe trên 127.0.0.1, mỗi dòng một lệnh JSON; dòng đầu của kết nối
// phải là mã một lần do Synchro đặt.
import Network
import UIKit
import XCTest

final class Driver: XCTestCase {
  private var issues: [String] = []
  private var seen = Date()
  private var token = ""
  private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  // Một thao tác hỏng (ô không nhận chữ, app vừa thoát) chỉ là câu trả lời "không được" cho thao tác đó, không phải bài
  // kiểm thử hỏng làm tắt cả trình điều khiển.
  override func record(_ issue: XCTIssue) { issues.append(issue.compactDescription) }

  @MainActor func testServe() throws {
    continueAfterFailure = true
    let env = ProcessInfo.processInfo.environment
    token = env["SYNCHRO_SIM_TOKEN"] ?? ""
    guard token.count >= 32, let port = NWEndpoint.Port(env["SYNCHRO_SIM_PORT"] ?? "") else {
      return XCTFail("Thiếu cổng hoặc mã của Synchro")
    }
    let p = NWParameters.tcp
    p.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: port)
    let listener = try NWListener(using: p)
    let done = expectation(description: "stop")
    done.assertForOverFulfill = false
    listener.newConnectionHandler = { c in
      c.start(queue: .main)
      self.read(c, Data(), false, done)
    }
    listener.start(queue: .main)
    // Synchro nhắn đều 20 giây một lần. Im lâu nghĩa là app đã tắt: tự dừng để không để lại tiến trình thừa.
    let watch = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { _ in
      if Date().timeIntervalSince(self.seen) > 90 { done.fulfill() }
    }
    wait(for: [done], timeout: 12 * 3600)
    watch.invalidate()
    listener.cancel()
  }

  private func read(_ c: NWConnection, _ rest: Data, _ trusted: Bool, _ done: XCTestExpectation) {
    c.receive(minimumIncompleteLength: 1, maximumLength: 1 << 16) { data, _, end, error in
      var buf = rest + (data ?? Data())
      var ok = trusted
      while let nl = buf.firstIndex(of: 10) {
        let line = Data(buf[buf.startIndex..<nl])
        buf = Data(buf[buf.index(after: nl)...])
        guard let j = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any] else { return c.cancel() }
        if !ok {
          guard j["token"] as? String == self.token else { return c.cancel() }
          ok = true
          continue
        }
        self.seen = Date()
        var out = MainActor.assumeIsolated { self.run(j, done) }
        out["id"] = j["id"]
        self.seen = Date()
        let body = (try? JSONSerialization.data(withJSONObject: out)) ?? Data("{\"error\":\"json\"}".utf8)
        c.send(content: body + Data([10]), completion: .contentProcessed { _ in })
      }
      if end || error != nil || buf.count > 1 << 20 { return c.cancel() }
      self.read(c, buf, ok, done)
    }
  }

  @MainActor private func run(_ j: [String: Any], _ done: XCTestExpectation) -> [String: Any] {
    // Lời hỏi thăm có thể tới giữa một thao tác đang chờ: không được xóa lỗi của thao tác đó.
    if j["op"] as? String == "ping" { return [:] }
    issues = []
    var out: [String: Any] = [:]
    switch j["op"] as? String {
    case "tap":
      let p = point(j, "")
      let hold = j["hold"] as? Double ?? 0
      if hold > 0 { p.press(forDuration: hold) } else if j["count"] as? Int == 2 { p.doubleTap() } else { p.tap() }
    case "swipe":
      let v = XCUIGestureVelocity(rawValue: CGFloat(j["speed"] as? Double ?? 1000))
      point(j, "").press(forDuration: 0.03, thenDragTo: point(j, "2"), withVelocity: v,
        thenHoldForDuration: j["stay"] as? Double ?? 0)
    case "type": out = type(j)
    case "home": XCUIDevice.shared.press(.home)
    case "rotate": XCUIDevice.shared.orientation = UIDeviceOrientation(rawValue: j["to"] as? Int ?? 1) ?? .portrait
    case "tree": out = tree(j)
    case "stop": done.fulfill()
    default: out["error"] = "bad_op"
    }
    if out["error"] == nil, let e = issues.first { out["error"] = e }
    return out
  }

  // Chạm qua màn hình chính của hệ thống, không qua app đang mở: chạm qua app thì phải đợi app hết hoạt ảnh, app có
  // vòng quay chờ sẽ làm kẹt cả phút. Màn hình chính của iPhone luôn đứng dọc kể cả khi máy nằm ngang, của iPad thì
  // xoay theo: chọn cặp tọa độ hợp với khung thật của nó.
  @MainActor private func point(_ j: [String: Any], _ n: String) -> XCUICoordinate {
    let f = springboard.frame
    let shown = (f.width > f.height) == (j["wide"] as? Bool ?? false)
    let x = j[(shown ? "x" : "nx") + n] as? Double ?? 0
    let y = j[(shown ? "y" : "ny") + n] as? Double ?? 0
    return springboard.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y))
  }

  @MainActor private func front(_ j: [String: Any]) -> XCUIApplication {
    let ids = j["apps"] as? [String] ?? []
    return ids.lazy.map { XCUIApplication(bundleIdentifier: $0) }.first { $0.state == .runningForeground }
      ?? springboard
  }

  @MainActor private func type(_ j: [String: Any]) -> [String: Any] {
    let app = front(j)
    let hit = app.descendants(matching: .any).matching(NSPredicate(format: "hasKeyboardFocus == true")).firstMatch
    guard hit.exists else { return ["error": "no_focus"] }
    if hit.elementType == .secureTextField && j["secure"] as? Bool != true { return ["error": "secure"] }
    hit.typeText((j["text"] as? String ?? ""))
    return [:]
  }

  // Cây giao diện gọn: chỉ phần tử có chữ, có mã nhận dạng hay bấm được, kèm khung theo điểm.
  @MainActor private func tree(_ j: [String: Any]) -> [String: Any] {
    let app = front(j)
    guard let root = try? app.snapshot() else { return ["error": "tree"] }
    var list: [[String: Any]] = []
    func walk(_ e: XCUIElementSnapshot) {
      guard list.count < 300 else { return }
      let f = e.frame
      let value = e.value as? String ?? ""
      if !(e.label.isEmpty && e.identifier.isEmpty && value.isEmpty) && f.width > 0 && f.height > 0 {
        list.append(["t": Int(e.elementType.rawValue), "l": e.label, "i": e.identifier,
          "v": e.elementType == .secureTextField ? "" : value, "on": e.isEnabled,
          "f": [f.minX, f.minY, f.width, f.height].map { Int($0.rounded()) }])
      }
      e.children.forEach(walk)
    }
    walk(root)
    return ["app": app == springboard ? "" : app.label, "list": list]
  }
}
