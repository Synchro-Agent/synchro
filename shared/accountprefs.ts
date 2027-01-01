// Những lựa chọn đi theo tài khoản (đăng nhập máy nào cũng như nhau), và giá trị nào được nhận. Trình duyệt
// (ui/prefsync.ts) và máy chủ (server/userprefs.ts) cùng đọc danh sách này: khóa ngoài danh sách không rời máy, giá trị
// sai dạng không được lưu. Thứ thuộc về từng máy (micro, quyền báo của trình duyệt, độ rộng khung, mục đang mở, bản
// nháp, model đang chọn) cố ý không có ở đây.

type Check = (v: unknown) => boolean;
const text = (max: number): Check => (v) => typeof v === "string" && v.length <= max;
const oneOf = (...l: string[]): Check => (v) => typeof v === "string" && l.includes(v);
const flag: Check = (v) => typeof v === "boolean";
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const flags: Check = (v) => isMap(v) && Object.keys(v).length <= 60
  && Object.entries(v).every(([k, x]) => k.length <= 40 && typeof x === "boolean");
const day = (v: unknown) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 6;

// Tên phông, cỡ chữ, nền… chỉ giới hạn độ dài: giá trị lạ thì giao diện tự về mặc định, và thêm một lựa chọn mới không
// phải sửa hai nơi. Riêng sáng tối và ngôn ngữ nằm trong lệnh chạy trước khi vẽ trang nên phải đúng từng chữ.
const CHECKS = new Map<string, Check>([
  ["theme", oneOf("light", "dark", "auto")],
  ["uilang", oneOf("vi", "en")],
  ["bg", text(20)],
  ["font", text(20)],
  ["size", text(20)],
  ["motion", text(20)],
  ["threadWidth", text(20)],
  ["vlang", text(40)],
  ["vvoice", text(80)],
  ["vspeed", text(20)],
  ["vmBarge", flag],
  ["breakH", text(12)],
  ["breakM", text(12)],
  ["qdays", (v) => Array.isArray(v) && v.length <= 7 && v.every(day)],
  ["qtimes", (v) => isMap(v) && Object.entries(v).every(([k, x]) => /^[0-6]$/.test(k)
    && Array.isArray(x) && x.length === 2 && x.every(text(12)))],
  ["spGuideHidden", flags],
  ["spGuideSeen", flags],
  ["codeEdTheme", text(40)],
  ["codeView", oneOf("normal", "thinking", "verbose")],
  ["codeThinking", (v) => v === null || typeof v === "boolean"],
  ["codeAutoBrowser", flag],
]);

export const PREF_KEYS: readonly string[] = [...CHECKS.keys()];
export const isPrefKey = (k: string) => CHECKS.has(k);
export const prefOk = (k: string, v: unknown) => CHECKS.get(k)?.(v) ?? false;

/** Các lựa chọn máy chủ đang giữ của một tài khoản. t: giờ máy chủ lúc đọc, để bản về muộn không đè bản mới hơn. */
export type PrefSnap = { uid: string; t: number; items: Record<string, unknown> };
/** Một lựa chọn gửi lên. age: đổi cách đây bao nhiêu ms (đo trên cùng một máy, nên đồng hồ máy đó sai cũng không sao);
 *  null: có sẵn trên máy từ trước, không biết đổi lúc nào. */
export type PrefWrite = { v: unknown; age: number | null };

/**
 * Chạy trong trang trước lần vẽ đầu: màu và ngôn ngữ vừa đổi ở máy khác hiện đúng ngay, không nháy màu cũ rồi mới đổi.
 * Lựa chọn đổi ở máy này mà chưa gửi được thì giữ nguyên. Hàm này và hàm dưới không dùng gì ở ngoài vì mã của
 * chúng được chép vào <script>. "prefOwner" và "u:<uid>:prefSync" là sổ của ui/prefsync.ts.
 */
function paint(uid: string, t: number, items: Record<string, string>) {
  try {
    const s = localStorage, d = document.documentElement, key = "u:" + uid + ":prefSync";
    const owner = s.getItem("prefOwner"), m = JSON.parse(s.getItem(key) || "null");
    if (m && m.t > t) return;
    for (const k in items) {
      const at = k === "theme" ? "theme" : "p:uilang", v = JSON.stringify(items[k]);
      const cur = k === "theme" ? JSON.stringify(s.getItem(at)) : s.getItem(at);
      if (m && (m.dirty[k] > 0 || (owner === uid && m.known[k] !== undefined && m.known[k] !== cur))) continue;
      if (owner === uid || owner === "-") s.setItem(at, k === "theme" ? items[k] : v);
      if (owner === uid && m) { m.known[k] = v; s.setItem(key, JSON.stringify(m)); }
      if (k === "uilang") d.lang = items[k];
      else {
        const dark = items[k] === "dark" || (items[k] === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
        d.dataset.theme = dark ? "dark" : "light";
      }
    }
  } catch (e) { console.warn("[prefs]", e); }
}
/**
 * Trang đặt lựa chọn của tài khoản trong một thẻ dữ liệu ở đầu <body>; đoạn này nằm ở <head> và đọc thẻ đó ngay khi nó
 * vào trang. Một <script> chạy ngay trong <body> thì không kịp: nó phải chờ các tệp CSS, và trình duyệt có lúc vẽ nền
 * trước khi tới lượt nó, nền cũ hiện ra rồi mờ dần sang nền mới.
 */
function watch(id: string, draw: typeof paint) {
  let done = false;
  const look = () => {
    const el = done ? null : document.getElementById(id);
    if (!el) return;
    let a: Parameters<typeof paint>;
    try { a = JSON.parse(el.textContent || ""); } catch (e) {
      // Mạng chậm: thẻ đã có mà chữ bên trong chưa tới đủ, lần sau đọc lại. Trang tải xong mà vẫn vậy thì mới là hỏng.
      if (document.readyState !== "loading") console.warn("[prefs]", e);
      return;
    }
    done = true;
    seen.disconnect();
    draw(a[0], a[1], a[2]);
  };
  const seen = new MutationObserver(look);
  seen.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  document.addEventListener("DOMContentLoaded", () => { look(); seen.disconnect(); });
}
export const PAINT_ID = "account-look";
/** Mã đặt ở <head> của mọi trang. */
export const PAINT_BOOT = `(${watch.toString()})("${PAINT_ID}",${paint.toString()})`;
/** Chữ của thẻ dữ liệu cho một tài khoản; rỗng khi tài khoản chưa chọn màu hay ngôn ngữ nào. */
export function paintData(snap: PrefSnap | null | undefined): string {
  if (!snap) return "";
  const items = Object.fromEntries(["theme", "uilang"].filter((k) => prefOk(k, snap.items[k]))
    .map((k) => [k, snap.items[k]]));
  return Object.keys(items).length ? JSON.stringify([snap.uid, snap.t, items]) : "";
}
