// Quyền thư mục (R5): chỉ sinh ra từ đường dẫn người dùng chọn trong hộp chọn của macOS (PickedPath có dấu WeakSet).
// Theo đoạn chat (scope "chat") hoặc mọi đoạn chat ("all"). Lưu ở grants.json để chip thư mục còn khi mở lại đoạn chat;
// tệp được ký HMAC bằng khóa trong kho bí mật (như policy.json): ai sửa tay hay ghi đè tệp này thì mọi quyền trong đó
// bị bỏ, và mỗi quyền nạp lại vẫn qua đúng các kiểm tra lúc cấp.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FolderChip } from "../../../shared/desktop/webapi";
import type { GrantStore, GrantView, PickedPath } from "../contracts";
import { rebindRefusal } from "../chatkeys";
import { isPicked } from "./brands";
import { inside } from "./fs/pathguard";

// secrets: người dùng đã đồng ý (hộp gốc) cho bản quét của thư mục có cả tệp bí mật; đọc từng tệp vẫn hỏi như cũ.
type Grant = GrantView & { chat: string; at: number; secrets?: boolean };
// protect: thư mục dữ liệu của chính app (kho bí mật, nhật ký, quyền, nháp): không bao giờ cấp được.
export type GrantsOpts = { key(): string; protect: string[] };

// Cấp cả ổ đĩa hay thư mục hệ thống thì "chỉ trong thư mục đã cấp" mất ý nghĩa: từ chối, gợi ý chọn thư mục con.
const SYSTEM = [
  "/",
  "/System",
  "/Library",
  "/usr",
  "/bin",
  "/sbin",
  "/private",
  "/etc",
  "/var",
  "/Applications",
  "/Volumes",
  "/Users",
];

/** Lý do không cấp được thư mục root (đã realpath), hoặc null. */
export function refuseRoot(root: string, protect: string[]): string | null {
  const home = os.homedir();
  if (SYSTEM.includes(root)) return `Không cấp được ${root}: chọn một thư mục con cụ thể hơn.`;
  // Thư mục nhà cấp được (Synchro vẫn không đụng tới ~/Library bên trong); cấp hẳn ~/Library thì không.
  if (inside(home, root, true) && root.toLowerCase() !== home.toLowerCase())
    return `Không cấp được ${root}: chọn một thư mục con cụ thể hơn.`;
  if (root.toLowerCase() === path.join(home, "Library").toLowerCase())
    return "Không cấp được cả thư mục Library: chọn đúng thư mục con cần dùng.";
  // Thư mục cha của dữ liệu app (~/Library/Application Support) cấp được: pathguard vẫn cấm phần dữ liệu app bên trong.
  if (protect.some((d) => inside(root, d, true))) return "Không cấp được thư mục dữ liệu của chính Synchro Desktop.";
  return null;
}

export class Grants implements GrantStore {
  private all: Grant[] = [];
  private subs = new Set<(chat: string, list: FolderChip[]) => void>();
  /** grants.json bị sửa ngoài app: mọi quyền trong đó bị bỏ, trang Thư mục báo cho người dùng. */
  tampered = false;
  constructor(
    private file: string,
    private o: GrantsOpts,
  ) {
    let raw: string;
    try {
      raw = fs.readFileSync(file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT")
        console.error("[grants] không đọc được grants.json:", (e as Error).message);
      return;
    }
    try {
      const o = JSON.parse(raw) as { body: string; sig: string };
      const want = Buffer.from(this.sign(String(o.body)));
      const got = Buffer.from(String(o.sig));
      if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw new Error("chữ ký sai");
      const list = JSON.parse(o.body) as Grant[];
      this.all = (Array.isArray(list) ? list : []).filter((g) => this.sane(g));
    } catch (e) {
      // Tệp không do app ghi (sửa tay, bị ghi đè): không tin quyền nào trong đó, người dùng cấp lại qua hộp chọn.
      console.error("[grants] grants.json không hợp lệ, bỏ qua:", (e as Error).message);
      this.tampered = true;
    }
  }
  private sign(body: string) {
    return crypto.createHmac("sha256", this.o.key()).update(`grants\n${body}`).digest("base64url");
  }
  // Quyền nạp lại phải qua đúng các kiểm tra lúc cấp: đường dẫn tuyệt đối, không phải thư mục hệ thống hay dữ liệu app.
  private sane(g: Grant) {
    if (!g || typeof g.root !== "string" || typeof g.chat !== "string" || typeof g.id !== "string") return false;
    if (!path.isAbsolute(g.root) || g.root.includes("\0") || path.resolve(g.root) !== g.root) return false;
    if (g.mode !== "ro" && g.mode !== "rw") return false;
    if (g.scope !== "chat" && g.scope !== "all") return false;
    if (g.secrets !== undefined && typeof g.secrets !== "boolean") return false;
    const why = refuseRoot(g.root, this.o.protect);
    if (why) console.error("[grants] bỏ quyền không hợp lệ:", g.root, why);
    return !why;
  }
  private save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    const body = JSON.stringify(this.all);
    fs.writeFileSync(tmp, JSON.stringify({ body, sig: this.sign(body) }), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    this.tampered = false;
  }
  private emit(chat: string) {
    const l = this.list(chat);
    for (const f of this.subs) f(chat, l);
  }
  async add(p: PickedPath, chat: string, mode: "ro" | "rw", scope: "chat" | "all"): Promise<FolderChip> {
    if (!isPicked(p)) throw new Error("Thư mục chỉ được cấp qua hộp chọn của macOS.");
    if (!chat || chat.length > 80) throw new Error("Đoạn chat không hợp lệ.");
    const root = await fs.promises.realpath(p.path);
    const st = await fs.promises.stat(root);
    if (!st.isDirectory()) throw new Error(`${root} không phải thư mục.`);
    const why = refuseRoot(root, this.o.protect);
    if (why) throw new Error(why);
    const dup = this.all.find((g) => g.root === root && (g.chat === chat || g.scope === "all"));
    if (dup) {
      if (mode === "rw" && dup.mode !== "rw") {
        dup.mode = "rw";
        this.save();
        this.emit(chat);
      }
      return chip(dup);
    }
    const id = crypto.randomBytes(6).toString("base64url");
    const g: Grant = { id, root, name: path.basename(root) || root, mode, scope, chat, at: Date.now() };
    this.all.push(g);
    this.save();
    this.emit(chat);
    return chip(g);
  }
  views(chat: string): GrantView[] {
    return this.all
      .filter((g) => g.chat === chat || g.scope === "all")
      .map(({ id, root, name, mode, scope }) => ({ id, root, name, mode, scope }));
  }
  /** Mọi quyền thư mục trên máy (mục Thư mục trong Cài đặt → Máy Mac này): kèm khóa đoạn chat để gỡ đúng chỗ. */
  everything(): (GrantView & { chat: string; at: number })[] {
    return this.all.map(({ id, root, name, mode, scope, chat, at }) => ({ id, root, name, mode, scope, chat, at }));
  }
  list(chat: string): FolderChip[] {
    return this.all.filter((g) => g.chat === chat || g.scope === "all").map(chip);
  }
  remove(chat: string, id: string) {
    const before = this.all.length;
    this.all = this.all.filter((g) => !(g.id === id && (g.chat === chat || g.scope === "all")));
    if (this.all.length === before) return;
    this.save();
    this.emit(chat);
  }
  /** Quyền của đoạn chat theo id (kèm cờ tệp bí mật), hoặc null. */
  find(chat: string, id: string): Grant | null {
    return this.all.find((g) => g.id === id && (g.chat === chat || g.scope === "all")) ?? null;
  }
  /** Cờ "cho thấy tệp bí mật" của một thư mục; nơi gọi đã hỏi người dùng bằng hộp gốc trước khi bật. */
  setSecrets(chat: string, id: string, on: boolean): boolean {
    const g = this.find(chat, id);
    if (!g) return false;
    if (!!g.secrets === on) return true;
    if (on) g.secrets = true;
    else delete g.secrets;
    this.save();
    this.emit(chat);
    return true;
  }
  /**
   * Đoạn chat nháp ("new:…") vừa có id thật: chuyển chip sang id đó. Luật chung ở chatkeys.ts (trang web gọi được kênh
   * này, nên không được chuyển thư mục của đoạn chat thật sang đoạn chat khác); quyền "all" không tính là đoạn chat
   * đích đã có thư mục.
   */
  rebind(from: string, to: string) {
    const busy = this.all.some((g) => g.chat === to && g.scope === "chat");
    const why = rebindRefusal(from, to, busy);
    if (why) throw new Error(why);
    const moved = this.all.filter((g) => g.chat === from);
    for (const g of moved) g.chat = to;
    if (!moved.length) return;
    this.save();
    this.emit(to);
  }
  onChange(cb: (chat: string, list: FolderChip[]) => void) {
    this.subs.add(cb);
    return () => {
      this.subs.delete(cb);
    };
  }
}

const chip = (g: Grant): FolderChip => ({
  id: g.id, name: g.name, path: g.root, mode: g.mode, ...(g.secrets ? { secrets: true } : {}),
});
