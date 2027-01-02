// Phiên chỉnh sửa: đọc dự án, ghi từng thay đổi vào tệp, hoàn tác và làm lại. Không biết tệp nằm ở đâu: nơi dùng đưa
// vào cách đọc và ghi (workspace trên mây, thư mục trên máy, một artifact).
import { plan, shared } from "./edit";
import { splice } from "./text";
import { fonts, setVars, vars, type Var } from "./theme";
import type { Edit, Op, Pick, Project, Src, Via, Why } from "./types";

/** hash: dấu của nội dung lúc đọc. Ghi mà tệp đã khác dấu đó thì nơi giữ tệp trả "moved", không ghi. */
export type Store = {
  /** Các tệp có thể chứa phần tử này. */
  load(p: Pick | null): Promise<Project>;
  read(path: string): Promise<{ text: string; hash: string } | null>;
  write(path: string, text: string, base: string): Promise<{ hash: string } | "moved">;
};
export type Look = { vars: Var[]; fonts: string[] };
export type Back = { ok: true; path: string } | { ok: false; error: "none" | "moved" | "missing" };
export type Done = { ok: true; via: Via; edits: Edit[] } | { ok: false; ask: Why } | { ok: false; error: string };
type Step = { path: string; edits: { from: number; was: string; now: string; pre: string; post: string }[]; sum: string;
  label: string };

const TRIES = 3, NEAR = 48, KEEP = 200;
/** Dấu ngắn của một nội dung, chỉ để biết nó có đổi không. */
export function sum(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return `${s.length}-${(h >>> 0).toString(36)}`;
}

export class Engine {
  private pr: Project | null = null;
  private key = "";
  private undos: Step[] = [];
  private redos: Step[] = [];
  /** Trang trong khung mang vị trí thẻ của bản nó được dựng từ đó; các thay đổi từ lúc ấy dời vị trí đi. */
  private framed: { sum: string; now: string; moves: Edit[][] } | null = null;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private store: Store, private changed: () => void = () => undefined) {}

  get canUndo() { return this.undos.length > 0; }
  get canRedo() { return this.redos.length > 0; }
  get steps() { return this.undos.length; }
  /** Tệp đã đổi ở nơi khác: lần sau đọc lại. */
  stale() { this.pr = null; }
  /** Khung vừa dựng xong từ nội dung có dấu này. */
  frame(rev: string) { this.framed = { sum: rev, now: rev, moves: [] }; }
  /** Bỏ lịch sử (mở trang khác). */
  reset() { this.undos = []; this.redos = []; this.pr = null; this.framed = null; this.changed(); }

  /** Vị trí thẻ lúc dựng khung → vị trí trong tệp bây giờ. null: tệp đã đổi ở nơi khác hay chính thẻ đó đã bị thay. */
  private place(at: number | null, page: Src | undefined): number | null {
    if (at === null || !page || !this.framed || this.framed.now !== sum(page.text)) return null;
    for (const list of this.framed.moves) {
      let d = 0;
      for (const e of list) {
        if (e.to <= at) d += e.text.length - (e.to - e.from);
        else if (e.from <= at) return null;
      }
      at += d;
    }
    return at;
  }
  /** Mỗi lần chỉ một việc đụng tới tệp. */
  private turn<T>(f: () => Promise<T>): Promise<T> {
    const p = this.tail.then(f, f);
    this.tail = p.catch(() => undefined);
    return p;
  }
  private async project(p: Pick | null, fresh = false): Promise<Project> {
    const key = p ? `${p.url}|${p.texts.join("|")}|${p.cls.join(" ")}` : "";
    if (fresh || !this.pr || (this.pr.more && key !== this.key)) { this.pr = await this.store.load(p); this.key = key; }
    return this.pr;
  }
  private at(pr: Project, p: Pick): Pick {
    return pr.page ? { ...p, at: this.place(p.at, pr.files.find((f) => f.path === pr.page)) } : { ...p, at: null };
  }
  /** Lớp mà nhiều phần cùng dùng. */
  shared(p: Pick) { return this.turn(async () => { const pr = await this.project(p); return shared(pr, this.at(pr, p));
    }); }
  /** Thử tính trước, không ghi: khung nói trước là tự sửa được hay phải nhờ. */
  check(p: Pick, op: Op) { return this.turn(async () => { const pr = await this.project(p);
    return plan(pr, this.at(pr, p), op); }); }
  look(): Promise<Look> {
    return this.turn(async () => { const pr = await this.project(null); return { vars: vars(pr), fonts: fonts(pr) }; });
  }

  apply(p: Pick, op: Op, label = op.k as string): Promise<Done> {
    return this.turn(() => this.commit(label, async (fresh) => {
      const pr = await this.project(p, fresh);
      return plan(pr, this.at(pr, p), op);
    }));
  }
  theme(want: Parameters<typeof setVars>[1], label = "theme"): Promise<Done> {
    return this.turn(() => this.commit(label, async (fresh) => {
      const edits = setVars(await this.project(null, fresh), want);
      // Mỗi lần ghi một tệp: biến của một bộ màu nằm chung tệp, tệp khác thì khung gọi lần nữa.
      const path = edits[0]?.path ?? want[0]?.path ?? "";
      return { edits: edits.filter((e) => e.path === path), via: { how: "rule", path, line: 1, name: want[0]?.name } };
    }));
  }
  private async commit(label: string, make: (fresh: boolean) => Promise<{ edits: Edit[];
    via: Via } | { ask: Why }>): Promise<Done> {
    for (let i = 0; i < TRIES; i++) {
      const had = this.pr, got = await make(i > 0);
      if ("ask" in got) {
        // Tính từ bản đã đọc trước đó: tệp có thể vừa đổi mà nơi giữ tệp chưa kịp báo. Đọc lại rồi mới nhờ model.
        if (had && this.pr === had) continue;
        return { ok: false, ask: got.ask };
      }
      if (!got.edits.length) return { ok: true, via: got.via, edits: [] };
      const path = got.edits[0].path, src = this.pr!.files.find((f) => f.path === path)!;
      const disk = await this.store.read(path);
      if (!disk) return { ok: false, error: "missing" };
      if (disk.text !== src.text) continue;
      const text = splice(src.text, got.edits);
      const w = await this.store.write(path, text, disk.hash);
      if (w === "moved") continue;
      this.push(this.undos, path, src.text, got.edits, text, label);
      this.redos = [];
      this.took(path, src.text, got.edits, text);
      return { ok: true, via: got.via, edits: got.edits };
    }
    return { ok: false, ask: "many" };
  }
  private push(to: Step[], path: string, before: string, edits: Edit[], after: string, label: string) {
    let d = 0;
    const list = [...edits].sort((a, b) => a.from - b.from).map((e) => {
      const from = e.from + d, now = e.text, was = before.slice(e.from, e.to);
      d += now.length - was.length;
      return { from, was, now, pre: "", post: "" };
    });
    for (const e of list) {
      e.pre = after.slice(Math.max(0, e.from - NEAR), e.from);
      e.post = after.slice(e.from + e.now.length, e.from + e.now.length + NEAR);
    }
    to.push({ path, edits: list, sum: sum(after), label });
    if (to.length > KEEP) to.shift();
  }
  private took(path: string, before: string, edits: Edit[], after: string) {
    const f = this.pr?.files;
    if (f) this.pr = { ...this.pr!, files: f.map((x) => (x.path === path ? { path, text: after } : x)) };
    if (this.framed && this.pr?.page === path && this.framed.now === sum(before)) {
      this.framed.moves.push(edits); this.framed.now = sum(after);
    }
    this.changed();
  }
  undo() { return this.turn(() => this.back(this.undos, this.redos)); }
  redo() { return this.turn(() => this.back(this.redos, this.undos)); }
  /** Lấy lại bước gần nhất. Tệp đã bị sửa ở nơi khác thì chỉ lấy lại khi đoạn đó còn nguyên và chỉ có một chỗ như
   *  vậy. */
  private async back(from: Step[], to: Step[]): Promise<Back> {
    const s = from.at(-1);
    if (!s) return { ok: false, error: "none" };
    for (let i = 0; i < TRIES; i++) {
      const disk = await this.store.read(s.path);
      if (!disk) return { ok: false, error: "missing" };
      const edits: Edit[] = [];
      for (const e of s.edits) {
        const at = sum(disk.text) === s.sum ? e.from : only(disk.text, e.pre + e.now + e.post, e.pre.length);
        if (at === -1) return { ok: false, error: "moved" };
        edits.push({ path: s.path, from: at, to: at + e.now.length, text: e.was });
      }
      const text = splice(disk.text, edits);
      if (await this.store.write(s.path, text, disk.hash) === "moved") continue;
      from.pop();
      this.push(to, s.path, disk.text, edits, text, s.label);
      this.took(s.path, disk.text, edits, text);
      return { ok: true, path: s.path };
    }
    return { ok: false, error: "moved" };
  }
}
const only = (s: string, part: string, pad: number) => {
  const a = s.indexOf(part);
  return a === -1 || s.indexOf(part, a + 1) !== -1 ? -1 : a + pad;
};
