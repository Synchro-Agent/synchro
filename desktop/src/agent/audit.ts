// Nhật ký cục bộ (R11): mỗi lời gọi một dòng JSONL, kể cả bị từ chối, bị chặn, đang tạm dừng. Mỗi dòng mang sha256 của
// dòng trước (prev), nên sửa hay xóa một dòng ngoài app làm đứt chuỗi và trang Hoạt động chỉ ra từ dòng nào.
// Không gửi lên máy chủ. Giữ 90 ngày.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { CallOrigin } from "../../../shared/desktop/protocol";
import type { RiskClass } from "../contracts";

export type Decision =
  | "auto"
  | "rule"
  | "session"
  | "once"
  | "denied"
  | "blocked"
  | "paused"
  | "locked"
  | "timeout"
  | "bad_mac"
  | "wrong_account"
  | "expired"
  | "busy"
  | "bad_input";
export type AuditInput = {
  uid: string;
  device: string;
  chat: string | null;
  turn: string;
  origin: CallOrigin | "local";
  tool: string;
  cls: RiskClass | "none";
  target: string;
  decision: Decision;
  ms: number;
  ok: boolean;
  err?: string;
  summary: string;
  /** Lượt chạy ở Toàn quyền của Levitate. */
  full?: true;
};
export type AuditLine = AuditInput & { ts: number; seq: number; prev: string };
export type AuditCheck = { ok: true } | { ok: false; line: number; day: string };

const KEEP_DAYS = 90;
const SUMMARY_MAX = 300;
const GENESIS = "0".repeat(64);
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const dayOf = (ts: number) => {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export class Audit {
  private last: { day: string; seq: number; hash: string } | null = null;
  constructor(
    private dir: string,
    private redact: (s: string) => string,
    private now: () => number = Date.now,
  ) {}

  private file(day: string) {
    return path.join(this.dir, `${day}.jsonl`);
  }
  // Dòng cuối của tệp trong ngày, để nối chuỗi khi app vừa mở lại.
  private tail(day: string) {
    if (this.last?.day === day) return this.last;
    let seq = 0;
    let hash = GENESIS;
    try {
      const lines = fs.readFileSync(this.file(day), "utf8").split("\n").filter(Boolean);
      if (lines.length) {
        const l = lines[lines.length - 1];
        seq = (JSON.parse(l) as AuditLine).seq;
        hash = sha(l);
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("[audit] đọc nhật ký:", (e as Error).message);
    }
    this.last = { day, seq, hash };
    return this.last;
  }
  append(e: AuditInput): AuditLine {
    const ts = this.now();
    const day = dayOf(ts);
    const t = this.tail(day);
    const line: AuditLine = {
      ts,
      seq: t.seq + 1,
      prev: t.hash,
      ...e,
      target: this.redact(e.target).slice(0, 500),
      summary: this.redact(e.summary).replace(/\s+/g, " ").slice(0, SUMMARY_MAX),
      ...(e.err ? { err: this.redact(e.err).slice(0, SUMMARY_MAX) } : {}),
    };
    const text = JSON.stringify(line);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.appendFileSync(this.file(day), text + "\n", { mode: 0o600 });
    this.last = { day, seq: line.seq, hash: sha(text) };
    return line;
  }
  days(): string[] {
    try {
      return fs
        .readdirSync(this.dir)
        .filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f))
        .map((f) => f.slice(0, 10))
        .sort();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT")
        console.error("[audit] liệt kê nhật ký:", (e as Error).message);
      return [];
    }
  }
  /** Kiểm chuỗi băm của một ngày: dòng đầu tiên bị sửa, xóa hay chèn thêm (tính từ 1). */
  verify(day: string): AuditCheck {
    let lines: string[];
    try {
      lines = fs.readFileSync(this.file(day), "utf8").split("\n").filter(Boolean);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return { ok: true };
      throw e;
    }
    let prev = GENESIS;
    for (let i = 0; i < lines.length; i++) {
      let o: AuditLine;
      try {
        o = JSON.parse(lines[i]) as AuditLine;
      } catch {
        return { ok: false, line: i + 1, day };
      }
      if (o.prev !== prev || o.seq !== i + 1) return { ok: false, line: i + 1, day };
      prev = sha(lines[i]);
    }
    return { ok: true };
  }
  read(day: string, f: { chat?: string; cls?: string; decision?: string } = {}): AuditLine[] {
    let lines: string[] = [];
    try {
      lines = fs.readFileSync(this.file(day), "utf8").split("\n").filter(Boolean);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("[audit] đọc nhật ký:", (e as Error).message);
    }
    const out: AuditLine[] = [];
    for (const l of lines) {
      try {
        const o = JSON.parse(l) as AuditLine;
        if (f.chat && o.chat !== f.chat) continue;
        if (f.cls && o.cls !== f.cls) continue;
        if (f.decision && o.decision !== f.decision) continue;
        out.push(o);
      } catch {
        // Dòng hỏng đã được verify() báo; trang Hoạt động vẫn hiện các dòng còn đọc được.
        continue;
      }
    }
    return out;
  }
  csv(day: string): string {
    const cols = [
      "ts",
      "seq",
      "chat",
      "origin",
      "tool",
      "cls",
      "target",
      "decision",
      "ms",
      "ok",
      "err",
      "summary",
      "full",
    ] as const;
    const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = this.read(day).map((o) =>
      cols.map((c) => q(c === "ts" ? new Date(o.ts).toISOString() : o[c])).join(","),
    );
    return [cols.join(","), ...rows].join("\n");
  }
  /** Xóa tệp cũ hơn 90 ngày. */
  prune() {
    const cut = dayOf(this.now() - KEEP_DAYS * 86_400_000);
    for (const d of this.days()) if (d < cut) fs.rmSync(this.file(d), { force: true });
  }
}
