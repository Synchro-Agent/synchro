// Orchestra trong Synchro Code (lượt /api/agent, việc Autopilot chạy bằng Code, tự sửa pull request): việc có nhiều
// nhánh độc lập thì các model khác làm từng nhánh, model của lượt (người dùng chọn hay Tự động chọn) là trưởng nhóm và
// là người DUY NHẤT sửa workspace. Thành viên chỉ đọc một bản tóm mã nguồn (chỉ đọc) và nộp bản vá; Synchro kiểm các
// bản vá bằng git apply --check (không ghi gì) theo thứ tự rồi đưa cho trưởng nhóm áp bằng công cụ sửa tệp của nó, qua
// đúng chế độ quyền của phiên. Hai nhánh vì thế không bao giờ ghi cùng một workspace một lúc.
import "server-only";
import type { UserRow } from "./authstore";
import type { AgentEvent } from "./agentcore";
import type { RouteInput } from "./router";
import { codeModels } from "./codemodels";
import { exec, shq } from "./workspace";
import { orchestraTurn, shouldSplit, withTeam, type OrchTurn } from "./orchestra";
import { checkPatches, missingAfter } from "./orchestra/patches";

type Msg = { role: string; content: unknown };
// Mã nguồn gửi cho thành viên: đủ để viết bản vá khớp tệp mà không đẩy cả repo vào mỗi lời gọi.
const SRC_MAX = 24_000;
const FILE_MAX = 8000;
const LIST_MAX = 300;

/** Đường dẫn trong yêu cầu có trong repo (theo git ls-files hay tên tệp), tối đa 6 tệp. */
export function namedFiles(ask: string, files: string[]): string[] {
  const words = new Set((ask.match(/[\w./-]+\.[A-Za-z0-9]{1,8}\b/g) ?? []).map((w) => w.replace(/^\.\//, "")));
  const hit = files.filter((f) => words.has(f) || words.has(f.split("/").pop() ?? ""));
  return [...new Set(hit)].slice(0, 6);
}

/**
 * Bản tóm mã nguồn chỉ đọc cho thành viên: trạng thái git, danh sách tệp, và nội dung các tệp yêu cầu nhắc tới. Lỗi
 * workspace thì trả phần đọc được (thành viên vẫn làm được nhánh phân tích, bản vá lỗi sẽ bị kiểm ra).
 */
export async function codeContext(uid: string, d: string, ask: string): Promise<string> {
  const head = await exec(uid, d, {
    cmd: `git status --short 2>/dev/null | head -50; echo '<<files>>'; git ls-files 2>/dev/null | head -${LIST_MAX}`,
    timeout: 20,
  }).catch((e: Error) => {
    console.warn("[orchestra] chưa đọc được workspace:", e.message);
    return null;
  });
  if (!head) return "";
  const [status, list = ""] = head.out.split("<<files>>");
  const files = list.split("\n").map((x) => x.trim()).filter(Boolean);
  const parts = [`git status:\n${status.trim() || "(sạch)"}`, `Tệp trong repo:\n${files.join("\n")}`];
  let room = SRC_MAX - parts.join("\n\n").length;
  for (const f of namedFiles(ask, files)) {
    if (room < 500) break;
    const cmd = `head -c ${Math.min(FILE_MAX, room)} -- ${shq(f)}`;
    const r = await exec(uid, d, { cmd, timeout: 15 }).catch((e: Error) => {
      console.warn("[orchestra] chưa đọc được tệp", f, e.message);
      return null;
    });
    if (!r || r.code) continue;
    const block = `--- ${f} ---\n${r.out}`;
    parts.push(block);
    room -= block.length;
  }
  return parts.join("\n\n").slice(0, SRC_MAX);
}

/**
 * Đọc (chỉ đọc) các tệp trưởng nhóm ghi trong kế hoạch cho từng nhánh, mỗi tệp tới FILE_MAX ký tự, cả lượt tới SRC_MAX.
 * Tệp không có trong repo hay đọc lỗi thì bỏ qua (bản vá không khớp sẽ bị bước kiểm bắt ra).
 */
export async function readPlanFiles(uid: string, d: string, paths: string[]) {
  const out: { path: string; text: string }[] = [];
  let room = SRC_MAX;
  for (const f of paths) {
    if (room < 500) break;
    const cmd = `head -c ${Math.min(FILE_MAX, room)} -- ${shq(f)}`;
    const r = await exec(uid, d, { cmd, timeout: 15 }).catch((e: Error) => {
      console.warn("[orchestra] chưa đọc được tệp của kế hoạch", f, e.message);
      return null;
    });
    if (!r || r.code) continue;
    out.push({ path: f, text: r.out });
    room -= r.out.length;
  }
  return out;
}

/**
 * mode: chế độ làm việc người dùng chọn ở khung Code. Architect/Plan (chỉ phân tích) và Debug (giả thuyết trước, bản
 * sửa nhỏ nhất) thì thành viên chỉ phân tích, không viết bản vá, và trưởng nhóm không được dặn áp bản vá nào.
 * web: thành viên được tìm web (có người theo dõi lượt, phiên không đặt hỏi trước khi mở trang mới). plansOnly: chỉ
 * model của gói làm thành viên. sid: phiên Code (cho danh sách việc).
 */
type CodeTeamIn = {
  user: UserRow; d: string; model: string; q: RouteInput; messages: Msg[]; rules: string; task?: string;
  emit: (e: AgentEvent) => void; signal: AbortSignal; mode?: string; web?: boolean; plansOnly?: boolean;
  sid?: string | number;
  /** Người dùng chọn Orchestra ở bộ chọn model: việc có từ một bước nối trở lên thì chia như việc nền (Autopilot). */
  team?: boolean;
  /**
   * model do người dùng chọn: dẫn nhóm dù yếu hơn thành viên. Không thì model chỉ là lựa chọn rẻ của Tự động, nhóm lấy
   * trưởng nhóm đủ sức cho việc và nơi gọi chạy lượt bằng model đó (team.boss).
   */
  lock: boolean;
};
/** Chế độ chỉ phân tích của khung Code: thành viên không viết bản vá. */
export const readOnlyMode = (mode?: string) => mode === "plan" || mode === "debug";
/**
 * Chạy nhóm trước lượt agent. null: không chia (câu đơn giản chạy đúng một model như trước, không thêm lời gọi nào).
 * Có nhóm thì trả tin nhắn đã đính khối kết quả (bản vá, ghi chú xung đột) và bản chụp của nhóm.
 */
export async function codeTeam(o: CodeTeamIn): Promise<{ messages: Msg[]; team: OrchTurn } | "cancelled" | null> {
  if (!shouldSplit(o.q, { pool: 2, autopilot: !!o.task || !!o.team }).split) return null;
  // Tên model như bộ chọn của Code hiện, và đội hình của nhóm (agent / model viết code) đọc một lần ở đây.
  const code = await codeModels(o.user).catch((e: Error) => {
    console.warn("[orchestra] chưa đọc được danh sách model của Code:", e.message);
    return null;
  });
  if (!code) return null;
  const name = (k: string) => code.names.get(k) ?? k.split("/").pop() ?? k;
  const patches = !readOnlyMode(o.mode);
  const team = await orchestraTurn({
    user: o.user, q: o.q, messages: o.messages, name, routed: o.model, lock: o.lock, surface: "code", code,
    // Mã nguồn chỉ đọc khi nhóm thật sự chạy (đã có đội, còn lượt chia trong ngày).
    src: () => codeContext(o.user.id, o.d, o.q.text), patches, web: o.web, plansOnly: o.plansOnly,
    rules: o.rules, task: o.task, signal: o.signal, where: o.sid !== undefined ? `code:${o.sid}` : undefined,
    emit: (s) => o.emit({ t: "orch", state: s }),
    // Dòng trạng thái của Code đọc giai đoạn từ chính bản chụp (ui/codespace/thread.tsx), không thêm bước vào
    // nhật ký agent.
    status: () => undefined,
    readFiles: patches ? (paths) => readPlanFiles(o.user.id, o.d, paths) : undefined,
    checkPatches: patches ? (items) => checkPatches(items, async (patch) => {
      const argv = ["git", "apply", "--check", "--recount", "-"];
      const r = await exec(o.user.id, o.d, { argv, stdin: patch, timeout: 30 });
      return { ok: r.code === 0, err: `${r.err}\n${r.out}` };
    }) : undefined,
  });
  if (!team || team === "cancelled") return team;
  return { messages: withTeam(o.messages, team.block) as Msg[], team };
}

/** Bản vá đã qua bước kiểm mà chưa có trong workspace sau khi trưởng nhóm làm xong (patches.ts missingAfter). */
export function missingPatches(uid: string, d: string, items: { id: string; diff: string }[]) {
  return missingAfter(items, async (patch) => {
    const argv = ["git", "apply", "--check", "-R", "--recount", "-"];
    return (await exec(uid, d, { argv, stdin: patch, timeout: 30 })).code === 0;
  });
}
