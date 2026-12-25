// Thư mục kết nối với đoạn chat (Synchro Desktop): bản quét của máy Mac (đường dẫn tương đối, cỡ, mốc sửa) và cách so
// hai bản quét. Dùng chung cho máy Mac (quét), máy chủ (lưu theo đoạn chat, tính phần đổi cho model) và
// trang (dòng "3 tệp mới"), nên luật so và luật bỏ qua chỉ có một chỗ.

// p: đường dẫn tương đối với gốc thư mục, dấu "/". s: cỡ (byte). m: mốc sửa (ms). Không có băm nội dung: băm (dù rút
// gọn) của tệp nhỏ đoán được đủ để dò ra nội dung tệp (mã PIN, khóa ngắn), nên băm chỉ nằm trên máy Mac. Máy Mac dùng
// băm để giữ nguyên mốc sửa cũ khi tệp chỉ bị chạm mốc sửa mà nội dung y nguyên (desktop/src/agent/fs/scan.ts).
export type ScanEntry = { p: string; s: number; m: number };
export type FolderDelta = { added: string[]; changed: string[]; removed: string[] };

// fresh: số tệp mới / đã sửa / đã xóa từ lượt trước (model chưa được báo); news: vài tên tệp mới cho dòng ghi chú.
export type FolderView = {
  id: string;
  device: string;
  deviceName: string;
  name: string;
  path: string;
  mode: "ro" | "rw";
  secrets: boolean;
  files: number;
  bytes: number;
  truncated: boolean;
  at: number | null;
  fresh: { added: number; changed: number; removed: number };
  news: string[];
};

export const FOLDER_LIMITS = {
  /** Tệp tối đa trong một bản quét: thư mục lớn hơn thì quét phần đầu và báo đã lược. */
  files: 5000,
  depth: 12,
  /** Thư mục kết nối tối đa trong một đoạn chat. */
  perChat: 8,
  /** Dòng thư mục tối đa của một tài khoản (mọi đoạn chat, mọi máy Mac): một tài khoản không lấp được đĩa máy chủ. */
  perUser: 200,
  /** Tổng cỡ các bản quét một tài khoản giữ trên máy chủ (cả bản mới nhất lẫn bản model đã thấy). */
  userBytes: 64 * 1048576,
  path: 1024,
  /** Tệp tới cỡ này thì có băm. */
  hashMax: 1048576,
  /** Tổng số byte băm trong một lần quét (lần đầu của thư mục nhiều tệp nhỏ không làm chậm lượt chat). */
  hashBudget: 64 * 1048576,
  /** Tên tệp mỗi loại (mới, đã sửa, đã xóa) đưa cho model trong một lượt. */
  names: 30,
} as const;

// Thư mục không bao giờ quét: mã phụ thuộc, bản dựng, kho git, rác của macOS. Model vẫn tự mở được bằng fs_list.
export const SCAN_SKIP = new Set([
  ".git", "node_modules", ".DS_Store", ".next", "__pycache__", ".venv", "dist", "build", ".Trash",
]);

// Tệp bí mật theo tên: biến môi trường, khóa riêng, tín chỉ. Mặc định không vào bản quét (tên tệp cũng không lên máy
// chủ); người dùng bật "Cho đọc tệp bí mật" ở chip thư mục thì mới có. Máy Mac vẫn hỏi trước mỗi lần đọc tệp như vậy.
const SECRET_NAME = new RegExp(
  "^(?:" +
    [
      "\\.env(?:\\..*)?",
      "\\.netrc",
      "\\.npmrc",
      "\\.pypirc",
      "\\.pgpass",
      "\\.git-credentials",
      "\\.my\\.cnf",
      "id_(?:rsa|dsa|ecdsa|ed25519)(?:\\.pub)?",
      "credentials(?:\\.toml|\\.json)?",
      "secrets?\\.(?:json|ya?ml|toml)",
    ].join("|") +
    ")$",
  "i",
);
const SECRET_EXT = /\.(?:pem|key|p12|pfx|keychain|keychain-db|kdbx|ovpn|jks|keystore)$/i;
const SECRET_DIR = /^(?:\.ssh|\.gnupg|\.aws|\.kube|\.docker)$/i;

/** Đường dẫn tương đối có tệp hay thư mục bí mật ở bất kỳ tầng nào. */
export function secretRel(p: string): boolean {
  const parts = p.split("/");
  const base = parts[parts.length - 1] ?? "";
  return SECRET_NAME.test(base) || SECRET_EXT.test(base) || parts.slice(0, -1).some((d) => SECRET_DIR.test(d));
}

/** Đường dẫn tương đối hợp lệ: không tuyệt đối, không "..", không ký tự điều khiển, không quá dài. */
export function saneRel(p: unknown): p is string {
  if (typeof p !== "string" || !p || p.length > FOLDER_LIMITS.path) return false;
  if (p.startsWith("/") || p.includes("\\") || /[\u0000-\u001f]/.test(p)) return false;
  return p.split("/").every((x) => x !== "" && x !== "." && x !== "..");
}

/**
 * Phần đổi từ bản quét prev sang cur: tệp mới, tệp đổi (cỡ hay mốc sửa), tệp đã xóa. cut: bản cur bị lược (thư mục quá
 * FOLDER_LIMITS.files tệp): tệp vắng mặt trong cur có thể chỉ nằm ngoài phần quét, nên không bao giờ báo là đã xóa.
 */
export function diffIndex(prev: ScanEntry[], cur: ScanEntry[], cut = false): FolderDelta {
  const old = new Map(prev.map((e) => [e.p, e]));
  const added: string[] = [];
  const changed: string[] = [];
  for (const e of cur) {
    const o = old.get(e.p);
    if (!o) added.push(e.p);
    else if (o.s !== e.s || o.m !== e.m) changed.push(e.p);
    old.delete(e.p);
  }
  return { added, changed, removed: cut ? [] : [...old.keys()] };
}

export const deltaSize = (d: FolderDelta) => d.added.length + d.changed.length + d.removed.length;
