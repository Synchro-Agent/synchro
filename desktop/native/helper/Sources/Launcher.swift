// Trình khởi chạy máy chủ MCP: `synchro-helper --exec-disclaimed -- <lệnh> <tham số…>`. Mọi máy chủ MCP là tiến trình
// con của Synchro, nên mặc định macOS tính quyền TCC (Ghi màn hình, Trợ năng, Tự động hóa) theo Synchro. Ở đây helper
// thay chính nó bằng lệnh của máy chủ qua posix_spawn với POSIX_SPAWN_SETEXEC và cờ từ bỏ trách nhiệm (cách Terminal
// và iTerm2 dùng cho shell), nên máy chủ là chủ của chính nó: muốn chụp màn hình hay gửi phím thì macOS hỏi riêng.
import Darwin
import Foundation

enum Launcher {
  private typealias Disclaim = @convention(c) (UnsafeMutablePointer<posix_spawnattr_t?>, Int32) -> Int32

  static func execDisclaimed(_ rest: [String]) -> Never {
    var args = rest
    if args.first == "--" { args.removeFirst() }
    guard let cmd = args.first, !cmd.isEmpty else {
      FileHandle.standardError.write("synchro-helper: thiếu lệnh cần chạy\n".data(using: .utf8)!)
      exit(64)
    }
    var attr: posix_spawnattr_t?
    posix_spawnattr_init(&attr)
    posix_spawnattr_setflags(&attr, Int16(POSIX_SPAWN_SETEXEC))
    // Hàm riêng của libsystem, có từ macOS 10.14; tra lúc chạy để helper vẫn chạy được nếu Apple đổi tên.
    let rtldDefault = UnsafeMutableRawPointer(bitPattern: -2)
    if let sym = dlsym(rtldDefault, "responsibility_spawnattrs_setdisclaim") {
      let disclaim = unsafeBitCast(sym, to: Disclaim.self)
      let rc = disclaim(&attr, 1)
      if rc != 0 { warn("không từ bỏ được trách nhiệm TCC (mã \(rc)); máy chủ chạy dưới quyền của Synchro") }
    } else {
      warn("macOS này không có responsibility_spawnattrs_setdisclaim; máy chủ chạy dưới quyền của Synchro")
    }
    var cargs: [UnsafeMutablePointer<CChar>?] = args.map { strdup($0) }
    cargs.append(nil)
    var pid: pid_t = 0
    // Thành công thì posix_spawn không trả về: tiến trình này đã trở thành máy chủ MCP.
    let rc = posix_spawnp(&pid, cmd, nil, &attr, cargs, environ)
    warn("không chạy được \(cmd): \(String(cString: strerror(rc)))")
    exit(127)
  }

  private static func warn(_ msg: String) {
    FileHandle.standardError.write("synchro-helper: \(msg)\n".data(using: .utf8)!)
  }
}
