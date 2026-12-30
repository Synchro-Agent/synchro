// Bản giả của API preload của Synchro Desktop (shared/desktop/webapi.ts) cho bài thử giao diện trong Chrome: chạy như
// preload (Page.addScriptToEvaluateOnNewDocument), đặt html[data-desktop] như app, ghi lời gọi vào window.__deskCalls.
// shell: phần cửa sổ của trạng thái (khung nào có, khung nào mở, toàn màn hình); togglePanel đổi khung đang mở và báo
// cho trang như tiến trình chính. Không có Node, không có quyền gì: chỉ là dữ liệu cho phần vẽ của trang.

// Thư mục: window.__deskFs giả quyền thư mục theo đoạn chat (folders) và tệp trong từng thư mục (files[id]: bản quét);
// bài thử thêm, sửa, xóa tệp bằng cách đổi files, và đặt window.__deskPick (FolderChip) cho lần "chọn thư mục" kế tiếp.
// Phiên Levitate: window.__deskCode[chat] là trạng thái git (DeskCode), window.__deskTree(chat, op) trả kết quả của
// việc tách / nhập / bỏ bản riêng; window.__deskCodeEmit(chat) báo cho trang.
// Khung nằm trong trang (shell.slot: true): window.__deskSlot là chỗ trang vừa chỉ cho app (null: đã cất),
// window.__deskSlotOpen(panel) là app xin trang mở một khung.
// window.__deskCompose({ text, send, chat }) đưa nội dung vào ô soạn tin như nhập nhanh, menu gốc và khung Xcode.

/**
 * Mã chạy trước mọi script của trang. o.shell: DeskShell ban đầu (bỏ qua: trang không thấy phần cửa sổ). o.device: id
 * máy (mặc định dk_1); o.turn: lượt chat gửi kèm { device } như máy đã kết nối (mặc định không). o.machine: mức quyền
 * máy giữ cho Levitate, { granted } (bỏ qua: app bản cũ không có thẻ Toàn quyền); window.__deskCard(true / false) là câu
 * trả lời của người dùng trên thẻ cho lần xin kế tiếp. o.plugins: máy chủ MCP trên máy.
 */
export function deskFake(o = {}) {
  const init = { pending: o.pending ?? 0, shell: o.shell ?? null, device: o.device ?? "dk_1", turn: !!o.turn,
    machine: o.machine ?? null, plugins: o.plugins ?? [] };
  return `(() => {
  const init = ${JSON.stringify(init)};
  const calls = []; window.__deskCalls = calls;
  let settings = { ask: false, remote: false, rules: 0, tampered: false, openAtLogin: false, hideDock: false,
    hotkeys: { quick: "Alt+Space", pause: "Alt+Command+P", quickOk: true, pauseOk: true } };
  const subs = new Set();
  const compose = new Set();
  window.__deskCompose = (c) => { for (const f of compose) f({ files: [], folder: null, ...c }); };
  let status = { phase: "online", device: { id: init.device, name: "MacBook Air" },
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
  const fsx = { folders: {}, files: {} };
  try {
    // Quyền thư mục của app còn qua lần tải lại trang (app giữ trong grants.json): bản giả giữ trong sessionStorage.
    Object.assign(fsx, JSON.parse(sessionStorage.getItem("__deskFs") || "{}"));
  } catch (e) {
    console.warn("deskfake: bỏ trạng thái thư mục cũ", e);
  }
  window.__deskFs = fsx;
  const fsave = () => sessionStorage.setItem("__deskFs", JSON.stringify(fsx));
  const fsubs = new Set();
  const femit = (chat) => { fsave(); for (const f of fsubs) f(chat, fsx.folders[chat] || []); };
  window.__deskEmit = femit;
  window.__deskCode = {};
  const csubs = new Set();
  const codeOf = (chat) => ({ folder: (fsx.folders[chat] || [])[0] ?? null, git: false, branch: "", files: 0, add: 0,
    del: 0, ...window.__deskCode[chat] });
  window.__deskCodeEmit = (chat) => { for (const f of csubs) f(chat, codeOf(chat)); };
  const slotSubs = new Set();
  window.__deskSlot = null;
  window.__deskSlotOpen = (p) => { for (const f of slotSubs) f(p); };
  window.synchroDesktop = {
    api: 1, version: "0.1.0", platform: "darwin",
    status: rec("status", () => status),
    onStatus: (f) => { subs.add(f); return () => subs.delete(f); },
    setView: rec("setView", undefined), pickFiles: rec("pickFiles", []),
    addFolder: rec("addFolder", (chat) => {
      const c = window.__deskPick;
      if (!c) return null;
      window.__deskPick = null;
      const l = (fsx.folders[chat] = fsx.folders[chat] || []);
      if (!l.some((x) => x.id === c.id)) l.push(c);
      fsx.files[c.id] = fsx.files[c.id] || [];
      femit(chat);
      return c;
    }),
    folders: rec("folders", (chat) => (fsx.folders[chat] || []).slice()),
    removeFolder: rec("removeFolder", (chat, id) => {
      fsx.folders[chat] = (fsx.folders[chat] || []).filter((x) => x.id !== id);
      femit(chat);
    }),
    rebindChat: rec("rebind", (from, to) => {
      if (!fsx.folders[from]) return;
      fsx.folders[to] = fsx.folders[from];
      delete fsx.folders[from];
      femit(to);
    }),
    onFolders: (f) => { fsubs.add(f); return () => fsubs.delete(f); },
    // Như máy thật: tệp .env không vào bản quét khi người dùng chưa cho thấy tệp bí mật.
    scanFolders: rec("scanFolders", (chat) => (fsx.folders[chat] || []).map((c) => ({ ...c, at: Date.now(),
      entries: (fsx.files[c.id] || []).filter((e) => c.secrets || !e.p.split("/").pop().startsWith(".env")),
      truncated: false, skipped: 0 }))),
    revealFolder: rec("revealFolder", undefined),
    setFolderSecrets: rec("setFolderSecrets", (chat, id, on) => {
      const c = (fsx.folders[chat] || []).find((x) => x.id === id);
      if (!c) return false;
      c.secrets = on || undefined;
      femit(chat);
      return true;
    }),
    code: {
      status: rec("code.status", (chat) => codeOf(chat)),
      onChange: (f) => { csubs.add(f); return () => csubs.delete(f); },
      tree: rec("code.tree", (chat, op) => window.__deskTree?.(chat, op) ?? { done: false }),
    },
    plugins: rec("plugins", init.plugins), setPlugin: rec("setPlugin", undefined), capture: rec("capture", null),
    openPanel: (id) => { calls.push(["openPanel", [id]]); },
    togglePanel: (id) => {
      calls.push(["togglePanel", [id]]);
      if (!status.shell || !status.shell.panels.includes(id)) return;
      window.__deskSet({ shell: { panel: status.shell.panel === id ? null : id } });
    },
    showApprovals: () => { calls.push(["showApprovals", []]); }, pause: rec("pause", undefined),
    askResume: rec("askResume", false), onCompose: (cb) => { compose.add(cb); return () => compose.delete(cb); },
    turn: rec("turn", () => (init.turn ? { device: init.device } : null)), signIn: rec("signIn", undefined),
    openPrivacy: (k) => calls.push(["openPrivacy", [k]]),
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
  if (init.shell?.slot) window.synchroDesktop.slot = {
    set: (s) => { calls.push(["slot", [s]]); window.__deskSlot = s; },
    onOpen: (cb) => { slotSubs.add(cb); return () => slotSubs.delete(cb); },
  };
  if (init.machine) {
    let granted = init.machine.granted ?? null, reply = true;
    const lowered = new Set(), msubs = new Set();
    const of = (chat) => ({ full: granted === true && !lowered.has(chat), granted, mode: init.machine.mode ?? "auto" });
    const said = (v) => { for (const f of msubs) f(); return v; };
    window.__deskCard = (yes) => { reply = yes; };
    window.synchroDesktop.machine = {
      state: rec("machine.state", of), onChange: (f) => { msubs.add(f); return () => msubs.delete(f); },
      lower: rec("machine.lower", (chat) => { lowered.add(chat); return said(of(chat)); }),
      askFull: rec("machine.askFull", (chat) => {
        if (reply) { granted = true; lowered.delete(chat); }
        return said(of(chat).full);
      }),
      turnOff: rec("machine.turnOff", () => { granted = false; return said(of(null)); }),
    };
  }
  mark();
})();`;
}
