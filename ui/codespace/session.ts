"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Một phiên Synchro Code trong không gian Levitate (/code): đọc / lưu phiên (cùng chỗ lưu và cùng đồng bộ máy chủ với
// khung Code cũ, nên một phiên mở được ở cả hai), gửi lượt cho agent ở máy chủ kèm tệp, đính kèm bằng chữ và tệp ngữ
// cảnh, nhận từng sự kiện, Dừng, nhắn thêm khi đang chạy, trả lời câu hỏi duyệt. Lượt chạy ở máy chủ độc lập với trang:
// rời trang hay tải lại không dừng lượt, chỉ nút Dừng mới dừng. Tin nhắn gửi trong lúc agent đang làm luôn được giữ:
// ghép vào lượt đang chạy, hoặc gửi thành lượt mới khi lượt xong; không có đường nào biến nó thành lệnh dừng.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AStep, OnAnswer, TView } from "../agentui";
import { workLog } from "../codeconst";
import {
  answerAsk, codePrefsNow, getServerSession, mergeSession, newestPerm, pushSession, pushWaiting, sessionBase,
  setSessionBase, tightenRun, useCodePrefs, type SessionState,
} from "../codesync";
import { isStyle, type CodeStyle } from "../../shared/codestyle";
import type { PermMode } from "../../shared/types/code";
import type { OrchState } from "../../shared/orchestra";
import { closeFolded, foldAgentEvent, interruptFolded } from "../../shared/agentfold";
import { sessionTitle } from "../../shared/sessiontitle";
import {
  agentRunInfo, alreadyRunning, attachAgent, GONE, stopAgent, streamAgent, wsStatus, type AgentLine, type PlanItem,
} from "../wsclient";
import { callLLM, getActiveEffort, hasLLM, LLMError, takeSkillsUsed, type LLMMsg } from "../llm";
import { hasHidden, noteTags, redact, unredact } from "../devtools";
import { refreshUsage } from "../usagering";
import { modelCtx, refreshModels } from "../models";
import { fileContext, getStatus, readyFiles, saveDoc } from "../filestate";
import { pickRelevantTS } from "../heavy";
import { orchTag, watchOrch } from "../orchwatch";
import { noteFlow } from "../orchflows";
import { usePref } from "../store";
import { ls } from "../userscope";
import { keepDraft, readDraft } from "../formdraft";
import { tf, tr } from "../i18n";
import {
  afterDone, ctxRoom, histOf, KEEP_TURNS, MAX_TOK, nextLater, RULES0, ruleText, sentNote, steerDelivered, steerRefused,
  SUMMARY_SYS, systemFor, toSummarize, transcript, userContent, type Att, type Ctx, type Queued, type Rules, type Sent,
} from "./compose";
import { draftFollows, keepQueue, keptQueue, undelivered } from "./solid/drafts";
import { keysAfterTurn, type KeyAsk } from "./solid/keys";
import { acceptCode, type Accepted, type AcceptOpts } from "./solid/accept";
import { useViewPref } from "./viewpref";
import { getCodeTeam } from "./teampref";
import { pickBody, pickSys, type Pick } from "./powers/picks";
import { asProj, type ProjRef } from "./powers/projects";
import { teamRow } from "./powers/workflow";
import { sayUnseen } from "./sight";

export type CNode = {
  id: number; parent: number; user: string; hid?: string; atts: Att[]; files?: Sent[]; ai: string;
  /** Connector, kỹ năng, ghi chú Brain người dùng chọn cho tin này. */
  picks?: Pick[];
  done: boolean; stopped?: boolean; mode: string; time: number; skills?: string[]; steps?: AStep[]; plan?: PlanItem[];
  usage?: { input: number; output: number }; auto?: boolean; wsWait?: string; noWs?: boolean; orch?: OrchState;
  /** Thời gian lượt chạy (ms), ghi lúc xong: dòng "Đã làm trong …" của lượt cũ. */
  took?: number;
  /** Lượt làm gọn phiên: ai là bản tóm tắt thay cho phần đầu của hội thoại khi gửi cho model. */
  sum?: boolean;
};
export type Meta = { state?: SessionState; reason?: string | null; running?: boolean };
/** at: lúc người dùng chọn chế độ (hay bỏ các khóa đã cho phép), để so với bản của thiết bị khác. */
export type Perm = { mode: PermMode; allow: string[]; at?: number };
/** Tin chờ gửi của một phiên (sid): hàng chờ thuộc phiên, đổi phiên không gửi nhầm sang phiên khác. */
export type QItem = Queued & { sid: number };
export type SendOpts = { atts?: Att[]; files?: Sent[]; hid?: string; strict?: boolean;
  picks?: Pick[] };
type Opts = {
  sid: number | null; model: string; say: (m: string) => void;
  onCreate: (id: number, title: string) => void; onMeta: (id: number, m: Meta) => void;
  /** Agent mở một khung workspace (terminal khi chạy lệnh, trình duyệt, tệp vừa sửa). */
  onUi?: (e: Extract<AgentLine, { t: "ui" }>) => void;
  /** Phiên làm trong một thư mục trên máy Mac: tệp không nằm trong workspace đám mây. */
  onMac?: boolean;
};

// Lượt đã lưu mà chưa xong: coi là xong để hiện, nhưng nhớ lại để hỏi máy chủ phần còn thiếu.
const settle = (n: CNode): CNode => (n.auto && !n.done ? n : closeFolded({ ...n, done: true }));
// Thẻ đang đợi người dùng duyệt hay chọn.
const CARD = '[data-testid="interaction-takeover-card"]';
const PERM_DRAFT = "codePerm", PROJ_DRAFT = "codeProject";

/** Phiên mới vừa có mã (tin đầu tiên, Terminal, thư mục trên máy): quyền và dự án đã chọn trước đó theo sang phiên. */
export function movePermDraft(id: number) {
  draftFollows(id);
  const perm = readDraft<Perm>(PERM_DRAFT), project = readDraft<ProjRef>(PROJ_DRAFT);
  if (!perm && !project) return;
  keepDraft(PERM_DRAFT, null); keepDraft(PROJ_DRAFT, null);
  ls.set("codeS:" + id, JSON.stringify({ perm: perm ?? undefined, project: project ?? undefined }));
}

/** Màn phiên mới mở kế tiếp thuộc dự án này. */
export const startInProject = (p: ProjRef) => keepDraft(PROJ_DRAFT, p);

export function useCodeSession({ sid, model, say, onCreate, onMeta, onUi, onMac }: Opts) {
  const cp = useCodePrefs();
  const [nodes, setNodes] = useState<CNode[]>([]);
  const [sel, setSel] = useState<Record<number, number>>({});
  const [perm, setPerm] = useState<Perm | null>(null);
  const [ctx, setCtx] = useState<Ctx[]>([]);
  // Dự án của phiên: tệp, hướng dẫn và kỹ năng của dự án vào mọi lượt (server/agentpowers.ts).
  const [project, setProj] = useState<ProjRef | null>(null);
  // Kiểu trả lời, kiểu xem của phiên (null: theo mặc định ở Cài đặt); gợi ý câu nhắn tiếp sau mỗi lượt.
  const [style, setStyle] = useState<CodeStyle | null>(null);
  const [view, setView] = useState<TView | null>(null);
  const [suggest, setSuggest] = useState("");
  const [kept] = useState(keptQueue);
  const [queue, setQueue] = useState<QItem[]>(kept.items);
  // Vừa mở phiên, chưa biết ở máy chủ có lượt đang chạy không: tin chờ từ lần mở trước khoan gửi.
  const [asking, setAsking] = useState(false);
  const [keyAsk, setKeyAsk] = useState<KeyAsk | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // Workspace dùng được không (lần hỏi gần nhất): chỉ để ước lượng phần lời nhắc công cụ trong bảng ngữ cảnh.
  const [wsOk, setWsOk] = useState<boolean | null>(null);
  // Chế độ làm việc và luật dự án dùng chung mọi phiên, như khung Code cũ (cùng khóa lưu).
  const [mode, setMode] = usePref("codeMode", "auto");
  const [rules, setRules] = usePref<Rules>("codeRules", RULES0);
  const viewDef = useViewPref();
  const permNow: Perm = perm ?? {
    // Toàn quyền và Tự động cùng cần cho phép ở Cài đặt; trên máy Mac thì Toàn quyền do app giữ (machine/mode.ts).
    mode: !cp ? "auto" : !cp.allowBypass && cp.permMode !== "ask" ? "edits" : cp.permMode, allow: [],
  };
  const styleNow: CodeStyle = style ?? cp?.style ?? "default";
  const permRef = useRef(permNow); permRef.current = permNow;
  // Chưa chọn ở phiên này và cài đặt tài khoản chưa tải xong: chế độ đang hiện chỉ là đoán, không gửi như lựa chọn.
  const permSure = useRef(false); permSure.current = !!perm || !!cp;
  const projRef = useRef(project); projRef.current = project;
  const styleRef = useRef(styleNow); styleRef.current = styleNow;
  const rulesRef = useRef(rules); rulesRef.current = rules;
  const metaRef = useRef(onMeta); metaRef.current = onMeta;
  const uiRef = useRef(onUi); uiRef.current = onUi;
  const ctxRef = useRef(ctx); ctxRef.current = ctx;
  const nodesRef = useRef(nodes); nodesRef.current = nodes;
  const macRef = useRef(!!onMac); macRef.current = !!onMac;
  const loadedSid = useRef<number | null | undefined>(undefined);
  const gen = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const live = useRef<number | null>(null);
  // Lượt đang chạy là lượt agent ở máy chủ (nhận được tin nhắn thêm); lượt trả lời không có workspace thì không.
  const agentOn = useRef(false);
  const rawRef = useRef<Record<string, unknown> | null>(null);
  const skipPush = useRef(false), pushed = useRef("");
  // Mục của phiên người dùng đã chọn ở trang này từ lúc mở phiên: bản máy chủ tới sau không được đổi lại.
  const picked = useRef(new Set<"style" | "view" | "project">());
  const busyRef = useRef(false); busyRef.current = busy;
  const strictRef = useRef(false);
  const joinTried = useRef(false);
  // Lời báo đổi model đã hiện ở phiên nào (máy chủ gửi lại mỗi lượt khi gói vẫn chưa có agent; chỉ báo một lần).
  const swapTold = useRef(new Set<string>());
  // Tình trạng nhóm vừa ghi lên hàng phiên: nhóm báo tiến độ liên tục, chỉ ghi khi nó đổi.
  const teamTold = useRef("");
  // Tệp ngữ cảnh lúc gửi từng tin, để khi chuyển nhánh hội thoại khôi phục đúng tệp của nhánh đó.
  const snapRef = useRef(new Map<number, Ctx[]>());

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
  // Đổi hàng chờ của đúng một phiên.
  const qFor = (s: number, f: (q: Queued[]) => Queued[]) => setQueue((all) => [
    ...all.filter((x) => x.sid !== s), ...f(all.filter((x) => x.sid === s)).map((x) => ({ ...x, sid: s })),
  ]);

  useEffect(() => { keepQueue(queue); }, [queue]);
  useEffect(() => {
    if (kept.lost.length) say(tf("Tệp {names} của tin chờ không còn sau khi tải lại trang. Hãy đính kèm lại nếu cần.",
      { names: kept.lost.join(", ") }));
  }, [kept, say]);

  const apply = (s: Record<string, unknown> | null) => {
    skipPush.current = true;
    rawRef.current = s;
    // Làm gọn bị ngắt giữa chừng (tải lại trang) thì chưa có bản tóm tắt: bỏ lượt đó, hội thoại vẫn nguyên.
    const all = ((s?.nodes as CNode[] | undefined) ?? []).filter((n) => !n.sum || n.ai);
    for (const n of all) noteTags([n.user, n.hid, n.ai, ...(n.atts ?? []).map((a) => a.text)].join("\n"));
    setNodes(all.map((n) => settle({ ...n, atts: n.atts ?? [] })));
    setSel((s?.sel as Record<number, number>) ?? {});
    setCtx((s?.ctx as Ctx[] | undefined) ?? []);
    const pm = s?.perm as Partial<Perm> | undefined;
    setPerm(pm?.mode ? { mode: pm.mode, allow: pm.allow ?? [], at: pm.at } : null);
    setProj(asProj(s?.project));
    setStyle(isStyle(s?.style) ? s.style : null);
    setView(s?.view === "normal" || s?.view === "thinking" || s?.view === "verbose" ? s.view : null);
    setSuggest(typeof s?.suggest === "string" ? s.suggest : "");
  };

  // Bản máy chủ của phiên đang mở (bản lưu trên máy theo kịp trạng thái trang: ghi ngay mỗi lần đổi). Riêng quyền so
  // với chính trang này: bộ nhớ trình duyệt đầy hay tab khác ghi đè thì bản lưu trên máy có thể là quyền cũ.
  const absorb = (id: number, remote: Record<string, unknown>) => {
    let cur: Record<string, unknown> | null = null;
    try { cur = JSON.parse(ls.get("codeS:" + id) ?? "null"); }
    catch (e) { console.warn("[code-space] phiên lưu trên máy hỏng", e); }
    if (cur && permRef.current.at) cur = { ...cur, perm: newestPerm(cur.perm, permRef.current) };
    apply(mergeSession(cur, remote, picked.current));
  };

  // Sự kiện của lượt. replay: số sự kiện đã có trước khi nối lại, để không báo lại những gì người dùng đã thấy.
  const onLine = (id: number, s: number, g: number, replay: () => number) => (e: AgentLine) => {
    if (g !== gen.current || e.t === "run" || e.t === "end") return;
    const old = !!e.s && e.s <= replay();
    patchNode(id, (n) => foldAgentEvent(n, e));
    if (e.t === "ask" || e.t === "question" || e.t === "asked" || e.t === "answered") teamTold.current = "";
    if (e.t === "ask") {
      metaRef.current(s, { running: true, state: "blocked", reason: `Chờ bạn duyệt: ${e.title}` });
      if (!old) sayUnseen(CARD, () => say(tr("Synchro đang chờ bạn duyệt")));
    } else if (e.t === "question") {
      metaRef.current(s, { running: true, state: "blocked", reason: `Hỏi bạn: ${e.qs[0]?.q ?? ""}` });
      if (!old) sayUnseen(CARD, () => say(tr("Synchro cần bạn chọn")));
    } else if (e.t === "asked" || e.t === "answered") metaRef.current(s, { running: true, state: null, reason: null });
    // Chưa biết chế độ thật thì không ghi chế độ đang đoán thành lựa chọn của phiên: lượt sau hỏi lại lệnh đó.
    else if (e.t === "perm") { if (permSure.current) setPerm({ ...permRef.current, allow: e.allow }); }
    else if (e.t === "orch") {
      noteFlow(`code-${s}-${id}`, { chat: `code:${s}`, state: e.state, live: true });
      const r = teamRow(e.state), told = `${id}:${r.state}:${r.reason}`;
      if (told !== teamTold.current) { teamTold.current = told; metaRef.current(s, { running: true, ...r }); }
    }
    else if (e.t === "meta") {
      if (e.suggest) setSuggest(e.suggest);
      metaRef.current(s, { state: e.state as SessionState, reason: e.reason, running: false });
    } else if (e.t === "swap") {
      // Gói chưa có agent viết code / model đã chọn, hay hãng đã gỡ model: lượt chạy bằng model thường. Lựa chọn của
      // người dùng giữ nguyên (máy chủ tự quay lại agent khi gói có); chỉ báo ngắn một lần mỗi phiên.
      const told = `${s}:${e.plan}:${e.missing}:${e.model}`;
      if (old || swapTold.current.has(told)) return;
      swapTold.current.add(told);
      const vars = { plan: e.plan, missing: e.missing, model: e.name };
      say(e.gone ? tf("Hãng đã gỡ {missing} nên lượt này dùng {model}.", vars)
        : e.behind ? tf("{missing} cần bản CLI mới hơn nên lượt này dùng {model}.", vars)
        : tf("Gói {plan} của bạn chưa có {missing} nên lượt này dùng {model}.", vars));
      void refreshModels();
    } else if (e.t === "ui") {
      // Sự kiện cũ phát lại khi nối vào lượt (tải lại trang) không mở lại khung người dùng đã đóng.
      if (!old) uiRef.current?.(e);
    } else if (e.t === "steer") qFor(s, (q) => steerDelivered(q, e.text));
    else if (e.t === "done") {
      refreshUsage();
      // Tin nhắn thêm tới sau bước cuối của agent: thành lượt mới ngay khi xong.
      qFor(s, (q) => afterDone(q, e.steer ?? []));
    }
  };
  const finish = (id: number, s: number, g: number) => {
    if (g !== gen.current) return;
    live.current = null; abort.current = null; agentOn.current = false;
    patchNode(id, (n) => closeFolded({ ...n, done: true, took: n.took ?? Math.max(0, Date.now() - n.time) }));
    setBusy(false);
    // Tin steer còn chờ khi luồng đã đóng (mất kết nối trước sự kiện "done"): gửi sau, không mất.
    qFor(s, (q) => afterDone(q, []));
    metaRef.current(s, { running: false });
    void checkKeys(id, s);
  };
  // Phiên không có nhãn khóa nào thì không hỏi máy chủ.
  const checkKeys = async (id: number, s: number) => {
    // Bước cuối của lượt vừa tới, chờ trang vẽ xong mới có trong danh sách.
    await new Promise((r) => setTimeout(r, 300));
    const list = nodesRef.current, n = list.find((x) => x.id === id);
    if (macRef.current || !n?.steps?.length) return;
    if (!JSON.stringify([list, ctxRef.current]).includes("<REDACTED_KEY_")) return;
    try {
      const r = await keysAfterTurn(s, id, n.steps);
      if (!r || loadedSid.current !== s) return;
      setKeyAsk(r.ask ?? null);
      if (!r.lost.length) return;
      const note = tf("Khóa đã ẩn trong {files} không còn giữ ở trang này nên chỗ đó đang để trống. Hãy tự điền.",
        { files: r.lost.join(", ") });
      patchNode(id, (x) => ({ ...closeFolded(foldAgentEvent(x, { t: "text", text: `\n\n${note}` })), done: true }));
      say(note);
    } catch (e) { console.warn("[code-space] chưa kiểm tra được khóa đã ẩn trong tệp", e); }
  };
  // Mở phiên: lượt còn ở máy chủ (đang chạy, hay xong khi không ai xem) thì nhận lại từ đầu và theo dõi tiếp.
  // force: vừa bị từ chối vì phiên đang có lượt; lượt đó có thể đã xong ngay sau đó, vẫn lấy kết quả về.
  const resume = async (s: number, undone: Set<number>, force = false) => {
    const info = await agentRunInfo(s);
    if (loadedSid.current !== s || abort.current) return false;
    if (info?.gone && undone.size) {
      setNodes((ns) => ns.map((n) => (undone.has(n.id) && !n.auto && !n.noWs ? interruptFolded(n, GONE) : n)));
      return false;
    }
    if (!info?.node || (!info.running && !undone.has(info.node) && !force)) return false;
    const id = info.node, g = ++gen.current, ac = new AbortController();
    abort.current = ac; live.current = info.running ? s : null; agentOn.current = !!info.running;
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
        if (typeof head.parent === "number") {
          const p = head.parent;
          setSel((x) => (x[p] === id ? x : { ...x, [p]: id }));
        }
      } else if (e.t === "end") { if (e.stopped && g === gen.current) patchNode(id, (n) => ({ ...n, stopped: true })); }
      else each(e);
    }, ac.signal);
    finish(id, s, g);
    return true;
  };

  useEffect(() => {
    if (loadedSid.current === sid) return;
    loadedSid.current = sid;
    picked.current.clear();
    gen.current++; abort.current?.abort(); abort.current = null; live.current = null; agentOn.current = false;
    setBusy(false); setKeyAsk(null);
    // Phiên mới chưa có mã nên chưa có chỗ lưu: quyền đã chọn nằm ở bản nháp của tab, tải lại trang không về mặc định.
    let s: Record<string, unknown> | null = sid === null
      ? { perm: readDraft(PERM_DRAFT), project: readDraft(PROJ_DRAFT) } : null;
    try { if (sid !== null) s = JSON.parse(ls.get("codeS:" + sid) ?? "null"); }
    catch (e) { console.warn("[code-space] phiên lưu trên máy hỏng", e); }
    const undone = new Set(((s?.nodes as CNode[] | undefined) ?? []).filter((n) => !n.done).map((n) => n.id));
    apply(s);
    setLoaded(true);
    setAsking(sid !== null);
    if (sid === null) return;
    // Hỏi xong máy chủ: tin nhắn thêm đã vào lượt thì bỏ, chưa vào mà lượt không còn chạy thì thành tin gửi sau.
    const go = async () => {
      await resume(sid, undone);
      if (loadedSid.current !== sid) return;
      qFor(sid, (q) => afterDone(undelivered(q, nodesRef.current), []));
      setAsking(false);
    };
    if (!s && codePrefsNow()?.sync !== false) {
      void getServerSession(sid).then((r) => {
        if (loadedSid.current !== sid) return;
        if (r?.data) {
          setSessionBase(sid, r.updated);
          for (const n of (r.data.nodes as CNode[] | undefined) ?? []) if (!n.done) undone.add(n.id);
          apply(r.data);
          if (r.suggest) setSuggest(r.suggest);
        }
        void go();
      });
    } else void go();
  }, [sid]); // eslint-disable-line react-hooks/exhaustive-deps
  // Hỏi một lần workspace có dùng được không, cho bảng ngữ cảnh (lượt gửi luôn hỏi lại trước khi chạy).
  useEffect(() => {
    void wsStatus().then((st) => setWsOk(!!st.available), (e: unknown) => {
      console.warn("[code-space] chưa hỏi được trạng thái workspace", e);
      setWsOk(false);
    });
  }, []);

  // Lưu ở máy và đồng bộ máy chủ khi nội dung thật sự đổi. Giữ nguyên các phần khung Code cũ lưu mà ở đây không dùng.
  useEffect(() => {
    if (!loaded || loadedSid.current !== sid) return;
    let id = sid;
    if (id === null) {
      if (!nodes.length) { skipPush.current = false; return; }
      // Phiên cũ vừa đóng (đổi sang phiên mới, hay bị xóa) mà lượt của nó còn trong bộ nhớ: không tạo lại phiên đó.
      if (skipPush.current) return;
      id = nodes[0].id;
      loadedSid.current = id;
      onCreate(id, sessionTitle(nodes[0].user) || tr("Phiên code"));
    }
    const lean = nodes.map((n) => (n.steps ? {
      ...n, steps: n.steps.map((x) => (x.k === "tool" && x.image ? { ...x, image: undefined } : x)),
    } : n));
    const data = {
      ...(rawRef.current ?? {}), nodes: lean, sel, ctx, ws: true, perm: perm ?? undefined, style: style ?? undefined,
      view: view ?? undefined, suggest: suggest || undefined, model: model || undefined,
      // Đã bỏ dự án thì ghi null: khóa vắng mặt thì lần gộp sau lấy lại dự án cũ từ máy chủ.
      project: project ?? (rawRef.current?.project !== undefined ? null : undefined),
    };
    const json = JSON.stringify(data);
    ls.set("codeS:" + id, json);
    if (skipPush.current) { skipPush.current = false; pushed.current = json; return; }
    if (!codePrefsNow()?.sync || json === pushed.current) return;
    pushed.current = json;
    const at = id;
    pushSession(id, sessionTitle(nodes[0]?.user ?? ""), data, (merged) => {
      if (loadedSid.current !== at) return;
      if (!busyRef.current) { absorb(at, merged); return; }
      // Đang có lượt nên chưa nhận cả bản gộp, nhưng quyền vừa chọn ở nơi khác thì nhận ngay: lần lưu sau của trang này
      // không ghi lại quyền cũ lên máy chủ.
      const p = newestPerm(permRef.current, merged.perm, permRef.current) as Perm;
      if (p !== permRef.current) setPerm(p);
    });
  }, [nodes, sel, ctx, perm, style, view, suggest, project, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Phiên đang mở: nhận lượt mới từ máy chủ (thiết bị khác, lượt chạy nền) khi ở đây không có lượt nào.
  useEffect(() => {
    if (sid === null || !cp?.sync) return;
    const t = setInterval(async () => {
      const off = () => busyRef.current || loadedSid.current !== sid || pushWaiting(sid);
      if (document.hidden || off()) return;
      const r = await getServerSession(sid, sessionBase(sid));
      if (!r || r.same || !r.data || off()) return;
      setSessionBase(sid, r.updated);
      absorb(sid, r.data);
      if (r.suggest) setSuggest(r.suggest);
    }, 5000);
    return () => clearInterval(t);
  }, [sid, cp?.sync]);

  const liveCtx = () => ctxRef.current.filter((c) => !c.off);
  const sysOf = (cur: CNode, hist: CNode[],
    extra: { noWs?: boolean; snips?: { file: string; name: string; code: string }[] } = {}) =>
    systemFor({
      mode: cur.mode, text: cur.user, atts: cur.atts, style: styleRef.current, strict: strictRef.current,
      rule: ruleText(rulesRef.current), ctx: liveCtx(), room: roomFor(hist), ...extra,
    });
  // Chỗ còn lại cho tệp ngữ cảnh ở model đang chọn, sau phần hội thoại sẽ gửi (ước 3 chữ một token).
  const roomFor = (hist: CNode[]) => ctxRoom(modelCtx(model) ?? MAX_TOK,
    hist.reduce((n, x) => n + userContent(x).length + x.ai.length, 0) / 3);

  // Máy chủ từ chối vì phiên đang có lượt (tab hay thiết bị khác): không phải lỗi. Tin của người dùng vào hàng chờ,
  // trang nối vào lượt đang chạy (thấy chữ, bấm được Dừng), lượt đó xong thì tin tự gửi.
  const joinRun = async (s: number, cur: CNode) => {
    joinTried.current = true;
    abort.current = null; live.current = null; agentOn.current = false;
    setNodes((ns) => ns.filter((x) => x.id !== cur.id));
    setSel((x) => {
      if (x[cur.parent] !== cur.id) return x;
      const r = { ...x }; delete r[cur.parent]; return r;
    });
    qFor(s, (q) => [...q, {
      id: Date.now() + Math.random(), text: cur.user, mode: "later", hid: cur.hid, atts: cur.atts, files: cur.files,
      strict: strictRef.current, picks: cur.picks,
    }]);
    say(tr("Phiên này đang chạy ở tab hoặc thiết bị khác. Tin của bạn sẽ tự gửi khi lượt đó xong."));
    if (await resume(s, new Set(), true)) { joinTried.current = false; return; }
    if (loadedSid.current !== s || abort.current) return;
    // Không nối được để xem (lượt kia không kèm nội dung lượt): vẫn coi phiên là đang bận tới khi lượt đó xong, để
    // tin chờ không gửi sớm rồi bị từ chối lần nữa. Dừng ở đây (đổi gen) thì thôi chờ.
    const g = gen.current;
    setBusy(true);
    metaRef.current(s, { running: true });
    for (let i = 0; i < 600; i++) {
      const info = await agentRunInfo(s);
      if (g !== gen.current || loadedSid.current !== s || abort.current) return;
      if (!info?.running) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (g !== gen.current || loadedSid.current !== s || abort.current) return;
    joinTried.current = false;
    setBusy(false);
    metaRef.current(s, { running: false });
  };

  const runAgent = (id: number, all: CNode[], s: number) => {
    const hist = histOf(all);
    const g = ++gen.current, ac = new AbortController();
    abort.current = ac; live.current = s; agentOn.current = true;
    setBusy(true);
    metaRef.current(s, { running: true, state: null, reason: null });
    const cur = hist[hist.length - 1];
    const messages = hist.flatMap((n) => [
      { role: "user", content: userContent(n) + (n.id !== id ? sentNote(n.files) : "") },
      ...(n.ai && n.id !== id ? [{ role: "assistant", content: n.ai + workLog(n.steps) }] : []),
    ]);
    const system = sysOf(cur, hist);
    patchNode(id, (n) => ({ ...n, steps: [] }));
    void (async () => {
      try {
        const names = (cur.files ?? []).map((f) => f.name);
        const up = names.length ? await readyFiles(names) : { ok: [], errors: [] };
        // Nhớ mã tệp trên máy chủ: thẻ ảnh của tin này vẫn hiện ảnh sau khi tải lại trang.
        if (up.ok.length) {
          patchNode(id, (n) => ({
            ...n, files: n.files?.map((f) => ({ ...f, id: up.ok.find((o) => o.name === f.name)?.id ?? f.id })),
          }));
        }
        for (const err of up.errors) patchNode(id, (n) => foldAgentEvent(n, { t: "text", text: `⚠️ ${err}` }));
        if (g !== gen.current) return;
        const node = { ...cur, ai: "", steps: undefined, done: false };
        await streamAgent({
          sid: String(s), system, messages, model, skills: true, effort: getActiveEffort(), files: up.ok,
          // Không gửi chế độ thì máy chủ dùng quyền mặc định của tài khoản.
          perm: permSure.current ? permRef.current : { allow: [] }, node, mode: cur.mode,
          team: getCodeTeam() || undefined, picks: pickBody(cur.picks), project: projRef.current?.id,
        }, onLine(id, s, g, () => 0), ac.signal);
        joinTried.current = false;
      } catch (e) {
        if (alreadyRunning(e) && !joinTried.current && g === gen.current) { void joinRun(s, cur); return; }
        if (!ac.signal.aborted && g === gen.current) {
          const error = (e as Error).message || "Không kết nối được agent.";
          patchNode(id, (n) => foldAgentEvent(n, { t: "error", error }));
        }
      }
      finish(id, s, g);
    })();
  };

  // Workspace không dùng được và người dùng chọn "Trả lời không cần workspace": một lượt chat với model, nói rõ là
  // không đọc hay sửa được tệp nào. Tệp gửi kèm đi thẳng cho model như khung chat, @codebase chọn đoạn code liên quan
  // trong tệp ngữ cảnh, và nhóm Orchestra (nếu luật chia việc) hiện tiến độ trong lúc chờ.
  const runChat = (id: number, all: CNode[], s: number) => {
    const hist = histOf(all);
    const g = ++gen.current, ac = new AbortController();
    abort.current = ac; live.current = s; agentOn.current = false;
    setBusy(true);
    metaRef.current(s, { running: true, state: null, reason: null });
    const cur = hist[hist.length - 1];
    const messages: LLMMsg[] = hist.flatMap((n) => [
      { role: "user" as const, content: userContent(n) },
      ...(n.ai && n.id !== id ? [{ role: "assistant" as const, content: n.ai + workLog(n.steps) }] : []),
    ]);
    void (async () => {
      let reply: string, skills: string[] = [];
      try {
        if (cur.files?.length) {
          const fc = await fileContext(cur.files.map((f) => f.name));
          patchNode(id, (n) => ({ ...n, files: n.files?.map((f) => ({ ...f, id: getStatus(f.name)?.id ?? f.id })) }));
          if (fc.errors.length) say(fc.errors[0]);
          const last = messages[messages.length - 1];
          if (last && fc.blocks.length) last.content = [{ type: "text", text: String(last.content) }, ...fc.blocks];
        }
        const snips = /@codebase\b/i.test(cur.user) ? await pickRelevantTS(liveCtx(), cur.user, 5) : [];
        const system = [sysOf(cur, hist, { noWs: true, snips }), pickSys(cur.picks)].filter(Boolean).join("\n\n");
        if (!hasLLM) throw new LLMError(tr("Synchro chưa được kết nối với model nào."), 503);
        const tag = orchTag("code");
        // Không bỏ qua bản chụp sau khi Dừng: bản "đã dừng" cuối cùng vẫn thuộc đúng tin này.
        const end = watchOrch(tag, (orch) => {
          noteFlow(`code-${id}`, { chat: `code:${s}`, state: orch, live: true });
          patchNode(id, (n) => ({ ...n, orch }));
        });
        try {
          const task = /^\s*\/commit\b/.test(cur.user) ? "commit" : undefined;
          reply = await callLLM(system, messages, 2500, { task }, true,
            { feature: "code", extra: { orchTag: tag }, signal: ac.signal, project: projRef.current?.id,
              pickedSkills: pickBody(cur.picks)?.skills });
        } finally { await end(true); }
        skills = [...new Set(takeSkillsUsed().filter((u) => u.kind === "skill").map((u) => u.name))];
      } catch (e) {
        if (ac.signal.aborted || g !== gen.current) return;
        console.warn("[code-space] trả lời không cần workspace lỗi", e);
        reply = e instanceof LLMError && e.message && !/^(LLM|Run|Lỗi) \d+$/.test(e.message) ? e.message
          : tr("Không thể kết nối tới model. Vui lòng thử lại.");
      }
      if (g !== gen.current) return;
      patchNode(id, (n) => ({ ...n, ai: reply, skills: skills.length ? skills : n.skills }));
      finish(id, s, g);
    })();
  };
  // Hỏi trạng thái workspace rồi mới chạy: chưa biết thì không tự chuyển sang trả lời suông (người dùng tưởng repo đang
  // được sửa). Đang hỏi thì đã coi là đang làm (hiện nút Dừng, không gửi được lượt thứ hai).
  const start = (id: number, hist: CNode[], s: number) => {
    const g = ++gen.current;
    setBusy(true); busyRef.current = true;
    void wsStatus(s).catch((e: unknown) => ({ available: false, reason: (e as Error).message })).then((st) => {
      if (g !== gen.current) return;
      setWsOk(!!st.available);
      if (st.available) { runAgent(id, hist, s); return; }
      if (hist.some((n) => n.noWs)) {
        patchNode(id, (x) => ({ ...x, noWs: true }));
        runChat(id, hist, s);
        return;
      }
      setBusy(false);
      patchNode(id, (x) => ({ ...x, done: true, wsWait: st.reason || tr("Workspace chưa sẵn sàng.") }));
    });
  };
  /** Gửi một lượt mới. Trả về false khi không gửi (đang có lượt, hay không có gì để gửi). */
  const send = (text: string, o: SendOpts = {}) => {
    if (busyRef.current) return false;
    // Che khóa API, mã truy cập, mật khẩu ngay ở trình duyệt trước khi lưu hay gửi đi (luôn bật), cả trong đính kèm.
    let count = 0;
    const r = redact(text.trim()); count += r.count;
    const atts = (o.atts ?? []).map((a) => {
      const x = redact(a.text); count += x.count;
      return { ...a, text: x.text, pills: undefined };
    });
    if (count) say(tf("Đã bảo vệ {n} thông tin nhạy cảm tại trình duyệt", { n: count }));
    const files = o.files ?? [], picks = o.picks?.length ? o.picks : undefined;
    if (!r.text && !atts.length && !files.length) return false;
    strictRef.current = !!o.strict;
    setSuggest("");
    const parent = path.length ? path[path.length - 1].id : 0;
    const n: CNode = {
      id: Date.now(), parent, user: r.text || "Xem nội dung đính kèm", hid: o.hid, atts,
      files: files.length ? files : undefined, picks, ai: "", done: false, mode, time: Date.now(),
    };
    const s = loadedSid.current ?? n.id;
    snapRef.current.set(n.id, ctxRef.current);
    setNodes((ns) => [...ns, n]);
    setSel((x) => ({ ...x, [parent]: n.id }));
    start(n.id, [...path, n], s);
    return true;
  };
  /** Tin đi cùng một nút (Bung đoạn code bị ẩn, Inline Edit, trích dẫn): đang có lượt thì vào hàng "gửi sau" của
   *  phiên, không bị bỏ và không dừng lượt đang chạy. */
  const sendOrLater = (text: string, o: SendOpts = {}) => {
    if (!busyRef.current) return send(text, o);
    const s = live.current ?? loadedSid.current;
    if (s == null) return false;
    qFor(s, (q) => [...q, {
      id: Date.now() + Math.random(), text: redact(text.trim()).text, mode: "later", hid: o.hid, atts: o.atts,
      files: o.files, strict: o.strict, picks: o.picks,
    }]);
    sayUnseen(".cs-queue", () => say(tr("Đã xếp vào hàng chờ, gửi khi lượt này xong")));
    return true;
  };
  /** Con của một lượt (các nhánh của cùng một chỗ trong hội thoại), theo thứ tự tạo. */
  const kids = (parent: number) => nodes.filter((n) => n.parent === parent);
  /** Sửa một tin đã gửi: tạo nhánh mới cạnh tin cũ (bản cũ vẫn giữ, chuyển qua lại bằng ‹ ›) rồi chạy nhánh mới với
   *  lịch sử tới trước tin đó và đúng phần đính kèm của tin cũ. */
  const branch = (old: CNode, text: string) => {
    const t = redact(text.trim()).text;
    if (busyRef.current || !t) return false;
    const n: CNode = {
      id: Date.now(), parent: old.parent, user: t, hid: old.hid, atts: old.atts, files: old.files, ai: "", done: false,
      picks: old.picks, mode: old.mode, time: Date.now(),
    };
    const upto: CNode[] = [];
    for (const p of path) { if (p.id === old.id) break; upto.push(p); }
    snapRef.current.set(n.id, ctxRef.current);
    setNodes((ns) => [...ns, n]);
    setSel((x) => ({ ...x, [old.parent]: n.id }));
    start(n.id, [...upto, n], loadedSid.current ?? n.id);
    return true;
  };
  /** Chạy lại lượt cuối với cùng tin nhắn: xóa câu trả lời cũ của lượt đó rồi chạy như mới. */
  const retry = () => {
    const last = path[path.length - 1];
    if (!last || busyRef.current) return false;
    patchNode(last.id, (n) => ({
      ...n, ai: "", done: false, stopped: undefined, steps: undefined, plan: undefined, orch: undefined,
      skills: undefined, usage: undefined, took: undefined, wsWait: undefined, time: Date.now(),
    }));
    start(last.id, path, loadedSid.current ?? last.id);
    return true;
  };
  /** Chuyển sang nhánh khác của cùng một chỗ; khôi phục tệp ngữ cảnh đúng như lúc gửi nhánh đó (nếu còn nhớ). */
  const pickBranch = (parent: number, id: number) => {
    setSel((x) => ({ ...x, [parent]: id }));
    const snap = snapRef.current.get(id);
    if (snap) { setCtx(snap); say(tr("Đã khôi phục tệp theo nhánh này")); }
  };
  /** Chấp nhận bản sửa của một code block: ghi vào tệp trong workspace, và thay tệp cùng tên trong ngữ cảnh. Thư mục
   *  trên máy Mac, hay code còn chỗ "existing code", thì nhờ agent áp dụng. */
  const acceptFile = async (name: string, code: string, o: AcceptOpts = {}): Promise<Accepted> => {
    const s = loadedSid.current;
    if (macRef.current || hasHidden(code) || s == null) {
      const ok = sendOrLater(tf("Áp dụng bản sửa này vào tệp {name}", { name }), {
        hid: redact(`Sửa đúng tệp ${name} theo code dưới đây, giữ nguyên phần không nhắc tới:\n\n${code}`).text,
      });
      return ok ? { done: tf("Đã nhờ Levitate áp dụng vào {name}", { name }) }
        : { error: tr("Chưa gửi được. Hãy thử lại.") };
    }
    const r = await acceptCode(s, name, code, o);
    if ("done" in r) {
      const same = (x: Ctx) => x.name === name || x.name.endsWith("/" + name);
      setCtx((c) => (c.some(same) ? c.map((x) => (same(x) ? { ...x, text: redact(code).text } : x)) : c));
    }
    return r;
  };
  /** Code block còn chỗ "existing code": nhờ viết lại đầy đủ tệp đó. */
  const expandHidden = (name: string, code: string) => sendOrLater(
    `Viết đầy đủ tệp ${name}, thay mọi chỗ "existing code" bằng code thật.`,
    { hid: "Chỉ trả về tệp hoàn chỉnh trong một code block, không dùng placeholder.\n" + code.slice(0, 4000) },
  );
  /** Lượt đang chờ workspace: thử lại, hay trả lời không cần workspace. */
  const wsRetry = (n: CNode) => {
    if (busyRef.current) return;
    patchNode(n.id, (x) => ({ ...x, done: false, wsWait: undefined }));
    start(n.id, path, loadedSid.current ?? n.id);
  };
  const wsSkip = (n: CNode) => {
    if (busyRef.current) return;
    patchNode(n.id, (x) => ({ ...x, done: false, wsWait: undefined, noWs: true }));
    runChat(n.id, path, loadedSid.current ?? n.id);
  };
  // Nút Dừng là cách duy nhất dừng một lượt: dừng ở máy chủ, không chỉ ngừng nghe. Tin đang chờ giữ nguyên trong hàng
  // chờ và tự gửi sau khi dừng xong.
  const stop = () => {
    const s = live.current ?? loadedSid.current;
    if (s != null) { void stopAgent(s); metaRef.current(s, { running: false }); }
    gen.current++; abort.current?.abort(); abort.current = null; live.current = null; agentOn.current = false;
    setNodes((ns) => ns.map((n) => (n.done ? n
      : closeFolded({ ...n, done: true, stopped: true, took: Math.max(0, Date.now() - n.time) }))));
    if (s != null) qFor(s, (q) => afterDone(q, []));
    setBusy(false);
  };
  /** Nhắn thêm khi agent đang làm: ghép vào bước kế tiếp của lượt (later = false), hay gửi sau khi lượt xong. Máy chủ
   *  không nhận (lượt vừa xong, mất mạng) thì tin thành "gửi sau". */
  const steer = (text: string, later: boolean) => {
    const t = redact(text.trim()).text;
    const s = live.current ?? loadedSid.current;
    if (!t || s == null) return;
    const id = Date.now() + Math.random();
    if (later || !agentOn.current) { qFor(s, (q) => [...q, { id, text: t, mode: "later" }]); return; }
    qFor(s, (q) => [...q, { id, text: t, mode: "steer" }]);
    void fetch("/api/agent/steer", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ sid: String(s), text: t }),
    }).then((r) => r.json()).then((j: { queued?: boolean }) => !!j.queued, (e: unknown) => {
      console.warn("[code-space] nhắn thêm không gửi được, để gửi sau", e);
      return false;
    }).then((ok) => { if (!ok) qFor(s, (q) => steerRefused(q, id)); });
  };
  const unqueue = (id: number) => setQueue((all) => all.filter((x) => x.id !== id));
  // Lượt xong (hay đã dừng): tin "gửi sau" đầu tiên của phiên này thành lượt mới.
  const curKey = sid ?? loadedSid.current ?? null;
  const mine = queue.filter((x) => x.sid === curKey);
  useEffect(() => {
    if (busy || asking) return;
    const next = nextLater(mine);
    if (!next) return;
    const t = setTimeout(() => {
      unqueue(next.id);
      send(next.text, { atts: next.atts, files: next.files, hid: next.hid, strict: next.strict,
        picks: next.picks });
    }, 250);
    return () => clearTimeout(t);
  }, [busy, asking, queue]); // eslint-disable-line react-hooks/exhaustive-deps

  // Trả lời câu hỏi duyệt; lỗi trả về cho thẻ để thẻ mở lại các nút và hiện lý do ngay tại chỗ.
  const answer: OnAnswer = (id, ok, o = {}) =>
    answerAsk(id, ok, { ...o, sid: String(live.current ?? loadedSid.current ?? "") });
  const pickPerm = (p: Perm) => {
    // Đồng hồ các thiết bị lệch nhau: lần chọn này luôn mới hơn lần đã thấy.
    const next = { ...p, at: Math.max(Date.now(), (permRef.current.at ?? 0) + 1) };
    permRef.current = next; setPerm(next);
    if (loadedSid.current === null) keepDraft(PERM_DRAFT, next);
    void tighten(next);
  };
  // Lượt đang chạy giữ quyền từ lúc gửi: báo máy chủ siết lại ngay. Lượt vừa gửi có thể chưa kịp bắt đầu ở máy chủ nên
  // thử lại; mãi không được (máy chủ vừa đổi bản, mất mạng) thì nói rõ để người dùng tự bấm Dừng.
  const tighten = async (p: Perm) => {
    const s = live.current ?? loadedSid.current;
    if (s == null) return;
    for (let i = 0; i < 30; i++) {
      if (await tightenRun(s, p)) return;
      if (!agentOn.current || (live.current ?? loadedSid.current) !== s || permRef.current.at !== p.at) return;
      if (i === 4) say(tr("Lượt đang chạy vẫn theo quyền cũ. Bấm Dừng nếu bạn không muốn nó làm tiếp."));
      await new Promise((r) => setTimeout(r, 600));
    }
  };
  const setPermMode = (m: PermMode) => pickPerm({ mode: m, allow: permRef.current.allow });
  const resetAllow = () => pickPerm({ mode: permRef.current.mode, allow: [] });
  /** Thêm tệp / tài liệu vào ngữ cảnh của phiên (cùng tên thì thay nội dung, giữ ghim). */
  const addCtx = (items: { name: string; text: string; size: number; kind?: "file" | "doc"; off?: boolean }[]) => {
    if (!items.length) return;
    for (const it of items) saveDoc(it.name.split("/").pop() ?? it.name, it.text);
    setCtx((c) => {
      const next = [...c];
      items.forEach((it, k) => {
        const i = next.findIndex((x) => x.name === it.name);
        const row: Ctx = {
          id: Date.now() + k, kind: it.kind ?? "file", name: it.name, text: it.text, size: it.size, off: it.off,
        };
        // Cùng tên: thay nội dung, giữ ghim và trạng thái bật / tắt người dùng đã chọn.
        if (i >= 0) next[i] = { ...row, id: next[i].id, pinned: next[i].pinned, off: next[i].off };
        else next.push(row);
      });
      return next;
    });
  };
  /** Làm gọn phiên: model tóm tắt phần đầu, từ đó chỉ gửi bản tóm tắt và vài lượt cuối. Hội thoại không mất gì: các
   *  lượt cũ vẫn nằm trên màn hình, lỗi giữa chừng thì phiên như chưa bấm. */
  const summarize = async () => {
    if (busyRef.current) return;
    const old = toSummarize(path), last = path.at(-1);
    if (!old.length || !last) {
      say(tf("Phiên còn ngắn, chưa cần làm gọn ({n} lượt gần nhất luôn được gửi nguyên văn).", { n: KEEP_TURNS }));
      return;
    }
    const s = loadedSid.current ?? last.id, g = ++gen.current, ac = new AbortController();
    const nd: CNode = {
      id: Date.now(), parent: last.id, user: tr("Làm gọn phiên"), atts: [], ai: "", sum: true, done: false, mode,
      time: Date.now(),
    };
    abort.current = ac; live.current = null; agentOn.current = false;
    setBusy(true); busyRef.current = true;
    setNodes((ns) => [...ns, nd]);
    setSel((x) => ({ ...x, [last.id]: nd.id }));
    const text = transcript(old.map((n) => ({ user: userContent(n), ai: n.ai + workLog(n.steps) })));
    try {
      const ai = (await callLLM(SUMMARY_SYS, [{ role: "user", content: text }], 2500, undefined, false,
        { feature: "code", signal: ac.signal })).trim();
      if (!ai) throw new Error("bản tóm tắt trống");
      if (g !== gen.current) return;
      patchNode(nd.id, (n) => ({ ...n, ai }));
      finish(nd.id, s, g);
      say(tr("Đã làm gọn phiên. Các lượt cũ vẫn xem lại được ở trên."));
    } catch (e) {
      setNodes((ns) => ns.filter((n) => n.id !== nd.id));
      if (ac.signal.aborted || g !== gen.current) return;
      console.warn("[code-space] làm gọn phiên lỗi", e);
      abort.current = null;
      setBusy(false);
      say(e instanceof LLMError && e.message ? e.message : tr("Chưa làm gọn được phiên. Hãy thử lại."));
    }
  };
  /** Người dùng trả lời câu hỏi điền khóa đã ẩn vào tệp. */
  const answerKeys = async (fill: boolean) => {
    const a = keyAsk;
    setKeyAsk(null);
    try {
      await a?.run(fill);
      say(fill ? tr("Đã điền khóa vào tệp") : tr("Đã để trống chỗ của khóa"));
    } catch (e) {
      console.warn("[code-space] điền khóa vào tệp lỗi", e);
      setKeyAsk(a);
      say((e as Error).message);
    }
  };
  /** Phiên đã bị xóa: bỏ tin chờ của nó, không để chúng gửi vào phiên khác hay sống lại sau khi tải trang. */
  const forget = (ids: number[]) => setQueue((q) => q.filter((x) => !ids.includes(x.sid)));
  return {
    path, busy, loaded, hasSession: sid !== null, perm: permNow, setPermMode, resetAllow, send, stop, steer, answer,
    wsRetry, wsSkip, queue: mine, unqueue, mode, setMode, rules, setRules, style: styleNow,
    setStyle: (v: CodeStyle) => { picked.current.add("style"); setStyle(v); },
    view: view ?? viewDef.view, thinking: view ? view !== "normal" : viewDef.thinking,
    setView: (v: TView) => { picked.current.add("view"); setView(v === viewDef.view ? null : v); },
    suggest, ctx, setCtx, addCtx, project,
    setProject: (p: ProjRef | null) => {
      picked.current.add("project"); setProj(p);
      if (loadedSid.current === null) keepDraft(PROJ_DRAFT, p);
    },
    summarize, keyAsk, answerKeys, forget, roomFor, wsOk,
    sendOrLater, kids, branch, retry, pickBranch, acceptFile, expandHidden,
    copyText: (n: CNode) => unredact(n.ai),
  };
}
export type CodeSession = ReturnType<typeof useCodeSession>;
