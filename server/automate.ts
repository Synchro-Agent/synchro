// Autopilot: (1) lời giao việc bằng câu thường → kế hoạch việc tự động (tên, lịch, trình duyệt, hướng dẫn chi tiết cho
// model chạy nền), người dùng xem / sửa rồi tạo; (2) người dùng duyệt đề xuất của việc tự động → Synchro làm: tạo
// skill, làm hành động đã duyệt (lượt chạy riêng, kết quả vào Autopilot), cho phép trang web, gọi công cụ connector để
// "hỏi trước" với đúng tham số đã đề xuất.
import "server-only";
import JSZip from "jszip";
import { audit, isAdmin, type UserRow } from "./authstore";
import { quickCall } from "./ai/anymodel";
import { looseObject } from "./loosejson";
import { allowSite } from "./codestore";
import { heldTitle, prepareHeld, runHeld } from "./heldrun";
import type { HeldCall } from "../shared/sendcard";
import { removeSkill, saveSkill } from "./skillstore";
import { publishSkill } from "./plugins";
import { can } from "./authstore";
import {
  ACTION_SENT, claimProposal, cleanBrowser, cleanEngine, cleanSchedule, getProposal, localTime, renameProposal,
  runApproved, SEND_CUT, settleProposal, TaskError, type BrowserPref, type Engine, type Proposal, type Schedule,
} from "./tasks";

// ---------------------------------------------------------------- lời giao việc → kế hoạch
export type Plan = { title: string; prompt: string; schedule: Schedule; browser: BrowserPref; engine: Engine; approvals: string[]; needs: string[] };
const PLAN = `<automation_plan>
Người dùng giao một việc cho Autopilot để Synchro tự làm ở nền theo lịch (máy chủ của Synchro chạy, người dùng không \
ngồi xem, máy họ có thể đang tắt; kết quả thành một đoạn chat để họ hỏi tiếp). Chuyển lời giao việc thành kế hoạch.
Trả về đúng một JSON, không gì khác:
{"title":"…","schedule":{"kind":"once|hourly|daily|weekdays|weekly|cron","time":"HH:MM","weekday":1,"every":1,\
"at":"YYYY-MM-DDTHH:MM","cron":"phút giờ ngày tháng thứ"},"engine":"chat|code","browser":"auto|synchro|user",\
"prompt":"…","approvals":["…"],"needs":["…"]}
- title: tên ngắn (tối đa 8 từ), cùng ngôn ngữ người dùng.
- schedule: theo lời người dùng. "Mỗi ngày" không nói giờ thì 08:00. Giá cổ phiếu, chứng khoán, tỷ giá: weekdays (thứ \
Hai–thứ Sáu) trừ khi người dùng nói khác. weekly: weekday 0 = Chủ nhật … 6 = Thứ Bảy. hourly: every = số giờ giữa hai \
lần (1–12). "Một lần", "ngay bây giờ": once không có at. Một lần vào một lúc cụ thể ("9h sáng mai", "20:00 ngày \
30/11"): once kèm at là giờ địa phương YYYY-MM-DDTHH:MM, tính từ "Bây giờ" bên dưới. Lịch không có trong các loại trên \
(hằng tháng, vài ngày cố định trong tuần, nhiều giờ trong ngày): cron 5 trường theo giờ địa phương, trường phút là một \
số (ví dụ "0 9 1 * *" là 9:00 ngày 1 hằng tháng, "30 8,17 * * 1-5" là 8:30 và 17:30 từ thứ Hai tới thứ Sáu).
- engine: "code" khi việc phải làm trên mã nguồn / repo (sửa code, chạy lệnh, cập nhật thư viện, chạy kiểm thử, \
commit, mở pull request, sửa lỗi CI…): chạy bằng Levitate trong workspace riêng; còn lại "chat" (tra cứu, tổng hợp, \
phân tích, trình duyệt, connector, skill, chạy code ngắn).
- browser: "user" chỉ khi việc cần tài khoản người dùng đã đăng nhập (email, mạng xã hội, tài khoản chứng khoán, trang nội bộ…); còn lại "auto".
- prompt: hướng dẫn chi tiết, đủ để một trợ lý khác tự làm mà không cần hỏi lại, viết bằng ngôn ngữ người dùng: mục \
tiêu; nguồn nên tra (trang cụ thể nếu biết); các bước; tiêu chí chọn lọc / đánh giá; định dạng kết quả (tóm tắt trước, \
bảng nếu hợp, nguồn ở cuối); so sánh với lần chạy trước. Có gửi ra ngoài (thư, tin nhắn, bài đăng, lịch mời): ghi rõ \
gửi cho ai, qua đâu, nội dung gồm gì; không dặn hỏi lại hay tạo đề xuất, máy chủ tự giữ lại chờ duyệt khi cần. Tạo \
skill, giao dịch, xóa dữ liệu: dặn gửi đề xuất bằng autopilot_propose thay vì tự làm.
- approvals: các việc sẽ chờ người dùng duyệt, kể cả mỗi thứ gửi ra ngoài (ví dụ "Gửi thư báo giá", "Tạo skill từ repo \
được chọn"); [] nếu không có.
- needs: điều kiện cần có để chạy tốt (ví dụ "Bật Điều khiển trình duyệt", "Kết nối Gmail"); [] nếu không có.
</automation_plan>`;
const strs = (x: unknown, n: number) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string" && !!v.trim()).map((v) => v.trim().slice(0, 160)).slice(0, n) : []);
// Đoán lịch từ lời giao việc khi model không cho lịch dùng được. Có chữ chỉ việc lặp lại thì là việc lặp lại, kể cả khi
// lời giao còn nhắc tới "ngày mai" ("mỗi tối báo lịch ngày mai").
const REPEAT = new RegExp("(?<![\\p{L}])(?:mỗi|hằng|hàng (?:ngày|tuần|tháng|giờ|sáng|tối)|định kỳ|theo dõi|every|each"
  + "|daily|weekly|monthly|hourly|weekdays?)(?![\\p{L}])", "iu");
const NOW = /(?<![\p{L}])(?:ngay bây giờ|làm ngay|chạy ngay|ngay lập tức|right now|immediately)(?![\p{L}])/iu;
const ONCE = new RegExp("(?<![\\p{L}])(?:một lần|1 lần|sáng mai|trưa mai|chiều mai|tối mai|ngày mai|ngày kia|hôm nay"
  + "|(?:sáng|trưa|chiều|tối|đêm) nay|lát nữa|once|one[- ]time|tomorrow|today|tonight)(?![\\p{L}])"
  + "|(?<!\\d)\\d{1,2}\\/\\d{1,2}(?!\\d)|(?:ngày|on) \\d{1,2} tháng \\d{1,2}", "iu");
/** Lịch của kế hoạch. at để trống ("") nghĩa là việc một lần vào một lúc chưa rõ: form mở ra với ô ngày trống để người
 *  dùng chọn. Không đoán giờ và không để thành chạy ngay: cả hai đều làm việc vào lúc người dùng không định. */
export function planSchedule(x: unknown, text: string, tz: string): Schedule {
  const o = (x && typeof x === "object" ? x : {}) as Partial<Schedule>;
  const s = cleanSchedule({ ...o, tz });
  if (s.kind === o.kind) {
    return s.kind === "once" && !s.at && typeof o.at === "string" && o.at.trim() ? { ...s, at: "" } : s;
  }
  const one = !REPEAT.test(text) && (NOW.test(text) ? {} : ONCE.test(text) ? { at: "" } : null);
  return one ? { kind: "once", ...one, tz: s.tz } : cleanSchedule({ kind: "daily", time: "08:00", tz });
}
/** Lời giao việc → kế hoạch. Model không trả lời được (model: null) thì dựng kế hoạch tối thiểu từ chính lời giao việc,
 *  form báo để người dùng kiểm tra lịch. */
export async function planAutomation(user: UserRow, text: string, tz: string): Promise<{ plan: Plan; model: string | null }> {
  const t = text.trim().slice(0, 4000);
  if (!t) throw new TaskError("Hãy viết việc bạn muốn Synchro tự làm.");
  const base: Plan = { title: t.replace(/\s+/g, " ").split(" ").slice(0, 8).join(" ").slice(0, 120), prompt: t,
    schedule: planSchedule(null, t, tz), browser: "auto", engine: "chat", approvals: [], needs: [] };
  // Tài khoản chưa được dùng Synchro Code thì việc về mã nguồn vẫn chạy bằng chat (chạy code, connector GitHub nếu có).
  const codeOk = can(user, "code");
  try {
    const { text: out, model } = await quickCall(user, PLAN, `Việc cần tự động hóa:\n${t}\n\nBây giờ: ${localTime(cleanSchedule({ tz }).tz, Date.now())} (${tz})`, { maxTokens: 2000, job: "automate" });
    // JSON sai cú pháp nhẹ vẫn đọc được (loosejson.ts): một dấu phẩy từng làm mất cả kế hoạch.
    const j = looseObject(out, ["prompt", "schedule"]);
    if (!j) throw new Error("no json");
    const prompt = typeof j.prompt === "string" && j.prompt.trim() ? j.prompt.trim().slice(0, 8000) : base.prompt;
    return {
      model,
      plan: {
        title: typeof j.title === "string" && j.title.trim() ? j.title.trim().slice(0, 120) : base.title, prompt,
        schedule: planSchedule(j.schedule, t, tz), browser: cleanBrowser(j.browser),
        engine: codeOk ? cleanEngine(j.engine) : "chat",
        approvals: strs(j.approvals, 6), needs: strs(j.needs, 6),
      },
    };
  } catch (e) {
    if (e instanceof TaskError) throw e;
    console.warn("[automate] dùng kế hoạch tối thiểu:", (e as Error).message);
    return { plan: base, model: null };
  }
}

// ---------------------------------------------------------------- duyệt đề xuất
/** scope "org" (quản trị viên): skill đã duyệt vào "Thư viện cho mọi người" thay vì Skill của bạn. */
type Edits = { skill_md?: unknown; instructions?: unknown; scope?: unknown; input?: unknown };
const MOVED = "Mục này vừa đổi ở nơi khác. Xem lại rồi bấm.";
/** Người dùng bấm Gửi một lời gọi bị giữ. Kiểm hết những gì kiểm được, rồi giành mục (chỉ một lần bấm giành được), rồi
 *  mới gọi. Từ lúc giành tới lúc ghi kết quả mà có gì hỏng thì ghi "không rõ đã gửi chưa", không bao giờ trả về chờ
 *  duyệt: người dùng sẽ bấm Gửi lần nữa mà không biết lần đầu đã tới nơi. */
async function sendHeld(user: UserRow, p: Proposal, edit: unknown, seen: number | null) {
  const call = prepareHeld(user, p.payload as HeldCall, edit);
  if (!claimProposal(user.id, p.id, "running", seen)) throw new TaskError(MOVED, 409);
  const claim = getProposal(user.id, p.id)?.decidedAt ?? null;
  const settle = (status: Proposal["status"], text: string, next: HeldCall) => {
    const wrote = settleProposal(user.id, p.id, status, text, next, claim);
    if (!wrote) console.warn(`[automate] mục ${p.id} đã được bấm lần nữa, bỏ kết quả muộn: ${status}`);
    return wrote;
  };
  if (call.edited && edit !== undefined) {
    audit("tool_args_edited", { actor: user, detail: JSON.stringify({ tool: call.tool, proposal: p.id }) });
  }
  try {
    const r = await runHeld(user, call), next = r.call ?? call;
    if (settle(r.status, r.text, next) && next !== p.payload) renameProposal(user.id, p.id, heldTitle(next));
  } catch (e) {
    console.error(`[automate] gửi mục ${p.id} bị ngắt:`, e);
    settle("unsure", `${SEND_CUT} (${(e as Error).message})`, call);
  }
  return { proposal: getProposal(user.id, p.id)! };
}
/** seen: decidedAt của bản mà màn hình người bấm đang hiện. Lời gọi bị giữ đã từng được quyết thì bắt buộc phải có, để
 *  một cú bấm muộn trên bản cũ không gửi thêm lần nữa.
 *  Người dùng duyệt / bỏ qua một đề xuất. Duyệt thì làm ngay; lỗi (vd. SKILL.md đã sửa sai) thì đề xuất trở lại
 *  "chờ duyệt" để sửa và thử lại. */
export async function decideProposal(user: UserRow, id: string, decision: "approve" | "reject", edits: Edits = {},
  seen?: number | null): Promise<{ proposal: Proposal; run?: string }> {
  const p = getProposal(user.id, id);
  if (!p) throw new TaskError("Không tìm thấy đề xuất.", 404);
  // Đã duyệt mà công cụ báo lỗi: người dùng thử lại hay bỏ qua được, không kẹt ở trạng thái lỗi.
  if (!["pending", "failed", "unsure"].includes(p.status)) throw new TaskError(p.status === "running" ? "Đề xuất này đang được thực hiện." : "Đề xuất này đã được xử lý.", 409);
  if (decision === "reject") {
    if (!claimProposal(user.id, id, "rejected", seen)) throw new TaskError(MOVED, 409);
    return { proposal: getProposal(user.id, id)! };
  }
  if (p.kind === "tool") return sendHeld(user, p, edits.input, seen ?? null);
  if (!claimProposal(user.id, id, "running", seen)) throw new TaskError(MOVED, 409);
  const pl = p.payload;
  try {
    if (p.kind === "skill") {
      const md = typeof edits.skill_md === "string" && edits.skill_md.trim() ? edits.skill_md : String(pl.skill_md ?? "");
      const files = (Array.isArray(pl.files) ? pl.files : []) as { path: string; content: string }[];
      let name = "SKILL.md", buf: Buffer = Buffer.from(md);
      if (files.length) {
        const z = new JSZip();
        z.file("skill/SKILL.md", md);
        for (const f of files) z.file(`skill/${f.path}`, f.content);
        name = "skill.zip"; buf = await z.generateAsync({ type: "nodebuffer" });
      }
      const r = await saveSkill(user.id, name, buf, { enabled: true });
      if (edits.scope === "org") {
        if (!isAdmin(user)) throw new TaskError("Chỉ quản trị viên thêm được skill vào thư viện cho mọi người.", 403);
        await publishSkill(r.skill, { name: user.full_name || user.name || user.email });
        await removeSkill(user.id, r.skill.name);
      }
      settleProposal(user.id, id, "done", edits.scope === "org" ? `Đã tạo skill ${r.skill.name} và thêm vào thư viện cho mọi người.` : `${r.created ? "Đã tạo skill" : "Đã cập nhật skill"} ${r.skill.name} và bật để dùng.`, md !== pl.skill_md ? { ...pl, skill_md: md, name: r.skill.name } : undefined);
      return { proposal: getProposal(user.id, id)! };
    }
    if (p.kind === "action") {
      const instructions = typeof edits.instructions === "string" && edits.instructions.trim() ? edits.instructions.trim().slice(0, 8000) : String(pl.instructions ?? "");
      const run = await runApproved(user.id, p.task, p.title, instructions, Array.isArray(pl.allow) ? (pl.allow as unknown[]).filter((x): x is string => typeof x === "string") : []);
      settleProposal(user.id, id, "done", ACTION_SENT, { ...pl,
        instructions, run });
      return { proposal: getProposal(user.id, id)!, run };
    }
    if (pl.act) {
      settleProposal(user.id, id, "done", `Việc này bấm và gõ được trên ${pl.host} từ lần chạy tới.`);
      return { proposal: getProposal(user.id, id)! };
    }
    allowSite(user.id, String(pl.host ?? ""));
    settleProposal(user.id, id, "done", `Đã cho phép ${pl.host}. Các lần chạy sau dùng được trang này.`);
    return { proposal: getProposal(user.id, id)! };
  } catch (e) {
    // Làm không được: trả đề xuất về "chờ duyệt" kèm lỗi để người dùng sửa (vd. SKILL.md) và duyệt lại.
    settleProposal(user.id, id, "pending", `Lỗi: ${(e as Error).message}`);
    if (e instanceof TaskError) throw e;
    throw new TaskError((e as Error).message, 422);
  }
}
