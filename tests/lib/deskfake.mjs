// Bản giả của API preload của Synchro Desktop (shared/desktop/webapi.ts) cho bài thử giao diện trong Chrome: chạy như
// preload (Page.addScriptToEvaluateOnNewDocument), đặt html[data-desktop] như app, ghi lời gọi vào window.__deskCalls.
// shell: phần cửa sổ của trạng thái (khung nào có, khung nào mở, toàn màn hình); togglePanel đổi khung đang mở và báo
// cho trang như tiến trình chính. Không có Node, không có quyền gì: chỉ là dữ liệu cho phần vẽ của trang.

/** Mã chạy trước mọi script của trang. o.shell: DeskShell ban đầu (bỏ qua: trang không thấy phần cửa sổ). */
export function deskFake(o = {}) {
  const init = { pending: o.pending ?? 0, shell: o.shell ?? null };
  return `(() => {
  const init = ${JSON.stringify(init)};
  const calls = []; window.__deskCalls = calls;
  let settings = { ask: false, remote: false, rules: 0, tampered: false, openAtLogin: false, hideDock: false,
    hotkeys: { quick: "Alt+Space", pause: "Alt+Command+P", quickOk: true, pauseOk: true } };
  const subs = new Set();
  let status = { phase: "online", device: { id: "dk_1", name: "MacBook Air" },
    user: { id: "u", email: "admin@synchro.test" }, pending: init.pending, server: location.origin, issue: null };
  if (init.shell) status.shell = init.shell;
  // Như preload của app: lúc chạy có khi chưa có <html>, nên đánh dấu lại khi trang dựng xong.
  const mark = () => {
    const el = document.documentElement;
    if (!el) return;
    el.setAttribute("data-desktop", "1");
    el.toggleAttribute("data-fullscreen", !!status.shell?.fullscreen);
  };
  document.addEventListener("DOMContentLoaded", mark, { once: true });
  const emit = () => { mark(); for (const f of subs) f(status); };
  window.__deskSet = (patch) => { status = { ...status, ...patch, shell: { ...status.shell, ...(patch.shell || {}) } };
    emit(); };
  const rec = (n, v) => (...a) => {
    calls.push([n, a]);
    return Promise.resolve(typeof v === "function" ? v(...a) : v);
  };
  const off = () => () => {};
  window.synchroDesktop = {
    api: 1, version: "0.1.0", platform: "darwin",
    status: rec("status", () => status),
    onStatus: (f) => { subs.add(f); return () => subs.delete(f); },
    setView: () => {}, pickFiles: rec("pickFiles", []), addFolder: rec("addFolder", null),
    folders: rec("folders", []), removeFolder: rec("removeFolder", undefined), rebindChat: rec("rebind", undefined),
    onFolders: off, plugins: rec("plugins", []), setPlugin: rec("setPlugin", undefined), capture: rec("capture", null),
    openPanel: (id) => { calls.push(["openPanel", [id]]); },
    togglePanel: (id) => {
      calls.push(["togglePanel", [id]]);
      if (!status.shell || !status.shell.panels.includes(id)) return;
      window.__deskSet({ shell: { panel: status.shell.panel === id ? null : id } });
    },
    showApprovals: () => { calls.push(["showApprovals", []]); }, pause: rec("pause", undefined),
    askResume: rec("askResume", false), onCompose: off,
    turn: rec("turn", null), signIn: rec("signIn", undefined), openPrivacy: (k) => calls.push(["openPrivacy", [k]]),
    settings: rec("settings", () => settings),
    setSettings: rec("setSettings", (p) => (settings = { ...settings, ...p })),
    grants: rec("grants", [{ id: "g1", name: "Báo cáo quý 3", path: "/Users/demo/Báo cáo quý 3", mode: "rw",
      chat: "17", scope: "chat", at: 1 }]),
    activity: rec("activity", { days: ["2026-11-21"], day: "2026-11-21", broken: null, lines: [
      { ts: Date.now(), chat: "17", tool: "fs_write", cls: "fs-write", target: "tóm tắt.md", decision: "auto",
        ok: true, summary: "" }] }),
    exportActivity: rec("exportActivity", true),
    update: rec("update", { status: "none", version: null, current: "0.1.0", signed: false, error: null, at: 0,
      channel: "stable" }),
    checkUpdate: rec("checkUpdate", { status: "none", version: null, current: "0.1.0", signed: false, error: null,
      at: 0, channel: "stable" }),
    installUpdate: rec("installUpdate", undefined), onUpdate: off,
    mcp: { list: rec("mcp.list", []), onChange: off, importConfig: rec("mcp.import", null),
      pickBundle: rec("mcp.pickBundle", null), takeOffer: rec("mcp.takeOffer", null),
      pickPath: rec("mcp.pickPath", null),
      install: rec("mcp.install", null), cancel: rec("mcp.cancel", undefined), set: rec("mcp.set", undefined),
      remove: rec("mcp.remove", false), restart: rec("mcp.restart", undefined), setSecret: rec("mcp.secret", undefined),
      log: rec("mcp.log", "") },
  };
  mark();
})();`;
}
