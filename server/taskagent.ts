// Việc tự động chạy bằng Synchro Code (tasks.ts, engine "code"): một lượt agent trong workspace riêng của việc (repo, tệp giữ lại giữa các lần chạy),
// đủ công cụ của Synchro Code (sửa tệp, chạy lệnh, git, GitHub, trình duyệt, skill) cộng autopilot_propose. Không ai
// ngồi duyệt giữa chừng nên câu hỏi duyệt (lệnh ở chế độ hỏi trước, trang web chưa được phép) thành đề xuất trong mục
// Cần duyệt của Autopilot và lượt chạy làm tiếp phần còn lại.
import "server-only";
import { answer, needAsk } from "./approvals";
import { usableModels } from "./ai/anymodel";
import { QUEUED } from "./agentgate";
import { pickAgentModel, runAgentTurn } from "./agentturn";
import { ModelError } from "./agentcore";
import { can, deniedMsg } from "./authstore";
import { getPrefs, type PermMode } from "./codestore";
import {
  currentRun, inboxWaiting, inRun, markEffect, onInbox, progress, registerExec, runSignal, takeInbox,
} from "./runs";
import { outsideWork, queueAsk, runPropose, TASK_TOOL, taskOf } from "./tasktools";
import { holdAgent, holdConn, noActs } from "./sendlock";
import { sendRule } from "./tasks";
import { isBrowserTool } from "./browsertools";
import { swapNote } from "../shared/codemodels";

// Bước đang làm, hiện ở Autopilot khi việc đang chạy và trong nhật ký.
const describe = (name: string, a: Record<string, unknown>) => {
  const s = (k: string) => String(a[k] ?? "").split("\n")[0].slice(0, 160);
  return name === "bash" ? `Chạy lệnh: ${s("description") || s("command")}` : name === "write_file" ? `Ghi tệp ${s("path")}` : name === "edit_file" ? `Sửa tệp ${s("path")}`
    : name === "read_file" ? `Đọc tệp ${s("path")}` : name === "list_files" ? `Xem thư mục ${s("path") || "."}` : name === "grep" ? `Tìm "${s("pattern")}"`
    : name === TASK_TOOL.name
      ? `Gửi đề xuất vào mục Cần duyệt của Autopilot: ${s("title")}` : name.startsWith("browser_")
      ? `Trình duyệt: ${s("url") || name.slice(8)}` : name;
};

registerExec("agent", async (body, user) => {
  const task = taskOf(body);
  if (!task || typeof body.sid !== "string") return { http: 400, json: { error: "Thiếu thông tin việc tự động." } };
  if (!can(user, "code")) {
    const error = deniedMsg(user, ["code"], "Quản trị viên chưa cho phép tài khoản của bạn dùng Levitate.");
    return { http: 403, json: { error } };
  }
  const messages = (Array.isArray(body.messages) ? body.messages : []) as { role: string; content: unknown }[];
  // Việc tự động chạy một lượt Synchro Code: Tự động chỉ chọn trong agent / model viết code như ở Code.
  const pick = await pickAgentModel(user, body.model ?? "auto", messages, body.effort ?? "auto", 0, { code: true });
  if ("error" in pick) return { http: pick.status, json: { error: pick.error, ...(pick.usageLimit ? { usageLimit: true } : {}) } };
  // Chế độ quyền: Tự động khi người dùng cho phép (Cài đặt → Synchro Code); không thì tự sửa tệp, lệnh cần duyệt thành đề xuất.
  // Việc chưa được tự gửi thì không có chế độ Tự động: sửa được tệp trong .git là cài được lệnh chạy ngầm.
  const lock = sendRule(user.id, task.id) === "lock", auto = getPrefs(user.id).allowBypass && !lock;
  const perm = { mode: (auto ? "auto" : "edits") as PermMode, allow: Array.isArray(body.allow)
    ? (body.allow as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 20) : [] };
  // Tên model như ở bộ chọn model, không phải mã thô.
  const shown = (await usableModels(user).catch(() => null))?.groups.flatMap((g) => g.models).find((m) => m.key === pick.model)?.name ?? pick.model.split("/").pop();
  progress("note", `Levitate · ${shown} · ${perm.mode === "auto" ? "chế độ Tự động" : "tự sửa tệp, lệnh cần duyệt"}`);
  let said = "";
  // Tin nhắn thêm (ô "Thêm vào việc" ở Autopilot) tới từ yêu cầu HTTP khác: đọc hộp thư trong ngữ cảnh của lượt này.
  // wake: agent CLI cắt bước đang chạy để đọc tin ngay, như lượt Code người dùng đang xem.
  const run = currentRun();
  const inbox = () => inRun(run, takeInbox);
  const wake = {
    waiting: () => inRun(run, inboxWaiting), listen: (f: () => void) => inRun(run, () => onInbox(f)),
    within: <T>(f: () => T) => inRun(run, f),
  };
  // Bản chụp nhóm Orchestra mới nhất: mục Autopilot vẽ thẻ của nhóm từ kết quả của lần chạy, như việc chạy bằng chat.
  let orch: unknown = null;
  try {
    const r = await runAgentTurn({
      user, sid: body.sid, pick, system: String(body.system ?? ""), messages, skills: true,
      signal: runSignal() ?? new AbortController().signal, inbox, wake, perm,
      quiet: true, maxSteps: 120, task: task.id,
      extra: [{ def: TASK_TOOL, run: (input) => runPropose(user.id, task, input) }],
      lock: holdAgent(user.id, task, body.sid, perm),
      lockConn: (call, w) => {
        const held = holdConn(user.id, task)(call, w);
        // Ghi trước khi chạy, như các việc tác động ra ngoài khác (dưới).
        if (!held && w.kind !== "read") markEffect(`${call.connector}: ${call.act}`);
        return held;
      },
      onAsk: (a) => { queueAsk(user.id, task, a); answer(user.id, a.id, { ok: false, note: QUEUED }); },
      emit: (e) => {
        if (e.t === "text") said = e.text;
        else if (e.t === "tool") { if (said.trim()) progress("say", said.trim()); said = "";
          const what = describe(e.name, e.input);
          progress("tool", what);
          // Ghi trước khi chạy: lượt này lỗi hay máy chủ tắt giữa chừng thì không nơi nào tự làm lại lần hai. Việc còn
          // phải chờ duyệt thì chưa làm gì nên không tính.
          const waits = isBrowserTool(e.name) ? noActs(user.id, task) : !!needAsk(perm, e.name, e.input);
          if (outsideWork(e.name, e.input) && !waits) markEffect(what);
        }
        else if (e.t === "plan") progress("plan", JSON.stringify(e.items));
        else if (e.t === "steer") progress("steer", e.text);
        else if (e.t === "orch") { orch = e.state; progress("orch", JSON.stringify(e.state)); }
        else if (e.t === "result" && !e.ok) progress("note", `Không được: ${e.summary}`);
        // Gói chưa có agent viết code: lượt chạy bằng khóa API, ghi vào nhật ký vì không ai ngồi xem.
        else if (e.t === "swap") progress("note", swapNote(e));
      },
    });
    // Agent dừng êm khi người dùng bấm Dừng (trả phần đang viết dở): ghi là đã dừng, không phải đã xong.
    const cancelled = !!runSignal()?.aborted;
    const json = {
      text: r.text, model: r.model, skills: r.skills, ...(orch ? { orchestra: orch } : {}),
      ...(cancelled ? { cancelled } : {}),
    };
    return { http: 200, json };
  } catch (e) {
    return { http: e instanceof ModelError ? (e.status >= 500 ? 502 : e.status) : 502, json: { error: String((e as Error).message ?? e) } };
  }
});
