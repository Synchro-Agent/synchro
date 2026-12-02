// Chụp màn hình bằng ScreenCaptureKit: bỏ cửa sổ của Synchro và của các app bị chặn khỏi ảnh, thu ảnh về cạnh dài
// tối đa, nén JPEG dưới giới hạn byte. Trả về khung màn hình theo điểm để tiến trình chính đổi tọa độ ảnh về tọa độ
// màn hình.
import AppKit
import CoreGraphics
import CoreImage
import CoreMedia
import Foundation
import ScreenCaptureKit

enum Capture {
  static func displays() -> [[String: Any]] {
    var count: UInt32 = 0
    var ids = [CGDirectDisplayID](repeating: 0, count: 16)
    guard CGGetActiveDisplayList(16, &ids, &count) == .success else { return [] }
    let main = CGMainDisplayID()
    return ids.prefix(Int(count)).map { id in
      let b = CGDisplayBounds(id)
      let mode = CGDisplayCopyDisplayMode(id)
      let scale = mode.map { Double($0.pixelWidth) / max(1, Double($0.width)) } ?? 1
      return ["id": Int(id), "x": b.origin.x, "y": b.origin.y, "w": b.size.width, "h": b.size.height,
              "scale": scale, "main": id == main]
    }
  }

  static func shot(_ p: Params) throws -> [String: Any] {
    try Gate.check(p)
    if !CGPreflightScreenCaptureAccess() {
      throw HelperError("no_screen_permission", "Synchro chưa có quyền Ghi màn hình trong Cài đặt hệ thống")
    }
    let sem = DispatchSemaphore(value: 0)
    var out: Result<[String: Any], HelperError> = .failure(HelperError("timeout", "Chụp màn hình quá lâu"))
    Task.detached {
      do {
        out = .success(try await shotAsync(p))
      } catch let e as HelperError {
        out = .failure(e)
      } catch {
        out = .failure(HelperError("capture_failed", error.localizedDescription))
      }
      sem.signal()
    }
    if sem.wait(timeout: .now() + 15) == .timedOut { throw HelperError("timeout", "Chụp màn hình quá 15 giây") }
    return try out.get()
  }

  private static func shotAsync(_ p: Params) async throws -> [String: Any] {
    let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    let wanted = p.num("display").map { CGDirectDisplayID($0) } ?? CGMainDisplayID()
    guard let display = content.displays.first(where: { $0.displayID == wanted }) ?? content.displays.first else {
      throw HelperError("not_found", "Không thấy màn hình nào")
    }
    let rule = HideRule(p)
    let excluded = content.applications.filter { app in
      Selfs.isSelf(pid: app.processID, bundleId: app.bundleIdentifier)
        || rule.hides(bundleId: app.bundleIdentifier, name: app.applicationName)
    }
    let filter = SCContentFilter(display: display, excludingApplications: excluded, exceptingWindows: [])
    let frame = CGDisplayBounds(display.displayID)
    // Vùng phóng to (zoom) theo điểm, trong hệ tọa độ toàn cục; cắt về trong màn hình.
    var region = CGRect(origin: .zero, size: frame.size)
    if let r = p["region"] as? [Any], r.count == 4 {
      let v = r.compactMap { ($0 as? NSNumber)?.doubleValue }
      if v.count == 4 {
        let want = CGRect(x: v[0] - frame.origin.x, y: v[1] - frame.origin.y, width: v[2], height: v[3])
        region = want.intersection(CGRect(origin: .zero, size: frame.size))
        if region.isNull || region.width < 4 || region.height < 4 {
          throw HelperError("bad_request", "Vùng phóng to nằm ngoài màn hình")
        }
      }
    }
    let mode = CGDisplayCopyDisplayMode(display.displayID)
    let scale = mode.map { Double($0.pixelWidth) / max(1, Double($0.width)) } ?? 2
    let maxEdge = p.num("maxEdge") ?? 1456
    let pxW = region.width * scale
    let pxH = region.height * scale
    let k = min(1, maxEdge / max(pxW, pxH))
    let cfg = SCStreamConfiguration()
    cfg.width = max(1, Int((pxW * k).rounded()))
    cfg.height = max(1, Int((pxH * k).rounded()))
    cfg.showsCursor = true
    cfg.sourceRect = region
    let image = try await grab(filter: filter, cfg: cfg)
    let maxBytes = Int(p.num("maxBytes") ?? 1_500_000)
    let encoded = try jpeg(image, maxBytes: maxBytes)
    let globalRegion = [region.origin.x + frame.origin.x, region.origin.y + frame.origin.y, region.width, region.height]
    return [
      "data": encoded.base64EncodedString(), "mime": "image/jpeg", "width": image.width, "height": image.height,
      "display": ["id": Int(display.displayID), "x": frame.origin.x, "y": frame.origin.y, "w": frame.width,
                  "h": frame.height],
      "region": globalRegion,
    ]
  }

  private static func grab(filter: SCContentFilter, cfg: SCStreamConfiguration) async throws -> CGImage {
    if #available(macOS 14.0, *) {
      return try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: cfg)
    }
    return try await OneFrame(filter: filter, cfg: cfg).run()
  }

  static func jpeg(_ image: CGImage, maxBytes: Int) throws -> Data {
    let rep = NSBitmapImageRep(cgImage: image)
    var q = 0.82
    while q > 0.2 {
      if let d = rep.representation(using: .jpeg, properties: [.compressionFactor: q]), d.count <= maxBytes { return d }
      q -= 0.12
    }
    throw HelperError("too_large", "Ảnh chụp vẫn quá lớn sau khi nén")
  }
}

// macOS 12.3–13 chưa có SCScreenshotManager: mở một luồng, lấy khung đầu tiên rồi dừng.
final class OneFrame: NSObject, SCStreamOutput {
  private let filter: SCContentFilter
  private let cfg: SCStreamConfiguration
  private var cont: CheckedContinuation<CGImage, Error>?
  private var stream: SCStream?

  init(filter: SCContentFilter, cfg: SCStreamConfiguration) {
    self.filter = filter
    self.cfg = cfg
  }

  func run() async throws -> CGImage {
    let s = SCStream(filter: filter, configuration: cfg, delegate: nil)
    stream = s
    try s.addStreamOutput(self, type: .screen, sampleHandlerQueue: DispatchQueue(label: "synchro.helper.frame"))
    try await s.startCapture()
    return try await withCheckedThrowingContinuation { c in self.cont = c }
  }

  func stream(_ stream: SCStream, didOutputSampleBuffer sb: CMSampleBuffer, of type: SCStreamOutputType) {
    guard type == .screen, let c = cont, let px = CMSampleBufferGetImageBuffer(sb) else { return }
    cont = nil
    let ci = CIImage(cvPixelBuffer: px)
    let img = CIContext().createCGImage(ci, from: ci.extent)
    Task { try? await stream.stopCapture() }
    if let i = img {
      c.resume(returning: i)
    } else {
      c.resume(throwing: HelperError("capture_failed", "Khung hình rỗng"))
    }
  }
}

// Luật giấu app khỏi ảnh chụp và danh sách cửa sổ, áp cho từng app lúc chụp (kể cả app vừa mở): bundle id trong danh
// sách, tên người dùng tự chặn, tên khớp mẫu nhạy cảm (ngân hàng, ví…), tên khớp mẫu hard. App đã mở khóa thì hiện.
struct HideRule {
  let bundles: Set<String>
  let names: Set<String>
  let keep: Set<String>
  let pattern: NSRegularExpression?
  let hard: NSRegularExpression?

  init(_ p: Params) {
    bundles = Set(p.strings("excludeBundles").map { $0.lowercased() })
    names = Set(p.strings("excludeNames").map { $0.lowercased() })
    keep = Set(p.strings("keepBundles").map { $0.lowercased() })
    pattern = HideRule.regex(p.str("excludeNamePattern"))
    hard = HideRule.regex(p.str("hardNamePattern"))
  }

  private static func regex(_ src: String?) -> NSRegularExpression? {
    guard let s = src, !s.isEmpty else { return nil }
    do {
      return try NSRegularExpression(pattern: s, options: [.caseInsensitive])
    } catch {
      let msg = "helper: mẫu tên app không hợp lệ: \(error.localizedDescription)\n"
      FileHandle.standardError.write(msg.data(using: .utf8)!)
      return nil
    }
  }

  private static func matches(_ re: NSRegularExpression?, _ s: String) -> Bool {
    guard let r = re else { return false }
    return r.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil
  }

  func hides(bundleId: String?, name: String) -> Bool {
    let b = (bundleId ?? "").lowercased()
    let n = name.trimmingCharacters(in: .whitespaces).lowercased()
    if HideRule.matches(hard, n) { return true }
    if !b.isEmpty && keep.contains(b) { return false }
    if !b.isEmpty && bundles.contains(b) { return true }
    if names.contains(n) { return true }
    return HideRule.matches(pattern, n)
  }
}
