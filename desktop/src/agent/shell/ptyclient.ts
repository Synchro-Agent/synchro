// Phía tiến trình chính của PtyHost: gửi yêu cầu, chờ trả lời, phát sự kiện dữ liệu tab cho khung Terminal.
// Không nạp node-pty ở đây: mọi thứ native nằm trong tiến trình PtyHost.
import type { HostEvent, HostReq, HostRes } from "./ptyhost.process";
import type { RunResult, TabInfo } from "./pty";

export type Transport = { send(m: HostReq): void; onMessage(f: (m: HostRes | HostEvent) => void): void; kill(): void };
type Dist<T> = T extends unknown ? Omit<T, "id"> : never;

export class PtyClient {
  private seq = 0;
  private waits = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
  private subs = new Set<(e: HostEvent) => void>();
  tabs: TabInfo[] = [];

  constructor(private t: Transport) {
    t.onMessage((m) => {
      if ("ev" in m) {
        if (m.ev === "tabs") this.tabs = m.list;
        for (const f of this.subs) f(m);
        return;
      }
      const w = this.waits.get(m.id);
      if (!w) return;
      this.waits.delete(m.id);
      if (m.ok) w.ok(m.r);
      else w.no(new Error(m.error));
    });
  }
  call<T>(req: Dist<HostReq>): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((ok, no) => {
      this.waits.set(id, { ok: ok as (v: unknown) => void, no });
      this.t.send({ ...req, id } as HostReq);
    });
  }
  on(f: (e: HostEvent) => void) {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  }
  /** Tiến trình PtyHost chết: mọi yêu cầu đang chờ báo lỗi rõ thay vì treo. */
  fail(reason: string) {
    for (const w of this.waits.values()) w.no(new Error(reason));
    this.waits.clear();
    this.tabs = [];
  }
  open(o: {
    cwd: string;
    title: string;
    chat: string | null;
    env: Record<string, string>;
    scripts: string;
    shell?: string;
  }) {
    return this.call<TabInfo>({ op: "open", ...o });
  }
  exec(tab: string, command: string, wait: number) {
    return this.call<RunResult>({ op: "exec", tab, command, wait });
  }
  close() {
    this.t.kill();
  }
}
