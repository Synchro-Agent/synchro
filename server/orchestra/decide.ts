// Có nên chia lượt này cho cả nhóm Orchestra không. Đây là hành vi mặc định của mọi lượt Tự động, nên quyết định phải
// rẻ: chỉ luật trên chữ và bộ định tuyến sẵn có (router.ts), không gọi model nào. Câu đơn giản ("2+2 bằng mấy", một câu
// dịch, câu trả lời ngắn) đi đúng đường cũ, không chậm thêm và không tốn thêm token. Chỉ chia khi việc tự nó có nhiều
// nhánh: tra cứu + viết, lấy số liệu + phân tích, nhiều phần việc liệt kê, so sánh nhiều đối tượng rồi viết kết luận,
// code nhiều phần, việc dài của Autopilot.
import "server-only";
import {
  difficulty, fold, isCrisis, isFollowUp, needsNoTools, splitAsk, taskOf, wantsImage, type RouteInput,
} from "../router";

// So khớp trên chữ đã bỏ dấu (fold) để người dùng gõ không dấu vẫn nhận ra. Vì vậy tránh từ mà khi bỏ dấu trùng với từ
// thông dụng khác ("dựng" thành "dung" như "dùng", "lập" thành "lap" như "lặp"): dùng cụm dài hơn.
const F = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${s})(?![\\p{L}\\p{N}])`, "iu");
// Nhánh tìm hiểu / lấy dữ liệu: chỉ động từ tìm hiểu rõ ràng. Danh từ chung ("dữ liệu", "nguồn", "số liệu", "thị
// trường", "data", "API") có ở rất nhiều câu viết code hay viết bài một lần ("hàm đọc dữ liệu từ CSV"), coi là nhánh
// tìm hiểu thì lượt đơn giản cũng phải chờ trưởng nhóm lập kế hoạch.
const RESEARCH = F([
  "tim hieu|nghien cuu|khao sat|tra cuu|thu thap|tong hop thong tin|so sanh|doi chieu",
  "tim (?:kiem )?(?:so lieu|thong tin|nguon)",
  "research|investigate|look up|gather|compare|comparison|survey|benchmark|find (?:data|statistics|sources)",
].join("|"));
// Nhánh tạo ra sản phẩm.
const PRODUCE = F([
  "viet|soan|lap ke hoach|lap bang|xay dung|thiet ke|dung trang|bao cao|slide|thuyet trinh|ke hoach|de xuat|bai viet",
  "tai lieu|trang web",
  "write|draft|build|create|design|prepare|report|deck|presentation|plan|proposal|article|blog post|website|document",
].join("|"));
// Nhánh kiểm tra.
const CHECK = F("kiem tra|ra soat|kiem chung|soat loi|fact[ -]?check|verify|double[ -]?check|proofread|review lai");
// Nối các phần việc: "rồi", "sau đó", "kèm", "then"…
const JOIN = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[
  "roi|sau do|tiep theo|cuoi cung|dong thoi|kem theo|ngoai ra",
  "then|after that|finally|and also|as well as|plus",
].join("|")})(?![\\p{L}\\p{N}])`, "giu");
const LIST = /^\s*(?:[-*•]|\d+[.)])\s+\S/gm;
// Code nhiều phần: nhiều tệp, frontend + backend, kèm kiểm thử / tài liệu.
const CODE_PARTS = F([
  "nhieu tep|nhieu file|frontend|backend|api|giao dien|database|co so du lieu|kiem thu|unit tests?|tests|tai lieu",
  "readme|migration|multi[- ]file",
].join("|"));
// Chỗ tách các đối tượng trong "so sánh A, B và C".
const ITEM_SEP = /,|;|(?<![\p{L}\p{N}])(?:va|voi|hoac|and|or|vs\.?|versus)(?![\p{L}\p{N}])/u;
const CODE_TASKS = new Set(["code", "build", "debug"]);
// Tín hiệu đủ mạnh để chia một mình. "research+produce" chỉ mạnh ở việc không phải code hay viết một lần (xem dưới).
const STRONG = new Set(["research+produce", "code-parts"]);

// "So sánh A, B và C": từ ba đối tượng trở lên.
const COMPARE = /(?<![\p{L}\p{N}])(?:so sanh|compare)(?![\p{L}\p{N}])([^.?!\n]{0,160})/iu;

/** Loại việc tự nó chỉ có một nhánh (trả lời một lần là xong). */
const ONE_SHOT = new Set(["chat", "qa", "language", "translate", "vision", "lookup", "summarize"]);

export type Split = { split: boolean; branches: string[] };
const NO: Split = { split: false, branches: [] };

/**
 * pool: số model dùng được (một model thì chia cũng không có ai khác nhận); autopilot: lượt của việc tự động chạy theo
 * lịch (không ai ngồi chờ, việc thường dài, nhiều bước). Lượt studio (thiết kế, slide, tài liệu) chia như mọi lượt:
 * thành viên chỉ chuẩn bị chất liệu, trưởng nhóm tạo sản phẩm (engine.ts STUDIO_PLAN). Lượt có ảnh chia như mọi
 * lượt khi chữ của yêu cầu tự có nhiều nhánh: chỉ trưởng nhóm thấy ảnh (nó phải đọc được ảnh, assign.ts pickTeam) và
 * làm phần cần ảnh lúc viết câu trả lời cuối; thành viên chỉ nhận các nhánh không cần ảnh (engine.ts IMAGE_PLAN).
 */
export function shouldSplit(q: RouteInput, o: { pool: number; autopilot?: boolean }): Split {
  if (o.pool < 2 || q.answeredAsk) return NO;
  if (needsNoTools(q) || isFollowUp(q) || isCrisis(q.text) || wantsImage(q.text)) return NO;
  const a = splitAsk(q.text);
  const ins = fold(a.ins).toLowerCase();
  if (ins.length < 40) return NO;
  const { score } = difficulty(q);
  const task = taskOf(q);
  const steps = (ins.match(JOIN)?.length ?? 0) + (a.ins.match(LIST)?.length ?? 0);
  if (score < 2 && !(o.autopilot && steps >= 1)) return NO;
  if (ONE_SHOT.has(task) && steps < 2) return NO;
  const why: string[] = [];
  const research = RESEARCH.test(ins), produce = PRODUCE.test(ins), check = CHECK.test(ins);
  // Code, viết một bài: tìm hiểu + viết thường vẫn là một việc một model làm xong ("tra cú pháp rồi viết hàm"), nên
  // chỉ là tín hiệu nhẹ. Việc viết có bước nối rõ ràng ("tìm hiểu… rồi viết báo cáo") thì mạnh; code luôn cần thêm
  // tín hiệu khác (nhiều phần code, nhiều bước, kiểm tra).
  // Lượt studio được bộ định tuyến xếp là "build" (dựng sản phẩm) dù không phải viết code: tìm hiểu + soạn ở đó là hai
  // nhánh thật như mọi việc viết.
  const coding = CODE_TASKS.has(task) && !q.studio;
  if (research && produce) {
    const light = coding || (task === "write" && steps < 1);
    why.push(light ? "research+produce:light" : "research+produce");
  }
  if (check && (produce || research)) why.push("check");
  if (steps >= 2) why.push(`steps:${steps}`);
  const cmp = COMPARE.exec(ins)?.[1] ?? "";
  const items = cmp ? cmp.split(ITEM_SEP).filter((x) => x.trim()).length : 0;
  if (items >= 3) why.push(`compare:${items}`);
  if (coding && score >= 4 && CODE_PARTS.test(ins)) why.push("code-parts");
  // Autopilot không tự là một tín hiệu: việc chạy theo lịch mỗi giờ / mỗi ngày mà chia thì mỗi lần chạy tốn lượt gói
  // và khóa chung gấp mấy lần, không ai ngồi chờ để thấy lợi. Nó chỉ nới ngưỡng độ khó ở trên; vẫn cần hai tín hiệu
  // độc lập như mọi lượt.
  // Một tín hiệu nhẹ thôi (chỉ có "kiểm tra", hay chỉ có hai bước nối) chưa đủ: cần hai tín hiệu, hoặc một tín hiệu
  // mạnh.
  const strong = steps >= 3 || why.some((w) => STRONG.has(w));
  return strong || why.length >= 2 ? { split: true, branches: why } : NO;
}

/**
 * Hạng trưởng nhóm cần cho lượt này (assign.ts pickTeam), quyết trước khi lập kế hoạch: trưởng nhóm viết cả kế hoạch
 * lẫn câu trả lời cuối nên phải biết ngay từ đầu, và hạng đó cũng là trần của cả nhóm. Việc khó (từ 3 điểm, đúng mốc
 * "khó" của bộ định tuyến) thì hạng mạnh nhất: trưởng nhóm chỉ tốn vài lời gọi, đáng hơn nhiều so với để model đó
 * làm nhân viên cho cả những việc nhỏ. Việc vừa thì hạng mạnh. Việc chạy theo lịch lặp lại nhiều lần, không ai chờ:
 * chỉ việc rất khó mới lấy hạn mức của hạng mạnh nhất.
 */
export const leadLevel = (q: RouteInput, autopilot = false): 2 | 3 =>
  (difficulty(q).score >= (autopilot ? 5 : 3) ? 3 : 2);

/**
 * Orchestra là cách Synchro trả lời ở mọi lượt có câu trả lời cho người dùng: mọi đoạn chat (thường, dự án, ẩn danh,
 * studio), Synchro Code không có workspace, cuộc gọi giọng nói, Autopilot, chọn tay model hay Tự động. Chỉ bỏ qua lời
 * gọi không phải câu trả lời: AI bên trong artifact (window.synchro.complete) và bàn trộn ngữ cảnh (chỉ ước lượng).
 * Có chia hay không vẫn do shouldSplit quyết: câu đơn giản chạy đúng một model như trước.
 */
export const orchOk = (body: Record<string, unknown>) => body.feature !== "artifact" && body.estimate !== true;
