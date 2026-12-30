// Đường duy nhất chạy công cụ trên máy (R6): gate → classify → decide → (duyệt) → run → che bí mật → cắt theo giới hạn
// → ghi nhật ký. Không công cụ nào có hàm chạy khác lộ ra ngoài; mcpcu cũng đăng ký qua register() và đi qua invoke().
import { DESK_LIMITS, isDeskPerm } from "../../../shared/desktop/protocol";
import type {
  CallEnvelope,
  CallEvent,
  CallResult,
  DeskErr,
  DeskImage,
  DeskToolDef,
} from "../../../shared/desktop/protocol";
import type { LocalTool, PermSpec, ToolCtx, ToolRegistry } from "../contracts";
import { AskError, type Approvals } from "./approvals";
import type { Audit, Decision } from "./audit";
import { type GateCtx, gate, type Policy, sanitize } from "./policy";

export type InvokeDeps = {
  gateCtx(): GateCtx;
  policy: Policy;
  approvals: Approvals;
  audit: Audit;
  redact(s: string): string;
  ctx(env: CallEnvelope, signal: AbortSignal, progress: (t: string) => void): ToolCtx;
  /** Hộp xác nhận gốc của macOS cho lớp elevated (sudo), sau khi người dùng đã bấm trên thẻ. */
  confirmElevated(spec: PermSpec): Promise<boolean>;
  halt(): AbortSignal;
  /** Dịch tiêu đề thẻ sang ngôn ngữ của app trước khi gửi về chat ("Đang chờ bạn duyệt trên …: <tiêu đề>"). */
  tr(s: string): string;
  /** Thẻ Toàn quyền đang chờ người dùng: công cụ không được làm gì có thể bấm thay họ. */
  asking?(): boolean;
  /** Chạy ngay trước một công cụ có thể đổi tệp (đã được phép); không được ném lỗi. */
  before?(env: CallEnvelope): Promise<void>;
};

// Công cụ của mcpcu (MCP cục bộ) bật / tắt theo đoạn chat; công cụ khác luôn có.
type ChatAware = LocalTool & { available?(conv: string | null): boolean };

const fail = (code: DeskErr, message: string): CallResult => ({ ok: false, code, message });
// Họ công cụ trả về nội dung không do người dùng viết: máy chủ MCP cục bộ (thư, web, cơ sở dữ liệu), ảnh màn hình.
const TAINT_FAMILIES: ReadonlySet<string> = new Set(["localmcp", "computer"]);

/** Cắt chữ dài: giữ phần đầu và phần cuối (lỗi build, kết quả test thường nằm ở cuối). */
export function clip(s: string, max = DESK_LIMITS.text): string {
  if (s.length <= max) return s;
  const head = Math.floor(max * 0.4);
  const tail = max - head - 80;
  return `${s.slice(0, head)}\n…[đã lược ${s.length - head - tail} ký tự]…\n${s.slice(s.length - tail)}`;
}

export class Registry implements ToolRegistry {
  private tools = new Map<string, LocalTool>();
  private running = 0;
  private recent: number[] = [];
  constructor(private d: InvokeDeps) {}

  register(t: LocalTool) {
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(t.def.name)) throw new Error(`Tên công cụ không hợp lệ: ${t.def.name}`);
    if (this.tools.has(t.def.name)) throw new Error(`Công cụ ${t.def.name} đã được đăng ký.`);
    this.tools.set(t.def.name, t);
    return () => {
      if (this.tools.get(t.def.name) === t) this.tools.delete(t.def.name);
    };
  }
  list(): DeskToolDef[] {
    return [...this.tools.values()].filter((t) => !t.hidden).map((t) => t.def);
  }
  /** Công cụ khai cho một đoạn chat: bỏ công cụ của plugin đang tắt ở đoạn chat đó (menu + → Plugins). */
  listFor(conv: string | null): DeskToolDef[] {
    return [...this.tools.values()].filter((t) => !t.hidden && (t as ChatAware).available?.(conv) !== false)
      .map((t) => t.def);
  }
  has(name: string) {
    return this.tools.has(name);
  }

  async invoke(env: CallEnvelope, cancel: AbortSignal, emit: (e: CallEvent) => void): Promise<CallResult> {
    const t0 = Date.now();
    const chat = env.conv;
    // Tính ở đầu: dòng nhật ký của lời gọi này ghi mức quyền lúc nó tới.
    const full = this.d.policy.fullFor(env);
    const base = { uid: env.uid, device: env.device, chat, turn: env.turn, origin: env.origin, tool: env.tool };
    const log = (
      decision: Decision,
      ok: boolean,
      cls: PermSpec["cls"] | "none",
      target: string,
      summary: string,
      err?: string,
    ) => this.d.audit.append({ ...base, cls, target, decision, ms: Date.now() - t0, ok, err, summary,
      ...(full ? { full: true as const } : {}) });
    const g = gate(env, this.d.gateCtx());
    if (g) {
      log(
        g.code === "wrong_account"
          ? "wrong_account"
          : g.code === "locked"
            ? "locked"
            : g.code === "paused"
              ? "paused"
              : g.code === "bad_input"
                ? "bad_input"
                : "blocked",
        false,
        "none",
        "",
        "",
        g.message,
      );
      return fail(g.code, g.message);
    }
    // Tìm công cụ sau cổng: đang tạm dừng hay sai tài khoản thì trả đúng lý do đó, không lộ máy có công cụ nào (R1,
    // R3).
    const tool = this.tools.get(env.tool);
    if (!tool || (tool as ChatAware).available?.(env.conv) === false) {
      log("blocked", false, "none", "", "", "không có công cụ");
      return fail("not_found", `Máy Mac này không có công cụ ${env.tool} (có thể tiện ích vừa bị tắt).`);
    }
    // Thẻ Toàn quyền nằm trong cửa sổ của app: trong lúc nó mở, không script hay lệnh nào của model được chạy, để không
    // gì ngoài người dùng bấm được nút trên đó.
    if (!tool.def.readOnly && this.d.asking?.()) {
      log("busy", false, "none", "", "", "đang chờ trả lời thẻ Toàn quyền");
      return fail("busy", "Người dùng đang trả lời thẻ Toàn quyền trên máy Mac. Đợi vài giây rồi thử lại.");
    }
    if (!env.input || typeof env.input !== "object" || Array.isArray(env.input)) {
      log("bad_input", false, "none", "", "", "tham số không phải đối tượng");
      return fail("bad_input", "Tham số phải là một đối tượng JSON.");
    }
    const now = Date.now();
    this.recent = this.recent.filter((x) => now - x < 60_000);
    if (this.running >= DESK_LIMITS.concurrent || this.recent.length >= DESK_LIMITS.perMin) {
      log("busy", false, "none", "", "", "quá giới hạn");
      return fail("busy", "Máy Mac đang làm quá nhiều việc cùng lúc. Đợi vài giây rồi thử lại.");
    }
    this.recent.push(now);
    this.running++;
    const signal = AbortSignal.any([cancel, this.d.halt()]);
    // Taint của đoạn chat giữ qua các lượt: máy chủ báo lượt này vừa đọc nội dung lạ, hay máy đã thấy từ trước.
    if (env.taint) this.d.policy.noteTaint(env.conv);
    const tenv: CallEnvelope = { ...env, taint: this.d.policy.isTainted(env.conv) };
    const ctx = this.d.ctx(tenv, signal, (text) => emit({ t: "progress", id: env.id, text: text.slice(0, 300) }));
    let specs: PermSpec[] = [];
    let decision: Decision = "auto";
    try {
      try {
        specs = (await tool.classify(env.input, ctx)).map(sanitize);
      } catch (e) {
        const m = (e as Error).message;
        log("bad_input", false, "none", "", "", m);
        return fail("bad_input", m);
      }
      const cls = specs[0]?.cls ?? "none";
      const target = specs.map((s) => s.target.label || s.target.id).join(", ");
      const v = this.d.policy.decide(specs, tenv);
      if (v.kind === "blocked") {
        log("blocked", false, cls, target, "", v.reason);
        return fail("blocked", v.reason);
      }
      if (v.kind === "ask") {
        const why = typeof env.input.why === "string" ? env.input.why : "";
        emit({
          t: "wait",
          id: env.id,
          title: v.specs
            .map((s) => this.d.tr(s.title))
            .join(" · ")
            .slice(0, 200),
        });
        let a;
        try {
          a = await this.d.approvals.ask(tenv, env.tool, v.specs, why, signal);
        } catch (e) {
          emit({ t: "waited", id: env.id, ok: false });
          if (!(e instanceof AskError)) throw e;
          log(
            e.code === "timeout" ? "timeout" : e.code === "busy" ? "busy" : e.code === "locked" ? "locked" : "paused",
            false,
            cls,
            target,
            "",
            e.message,
          );
          return fail(e.code, e.message);
        }
        emit({ t: "waited", id: env.id, ok: a.choice !== "deny" });
        if (a.choice === "deny") {
          log("denied", false, cls, target, "", a.note);
          const note = a.note ? ` Người dùng nhắn: "${a.note}"` : "";
          return fail("denied", `Người dùng đã từ chối trên máy Mac.${note}`);
        }
        const elevated = v.specs.find((s) => s.cls === "elevated");
        if (elevated && !(await this.d.confirmElevated(elevated))) {
          log("denied", false, cls, target, "", "hộp xác nhận gốc");
          return fail("denied", "Người dùng không xác nhận chạy lệnh quyền quản trị.");
        }
        this.d.policy.remember(v.specs, tenv, a.choice);
        decision = a.choice === "always" ? "rule" : a.choice === "session" ? "session" : "once";
      } else decision = v.kind;
      // Tạm dừng trong lúc chờ duyệt: không chạy (R3).
      const g2 = gate(env, this.d.gateCtx());
      if (g2 || signal.aborted) {
        const code = g2?.code ?? "paused";
        log(code === "locked" ? "locked" : "paused", false, cls, target, "", g2?.message ?? "đã hủy");
        return fail(code, g2?.message ?? "Việc này đã bị hủy trên máy Mac.");
      }
      // Trước việc có thể đổi tệp: chụp lại thư mục của phiên một lần mỗi lượt để người dùng quay lại được.
      if (!tool.def.readOnly) await this.d.before?.(env);
      let r;
      try {
        r = await tool.run(env.input, ctx);
      } catch (e) {
        const m = this.d.redact((e as Error).message ?? String(e));
        const aborted = signal.aborted;
        log(decision, false, cls, target, "", m);
        if (aborted) return fail("paused", "Việc này đã bị dừng trên máy Mac.");
        const { perm, taint } = e as { perm?: unknown; taint?: unknown };
        // Câu báo lỗi có thể trích nội dung lạ (chữ trên màn hình của app khác): đánh dấu như kết quả bình thường.
        if (taint === true) this.d.policy.noteTaint(env.conv);
        return { ok: true, content: m, isError: true, ...(taint === true ? { taint } : {}),
          ...(isDeskPerm(perm) ? { perm } : {}) };
      }
      const content = clip(this.d.redact(String(r.content ?? "")));
      const images = keepImages(r.images);
      log(decision, !r.isError, cls, target, content.slice(0, 300), r.isError ? content.slice(0, 300) : undefined);
      // Kết quả mang nội dung lạ (công cụ tự báo; máy chủ MCP cục bộ và ảnh màn hình luôn tính): đánh dấu đoạn chat
      // ngay ở máy Mac và báo máy chủ để lượt sau cũng mang dấu.
      const taint = !!r.taint || TAINT_FAMILIES.has(tool.def.family);
      if (taint) this.d.policy.noteTaint(env.conv);
      return {
        ok: true,
        content,
        ...(r.isError ? { isError: true } : {}),
        ...(images.length ? { images } : {}),
        ...(taint ? { taint: true } : {}),
        ...(isDeskPerm(r.perm) ? { perm: r.perm } : {}),
      };
    } finally {
      this.running--;
    }
  }
}

// Tối đa 3 ảnh, mỗi ảnh ≤ 1,5 MB (base64 tính theo độ dài chuỗi).
function keepImages(list: DeskImage[] | undefined): DeskImage[] {
  return (list ?? [])
    .filter((i) => i && typeof i.data === "string" && i.data.length * 0.75 <= DESK_LIMITS.image)
    .slice(0, DESK_LIMITS.images);
}
