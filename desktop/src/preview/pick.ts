// Chỉ vào phần tử trên trang đang xem để chỉnh. Bộ chỉ phần tử chạy ở thế giới JavaScript riêng của app trong trang đó:
// mã của trang không thấy và không giả được tin của nó. Không có preload; app hỏi lấy tin (một lời hứa treo tới khi có
// tin), nên trang cũng không có đường nào gọi ngược vào app.
import { deckRuntime } from "../../../shared/artdoc";
import { type FromPage, parseMsg } from "../../../shared/visualedit/protocol";
import { pagePicker } from "../../../shared/visualedit/picker.mjs";
import { STYLE_PROPS } from "../../../shared/visualedit/types";
import type { Page } from "./pages";
import { SITE } from "./scheme";

const BOOT = `(() => {
  const q = []; let wake = null;
  const post = (m) => { if (q.length < 200) q.push(m); wake?.(); };
  globalThis.__sx ??= { run: (${String(pagePicker)})(post,
    ${JSON.stringify({ props: STYLE_PROPS })}), next: async () => {
    if (!q.length) await new Promise((y) => { wake = y; });
    wake = null; return q.splice(0);
  }, deck() {
    const tell = () => { const s = [...document.querySelectorAll("[data-sx-slide]")];
      post({ t: "slides", n: s.length, wide: Math.max(...s.map((e) => e.scrollWidth), 0) > innerWidth + 1
        ? document.documentElement.scrollWidth : 0,
        cur: Math.max(0, s.findIndex((e) => e.hasAttribute("data-sx-on"))) }); };
    new MutationObserver(tell).observe(document.body, { subtree: true, attributeFilter: ["data-sx-on"] });
    tell();
  } };
  const meta = (n) => document.querySelector("meta[name=" + n + "]");
  return { rev: String(meta("sx-rev")?.content ?? "").slice(0, 60), deck: !!meta("sx-deck") };
})()`;
// Bộ slide hiện từng trang như lúc trình chiếu. Chạy sau bộ chỉ phần tử, để lúc chỉnh thì cú bấm và phím tới nó trước.
const DECK = /<script>([\s\S]*)<\/script>/.exec(deckRuntime(null))?.[1] ?? "";
export type FromPick = FromPage | { t: "ready"; rev: string };

export class Picking {
  on = false;
  slides = { n: 0, cur: 0 };
  // Lần dựng trang đang nghe; trang mới thì lần nghe cũ tự dừng.
  private gen = 0;
  private url = "";
  constructor(private page: Page, private say: (m: FromPick) => void, private changed: () => void) {
    page.wc.on("dom-ready", () => { if (this.on || this.site()) void this.put(); });
  }
  private site() { return this.page.url().startsWith(`${SITE}:`); }
  async start() {
    this.on = true;
    await this.put();
  }
  async stop() {
    this.on = false;
    await this.page.code("globalThis.__sx?.run({ t: \"on\", on: false }); 0");
  }
  private async put() {
    const my = ++this.gen, url = this.page.url(), was = url === this.url ? this.slides.cur : 0;
    if (url !== this.url) this.page.widen(0);
    this.url = url;
    this.slides = { n: 0, cur: 0 };
    try {
      const got = await this.page.code(BOOT) as { rev: string; deck: boolean };
      if (my !== this.gen) return;
      if (got.deck) {
        // Đã chạy rồi (bật chỉnh trên trang đang mở) thì chỉ hỏi lại đang ở trang nào.
        await this.page.wc.executeJavaScript(`if(!window.__sxGo){${DECK}}__sxGo(${was});0`);
        await this.page.code("__sx.deck()");
      }
      if (this.on) {
        await this.send({ t: "on", on: true });
        this.say({ t: "ready", rev: got.rev });
      }
      while (my === this.gen) {
        const list = await this.page.code("__sx.next()");
        if (my === this.gen) for (const raw of Array.isArray(list) ? list : []) this.hear(raw);
      }
    } catch (e) {
      // Trang chuyển đi giữa chừng: lần dựng sau tự gắn lại.
      if (my === this.gen) console.warn("[preview] bộ chỉ phần tử:", (e as Error).message);
    }
  }
  private hear(raw: unknown) {
    const o = raw as { t?: unknown; n?: unknown; cur?: unknown; wide?: unknown } | null;
    if (o?.t === "slides") {
      this.slides = { n: Math.min(500, Number(o.n) || 0), cur: Number(o.cur) || 0 };
      const w = Number(o.wide) || 0;
      if (w > 0 && w < 8000 && this.slides.n > 1) this.page.widen(Math.round(w));
      return this.changed();
    }
    const m = this.on && parseMsg(raw);
    if (m) this.say(m);
  }
  async slide(to: number) {
    if (this.slides.n) await this.page.wc.executeJavaScript(`window.__sxGo?.(${Math.max(0, Math.round(to))});0`);
  }
  async send(m: Record<string, unknown>) {
    if (this.on) await this.page.code(`globalThis.__sx?.run(${JSON.stringify(m)}); 0`);
  }
  /** Ảnh của phần tử đang chọn, null khi không chụp được. */
  async shot(): Promise<Buffer | null> {
    const r = await this.page.code(`(() => { const e = globalThis.__sx?.run({ t: "shot" });
      if (!(e instanceof Element)) return null;
      const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`) as number[] | null;
    return r?.every(Number.isFinite) ? this.page.part(r) : null;
  }
}
