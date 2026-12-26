// Khung của app nằm trong trang Levitate (desk:slot): chỗ trang xin được cắt gọn trong view web, trang web lồng trong
// khung đi theo khung, trang bản cũ vẫn dùng cột riêng, phiên khác hay trang khác thì từ chối. Cửa sổ thật
// (src/main/windows.ts) chạy trên electron giả chỉ ghi lại chỗ đặt.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import Module from "node:module";
import test from "node:test";
import { cleanPalette, computeLayout, SLOT_MIN, slotRect } from "../../src/main/layout";
import { slotAsk } from "../../src/main/webasks";

type R = { x: number; y: number; width: number; height: number };
class View {
  static n = 0;
  bounds: R = { x: 0, y: 0, width: 0, height: 0 };
  visible = true;
  url = "";
  sent: [string, unknown][] = [];
  webContents = Object.assign(new EventEmitter(), { id: ++View.n, loadURL: async (u: string) => { this.url = u; },
    getURL: () => this.url, send: (c: string, p: unknown) => { this.sent.push([c, p]); }, close: () => {},
    focus: () => {}, isDestroyed: () => false, setWindowOpenHandler: () => {}, session: {}, setZoomFactor: () => {},
    setVisualZoomLevelLimits: async () => {}, on: undefined as never });
  constructor() {
    const e = new EventEmitter();
    this.webContents.on = e.on.bind(e) as never;
    this.webContents.once = e.once.bind(e) as never;
    this.webContents.emit = e.emit.bind(e) as never;
  }
  setBounds(r: R) { this.bounds = r; }
  setVisible(v: boolean) { this.visible = v; }
  setBackgroundColor() {}
}
class Win extends EventEmitter {
  kids: View[] = [];
  contentView = { children: this.kids, addChildView: (v: View) => {
    const i = this.kids.indexOf(v);
    if (i >= 0) this.kids.splice(i, 1);
    this.kids.push(v);
  }, removeChildView: (v: View) => { this.kids.splice(this.kids.indexOf(v), 1); } };
  getContentSize() { return [1440, 900]; }
  isDestroyed() { return false; }
  isVisible() { return true; }
  isMinimized() { return false; }
  isFullScreen() { return false; }
  getNormalBounds() { return { x: 0, y: 0, width: 1440, height: 900 }; }
  setBackgroundColor() {}
  show() {} focus() {} hide() {}
}
const electron = { BaseWindow: Win, WebContentsView: View, nativeTheme: Object.assign(new EventEmitter(), {
  shouldUseDarkColors: false }), screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1440,
  height: 900 } }), getAllDisplays: () => [] }, session: { fromPartition: () => ({}) }, shell: {}, app: {
  getVersion: () => "0", isPackaged: false, getAppPath: () => "/" }, ipcMain: new EventEmitter() };
type Loader = { _load: (id: string, ...a: unknown[]) => unknown };
const load = (Module as unknown as Loader)._load;
(Module as unknown as Loader)._load = function (id, ...a) {
  return id === "electron" ? electron : load.call(this, id, ...a);
};

const PREF = { window: null, panelWidth: 420, panelWidths: {} };
async function open() {
  const { MainWindow } = await import("../../src/main/windows");
  const { PanelRegistry } = await import("../../src/main/panels");
  const asked: unknown[] = [];
  const reg = new PanelRegistry();
  for (const id of ["terminal", "files", "preview"] as const)
    reg.register({ id, title: id, icon: "x", url: `app://local/panels/${id}/index.html`, order: 1 } as never);
  const ipc = { register: () => {}, send: (v: string, c: string, p: unknown) => { asked.push([v, c, p]); } };
  const w = new MainWindow(ipc as never, { get: () => PREF, set: () => {} } as never, reg, "http://localhost:1",
    { onAway: () => {}, onLink: () => {} });
  const win = w.create() as unknown as Win;
  const view = (id: string) => win.kids.find((v) => v.url.includes(`/panels/${id}/`));
  return { w, win, view, asked };
}
const AT = { x: 880, y: 52, width: 560, height: 848 };

test("chỗ trang xin: làm tròn, cắt trong view web, nhỏ quá hay số hỏng thì cất", () => {
  const web = { x: 0, y: 0, width: 1440, height: 900 };
  assert.deepEqual(slotRect({ x: 880.4, y: 51.6, width: 560.2, height: 848 }, web), AT);
  assert.deepEqual(slotRect({ x: 1100, y: 700, width: 900, height: 900 }, web),
    { x: 1100, y: 700, width: 340, height: 200 });
  assert.deepEqual(slotRect({ x: -50, y: -50, width: 400, height: 400 }, web),
    { x: 0, y: 0, width: 350, height: 350 });
  assert.equal(slotRect({ x: 1300, y: 0, width: 500, height: 500 }, web), null);
  assert.equal(slotRect({ x: 0, y: 0, width: SLOT_MIN.width - 1, height: 500 }, web), null);
  for (const bad of [null, {}, { x: 0, y: 0, width: Infinity, height: 400 }, { x: "0", y: 0, width: 400, height: 400 },
    { x: NaN, y: 0, width: 400, height: 400 }]) assert.equal(slotRect(bad, web), null);
});
test("có khung trong trang: trang vẫn rộng hết cửa sổ, tấm duyệt đứng giữa phần bên trái khung", () => {
  const L = computeLayout({ width: 1440, height: 900, panel: { open: false, width: 420 },
    approval: { open: true, height: 200 }, slot: AT });
  assert.equal(L.web.width, 1440);
  assert.equal(L.dock, null);
  assert.ok(L.approval!.x + L.approval!.width <= AT.x);
});
test("chỉ phiên Levitate trên trang /code, chỉ khung app đang có", () => {
  const at = { chat: "code-17", path: "/code", panels: ["terminal", "files"] as never };
  const p = { panel: "terminal", ...AT };
  assert.equal(slotAsk(p, at)?.panel, "terminal");
  assert.equal(slotAsk(p, { ...at, chat: "17" }), null);
  assert.equal(slotAsk(p, { ...at, chat: null }), null);
  assert.equal(slotAsk(p, { ...at, path: "/" }), null);
  assert.equal(slotAsk(p, { ...at, path: "/codex" }), null);
  assert.equal(slotAsk({ ...p, panel: "preview" }, at), null);
  assert.equal(slotAsk({ ...p, panel: "../x" }, at), null);
  assert.equal(slotAsk("terminal", at), null);
});
test("bảng màu: đủ năm màu #rrggbb, không thì bỏ", () => {
  const ok = { bg: "#101010", card: "#191919", text: "#cccccc", border: "#222222", accent: "#007acc" };
  assert.deepEqual(cleanPalette({ ...ok, more: "x" }), ok);
  assert.equal(cleanPalette({ ...ok, bg: "url(http://a)" }), null);
  assert.equal(cleanPalette({ ...ok, text: "red;}" }), null);
  assert.equal(cleanPalette({ bg: "#101010" }), null);
  assert.equal(cleanPalette(null), null);
});
test("cửa sổ thật: khung vào đúng chỗ, trang lồng đi theo, cất khi trang bảo hay trang khác tải", async () => {
  const { w, win, view } = await open();
  w.setSlot({ panel: "preview", want: AT });
  assert.equal(view("preview"), undefined, "trang chưa báo nhận khung thì không đặt gì");
  w.setSlotPage(true);
  w.setSlot({ panel: "preview", want: AT });
  assert.deepEqual(view("preview")!.bounds, AT);
  assert.ok(view("preview")!.visible);
  assert.equal(w.panelOpen(), null);
  assert.equal(w.panelShown(), "preview");
  const page = new View();
  w.guest("preview", page as never, { x: 0, y: 40, width: 560, height: 800 });
  assert.deepEqual(page.bounds, { x: 880, y: 92, width: 560, height: 800 });
  assert.ok(win.kids.indexOf(page) > win.kids.indexOf(view("preview")!), "trang lồng nằm trên khung");
  w.setSlot({ panel: "preview", want: { ...AT, x: 700, width: 740 } });
  assert.equal(page.bounds.x, 700);
  w.setSlot({ panel: "terminal", want: AT });
  assert.ok(view("terminal")!.visible && !view("preview")!.visible && !page.visible);
  w.setSlot(null);
  assert.ok(!view("terminal")!.visible);
  w.setSlot({ panel: "terminal", want: AT });
  w.web!.webContents.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false, url: "http://x/" });
  assert.ok(!view("terminal")!.visible);
});
test("trang bản cũ: khung mở ở cột riêng; trang mới: app nhờ trang mở, trang không làm thì mở cột riêng", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { w, view, asked } = await open();
  assert.ok(w.showPanel("files"));
  assert.equal(w.panelOpen(), "files");
  assert.ok(w.web && (w.web as unknown as View).bounds.width < 1440);
  w.hidePanel();
  assert.ok(!view("files")!.visible);
  w.setSlotPage(true);
  asked.length = 0;
  assert.ok(w.showPanel("files", { path: "a.ts" }));
  assert.deepEqual(asked, [["web", "desk:onSlotOpen", "files"]]);
  assert.equal(w.panelOpen(), null);
  w.setSlot({ panel: "files", want: AT });
  assert.deepEqual(view("files")!.sent.at(-1), ["panel:arg", { path: "a.ts" }]);
  t.mock.timers.tick(2000);
  assert.equal(w.panelOpen(), null);
  w.showPanel("terminal");
  t.mock.timers.tick(2000);
  assert.equal(w.panelOpen(), "terminal");
});
