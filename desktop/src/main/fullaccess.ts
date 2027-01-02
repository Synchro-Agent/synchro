// Thẻ "Bật toàn quyền cho Levitate": hiện một lần cho mỗi máy, trong chính cửa sổ của app, và là nơi duy nhất đổi được
// mức Toàn quyền. Trang web chỉ xin được cho thẻ hiện lại, đọc mức đang có, và hạ xuống; trang, máy chủ và model không
// có đường nào bật thay người dùng. Phần luật ở lớp FullAsk không nhập electron để kiểm bằng node:test.
import type { DeskPhase } from "../../../shared/desktop/webapi";
import { isCodeKey } from "../chatkeys";
import type { FullPolicy, LocalIpc } from "../contracts";

/** Nút trên thẻ chỉ nhận sau chừng này kể từ lúc thẻ hiện: người dùng đang bấm dở ở trang không lỡ tay trúng thẻ. */
export const FULL_ARM_MS = 600;
/** Bấm "Để sau" rồi thì trang phải chờ chừng này mới xin hiện lại được. */
export const FULL_COOLDOWN_MS = 45_000;

/** short: người dùng đã bật trên máy này, chỉ đưa lại một phiên về Toàn quyền. */
export type FullCard = { short: boolean; chat: string | null };
export type FullAnswer = "ok" | "closed" | "early" | "behind" | "scripted";

const onLevitate = (path: string) => /^\/code(?:\/|$)/.test(path);

export class FullAsk {
  private card: FullCard | null = null;
  private shownAt = Infinity;
  private coolUntil = 0;

  current(): FullCard | null {
    return this.card;
  }

  /** Lần đầu: Levitate vừa mở trong app, máy đã nối, người dùng chưa được hỏi lần nào. */
  due(s: { path: string; phase: DeskPhase; full: boolean | null }): boolean {
    return !this.card && s.full === null && s.phase === "online" && onLevitate(s.path);
  }

  /** Vì sao không cho trang mở thẻ lúc này (null: mở được). */
  refusal(visible: boolean, now = Date.now()): "asking" | "hidden" | "cooldown" | null {
    if (this.card) return "asking";
    if (!visible) return "hidden";
    return now < this.coolUntil ? "cooldown" : null;
  }

  begin(card: FullCard): void {
    this.card = card;
    this.shownAt = Infinity;
  }

  /** Trang của thẻ vừa vẽ xong (cũng gọi lại khi thẻ được vẽ lại sau lúc mất mạng). */
  shown(now = Date.now()): void {
    this.shownAt = now;
  }

  /** Thẻ biến mất mà người dùng chưa trả lời (sang trang khác, đăng xuất): không tính là câu trả lời nào. */
  withdraw(): void {
    this.card = null;
  }

  /** Câu trả lời từ thẻ. Chỉ "ok" mới được làm theo, và lần trả lời đó đóng thẻ. */
  answer(on: boolean, by: { trusted: boolean; front: boolean }, now = Date.now()): FullAnswer {
    if (!this.card) return "closed";
    // "Để sau" chỉ siết lại nên không cần kiểm gì.
    if (on) {
      if (!by.trusted) return "scripted";
      if (!by.front) return "behind";
      if (now - this.shownAt < FULL_ARM_MS) return "early";
    }
    this.card = null;
    this.coolUntil = on ? 0 : now + FULL_COOLDOWN_MS;
    return "ok";
  }
}

export type FullHost = {
  ipc: LocalIpc;
  policy: FullPolicy;
  path(): string;
  phase(): DeskPhase;
  visible(): boolean;
  front(): boolean;
  /** Lớp phủ có thẻ còn trong cửa sổ không (màn hình chào có thể vừa thay chỗ nó). */
  showing(): boolean;
  /** Đặt hay gỡ lớp phủ có thẻ trong cửa sổ chính; false: đang có lớp phủ khác (màn hình chào), để lần sau. */
  overlay(on: boolean): boolean;
};

const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const codeChat = (p: unknown): string | null => {
  const c = obj(p).chat;
  return isCodeKey(c) ? (c as string) : null;
};

export class FullAccess {
  private readonly ask = new FullAsk();
  private waiting: ((on: boolean) => void) | null = null;
  private last = "";

  constructor(private readonly h: FullHost) {
    const { ipc, policy } = h;
    ipc.handle("policy:full.card", ["fullaccess"], () => {
      this.ask.shown();
      const c = this.ask.current();
      return { short: !!c?.short, asking: policy.state(null).mode !== "auto" };
    });
    ipc.handle("policy:full", ["fullaccess"], (p) => {
      const o = obj(p);
      return this.answer(o.on === true, o.trusted === true);
    });
    ipc.handle("desk:machine.state", ["web"], (p) => policy.state(codeChat(p)));
    ipc.handle("desk:machine.lower", ["web"], (p) => {
      const chat = codeChat(p);
      if (chat) {
        policy.lower(chat);
        // Mức chung của máy không đổi nên sync() không thấy gì: tự báo, không thì trang vẫn ghi Toàn quyền.
        this.changed();
      }
      return policy.state(chat);
    });
    ipc.handle("desk:machine.ask", ["web"], (p) => this.request(codeChat(p)));
    ipc.handle("desk:machine.off", ["web"], () => {
      policy.set(false, null);
      return policy.state(null);
    });
  }

  asking(): boolean {
    return this.ask.current() !== null;
  }

  /** Gọi mỗi khi trạng thái của máy hay trang đổi: tới lúc thì hiện thẻ lần đầu, và báo trang khi mức quyền đổi. */
  sync(): void {
    const st = this.h.policy.state(null);
    if (this.asking() && (!onLevitate(this.h.path()) || !this.h.showing())) this.withdraw();
    if (this.ask.due({ path: this.h.path(), phase: this.h.phase(), full: st.granted })) {
      this.open({ short: false, chat: null });
    }
    const now = JSON.stringify(st);
    if (now === this.last) return;
    this.last = now;
    this.changed();
  }

  private withdraw(): void {
    this.ask.withdraw();
    if (this.h.showing()) this.h.overlay(false);
    this.waiting?.(false);
    this.waiting = null;
  }

  private changed(): void {
    this.h.ipc.send("web", "desk:onMachine", null);
  }

  private open(card: FullCard): boolean {
    this.ask.begin(card);
    if (this.h.overlay(true)) return true;
    this.ask.withdraw();
    return false;
  }

  /** Trang xin hiện thẻ. Trả về mức thật sau khi người dùng trả lời; đang ở Toàn quyền rồi thì không hỏi lại. */
  private async request(chat: string | null): Promise<boolean> {
    const s = this.h.policy.state(chat);
    if (s.full) return true;
    const why = this.ask.refusal(this.h.visible());
    if (why) {
      console.warn(`[full] trang xin thẻ Toàn quyền, chưa hỏi: ${why}`);
      return false;
    }
    if (!this.open({ short: s.granted === true, chat })) return false;
    return new Promise<boolean>((done) => {
      this.waiting = done;
    });
  }

  private answer(on: boolean, trusted: boolean): FullAnswer {
    const card = this.ask.current();
    const r = this.ask.answer(on, { trusted, front: this.h.front() });
    if (r !== "ok") {
      if (r !== "closed") console.warn(`[full] bỏ qua câu trả lời của thẻ: ${r}`);
      return r;
    }
    // "Để sau" ở thẻ ngắn chỉ giữ nguyên mức của phiên, không bỏ quyền đã cấp cho máy.
    if (on || !card?.short) this.h.policy.set(on, card?.chat ?? null);
    this.h.overlay(false);
    this.waiting?.(on);
    this.waiting = null;
    this.changed();
    return r;
  }
}
