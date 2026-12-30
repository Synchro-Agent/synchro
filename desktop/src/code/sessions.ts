// Phiên Levitate trên thư mục của máy: ghép quyền thư mục (grants), bản chụp thay đổi (changes) và bản làm việc riêng
// (worktree) thành trạng thái mà trang và khung Thay đổi hiện ra. Chỉ phiên đang mở được theo dõi tệp trực tiếp.
import fs from "node:fs";
import path from "node:path";
import type { DeskCode, DeskTreeResult, FolderChip } from "../../../shared/desktop/webapi";
import type { Grants } from "../agent/grants";
import { isCodeKey } from "../chatkeys";
import type { FileChange, FilePatch } from "../../../shared/types/code";
import { Changes, type Point, type Target } from "./changes";
import { Git } from "./git";
import { type Tree, Worktrees } from "./worktree";

export type CodeOpts = {
  dir: string;
  trees: string;
  grants: Grants;
  env(): Promise<Record<string, string>>;
  trash(p: string): Promise<void>;
};
// Tệp đổi liên tục khi model ghi hay dựng: gom lại rồi mới tính.
const SETTLE_MS = 700;
// Nơi đổi rất nhiều mà không bao giờ hiện trong danh sách thay đổi.
const NOISE = /(^|\/)(\.git|node_modules|\.next|\.venv|__pycache__|DerivedData|\.build)(\/|$)/;
const EMPTY: DeskCode = { folder: null, git: false, branch: "", files: 0, add: 0, del: 0 };
const NONE = "Phiên này chưa mở thư mục nào trên máy.";

export class CodeSessions {
  private git: Git;
  private changes: Changes;
  private trees: Worktrees;
  private subs = new Set<(chat: string, s: DeskCode) => void>();
  private watch: { chat: string; root: string; w: fs.FSWatcher | null } | null = null;
  private timer: NodeJS.Timeout | null = null;
  private turns = new Map<string, { turn: string; done: Promise<void> }>();
  private moving = new Set<string>();

  constructor(private o: CodeOpts) {
    this.git = new Git(() => o.env());
    this.changes = new Changes(o.dir, this.git, (p) => o.trash(p));
    this.trees = new Worktrees(o.trees, this.git, (p) => o.trash(p));
    o.grants.onChange((chat) => {
      if (this.watch?.chat !== chat) return;
      this.follow(chat);
      this.touch();
    });
  }

  private grant(chat: string): FolderChip | null {
    return isCodeKey(chat) ? (this.o.grants.list(chat)[0] ?? null) : null;
  }
  private target(chat: string): Target {
    const g = this.grant(chat);
    if (!g) throw new Error(NONE);
    return { chat, root: g.path };
  }

  onChange(f: (chat: string, s: DeskCode) => void) {
    this.subs.add(f);
  }
  private async push(chat: string) {
    const s = await this.status(chat);
    // Đang tách, nhập về hay bỏ bản riêng thì thư mục có thể vừa biến mất giữa lúc đọc: xong việc tree() báo lại.
    if (this.moving.has(chat)) return;
    for (const f of this.subs) f(chat, s);
  }
  private touch() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const chat = this.watch?.chat;
      // status() tự bọc lỗi vào trường error, nên ở đây chỉ còn lỗi của nơi nghe.
      if (chat) this.push(chat).catch((e: Error) => console.error("[code] báo thay đổi:", e.message));
    }, SETTLE_MS);
    this.timer.unref?.();
  }

  /** Trang chuyển sang phiên (đoạn chat) khác: theo dõi thư mục của phiên đó, thôi theo dõi phiên cũ. */
  follow(chat: string | null): void {
    const root = chat ? this.grant(chat)?.path : undefined;
    if (this.watch && this.watch.chat === chat && this.watch.root === root) return;
    this.watch?.w?.close();
    this.watch = null;
    if (!chat || !root) return;
    let w: fs.FSWatcher | null = null;
    try {
      w = fs.watch(root, { recursive: true, persistent: false }, (_e, name) => {
        if (!name || !NOISE.test(String(name))) this.touch();
      });
      w.on("error", (e) => console.warn("[code] theo dõi thư mục:", e.message));
    } catch (e) {
      // Ổ mạng hay thư mục vừa mất: số liệu vẫn được tính lại sau mỗi lượt và khi mở khung.
      console.warn("[code] không theo dõi được thư mục:", (e as Error).message);
    }
    this.watch = { chat, root, w };
  }

  async status(chat: string): Promise<DeskCode> {
    const folder = this.grant(chat);
    if (!folder) return EMPTY;
    try {
      const info = await this.trees.info(folder.path);
      const base = { folder, git: !!info?.commit, branch: info?.branch ?? "" };
      const list = await this.changes.list({ chat, root: folder.path });
      const sum = (k: "add" | "del") => list.reduce((n, f) => n + f[k], 0);
      return { ...base, files: list.length, add: sum("add"), del: sum("del") };
    } catch (e) {
      console.warn("[code] trạng thái phiên:", (e as Error).message);
      return { ...EMPTY, folder, error: (e as Error).message };
    }
  }

  /**
   * Lượt mới sắp đổi tệp lần đầu: chụp điểm khôi phục. Model gọi nhiều công cụ cùng lúc thì mọi lời gọi chờ chung lần
   * chụp đó, không thì bản "trước lượt" có sẵn phần vừa sửa. Không chụp được thì lượt vẫn chạy (thẻ duyệt vẫn như cũ)
   * và việc sửa kế tiếp chụp lại.
   */
  before(chat: string | null, turn: string): Promise<void> {
    if (!chat || !turn || !this.grant(chat)) return Promise.resolve();
    const cur = this.turns.get(chat);
    if (cur?.turn === turn) return cur.done;
    const mine = { turn, done: Promise.resolve() };
    mine.done = this.changes.mark(this.target(chat), "Trước lượt làm việc").catch((e: Error) => {
      console.warn("[code] chưa chụp được điểm khôi phục:", e.message);
      if (this.turns.get(chat) === mine) this.turns.delete(chat);
    });
    this.turns.set(chat, mine);
    return mine.done;
  }

  /** Điểm khôi phục trước khi chính người dùng sửa tệp ngoài lượt của model. */
  async point(chat: string, label: string): Promise<void> {
    if (this.grant(chat)) await this.changes.mark(this.target(chat), label);
  }
  /** Tệp như ở một điểm khôi phục, để xem lại; null khi lúc đó chưa có tệp. */
  at(chat: string, id: string, file: string): Promise<Buffer | null> {
    return this.changes.at(this.target(chat), id, file);
  }

  // Khung Thay đổi (view cục bộ của app).
  list(chat: string): Promise<FileChange[]> {
    return this.changes.list(this.target(chat));
  }
  patch(chat: string, file: string): Promise<FilePatch> {
    return this.changes.patch(this.target(chat), file);
  }
  points(chat: string): Promise<Point[]> {
    return this.changes.points(this.target(chat));
  }
  async keep(chat: string, file?: string, hunk?: string) {
    await this.changes.keep(this.target(chat), file, hunk);
    this.touch();
  }
  async drop(chat: string, file?: string, hunk?: string) {
    this.writable(chat);
    await this.changes.drop(this.target(chat), file, hunk);
    this.touch();
  }
  async restore(chat: string, id: string) {
    this.writable(chat);
    await this.changes.restore(this.target(chat), id);
    this.touch();
  }
  private writable(chat: string) {
    if (this.grant(chat)?.mode === "ro") throw new Error("Thư mục này chỉ được đọc nên không trả tệp về được.");
  }

  /** Số tệp phiên đã đổi trong bản làm việc riêng (hộp xác nhận nói rõ trước khi nhập về hay bỏ). */
  async treeFiles(chat: string): Promise<number> {
    const t = this.treeOf(chat);
    return t ? (await this.trees.paths(t)).length : 0;
  }
  private treeOf(chat: string): Tree | null {
    const g = this.grant(chat);
    return g ? (this.o.grants.find(chat, g.id)?.tree ?? null) : null;
  }
  /** Tách, nhập về hay bỏ bản làm việc riêng. Hai lần bấm liền nhau không chạy chồng. */
  async tree(chat: string, op: "on" | "merge" | "drop"): Promise<DeskTreeResult> {
    if (this.moving.has(chat)) return { done: false };
    this.moving.add(chat);
    try {
      return await (op === "on" ? this.split(chat) : this.join(chat, op));
    } finally {
      this.moving.delete(chat);
      this.touch();
    }
  }
  private async split(chat: string): Promise<DeskTreeResult> {
    const g = this.grant(chat);
    if (!g) throw new Error(NONE);
    if (g.tree) return { done: true };
    if (g.mode === "ro") throw new Error("Thư mục này chỉ được đọc nên chưa tách bản làm việc riêng được.");
    const r = await this.trees.create(g.path, chat);
    let ok = false;
    try {
      ok = this.o.grants.setTree(chat, g.id, { root: r.root, tree: r.tree });
    } finally {
      // Thư mục vừa bị ngắt kết nối giữa chừng: không để lại bản riêng không ai dùng.
      if (!ok) await this.trees.remove(r.tree, true);
    }
    return { done: ok, left: r.left };
  }
  private async join(chat: string, op: "merge" | "drop"): Promise<DeskTreeResult> {
    const g = this.grant(chat);
    const t = this.treeOf(chat);
    if (!g || !t) return { done: false };
    const home: Target = { chat, root: t.repo };
    if (op === "drop") await this.trees.remove(t, true);
    else {
      const watched = await this.changes.mark(home, "Trước khi nhập về").then(() => true, (e: Error) => {
        console.warn("[code] chưa chụp thư mục gốc:", e.message);
        return false;
      });
      const r = await this.trees.merge(t);
      if (r.clash.length) return { done: false, files: r.files.length, clash: r.clash };
      const files = r.files.map((f) => path.relative(t.repo, path.join(t.top, f)));
      if (watched) await this.changes.keepAll(home, files);
      this.o.grants.setTree(chat, g.id, null);
      await this.changes.clear({ chat, root: g.path });
      return { done: true, files: r.files.length, kept: r.kept };
    }
    this.o.grants.setTree(chat, g.id, null);
    await this.changes.clear({ chat, root: g.path });
    return { done: true };
  }
  /** Thư mục bị ngắt kết nối khi đang có bản riêng: việc nằm lại ở nhánh của phiên, thư mục riêng vào Thùng rác. */
  detached(chat: string, t: Tree): void {
    this.trees.remove(t, false).catch((e: Error) => console.error("[code] dọn bản riêng của", chat, e.message));
  }
  prune() {
    return this.changes.prune().catch((e: Error) => console.warn("[code] dọn bản chụp:", e.message));
  }
}
