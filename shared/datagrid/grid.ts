// Lưới dữ liệu của khung "Dữ liệu": DOM thuần, dùng chung cho trang (ui/codespace/ship/data.tsx) và khung trong app máy
// Mac (desktop/ui/panels/data/). Chỉ những ô đang nhìn thấy nằm trong tài liệu, theo cả hàng lẫn cột, nên bảng trăm
// cột nghìn dòng vẫn cuộn nhẹ. Giá trị luôn là chữ (textContent), không bao giờ là HTML.
import { cellText, tsv } from "./csv";
import { secretColumn, type Cell, type Column, type DataFilter } from "./types";

export type T = (s: string, vars?: Record<string, string | number>) => string;
/** tag, thuộc tính, con. Hàm on… là sự kiện; chữ luôn thành nút chữ. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {},
  ...kids: (Node | string | null | false | undefined)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = String(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...kids.filter((x): x is Node | string => x !== null && x !== false && x !== undefined));
  return el;
}

export const ROW_H = 28;
const HEAD_H = 30, FILTER_H = 32, NUM_W = 48, EDGE = 12;
const MASK = "••••";
export type GridOpts = {
  t: T;
  /** Cuộn gần hết những dòng đã có. */
  more: () => void;
  sort: (col: string, dir: "asc" | "desc" | undefined) => void;
  filter: (f: DataFilter[]) => void;
  copy: (text: string, what: "cell" | "rows") => void;
  open: (row: number) => void;
};
type Pos = { r: number; c: number };
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const numeric = (type: string) => /int|real|floa|doub|num|dec|serial|money/i.test(type);

/** Đủ chỗ cho tên cột, nhãn khóa và kiểu dữ liệu của nó trên một dòng. */
const headWidth = (c: Column) =>
  Math.round(c.name.length * 7.4 + (c.type ? c.type.length * 6.4 + 6 : 0) + (c.pk || c.fk ? 24 : 0)) + 24;

export class Grid {
  readonly el: HTMLElement;
  private head = h("div", { class: "dg-head", role: "row" });
  private body = h("div", { class: "dg-body" });
  private cols: Column[] = [];
  private rows: Cell[][] = [];
  private w: number[] = [];
  private x: number[] = [];
  private live = new Map<number, HTMLElement>();
  private range = "";
  private at: Pos | null = null;
  private from: Pos | null = null;
  private shown = new Set<string>();
  private sorted: { col: string; dir: "asc" | "desc" } | null = null;
  private filters = new Map<string, DataFilter>();
  private filterOn = false;
  private raf = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private ro: ResizeObserver;
  private asked = -1;
  private sized = false;
  /** Tắt với kết quả của câu lệnh tự viết: thứ tự nằm trong chính câu lệnh. */
  sortable = true;

  constructor(private o: GridOpts) {
    this.el = h("div", { class: "dg-grid", role: "grid", tabindex: "0", "data-testid": "dg-grid",
      "aria-label": o.t("Dữ liệu của bảng"), "aria-multiselectable": "true",
      onscroll: () => this.soon(), onkeydown: (e: KeyboardEvent) => this.key(e),
      onpointerdown: (e: PointerEvent) => this.press(e), ondblclick: (e: MouseEvent) => {
        const p = this.posOf(e.target);
        if (p) o.open(p.r);
      } }, this.head, this.body);
    this.ro = new ResizeObserver(() => this.soon());
    this.ro.observe(this.el);
  }
  destroy() {
    this.ro.disconnect();
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
  }

  /** Bảng khác: bỏ hết trạng thái của bảng cũ. */
  reset(cols: Column[]) {
    this.sorted = null;
    this.filters.clear();
    this.filterOn = false;
    this.shown.clear();
    this.sized = false;
    this.columns(cols, []);
  }
  private columns(cols: Column[], sample: Cell[][]) {
    this.cols = cols;
    this.w = cols.map((c, i) => clamp(Math.max(headWidth(c), Math.round(Math.max(0, ...sample.slice(0, 60)
      .map((r) => cellText(r[i]).length)) * 8) + 20), 72, 280));
    this.place();
    this.drawHead();
  }
  /** Trang đầu của một lượt hỏi (sắp xếp, lọc, bảng mới). */
  set(cols: Column[], rows: Cell[][]) {
    const same = cols.length === this.cols.length && cols.every((c, i) => c.name === this.cols[i].name);
    this.rows = rows;
    this.at = this.from = null;
    this.asked = -1;
    // Đang gõ ở ô lọc: giữ nguyên đầu bảng để con trỏ không mất. Còn lại, độ rộng cột đo theo những dòng đầu tiên.
    if (!same || (!this.sized && !this.filterOn)) {
      this.columns(cols, rows);
      this.sized = rows.length > 0;
    }
    this.el.scrollTop = 0;
    this.redraw();
  }
  add(rows: Cell[][]) {
    this.rows.push(...rows);
    this.asked = -1;
    this.redraw();
  }
  /** Lượt hỏi thêm bị lỗi: cho cuộn lại để hỏi nữa. */
  retry() { this.asked = -1; }
  get count() { return this.rows.length; }
  row(i: number) { return this.rows[i]; }
  get columnsNow() { return this.cols; }
  get filtering() { return this.filterOn; }
  get filterCount() { return this.active().length; }
  toggleFilter(on = !this.filterOn) {
    this.filterOn = on;
    if (!on && this.active().length) {
      this.filters.clear();
      this.o.filter([]);
    }
    this.drawHead();
    this.redraw();
    if (on) this.head.querySelector<HTMLElement>(".dg-f input")?.focus();
  }
  private active() {
    return [...this.filters.values()].filter((f) => f.op === "empty" || f.value !== "");
  }

  private place() {
    let x = NUM_W;
    this.x = this.w.map((n) => { const at = x; x += n; return at; });
    this.x.push(x);
    this.head.style.width = this.body.style.width = `${x}px`;
    this.el.style.setProperty("--dg-w", `${x}px`);
  }
  private drawHead() {
    const { t } = this.o;
    this.el.setAttribute("aria-colcount", String(this.cols.length));
    this.head.style.height = `${HEAD_H + (this.filterOn ? FILTER_H : 0)}px`;
    this.head.replaceChildren(h("div", { class: "dg-corner" }), ...this.cols.map((c, i) => {
      const on = this.sorted?.col === c.name ? this.sorted.dir : null;
      const info = [c.type, c.pk && t("khóa chính ‹bảng›"), c.fk && t("trỏ tới {t}", { t: c.fk.table })].filter(Boolean)
        .join(" · ");
      const name = h("button", { class: "dg-name", type: "button", tabindex: this.sortable ? "0" : "-1",
        "data-col": c.name, title: info ? `${c.name}\n${info}` : c.name, onclick: () => this.sortBy(c.name) },
      h("span", { class: "dg-cn" }, c.name),
      c.pk || c.fk ? h("span", { class: "dg-k", "aria-hidden": "true" }, c.pk ? "PK" : "FK") : null,
      h("span", { class: "dg-ty" }, c.type), on ? h("span", { class: "dg-s", "aria-hidden": "true" },
        on === "asc" ? "↑" : "↓") : null);
      const grip = h("span", { class: "dg-grip", "aria-hidden": "true",
        onpointerdown: (e: PointerEvent) => this.resize(e, i), ondblclick: () => this.fit(i) });
      return h("div", { class: "dg-h", role: "columnheader", "aria-colindex": String(i + 1),
        "aria-sort": on === "asc" ? "ascending" : on ? "descending" : "none",
        style: `left:${this.x[i]}px;width:${this.w[i]}px`, "data-i": String(i) }, name, grip,
      this.filterOn ? this.filterBox(c) : null);
    }));
  }
  private filterBox(c: Column) {
    const { t } = this.o;
    const f = this.filters.get(c.name) ?? { col: c.name, op: numeric(c.type) ? "eq" as const : "has" as const,
      value: "" };
    this.filters.set(c.name, f);
    const send = (wait: number) => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.o.filter(this.active()), wait);
    };
    const input = h("input", { type: "text", spellcheck: "false", "aria-label": t("Lọc {c}", { c: c.name }),
      "data-filter": c.name, oninput: () => { f.value = input.value; send(350); },
      onkeydown: (e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.key === "Enter") send(0);
        if (e.key === "Escape") this.toggleFilter(false);
      } });
    input.value = f.value;
    const ops: [DataFilter["op"], string, string][] = [["has", "~", t("chứa ‹bảng›")], ["eq", "=", t("bằng ‹bảng›")],
      ["gt", ">", t("lớn hơn ‹bảng›")], ["lt", "<", t("nhỏ hơn ‹bảng›")], ["empty", "∅", t("trống ‹bảng›")]];
    const sel = h("select", { "aria-label": t("Cách lọc {c}", { c: c.name }), onchange: () => {
      f.op = sel.value as DataFilter["op"];
      paint();
      send(0);
    } }, ...ops.map(([k, , name]) => h("option", { value: k, ...(f.op === k ? { selected: true } : {}) }, name)));
    const mark = h("span", { class: "dg-op", "aria-hidden": "true" });
    const paint = () => {
      mark.textContent = ops.find(([k]) => k === f.op)![1];
      input.disabled = f.op === "empty";
      input.placeholder = f.op === "empty" ? t("trống ‹bảng›") : "";
    };
    paint();
    return h("div", { class: "dg-f" }, h("span", { class: "dg-sel" }, mark, sel), input);
  }
  private sortBy(col: string) {
    if (!this.sortable) return;
    const cur = this.sorted?.col === col ? this.sorted.dir : null;
    const dir = cur === null ? "asc" : cur === "asc" ? "desc" : undefined;
    this.sorted = dir ? { col, dir } : null;
    this.drawHead();
    this.head.querySelector<HTMLElement>(`.dg-name[data-col="${CSS.escape(col)}"]`)?.focus();
    this.o.sort(col, dir);
  }
  private resize(e: PointerEvent, i: number) {
    e.preventDefault();
    e.stopPropagation();
    const grip = e.currentTarget as HTMLElement, x0 = e.clientX, w0 = this.w[i];
    grip.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => this.width(i, w0 + ev.clientX - x0);
    grip.addEventListener("pointermove", move);
    grip.addEventListener("lostpointercapture", () => grip.removeEventListener("pointermove", move), { once: true });
  }
  private fit(i: number) {
    const long = Math.max(0, ...this.rows.slice(0, 500).map((r) => cellText(r[i]).length));
    this.width(i, Math.min(640, Math.max(headWidth(this.cols[i]), Math.round(long * 8) + 20)));
  }
  private width(i: number, w: number) {
    this.w[i] = clamp(Math.round(w), 48, 1200);
    this.place();
    for (const el of this.head.querySelectorAll<HTMLElement>(".dg-h")) {
      const k = Number(el.dataset.i);
      el.style.left = `${this.x[k]}px`;
      el.style.width = `${this.w[k]}px`;
    }
    this.redraw();
  }

  // ---------------------------------------------------------------- vẽ phần đang thấy
  private soon() {
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); });
  }
  private redraw() {
    this.body.style.height = `${this.rows.length * ROW_H}px`;
    this.el.setAttribute("aria-rowcount", String(this.rows.length));
    for (const el of this.live.values()) el.remove();
    this.live.clear();
    this.range = "";
    this.draw();
  }
  private top() { return HEAD_H + (this.filterOn ? FILTER_H : 0); }
  private draw() {
    const { scrollTop, scrollLeft, clientHeight, clientWidth } = this.el;
    // Khung đang ẩn: không có gì để vẽ, ResizeObserver gọi lại khi nó hiện ra.
    if (!clientHeight || !clientWidth) return;
    const r0 = clamp(Math.floor(scrollTop / ROW_H) - EDGE, 0, this.rows.length);
    const r1 = clamp(Math.ceil((scrollTop + clientHeight) / ROW_H) + EDGE, 0, this.rows.length);
    let c0 = 0, c1 = this.cols.length;
    while (c0 < c1 && this.x[c0 + 1] < scrollLeft - 200) c0++;
    while (c1 > c0 && this.x[c1 - 1] > scrollLeft + clientWidth + 200) c1--;
    const cols = `${c0}:${c1}`;
    if (cols !== this.range) {
      for (const el of this.live.values()) el.remove();
      this.live.clear();
      this.range = cols;
    }
    for (const [r, el] of this.live) if (r < r0 || r >= r1) { el.remove(); this.live.delete(r); }
    const add = document.createDocumentFragment();
    for (let r = r0; r < r1; r++) {
      if (this.live.has(r)) continue;
      const el = this.line(r, c0, c1);
      this.live.set(r, el);
      add.append(el);
    }
    if (add.childNodes.length) this.body.append(add);
    if (r1 > this.rows.length - 60 && this.asked !== this.rows.length) {
      this.asked = this.rows.length;
      this.o.more();
    }
  }
  private line(r: number, c0: number, c1: number) {
    const cells: Node[] = [h("div", { class: "dg-n", "aria-hidden": "true" }, String(r + 1))];
    for (let c = c0; c < c1; c++) {
      const v = this.rows[r][c], hid = this.hidden(r, c);
      const el = h("div", { class: "dg-c", role: "gridcell", id: this.id(r, c), "aria-colindex": String(c + 1),
        style: `left:${this.x[c]}px;width:${this.w[c]}px`, "data-c": String(c),
        ...(hid ? { "data-k": "hid", title: this.o.t("Bấm để hiện") } : v === null ? { "data-k": "null" }
          : typeof v === "number" ? { "data-k": "num" } : typeof v === "object" ? { "data-k": "big" } : {}),
        ...(this.inSel(r, c) ? { "aria-selected": "true" } : {}),
        ...(this.at?.r === r && this.at.c === c ? { "data-at": true } : {}) });
      // Ô chỉ một dòng: chữ dài được cắt bằng CSS, không đưa hai nghìn ký tự vào từng ô.
      el.textContent = hid ? MASK : v === null ? "NULL" : cellText(v).slice(0, 300).replace(/[\r\n]+/g, " ↵ ");
      cells.push(el);
    }
    const el = h("div", { class: "dg-r", role: "row", "aria-rowindex": String(r + 1), "data-r": String(r),
      style: `transform:translateY(${r * ROW_H}px)` });
    el.append(...cells);
    return el;
  }
  private uid = Math.random().toString(36).slice(2, 7);
  private id(r: number, c: number) { return `dg-${this.uid}-${r}-${c}`; }

  // ---------------------------------------------------------------- ô giữ bí mật
  private hidden(r: number, c: number) {
    const v = this.rows[r]?.[c];
    return v !== null && v !== "" && secretColumn(this.cols[c].name) && !this.shown.has(`${r}:${c}`);
  }
  /** Chữ của ô như đang thấy: ô còn che thì chép ra dấu chấm. */
  text(r: number, c: number) { return this.hidden(r, c) ? MASK : cellText(this.rows[r][c]); }
  reveal(r: number, c: number) {
    this.shown.add(`${r}:${c}`);
    this.redraw();
  }
  isHidden(r: number, c: number) { return this.hidden(r, c); }

  // ---------------------------------------------------------------- chọn, bàn phím, chép
  private posOf(t: EventTarget | null): Pos | null {
    const c = (t as HTMLElement | null)?.closest?.<HTMLElement>(".dg-c");
    const r = c?.closest<HTMLElement>(".dg-r");
    return c && r ? { r: Number(r.dataset.r), c: Number(c.dataset.c) } : null;
  }
  private box() {
    if (!this.at || !this.from) return null;
    return { r0: Math.min(this.at.r, this.from.r), r1: Math.max(this.at.r, this.from.r),
      c0: Math.min(this.at.c, this.from.c), c1: Math.max(this.at.c, this.from.c) };
  }
  private inSel(r: number, c: number) {
    const b = this.box();
    return !!b && r >= b.r0 && r <= b.r1 && c >= b.c0 && c <= b.c1;
  }
  private press(e: PointerEvent) {
    const p = e.button === 0 ? this.posOf(e.target) : null;
    if (!p) return;
    if (this.hidden(p.r, p.c)) { this.move(p, false); this.reveal(p.r, p.c); return; }
    this.move(p, e.shiftKey);
    // Cảm ứng: kéo là cuộn, không phải chọn vùng.
    if (e.pointerType === "touch") return;
    e.preventDefault();
    this.el.focus({ preventScroll: true });
    const over = (ev: PointerEvent) => {
      const q = this.posOf(document.elementFromPoint(ev.clientX, ev.clientY));
      if (q && (q.r !== this.at?.r || q.c !== this.at.c)) this.move(q, true);
    };
    addEventListener("pointermove", over);
    addEventListener("pointerup", () => removeEventListener("pointermove", over), { once: true });
  }
  private move(p: Pos, extend: boolean) {
    if (!this.rows.length || !this.cols.length) return;
    this.at = { r: clamp(p.r, 0, this.rows.length - 1), c: clamp(p.c, 0, this.cols.length - 1) };
    if (!extend || !this.from) this.from = { ...this.at };
    // Kéo ô đang chọn vào tầm nhìn, chừa đầu bảng và cột số dòng.
    const { r, c } = this.at, y = r * ROW_H, el = this.el;
    if (y < el.scrollTop) el.scrollTop = y;
    else if (y + ROW_H > el.scrollTop + el.clientHeight - this.top()) {
      el.scrollTop = y + ROW_H - el.clientHeight + this.top();
    }
    if (this.x[c] - NUM_W < el.scrollLeft) el.scrollLeft = this.x[c] - NUM_W;
    else if (this.x[c] + this.w[c] > el.scrollLeft + el.clientWidth) {
      el.scrollLeft = Math.min(this.x[c] - NUM_W, this.x[c] + this.w[c] - el.clientWidth);
    }
    this.redraw();
    this.el.setAttribute("aria-activedescendant", this.id(r, c));
    this.onselect?.();
  }
  /** Gọi mỗi khi vùng chọn đổi (thanh dưới hiện nút chép, xem hàng). */
  onselect?: () => void;
  get selected() {
    const b = this.box();
    return b ? { rows: b.r1 - b.r0 + 1, cols: b.c1 - b.c0 + 1, row: b.r0, col: b.c0 } : null;
  }
  private key(e: KeyboardEvent) {
    if (e.target !== this.el) return;
    const cmd = e.metaKey || e.ctrlKey, page = Math.max(1, Math.floor(this.el.clientHeight / ROW_H) - 2);
    const at = this.at ?? { r: 0, c: 0 }, last = this.rows.length - 1, end = this.cols.length - 1;
    const go: Record<string, Pos> = {
      ArrowDown: { r: cmd ? last : at.r + 1, c: at.c }, ArrowUp: { r: cmd ? 0 : at.r - 1, c: at.c },
      ArrowRight: { r: at.r, c: cmd ? end : at.c + 1 }, ArrowLeft: { r: at.r, c: cmd ? 0 : at.c - 1 },
      PageDown: { r: at.r + page, c: at.c }, PageUp: { r: at.r - page, c: at.c },
      Home: { r: cmd ? 0 : at.r, c: 0 }, End: { r: cmd ? last : at.r, c: end },
    };
    if (cmd && e.key.toLowerCase() === "c" && this.at) {
      this.copy("cell");
    } else if (cmd && e.key.toLowerCase() === "a" && last >= 0) {
      this.from = { r: 0, c: 0 };
      this.at = { r: last, c: end };
      this.redraw();
      this.onselect?.();
    } else if (go[e.key]) this.move(this.at ? go[e.key] : at, e.shiftKey);
    else if (e.key === "Enter" && this.at) this.o.open(this.at.r);
    else if (e.key === " " && this.at && this.hidden(this.at.r, this.at.c)) this.reveal(this.at.r, this.at.c);
    else return;
    e.preventDefault();
  }
  /** cell: đúng vùng đang chọn. rows: cả hàng của vùng đó, kèm tên cột. */
  copy(what: "cell" | "rows") {
    const b = this.box();
    if (!b) return;
    const c0 = what === "rows" ? 0 : b.c0, c1 = what === "rows" ? this.cols.length - 1 : b.c1;
    const rows: Cell[][] = [];
    for (let r = b.r0; r <= b.r1; r++) {
      rows.push(Array.from({ length: c1 - c0 + 1 }, (_, i) => this.text(r, c0 + i)));
    }
    if (what === "cell" && rows.length === 1 && rows[0].length === 1) return this.o.copy(String(rows[0][0]), what);
    this.o.copy(tsv(what === "rows" ? [this.cols.map((c) => c.name), ...rows] : rows), what);
  }
}
