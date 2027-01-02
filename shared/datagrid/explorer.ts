// Khung "Dữ liệu": chọn cơ sở dữ liệu, danh sách bảng, lưới, câu lệnh tự viết. DOM thuần, dùng chung cho trang và khung
// trong app máy Mac; nơi dùng đưa vào cách đọc (DataApi), cách dịch chữ và cách lưu tệp. Luôn chỉ đọc. Không kết nối
// tới máy chủ cơ sở dữ liệu nào trước khi người dùng bấm.
import { cellText } from "./csv";
import { Grid, h, type T } from "./grid";
import {
  DATA_LIMITS, dataError, DataFail, type Cell, type Column, type DataConn, type DataFile, type DataFilter,
  type DataPage, type DataSources,
  type RowsAsk, type TableName,
} from "./types";

export type DataSource = { file: string } | { conn: string };
export interface DataApi {
  sources(): Promise<DataSources>;
  tables(s: DataSource): Promise<{ tables: TableName[] }>;
  rows(s: DataSource, a: RowsAsk): Promise<DataPage>;
  query(s: DataSource, sql: string, offset: number): Promise<DataPage>;
  /** Lưu CSV ra tệp; null khi người dùng bỏ hộp chọn chỗ lưu. */
  csv(s: DataSource, a: Omit<RowsAsk, "offset" | "limit"> | { sql: string }, name: string)
    : Promise<{ rows: number; cut: boolean } | null>;
}
export const DATA_ICONS = ["Grid", "Eye", "Back", "Retry", "Sliders", "Download", "Play", "X", "Chat2"] as const;
export type DataIcon = (typeof DATA_ICONS)[number];
export type DataHost = {
  api: DataApi; t: T;
  /** Icon theo tên của app: trang và app máy Mac có cùng bộ. */
  icon: (name: DataIcon) => Node;
  /** Lời báo ngắn. */
  say: (m: string) => void;
  /** Điền chữ vào ô soạn của phiên, chưa gửi. */
  seed: (text: string) => void;
  /** Đang ở trong workspace trên đám mây (true) hay trên máy Mac. */
  cloud: boolean;
  history: { get: () => string[]; set: (l: string[]) => void };
  number: (n: number) => string;
};
const nameOf = (x: DataFile | DataConn) => ("p" in x ? x.p : `${x.db || x.name} · ${x.host}`);
const keyOf = (x: DataFile | DataConn) => ("p" in x ? `f:${x.p}` : `c:${x.id}`);
const srcOf = (x: DataFile | DataConn): DataSource => ("p" in x ? { file: x.p } : { conn: x.id });
const KIND = { postgres: "Postgres", mysql: "MySQL" };
const NARROW = 560, KEEP_ROWS = 20_000, HISTORY = 20;

export class DataExplorer {
  readonly el: HTMLElement;
  private rail = h("nav", { class: "dg-rail" });
  private main = h("div", { class: "dg-main" });
  private src = h("div", { class: "dg-src" });
  private list = h("div", { class: "dg-list" });
  private bar = h("div", { class: "dg-bar" });
  private work = h("div", { class: "dg-work" });
  private foot = h("div", { class: "dg-foot" });
  private grid: Grid;
  private ro: ResizeObserver;
  private all: DataSources | null = null;
  private cur: DataFile | DataConn | null = null;
  private tables: TableName[] = [];
  private table: string | null = null;
  private mode: "table" | "sql" = "table";
  private ask: { sort?: string; dir?: "asc" | "desc"; filters: DataFilter[] } = { filters: [] };
  private sql = "";
  private ran = "";
  private total: number | null | undefined;
  private more = false;
  private ms = 0;
  /** Lượt hỏi mới nhất: câu trả lời tới trễ của lượt trước bị bỏ. */
  private turn = 0;
  private linked = new Set<string>();
  private find = "";

  private o: DataHost;

  constructor(host: DataHost) {
    const t: DataHost["t"] = (s, v) => host.t(s, v).replace(/ ‹[^›]+›$/, "");
    const o = this.o = { ...host, t };
    this.grid = new Grid({
      t, more: () => void this.next(),
      sort: (col, dir) => { this.ask = { ...this.ask, sort: dir && col, dir }; void this.load(); },
      filter: (filters) => { this.ask = { ...this.ask, filters }; void this.load(); },
      copy: (text, what) => void navigator.clipboard.writeText(text).then(
        () => o.say(what === "rows" ? t("Đã chép hàng") : t("Đã chép")), () => o.say(t("Không chép được"))),
      open: (r) => this.showRow(r),
    });
    this.grid.onselect = () => this.drawFoot();
    this.rail.append(this.src, this.list);
    this.main.append(this.bar, this.work, this.foot);
    this.el = h("div", { class: "dg", "data-testid": "dg", "data-view": "list" }, this.rail, this.main);
    this.ro = new ResizeObserver(([e]) => {
      this.el.toggleAttribute("data-narrow", e.contentRect.width > 0 && e.contentRect.width < NARROW);
    });
    this.ro.observe(this.el);
    void this.scan();
  }
  destroy() {
    this.turn++;
    this.ro.disconnect();
    this.grid.destroy();
    this.el.remove();
  }
  private msg(e: unknown) {
    // Phần chi tiết là lời của cơ sở dữ liệu ("near FORM: syntax error"): giữ nguyên, chỉ dịch câu của mình.
    if (e instanceof DataFail) return `${this.o.t(dataError(e.code))}${e.detail ? ` ${e.detail}` : ""}`;
    return this.o.t((e as Error)?.message || String(e));
  }
  private state(text: string, o: { bad?: boolean; kids?: (Node | null)[]; busy?: boolean } = {}) {
    return h("div", { class: "dg-state", role: o.bad ? "alert" : "status", "data-bad": o.bad },
      o.busy ? h("span", { class: "dg-spin", "aria-hidden": "true" }) : null, h("p", {}, text),
      o.kids?.some(Boolean) ? h("div", { class: "dg-acts" }, ...o.kids) : null);
  }
  private btn(label: string, f: () => void, x: { id?: string; icon?: DataIcon; main?: boolean;
    bare?: boolean; on?: boolean } = {}) {
    return h("button", { type: "button", class: x.bare ? "dg-ib" : "dg-btn", "data-testid": x.id,
      "data-primary": x.main, "aria-pressed": x.on === undefined ? undefined : String(x.on),
      ...(x.bare ? { title: label, "aria-label": label } : {}), onclick: f },
    x.icon ? this.o.icon(x.icon) : null, x.bare ? null : h("span", {}, label));
  }

  // ---------------------------------------------------------------- tìm trong dự án
  async scan() {
    const { t } = this.o, n = ++this.turn;
    this.el.dataset.view = "list";
    this.src.replaceChildren();
    this.bar.replaceChildren();
    this.foot.replaceChildren();
    this.list.replaceChildren(this.state(t("Đang tìm cơ sở dữ liệu"), { busy: true }));
    this.work.replaceChildren();
    try {
      const all = await this.o.api.sources();
      if (n !== this.turn) return;
      this.all = all;
    } catch (e) {
      if (n === this.turn) {
        this.list.replaceChildren(this.state(this.msg(e), { bad: true,
          kids: [this.btn(t("Thử lại"), () => void this.scan())] }));
      }
      return;
    }
    const { files, conns } = this.all;
    this.el.toggleAttribute("data-none", !files.length && !conns.length);
    if (!files.length && !conns.length) {
      this.list.replaceChildren(this.state(t("Chưa thấy cơ sở dữ liệu nào trong dự án."), { kids: [
        h("p", { class: "dg-dim" }, t("Khung này tìm tệp SQLite và địa chỉ Postgres, MySQL trong tệp .env, Prisma,"
          + " Drizzle, docker-compose.")), this.btn(t("Tìm lại ‹bảng›"), () => void this.scan(),
            { id: "dg-again" })] }));
      return;
    }
    const all = [...files, ...conns], keep = this.cur && all.find((x) => keyOf(x) === keyOf(this.cur!));
    void this.choose(keep ?? all[0]);
  }
  private drawSrc() {
    const { t } = this.o, { files, conns } = this.all!;
    const group = (label: string, l: (DataFile | DataConn)[]) => (l.length ? h("optgroup", { label },
      ...l.map((x) => h("option", { value: keyOf(x), ...(this.cur && keyOf(x) === keyOf(this.cur) ? { selected: true }
        : {}) }, nameOf(x)))) : null);
    const sel = h("select", { class: "dg-pick", "aria-label": t("Cơ sở dữ liệu"), "data-testid": "dg-src",
      onchange: () => {
        const x = [...files, ...conns].find((y) => keyOf(y) === sel.value);
        if (x) void this.choose(x);
      } }, group(t("Tệp SQLite ‹bảng›"), files), group(t("Máy chủ ‹bảng›"), conns));
    this.src.replaceChildren(sel, this.btn(t("Đọc lại ‹bảng›"), () => void this.scan(), { icon: "Retry", bare: true }));
  }
  private async choose(x: DataFile | DataConn) {
    // Câu trả lời của nguồn cũ về muộn không được vẽ vào nguồn mới: bảng của tệp này hiện dưới tên máy chủ kia.
    this.turn++;
    this.el.removeAttribute("data-busy");
    this.cur = x;
    this.table = null;
    this.tables = [];
    this.mode = "table";
    this.sql = this.ran = "";
    this.el.dataset.view = "list";
    // Chưa có bảng nào để xem: không chừa phần bảng trống bên cạnh.
    this.el.toggleAttribute("data-none", !("p" in x) && !this.linked.has(x.id));
    this.drawSrc();
    this.bar.replaceChildren();
    this.foot.replaceChildren();
    this.work.replaceChildren();
    if ("p" in x || this.linked.has(x.id)) return this.openSource();
    // Máy chủ cơ sở dữ liệu: nói rõ sẽ nối tới đâu, chờ người dùng bấm.
    const { t } = this.o;
    const far = x.place !== "local", shut = x.place === "private" && this.o.cloud;
    this.list.replaceChildren(h("div", { class: "dg-conn", "data-testid": "dg-conn" },
      h("dl", {}, ...[[t("Loại ‹bảng›"), KIND[x.kind]], [t("Máy chủ ‹bảng›"), `${x.host}:${x.port}`],
        [t("Tên"), x.db || "—"], [t("Người dùng"), x.user || "—"], [t("Ghi ở ‹bảng›"), x.file],
      ].flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
      h("p", { class: "dg-dim" }, shut
        ? t("Máy chủ này nằm trong mạng riêng nên không gian đám mây không tới được.")
        : far ? t("Kết nối sẽ đi tới {h}. Chỉ đọc, không ghi gì.", { h: x.host })
          : t("Chỉ đọc, không ghi gì. Mật khẩu ở lại trong dự án.")),
      shut ? null : this.btn(t("Kết nối"), () => { this.linked.add(x.id); void this.openSource(); },
        { id: "dg-connect", main: true })));
  }
  private async openSource() {
    const { t } = this.o, x = this.cur!, n = ++this.turn;
    this.list.replaceChildren(this.state(t("Đang đọc danh sách bảng"), { busy: true }));
    try {
      const r = await this.o.api.tables(srcOf(x));
      if (n !== this.turn) return;
      this.tables = r.tables;
      this.el.removeAttribute("data-none");
    } catch (e) {
      if (n !== this.turn) return;
      this.el.setAttribute("data-none", "");
      if (!("p" in x)) this.linked.delete(x.id);
      const lib = e instanceof DataFail && e.code === "nodriver" && !("p" in x);
      this.list.replaceChildren(this.state(this.msg(e), { bad: true, kids: [
        lib ? this.btn(t("Nhờ Levitate thêm"), () => this.o.seed(t(
          "Thêm thư viện đọc {k} vào dự án này (dùng cho phát triển), không đổi mã đang chạy.",
          { k: KIND[(x as DataConn).kind] })), { id: "dg-lib" }) : null,
        this.btn(t("Thử lại"), () => void this.choose(x))] }));
      return;
    }
    this.find = "";
    this.drawList();
    this.drawBar();
    if (!this.tables.length) {
      this.work.replaceChildren(this.state(t("Cơ sở dữ liệu này chưa có bảng nào.")));
      return;
    }
    // Khung hẹp: người dùng thấy danh sách trước. Rộng: mở sẵn bảng đầu.
    if (!this.el.hasAttribute("data-narrow")) void this.show(this.tables[0].name);
  }
  private drawList() {
    const { t } = this.o, q = this.find.toLowerCase();
    const items = this.tables.filter((x) => x.name.toLowerCase().includes(q));
    const rows = h("div", { class: "dg-tables", role: "list" }, ...items.map((x) => h("button", { type: "button",
      class: "dg-t", role: "listitem", "data-testid": "dg-table", title: x.name,
      "aria-current": this.mode === "table" && x.name === this.table ? "true" : undefined,
      onclick: () => void this.show(x.name) }, this.o.icon(x.view ? "Eye" : "Grid"), h("span", {}, x.name))));
    const old = this.list.querySelector<HTMLInputElement>(".dg-find");
    if (old && this.tables.length > 12) { this.list.querySelector(".dg-tables")?.replaceWith(rows); return; }
    const input = this.tables.length > 12 ? h("input", { class: "dg-find", type: "text", spellcheck: "false",
      placeholder: t("Tìm bảng ‹bảng›"), "aria-label": t("Tìm bảng ‹bảng›"), oninput: (e: Event) => {
        this.find = (e.target as HTMLInputElement).value;
        this.drawList();
      } }) : null;
    this.list.replaceChildren(...[input, rows, h("button", { type: "button", class: "dg-t dg-t-sql",
      "data-testid": "dg-open-sql", "aria-current": this.mode === "sql" ? "true" : undefined,
      onclick: () => this.openSql() }, this.o.icon("Play"), h("span", {}, t("Câu lệnh của bạn")))]
      .filter((k) => k !== null));
  }

  // ---------------------------------------------------------------- một bảng
  private drawBar() {
    const { t } = this.o;
    const back = h("button", { type: "button", class: "dg-ib dg-back", "aria-label": t("Về danh sách bảng"),
      "data-testid": "dg-back", onclick: () => { this.el.dataset.view = "list"; } }, this.o.icon("Back"));
    if (this.mode === "sql") {
      this.bar.replaceChildren(back, h("b", {}, t("Câu lệnh của bạn")), h("span", { class: "dg-gap" }), this.csvBtn());
      return;
    }
    if (!this.table) { this.bar.replaceChildren(); return; }
    const n = this.grid.filterCount;
    this.bar.replaceChildren(back, h("b", { title: this.table }, this.table), h("span", { class: "dg-gap" }),
      this.btn(n ? t("Lọc ({n})", { n }) : t("Lọc ‹bảng›"), () => { this.grid.toggleFilter(); this.drawBar(); },
        { icon: "Sliders", id: "dg-filter", on: this.grid.filtering }),
      this.btn(t("Hỏi Levitate về bảng này"), () => this.about(), { icon: "Chat2", bare: true, id: "dg-about" }),
      this.csvBtn());
  }
  private csvBtn() {
    const { t } = this.o;
    const b = this.btn(t("Tải CSV"), () => {
      if (this.mode === "sql" && !this.ran) return;
      b.disabled = true;
      const a = this.mode === "sql" ? { sql: this.ran } : { table: this.table!, ...this.ask };
      const name = `${(this.mode === "sql" ? "query" : this.table!).replace(/[^\p{L}\p{N}._-]+/gu, "-")}.csv`;
      this.o.api.csv(srcOf(this.cur!), a, name).then((r) => {
        if (r) {
          this.o.say(r.cut ? t("Đã lưu {n} dòng đầu, phần còn lại vượt giới hạn.", { n: this.o.number(r.rows) })
            : t("Đã lưu {n} dòng", { n: this.o.number(r.rows) }));
        }
      }, (e: unknown) => this.o.say(this.msg(e))).finally(() => { b.disabled = false; });
    }, { icon: "Download", bare: true, id: "dg-csv" });
    return b;
  }
  private async show(table: string) {
    this.table = table;
    this.mode = "table";
    this.ask = { filters: [] };
    this.el.dataset.view = "table";
    this.grid.sortable = true;
    this.grid.reset([]);
    this.drawList();
    this.drawBar();
    this.foot.replaceChildren();
    this.work.replaceChildren(this.state(this.o.t("Đang đọc bảng"), { busy: true }));
    await this.load();
  }
  /** Trang đầu theo sắp xếp và bộ lọc đang chọn. */
  private async load() {
    const { t } = this.o, n = ++this.turn, x = this.cur!, table = this.table!;
    this.el.toggleAttribute("data-busy", true);
    try {
      const p = await this.o.api.rows(srcOf(x),
        { table, ...this.ask, offset: 0, limit: DATA_LIMITS.page, count: true });
      if (n !== this.turn) return;
      this.take(p, true);
      if (!p.rows.length) {
        const none = this.grid.filterCount ? t("Không có dòng nào khớp bộ lọc.") : t("Bảng này chưa có dòng nào.");
        this.work.append(h("div", { class: "dg-none", role: "status" }, none));
      }
    } catch (e) {
      if (n !== this.turn) return;
      // Đang lọc: giữ lưới và ô lọc để người dùng sửa điều kiện.
      if (this.grid.filtering) this.fault(this.msg(e));
      else this.work.replaceChildren(this.state(this.msg(e), { bad: true,
        kids: [this.btn(t("Thử lại"), () => void this.load())] }));
    } finally { if (n === this.turn) this.el.removeAttribute("data-busy"); }
  }
  private fault(m: string) {
    this.work.querySelectorAll(".dg-none,.dg-fault").forEach((x) => x.remove());
    this.work.append(h("div", { class: "dg-fault", role: "alert" }, m));
  }
  private take(p: DataPage, fresh: boolean) {
    this.more = p.more;
    this.ms = p.ms;
    if (fresh) {
      this.total = p.total;
      this.work.querySelectorAll(".dg-none,.dg-fault,.dg-row").forEach((x) => x.remove());
      if (!this.work.contains(this.grid.el)) {
        this.work.querySelectorAll(".dg-state").forEach((x) => x.remove());
        this.work.append(this.grid.el);
      }
      this.grid.set(p.columns, p.rows);
    } else this.grid.add(p.rows);
    this.drawFoot();
    if (this.mode === "table") this.drawBarCount();
  }
  private drawBarCount() {
    const b = this.bar.querySelector<HTMLElement>('[data-testid="dg-filter"] span'), n = this.grid.filterCount;
    if (b) b.textContent = n ? this.o.t("Lọc ({n})", { n }) : this.o.t("Lọc ‹bảng›");
  }
  private async next() {
    if (!this.more || this.grid.count >= KEEP_ROWS) return;
    const n = this.turn, at = this.grid.count, s = srcOf(this.cur!);
    this.more = false;
    try {
      const p = this.mode === "sql" ? await this.o.api.query(s, this.ran, at)
        : await this.o.api.rows(s, { table: this.table!, ...this.ask, offset: at, limit: DATA_LIMITS.page });
      if (n === this.turn) this.take(p, false);
    } catch (e) {
      if (n !== this.turn) return;
      this.more = true;
      this.o.say(this.msg(e));
    }
  }
  private drawFoot() {
    const { t, number } = this.o, n = this.grid.count, sel = this.grid.selected;
    const total = this.total ?? null, all = total === null ? (this.more ? null : n) : total;
    const count = all === null ? t("{n} dòng đầu", { n: number(n) }) : all > 100_000
      ? t("hơn {n} dòng", { n: number(100_000) }) : t("{n} dòng dữ liệu", { n: number(all) });
    const full = n >= KEEP_ROWS && this.more ? t("Đang xem {n} dòng đầu, hãy lọc để thấy phần sau.",
      { n: number(n) }) : count;
    this.foot.replaceChildren(h("span", { "data-testid": "dg-count" }, full),
      h("span", { class: "dg-ms" }, `${this.ms} ms`),
      h("span", { class: "dg-gap" }), ...(sel ? [
        sel.rows * sel.cols > 1 ? h("span", {}, t("{r} × {c} ô", { r: sel.rows, c: sel.cols })) : null,
        this.btn(t("Chép ‹bảng›"), () => this.grid.copy("cell"), { id: "dg-copy" }),
        this.btn(t("Chép hàng ‹bảng›"), () => this.grid.copy("rows"), { id: "dg-copy-rows" }),
        this.btn(t("Xem hàng ‹bảng›"), () => this.showRow(sel.row), { id: "dg-row" }),
      ].filter((x): x is HTMLElement => !!x) : []));
  }
  private about() {
    const cols = this.grid.columnsNow.map((c) => `${c.name} ${c.type}${c.pk ? " PK" : ""}${c.fk
      ? ` → ${c.fk.table}` : ""}`);
    this.o.seed(this.o.t("Về bảng {t} trong {d} (các cột: {c}):", { t: this.table!, d: nameOf(this.cur!),
      c: cols.slice(0, 60).join(", ") }) + " ");
  }

  // ---------------------------------------------------------------- một hàng thành danh sách
  private showRow(r: number) {
    const { t } = this.o, row = this.grid.row(r);
    if (!row) return;
    this.work.querySelector(".dg-row")?.remove();
    const close = () => { box.remove(); this.grid.el.focus({ preventScroll: true }); };
    const value = (v: Cell, c: number): Node => {
      if (this.grid.isHidden(r, c)) {
        return h("button", { type: "button", class: "dg-hid", title: t("Bấm để hiện"), onclick: () => {
          this.grid.reveal(r, c);
          this.showRow(r);
        } }, "••••");
      }
      return h("div", { class: "dg-v", ...(v === null ? { "data-k": "null" } : {}) }, v === null ? "NULL" : cellText(v),
        v && typeof v === "object" && "text" in v ? h("span", { class: "dg-dim" },
          ` ${t("còn {n} ký tự", { n: this.o.number(v.size - v.text.length) })}`) : null);
    };
    const box = h("div", { class: "dg-row", role: "dialog", "aria-label": t("Hàng {n}", { n: r + 1 }), tabindex: "-1",
      "data-testid": "dg-detail", onkeydown: (e: KeyboardEvent) => {
        if (e.key === "Escape") { e.stopPropagation(); close(); }
      } }, h("header", {}, h("b", {}, t("Hàng {n}", { n: this.o.number(r + 1) })), h("span", { class: "dg-gap" }),
      this.btn(t("Đóng"), close, { icon: "X", bare: true })),
    h("dl", {}, ...this.grid.columnsNow.flatMap((c, i) => [h("dt", {}, c.name,
      c.type ? h("span", { class: "dg-dim" }, ` ${c.type}`) : null), h("dd", {}, value(row[i], i))])));
    this.work.append(box);
    box.focus();
  }

  // ---------------------------------------------------------------- câu lệnh tự viết
  private openSql() {
    const { t } = this.o, x = this.cur!;
    this.turn++;
    this.mode = "sql";
    this.ran = "";
    this.total = undefined;
    this.el.dataset.view = "table";
    this.grid.sortable = false;
    this.grid.reset([]);
    this.drawList();
    this.drawBar();
    this.foot.replaceChildren();
    const first = this.table ?? this.tables[0]?.name;
    const q = "kind" in x && x.kind === "mysql" ? "`" : '"';
    const box = h("textarea", { class: "dg-sql", spellcheck: "false", rows: "4", "data-testid": "dg-sql",
      "aria-label": t("Câu lệnh SQL"), placeholder: first ? `SELECT * FROM ${q}${"p" in x ? first
        : first.split(".").join(`${q}.${q}`)}${q}`
        : "SELECT 1", oninput: () => { this.sql = box.value; }, onkeydown: (e: KeyboardEvent) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void this.run(); }
      } });
    box.value = this.sql;
    const old = this.o.history.get();
    const past = old.length ? h("select", { class: "dg-pick dg-past", "aria-label": t("Câu đã chạy"),
      "data-testid": "dg-past", onchange: (e: Event) => {
        const v = (e.target as HTMLSelectElement).value;
        if (v) { box.value = this.sql = old[Number(v)]; box.focus(); }
        (e.target as HTMLSelectElement).value = "";
      } }, h("option", { value: "" }, t("Câu đã chạy")), ...old.map((s, i) =>
      h("option", { value: String(i) }, s.replace(/\s+/g, " ").slice(0, 90)))) : null;
    this.work.replaceChildren(h("div", { class: "dg-q" }, box, h("div", { class: "dg-q-acts" }, h("span",
      { class: "dg-dim" }, "p" in x ? t("Chỉ chạy được câu đọc: SELECT, WITH, EXPLAIN.")
        : t("Chỉ chạy được câu đọc. An toàn nhất là dùng một người dùng cơ sở dữ liệu chỉ có quyền đọc.")),
    h("span", { class: "dg-gap" }), past, this.btn(t("Chạy"), () => void this.run(),
      { icon: "Play", main: true, id: "dg-run" }))), h("div", { class: "dg-out" }));
    box.focus();
  }
  private async run() {
    const { t } = this.o, sql = this.sql.trim(), n = ++this.turn;
    if (!sql) return;
    const out = this.work.querySelector<HTMLElement>(".dg-out")!;
    out.replaceChildren(this.state(t("Đang chạy"), { busy: true }));
    this.foot.replaceChildren();
    this.ran = "";
    try {
      const p = await this.o.api.query(srcOf(this.cur!), sql, 0);
      if (n !== this.turn) return;
      this.ran = sql;
      this.o.history.set([sql, ...this.o.history.get().filter((x) => x !== sql)].slice(0, HISTORY));
      out.replaceChildren(this.grid.el);
      this.grid.reset(p.columns as Column[]);
      this.take(p, true);
      if (!p.rows.length) out.append(h("div", { class: "dg-none", role: "status" }, t("Câu lệnh không trả dòng nào.")));
    } catch (e) {
      if (n === this.turn) out.replaceChildren(this.state(this.msg(e), { bad: true }));
    }
  }
}
