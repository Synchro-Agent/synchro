// Connector trong lượt Levitate: cùng phiên connector, cùng quyền và cùng thẻ duyệt với khung chat, chỉ khác nơi báo (sự
// kiện của phiên Code thay cho nhật ký lượt chat). Đọc thì chạy luôn; ghi thì hỏi, trừ khi người dùng đã cho phép và
// phiên chưa đọc nội dung bên ngoài. Kết quả của mọi connector là nội dung bên ngoài nên lượt được đánh dấu ngay.
import "server-only";
import { answer, newAskId, waitAnswer } from "./approvals";
import type { ExtraTool } from "./agentcore";
import { permsOf, type UserRow } from "./authstore";
import { applyEdit, askOf, cxOf, editCheck, REFUSED, toolTitle, usedName } from "./chat/approvals";
import { argsOf, EXEC_TOOL, strictCall } from "./composio";
import { type ChatTool, connectorsPrompt, ConnectorSession, RECONNECT_TOOL } from "./connectors";
import { callConn, CONN_CALL, CONN_FIND, connMeta, connProxy, connTools, editedNote, unwrapConn } from "./conntools";
import { resolveTool } from "./connproxy";
import { BRIDGE_CALL_MAX, TOOL_BUDGET } from "./mcp";
import { connPolicy } from "../shared/catalog";
import type { AgentEvent } from "../shared/types/agent";
import type { ConnLock } from "./sendlock";

type Input = Record<string, unknown>;
type Def = { name: string; description: string; input_schema: unknown };
export type ConnKind = "connector-write" | "send" | "destroy";
/** Quyền của phiên lúc này: full là chế độ Toàn quyền; asks: việc loại này phải hỏi vì phiên đã đọc nội dung ngoài. */
export type Rights = { full: () => boolean; asks: (kind: ConnKind) => boolean };

const words = (s: string) => s.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter(Boolean);
const DESTROY = new Set(("delete remove trash purge drop destroy wipe erase clear empty truncate archive revoke cancel "
  + "terminate uninstall disconnect kick ban leave reset overwrite replace merge transfer refund").split(" "));
const SEND = new Set(("send post publish reply forward share invite tweet email mail message comment notify broadcast "
  + "announce submit pay charge buy purchase order checkout deploy call dial trigger execute run").split(" "));
const MAKE = new Set(("create add update edit insert append write save set rename move copy duplicate upload draft assign "
  + "label tag mark star pin complete close open reopen restore patch upsert put").split(" "));
/** Việc ghi thuộc loại nào, theo tên thao tác thật bên trong. Không nhận ra thì coi như xóa: luôn hỏi.
 *  reads: công cụ chỉ đọc, tên lạ cũng không phải việc ghi. */
export function connKind(ct: ChatTool, input: unknown, reads = false): ConnKind {
  if (ct.composio && strictCall(ct.tool.name, input)) return "destroy";
  const run = ct.composio && ct.tool.name === EXEC_TOOL ? argsOf(input).tools : null;
  const names = Array.isArray(run) ? run.map((t) => String((t as { tool_slug?: unknown })?.tool_slug ?? ""))
    : [`${ct.tool.name} ${ct.zapier ? String(argsOf(input).action ?? "") : ""}`];
  const all = names.map(words), has = (set: Set<string>) => all.some((w) => w.some((x) => set.has(x)));
  if ((!ct.tool.untrusted && ct.tool.annotations?.destructiveHint === true) || has(DESTROY)) return "destroy";
  if (has(SEND)) return "send";
  return reads || all.every((w) => w.some((x) => MAKE.has(x))) ? "connector-write" : "destroy";
}

// Chừa thời gian để công cụ còn chạy được sau khi duyệt, trong hạn một lời gọi của CLI.
const ASK_WAIT = Number(process.env.SYNCHRO_QUESTION_WAIT_MS) || 20 * 60_000;
const NOBODY = "Lượt này chạy khi người dùng vắng mặt nên không ai duyệt được việc ghi qua connector. Bỏ qua việc này và "
  + "ghi rõ trong kết quả.";

export function connectTurn(o: {
  user: UserRow; conv: string; project: boolean; rights: Rights; emit: (e: AgentEvent) => void; signal: AbortSignal;
  unattended: boolean; taint: (why: string) => void;
  /** Việc tự động: khóa gửi của Autopilot (sendlock.ts) quyết định thay cho thẻ duyệt. */
  lock?: ConnLock;
}) {
  const uid = o.user.id;
  const sess = new ConnectorSession(uid, { conv: o.conv, project: o.project, pol: connPolicy(permsOf(o.user)) });
  if (!sess.tools.length && !sess.offline.length) return null;
  const seen = new Set<string>();
  const show = (kind: "conn" | "link" | "rate", d: Record<string, unknown>) => o.emit({ t: "app", kind, d });
  const needs = (name: string, input: Input) => {
    const p = sess.perm(name, input), writes = sess.mutating(name, input);
    const kind = connKind(sess.get(name)!, input, !writes);
    if (p === "block") return false;
    if (p !== "ask") return writes && (o.unattended || o.rights.asks(kind));
    // Toàn quyền: chỉ còn hỏi việc gửi đi, việc xóa, và việc mà connector chỉ cho phép từng lần.
    return !o.rights.full() || kind !== "connector-write" || sess.onceOnly(name, input);
  };
  const used: string[] = [];
  let line = Promise.resolve();
  /** null: được chạy (tham số có thể đã được người dùng sửa); chuỗi: lý do không chạy. edited: đã sửa. */
  const ask = async (c: { id: string; name: string; input: Input }, cancel?: AbortSignal) => {
    // Hỏi lần lượt: "Cho phép trong phiên này" ở thẻ trước khỏi phải hỏi lại ở thẻ sau.
    const before = line;
    let next = () => {};
    line = new Promise((ok) => { next = ok; });
    await before;
    try {
      const ct = sess.get(c.name)!;
      if (o.lock) {
        const perm = sess.perm(c.name, c.input), kind = sess.outKind(c.name, c.input), l = cxOf(ct, c.input, uid);
        // Công cụ người dùng đã chặn: không có gì để duyệt, callConn báo đúng lý do.
        if (perm === "block") return null;
        const writes = sess.mutating(c.name, c.input);
        return o.lock({ tool: c.name, input: c.input, connector: l?.app ?? ct.cname, act: l?.act ?? toolTitle(ct),
          ...(kind === "read" ? { read: true } : {}) },
        { perm, kind, outside: writes && o.rights.asks(connKind(ct, c.input)) });
      }
      if (!needs(c.name, c.input)) return null;
      if (o.unattended) return NOBODY;
      const id = newAskId(), stop = cancel ? AbortSignal.any([o.signal, cancel]) : o.signal;
      const wait = waitAnswer(uid, id, stop, editCheck(ct));
      const late = setTimeout(() => answer(uid, id, { ok: false, note: "__late__" }), ASK_WAIT);
      o.emit({ t: "ask", ...askOf({ sess }, c, id), until: Date.now() + ASK_WAIT });
      const a = await wait.finally(() => clearTimeout(late));
      const gone = stop.aborted || a.note === "__late__";
      o.emit({ t: "asked", id, ok: a.ok && !gone, always: a.always, chat: a.chat, ...(gone ? { gone: true } : {}) });
      if (cancel?.aborted) return "Lời gọi đã bị hủy nên công cụ chưa chạy.";
      if (a.note === "__late__") {
        return "Người dùng chưa trả lời yêu cầu duyệt nên công cụ chưa chạy. Làm phần không cần tới nó và nói rõ phần còn lại.";
      }
      if (!a.ok) {
        return a.note && !stop.aborted ? `Người dùng từ chối công cụ này. Lời nhắn của họ: ${a.note}. Làm theo lời nhắn `
          + "nếu được; đừng tìm cách khác để lách." : REFUSED;
      }
      if (a.input) applyEdit({ sess, uid, conv: o.conv }, c, a.input);
      if (a.always) sess.allowAlways(c.name, c.input);
      else if (a.chat) sess.allowChat(c.name, c.input);
      return null;
    } finally { next(); }
  };
  const real = (name: string, input: Input) => unwrapConn(sess, { id: newAskId(), name, input });
  const run = async (name: string, input: Input, x?: { cancel?: AbortSignal }) => {
    const at = Date.now(), c = real(name, input);
    const meta = connMeta(sess, c.name, c.input, seen, show);
    if (meta) return { ...meta, summary: name === CONN_FIND ? String(input.query ?? input.tool ?? "").slice(0, 80) : undefined };
    if (!sess.get(c.name)) return { content: `Không có công cụ ${c.name}.`, is_error: true };
    const asked = c.input, no = await ask(c, x?.cancel);
    if (no) return { content: no, is_error: true, summary: "Không được phép" };
    const left = Math.max(60_000, BRIDGE_CALL_MAX - (Date.now() - at));
    const r = await callConn(sess, c, { signal: x?.cancel ? AbortSignal.any([o.signal, x.cancel]) : o.signal,
      timeout: Math.min(TOOL_BUDGET, left), seen, show });
    o.taint(sess.get(c.name)!.cname);
    used.push(usedName(sess.get(c.name)!, c.input, uid));
    const rest = (r.imagesAll ?? 0) - 1;
    return { is_error: r.is_error, summary: usedName(sess.get(c.name)!, c.input, uid),
      content: `${c.input === asked ? "" : editedNote(c.input)}${r.content}`
        + (rest > 0 ? `\n[Còn ${rest} ảnh khác không kèm theo kết quả này; đừng mô tả các ảnh đó như đã xem.]` : ""),
      ...(r.image ? { image: r.image, mime: r.mime } : {}) };
  };
  const label = (name: string) => (input: Input) => {
    if (name === CONN_FIND) return "Tìm công cụ connector";
    if (name === RECONNECT_TOOL.name) return "Kết nối lại connector";
    const c = real(name, input), ct = sess.get(c.name);
    return ct ? usedName(ct, c.input, uid) : "Dùng công cụ của connector";
  };
  const names = [...sess.tools.map((t) => t.fq), CONN_FIND, CONN_CALL, RECONNECT_TOOL.name];
  const proxied = connProxy(sess);
  return {
    extra: [...new Set(names)].map((name): ExtraTool => ({
      name, label: label(name), run: (input, x) => run(name, input, x),
    })),
    /** gemini: Gemini từ chối tham số object không khai thuộc tính nên nhận bản schema riêng. */
    defs: (gemini: boolean): Def[] => connTools(sess, gemini) as Def[],
    prompt: connectorsPrompt(sess, proxied),
    owns: (name: string) => names.includes(name),
    /** Tên các công cụ đã gọi trong lượt, cho ghi chú của Brain. */
    used,
    // CLI gọi thẳng tên công cụ lúc danh sách đã rút gọn: đổi sang connector_call thay vì báo không có công cụ.
    route: proxied ? (name: string, input: Input) => {
      const ct = resolveTool(sess.tools, name);
      return ct ? { name: CONN_CALL, input: { tool: ct.fq, input } } : null;
    } : undefined,
    close: () => { void sess.close(); },
  };
}
