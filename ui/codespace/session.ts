"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của không gian Runo với Obsidian Prism, xem ui/codespace/README.md)
// Một phiên Synchro Code trong không gian Runo (/code): đọc / lưu phiên (cùng chỗ lưu và cùng đồng bộ máy chủ với khung
// Code cũ, nên một phiên mở được ở cả hai), gửi lượt cho agent ở máy chủ, nhận từng sự kiện, Dừng, nhắn thêm khi đang
// chạy, trả lời câu hỏi duyệt. Lượt chạy ở máy chủ độc lập với trang: rời trang hay tải lại không dừng lượt, chỉ nút
// Dừng mới dừng.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AStep } from "../agentui";
import { MODE_SYS, guessMode, workLog } from "../codeconst";
import {
  answerAsk, codePrefsNow, getServerSession, mergeSession, pushSession, sessionBase, setSessionBase, useCodePrefs,
  type SessionState,
} from "../codesync";
import { STYLE_SYS } from "../../shared/codestyle";
import type { PermMode } from "../../shared/types/code";
import { closeFolded, foldAgentEvent, interruptFolded } from "../../shared/agentfold";
import {
  agentRunInfo, alreadyRunning, attachAgent, GONE, stopAgent, streamAgent, wsStatus, type AgentLine, type PlanItem,
} from "../wsclient";
import { callLLM, getActiveEffort, LLMError, type LLMMsg } from "../llm";
import { redact } from "../devtools";
import { refreshUsage } from "../usagering";
import { ls } from "../userscope";
import { tf, tr } from "../i18n";

export type CNode = {
  id: number; parent: number; user: string; hid?: string; atts: { name: string; text: string }[]; ai: string;
  done: boolean; stopped?: boolean; mode: string; time: number; skills?: string[]; steps?: AStep[]; plan?: PlanItem[];
  usage?: { input: number; output: number }; auto?: boolean; wsWait?: string; noWs?: boolean;
};
export type Meta = { state?: SessionState; reason?: string | null; running?: boolean };
export type Perm = { mode: PermMode; allow: string[] };
type Opts = {
  sid: number | null; model: string; say: (m: string) => void;
  onCreate: (id: number, title: string) => void; onMeta: (id: number, m: Meta) => void;
};

const SECRET_NOTE = "Các giá trị dạng <REDACTED_KEY_N> là bí mật đã được che; giữ nguyên, không đoán giá trị.";
// Lượt đã lưu mà chưa xong: coi là xong để hiện, nhưng nhớ lại để hỏi máy chủ phần còn thiếu.
const settle = (n: CNode): CNode => (n.auto && !n.done ? n : closeFolded({ ...n, done: true }));

export function useCodeSession({ sid, model, say, onCreate, onMeta }: Opts) {
  const cp = useCodePrefs();
  const [nodes, setNodes] = useState<CNode[]>([]);
  const [sel, setSel] = useState<Record<number, number>>({});
  const [perm, setPerm] = useState<Perm | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const permNow: Perm = perm ?? {
    mode: cp ? (cp.permMode === "auto" && !cp.allowBypass ? "edits" : cp.permMode) : "auto", allow: [],
  };
  const permRef = useRef(permNow); permRef.current = permNow;
  const metaRef = useRef(onMeta); metaRef.current = onMeta;
  const loadedSid = useRef<number | null | undefined>(undefined);
  const gen = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const live = useRef<number | null>(null);
  const rawRef = useRef<Record<string, unknown> | null>(null);
  const skipPush = useRef(false), pushed = useRef("");
  const busyRef = useRef(false); busyRef.current = busy;

  const patchNode = useCallback((id: number, f: (n: CNode) => CNode) => {
    setNodes((ns) => ns.map((n) => (n.id === id ? f(n) : n)));
  }, []);
  const path = useMemo(() => {
    const out: CNode[] = [];
    for (let p = 0; ;) {
      const kids = nodes.filter((n) => n.parent === p);
      if (!kids.length) break;
      const n = kids.find((k) => k.id === sel[p]) ?? kids[kids.length - 1];
      out.push(n); p = n.id;
    }
    return out;
  }, [nodes, sel]);

  const apply = (s: Record<string, unknown> | null) => {
    skipPush.current = true;
    rawRef.current = s;
    setNodes(((s?.nodes as CNode[] | undefined) ?? []).map(settle));
    setSel((s?.sel as Record<number, number>) ?? {});
    const pm = s?.perm as Partial<Perm> | undefined;
    setPerm(pm?.mode ? { mode: pm.mode, allow: pm.allow ?? [] } : null);
  };

  // Sự kiện của lượt. replay: số sự kiện đã có trước khi nối lại, để không báo lại những gì người dùng đã thấy.
  const onLine = (id: number, s: number, g: number, replay: () => number) => (e: AgentLine) => {
    if (g !== gen.current || e.t === "run" || e.t === "end") return;
    const old = !!e.s && e.s <= replay();
    patchNode(id, (n) => foldAgentEvent(n, e));
    if (e.t === "ask") {
      metaRef.current(s, { running: true, state: "blocked", reason: `Chờ bạn duyệt: ${e.title}` });
      if (!old) say(tr("Synchro đang chờ bạn duyệt"));
    } else if (e.t === "asked") metaRef.current(s, { running: true, state: null, reason: null });
    else if (e.t === "perm") setPerm({ mode: permRef.current.mode, allow: e.allow });
    else if (e.t === "meta") metaRef.current(s, { state: e.state as SessionState, reason: e.reason, running: false });
    else if (e.t === "done") refreshUsage();
  };
  const finish = (id: number, s: number, g: number) => {
    if (g !== gen.current) return;
    live.current = null; abort.current = null;
    patchNode(id, (n) => closeFolded({ ...n, done: true }));
    setBusy(false);
    metaRef.current(s, { running: false });
  };
  // Mở phiên: lượt còn ở máy chủ (đang chạy, hay xong khi không ai xem) thì nhận lại từ đầu và theo dõi tiếp.
  const resume = async (s: number, undone: Set<number>, force = false) => {
    const info = await agentRunInfo(s);
    if (loadedSid.current !== s || abort.current) return false;
    if (info?.gone && undone.size) {
      setNodes((ns) => ns.map((n) => (undone.has(n.id) && !n.auto ? interruptFolded(n, GONE) : n)));
      return false;
    }
    if (!info?.node || (!info.running && !undone.has(info.node) && !force)) return false;
    const id = info.node, g = ++gen.current, ac = new AbortController();
    abort.current = ac; live.current = info.running ? s : null;
    setBusy(true);
    if (info.running) metaRef.current(s, { running: true });
    let count = 0;
    const each = onLine(id, s, g, () => count);
    await attachAgent(s, (e) => {
      if (e.t === "run") {
        if (!e.fromStart || g !== gen.current) return;
        count = e.count;
        const head = (e.node ?? {}) as Partial<CNode>;
        setNodes((ns) => (ns.some((n) => n.id === id)
          ? ns.map((n) => (n.id === id
            ? { ...n, ai: "", done: false, stopped: undefined, steps: [], plan: undefined }
            : n))
          : [...ns, {
            atts: [], mode: "auto", time: Date.now(), user: "", parent: 0, ...head, id, ai: "", done: false, steps: [],
          }]));
      } else if (e.t === "end") { if (e.stopped && g === gen.current) patchNode(id, (n) => ({ ...n, stopped: true })); }
      else each(e);
    }, ac.signal);
    finish(id, s, g);
    return true;
  };

  useEffect(() => {
    if (loadedSid.current === sid) return;
    loadedSid.current = sid;
    gen.current++; abort.current?.abort(); abort.current = null; live.current = null; setBusy(false);
    let s: Record<string, unknown> | null = null;
    try { s = sid === null ? null : JSON.parse(ls.get("codeS:" + sid) ?? "null"); }
    catch (e) { console.warn("[code-space] phiên lưu trên máy hỏng", e); }
    const undone = new Set(((s?.nodes as CNode[] | undefined) ?? []).filter((n) => !n.done).map((n) => n.id));
    apply(s);
    setLoaded(true);
    if (sid === null) return;
    if (!s && codePrefsNow()?.sync !== false) {
      void getServerSession(sid).then((r) => {
        if (loadedSid.current !== sid) return;
        if (r?.data) {
          setSessionBase(sid, r.updated);
          for (const n of (r.data.nodes as CNode[] | undefined) ?? []) if (!n.done) undone.add(n.id);
          apply(r.data);
        }
        void resume(sid, undone);
      });
    } else void resume(sid, undone);
  }, [sid]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lưu ở máy và đồng bộ máy chủ khi nội dung thật sự đổi. Giữ nguyên các phần khung Code cũ lưu mà ở đây không dùng.
  useEffect(() => {
    if (!loaded || loadedSid.current !== sid) return;
    let id = sid;
    if (id === null) {
      if (!nodes.length) return;
      id = nodes[0].id;
      loadedSid.current = id;
      onCreate(id, nodes[0].user.replace(/\s+/g, " ").trim().slice(0, 40) || tr("Phiên code"));
    }
    const lean = nodes.map((n) => (n.steps ? {
      ...n, steps: n.steps.map((x) => (x.k === "tool" && x.image ? { ...x, image: undefined } : x)),
    } : n));
    const data = {
      ...(rawRef.current ?? {}), nodes: lean, sel, ws: true, perm: perm ?? undefined, model: model || undefined,
    };
    const json = JSON.stringify(data);
    ls.set("codeS:" + id, json);
    if (skipPush.current) { skipPush.current = false; pushed.current = json; return; }
    if (!codePrefsNow()?.sync || json === pushed.current) return;
    pushed.current = json;
    const at = id;
    pushSession(id, nodes[0]?.user.slice(0, 40) || tr("Phiên code"), data, (merged) => {
      if (loadedSid.current === at && !busyRef.current) apply(merged);
    });
  }, [nodes, sel, perm, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Phiên đang mở: nhận lượt mới từ máy chủ (thiết bị khác, lượt chạy nền) khi ở đây không có lượt nào.
  useEffect(() => {
    if (sid === null || !cp?.sync) return;
    const t = setInterval(async () => {
      if (busyRef.current || document.hidden || loadedSid.current !== sid) return;
      const r = await getServerSession(sid, sessionBase(sid));
      if (!r || r.same || !r.data || busyRef.current || loadedSid.current !== sid) return;
      setSessionBase(sid, r.updated);
      let cur: Record<string, unknown> | null = null;
      try { cur = JSON.parse(ls.get("codeS:" + sid) ?? "null"); }
      catch (e) { console.warn("[code-space] phiên lưu trên máy hỏng", e); }
      apply(mergeSession(cur, r.data));
    }, 5000);
    return () => clearInterval(t);
  }, [sid, cp?.sync]); // eslint-disable-line react-hooks/exhaustive-deps

  const runAgent = (id: number, hist: CNode[], text: string, s: number) => {
    const g = ++gen.current, ac = new AbortController();
    abort.current = ac; live.current = s;
    setBusy(true);
    metaRef.current(s, { running: true, state: null, reason: null });
    const messages = hist.flatMap((n) => [
      {
        role: "user",
        content: n.user + (n.hid ? "\n\n" + n.hid : "") + n.atts.map((a) => `\n\n[${a.name}]\n${a.text}`).join(""),
      },
      ...(n.ai && n.id !== id ? [{ role: "assistant", content: n.ai + workLog(n.steps) }] : []),
    ]);
    const style = cp?.style ?? "default";
    const system = [
      MODE_SYS.auto, `Gợi ý giai đoạn mở đầu cho yêu cầu này: ${guessMode(text)} (tự đổi nếu thấy cần).`,
      STYLE_SYS[style], SECRET_NOTE,
    ].filter(Boolean).join("\n\n");
    const cur = hist[hist.length - 1];
    const node = cur?.id === id ? { ...cur, ai: "", steps: undefined, done: false } : undefined;
    void (async () => {
      try {
        await streamAgent({
          sid: String(s), system, messages, model, skills: true, effort: getActiveEffort(), files: [],
          perm: permRef.current, node, mode: "auto",
        }, onLine(id, s, g, () => 0), ac.signal);
      } catch (e) {
        if (alreadyRunning(e) && g === gen.current) {
          setNodes((ns) => ns.filter((x) => x.id !== id));
          say(tr("Phiên này đang chạy ở tab hoặc thiết bị khác. Synchro nối vào lượt đó."));
          abort.current = null;
          void resume(s, new Set(), true);
          return;
        }
        if (!ac.signal.aborted && g === gen.current) {
          const error = (e as Error).message || "Không kết nối được agent.";
          patchNode(id, (n) => foldAgentEvent(n, { t: "error", error }));
        }
      }
      finish(id, s, g);
    })();
  };

  // Workspace không dùng được và người dùng chọn "Trả lời không cần workspace": một lượt chat với model, nói rõ là
  // không đọc hay sửa được tệp nào. Các lượt sau của phiên đó đi thẳng đường này cho tới khi workspace dùng lại được.
  const runChat = (id: number, hist: CNode[], text: string, s: number) => {
    const g = ++gen.current, ac = new AbortController();
    abort.current = ac; live.current = s;
    setBusy(true);
    metaRef.current(s, { running: true, state: null, reason: null });
    const messages: LLMMsg[] = hist.flatMap((n) => [
      { role: "user" as const, content: n.user + (n.hid ? "\n\n" + n.hid : "") },
      ...(n.ai && n.id !== id ? [{ role: "assistant" as const, content: n.ai + workLog(n.steps) }] : []),
    ]);
    const system = [
      "Bạn là Synchro Code, trợ lý lập trình. Lượt này không có workspace: bạn không đọc hay sửa được tệp nào của "
        + "người dùng, đừng nói như đã làm.",
      MODE_SYS.auto, STYLE_SYS[cp?.style ?? "default"],
      `Gợi ý giai đoạn mở đầu cho yêu cầu này: ${guessMode(text)} (tự đổi nếu thấy cần).`, SECRET_NOTE,
    ].filter(Boolean).join("\n\n");
    void (async () => {
      let reply: string;
      try {
        reply = await callLLM(system, messages, 2500, undefined, true, { feature: "code", signal: ac.signal });
      } catch (e) {
        if (ac.signal.aborted || g !== gen.current) return;
        console.warn("[code-space] trả lời không cần workspace lỗi", e);
        reply = e instanceof LLMError && e.message && !/^(LLM|Run|Lỗi) \d+$/.test(e.message) ? e.message
          : tr("Không thể kết nối tới model. Vui lòng thử lại.");
      }
      if (g !== gen.current) return;
      patchNode(id, (n) => ({ ...n, ai: reply }));
      finish(id, s, g);
    })();
  };
  // Hỏi trạng thái workspace rồi mới chạy: chưa biết thì không tự chuyển sang trả lời suông (người dùng tưởng repo đang
  // được sửa). Đang hỏi thì đã coi là đang làm (hiện nút Dừng, không gửi được lượt thứ hai).
  const start = (id: number, hist: CNode[], text: string, s: number) => {
    const g = ++gen.current;
    setBusy(true); busyRef.current = true;
    void wsStatus().catch((e: unknown) => ({ available: false, reason: (e as Error).message })).then((st) => {
      if (g !== gen.current) return;
      if (st.available) { runAgent(id, hist, text, s); return; }
      if (hist.some((n) => n.noWs)) {
        patchNode(id, (x) => ({ ...x, noWs: true }));
        runChat(id, hist, text, s);
        return;
      }
      setBusy(false);
      patchNode(id, (x) => ({ ...x, done: true, wsWait: st.reason || tr("Workspace chưa sẵn sàng.") }));
    });
  };
  const send = (text: string) => {
    if (!text.trim() || busyRef.current) return false;
    // Che khóa API, mã truy cập, mật khẩu ngay ở trình duyệt trước khi lưu hay gửi đi (luôn bật).
    const r = redact(text.trim());
    if (r.count) say(tf("Đã bảo vệ {n} thông tin nhạy cảm tại trình duyệt", { n: r.count }));
    const t = r.text;
    const parent = path.length ? path[path.length - 1].id : 0;
    const n: CNode = { id: Date.now(), parent, user: t, atts: [], ai: "", done: false, mode: "auto", time: Date.now() };
    const s = loadedSid.current ?? n.id;
    setNodes((ns) => [...ns, n]);
    setSel((x) => ({ ...x, [parent]: n.id }));
    start(n.id, [...path, n], t, s);
    return true;
  };
  /** Lượt đang chờ workspace: thử lại, hay trả lời không cần workspace. */
  const wsRetry = (n: CNode) => {
    if (busyRef.current) return;
    patchNode(n.id, (x) => ({ ...x, done: false, wsWait: undefined }));
    start(n.id, path, n.user, loadedSid.current ?? n.id);
  };
  const wsSkip = (n: CNode) => {
    if (busyRef.current) return;
    patchNode(n.id, (x) => ({ ...x, done: false, wsWait: undefined, noWs: true }));
    runChat(n.id, path, n.user, loadedSid.current ?? n.id);
  };
  const stop = () => {
    const s = live.current ?? loadedSid.current;
    if (s != null) { void stopAgent(s); metaRef.current(s, { running: false }); }
    gen.current++; abort.current?.abort(); abort.current = null; live.current = null;
    setNodes((ns) => ns.map((n) => (n.done ? n : closeFolded({ ...n, done: true, stopped: true }))));
    setBusy(false);
  };
  // Nhắn thêm khi agent đang làm: máy chủ ghép vào bước kế tiếp của lượt đang chạy.
  const steer = async (text: string) => {
    const s = live.current ?? loadedSid.current;
    if (s == null || !text.trim()) return false;
    const r = await fetch("/api/agent/steer", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sid: String(s), text }),
    }).catch((e: unknown) => { console.warn("[code-space] nhắn thêm không gửi được", e); return null; });
    if (!r?.ok) say(tr("Không gửi được tin nhắn thêm. Thử lại sau khi lượt này xong."));
    return !!r?.ok;
  };
  const answer = async (id: string, ok: boolean, always = false) => {
    const err = await answerAsk(id, ok, { always });
    if (err) say(tr(err));
  };
  const setMode = (mode: PermMode) => setPerm({ mode, allow: permRef.current.allow });
  return {
    path, busy, perm: permNow, setMode, send, stop, steer, answer, wsRetry, wsSkip, loaded, hasSession: sid !== null,
  };
}
