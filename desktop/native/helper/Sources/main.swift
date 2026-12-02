// synchro-helper: tiến trình con của Synchro Desktop cho chụp màn hình, chuột, phím, Trợ năng, Apple Events.
// Đọc yêu cầu JSON từng dòng trên stdin, trả lời trên stdout. Thoát khi stdin đóng (tiến trình chính đã thoát).
import AppKit
import Foundation

let HELPER_VERSION = "1.1.0"

// Chế độ trình khởi chạy máy chủ MCP: thay tiến trình này bằng lệnh được chỉ định, từ bỏ trách nhiệm TCC.
if CommandLine.arguments.count > 1 && CommandLine.arguments[1] == "--exec-disclaimed" {
  Launcher.execDisclaimed(Array(CommandLine.arguments.dropFirst(2)))
}

var argv = CommandLine.arguments.dropFirst().makeIterator()
while let a = argv.next() {
  if a == "--self-pid", let v = argv.next(), let pid = Int32(v) { Selfs.pids.insert(pid) }
  if a == "--self-bundle", let v = argv.next() { Selfs.bundles.insert(v.lowercased()) }
}
if let parent = NSRunningApplication(processIdentifier: getppid())?.bundleIdentifier {
  Selfs.bundles.insert(parent.lowercased())
}

func handle(_ method: String, _ p: Params) throws -> Any {
  switch method {
  case "ping": return ["version": HELPER_VERSION, "pid": Int(getpid()), "selfPids": Selfs.pids.map { Int($0) }]
  case "perms": return Session.perms()
  case "perms.request": return Session.request(try p.reqStr("kind"))
  case "perms.automation": return ["status": Session.automation(bundleId: try p.reqStr("bundleId"), ask: p.bool("ask"))]
  case "locked": return ["locked": Session.locked()]
  case "displays": return Capture.displays()
  case "screenshot": return try Capture.shot(p)
  case "cursor": return Input.cursor()
  case "mouse": return try Input.mouse(p)
  case "key": return try Input.key(p)
  case "type": return try Input.type(p)
  case "whoAt":
    let skip = Set(p.ints("skipWindows"))
    guard let who = Apps.whoAt(x: try p.reqNum("x"), y: try p.reqNum("y"), skip: skip) else { return NSNull() }
    return who.dict
  case "frontmost": return Apps.frontmost()?.dict ?? NSNull()
  case "focused": return Apps.focused()?.dict ?? NSNull()
  case "apps.handler": return try Apps.handler(p)
  case "apps.running": return Apps.running()
  case "apps.installed": return Apps.installed()
  case "apps.info": return try Apps.info(p)
  case "apps.open": return try Apps.open(p)
  case "apps.focus": return try Apps.control(p, "focus")
  case "apps.hide": return try Apps.control(p, "hide")
  case "apps.quit": return try Apps.control(p, "quit")
  case "windows": return Apps.windows(p)
  case "ax.tree": return try AX.tree(p)
  case "ax.press": return try AX.press(p)
  case "ax.set": return try AX.setValue(p)
  case "ax.menu": return try AX.menu(p)
  case "script": return try Script.run(p)
  case "watch": return Watch.set(p.bool("on"))
  default: throw HelperError("bad_request", "Không có lệnh \(method)")
  }
}

// Yêu cầu chạy tuần tự trên một hàng đợi: thao tác chuột và phím phải đúng thứ tự model gửi.
let work = DispatchQueue(label: "synchro.helper.work")
Thread.detachNewThread {
  while let line = readLine(strippingNewline: true) {
    if line.isEmpty { continue }
    guard let data = line.data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let method = obj["method"] as? String else {
      Out.event("bad_line", ["length": line.count])
      continue
    }
    var params = obj["params"] as? Params ?? [:]
    // Dừng và tạm dừng chạy ngay trên luồng này, không chờ hàng đợi: việc đang chạy thấy cổng đóng ở bước kế tiếp.
    if method == "cancel" || method == "pause" {
      if method == "cancel" { Gate.cancel() } else { Gate.setPaused(params.bool("on")) }
      if let id = obj["id"] { Out.result(id, ["ok": true]) }
      continue
    }
    guard let id = obj["id"] else {
      Out.event("bad_line", ["length": line.count])
      continue
    }
    params["__epoch"] = Gate.epoch()
    work.async {
      do {
        Out.result(id, try handle(method, params))
      } catch let e as HelperError {
        Out.error(id, e)
      } catch {
        Out.error(id, HelperError("internal", error.localizedDescription))
      }
    }
  }
  // stdin đóng: tiến trình chính đã thoát hoặc đã bỏ helper. Trả lời nốt các yêu cầu đã nhận rồi mới thoát.
  work.sync {}
  exit(0)
}
Out.event("ready", ["version": HELPER_VERSION])
RunLoop.main.run()
