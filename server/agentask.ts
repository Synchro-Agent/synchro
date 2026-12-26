// Model hỏi người dùng ngay giữa lượt (công cụ ask_user): thẻ câu hỏi hiện trong hội thoại, lượt chờ như chờ duyệt, câu
// trả lời thành kết quả công cụ nên model làm tiếp trong đúng lượt đó. Gói gọi qua cầu nối MCP, khóa API gọi trong vòng
// lặp: cùng một công cụ. Không ai ngồi xem (việc chạy nền) thì trả lời ngay là tự chọn, không treo lượt.
import "server-only";
import { newAskId, waitAnswer, type Answer } from "./approvals";
import type { AgentEvent, ExtraTool } from "./agentcore";
import type { AskA, AskQ } from "../shared/types/agent";

export const ASK_NAME = "ask_user";
const MAX_Q = 3, MIN_OPT = 2, MAX_OPT = 6, LABEL = 120, NOTE = 200, OTHER = 2000;
// Ngắn hơn hạn chờ của cầu nối MCP (28 phút) và của lượt (30 phút không ai trả lời thì dừng): hết hạn mà không ai chọn
// thì model còn làm nốt được phần của nó, thay vì cả lượt bị dừng.
const WAIT_MS = Number(process.env.SYNCHRO_QUESTION_WAIT_MS) || 25 * 60_000;
export const ASK_NOTE = `<ask_user>
Khi có một lựa chọn làm đổi hẳn kết quả (công nghệ, phạm vi, phong cách, dữ liệu nào là thật) mà yêu cầu chưa nói và \
đoán sai phải làm lại nhiều, gọi ask_user rồi làm tiếp theo câu trả lời. Gộp các câu cần hỏi vào một lần, tối đa ${MAX_Q} \
câu, mỗi câu ${MIN_OPT}-${MAX_OPT} lựa chọn ngắn, phương án bạn khuyên đứng đầu; người dùng luôn gõ được ý khác. \
Không hỏi điều tự tìm được trong mã, không hỏi xin phép (Synchro tự hỏi khi cần duyệt), không viết câu hỏi thành chữ \
rồi dừng lượt khi gọi được công cụ này.
</ask_user>`;
const str = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const uniq = <T,>(xs: T[], key: (x: T) => string) => xs.filter((x, i) => xs.findIndex((y) => key(y) === key(x)) === i);

/** Câu hỏi model gửi, đã cắt theo giới hạn; null: không có câu nào hỏi được. */
export function cleanQuestions(v: unknown): AskQ[] | null {
  const qs = (Array.isArray(v) ? v : []).map((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const options = (Array.isArray(o.options) ? o.options : []).map((y) => {
      const r = (y && typeof y === "object" ? y : { label: y }) as Record<string, unknown>;
      const note = str(r.note, NOTE);
      return { label: str(r.label, LABEL), ...(note ? { note } : {}) };
    }).filter((y) => y.label);
    const note = str(o.note, NOTE);
    return { q: str(o.q, 300), ...(note ? { note } : {}), options: uniq(options, (y) => y.label).slice(0, MAX_OPT),
      ...(o.multi === true ? { multi: true } : {}) };
  }).filter((x) => x.q && x.options.length >= MIN_OPT).slice(0, MAX_Q);
  return qs.length ? qs : null;
}

/** Câu trả lời khớp với câu đã hỏi; chuỗi: chỗ chưa đúng để thẻ báo và chờ tiếp. */
export function cleanAnswers(qs: AskQ[], v: unknown): AskA[] | string {
  if (!Array.isArray(v) || v.length !== qs.length) return "Hãy trả lời đủ các câu hỏi.";
  const out = qs.map((q, i): AskA => {
    const o = (v[i] && typeof v[i] === "object" ? v[i] : {}) as Record<string, unknown>;
    const sent = Array.isArray(o.pick) ? o.pick : [];
    const pick = q.options.map((x) => x.label).filter((l) => sent.includes(l));
    const other = typeof o.other === "string" ? o.other.trim().slice(0, OTHER) : "";
    return { pick: q.multi ? pick : pick.slice(0, 1), ...(other ? { other } : {}) };
  });
  return out.every((a) => a.pick.length || a.other) ? out : "Hãy trả lời đủ các câu hỏi.";
}

const said = (a: AskA) => [...a.pick, ...(a.other ? [a.other] : [])].join("; ");
const SCHEMA = {
  type: "object", required: ["questions"], properties: { questions: { type: "array", minItems: 1, maxItems: MAX_Q,
    items: { type: "object", required: ["q", "options"], properties: {
      q: { type: "string", description: "Câu hỏi ngắn, cùng ngôn ngữ với người dùng" },
      note: { type: "string", description: "Một dòng vì sao cần chọn (không bắt buộc)" },
      options: { type: "array", minItems: MIN_OPT, maxItems: MAX_OPT, items: { type: "object", required: ["label"],
        properties: { label: { type: "string", description: "Lựa chọn, vài từ" },
          note: { type: "string", description: "Lựa chọn này khác ở chỗ nào, một dòng" } } } },
      multi: { type: "boolean", description: "Được chọn nhiều" } } } } },
};

export function askUser(o: {
  uid: string; sid: string | number; emit: (e: AgentEvent) => void; signal: AbortSignal; unattended: boolean;
}): { def: { name: string; description: string; input_schema: unknown }; run: ExtraTool["run"]; label: ExtraTool["label"] } {
  const text = (content: string, summary: string, is_error = false) => ({ content, summary, is_error });
  return {
    def: { name: ASK_NAME, description: "Hỏi người dùng chọn phương án rồi chờ câu trả lời ngay trong lượt này. Chỉ dùng "
      + "khi lựa chọn làm đổi kết quả và không tự tìm ra được; không dùng để xin phép.", input_schema: SCHEMA },
    label: () => "Hỏi bạn",
    run: async (input) => {
      const qs = cleanQuestions(input.questions);
      if (!qs) {
        return text(`Câu hỏi chưa hợp lệ: cần questions, mỗi câu có q và ${MIN_OPT}-${MAX_OPT} options khác nhau.`,
          "Câu hỏi chưa hợp lệ", true);
      }
      if (o.unattended) {
        return text("Lượt này chạy khi người dùng vắng mặt nên không ai trả lời được. Hãy tự chọn phương án hợp lý "
          + "nhất, làm tiếp, và ghi rõ ở cuối câu trả lời bạn đã chọn gì, vì sao.", "Không có ai trả lời");
      }
      const id = newAskId(), late = new AbortController();
      const timer = setTimeout(() => late.abort(), WAIT_MS);
      let picked: AskA[] = [];
      const check = (a: Answer) => {
        const r = cleanAnswers(qs, a.answers);
        if (typeof r === "string") return r;
        picked = r;
        return null;
      };
      // Chờ trước rồi mới hỏi, như chốt chặn duyệt: câu trả lời tới ngay cũng không lọt.
      const wait = waitAnswer(o.uid, id, AbortSignal.any([o.signal, late.signal]), check, String(o.sid));
      o.emit({ t: "question", id, qs });
      const a = await wait.finally(() => clearTimeout(timer));
      o.emit({ t: "answered", id, ...(a.ok ? { a: picked } : { skipped: true as const }) });
      if (a.ok) {
        const lines = qs.map((q, i) => `- ${q.q}\n  Người dùng chọn: ${said(picked[i])}`).join("\n");
        return text(`Người dùng đã trả lời:\n${lines}\nLàm tiếp theo các lựa chọn này, không hỏi lại.`,
          picked.map(said).join(" · ").slice(0, 160));
      }
      if (o.signal.aborted) return text("Người dùng đã dừng lượt.", "Đã dừng", true);
      if (late.signal.aborted) {
        return text("Người dùng chưa trả lời sau khi chờ khá lâu. Làm phần không phụ thuộc câu này; phần còn lại thì "
          + "chọn phương án an toàn, dễ đổi lại nhất và nói rõ bạn đã chọn gì.", "Chưa có câu trả lời");
      }
      return text("Người dùng bỏ qua câu hỏi: tự chọn phương án hợp lý nhất, làm tiếp và nói ngắn bạn đã chọn gì. "
        + "Không hỏi lại câu này.", "Đã bỏ qua");
    },
  };
}
