// PtyHost: tiến trình riêng (utilityProcess của Electron, hoặc child_process.fork khi chạy kiểm thử) giữ mọi tab
// Terminal. Tiến trình chính gửi yêu cầu { id, op, … } và nhận { id, ok, r | error }; dữ liệu tab gửi về dạng sự kiện {
// ev, … }.
import { Tab, fixSpawnHelper, type TabInfo } from "./pty";
import { launch, userShell } from "./integration";

export type HostReq =
  | {
      id: number;
      op: "open";
      cwd: string;
      title: string;
      chat: string | null;
      env: Record<string, string>;
      scripts: string;
      shell?: string;
    }
  | { id: number; op: "exec"; tab: string; command: string; wait: number }
  | { id: number; op: "ready"; tab: string; ms: number }
  | { id: number; op: "input"; tab: string; data: string }
  | { id: number; op: "send"; tab: string; data: string }
  | { id: number; op: "resize"; tab: string; cols: number; rows: number }
  | { id: number; op: "read"; tab: string; who?: string }
  | { id: number; op: "scrollback"; tab: string }
  | { id: number; op: "kill"; tab: string }
  | { id: number; op: "cancel"; tab: string }
  | { id: number; op: "close"; tab: string }
  | { id: number; op: "tabs" }
  | { id: number; op: "halt" }
  | { id: number; op: "password"; tab: string };
export type HostEvent =
  | { ev: "data"; tab: string; data: string }
  | { ev: "exit"; tab: string }
  | { ev: "tabs"; list: TabInfo[] };
export type HostRes = { id: number; ok: true; r: unknown } | { id: number; ok: false; error: string };

type Port = { post(m: HostRes | HostEvent): void; on(f: (m: HostReq) => void): void };

function port(): Port {
  const pp = (
    process as unknown as {
      parentPort?: { postMessage(m: unknown): void; on(e: "message", f: (e: { data: unknown }) => void): void };
    }
  ).parentPort;
  if (pp) return { post: (m) => pp.postMessage(m), on: (f) => pp.on("message", (e) => f(e.data as HostReq)) };
  return {
    post: (m) => process.send?.(m),
    on: (f) => process.on("message", (m) => f(m as HostReq)),
  };
}

const tabs = new Map<string, Tab>();
const runs = new Map<string, AbortController>();
const p = port();
const listTabs = () => p.post({ ev: "tabs", list: [...tabs.values()].map((t) => t.info()) });
const tab = (id: string) => {
  const t = tabs.get(id);
  if (!t) throw new Error("Không còn tab Terminal này.");
  return t;
};

async function handle(m: HostReq): Promise<unknown> {
  switch (m.op) {
    case "open": {
      const l = launch(m.shell || userShell(), m.scripts, m.env);
      const t = new Tab(
        l,
        m.cwd,
        m.title,
        m.chat,
        (id, data) => p.post({ ev: "data", tab: id, data }),
        (id) => {
          p.post({ ev: "exit", tab: id });
          tabs.delete(id);
          listTabs();
        },
      );
      tabs.set(t.id, t);
      listTabs();
      return t.info();
    }
    case "ready":
      return tab(m.tab).waitReady(m.ms);
    case "exec": {
      const ac = new AbortController();
      runs.set(m.tab, ac);
      try {
        return await tab(m.tab).exec(m.command, m.wait, ac.signal);
      } finally {
        runs.delete(m.tab);
        listTabs();
      }
    }
    case "cancel":
      runs.get(m.tab)?.abort();
      return true;
    case "input":
      tab(m.tab).userInput(m.data);
      return true;
    case "send":
      tab(m.tab).send(m.data);
      return true;
    case "resize":
      tab(m.tab).resize(m.cols, m.rows);
      return true;
    case "read":
      return tab(m.tab).read(m.who);
    case "scrollback":
      return tab(m.tab).scrollback();
    case "password":
      return tab(m.tab).waitingPassword();
    case "kill":
      return tab(m.tab).kill();
    case "close":
      tab(m.tab).close();
      return true;
    case "tabs":
      return [...tabs.values()].map((t) => t.info());
    case "halt": {
      for (const ac of runs.values()) ac.abort();
      const busy = [...tabs.values()].filter((t) => t.info().model);
      const done = await Promise.all(
        busy.map(async (t) => ({ tab: t.id, chat: t.chat, how: (await t.halt()) ?? "" })),
      );
      listTabs();
      return done;
    }
  }
}

fixSpawnHelper();
p.on((m) => {
  handle(m).then(
    (r) => p.post({ id: m.id, ok: true, r }),
    (e) => p.post({ id: m.id, ok: false, error: (e as Error).message ?? String(e) }),
  );
});
process.on("disconnect", () => {
  for (const t of tabs.values()) t.close();
  process.exit(0);
});
