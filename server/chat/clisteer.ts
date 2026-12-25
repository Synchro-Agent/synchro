// Tin người dùng nhắn thêm khi lượt chạy bằng gói subscription (CLI) đang làm: đưa tới model ở bước kế tiếp, không
// đợi CLI viết xong cả câu trả lời (trước đây tin nằm chờ tới hết lượt của CLI, có khi vài phút, giao diện chỉ hiện
// "đang đọc").
// Ba đường, theo thứ tự:
// 1. Công cụ của Synchro đang chạy qua cầu nối MCP: tin đi kèm kết quả công cụ đó (bridgeCall → takeFollowups),
//    không làm gì ở đây.
// 2. CLI có kênh nhắn thêm giữa lượt (Codex app-server: turn/steer): gửi thẳng vào lượt đang chạy.
// 3. Còn lại, với CLI nối tiếp phiên được (Claude Code, Codex): cắt lượt đang chạy như vòng lặp khóa API cắt bước
//    đang viết; phần đã viết vào nhật ký làm việc, vòng lặp của routing.ts làm tiếp ngay trong cùng phiên với tin mới.
//    Antigravity: cắt được khi hook đã ghi conversationId (một bước MCP của lượt này đã chạy: model đã đọc yêu cầu).
//    Chưa ai kiểm trên CLI thật rằng agy bị giết giữa lượt vẫn giữ yêu cầu và các bước đã xong trong phiên, nên lần
//    làm tiếp gửi lại yêu cầu đang làm cùng tin nhắn thêm (replay). Grok chỉ báo mã phiên khi xong lượt và chưa kiểm
//    được `grok --resume` sau khi bị giết: không cắt, tin đọc khi CLI xong lượt (vẫn thêm vào việc đang làm).
//    Chỉ cắt khi model đang làm: CLI đang khởi động (chưa đọc tin) hay đang chạy công cụ dựng sẵn (tìm web) thì tin
//    chờ tới lúc đó xong; bước ẩn của Synchro (hold) thì tin chờ bước đó xong.
import "server-only";
import type { Inject } from "../ai/engine";
import {
  currentRun, deltaStep, inboxWaiting, inRun, liveNow, onInbox, progress, putBackInbox, takeInbox, turnSignal,
} from "../runs";

const SETTLE_MS = 2000;
const CUT_OK = new Set(["claude", "codex"]), CUT_KNOWN = new Set(["agy"]);
/** CLI đọc được tin nhắn thêm giữa lượt (kênh riêng, hay cắt rồi làm tiếp). Không thì tin chờ CLI xong bước. */
export const midTurn = (cli: string) => CUT_OK.has(cli) || CUT_KNOWN.has(cli);
export const followupBlock = (more: string[]) => `<user_followup>\n${more.join("\n\n")}\n</user_followup>`;
const REPLAY_HEAD = "<interrupted_request>";
/** Chữ của một tin người dùng (chuỗi hoặc khối nội dung); tệp đính kèm chỉ được nhắc tên, đã gửi ở lượt bị cắt. */
function userText(c: unknown): string {
  if (typeof c === "string") return c;
  if (!Array.isArray(c)) return "";
  const parts = c as { type?: string; text?: unknown; name?: unknown }[];
  const files = parts.filter((p) => p?.type !== "text").length;
  const text = parts.filter((p) => p?.type === "text").map((p) => String(p.text ?? "")).join("\n\n");
  return files ? `${text}\n\n[Kèm ${files} tệp đã gửi ở lượt này]` : text;
}
/**
 * Tin làm tiếp sau tin nhắn thêm. replay: lượt vừa bị cắt ở CLI chưa chắc đã ghi yêu cầu vào phiên (Antigravity), nên
 * gửi lại yêu cầu đang làm (tin người dùng cuối của prev) trước tin nhắn thêm; model đã làm bước nào thì không làm lại.
 */
export function followupFor(more: string[], prev: unknown[], replay: boolean): string {
  if (!replay) return followupBlock(more);
  const last = [...prev].reverse().find((m) => (m as { role?: string })?.role === "user") as { content?: unknown };
  const asked = userText(last?.content).trim();
  if (!asked) return followupBlock(more);
  // Lượt bị cắt cũng là lượt làm tiếp: yêu cầu gốc đã nằm trong đó, không bọc thêm lớp nữa.
  const head = asked.startsWith(REPLAY_HEAD) ? asked : `${REPLAY_HEAD}
Yêu cầu bạn đang làm thì bị ngắt để đọc tin nhắn thêm (nhắc lại phòng khi phiên chưa kịp ghi; bước nào đã xong, \
tệp nào đã tạo thì giữ nguyên, không làm lại):
${asked.replaceAll(REPLAY_HEAD, "").replaceAll("</interrupted_request>", "")}
</interrupted_request>`;
  return `${head}\n\n${followupBlock(more)}`;
}

export type CliSteer = {
  /** Tín hiệu cho một lần gọi CLI: nút Dừng của lượt, hoặc cắt vì tin nhắn thêm. Gọi trước mỗi lần chạy CLI. */
  arm: () => AbortSignal | undefined;
  /** Lần gọi CLI vừa xong (kể cả lỗi): tin tới sau lúc này được vòng lặp đọc ở lần làm tiếp. */
  idle: () => void;
  /** Lần gọi vừa rồi bị cắt vì tin nhắn thêm (không phải nút Dừng). */
  cut: () => boolean;
  /** Kênh nhắn thêm giữa lượt của CLI (TurnRequest.onInject). */
  onInject: (send: Inject | null) => void;
  /** Tiến độ của lần gọi CLI (SubTurn.onPhase). */
  onPhase: (p: "working" | "native") => void;
  /** CLI báo mã phiên của lần gọi này (SubTurn.onSession): từ lúc đó Antigravity / Grok cắt được mà không mất phiên. */
  onSession: (id: string) => void;
  /** Lần gọi vừa rồi bị cắt ở CLI chưa chắc giữ được yêu cầu trong phiên: lần làm tiếp gửi lại yêu cầu
   *  (followupFor). */
  replay: () => boolean;
  /** Bước ẩn đang chạy (Synchro tự kiểm rồi nhờ CLI sửa: bản sửa artifact, bộ slide, mẫu thiết kế): tin nhắn thêm chờ
   *  bước đó xong, không cắt, không gửi vào giữa bước. */
  hold: (on: boolean) => void;
  /** Tin chờ ghép vào lần làm tiếp: tin của kênh giữa lượt bị CLI từ chối, rồi tới hộp thư của lượt. */
  take: () => string[];
  /** Tin kênh giữa lượt đã nhận ở lần gọi vừa rồi: chạy lại ở phiên mới thì phải gửi kèm, phiên cũ bỏ đi là mất tin. */
  given: () => string[];
  /** Chờ lần gửi qua kênh giữa lượt đang dở có kết quả (CLI nhận hay từ chối), để không bỏ sót tin vừa gửi. */
  settle: () => Promise<void>;
  /** Hết lượt: thôi nghe; tin chưa tới được model quay về hộp thư (không mất). */
  close: () => void;
};

/** Hộp thư tin nhắn thêm của lượt: hộp của lượt chat (runs) hoặc của phiên Synchro Code (agentcore). */
export type SteerBox = {
  waiting: () => boolean;
  take: () => string[];
  /** Gọi f mỗi khi có tin mới; trả hàm gỡ. */
  listen: (f: () => void) => () => void;
  /** Kênh giữa lượt vừa nhận tin: đưa phần đã viết rồi tới tin nhắn thêm vào nhật ký, đúng thứ tự. */
  edge: (more: string[]) => void;
  /** Trả lại tin đã lấy mà chưa tới được model. */
  back?: (more: string[]) => void;
  /** Chạy f trong ngữ cảnh của lượt (tin tới từ yêu cầu HTTP khác). */
  within: <T>(f: () => T) => T;
};
function runsBox(say: (text: string) => void): SteerBox {
  const run = currentRun();
  return {
    waiting: inboxWaiting, take: takeInbox, listen: onInbox, within: (f) => inRun(run, f),
    back: putBackInbox,
    edge: (more) => { say(liveNow()); deltaStep(); for (const t of more) progress("steer", t); },
  };
}

/** say: đưa phần chữ đã viết của bước hiện tại vào nhật ký làm việc (sayOut của tools.ts). toolBusy: cầu nối đang
 *  chạy công cụ. box, stop: hộp thư và nút Dừng của lượt (mặc định: lượt chat đang chạy). */
export function cliSteer(
  cli: string, toolBusy: () => boolean, say: (text: string) => void, box?: SteerBox, stop0?: AbortSignal,
): CliSteer {
  const b = box ?? runsBox(say), stop = box ? stop0 : turnSignal();
  let ctl: AbortController | null = null, wasCut = false, send: Inject | null = null, held = false;
  // working: CLI đã đọc tin của lần gọi này (sự kiện đầu của model). Cắt trước lúc đó là bỏ phí lần khởi động CLI, và
  // CLI có thể chưa kịp ghi tin vào phiên. native: công cụ dựng sẵn của CLI đang chạy (tìm web): cắt là mất lần tìm.
  let working = false, native = false, known = false;
  let sending: Promise<void> | null = null;
  const carry: string[] = [];
  let given: string[] = [], closed = false;
  // Hết lượt mà còn tin CLI không nhận: trước đây tin nằm lại ở đây rồi mất theo lượt.
  const giveBack = () => { if (carry.length) b.within(() => b.back?.(carry.splice(0))); };
  // Tin tới từ yêu cầu HTTP của người gửi (hoặc nhịp đọc lệnh từ tiến trình khác), ngoài ngữ cảnh của lượt: mọi thao
  // tác chạy lại trong ngữ cảnh lượt (inRun) để progress / takeInbox ghi đúng lượt.
  const route = () => b.within(() => {
    if (!ctl || ctl.signal.aborted || stop?.aborted || held || toolBusy()) return;
    if (!carry.length && !b.waiting()) return;
    if (send && !carry.length) {
      // Tin tới trong lúc lần gửi trước còn chờ CLI trả lời: gửi tiếp ngay khi lần đó xong, không để tới hết lượt.
      sending ??= viaChannel(send).finally(() => { sending = null; route(); });
      return;
    }
    if (working && !native) cutNow();
  });
  const cuttable = () => CUT_OK.has(cli) || (CUT_KNOWN.has(cli) && known);
  const cutNow = () => { if (ctl && !ctl.signal.aborted && cuttable()) { wasCut = true; ctl.abort(); } };
  async function viaChannel(f: Inject) {
    const more = b.take();
    if (!more.length) return;
    // Chữ model đã viết trước tin nhắn thêm vào nhật ký trước, rồi mới tới tin của người dùng: khung chat hiện đúng
    // thứ tự. Engine báo lúc phần đó đã tới đủ (atEdge): tin model đang viết dở lúc CLI nhận tin vẫn được viết tiếp.
    let edged = false;
    const atEdge = () => b.within(() => {
      if (edged) return;
      edged = true;
      b.edge(more);
    });
    const ok = await f(followupBlock(more), atEdge).catch((e) => {
      console.warn("[clisteer]", (e as Error).message);
      return false;
    });
    if (ok) { given.push(...more); return; }
    await b.within(async () => {
      carry.push(...more);
      if (closed) return giveBack();
      // Kênh không nhận: cắt lượt rồi làm tiếp trong cùng phiên như CLI không có kênh (đợi CLI đọc xong tin như cắt).
      send = null;
      if (working && !native) cutNow();
    });
  }
  const off = b.listen(route);
  return {
    arm: () => {
      wasCut = false; working = false; native = false; known = false; given = [];
      ctl = new AbortController();
      return stop ? AbortSignal.any([stop, ctl.signal]) : ctl.signal;
    },
    idle: () => { ctl = null; send = null; },
    cut: () => wasCut,
    replay: () => wasCut && CUT_KNOWN.has(cli),
    onInject: (f) => { send = f; if (f) route(); },
    onPhase: (p) => {
      working = true;
      native = p === "native";
      if (!native) route();
    },
    onSession: (id) => {
      if (!id || known) return;
      known = true;
      route();
    },
    hold: (on) => { held = on; },
    take: () => [...carry.splice(0), ...b.take()],
    given: () => [...given],
    settle: async () => {
      if (!sending) return;
      let t: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([sending, new Promise<void>((ok) => { t = setTimeout(ok, SETTLE_MS); })]);
      clearTimeout(t);
    },
    close: () => { off(); closed = true; giveBack(); },
  };
}
