// Cờ dòng lệnh mà bản đóng gói không chạy cùng. Fuse của Electron (scripts/fuses.cjs) chặn --inspect và NODE_OPTIONS
// của Node, nhưng cờ của Chromium vẫn có tác dụng: --remote-debugging-port cho tiến trình khác điều khiển mọi trang
// (kể cả view cục bộ có kênh trả lời thẻ duyệt), --host-resolver-rules / --proxy-server / --ignore-certificate-errors
// đánh tráo máy chủ Synchro, --load-extension / --js-flags chèn mã vào trang. --use-mock-keychain / --password-store
// thay khóa Keychain bằng khóa ai cũng biết, nên dấu xác nhận máy chủ tự chọn (serverSeal) giả được.
const DENY = [
  "remote-debugging-port", "remote-debugging-pipe", "remote-allow-origins", "inspect", "inspect-brk", "inspect-port",
  "debug", "debug-brk", "host-resolver-rules", "host-rules", "proxy-server", "proxy-pac-url",
  "ignore-certificate-errors", "ignore-certificate-errors-spki-list", "allow-insecure-localhost", "load-extension",
  "js-flags", "disable-web-security", "no-sandbox", "disable-site-isolation-trials",
  "unsafely-treat-insecure-origin-as-secure", "use-mock-keychain", "password-store",
];

/** Cờ bị cấm đầu tiên trong argv (tên không có --), null nếu không có. Nhận cả -flag và --flag=value như Chromium. */
export function cmdlineRefusal(argv: readonly string[]): string | null {
  for (const a of argv.slice(1)) {
    const m = /^--?([a-z][\w-]*)(?:=|$)/i.exec(a);
    if (m && DENY.includes(m[1].toLowerCase())) return m[1];
  }
  return null;
}
