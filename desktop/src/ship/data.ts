// "Xem dữ liệu" khi phiên mở thư mục trên máy Mac: dữ liệu không rời máy, chỉ khung của app thấy. Tiến trình chính giữ
// ranh giới (đúng thư mục đã cấp, không đọc tệp bí mật) và đồng hồ; việc đọc nằm ở tiến trình riêng. Postgres, MySQL
// đọc bằng thư viện của chính dự án, chạy bằng node của người dùng, mật khẩu ở lại trong tiến trình đó.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DRIVER_JS } from "../../../shared/datadriver";
import { buildCsv } from "../../../shared/datagrid/csv";
import type { DataSource } from "../../../shared/datagrid/explorer";
import {
  DATA_LIMITS, DataFail, readsOnly, type DataPage, type DataSources, type RowsAsk, type TableName,
} from "../../../shared/datagrid/types";
import { guard, isSecretPath, type Root } from "../agent/fs/pathguard";
import type { DataAsk, DataReply } from "./data.process";
import type { ReadAsk } from "./reader";

export type DataPort = { send(m: DataAsk): void; onMessage(f: (m: DataReply) => void): void;
  onExit(f: () => void): void; kill(): void };
type Opts = {
  spawn(): DataPort; tmp: string;
  /** Mã nguồn shared/datawalk.cjs, đưa cho node của người dùng khi đọc Postgres, MySQL. */
  finder(): string;
  env(): Promise<Record<string, string>>;
  roots(chat: string): Root[]; deny: string[];
  /** Hạn của một câu hỏi, tính từ lúc đã mở tệp. */
  ms?: number;
};
const IDLE = 60_000, OPEN_MS = 30_000;
type Body = Omit<Extract<DataAsk, { op: "sources" }>, "id" | "tmp"> | ReadAsk;

/** Một tiến trình đọc, mỗi lúc một câu; quá giờ thì dừng nó, câu sau mở tiến trình mới. */
export class Reader {
  private port: DataPort | null = null;
  /** Người đang chờ câu trả lời: mỗi lúc chỉ một. */
  private wait: { take(m: DataReply): void; gone(): void } | null = null;
  private tail: Promise<unknown> = Promise.resolve();
  private idle: NodeJS.Timeout | undefined;
  private n = 0;
  constructor(private o: Pick<Opts, "spawn" | "tmp" | "ms">) {}

  ask<T>(b: Body): Promise<T> {
    const p = this.tail.then(() => this.one<T>(b));
    this.tail = p.catch(() => {}); // lỗi đã tới người hỏi; hàng chờ chỉ cần biết là xong.
    return p;
  }
  private start(): DataPort {
    const p = this.o.spawn();
    p.onMessage((m) => { if (this.port === p) this.wait?.take(m); });
    p.onExit(() => {
      if (this.port !== p) return;
      this.port = null;
      this.wait?.gone();
    });
    return p;
  }
  private one<T>(b: Body): Promise<T> {
    clearTimeout(this.idle);
    fs.mkdirSync(this.o.tmp, { recursive: true, mode: 0o700 });
    const port = (this.port ??= this.start()), id = ++this.n;
    return new Promise<T>((ok, no) => {
      let timer: NodeJS.Timeout;
      const end = (f: () => void) => {
        clearTimeout(timer);
        this.wait = null;
        f();
        this.idle = setTimeout(() => this.close(), IDLE);
        this.idle.unref();
      };
      const slow = () => { this.close(); end(() => no(new DataFail("slow"))); };
      timer = setTimeout(slow, OPEN_MS);
      this.wait = {
        take: (m) => {
          if (m.id !== id) return;
          if (m.opened) {
            clearTimeout(timer);
            timer = setTimeout(slow, this.o.ms ?? 5000);
          } else end(() => (m.code ? no(new DataFail(m.code, m.detail)) : ok(m.r as T)));
        },
        gone: () => end(() => no(new DataFail("unknown"))),
      };
      port.send({ ...b, id, tmp: this.o.tmp } as DataAsk);
    });
  }
  close() {
    const p = this.port;
    this.port = null;
    p?.kill();
    // Tiến trình bị dừng giữa chừng không kịp dọn bản chép của nó.
    if (p) fs.rmSync(this.o.tmp, { recursive: true, force: true });
  }
}

export class LocalData {
  readonly reader: Reader;
  constructor(private o: Opts) { this.reader = new Reader(o); }

  private root(chat: string): Root {
    const r = this.o.roots(chat)[0];
    if (!r) throw new Error("Phiên này chưa mở thư mục nào trên máy.");
    return r;
  }
  /** Đường thật của một tệp trong thư mục của phiên; ra ngoài hay là tệp bí mật thì coi như không có. */
  private file(chat: string, p: string): string {
    const r = this.root(chat);
    let real: string;
    try { real = guard(path.join(r.root, p), [r], "ro", undefined, this.o.deny); } catch (e) {
      console.warn("[data]", (e as Error).message);
      throw new DataFail("gone");
    }
    if (isSecretPath(real) || !fs.statSync(real, { throwIfNoEntry: false })?.isFile()) throw new DataFail("gone");
    return real;
  }
  async sources(chat: string): Promise<DataSources> {
    const root = fs.realpathSync.native(this.root(chat).root);
    const all = await this.reader.ask<DataSources>({ op: "sources", root });
    const mine = (p: string) => {
      try {
        const real = guard(path.join(root, p), [{ root, mode: "ro" }], "ro", undefined, this.o.deny);
        return !isSecretPath(real);
      } catch (e) {
        console.warn("[data]", p, (e as Error).message);
        return false;
      }
    };
    return { ...all, files: all.files.filter((f) => mine(f.p)) };
  }
  tables(chat: string, s: DataSource): Promise<{ tables: TableName[] }> {
    return "file" in s ? this.reader.ask({ op: "tables", file: this.file(chat, s.file) })
      : this.driver(chat, s.conn, { op: "tables" });
  }
  async rows(chat: string, s: DataSource, a: RowsAsk): Promise<DataPage> {
    if (!("file" in s)) return this.driver(chat, s.conn, { op: "rows", ...a });
    const file = this.file(chat, s.file);
    const p = await this.reader.ask<DataPage>({ ...a, op: "rows", file });
    if (a.count) {
      // Đếm quá lâu thì vẫn có dòng để xem, chỉ thiếu tổng số.
      p.total = await this.reader.ask<number>({ ...a, op: "count", file }).catch((e: unknown) => {
        console.warn("[data] đếm:", (e as Error).message);
        return null;
      });
    }
    return p;
  }
  query(chat: string, s: DataSource, sql: string, offset: number, limit: number = DATA_LIMITS.page): Promise<DataPage> {
    if (!readsOnly(sql)) return Promise.reject(new DataFail("denied"));
    const q = { op: "query" as const, sql: sql.slice(0, DATA_LIMITS.sql), offset, limit };
    return "file" in s ? this.reader.ask({ ...q, file: this.file(chat, s.file) }) : this.driver(chat, s.conn, q);
  }
  csv(chat: string, s: DataSource, a: Omit<RowsAsk, "offset" | "limit"> | { sql: string }) {
    return buildCsv((offset, limit) => ("sql" in a ? this.query(chat, s, a.sql, offset, limit)
      : this.rows(chat, s, { ...a, count: false, offset, limit })));
  }
  private async driver<T>(chat: string, conn: string, body: Record<string, unknown>): Promise<T> {
    const root = fs.realpathSync.native(this.root(chat).root), env = await this.o.env();
    const node = (env.PATH ?? "").split(":").map((d) => path.join(d, "node")).find((p) => fs.existsSync(p));
    if (!node) throw new DataFail("nodriver");
    const out = await new Promise<string>((ok, no) => {
      const p = spawn(node, ["-e", DRIVER_JS, "data-driver", this.o.finder()], { cwd: root, env, timeout: 40_000 });
      let text = "", err = "";
      p.stdout.on("data", (b: Buffer) => { text += b; });
      p.stderr.on("data", (b: Buffer) => { err = (err + b).slice(-400); });
      p.on("error", no);
      p.on("close", (c) => {
        if (c || !text) console.error("[data] thư viện của dự án dừng:", c, err.length, "ký tự lỗi");
        ok(text);
      });
      p.stdin.on("error", (e) => console.warn("[data] tiến trình đóng sớm:", e.message));
      p.stdin.end(JSON.stringify({ ...body, conn, lan: true }));
    });
    if (!out) throw new DataFail("slow");
    const r = JSON.parse(out) as T & { error?: string; detail?: string };
    if (r.error) throw new DataFail(r.error, r.detail);
    return r;
  }
}
