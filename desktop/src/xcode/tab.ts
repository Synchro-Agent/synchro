// Tab Terminal "Xcode" của đoạn chat: lệnh dựng, chạy và kiểm thử chạy trong đó nên người dùng thấy đúng lệnh, gõ
// Ctrl-C được, và "Tạm dừng" / "Dừng mọi việc" của app dừng luôn được. Nhật ký sống lấy từ dữ liệu của tab.
import { plain } from "../agent/shell/integration";
import type { HostEvent } from "../agent/shell/ptyhost.process";
import type { TabInfo } from "../agent/shell/pty";
import type { PtyClient } from "../agent/shell/ptyclient";

export type TabDeps = {
  pty(): PtyClient;
  events: Set<(e: HostEvent) => void>;
  env(): Promise<Record<string, string>>;
  scripts: string;
};
const FLUSH_MS = 120;
// setTimeout nhận tối đa 2^31 − 1 ms: app chạy lâu hơn một ngày thì thôi theo dõi, app vẫn chạy.
const LONGEST = 24 * 3_600_000;

export class XcodeTabs {
  private tabs = new Map<string, string>();
  constructor(private d: TabDeps) {}

  /** Tab còn sống và rảnh của đoạn chat, không có thì mở tab mới. */
  async open(chat: string, cwd: string): Promise<string> {
    const pty = this.d.pty();
    const id = this.tabs.get(chat);
    if (id && (await pty.call<TabInfo[]>({ op: "tabs" })).some((t) => t.id === id)
      && (await pty.call<boolean>({ op: "ready", tab: id, ms: 1500 }))) return id;
    const t = await pty.open({ cwd, title: "Xcode", chat, env: await this.d.env(), scripts: this.d.scripts });
    this.tabs.set(chat, t.id);
    await pty.call<boolean>({ op: "ready", tab: t.id, ms: 8000 });
    return t.id;
  }

  /** Chạy một lệnh tới khi xong; onText nhận từng cụm dòng sạch (bỏ dòng lệnh shell in lại và dấu nhắc). */
  async exec(tab: string, cmd: string, onText: (s: string) => void): Promise<{ code: number; done: boolean }> {
    let raw = "";
    let head = true;
    let timer: NodeJS.Timeout | null = null;
    const flush = () => {
      timer = null;
      const cut = raw.lastIndexOf("\n") + 1;
      if (!cut) return;
      let s = plain(raw.slice(0, cut));
      raw = raw.slice(cut);
      if (head) {
        s = s.slice(s.indexOf("\n") + 1);
        head = false;
      }
      if (s) onText(s);
    };
    const hear = (e: HostEvent) => {
      if (e.ev !== "data" || e.tab !== tab) return;
      raw += e.data;
      timer ??= setTimeout(flush, FLUSH_MS);
    };
    this.d.events.add(hear);
    try {
      const r = await this.d.pty().exec(tab, cmd, LONGEST);
      return { code: r.done ? r.code : 0, done: r.done };
    } finally {
      this.d.events.delete(hear);
      if (timer) clearTimeout(timer);
      flush();
    }
  }
  /** Ctrl-C ngay; còn chạy sau thời gian ân hạn thì SIGTERM. */
  async stop(tab: string, still: () => boolean) {
    const pty = this.d.pty();
    await pty.call({ op: "cancel", tab });
    for (let i = 0; i < 25 && still(); i++) await new Promise((r) => setTimeout(r, 200));
    if (still()) await pty.call({ op: "kill", tab });
  }
}
