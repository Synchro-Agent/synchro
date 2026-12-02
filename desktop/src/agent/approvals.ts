// Hàng chờ duyệt ở máy Mac (R8). Thẻ duyệt chỉ hiện ở view cục bộ app://local/approval/ hoặc hộp thoại gốc; câu trả lời
// phải mang "vé" ngẫu nhiên của thẻ, mà vé chỉ được gửi tới view cục bộ đó: trang web (kể cả bị XSS) và máy chủ không
// bao giờ thấy vé nên không tự bấm duyệt được. Lời gọi song song của cùng một lượt gộp vào một thẻ; câu trả lời chỉ áp
// cho đúng những mục view đã hiện cho người dùng (mục đến sau lúc view vẽ không bao giờ được duyệt theo).
import crypto from "node:crypto";
import type { CallEnvelope, DeskErr } from "../../../shared/desktop/protocol";
import type { PermSpec, RiskClass } from "../contracts";
import type { Choice } from "./policy";

export type CardItem = {
  id: string;
  tool: string;
  cls: RiskClass;
  title: string;
  detail: string;
  target: string;
  why: string;
  session: boolean;
  always: boolean;
};
export type CardView = {
  id: string;
  chat: string | null;
  turn: string;
  taint: boolean;
  items: CardItem[];
  expires: number;
  ticket: string;
  // Tăng mỗi khi thẻ có thêm mục: câu trả lời "cả thẻ" phải mang đúng số này.
  rev: number;
};
export type Answer = { choice: Choice; note?: string };
export class AskError extends Error {
  constructor(
    public code: DeskErr,
    message: string,
  ) {
    super(message);
  }
}

type Waiter = { item: CardItem; specs: PermSpec[]; done: (a: Answer | AskError) => void };
type Card = { view: CardView; waiters: Waiter[]; timer: NodeJS.Timeout };

export const isLocalSender = (url: string | undefined | null) =>
  typeof url === "string" && url.startsWith("app://local/");
const eq = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export type ApprovalsOpts = {
  show(card: CardView): void;
  hide(id: string): void;
  changed(n: number): void;
  max: number;
  waitMs: number;
};

export class Approvals {
  private cards = new Map<string, Card>();
  constructor(private o: ApprovalsOpts) {}

  count() {
    let n = 0;
    for (const c of this.cards.values()) n += c.waiters.length;
    return n;
  }
  /** Thẻ đang chờ, kèm vé: chỉ gửi cho view cục bộ. */
  pending(): CardView[] {
    return [...this.cards.values()].map((c) => c.view);
  }
  ask(env: CallEnvelope, tool: string, specs: PermSpec[], why: string, signal: AbortSignal): Promise<Answer> {
    if (this.count() >= this.o.max) {
      return Promise.reject(
        new AskError("busy", "Đang có quá nhiều việc chờ duyệt trên máy Mac. Đợi người dùng trả lời rồi thử lại."),
      );
    }
    if (signal.aborted) return Promise.reject(new AskError("paused", "Synchro Desktop vừa tạm dừng."));
    const item: CardItem = {
      id: crypto.randomBytes(6).toString("base64url"),
      tool,
      cls: specs[0].cls,
      title: specs
        .map((s) => s.title)
        .filter((t, i, a) => a.indexOf(t) === i)
        .join(" · "),
      detail: specs
        .map((s) => s.detail)
        .filter((t, i, a) => t && a.indexOf(t) === i)
        .join("\n\n")
        .slice(0, 20_000),
      target: specs
        .map((s) => s.target.label)
        .filter((t, i, a) => t && a.indexOf(t) === i)
        .join(", ")
        .slice(0, 500),
      why: why.slice(0, 600),
      session: specs.every((s) => s.session),
      always: specs.every((s) => s.always),
    };
    let card = [...this.cards.values()].find((c) => c.view.turn === env.turn && c.view.chat === env.conv);
    if (!card) {
      const id = crypto.randomBytes(8).toString("base64url");
      const view: CardView = {
        id,
        chat: env.conv,
        turn: env.turn,
        taint: env.taint,
        items: [],
        expires: Date.now() + this.o.waitMs,
        ticket: crypto.randomBytes(24).toString("base64url"),
        rev: 0,
      };
      card = { view, waiters: [], timer: setTimeout(() => this.expire(id), this.o.waitMs) };
      this.cards.set(id, card);
    }
    const c = card;
    c.view.taint ||= env.taint;
    c.view.items.push(item);
    c.view.rev++;
    return new Promise<Answer>((ok, no) => {
      const w: Waiter = { item, specs, done: (a) => (a instanceof AskError ? no(a) : ok(a)) };
      c.waiters.push(w);
      const stop = () =>
        this.settle(c.view.id, [item.id], new AskError("paused", "Synchro Desktop vừa tạm dừng nên việc này bị hủy."));
      signal.addEventListener("abort", stop, { once: true });
      this.o.show(c.view);
      this.o.changed(this.count());
    });
  }
  private settle(cardId: string, items: string[] | null, a: Answer | AskError) {
    const c = this.cards.get(cardId);
    if (!c) return;
    const hit = c.waiters.filter((w) => !items || items.includes(w.item.id));
    c.waiters = c.waiters.filter((w) => !hit.includes(w));
    c.view.items = c.view.items.filter((i) => c.waiters.some((w) => w.item.id === i.id));
    for (const w of hit) w.done(a);
    if (!c.waiters.length) {
      clearTimeout(c.timer);
      this.cards.delete(cardId);
      this.o.hide(cardId);
    } else this.o.show(c.view);
    this.o.changed(this.count());
  }
  private expire(id: string) {
    this.settle(id, null, new AskError("timeout", "Người dùng chưa trả lời thẻ duyệt trên máy Mac trong 10 phút."));
  }
  /**
   * Câu trả lời từ view cục bộ hay hộp thoại gốc. Sai vé thì bỏ qua (trả false): vé chỉ nằm ở view cục bộ.
   * items: đúng những mục view đã hiện; chỉ các mục đó được trả lời. Không có items thì là cả thẻ, và phải mang rev
   * của lần vẽ: thẻ đã có thêm mục từ lúc đó thì từ chối (trả false) để view vẽ lại.
   */
  answer(p: { id: string; ticket: string; choice: Choice; note?: string; items?: string[]; rev?: number }): boolean {
    const c = this.cards.get(String(p?.id ?? ""));
    if (!c || typeof p.ticket !== "string" || !eq(p.ticket, c.view.ticket)) return false;
    if (!["once", "session", "always", "deny"].includes(p.choice)) return false;
    const items = Array.isArray(p.items) ? p.items.map(String) : null;
    if (!items && p.rev !== c.view.rev) return false;
    // Thẻ không đưa lựa chọn "luôn" / "trong phiên" thì câu trả lời đó hạ xuống "chỉ lần này".
    for (const w of c.waiters.filter((x) => !items || items.includes(x.item.id))) {
      let choice: Choice = p.choice;
      if (choice === "always" && !w.item.always) choice = w.item.session ? "session" : "once";
      if (choice === "session" && !w.item.session) choice = "once";
      this.settle(c.view.id, [w.item.id], { choice, note: p.note ? String(p.note).slice(0, 1000) : undefined });
    }
    return true;
  }
  /** Tạm dừng hay khóa máy: hủy mọi thẻ (R3). */
  cancelAll(code: "paused" | "locked") {
    const msg =
      code === "locked"
        ? "Máy Mac vừa khóa nên việc chờ duyệt bị hủy."
        : "Synchro Desktop vừa tạm dừng nên việc này bị hủy.";
    for (const id of [...this.cards.keys()]) this.settle(id, null, new AskError(code, msg));
  }
}
