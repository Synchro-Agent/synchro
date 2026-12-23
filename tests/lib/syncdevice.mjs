// Thiết bị giả để kiểm thử đồng bộ đoạn chat bằng ĐÚNG mã của trang (ui/chatsync.ts, chatload.ts, chatidb.ts,
// chatstore.client.ts): mỗi thiết bị là một luồng riêng có localStorage, IndexedDB giả, mạng riêng; mỗi thẻ trình
// duyệt là một bản nạp riêng của các mô-đun đó (bộ nhớ riêng) dùng chung hai kho ấy, như hai thẻ của cùng một trình
// duyệt. Máy chủ là server/chatstore.ts thật ở luồng chính. Đồng hồ chờ chạy nhanh gấp SPEED lần (nhịp đẩy 1,5 giây
// còn 75 ms, nhịp hỏi 30 giây còn 1,5 giây); Date.now() vẫn là giờ thật.
import { createRequire } from "node:module";
import { cpSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMainThread, parentPort, threadId, Worker, workerData } from "node:worker_threads";

export const SPEED = 20;
const real = { setTimeout: globalThis.setTimeout };
const wait = (ms) => new Promise((r) => real.setTimeout(r, ms));

const MODS = ["chatsync", "chatload", "userscope", "chatstore.client"];
// Dịch mã của trang một lần; mỗi thẻ nạp từ một bản chép riêng của thư mục đã dịch nên có bộ nhớ riêng.
let made = null;
const template = async () => {
  const { loadTs, madeDirs } = await import("./ts.mjs");
  await loadTs(MODS);
  return madeDirs.at(-1);
};

/** handle({ method, url, body }) → { status, json }: máy chủ của bài thử. */
export class Device {
  #w;
  #n = 0;
  #calls = new Map();
  #dead = null;
  #copies;
  static async open(uid, handle) {
    return new Device(uid, handle, await (made ??= template()));
  }
  constructor(uid, handle, dir) {
    this.#w = new Worker(fileURLToPath(import.meta.url), { workerData: { uid, dir } });
    this.#copies = `${dir}-${this.#w.threadId}-`;
    this.#w.on("message", async (m) => {
      if (m.fetch) {
        let r;
        try {
          r = await handle(m.fetch);
        } catch (e) {
          r = { status: 500, json: { error: String(e) } };
        }
        this.#w.postMessage({ reply: m.id, r });
        return;
      }
      const c = this.#calls.get(m.done);
      this.#calls.delete(m.done);
      if (m.error) c?.no(new Error(m.error));
      else c?.ok(m.value);
    });
    this.#w.on("error", (e) => {
      this.#dead = e;
      for (const c of this.#calls.values()) c.no(e);
      this.#calls.clear();
    });
  }
  run(op, ...args) {
    // Luồng đã chết không bao giờ trả lời: báo lỗi của nó thay vì để bài thử chờ mãi.
    if (this.#dead) return Promise.reject(this.#dead);
    const id = ++this.#n;
    return new Promise((ok, no) => {
      this.#calls.set(id, { ok, no });
      this.#w.postMessage({ id, op, args });
    });
  }
  /** Dừng luồng rồi mới xóa các bản chép của nó: trang còn nạp chậm từ đó (từ điển), máy bận thì nạp sau cả giây. */
  async stop() {
    await this.#w.terminate();
    const root = path.dirname(this.#copies), mine = path.basename(this.#copies);
    const old = readdirSync(root).filter((f) => f.startsWith(mine));
    for (const f of old) rmSync(path.join(root, f), { recursive: true, force: true });
  }
}

if (!isMainThread && workerData?.uid) {
  const { uid, dir } = workerData;
  const { fakeIDB } = await import("./fakeidb.mjs");
  let copies = 0;
  const loadPage = async () => {
    // Các thiết bị chạy song song dùng chung thư mục gốc: tên phải khác nhau giữa các luồng, không chỉ trong một luồng.
    const to = `${dir}-${threadId}-${++copies}`;
    cpSync(dir, to, { recursive: true });
    const mods = {};
    for (const k of MODS) mods[k] = await import(pathToFileURL(path.join(to, "ui", `${k}.mjs`)).href);
    return mods;
  };
  class Store {
    m = new Map();
    get length() {
      return this.m.size;
    }
    key(i) {
      return [...this.m.keys()][i] ?? null;
    }
    getItem(k) {
      return this.m.has(k) ? this.m.get(k) : null;
    }
    setItem(k, v) {
      this.m.set(k, String(v));
    }
    removeItem(k) {
      this.m.delete(k);
    }
  }
  const def = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  def("localStorage", new Store());
  def("sessionStorage", new Store());
  const idb = fakeIDB();
  def("indexedDB", idb);
  const nav = { onLine: true };
  def("navigator", nav);
  def("window", new EventTarget());
  def(
    "document",
    Object.assign(new EventTarget(), { hidden: false, visibilityState: "visible", documentElement: { dataset: {} } }),
  );
  for (const k of ["setTimeout", "setInterval"]) {
    const f = globalThis[k];
    def(k, (fn, ms = 0, ...a) => f(fn, ms / SPEED, ...a));
  }

  // Mạng: mọi lời gọi đi qua luồng chính. online = false thì lỗi ngay như mất mạng.
  let online = true,
    seq = 0;
  const waits = new Map();
  def("fetch", (url, o = {}) => {
    if (!online) return Promise.reject(new TypeError("Failed to fetch"));
    const id = ++seq;
    parentPort.postMessage({
      fetch: { method: o.method ?? "GET", url: String(url), body: o.body ? JSON.parse(o.body) : undefined },
      id,
    });
    return new Promise((ok, no) =>
      waits.set(id, (r) => {
        if (!online) {
          no(new TypeError("Failed to fetch"));
          return;
        }
        ok({ ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => structuredClone(r.json) });
      }),
    );
  });

  // Bộ hook tối thiểu: chỉ useRef / useEffect / useSyncExternalStore mà useChatSync dùng.
  const React = createRequire(path.join(process.cwd(), "package.json"))("react");
  const inner = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const mount = (hook) => {
    const cells = [];
    return {
      render(props) {
        let i = 0;
        const due = [];
        const prev = inner.H;
        inner.H = {
          useRef: (v) => (cells[i++] ??= { current: v }),
          useSyncExternalStore: (_s, get) => get(),
          useEffect: (fn, deps) => {
            const c = (cells[i++] ??= { deps: null, off: null });
            if (!c.deps || !deps || deps.some((d, k) => !Object.is(d, c.deps[k])))
              due.push(() => {
                c.off?.();
                c.deps = deps;
                c.off = fn() ?? null;
              });
          },
        };
        let out;
        try {
          out = hook(props);
        } finally {
          inner.H = prev;
        }
        for (const f of due) f();
        return out;
      },
      unmount() {
        for (const c of cells) c?.off?.();
      },
    };
  };

  const tabs = new Map();
  const T = (n) => {
    const t = tabs.get(n);
    if (!t) throw new Error(`thẻ ${n} chưa mở`);
    return t;
  };
  const st = (n) => T(n).mods["chatstore.client"].useChatStore.getState();
  const ops = {
    async open(n) {
      const mods = await loadPage();
      const S = mods["chatstore.client"].useChatStore;
      mods.userscope.setUserScope(uid);
      const list = await mods.chatload.loadChats(uid);
      S.getState().setChats(list ?? []);
      const h = mount((p) => mods.chatsync.useChatSync(p));
      const t = { mods, h, save: null, off: [] };
      tabs.set(n, t);
      const render = () => {
        const s = S.getState();
        t.sync = h.render({
          uid,
          loaded: true,
          running: s.running,
          setChats: s.setChats,
          setProjects: s.setProjects,
        });
      };
      render();
      // Như home.tsx: danh sách đổi thì hẹn lưu vào kho của thiết bị.
      const flush = () => {
        if (t.save) clearTimeout(t.save);
        t.save = null;
        return t.sync.saveChats(S.getState().chats);
      };
      t.flush = flush;
      t.off.push(
        S.subscribe((s, p) => {
          if (s.chats !== p.chats && !t.save) t.save = setTimeout(flush, 300);
          if (s.running !== p.running) render();
        }),
      );
      void mods.chatload.hydrateAll(true);
    },
    /** Đóng thẻ. crash: trang chết đột ngột, không kịp ghi gì thêm; không thì chạy như lúc rời trang. */
    async close(n, { crash = false } = {}) {
      const t = T(n);
      const snap = crash ? new Map(localStorage.m) : null;
      if (!crash) {
        t.mods.chatload.writeJournal();
        if (t.save) t.flush();
      }
      if (t.save) clearTimeout(t.save);
      for (const f of t.off) f();
      t.h.unmount();
      await t.mods.chatload.closeChats(false);
      if (snap) localStorage.m = snap;
      tabs.delete(n);
    },
    /** Như đóng thẻ ngay sau khi gửi: giao dịch IndexedDB bị hủy theo trang, chỉ còn nhật ký ở localStorage. */
    async closeJournalOnly(n) {
      const t = T(n);
      t.mods.chatload.writeJournal();
      await ops.close(n, { crash: true });
    },
    newChat(n, id, text, reply) {
      st(n).setChats((cs) => [
        {
          id,
          title: "T",
          msgs: [
            { role: "user", text, time: Date.now() },
            { role: "ai", text: reply, time: Date.now() + 1, done: true },
          ],
        },
        ...cs,
      ]);
    },
    /** Gửi một tin: câu trả lời bắt đầu chạy. */
    send(n, id, text, run = `r-${text}`) {
      st(n).patch(id, (m) => [
        ...m,
        { role: "user", text, time: Date.now() },
        { role: "ai", text: "", time: Date.now(), run },
      ]);
      st(n).setBusy(id, true);
    },
    finish(n, id, reply) {
      const now = Date.now();
      st(n).patch(id, (m) => [...m.slice(0, -1),
        { role: "ai", text: reply, time: now, dur: now - m.at(-1).time, done: true }]);
      st(n).setBusy(id, false);
    },
    async ask(n, id, text) {
      ops.send(n, id, text);
      await wait(3);
      ops.finish(n, id, `đáp ${text}`);
    },
    /** Sửa tin thứ k: bỏ mọi tin sau nó, có câu trả lời mới (home.tsx resend). */
    edit(n, id, k, text) {
      st(n).patch(id, (m) => [
        ...m.slice(0, k),
        { role: "user", text, time: Date.now() },
        { role: "ai", text: `đáp ${text}`, time: Date.now(), done: true },
      ]);
    },
    /** Thử lại tin cuối (home.tsx retry): giữ tin đó, câu trả lời chạy lại từ đầu. */
    retry(n, id, run = "r-lại") {
      st(n).patch(id, (m) => [
        ...m.slice(0, m.findLastIndex((x) => x.role === "user") + 1),
        { role: "ai", text: "", time: Date.now(), run },
      ]);
      st(n).setBusy(id, true);
    },
    /** Hoàn tác lần sửa: các tin của đoạn chat trở về như lúc keep() (home.tsx undoLost). */
    keep(n, id) {
      T(n).kept = st(n).chats.find((c) => c.id === id).msgs;
    },
    undo(n, id) {
      st(n).patch(id, () => T(n).kept);
    },
    /** Người dùng chuyển lại cửa sổ này: trang hỏi máy chủ ngay. */
    focus() {
      window.dispatchEvent(new Event("focus"));
    },
    rename(n, id, title) {
      st(n).patchChat(id, { title });
    },
    del(n, id) {
      st(n).removeChats([id]);
      T(n).sync.forget("chat", [id]);
    },
    wipe(n) {
      const ids = st(n).chats.map((c) => c.id);
      st(n).setChats([]);
      T(n).sync.wipeAll(ids, []);
    },
    net(on) {
      online = on;
      nav.onLine = on;
      if (on) window.dispatchEvent(new Event("online"));
    },
    /** Thẻ bị ẩn (chuyển ứng dụng, đóng nắp máy). */
    hide(on) {
      document.hidden = on;
      document.visibilityState = on ? "hidden" : "visible";
      document.dispatchEvent(new Event("visibilitychange"));
    },
    meta: () => JSON.parse(localStorage.getItem(`u:${uid}:chatSync`) ?? "null"),
    setMeta(m) {
      localStorage.setItem(`u:${uid}:chatSync`, JSON.stringify(m));
    },
    /** Đổi thân đang nằm trong kho mà không qua trang (bản ghi dở của một trang đã chết). */
    patchDisk: (id, body) =>
      new Promise((ok, no) => {
        const r = idb.open(`synchro-chats:${uid}`, 1);
        r.onsuccess = () => {
          const t = r.result.transaction(["body"], "readwrite");
          t.objectStore("body").put({ id, s: body });
          t.oncomplete = () => {
            r.result.close();
            ok();
          };
          t.onabort = () => no(t.error);
        };
      }),
    disk: (store) => idb.dump(`synchro-chats:${uid}`, store),
    chats: (n) =>
      st(n).chats.map((c) => ({
        id: c.id,
        title: c.title,
        stub: !!c.stub,
        users: c.msgs.filter((m) => m.role === "user").map((m) => m.text),
        ai: c.msgs.filter((m) => m.role === "ai").map((m) => m.text),
      })),
  };
  parentPort.on("message", async (m) => {
    if (m.reply) {
      const f = waits.get(m.reply);
      waits.delete(m.reply);
      f?.(m.r);
      return;
    }
    try {
      parentPort.postMessage({ done: m.id, value: (await ops[m.op](...m.args)) ?? null });
    } catch (e) {
      parentPort.postMessage({ done: m.id, error: String(e?.stack ?? e) });
    }
  });
}
