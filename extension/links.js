// Hai kết nối của tiện ích: "web" và "desktop" (Synchro Desktop), ghép nối, ngắt và mất kết nối độc lập với nhau. Nhờ
// vậy đang dùng web mà mở Desktop thì không phải ngắt rồi ghép lại. Mục nào chưa ghép nối thì máy chủ cho nơi đó dùng
// chung kết nối của mục kia. Dùng chung cho tiện ích thật (background.js) và tiện ích giả lập
// (tools/mock-extension.mjs).
// kv: chrome.storage.local (hay lớp cùng dạng). Khóa lưu: "link.web", "link.desktop" (mỗi mục một khóa riêng để hai kết
// nối không ghi đè nhau), install (mã của bản tiện ích này, để ghép lại thì máy chủ thay dòng cũ), server (địa chỉ gợi
// ý).
import { createLink, normServer, post } from "./link.js";

export const SLOTS = ["web", "desktop"];
const isSlot = (v) => SLOTS.includes(v);
const keyOf = (slot) => `link.${slot}`;

/**
 * Bản tiện ích trước chỉ có một kết nối, khóa để rời ở gốc: chuyển nó vào mục Web, người dùng không phải ghép nối lại.
 * Ghi xong mới xóa: bị tắt giữa chừng thì lần sau chạy tiếp được, chạy lại nhiều lần cũng không sao.
 */
export async function migrateStore(kv, newId = () => crypto.randomUUID()) {
  const c = await kv.get(["token", "server", "device", "user", keyOf("web"), "install"]);
  if (c.token) {
    if (!c[keyOf("web")]) {
      await kv.set({ [keyOf("web")]: { server: c.server, token: c.token, device: c.device, user: c.user } });
    }
    await kv.remove(["token", "device", "user"]);
  }
  if (!c.install) await kv.set({ install: newId() });
}

export function createLinks({
  kv, control, device, onState = () => {}, texts = {}, fetch: f = globalThis.fetch.bind(globalThis), WebSocket,
}) {
  const cfg = { web: {}, desktop: {} }; // bản trong bộ nhớ của hai khóa, để trả trạng thái mà không phải chờ
  let install = "", pairing = false;
  const meta = () => ({ ...device(), ...(install ? { install } : {}) });
  const links = Object.fromEntries(SLOTS.map((slot) => [slot, createLink({
    slot, control, meta, fetch: f, WebSocket, onState, revoked: texts.revoked, holding: () => pairing, onSurface,
    store: {
      get: async () => (cfg[slot] = (await kv.get([keyOf(slot)]))[keyOf(slot)] ?? {}),
      set: async (v) => { cfg[slot] = v; await kv.set({ [keyOf(slot)]: v }); },
      remove: async () => { cfg[slot] = {}; await kv.remove([keyOf(slot)]); },
    },
  })]));

  // Khóa từ bản tiện ích trước luôn vào mục Web, nhưng mã có thể đã lấy từ Desktop: theo lời máy chủ mà chuyển sang
  // đúng mục, để cửa sổ tiện ích và Cài đặt nói cùng một chuyện. Mục kia đã có kết nối thì để nguyên.
  async function onSurface(surface, c) {
    if (!isSlot(surface)) return false;
    const from = SLOTS.find((s) => s !== surface), there = cfg[surface].token;
    // Cùng một khóa ở cả hai mục: lần chuyển trước bị tắt giữa chừng, chỉ còn việc xóa bản cũ.
    if (there && there !== c.token) return false;
    if (!there) await links[surface].adopt(c);
    await links[from].forget("");
    return true;
  }
  // Báo máy chủ gỡ dòng của khóa này. Không báo được (mất mạng, máy chủ bản cũ chưa có đường dẫn, khóa đã bị gỡ sẵn)
  // thì khóa trong máy vẫn bị xóa; dòng còn lại gỡ được trong Cài đặt của Synchro.
  async function drop(c) {
    if (!c?.token || !c.server) return;
    await post(f, c.server, "/api/browser/ext/unpair", {}, c.token, 5000)
      .catch((e) => console.debug("Synchro: chưa báo được máy chủ gỡ trình duyệt:", e?.status ?? "", e?.message));
  }

  return {
    async start() {
      install = (await kv.get(["install"])).install ?? "";
      await Promise.all(SLOTS.map(async (s) => { cfg[s] = (await kv.get([keyOf(s)]))[keyOf(s)] ?? {}; }));
      for (const s of SLOTS) links[s].connect();
    },
    /**
     * Đổi mã lấy khóa rồi mở kết nối. Mục do máy chủ nói (mã lấy ở đâu thì thuộc nơi đó); máy chủ cũ không nói thì theo
     * hint: mục người dùng vừa gõ mã. Mã sai thì ném lỗi và không mục nào bị đụng tới.
     */
    async pair(server, code, hint) {
      if (pairing) throw new Error(texts.busy || "busy");
      const s = normServer(server);
      if (!s) throw new Error("server");
      pairing = true;
      try {
        const j = await post(f, s, "/api/browser/ext/pair", { code, ...meta() });
        const slot = isSlot(j.surface) ? j.surface
          : isSlot(hint) ? hint : SLOTS.find((x) => !cfg[x].token) ?? "web";
        const old = cfg[slot];
        await links[slot].adopt({ server: s, token: j.token, device: j.device, user: j.user });
        // Khóa cũ của mục này không còn ai dùng (có thể của tài khoản hay máy chủ khác).
        if (old.token && old.token !== j.token) drop(old);
        return { slot, user: j.user, device: j.device };
      } finally { pairing = false; }
    },
    async forget(slot) {
      if (!isSlot(slot)) return;
      const old = cfg[slot];
      await links[slot].forget("");
      await drop(old);
    },
    /** Nối lại các mục đã ghép nối mà đang mất kết nối. */
    reconnect(slot) {
      for (const s of slot ? [slot] : SLOTS) if (cfg[s].token && !links[s].online()) links[s].connect();
    },
    close(slot) { for (const s of slot ? [slot] : SLOTS) links[s].drop(); },
    /** Gửi tin của một làn về kết nối đã giao việc cho nó; không rõ (Autopilot chưa làm gì) thì kết nối nào đang mở. */
    send(m, slot) { links[slot || SLOTS.find((s) => links[s].online()) || "web"]?.send(m); },
    broadcast(m) { for (const s of SLOTS) links[s].send(m); },
    state: () => Object.fromEntries(SLOTS.map((s) => [s, {
      ...links[s].state(), paired: !!cfg[s].token, server: cfg[s].server ?? "", user: cfg[s].user ?? null,
      device: cfg[s].device ?? null,
    }])),
    /** Tài khoản đang dùng một mục: hai mục có thể ghép với hai tài khoản, việc của mỗi người phải tách riêng. */
    account: (s) => (cfg[s]?.token ? `${cfg[s].server}|${cfg[s].user?.email ?? cfg[s].user?.name ?? ""}` : ""),
    anyOnline: () => SLOTS.some((s) => links[s].online()),
    allOnline: () => SLOTS.every((s) => !cfg[s].token || links[s].online()),
    origins: () => SLOTS.map((s) => cfg[s].server).filter(Boolean),
  };
}
