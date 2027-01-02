// Trang đang xem trước của từng đoạn chat: một WebContentsView riêng, không preload, phân vùng riêng (không chung
// cookie với trang Synchro), không quyền gì của máy. Người dùng bấm thẳng vào trang; model bấm bằng sự kiện gửi vào
// đúng trang này nên con trỏ của người dùng không bị động tới.
import { session, WebContentsView, type Rectangle, type Session, type WebContents } from "electron";
import * as inpage from "./inpage";
import { type FromPick, Picking } from "./pick";
import { SITE } from "./scheme";
import type { Sites } from "./site";
import { isLocal, webUrl } from "./url";

export const SIZES = { fit: 0, phone: 390, tablet: 768, laptop: 1024, desktop: 1280, wide: 1440 } as const;
export type PageSize = keyof typeof SIZES;
export type PageLook = "auto" | "light" | "dark";
export const isSite = (url: string) => url.startsWith(`${SITE}://`);
export type PageLog = { level: "error" | "warning" | "info"; text: string; at: string };
export type Shot = { data: string; w: number; h: number };

const PARTITION = "persist:preview";
// Khung đang đóng thì trang vẫn cần một cỡ để vẽ: như cửa sổ trình duyệt thường.
const AWAY: Rectangle = { x: 0, y: 0, width: 1280, height: 800 };
const MAX_PAGES = 4;
const LOGS = 200;
const USER_MS = 5000;
const WORLD = 1007;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const owners = new WeakMap<WebContents, Page>();
let ses: Session | null = null;
function guarded(sites: Sites): Session {
  if (ses) return ses;
  const s = session.fromPartition(PARTITION);
  // Trang của dự án không được dùng máy ảnh, micro, vị trí, thông báo… qua app; nút sao chép của trang vẫn chạy.
  const ok = (p: string) => p === "clipboard-sanitized-write";
  s.setPermissionRequestHandler((_wc, p, cb) => cb(ok(p)));
  s.setPermissionCheckHandler((_wc, p) => ok(p));
  s.setDisplayMediaRequestHandler((_r, cb) => cb({}));
  s.on("will-download", (e, item, wc) => {
    e.preventDefault();
    owners.get(wc)?.blocked(`Đã chặn trang tải tệp ${item.getFilename()} về máy.`);
  });
  // Trang nhận diện trình duyệt theo tên: để nguyên tên app thì nhiều trang báo "trình duyệt không hỗ trợ".
  s.setUserAgent(s.getUserAgent().replace(/ (?:Synchro|synchro-desktop|Electron)\/\S+/gi, ""));
  s.protocol.handle(SITE, (req) => sites.serve(req.url));
  return (ses = s);
}

export class Page {
  readonly view: WebContentsView;
  readonly logs: PageLog[] = [];
  size: PageSize = "fit";
  /** Bề rộng người dùng tự gõ, 0 khi dùng một cỡ có sẵn. */
  own = 0;
  /** Bộ slide đặt cỡ cố định rộng hơn khung: bề rộng của nó, để thu nhỏ cho thấy trọn trang. 0: trang tự co được. */
  private wide = 0;
  look: PageLook = "auto";
  readonly picking: Picking;
  /** Lý do trang không mở được, hay việc vừa bị chặn. */
  error = "";
  /** Trang hỏng hẳn (không tải được, đã dừng): khung hiện lời giải thích thay cho trang trống. */
  dead = false;
  used = Date.now();
  private rect: Rectangle | null = null;
  // Lần cuối chính người dùng bấm hay gõ trong trang; sự kiện do model gửi không tính.
  private userAt = 0;
  private fake = false;

  constructor(readonly chat: string, sites: Sites, private changed: () => void, private lay: () => void,
    said: (m: FromPick) => void, private escape: () => void) {
    this.view = new WebContentsView({ webPreferences: { session: guarded(sites), sandbox: true, contextIsolation: true,
      nodeIntegration: false, webSecurity: true, disableDialogs: true, backgroundThrottling: false,
      spellcheck: false } });
    this.view.setBounds(AWAY);
    owners.set(this.view.webContents, this);
    this.wire(this.view.webContents);
    this.picking = new Picking(this, said, changed);
  }
  blocked(why: string) {
    this.error = why;
    this.changed();
  }

  get wc() {
    return this.view.webContents;
  }
  url() {
    return this.wc.getURL();
  }
  local() {
    const u = webUrl(this.url());
    return isSite(this.url()) || (!!u && isLocal(u));
  }

  private wire(wc: WebContents) {
    const steer = (e: { preventDefault(): void; url: string }) => {
      // Trang tĩnh chỉ đi tiếp trong đúng thư mục của nó.
      if (isSite(e.url) && isSite(this.url()) && new URL(e.url).host === new URL(this.url()).host) return;
      const to = webUrl(e.url);
      // Trang trên máy tự nhảy ra ngoài (hay do model bấm): chặn. Người dùng vừa bấm thì đi bình thường.
      const free = to && (isLocal(to) || !this.local() || Date.now() - this.userAt < USER_MS);
      if (free) return;
      e.preventDefault();
      this.blocked(to ? `Đã chặn trang tự chuyển sang ${to.host}.` : "Trang muốn mở một liên kết không phải web.");
    };
    wc.on("will-navigate", steer);
    wc.on("will-redirect", (e) => { if (e.isMainFrame) steer(e); });
    wc.setWindowOpenHandler(({ url }) => {
      const ev = { url, stop: false, preventDefault() { this.stop = true; } };
      steer(ev);
      if (!ev.stop) void this.load(url);
      return { action: "deny" };
    });
    wc.on("will-attach-webview", (e) => e.preventDefault());
    wc.on("will-prevent-unload", (e) => e.preventDefault());
    // Chứng chỉ tự ký của máy chủ dev trên chính máy này là chuyện thường.
    wc.on("certificate-error", (e, url, _err, _cert, cb) => {
      const u = webUrl(url);
      if (!u || !isLocal(u)) return;
      e.preventDefault();
      cb(true);
    });
    wc.on("input-event", (_e, i) => {
      if (!this.fake && (i.type === "mouseDown" || i.type === "rawKeyDown" || i.type === "keyDown"))
        this.userAt = Date.now();
    });
    wc.on("before-input-event", (_e, i) => { if (i.type === "keyDown" && i.key === "Escape") this.escape(); });
    wc.on("did-start-navigation", (d) => {
      if (!d.isMainFrame || d.isSameDocument) return;
      this.error = "";
      this.dead = false;
    });
    wc.on("did-fail-load", (_e, code, desc, _url, main) => {
      // -3: chính app hay trang hủy lần tải.
      if (!main || code === -3) return;
      this.dead = true;
      this.logs.length = 0;
      this.blocked(code === -102 ? "Chưa có máy chủ nào chạy ở địa chỉ này." : `Không mở được trang: ${desc}`);
    });
    wc.on("render-process-gone", (_e, d) => {
      this.dead = true;
      this.blocked(`Trang vừa dừng (${d.reason}). Tải lại để mở tiếp.`);
    });
    wc.on("console-message", (e) => {
      const level = e.level === "error" || e.level === "warning" ? e.level : "info";
      const at = e.sourceId ? `${e.sourceId.replace(/^[\w-]+:\/\/[^/]+/, "")}:${e.lineNumber}` : "";
      this.logs.push({ level, text: e.message.slice(0, 2000), at });
      if (this.logs.length > LOGS) this.logs.shift();
      if (level === "error") this.changed();
    });
    wc.on("did-navigate", () => {
      // Chỉ bỏ nhật ký khi trang mới thật sự thay trang cũ: lần tải bị chặn (tệp tải về) thì trang cũ vẫn đó.
      this.logs.length = 0;
      this.fit();
    });
    for (const ev of ["did-start-loading", "did-stop-loading", "did-navigate", "did-navigate-in-page",
      "page-title-updated"] as const) wc.on(ev as "did-navigate", () => this.changed());
  }

  /** Tải trang. Lỗi tải hiện ở error, không ném: khung và model đều đọc cùng một chỗ. */
  async load(url: string, by: "user" | "model" = "user") {
    this.userAt = by === "user" ? Date.now() : 0;
    this.error = "";
    this.used = Date.now();
    await this.wc.loadURL(url).catch((e: Error) => console.warn("[preview]", e.message));
  }

  private waiting = false;
  /** Tệp của trang vừa đổi: dựng lại. Đang mở trang khác thì đợi xong, vì dựng lại lúc này sẽ hủy việc mở trang đó. */
  fresh(mine: () => boolean) {
    if (!this.wc.isLoadingMainFrame()) return void (mine() && this.wc.reloadIgnoringCache());
    if (this.waiting) return;
    this.waiting = true;
    this.wc.once("did-stop-loading", () => {
      this.waiting = false;
      if (mine()) this.wc.reloadIgnoringCache();
    });
  }

  // ---- Cỡ màn hình
  place(r: Rectangle | null) {
    this.rect = r;
    this.fit();
  }
  /** Lấy cỡ của trang khác. */
  like(p: Page) {
    this.rect = p.rect;
    this.resize(p.size, p.own);
    // Trang này không nằm trong khung nào nên không ai đặt cỡ view thay nó.
    this.view.setBounds({ ...this.spot(), x: 0, y: 0 });
  }
  /** Bề rộng trang thấy, và tỉ lệ thu nhỏ để vừa chỗ trống của khung. */
  private frame() {
    const box = this.rect ?? AWAY;
    const want = this.own || SIZES[this.size] || this.wide;
    if (!want) return { box, w: box.width, h: box.height, scale: 1 };
    const scale = Math.min(1, box.width / want);
    const width = Math.round(want * scale);
    const view = { ...box, x: box.x + Math.round((box.width - width) / 2), width };
    return { box: view, w: want, h: Math.round(box.height / scale), scale };
  }
  /** Chỗ của view trong khung: trang có bề rộng cố định thì nằm giữa. */
  spot() {
    return this.frame().box;
  }
  resize(size: PageSize, own = 0) {
    this.size = size;
    this.own = own;
    this.fit();
    this.lay();
    this.changed();
  }
  widen(w: number) {
    if (w === this.wide) return;
    this.wide = w;
    this.fit();
    this.lay();
  }
  private fit() {
    if (this.wc.isDestroyed()) return;
    const { w, h, scale } = this.frame();
    if (!this.rect) this.view.setBounds(AWAY);
    // Chưa tải trang nào thì chưa có tiến trình trang: đổi cỡ lúc này làm app dừng hẳn. did-navigate gọi lại.
    if (!this.url()) return;
    if (this.size === "fit" && !this.own && !this.wide) return this.wc.disableDeviceEmulation();
    this.wc.enableDeviceEmulation({ screenPosition: "desktop",
      screenSize: { width: w, height: h }, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0,
      viewSize: { width: w, height: h }, scale });
  }

  /** Xem trang ở nền sáng hay tối mà không đổi giao diện của máy; auto trả trang về theo máy. */
  async theme(look: PageLook) {
    const d = this.wc.debugger;
    if (!d.isAttached()) d.attach("1.3");
    await d.sendCommand("Emulation.setEmulatedMedia",
      { features: look === "auto" ? [] : [{ name: "prefers-color-scheme", value: look }] });
    if (look === "auto") d.detach();
    this.look = look;
    this.changed();
  }

  // ---- Việc của app trong trang (thế giới JavaScript riêng, mã của trang không thấy)
  code(code: string): Promise<unknown> {
    return this.wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);
  }
  /** Ảnh một phần của trang; r tính theo điểm CSS của trang. Không chụp được thì null. */
  async part([x, y, w, h]: number[]): Promise<Buffer | null> {
    const f = this.frame(), pad = 12, k = f.scale;
    const [l, t] = [Math.max(0, x - pad), Math.max(0, y - pad)];
    const [r, b] = [Math.min(f.w, x + w + pad), Math.min(f.h, y + h + pad)];
    if (r - l < 4 || b - t < 4) return null;
    const img = await Promise.race([this.wc.capturePage({ x: Math.round(l * k), y: Math.round(t * k),
      width: Math.round((r - l) * k), height: Math.round((b - t) * k) }), wait(2500).then(() => null)]);
    return img && !img.isEmpty() ? img.toJPEG(88) : null;
  }

  // ---- Việc của model
  js<T>(f: (...a: never[]) => T, ...args: unknown[]): Promise<T> {
    return this.wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: `(${f})(...${JSON.stringify(args)})` }]);
  }
  /** Ảnh trang đúng cỡ điểm CSS: tọa độ trong ảnh là tọa độ để bấm. */
  async shot(quality = 80): Promise<Shot> {
    const { w, h } = this.frame();
    // Trang vừa tạo chưa vẽ khung hình nào thì chưa chụp được: chờ rồi thử lại.
    // Cửa sổ thu nhỏ hay màn hình tắt thì lần chụp có thể không bao giờ trả lời: mỗi lần chỉ chờ một lát.
    let why = "";
    for (let i = 0; i < 6; i++) {
      const img = await Promise.race([this.wc.capturePage(), wait(2500).then(() => null)])
        .catch((e: Error) => { why = e.message; return null; });
      if (img && !img.isEmpty())
        return { data: img.resize({ width: w, height: h }).toJPEG(quality).toString("base64"), w, h };
      await wait(300);
    }
    console.warn("[preview] không chụp được trang:", why || "hết giờ chờ");
    throw new Error("Trang chưa vẽ xong nên chưa chụp được. Thử lại sau vài giây.");
  }
  private async send(f: () => void) {
    this.userAt = 0;
    this.used = Date.now();
    this.fake = true;
    try {
      f();
    } finally {
      // input-event tới sau khi gửi một nhịp.
      await wait(60);
      this.fake = false;
    }
  }
  async click(x: number, y: number, count = 1) {
    const { w, h, scale } = this.frame();
    if (x < 0 || y < 0 || x > w || y > h) throw new Error(`Điểm (${x}, ${y}) nằm ngoài trang ${w}×${h}.`);
    const at = { x: Math.round(x * scale), y: Math.round(y * scale) };
    await this.send(() => {
      this.wc.sendInputEvent({ type: "mouseMove", ...at });
      for (let n = 1; n <= count; n++)
        for (const type of ["mouseDown", "mouseUp"] as const)
          this.wc.sendInputEvent({ type, ...at, button: "left", clickCount: n });
    });
  }
  async type(text: string, o: { clear?: boolean; key?: string } = {}) {
    if (o.clear) this.wc.selectAll();
    this.userAt = 0;
    if (text) await this.wc.insertText(text);
    else if (o.clear) this.wc.delete();
    const key = o.key;
    if (!key) return;
    await this.send(() => {
      this.wc.sendInputEvent({ type: "keyDown", keyCode: key });
      if (key === "Enter") this.wc.sendInputEvent({ type: "char", keyCode: "\r" });
      this.wc.sendInputEvent({ type: "keyUp", keyCode: key });
    });
  }
  /** Chờ trang phản ứng xong: vẽ lại, hay tải trang mới (tối đa 15 giây). */
  async settle(signal?: AbortSignal, ms = 500) {
    await wait(ms);
    for (let i = 0; i < 75 && this.wc.isLoadingMainFrame() && !signal?.aborted; i++) await wait(200);
  }
  outline(want: string | null = null) {
    return this.js(inpage.outline, want);
  }
}

export class Pages {
  private map = new Map<string, Page>();
  constructor(private d: { changed(chat: string): void; lay(): void; add(p: Page): void;
    drop(p: Page): void; said(p: Page, m: FromPick): void;
    escape(chat: string): void; sites: Sites }) {}

  get(chat: string) {
    return this.map.get(chat);
  }
  open(chat: string): Page {
    const old = this.map.get(chat);
    if (old && !old.wc.isDestroyed()) return old;
    // Mỗi trang là một tiến trình: đóng trang lâu không dùng nhất khi quá nhiều đoạn chat cùng mở.
    if (this.map.size >= MAX_PAGES) {
      const [last] = [...this.map.values()].sort((a, b) => a.used - b.used);
      this.close(last.chat);
    }
    const p: Page = new Page(chat, this.d.sites, () => this.d.changed(chat), () => this.d.lay(),
      (m) => this.d.said(p, m), () => this.d.escape(chat));
    this.map.set(chat, p);
    this.d.add(p);
    return p;
  }
  /** Ảnh của một địa chỉ khác ở đúng cỡ và nền của trang like, để so hai bản. Trang tạm, xem xong bỏ. */
  async shoot(url: string, like: Page): Promise<Shot> {
    const p = new Page("", this.d.sites, () => undefined, () => undefined, () => undefined, () => undefined);
    // Đặt cỡ trước khi gắn vào cửa sổ: view đang ẩn thì đổi cỡ sau không tới được trang.
    p.like(like);
    this.d.add(p);
    try {
      await p.load(url, "model");
      if (like.look !== "auto") await p.theme(like.look);
      await p.settle(undefined, 600);
      return await p.shot(90);
    } finally {
      this.d.drop(p);
      if (!p.wc.isDestroyed()) p.wc.close();
    }
  }
  close(chat: string) {
    const p = this.map.get(chat);
    if (!p) return;
    this.map.delete(chat);
    this.d.drop(p);
    if (!p.wc.isDestroyed()) p.wc.close();
    this.d.changed(chat);
  }
  closeAll() {
    for (const c of [...this.map.keys()]) this.close(c);
  }
}
