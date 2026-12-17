// Tự động chuyển model giữa chừng khi model trước đã làm việc có tác dụng (partialWork: gửi thư, ghi connector, thao
// tác trên trang). Chạy lại nguyên yêu cầu sẽ làm những việc đó hai lần, nên trước đây Tự động dừng hẳn và báo lỗi.
// Giờ model sau nhận khối bàn giao: các bước đã làm (dấu vết công cụ), tệp đã tạo, phần trả lời đã viết, và được dặn
// chỉ làm tiếp phần còn lại. Khối là dữ liệu đính vào tin nhắn mới nhất (như kết quả Orchestra), không phải chữ người
// dùng gõ: có thể chứa chữ của trang web nên lượt bàn giao chạy với quyền ghi bị hạ (untrusted).
import "server-only";
import { stalled } from "../stall";

export const HANDOFF_TAG = "synchro_handoff";
type Step = { name?: unknown; label?: unknown; status?: unknown; summary?: unknown };
export type Carry = { text: string; files: unknown[]; trace: Step[]; by: string; why: string };

// Chữ bên trong không được đóng khối sớm rồi viết tiếp như lời của Synchro.
const plain = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").replace(/<\/?synchro_handoff/gi, "‹tag")
  .slice(0, max);

/** Khối bàn giao cho model làm tiếp. */
export function handoffBlock(c: Carry): string {
  const steps = c.trace.slice(-40).map((t, i) =>
    `${i + 1}. ${plain(t.label || t.name, 80)} [${plain(t.status, 20)}]: ${plain(t.summary, 240)}`);
  const files = c.files.map((f) => plain((f as { name?: unknown })?.name, 120)).filter(Boolean);
  return [
    `<${HANDOFF_TAG}>`,
    `Model trước (${plain(c.by, 60)}) ${plain(c.why, 80)} khi đang làm yêu cầu ở trên và đã làm được một phần.`,
    "Làm tiếp phần còn lại. Không làm lại bước đã xong, nhất là bước có tác dụng (gửi thư, ghi vào connector,"
      + " thao tác trên trang web, tạo lịch…): nếu cần chắc chắn thì kiểm tra bằng cách chỉ đọc. Tệp đã tạo vẫn còn,"
      + " dùng lại được.",
    steps.length ? `Các bước đã làm:\n${steps.join("\n")}` : "Chưa có bước công cụ nào được ghi lại.",
    files.length ? `Tệp đã giao cho người dùng: ${files.join(", ")}` : "",
    c.text.trim() ? `Phần trả lời đã viết (người dùng đã thấy):\n${plain(c.text, 4000)}` : "",
    `</${HANDOFF_TAG}>`,
  ].filter(Boolean).join("\n");
}
// Chữ đã viết dài từ mốc này là một phần câu trả lời thật: model sau viết tiếp, không viết lại từ đầu.
const KEEP_TEXT = 400;
/**
 * Phần đã làm của một lượt lỗi, hay null khi chưa có gì đáng giữ (model sau làm lại từ đầu như thường). Lời dẫn "Mình
 * sẽ…" không phải phần trả lời: bỏ, không để nó đứng đầu câu trả lời cuối.
 */
export function carryOf(
  j: { text?: unknown; files?: unknown; trace?: unknown; partialWork?: unknown; partial?: unknown },
  by: string, why: string,
): Carry | null {
  const said = String(j.text ?? "").trim(), text = stalled(said) ? "" : said;
  const files = Array.isArray(j.files) ? j.files : [], trace = (Array.isArray(j.trace) ? j.trace : []) as Step[];
  const worth = j.partialWork || trace.length || files.length || text.length >= KEEP_TEXT || (j.partial && text);
  return worth ? { text, files, trace, by, why } : null;
}
/**
 * Model làm tiếp cũng lỗi sau khi đã làm thêm một phần: cộng dồn vào phần bàn giao, để model kế tiếp thấy mọi bước đã
 * làm và câu trả lời cuối giữ chữ của mọi model, không chỉ của model đầu tiên.
 */
export function addCarry(c: Carry | null, n: Carry): Carry {
  if (!c) return n;
  const text = [c.text.trim(), n.text.trim()].filter(Boolean).join("\n\n");
  const by = c.by.split(", ").includes(n.by) ? c.by : `${c.by}, ${n.by}`;
  return { text, files: [...c.files, ...n.files], trace: [...c.trace, ...n.trace], by, why: n.why };
}
/** Ghép phần của model trước vào kết quả của model làm tiếp: tệp, dấu vết công cụ, chữ đã viết. */
export function mergeCarry(j: Record<string, unknown>, c: Carry): Record<string, unknown> {
  const text = [c.text.trim(), String(j.text ?? "").trim()].filter(Boolean).join("\n\n");
  const files = [...c.files, ...(Array.isArray(j.files) ? j.files : [])];
  const trace = [...c.trace, ...(Array.isArray(j.trace) ? j.trace : [])];
  return { ...j, text, ...(files.length ? { files } : {}), ...(trace.length ? { trace } : {}) };
}
