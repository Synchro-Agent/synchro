// Máy chủ Synchro mà app nối tới. Mặc định https://synchro.net.nz; SYNCHRO_URL (chỉ khi chạy từ mã nguồn: dev,
// dev-mock) hay tùy chọn "server" đổi được, nhưng khi đó app tự vẽ dấu "Máy chủ thử nghiệm" ở chỗ trang của máy chủ đó
// không giấu được (menu khay, màn hình chào, thẻ duyệt, hộp hỏi tiếp tục) để người dùng biết mình không ở bản chính
// thức; Cài đặt → Máy Mac này của trang có thêm dòng cùng tên.
export const DEFAULT_SERVER = "https://synchro.net.nz";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Chuẩn hóa địa chỉ máy chủ về origin. Chỉ nhận https, hoặc http tới chính máy này (dev-mock): http tới máy khác thì
 * cookie phiên và lời gọi công cụ đi qua mạng không mã hóa.
 */
export function normalizeServer(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  if (u.protocol === "https:") return u.origin;
  if (u.protocol === "http:" && (LOCAL_HOSTS.has(u.hostname) || u.hostname.endsWith(".localhost"))) return u.origin;
  return null;
}

export type ServerChoice = { origin: string; isDefault: boolean; source: "default" | "env" | "prefs" };

/**
 * packaged: bản đóng gói bỏ qua biến môi trường. Một lệnh `launchctl setenv SYNCHRO_URL …` (lệnh shell bị tiêm cũng gõ
 * được) là đủ để lần mở sau nạp trang của kẻ khác trong cửa sổ tin cậy của Synchro rồi ghép thiết bị với máy chủ đó.
 */
export function chooseServer(env: string | undefined, pref: string | null, packaged = false): ServerChoice {
  const e = packaged ? null : normalizeServer(env);
  if (e) return { origin: e, isDefault: e === DEFAULT_SERVER, source: "env" };
  const p = normalizeServer(pref);
  if (p) return { origin: p, isDefault: p === DEFAULT_SERVER, source: "prefs" };
  return { origin: DEFAULT_SERVER, isDefault: true, source: "default" };
}

/**
 * Dấu xác nhận máy chủ tự chọn có khớp origin không. open: giải mã bằng khóa Keychain của app (safeStorage); lỗi
 * (dấu hỏng, do app khác tạo, máy không cho mã hóa) coi như không khớp.
 */
export async function sealMatches(origin: string, seal: string | null,
  open: (b64: string) => Promise<string>): Promise<boolean> {
  if (!seal) return false;
  try {
    return (await open(seal)) === origin;
  } catch (e) {
    console.warn("[server] dấu xác nhận máy chủ không đọc được:", (e as Error).message);
    return false;
  }
}
