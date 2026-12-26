// Chính sách quyền ở máy Mac. Máy chủ không bao giờ "duyệt thay": mọi quyết định nằm ở đây, theo lớp rủi ro của từng
// lời gọi (PermSpec do công cụ tự phân loại), quy tắc "Luôn" của người dùng, quyền "trong phiên này", chế độ và taint.
// R1 (đúng tài khoản), R7 (lớp nguy hiểm không bao giờ có "luôn"), R12 (lượt từ thiết bị khác) được thực thi ở đây.
// Mặc định là chế độ "Tự động": cài xong là làm được việc ngay, không thẻ duyệt nào cho việc bình thường. Chỉ còn lớp
// chắn ngầm: ngay sau khi model đọc nội dung bên ngoài (web, thư, tệp tải về), lớp thật sự nguy hiểm vẫn hỏi một lần,
// và việc chạy mã hay điều khiển app hỏi một lần cho mỗi khóa. Xóa vĩnh viễn (không qua Thùng rác) luôn hỏi.
// "Toàn quyền" (fullFor) là mức riêng của Levitate, người dùng bật một lần trên thẻ trong cửa sổ của app: nó bỏ hai câu
// hỏi sau nội dung lạ của việc chạy mã và điều khiển app, không nới gì khác.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { type CallEnvelope, type DeskErr, isConvId } from "../../../shared/desktop/protocol";
import type { PermSpec, RiskClass } from "../contracts";
import { isCodeKey } from "../chatkeys";
import type { PauseView } from "./pause";

export type Mode = "ask" | "edits" | "auto";
export type Choice = "once" | "session" | "always" | "deny";
export type Verdict =
  | { kind: "auto" | "rule" | "session" }
  | { kind: "ask"; specs: PermSpec[] }
  | { kind: "blocked"; reason: string };

/** R7: không bao giờ có "Luôn cho phép"; các lớp này cũng không có "trong phiên này" (hỏi mỗi lần). */
export const NEVER_ALWAYS: ReadonlySet<RiskClass> = new Set(["elevated", "exec-danger", "fs-secret", "send"]);
// Chế độ "Tự động": các lớp này chạy không hỏi, trừ khi đoạn chat vừa đọc nội dung bên ngoài (prompt injection có thể
// đang lái model): xóa ngoài Thùng rác, lệnh nguy hiểm, quyền quản trị, tệp bí mật, gửi thư / tin / tiền thì hỏi một
// lần. Lệnh sudo vẫn cần chính người dùng gõ mật khẩu macOS trong khung Terminal.
export const TAINT_GUARD: ReadonlySet<RiskClass> = new Set(["exec-danger", "elevated", "fs-secret", "send"]);
// Chế độ "Hỏi": các lớp này tự chạy (đọc trong thư mục đã cấp, tạo tệp mới, lệnh chỉ đọc, ghi bộ nhớ tạm, thông báo).
const AUTO_BY_DEFAULT: ReadonlySet<RiskClass> = new Set([
  "fs-read",
  "fs-write",
  "exec-read",
  "clipboard-write",
  "notify",
  "mcp-read",
]);
// "Tự sửa tệp": thêm ghi đè và chuyển vào Thùng rác (công cụ tệp chỉ chạm được thư mục đã cấp nên luôn ở trong gốc).
const AUTO_EDITS: ReadonlySet<RiskClass> = new Set(["fs-overwrite", "fs-delete"]);
// Chế độ "Hỏi trước khi thao tác" khi model vừa đọc nội dung bên ngoài: quyền "trong phiên" và chế độ "Tự sửa tệp"
// của các lớp này tạm không áp dụng.
const TAINTABLE: ReadonlySet<RiskClass> = new Set(["exec", "fs-overwrite", "fs-delete", "automation", "app-control"]);
// Chế độ "Tự động" khi đoạn chat vừa đọc nội dung lạ: các lớp này hỏi lại, mỗi khóa một lần (người dùng cho "trong
// phiên này" sau dòng cảnh báo thì giữ tới hết đoạn chat). Đây là những đường prompt injection dùng để chạy mã tùy ý,
// gửi dữ liệu ra ngoài qua app hay trình duyệt, hay đọc mật khẩu vừa chép. Ghi đè (có bản sao) và xóa vào Thùng rác
// hoàn tác được nên vẫn chạy.
const TAINT_AUTO_ASK: ReadonlySet<RiskClass> = new Set([
  "exec",
  "automation",
  "app-control",
  "app-launch",
  "clipboard-read",
  "mcp-write",
]);

/** Chuẩn hóa PermSpec do công cụ trả về: lớp nguy hiểm và xóa vĩnh viễn bị bỏ "luôn" (và "trong phiên") dù công cụ
 * khai gì. */
export function sanitize(s: PermSpec): PermSpec {
  if (!NEVER_ALWAYS.has(s.cls) && !s.irreversible) return s;
  return { ...s, always: false, session: false };
}

const TASK_BLOCKED = "Việc tự động chỉ làm được những việc bạn đã chọn Luôn cho phép.";

export type Who = { uid: string } | null;
export type Dev = { id: string; uid: string } | null;
export type GateCtx = { whoami: Who; device: Dev; pause: PauseView; remote: boolean };
export type GateFail = { code: DeskErr; message: string };

/** Mã đoạn chat của phong bì: null, mã thường, hay khóa nháp "new:<mã>". Thư mục nháp và quyền dựng theo mã này. */
export const validConv = (conv: unknown): conv is string | null =>
  conv === null || isConvId(conv) || (typeof conv === "string" && conv.startsWith("new:") && isConvId(conv.slice(4)));

/** Cổng trước mọi thứ: tạm dừng, khóa máy, sai tài khoản, lượt từ thiết bị khác khi người dùng chưa cho phép. */
export function gate(env: CallEnvelope, c: GateCtx): GateFail | null {
  if (c.pause.locked) return { code: "locked", message: "Máy Mac đang khóa nên Synchro không làm gì trên máy." };
  if (c.pause.paused) {
    return {
      code: "paused",
      message: "Synchro Desktop đang tạm dừng. Nhờ người dùng bấm Tiếp tục trên máy Mac nếu cần.",
    };
  }
  const ok =
    !!c.whoami && !!c.device && env.uid === c.whoami.uid && c.whoami.uid === c.device.uid && env.device === c.device.id;
  if (!ok) return { code: "wrong_account", message: "Lời gọi không thuộc tài khoản đang đăng nhập trên máy Mac này." };
  if (!validConv(env.conv)) return { code: "bad_input", message: "Mã đoạn chat không hợp lệ." };
  // Danh sách cho phép: chỉ lượt gửi từ chính cửa sổ này đi thẳng, mọi nguồn khác cần người dùng đã bật.
  if (env.origin !== "desktop" && !c.remote) {
    return {
      code: "blocked",
      message:
        'Người dùng chưa bật "Cho phép từ thiết bị khác" trong Synchro Desktop, nên lượt này không dùng được máy Mac.',
    };
  }
  return null;
}

type Rule = { key: string; cls: RiskClass; title: string; at: number };
// v2: mặc định "Tự động". Tệp v1 (bản dựng thử trước đó, chế độ "Hỏi" là mặc định chứ không do người dùng chọn) chuyển
// sang "Tự động", giữ quy tắc "Luôn" và "Cho phép từ thiết bị khác".
// full: người dùng đã trả lời thẻ "Bật toàn quyền cho Levitate" chưa (null: chưa hỏi), chỉ thẻ trong cửa sổ của app đổi
// được. lowered: phiên Levitate người dùng tự đưa về chế độ thấp hơn, phiên mới nhất ở cuối.
type Stored = {
  v: 1 | 2; mode: Mode; remote: boolean; rules: Rule[]; full?: boolean | null; lowered?: string[];
};
export const DEFAULT_MODE: Mode = "auto";
const LOWERED_MAX = 500;

export class Policy {
  private rules = new Map<string, Rule>();
  private session = new Map<string, Set<string>>();
  // Đoạn chat đã đọc nội dung bên ngoài (web, thư, tệp tải về, MCP): nội dung đó còn trong ngữ cảnh mọi lượt sau, nên
  // dấu này giữ tới khi app tắt, như quyền "trong phiên". sessionT: quyền người dùng cho SAU khi đã đọc nội dung lạ
  // (thẻ có dòng cảnh báo), vẫn dùng được trong đoạn chat đã bị đánh dấu.
  private tainted = new Set<string>();
  private sessionT = new Map<string, Set<string>>();
  mode: Mode = DEFAULT_MODE;
  remote = false;
  /** Toàn quyền cho Levitate trên máy này: null là chưa hỏi người dùng lần nào. */
  full: boolean | null = null;
  private lowered = new Set<string>();
  /** policy.json bị sửa ngoài app: quy tắc bị bỏ qua, mục Máy Mac này trong Cài đặt báo cho người dùng. */
  tampered = false;

  constructor(
    private file: string,
    private key: () => string,
  ) {
    this.load();
  }
  private sign(body: string) {
    return crypto.createHmac("sha256", this.key()).update(body).digest("base64url");
  }
  private load() {
    let raw: string;
    try {
      raw = fs.readFileSync(this.file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT")
        console.error("[policy] không đọc được policy.json:", (e as Error).message);
      return;
    }
    try {
      const o = JSON.parse(raw) as { body: string; sig: string };
      const want = Buffer.from(this.sign(o.body));
      const got = Buffer.from(String(o.sig));
      if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw new Error("chữ ký sai");
      const s = JSON.parse(o.body) as Stored;
      this.mode = s.v !== 2 ? DEFAULT_MODE : s.mode === "edits" || s.mode === "auto" ? s.mode : "ask";
      this.remote = s.remote === true;
      this.full = typeof s.full === "boolean" ? s.full : null;
      for (const c of Array.isArray(s.lowered) ? s.lowered : []) if (isCodeKey(c)) this.lowered.add(c);
      for (const r of s.rules ?? []) if (!NEVER_ALWAYS.has(r.cls)) this.rules.set(r.key, r);
    } catch (e) {
      // Tệp bị sửa tay hay hỏng: dấu hiệu bị can thiệp, nên không tin quy tắc nào trong đó, chuyển sang "Hỏi trước khi
      // thao tác" (an toàn hơn mặc định) và báo người dùng.
      console.error("[policy] policy.json không hợp lệ, bỏ qua:", (e as Error).message);
      this.mode = "ask";
      this.full = false;
      this.tampered = true;
    }
  }
  private save() {
    const body = JSON.stringify({
      v: 2,
      mode: this.mode,
      remote: this.remote,
      rules: [...this.rules.values()],
      full: this.full,
      lowered: [...this.lowered].slice(-LOWERED_MAX),
    } satisfies Stored);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ body, sig: this.sign(body) }), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    this.tampered = false;
  }
  setMode(m: Mode) {
    this.mode = m;
    this.save();
  }
  setRemote(on: boolean) {
    this.remote = on;
    this.save();
  }
  /**
   * Trả lời của người dùng trên thẻ Toàn quyền (chỉ thẻ trong cửa sổ của app gọi). Bật: mọi phiên Levitate bắt đầu ở
   * Toàn quyền; chat là phiên vừa xin, hết bị hạ. Máy đang để "Hỏi trước khi thao tác" thì thẻ đã nói rõ là bật sẽ tắt
   * mục đó, nên chế độ của máy về Tự động.
   */
  setFull(on: boolean, chat: string | null = null) {
    this.full = on;
    if (on) {
      this.mode = "auto";
      if (chat) this.lowered.delete(chat);
    }
    this.save();
  }
  /** Đưa một phiên về dưới Toàn quyền: làm ngay, không cần hỏi vì chỉ siết lại. */
  lower(chat: string) {
    if (!isCodeKey(chat)) return;
    this.lowered.delete(chat);
    this.lowered.add(chat);
    while (this.lowered.size > LOWERED_MAX) this.lowered.delete([...this.lowered][0]);
    this.save();
  }
  isLowered(chat: string | null) {
    return !!chat && this.lowered.has(chat);
  }
  /**
   * Lượt này có chạy ở Toàn quyền không: chỉ phiên Levitate, chỉ lượt gửi từ chính cửa sổ của máy này. Trang chat,
   * thiết bị khác và việc tự động không bao giờ có.
   */
  fullFor(env: Pick<CallEnvelope, "origin" | "conv">): boolean {
    return this.full === true && this.mode === "auto" && env.origin === "desktop" && isCodeKey(env.conv)
      && !this.isLowered(env.conv);
  }
  listRules(): Rule[] {
    return [...this.rules.values()].sort((a, b) => b.at - a.at);
  }
  removeRule(key: string) {
    if (this.rules.delete(key)) this.save();
  }
  clearSession(chat?: string) {
    if (chat) {
      this.session.delete(chat);
      this.sessionT.delete(chat);
    } else {
      this.session.clear();
      this.sessionT.clear();
    }
  }
  noteTaint(chat: string | null) {
    this.tainted.add(chat ?? "");
  }
  isTainted(chat: string | null) {
    return this.tainted.has(chat ?? "");
  }

  decide(specs0: PermSpec[], env: CallEnvelope): Verdict {
    const specs = specs0.map(sanitize);
    const chat = env.conv ?? "";
    const asks: PermSpec[] = [];
    const taint = env.taint || this.tainted.has(chat);
    // Lượt từ thiết bị khác hay việc tự động: không ai ngồi trước máy để thấy việc nguy hiểm, và ai có cookie phiên bị
    // lộ cũng gửi được lượt "remote". Lớp nguy hiểm đi như sau nội dung lạ: hỏi trên máy Mac, việc tự động thì bị chặn.
    const away = env.origin !== "desktop";
    const task = env.origin === "task";
    // Toàn quyền chỉ bỏ các câu hỏi vì đã đọc nội dung lạ. Mọi thứ bị chặn, xóa vĩnh viễn và các lớp trong NEVER_ALWAYS
    // giữ đúng luật của chế độ Tự động.
    const full = this.fullFor(env);
    let label: "auto" | "rule" | "session" = "auto";
    const hasSession = (m: Map<string, Set<string>>, s: PermSpec) => s.session && !!m.get(chat)?.has(s.key);
    for (const s of specs) {
      if (s.blocked) return { kind: "blocked", reason: s.blocked };
      // Xóa vĩnh viễn: không chế độ, quy tắc hay quyền "trong phiên" nào cho chạy mà không hỏi.
      if (s.irreversible) {
        if (task) return { kind: "blocked", reason: TASK_BLOCKED };
        asks.push(s);
        continue;
      }
      const tainted = taint && TAINTABLE.has(s.cls);
      if (s.always && this.rules.has(s.key)) {
        label = "rule";
        continue;
      }
      if (AUTO_BY_DEFAULT.has(s.cls)) continue;
      const danger = TAINT_GUARD.has(s.cls) || (!!s.guard && !full);
      if (this.mode === "auto") {
        if (danger && (taint || away)) {
          if (task) return { kind: "blocked", reason: TASK_BLOCKED };
          asks.push(s);
          continue;
        }
        if (taint && !full && TAINT_AUTO_ASK.has(s.cls) && !s.readOnly) {
          if (task) return { kind: "blocked", reason: TASK_BLOCKED };
          if (hasSession(this.sessionT, s)) {
            if (label === "auto") label = "session";
            continue;
          }
          asks.push(s);
          continue;
        }
        // Đoạn chat chưa đọc nội dung lạ: chạy luôn, kể cả việc tự động (người dùng đã chọn không được hỏi).
        continue;
      }
      // R12: việc tự động chạy lúc không ai ngồi trước máy: chỉ những gì người dùng đã chọn "Luôn".
      if (task) return { kind: "blocked", reason: TASK_BLOCKED };
      if (s.guard && (taint || away)) {
        asks.push(s);
        continue;
      }
      if (hasSession(tainted ? this.sessionT : this.session, s)) {
        if (label === "auto") label = "session";
        continue;
      }
      if (!tainted && this.mode === "edits" && AUTO_EDITS.has(s.cls)) continue;
      asks.push(s);
    }
    return asks.length ? { kind: "ask", specs: asks } : { kind: label };
  }

  /** Ghi nhớ câu trả lời của người dùng. "always" chỉ áp cho spec được phép; spec khác hạ xuống "trong phiên". */
  remember(specs0: PermSpec[], env: CallEnvelope, choice: Choice) {
    if (choice === "once" || choice === "deny") return;
    const chat = env.conv ?? "";
    const taint = env.taint || this.tainted.has(chat);
    const add = (m: Map<string, Set<string>>, key: string) => {
      const set = m.get(chat) ?? new Set<string>();
      set.add(key);
      m.set(chat, set);
    };
    let saved = false;
    for (const s of specs0.map(sanitize)) {
      if (choice === "always" && s.always) {
        this.rules.set(s.key, { key: s.key, cls: s.cls, title: s.title.slice(0, 200), at: Date.now() });
        saved = true;
      } else if (s.session) {
        add(this.session, s.key);
        // Người dùng cho phép khi thẻ đã báo "vừa đọc nội dung lạ": quyền này giữ được cả khi đoạn chat bị đánh dấu.
        if (taint) add(this.sessionT, s.key);
      }
    }
    if (saved) this.save();
  }
}
