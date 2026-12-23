// Khung Tệp: đọc, sửa, tạo, đổi tên, bỏ tệp thật trong thư mục đã cấp cho đoạn chat. Người dùng tự làm trên máy mình
// nên không qua thẻ duyệt, nhưng vẫn đúng ranh giới thư mục, và chép bản sao trước khi ghi đè bản mà khung chưa ghi.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ShellHooks } from "../../contracts";
import type { Backups } from "./backup";
import { guard, isSecretPath, openNoFollow, PathError, readNoFollow, type Root, writeAtomic } from "./pathguard";

export type FileEntry = { name: string; dir: boolean; path: string };
/** at: lần sửa gần nhất lúc đọc, để khung biết từ đó tới giờ có gì đổi. */
export type FileList = { list: FileEntry[]; more: number; at: number };
/** rev: dấu của nội dung, để lần lưu biết tệp có bị chỗ khác sửa hay không. */
export type FileText = { path: string; text: string; rev: string; at: number; writable: boolean; secret: boolean };
export type SaveResult = { rev: string; at: number } | { changed: true };

const MAX = 2 * 1024 * 1024;
const LIST_MAX = 2000;
const HIDDEN = new Set([".git", ".DS_Store"]);
const revOf = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");
const mtime = async (p: string) => (await fs.promises.stat(p)).mtimeMs;
const gone = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

type Opts = { roots(chat: string): Root[]; deny: string[]; backups: Backups; trash(p: string): Promise<void> };

export class FilePanel {
  // Bản khung vừa ghi ở từng tệp: lưu tiếp lên chính bản đó thì không chép thêm bản sao.
  private mine = new Map<string, string>();
  constructor(private o: Opts) {}

  /** Đường dẫn thật nằm trong thư mục đã cấp; lời báo lỗi dành cho người dùng, không phải cho model. */
  at(chat: string, p: string, need: "ro" | "rw" = "ro"): string {
    const roots = this.o.roots(chat);
    let real: string;
    try {
      real = guard(p, roots, "ro", undefined, this.o.deny);
    } catch (e) {
      if (!(e instanceof PathError)) throw e;
      console.warn("[files]", e.message);
      throw new Error("Đoạn chat này không có quyền với chỗ đó.");
    }
    if (need === "rw" && !this.writable(chat, real)) throw new Error("Thư mục này chỉ được đọc.");
    return real;
  }
  private writable(chat: string, real: string): boolean {
    try {
      guard(real, this.o.roots(chat), "rw", undefined, this.o.deny);
      return true;
    } catch (e) {
      if (e instanceof PathError) return false;
      throw e;
    }
  }

  async list(chat: string, dir: string): Promise<FileList> {
    const real = this.at(chat, dir);
    // Lấy giờ trước khi đọc: đổi xen vào giữa thì lần xem sau vẫn thấy khác.
    const at = await mtime(real);
    const all = (await fs.promises.readdir(real, { withFileTypes: true })).filter((e) => !HIDDEN.has(e.name));
    const ents = await Promise.all(all.map(async (e) => {
      const p = path.join(real, e.name);
      // Liên kết tới một thư mục thì mở ra được như thư mục; liên kết hỏng thì vẫn hiện như tệp.
      const dir = e.isDirectory() || (e.isSymbolicLink()
        && await fs.promises.stat(p).then((s) => s.isDirectory(), () => false));
      return { name: e.name, dir, path: p };
    }));
    ents.sort((a, b) => Number(b.dir) - Number(a.dir)
      || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
    return { list: ents.slice(0, LIST_MAX), more: Math.max(0, ents.length - LIST_MAX), at };
  }

  /** Lần sửa gần nhất của từng đường dẫn, 0 khi không còn: khung hỏi đều để biết chỗ nào vừa đổi. */
  stat(chat: string, paths: string[]): Promise<number[]> {
    return Promise.all(paths.map(async (p) => {
      try {
        return await mtime(this.at(chat, p));
      } catch (e) {
        if (!gone(e)) console.warn("[files] không xem được", p, (e as Error).message);
        return 0;
      }
    }));
  }

  async read(chat: string, p: string): Promise<FileText> {
    const real = this.at(chat, p);
    const [at, buf] = await mtime(real).then(async (n) => [n, await readNoFollow(real, MAX + 1)] as const)
      .catch((e: unknown) => {
        throw gone(e) ? new Error("Tệp không còn trên đĩa.") : e;
      });
    if (buf.length > MAX) throw new Error("Tệp lớn hơn 2 MB nên không sửa ở đây được.");
    let text: string;
    try {
      if (buf.includes(0)) throw new TypeError("có byte 0");
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf);
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
      throw new Error("Tệp này không phải văn bản.", { cause: e });
    }
    return { path: real, text, rev: revOf(buf), at, writable: this.writable(chat, real), secret: isSecretPath(real) };
  }

  /** Lưu khi tệp trên đĩa vẫn là bản rev (null: tệp đã mất, tạo lại); khác thì không ghi gì, trả changed. */
  async save(chat: string, p: string, text: string, rev: string | null): Promise<SaveResult> {
    const real = this.at(chat, p, "rw");
    const now = await readNoFollow(real, MAX + 1).then(revOf, (e: unknown) => {
      if (gone(e)) return null;
      throw e;
    });
    if (now !== rev) return { changed: true };
    if (now && this.mine.get(real) !== now) await this.o.backups.save(real, "overwrite", chat || null);
    const data = Buffer.from(text, "utf8");
    await writeAtomic(real, data);
    const next = revOf(data);
    this.mine.set(real, next);
    return { rev: next, at: await mtime(real) };
  }

  async create(chat: string, dir: string, name: string): Promise<string> {
    const to = path.join(this.at(chat, dir, "rw"), nameOf(name));
    const fh = await openNoFollow(to, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL)
      .catch((e: NodeJS.ErrnoException) => {
        throw e.code === "EEXIST" ? new Error("Đã có mục trùng tên.") : e;
      });
    await fh.close();
    return to;
  }

  async rename(chat: string, p: string, name: string): Promise<string> {
    const from = this.item(chat, p);
    const to = path.join(path.dirname(from), nameOf(name));
    if (to === from) return to;
    const [a, b] = await Promise.all([from, to].map((x) => fs.promises.lstat(x).catch((e: unknown) => {
      if (gone(e)) return null;
      throw e;
    })));
    // Cùng một tệp: chỉ đổi chữ hoa thường, trên ổ không phân biệt hoa thường.
    if (b && (b.ino !== a?.ino || b.dev !== a.dev)) throw new Error("Đã có mục trùng tên.");
    await fs.promises.rename(from, to);
    return to;
  }

  async trash(chat: string, p: string): Promise<void> {
    await this.o.trash(this.item(chat, p));
  }

  /** Mục nằm trong thư mục đã cấp, không phải chính thư mục đó. Liên kết thì là chính liên kết, không phải đích. */
  private item(chat: string, p: string): string {
    const parent = this.at(chat, path.dirname(p), "rw");
    const at = path.join(parent, path.basename(p));
    this.at(chat, at, "rw");
    return at;
  }
}

function nameOf(raw: string): string {
  const n = raw.trim();
  if (!n || n === "." || n === ".." || /[/\0]/.test(n) || Buffer.byteLength(n) > 255)
    throw new Error("Tên không hợp lệ.");
  return n;
}

const str = (v: unknown, n: number) => (typeof v === "string" && v.length <= n ? v : "");
/** Kênh của khung Tệp. mac: mở bằng app khác và hiện trong Finder. */
export function registerFilePanel(ipc: ShellHooks["ipc"], f: FilePanel, mac: { open(p: string): Promise<string>;
  reveal(p: string): void }) {
  const on = (name: string, run: (chat: string, p: string, o: Record<string, unknown>) => unknown) =>
    ipc.handle(`files:${name}`, ["files"], (raw) => {
      const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      return run(str(o.chat, 80), str(o.path, 4000), o);
    });
  on("list", (chat, p) => f.list(chat, p));
  on("read", (chat, p) => f.read(chat, p));
  on("stat", (chat, _p, o) => f.stat(chat, Array.isArray(o.paths) ? o.paths.slice(0, 500).map(String) : []));
  on("save", (chat, p, o) => {
    if (typeof o.text !== "string") throw new Error("Thiếu nội dung.");
    return f.save(chat, p, o.text, typeof o.rev === "string" ? o.rev : null);
  });
  on("create", (chat, p, o) => f.create(chat, p, str(o.name, 300)));
  on("rename", (chat, p, o) => f.rename(chat, p, str(o.name, 300)));
  on("trash", (chat, p) => f.trash(chat, p));
  on("open", async (chat, p) => {
    const err = await mac.open(f.at(chat, p));
    if (err) throw new Error("Máy chưa có app mở được tệp này.");
  });
  on("reveal", (chat, p) => mac.reveal(f.at(chat, p)));
}
