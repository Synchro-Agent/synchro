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
const SECRET_FILE = /(^|\/)(\.env[^/]*|\.npmrc|\.netrc|id_(rsa|dsa|ecdsa|ed25519)|credentials[^/]*)$|\.(pem|key|p12|pfx)$/i;

/** Đường dẫn trong yêu cầu có trong repo (theo git ls-files hay tên tệp), tối đa 6 tệp. */
export function namedFiles(ask: string, files: string[]): string[] {
  const words = new Set((ask.match(/[\w./-]+\.[A-Za-z0-9]{1,8}\b/g) ?? []).map((w) => w.replace(/^\.\//, "")));
  const hit = files.filter((f) => words.has(f) || words.has(f.split("/").pop() ?? ""));
  return [...new Set(hit)].slice(0, 6);
}

/**
 * Đọc nơi phiên đang làm việc, không bao giờ ghi: workspace đám mây (cloudReader) hay thư mục trên máy Mac
 * (server/desktop/teamreader.ts). Thành viên không có công cụ, nên đây là đường duy nhất mã nguồn tới được họ.
 */
export type TeamReader = {
  /** Trạng thái git và danh sách tệp; null khi chưa đọc được. */
  list: () => Promise<{ status: string; files: string[] } | null>;
  /** Phần đầu của một tệp chữ; null khi không có hay không đọc được. */
  read: (path: string, max: number) => Promise<string | null>;
  /** git apply --check với bản vá (back: áp ngược). Không chạy được lệnh thì ném lỗi. */
  apply: (patch: string, back?: boolean) => Promise<{ ok: boolean; err: string }>;
};
export function cloudReader(uid: string, d: string): TeamReader {
  return {
    list: async () => {
      const cmd = `git status --short 2>/dev/null | head -50; echo '<<files>>'; git ls-files 2>/dev/null`
        + ` | head -${LIST_MAX}`;
      const r = await exec(uid, d, { cmd, timeout: 20 }).catch((e: Error) => {
        console.warn("[orchestra] chưa đọc được workspace:", e.message);
        return null;
      });
      return r && listing(r.out);
    },
    read: async (f, max) => {
      const r = await exec(uid, d, { cmd: `head -c ${max} -- ${shq(f)}`, timeout: 15 }).catch((e: Error) => {
        console.warn("[orchestra] chưa đọc được tệp", f, e.message);
        return null;
      });
      return !r || r.code ? null : r.out;
    },
    apply: async (patch, back) => {
      const argv = ["git", "apply", "--check", ...(back ? ["-R"] : []), "--recount", "-"];
      const r = await exec(uid, d, { argv, stdin: patch, timeout: 30 });
      return { ok: r.code === 0, err: `${r.err}\n${r.out}` };
    },
  };
}
/** Đầu ra của "git status --short; echo '<<files>>'; git ls-files". */
export function listing(out: string) {
  const [status, list = ""] = out.split("<<files>>");
  return { status: status.trim(), files: list.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, LIST_MAX) };
}

/**
 * Bản tóm mã nguồn chỉ đọc cho thành viên: trạng thái git, danh sách tệp, và nội dung các tệp yêu cầu nhắc tới. Lỗi
 * workspace thì trả phần đọc được (thành viên vẫn làm được nhánh phân tích, bản vá lỗi sẽ bị kiểm ra).
 */
export async function codeContext(r: TeamReader, ask: string): Promise<string> {
  const head = await r.list();
  if (!head) return "";
  const parts = [`git status:\n${head.status || "(sạch)"}`, `Tệp trong repo:\n${head.files.join("\n")}`];
  const room = SRC_MAX - parts.join("\n\n").length;
  for (const f of await readPlanFiles(r, namedFiles(ask, head.files), room)) parts.push(`--- ${f.path} ---\n${f.text}`);
  return parts.join("\n\n").slice(0, SRC_MAX);
}

/**
 * Đọc (chỉ đọc) các tệp trưởng nhóm ghi trong kế hoạch cho từng nhánh, mỗi tệp tới FILE_MAX ký tự, cả lượt tới SRC_MAX.
 * Tệp không có trong repo hay đọc lỗi thì bỏ qua (bản vá không khớp sẽ bị bước kiểm bắt ra).
 */
export async function readPlanFiles(r: TeamReader, paths: string[], room = SRC_MAX) {
  const out: { path: string; text: string }[] = [];
  for (const f of paths) {
    if (room < 500) break;
    // Thành viên là model của hãng khác: tệp giữ mật khẩu, khóa không bao giờ gửi cho họ.
    if (SECRET_FILE.test(f)) continue;
    const text = await r.read(f, Math.min(FILE_MAX, room));
    if (text === null) continue;
    out.push({ path: f, text });
    room -= text.length;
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
  user: UserRow; read: TeamReader; model: string; q: RouteInput; messages: Msg[]; rules: string; task?: string;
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
    src: () => codeContext(o.read, o.q.text), patches, web: o.web, plansOnly: o.plansOnly, eager: o.team,
    rules: o.rules, task: o.task, signal: o.signal, where: o.sid !== undefined ? `code:${o.sid}` : undefined,
    emit: (s) => o.emit({ t: "orch", state: s }),
    // Dòng trạng thái của Code đọc giai đoạn từ chính bản chụp (ui/codespace/thread.tsx), không thêm bước vào
    // nhật ký agent.
    status: () => undefined,
    readFiles: patches ? (paths) => readPlanFiles(o.read, paths) : undefined,
    checkPatches: patches ? (items) => checkPatches(items, (patch) => o.read.apply(patch)) : undefined,
  });
  if (!team || team === "cancelled") return team;
  return { messages: withTeam(o.messages, team.block) as Msg[], team };
}

/** Bản vá đã qua bước kiểm mà chưa có trong workspace sau khi trưởng nhóm làm xong (patches.ts missingAfter). */
export const missingPatches = (r: TeamReader, items: { id: string; diff: string }[]) =>
  missingAfter(items, async (patch) => (await r.apply(patch, true)).ok);
