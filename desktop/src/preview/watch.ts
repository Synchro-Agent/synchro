// Biết khi tệp của trang đang xem đổi: trang tĩnh thì dựng lại, đang chỉnh thì khung chỉnh đọc lại tệp. Lần ghi của
// chính khung chỉnh không tính.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const NOISE = /(?:^|\/)(?:\.git|node_modules|\.next|\.cache|\.vite|\.DS_Store)(?:\/|$)|\.synchro-\d+-\d+\.tmp$|~$/;
const SETTLE_MS = 250;
const hash = (p: string) => {
  try {
    return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
  } catch {
    return ""; // tệp vừa bị xóa: cũng là một thay đổi
  }
};

export class Watch {
  private w: fs.FSWatcher | null = null;
  private root = "";
  private names = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  // Nội dung do khung chỉnh ghi, theo đường dẫn.
  private mine = new Map<string, string>();
  constructor(private changed: () => void) {}

  follow(root: string) {
    if (root === this.root) return;
    this.w?.close();
    this.w = null;
    this.root = root;
    if (!root) return;
    try {
      this.w = fs.watch(root, { recursive: true, persistent: false }, (_e, name) => {
        if (!name || NOISE.test(String(name))) return;
        this.names.add(String(name));
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => this.settle(), SETTLE_MS);
      });
      this.w.on("error", (e) => console.warn("[preview] theo dõi thư mục:", e.message));
    } catch (e) {
      // Ổ mạng hay thư mục vừa mất: người dùng vẫn tải lại bằng tay được.
      console.warn("[preview] không theo dõi được thư mục:", (e as Error).message);
    }
  }
  wrote(file: string) { this.mine.set(file, hash(file)); }
  private settle() {
    const names = [...this.names].map((n) => path.join(this.root, n));
    this.names.clear();
    const other = names.filter((f) => {
      const own = this.mine.get(f);
      if (own && own === hash(f)) return false;
      this.mine.delete(f);
      // Thư mục chỉ đổi giờ vì tệp bên trong đổi; tệp đó có dòng riêng.
      return !fs.statSync(f, { throwIfNoEntry: false })?.isDirectory();
    });
    if (other.length) this.changed();
  }
  close() { this.follow(""); }
}
