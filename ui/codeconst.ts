// Chế độ làm việc, bộ luật có sẵn và lời dặn model của Synchro Code: tách khỏi các thành phần
// giao diện (nặng) vì Cài đặt và
// không gian Code riêng (/code) cũng cần, và hai nơi gửi lượt phải dặn model y như nhau.
import type { AStep } from "./agentui";
export const MODES = [
  { k: "auto", label: "Tự động", short: "Tự động", desc: "Tự lập kế hoạch, viết code hay gỡ lỗi theo từng việc, và chuyển qua lại khi đang làm." },
  { k: "plan", label: "Architect / Plan", short: "Plan", desc: "Chỉ phân tích cấu trúc và lập kế hoạch, không viết code dài." },
  { k: "code", label: "Write / Code", short: "Code", desc: "Tập trung sinh code hoàn chỉnh, sẵn sàng chạy ngay." },
  { k: "debug", label: "Debug", short: "Debug", desc: "Đọc lỗi, truy nguyên nhân gốc và đề xuất cách sửa." },
] as const;
export const PRESETS = [
  { k: "next", label: "Next.js + Tailwind + TypeScript", rule: "Dùng Next.js App Router, Tailwind CSS và TypeScript strict. Ưu tiên Server Components, đặt tên file kebab-case." },
  { k: "vite", label: "React + Vite + TypeScript", rule: "Dùng React 19 function components + hooks, Vite, TypeScript strict, CSS Modules." },
  { k: "fastapi", label: "Python + FastAPI", rule: "Dùng Python 3.12, FastAPI, Pydantic v2, type hints đầy đủ, async/await." },
  { k: "express", label: "Node.js + Express", rule: "Dùng Node.js 20, Express, ES modules, xử lý lỗi bằng middleware tập trung." },
  { k: "go", label: "Go (net/http)", rule: "Dùng Go 1.22, net/http chuẩn, trả lỗi tường minh, không dùng global state." },
] as const;

export const MODE_SYS: Record<string, string> = {
  // Tự động: làm như một kỹ sư giàu kinh nghiệm, tự chọn và đổi giai đoạn theo diễn biến công việc.
  auto: [
    "Chế độ Tự động: tự quyết cách làm cho từng yêu cầu như một kỹ sư phần mềm giàu kinh nghiệm, " +
      "và chuyển giai đoạn bất cứ lúc nào công việc đòi hỏi.",
    "- Lập kế hoạch (plan): yêu cầu lớn, mơ hồ, chạm nhiều tệp hoặc cần chọn kiến trúc → nêu kế hoạch ngắn gọn " +
      "từng bước (dùng update_plan nếu có), rồi thực hiện ngay, không chờ hỏi lại trừ khi thật sự thiếu thông tin " +
      "quan trọng.",
    "- Viết code (code): việc đã rõ → viết code hoàn chỉnh, chạy được; có workspace thì sửa tệp và chạy thử để " +
      "chắc chắn.",
    "- Gỡ lỗi (debug): có lỗi, log, stack trace, test hỏng, hoặc chạy thử thấy sai → đọc kỹ lỗi, nêu các giả " +
      "thuyết theo khả năng, kiểm chứng, sửa nhỏ nhất, chạy lại để xác nhận đã hết lỗi.",
    "- Chuyển linh hoạt trong cùng một lượt: viết xong chạy thử thấy lỗi thì gỡ lỗi luôn; đang làm mà phát hiện " +
      "việc lớn hơn dự tính thì dừng lại lập kế hoạch rồi làm tiếp. Không dừng giữa chừng chỉ để hỏi xin chuyển " +
      "chế độ.",
    "- Mỗi khi bắt đầu hoặc đổi giai đoạn, đặt một dòng ẩn riêng đúng dạng <!-- mode:plan -->, <!-- mode:code --> " +
      "hoặc <!-- mode:debug --> ngay trước phần đó để giao diện hiện đúng giai đoạn.",
  ].join("\n"),
  plan: "Chế độ Architect/Plan: chỉ phân tích cấu trúc, đề xuất kế hoạch từng bước. TUYỆT ĐỐI không viết code dài " +
    "(tối đa vài dòng minh họa).",
  code: "Chế độ Write/Code: sinh code hoàn chỉnh, chạy được, kèm ghi chú ngắn.",
  debug: "Chế độ Debug: đọc kỹ lỗi/log. Trước hết liệt kê 3 giả thuyết nguyên nhân (xếp theo khả năng), rồi mới " +
    "đề xuất bản sửa nhỏ nhất.",
};
const DEBUG_RE = new RegExp([
  "lỗi|error|exception|traceback|stack ?trace|bug|crash|fail|không chạy|ko chạy|chạy sai|bị sai",
  "undefined is not|cannot read|segfault|panic|debug|sửa lỗi|fix",
].join("|"));
const PLAN_RE = new RegExp([
  "kế hoạch|lập kế hoạch|kiến trúc|thiết kế hệ thống|plan\\b|architect|roadmap|nên dùng|so sánh|phân tích",
  "đề xuất cách|cấu trúc dự án|how should|trade-?off|chiến lược",
].join("|"));
/** Giai đoạn mở đầu đoán từ yêu cầu (model vẫn tự đổi khi làm). */
export function guessMode(text: string, atts: { k?: string; text?: string }[] = []): "plan" | "code" | "debug" {
  const t = text.toLowerCase();
  if (atts.some((a) => a.k === "error") || DEBUG_RE.test(t)) return "debug";
  if (PLAN_RE.test(t) || (t.length > 600 && (t.match(/\n\s*[-*\d]/g)?.length ?? 0) >= 4)) return "plan";
  return "code";
}

// Việc agent đã làm ở một lượt cũ (đọc / sửa tệp, lệnh, trình duyệt): gửi kèm câu trả lời trong lịch sử, để model
// khác tiếp quản (chế độ Tự động đổi model giữa các câu) vẫn biết đã làm gì, không hỏi lại hay làm lại từ đầu.
export function workLog(steps?: AStep[]) {
  const ts = (steps ?? [])
    .filter((x): x is Extract<AStep, { k: "tool" }> => x.k === "tool" && x.name !== "update_plan").slice(-40);
  // Lựa chọn người dùng đã bấm giữa lượt cũng là lời của họ: lượt sau vẫn phải nhớ.
  const picked = (steps ?? []).filter((x): x is Extract<AStep, { k: "question" }> => x.k === "question" && !!x.a)
    .flatMap((x) => x.qs.map((q, i) => `- ${q.q} → ${[...(x.a?.[i]?.pick ?? []), x.a?.[i]?.other].filter(Boolean).join("; ")}`));
  const told = picked.length ? `\n\n<user_choices>\nNgười dùng đã chọn khi được hỏi ở lượt này:\n${picked.join("\n")}\n</user_choices>` : "";
  if (!ts.length) return told;
  const one = (v: unknown) => String(v).replace(/\s+/g, " ").slice(0, 140);
  const arg = (t: (typeof ts)[number]) => {
    const i = t.input;
    if (typeof i.path === "string") return ` ${one(i.path)}`;
    if (typeof i.command === "string") return ` \`${one(i.command)}\``;
    if (typeof i.url === "string") return ` ${one(i.url)}`;
    if (typeof i.pattern === "string") return ` "${one(i.pattern)}"`;
    return "";
  };
  const rows = ts.map((t) => `- ${t.name}${arg(t)} → ${t.ok === false ? "lỗi" : "xong"}` +
    `${t.diff ? ` (+${t.diff.add} −${t.diff.del})` : ""}${t.summary && !t.diff ? `: ${one(t.summary)}` : ""}`);
  return "\n\n<tool_activity>\nỞ lượt này đã dùng công cụ trong workspace (tóm tắt, không cần làm lại):\n" +
    `${rows.join("\n")}\n</tool_activity>${told}`;
}
