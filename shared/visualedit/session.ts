// Một lần chỉnh: nối trang đang xem, khung chỉnh và phần ghi tệp. Trang chỉ báo người dùng chỉ vào đâu và gõ gì; mọi
// lần ghi đều do một thao tác thật của người dùng, trong lúc đang bật chỉnh.
import type { Ask } from "./ask";
import { askAbout, askDo, askVars } from "./ask";
import type { Back, Done, Look } from "./engine";
import { inspector, type Inspector, type InspectorUi } from "./inspector";
import type { FromPage } from "./protocol";
import type { Op, Pick, StyleProp, Via } from "./types";
import type { Var } from "./theme";

/** Phần ghi: Engine trong trang, hay cầu nối tới tiến trình chính của app. */
export type Writer = {
  apply(p: Pick, op: Op): Promise<Done>;
  theme(want: (Pick2 & { value: string })[]): Promise<Done>;
  undo(): Promise<Back>; redo(): Promise<Back>;
  shared(p: Pick): Promise<{ name: string; n: number } | null>;
  look(): Promise<Look>;
};
type Pick2 = { name: string; at: string; path: string; dark: boolean };
export type SessionHost = InspectorUi & {
  box: HTMLElement;
  writer: Writer;
  /** Gửi cho bộ chỉ phần tử trong trang. */
  send: (m: Record<string, unknown>) => void;
  /** Trang tự nạp lại phần vừa đổi (máy chủ dev có tải lại nóng). Không thì gọi reload. */
  hot: boolean;
  /** Dựng lại trang từ tệp; xong thì chọn lại phần tử ở path. */
  reload: (path: number[] | null) => void;
  ask: (a: Ask) => void;
  /** Đường dẫn tệp của trang, rỗng khi trang do máy chủ dev dựng. */
  page: () => string;
  /** Địa chỉ ảnh dùng được trong trang đang xem cho một đường dẫn vừa ghi vào mã. */
  show?: (src: string) => string;
  /** Người dùng thoát chỉnh bằng phím. */
  leave: () => void;
};

export class EditSession {
  private pick: Pick | null = null;
  private ui: Inspector;
  private imp = new Set<string>();
  private all = false;
  private waiting = false;
  /** Chờ trang tả lại phần tử đang chọn. */
  private fresh: (() => void) | null = null;
  /** Đang ghi thì đợi: thao tác sau tính từ kết quả của thao tác trước. */
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private h: SessionHost) {
    this.ui = inspector(h.box, h, {
      preview: (p, v) => this.h.send({ t: "style", prop: p, value: v }),
      style: (p, v) => void this.style(p, v),
      typing: (i, v) => this.h.send({ t: "text", i, value: v }),
      text: (i, v) => void this.text(i, v),
      attr: (n, v) => void this.attr(n, v),
      move: (d) => this.pick && void this.node({ k: "move", to: this.pick.nth + d }),
      dup: () => void this.node({ k: "dup" }), del: () => void this.node({ k: "del" }),
      up: (n) => this.h.send({ t: "up", n }),
      scope: (all) => { this.all = all; },
      ask: (said) => void this.about(said),
      tryVars: (vars) => this.h.send({ t: "vars", vars }),
      setVars: (list) => void this.setVars(list),
      askVars: () => { this.wait(true); this.h.ask(askVars(this.h.page(), this.h.t)); },
    });
    this.freshLook();
  }
  get current() { return this.pick; }

  /** Tin từ trang. */
  recv(m: FromPage) {
    if (m.t === "pick") {
      const same = this.pick && this.pick.at === m.pick.at && this.pick.path.join() === m.pick.path.join();
      this.pick = m.pick; this.imp.clear();
      this.fresh?.();
      if (!same) this.all = false;
      this.ui.show(m.pick);
      if (!same) this.h.writer.shared(m.pick).then((s) => { if (this.pick === m.pick) this.ui.shared(s); },
        (e: unknown) => console.warn("[visualedit] lớp dùng chung", e));
    } else if (m.t === "none") { this.pick = null; this.ui.show(null); }
    else if (m.t === "did") { if (m.imp) this.imp.add(m.prop); else this.imp.delete(m.prop); }
    else if (m.t === "text") { if (this.pick) void this.text(m.i, m.value); }
    else if (m.t === "move") { if (this.pick) void this.node({ k: "move", to: m.to }); }
    else if (m.t === "key") this.key(m.k);
  }
  key(k: "undo" | "redo" | "esc" | "del") {
    if (k === "undo" || k === "redo") void this.back(k);
    else if (k === "del") void this.node({ k: "del" });
    else this.h.leave();
  }
  back(k: "undo" | "redo"): Promise<void> {
    return this.turn(async () => {
      const r = await this.h.writer[k]();
      if (r.ok) { this.ui.note("", ""); this.refresh(this.pick?.path ?? null); this.freshLook(); }
      else if (r.error !== "none") this.ui.note("bad", this.h.t(r.error === "moved"
        ? "Tệp đã bị sửa ở chỗ này nên không hoàn tác được." : "Tệp không còn nữa."));
    });
  }
  /** Lượt của model vừa xong: hết chờ, đọc lại biến màu. */
  settled() { this.wait(false); this.freshLook(); }
  close() { this.ui.destroy(); }

  private turn(f: () => Promise<void>): Promise<void> {
    const p = this.tail.then(f).catch((e: unknown) => {
      console.warn("[visualedit] ghi thay đổi", e);
      this.ui.note("bad", e instanceof Error && e.message ? e.message : this.h.t("Chưa ghi được"));
    });
    this.tail = p;
    return p;
  }
  /** Hỏi về phần tử đang chọn, sau mọi lần ghi còn dở. Vừa sửa xong thì HTML đã đọc là bản cũ: xin trang tả lại. */
  private about(said: string) {
    if (!this.pick) return;
    return this.turn(async () => {
      await new Promise<void>((ok) => {
        const t = setTimeout(ok, 800);
        this.fresh = () => { clearTimeout(t); ok(); };
        this.h.send({ t: "again" });
      });
      this.fresh = null;
      if (this.pick) this.h.ask(askAbout(this.pick, said, this.h.page(), this.h.t));
    });
  }
  private wait(on: boolean) {
    this.waiting = on;
    this.ui.note(on ? "ask" : "", on ? this.h.t("Đang nhờ Levitate") : "");
  }
  private freshLook() {
    this.h.writer.look().then((l) => this.ui.look(l), (e: unknown) => console.warn("[visualedit] biến màu", e));
  }
  private refresh(path: number[] | null) {
    if (this.h.hot) this.h.send({ t: "settle" }); else this.h.reload(path);
  }
  /** Ghi một thao tác. Không tự ghi được thì bỏ phần xem thử và nhờ model, kèm đúng điều người dùng muốn. */
  private async write(p: Pick, op: Op): Promise<Via | null> {
    this.ui.note("busy", this.h.t("Đang ghi"));
    const r = await this.h.writer.apply(p, op);
    if (r.ok) {
      this.ui.note(r.edits.length ? "ok" : "", r.edits.length ? this.h.t(r.via.list ? "Đã đổi cả danh sách" : "Đã ghi")
        : "",
        r.via);
      return r.edits.length ? r.via : null;
    }
    this.h.send({ t: "back" });
    if ("error" in r) { this.ui.note("bad", this.h.t("Tệp không còn nữa.")); return null; }
    this.wait(true);
    this.h.ask(askDo(p, [op], this.h.page(), this.h.t));
    return null;
  }
  private style(prop: StyleProp, value: string) {
    const p = this.pick, all = this.all;
    if (!p) return;
    return this.turn(async () => {
      const via = await this.write(p, { k: "style", prop, value, ...(all ? { all } : {}),
        ...(this.imp.has(prop) ? { imp: true } : {}) });
      if (!via) return;
      // Chỉ phần này đổi thì kiểu xem thử đã đúng như tệp. Nhiều phần cùng đổi thì phải dựng lại mới thấy hết.
      if (this.h.hot || via.list || (via.n ?? 1) > 1 || !value) this.refresh(p.path);
      else this.h.send({ t: "keep" });
    });
  }
  private text(i: number, value: string) {
    const p = this.pick;
    if (!p || p.texts[i] === value) return;
    return this.turn(async () => {
      this.h.send({ t: "text", i, value });
      const via = await this.write(p, { k: "text", i, value });
      if (via) {
        // Lần sửa sau so với chữ mới.
        if (p.texts.length) p.texts[i] = value; else p.texts = [value];
        // Gõ ngay trên trang thì ô chữ trong khung cũng phải theo.
        if (this.pick === p) this.ui.show(p);
        if (this.h.hot || via.list) this.refresh(p.path);
      } else if (!this.waiting) return;
      else this.h.send({ t: "text", i, value: p.texts[i] ?? "" });
    });
  }
  private attr(name: "src" | "alt" | "href", value: string) {
    const p = this.pick;
    if (!p || p.attrs[name] === value) return;
    return this.turn(async () => {
      const via = await this.write(p, { k: "attr", name, value });
      if (!via) return;
      p.attrs[name] = value;
      this.h.send({ t: "attr", name, value, ...(name === "src" && this.h.show ? { show: this.h.show(value) } : {}) });
      if (this.h.hot) this.refresh(p.path);
    });
  }
  private node(op: Extract<Op, { k: "move" | "dup" | "del" }>) {
    const p = this.pick;
    if (!p || (op.k === "move" && (op.to < 0 || op.to >= p.of))) return;
    return this.turn(async () => {
      if (!await this.write(p, op)) return;
      const at = [...p.path], last = at.length - 1;
      if (op.k === "move") at[last] = op.to;
      else if (op.k === "dup") at[last]++;
      this.refresh(op.k === "del" ? null : at);
    });
  }
  private setVars(list: { v: Var; value: string }[]) {
    return this.turn(async () => {
      // Biến nằm ở nhiều tệp thì ghi lần lượt từng tệp.
      for (const path of new Set(list.map((x) => x.v.path))) {
        const r = await this.h.writer.theme(list.filter((x) => x.v.path === path)
          .map(({ v, value }) => ({ name: v.name, at: v.at, path: v.path, dark: v.dark, value })));
        if (!r.ok) { this.ui.note("bad", this.h.t("Chưa ghi được")); break; }
        this.ui.note("ok", this.h.t("Đã ghi"), r.via);
      }
      this.freshLook();
      this.h.send({ t: "vars", vars: {} });
      this.refresh(this.pick?.path ?? null);
    });
  }
}
