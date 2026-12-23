// Quét thư mục đã kết nối với đoạn chat (trước mỗi lượt và khi bấm Làm mới): tên tệp, cỡ, mốc sửa. Không đọc gì ra
// ngoài thư mục: không đi theo liên kết tượng trưng ở bất kỳ tầng nào (kể cả thư mục con bị đổi thành liên kết giữa lúc
// quét), bỏ vùng cấm (dữ liệu của app), bỏ tệp bí mật khi người dùng chưa cho. Kết quả chỉ là danh sách tên: trang gửi
// lên máy chủ để biết tệp nào mới, đổi, đã xóa; nội dung tệp model vẫn đọc tại chỗ qua fs_read như mọi khi.
// Băm tệp nhỏ chỉ ở lại trên máy: tệp bị chạm mốc sửa (lưu lại không đổi gì) mà nội dung y nguyên thì bản quét giữ mốc
// sửa cũ, nên máy chủ không báo "đã sửa" mà cũng không phải giữ băm (băm tệp nhỏ đủ để dò ra nội dung).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { FOLDER_LIMITS, SCAN_SKIP, secretRel, type ScanEntry } from "../../../../shared/desktop/folderscan";
import { inside, isSecretPath, readNoFollow } from "./pathguard";

export type ScanResult = { entries: ScanEntry[]; truncated: boolean; skipped: number };
export type ScanOpts = { secrets: boolean; deny?: string[] };

// Băm đã tính theo (đường dẫn, cỡ, mốc sửa): lần quét sau chỉ băm tệp vừa đổi. Giới hạn số mục để app chạy lâu ngày
// không phình bộ nhớ.
const CACHE_MAX = 50_000;
// Bản quét trước của từng thư mục (cỡ, mốc sửa, băm theo đường dẫn tương đối): để giữ mốc sửa cũ cho tệp chỉ bị chạm.
const LAST_MAX = 32;
const BATCH = 32;

type Seen = { s: number; m: number; h?: string };

export class FolderScanner {
  private hashes = new Map<string, string>();
  private last = new Map<string, Map<string, Seen>>();

  async scan(root: string, o: ScanOpts): Promise<ScanResult> {
    const base = await fs.promises.realpath(root);
    const st = await fs.promises.stat(base);
    if (!st.isDirectory()) throw new Error(`${base} không phải thư mục.`);
    const prev = this.last.get(base) ?? new Map<string, Seen>();
    const now = new Map<string, Seen>();
    const entries: ScanEntry[] = [];
    let skipped = 0;
    let truncated = false;
    let budget: number = FOLDER_LIMITS.hashBudget;
    // Lấy phần ngân sách băm cho một tệp; hết ngân sách thì tệp đó so theo cỡ và mốc sửa.
    const take = (n: number) => {
      if (budget < n) return false;
      budget -= n;
      return true;
    };
    // Thư mục con vẫn đúng là nó (không bị thay bằng liên kết tượng trưng ra ngoài giữa lúc liệt kê và lúc đọc): đường
    // dẫn thật vẫn là gốc + phần tương đối. readdir và lstat đi theo liên kết ở các tầng giữa, nên kiểm trước và sau.
    const still = async (dir: string, rel: string) => {
      try {
        const real = await fs.promises.realpath(dir);
        return real === (rel ? path.join(base, rel) : base) && inside(real, base, false);
      } catch (e) {
        // Thư mục vừa bị xóa hay đổi tên: coi như không còn, bỏ phần của nó.
        console.warn("[scan] thư mục con không còn", dir, (e as NodeJS.ErrnoException).code);
        return false;
      }
    };
    const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
      let ents: fs.Dirent[];
      if (!(await still(dir, rel))) {
        skipped++;
        return;
      }
      try {
        ents = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch (e) {
        // Thư mục con không đọc được (quyền macOS, vừa bị xóa): bỏ qua nó, phần còn lại vẫn quét.
        console.warn("[scan] không đọc được", dir, (e as NodeJS.ErrnoException).code);
        skipped++;
        return;
      }
      ents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      const files: { abs: string; rel: string }[] = [];
      const dirs: { abs: string; rel: string }[] = [];
      for (const e of ents) {
        if (SCAN_SKIP.has(e.name)) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        const abs = path.join(dir, e.name);
        // Liên kết tượng trưng có thể trỏ ra ngoài thư mục đã cấp: không bao giờ đi theo.
        if (e.isSymbolicLink() || (o.deny ?? []).some((d) => inside(abs, d, true))) {
          skipped++;
          continue;
        }
        if (!o.secrets && (secretRel(r) || isSecretPath(abs))) {
          skipped++;
          continue;
        }
        if (e.isDirectory()) dirs.push({ abs, rel: r });
        else if (e.isFile()) files.push({ abs, rel: r });
      }
      // Đọc cỡ và băm theo từng nhóm song song: thư mục vài nghìn tệp vẫn quét xong trong khoảng một giây.
      const mine: { e: ScanEntry; h?: string }[] = [];
      for (let i = 0; i < files.length && !truncated; i += BATCH) {
        const room = FOLDER_LIMITS.files - entries.length - mine.length;
        const part = files.slice(i, i + Math.min(BATCH, room));
        if (part.length < Math.min(BATCH, files.length - i)) truncated = true;
        const got = await Promise.all(part.map((f) => this.entry(f.abs, f.rel, take)));
        for (const g of got) if (g) mine.push(g);
      }
      // Thư mục bị thay giữa chừng: cỡ và tên vừa đọc có thể là của nơi khác, bỏ cả nhóm.
      if (!(await still(dir, rel))) {
        skipped += mine.length;
        return;
      }
      for (const { e, h } of mine) {
        const was = prev.get(e.p);
        // Chỉ bị chạm mốc sửa: cùng cỡ, cùng băm, giữ mốc sửa cũ để máy chủ không báo là đã sửa.
        if (was && h && was.h === h && was.s === e.s) e.m = was.m;
        now.set(e.p, { s: e.s, m: e.m, ...(h ? { h } : {}) });
        entries.push(e);
      }
      for (const d of dirs) {
        if (truncated) return;
        if (depth < FOLDER_LIMITS.depth) await walk(d.abs, d.rel, depth + 1);
        else skipped++;
      }
    };
    await walk(base, "", 1);
    if (this.last.size >= LAST_MAX && !this.last.has(base)) this.last.clear();
    this.last.set(base, now);
    return { entries, truncated, skipped };
  }

  private async entry(
    abs: string, rel: string, take: (n: number) => boolean,
  ): Promise<{ e: ScanEntry; h?: string } | null> {
    let s: fs.Stats;
    try {
      s = await fs.promises.lstat(abs);
    } catch (err) {
      // Tệp vừa bị xóa giữa lúc liệt kê và lúc đọc cỡ: coi như không có.
      console.warn("[scan] tệp vừa biến mất", abs, (err as NodeJS.ErrnoException).code);
      return null;
    }
    if (!s.isFile()) return null;
    const e: ScanEntry = { p: rel.normalize("NFC"), s: s.size, m: Math.floor(s.mtimeMs) };
    if (s.size > FOLDER_LIMITS.hashMax) return { e };
    const key = `${abs}\0${s.size}\0${e.m}`;
    let h = this.hashes.get(key);
    if (!h && take(s.size)) {
      h = await this.hash(abs);
      if (h) this.remember(key, h);
    }
    return h ? { e, h } : { e };
  }

  private async hash(abs: string): Promise<string | undefined> {
    try {
      const buf = await readNoFollow(abs, FOLDER_LIMITS.hashMax);
      return crypto.createHash("sha256").update(buf).digest("base64url").slice(0, 22);
    } catch (e) {
      // Không băm được (tệp vừa đổi thành liên kết, bị khóa): so theo cỡ và mốc sửa như tệp lớn.
      console.warn("[scan] không băm được", abs, (e as Error).message);
      return undefined;
    }
  }

  private remember(key: string, h: string) {
    if (this.hashes.size >= CACHE_MAX) this.hashes.clear();
    this.hashes.set(key, h);
  }
}
