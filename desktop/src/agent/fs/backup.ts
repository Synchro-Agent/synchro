// Bản sao trước khi ghi đè hay chuyển vào Thùng rác: …/Synchro/backups/<ngày>/, giữ 14 ngày. Nhờ vậy cho phép "trong
// phiên này" vẫn an toàn, và khung Tệp có nút hoàn tác.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type BackupEntry = {
  id: string;
  orig: string;
  copy: string;
  at: number;
  op: "overwrite" | "trash" | "move";
  chat: string | null;
};
const KEEP_DAYS = 14;
const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);

export class Backups {
  constructor(private dir: string) {}
  private index(d: string) {
    return path.join(this.dir, d, "index.jsonl");
  }
  /** Chép tệp hay thư mục (clone APFS khi được, gần như không tốn chỗ) trước khi nó bị đổi. */
  async save(orig: string, op: BackupEntry["op"], chat: string | null): Promise<BackupEntry | null> {
    let st: fs.Stats;
    try {
      st = await fs.promises.lstat(orig);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
    const at = Date.now();
    const id = `${at.toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
    const copy = path.join(this.dir, day(at), id, path.basename(orig));
    await fs.promises.mkdir(path.dirname(copy), { recursive: true });
    if (st.isDirectory()) await fs.promises.cp(orig, copy, { recursive: true, verbatimSymlinks: true });
    else await fs.promises.copyFile(orig, copy, fs.constants.COPYFILE_FICLONE);
    const e: BackupEntry = { id, orig, copy, at, op, chat };
    await fs.promises.appendFile(this.index(day(at)), JSON.stringify(e) + "\n");
    return e;
  }
  list(limit = 200): BackupEntry[] {
    const out: BackupEntry[] = [];
    let days: string[] = [];
    try {
      days = fs
        .readdirSync(this.dir)
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort()
        .reverse();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("[backup] liệt kê:", (e as Error).message);
    }
    for (const d of days) {
      let lines: string[] = [];
      try {
        lines = fs.readFileSync(this.index(d), "utf8").split("\n").filter(Boolean);
      } catch (e) {
        console.error("[backup] đọc chỉ mục", d, (e as Error).message);
      }
      for (const l of lines.reverse()) {
        try {
          out.push(JSON.parse(l) as BackupEntry);
        } catch {
          // Dòng hỏng (ghi dở lúc tắt máy): bỏ qua dòng đó, các bản sao khác vẫn hoàn tác được.
          continue;
        }
        if (out.length >= limit) return out;
      }
    }
    return out;
  }
  /** Hoàn tác: chép bản sao về chỗ cũ. Chỗ cũ đang có tệp thì tệp đó cũng được sao lưu trước. */
  async restore(id: string): Promise<string> {
    const e = this.list(5000).find((x) => x.id === id);
    if (!e) throw new Error("Không còn bản sao này (bản sao giữ 14 ngày).");
    await this.save(e.orig, "overwrite", e.chat);
    await fs.promises.mkdir(path.dirname(e.orig), { recursive: true });
    await fs.promises.rm(e.orig, { recursive: true, force: true });
    await fs.promises.cp(e.copy, e.orig, { recursive: true, verbatimSymlinks: true });
    return e.orig;
  }
  prune(now = Date.now()) {
    const cut = day(now - KEEP_DAYS * 86_400_000);
    let days: string[] = [];
    try {
      days = fs.readdirSync(this.dir);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("[backup] dọn:", (e as Error).message);
    }
    for (const d of days)
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d < cut) fs.rmSync(path.join(this.dir, d), { recursive: true, force: true });
  }
}
