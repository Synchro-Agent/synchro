// JSON-RPC theo dòng qua stdin/stdout giữa tiến trình chính của Synchro và synchro-helper.
// Yêu cầu: {"id":1,"method":"…","params":{…}} · trả lời: {"id":1,"result":…} hoặc {"id":1,"error":{"code","message"}}
// · sự kiện không có id: {"event":"user_input","kind":"mouse"}.
import Foundation

struct HelperError: Error {
  let code: String
  let message: String
  init(_ code: String, _ message: String) {
    self.code = code
    self.message = message
  }
}

typealias Params = [String: Any]

enum Out {
  private static let queue = DispatchQueue(label: "synchro.helper.out")

  static func write(_ obj: [String: Any]) {
    queue.sync {
      guard let data = try? JSONSerialization.data(withJSONObject: obj, options: []) else {
        // Kết quả không mã hóa được thì vẫn phải trả lời, để bên gọi không chờ tới hết hạn.
        FileHandle.standardError.write("helper: không mã hóa được JSON\n".data(using: .utf8)!)
        return
      }
      var line = data
      line.append(0x0A)
      FileHandle.standardOutput.write(line)
    }
  }

  static func result(_ id: Any, _ value: Any) {
    write(["id": id, "result": value])
  }

  static func error(_ id: Any, _ e: HelperError) {
    write(["id": id, "error": ["code": e.code, "message": e.message]])
  }

  static func event(_ name: String, _ data: [String: Any]) {
    var obj = data
    obj["event"] = name
    write(obj)
  }
}

extension Dictionary where Key == String, Value == Any {
  func num(_ k: String) -> Double? {
    if let n = self[k] as? NSNumber { return n.doubleValue }
    return nil
  }

  func reqNum(_ k: String) throws -> Double {
    guard let n = num(k), n.isFinite else { throw HelperError("bad_request", "Thiếu số \(k)") }
    return n
  }

  func str(_ k: String) -> String? {
    return self[k] as? String
  }

  func reqStr(_ k: String) throws -> String {
    guard let s = str(k), !s.isEmpty else { throw HelperError("bad_request", "Thiếu chuỗi \(k)") }
    return s
  }

  func bool(_ k: String) -> Bool {
    if let b = self[k] as? Bool { return b }
    if let n = self[k] as? NSNumber { return n.boolValue }
    return false
  }

  func strings(_ k: String) -> [String] {
    return (self[k] as? [Any])?.compactMap { $0 as? String } ?? []
  }

  func ints(_ k: String) -> [Int] {
    return (self[k] as? [Any])?.compactMap { ($0 as? NSNumber)?.intValue } ?? []
  }
}
