"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Ô soạn tin của không gian Levitate theo cấu trúc ô soạn mà Prism trang trí (agent-input-box, surface-composer-card,
// thanh dưới input-box-bottom-toolbar có nút + ở ô đầu, bộ chọn model, bộ chọn quyền, nút gửi / dừng). Dữ liệu và hành
// vi là của Synchro Code: đính kèm mọi loại tệp, lệnh / và @, chế độ làm việc, luật dự án, kiểu trả lời, kiểu xem, chế
// độ nghiêm ngặt (⌘↵), bảng ngữ cảnh, mức dùng, bảng lệnh ⌘K. Khi agent đang làm: ↵ ghép tin vào việc đang làm, ⌘↵ gửi
// sau khi xong; chỉ nút Dừng mới dừng lượt.
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import * as I from "../icons";
import { tf, tr, trc } from "../i18n";
import { codeSpaceName } from "./name";
import { MODE_SYS, MODES, PRESETS } from "../codeconst";
import { redact, unredact } from "../devtools";
import { countTokens, loadEncoder, scrapeDoc } from "../heavy";
import { useDev } from "../devstore";
import {
  type Att, ctxUse, docName, exportText, fitFiles, histOf, insertMention, lastCode, MAX_TOK, mentionAt, mentionItems,
  pasteAtt, RULES_SYS, ruleText, slashItems, type Mention, type MentionItem, type SlashItem,
} from "./compose";
import { modelCtx } from "../models";
import type { Feature } from "../../shared/catalog";
import { desk } from "../desktop/bridge";
import { signIn } from "./powers/catalog";
import { useMentionPicks, useSlashSkills } from "./powers/pickmenus";
import { type Pick, togglePick } from "./powers/picks";
import { openPlace } from "./powers/placestore";
import { PickChips, type SubKind } from "./powers/pickui";
import type { ProjRef } from "./powers/projects";
import { commandItems } from "./frame/commands";
import { useDraft } from "./solid/drafts";
import { KeyNote } from "./solid/keynote";
import type { CodeSession } from "./session";
import { AttachRow, ErrorBox, UploadDialog, useAttach } from "./attach";
import { useFootFit } from "./fit";
import { ModelMenu } from "./modelmenu";
import { PermMenu } from "./machine/permmenu";
import {
  CtxRing, MentionMenu, ModeMenu, MoreMenu, Palette, PlusMenu, QueueCard, SlashMenu, UsageRing,
  type PalItem, type RingApi,
} from "./menus";

// Ô soạn là contentEditable (Prism vẽ con trỏ mượt trên nó): đọc / ghi chữ và vị trí con trỏ bằng Selection.
function caretOf(el: HTMLElement) {
  const s = getSelection();
  if (!s?.rangeCount || !el.contains(s.anchorNode)) return (el.textContent ?? "").length;
  const r = s.getRangeAt(0).cloneRange();
  r.selectNodeContents(el);
  r.setEnd(s.getRangeAt(0).endContainer, s.getRangeAt(0).endOffset);
  return r.toString().length;
}
/**
 * Chữ đúng của ô soạn. Không dùng innerText: trình duyệt đặt mỗi dòng trong một <div>, và innerText đếm một dòng trống
 * thành hai lần xuống dòng, nên câu gửi đi thừa dòng trống.
 */
function textOf(el: HTMLElement) {
  let out = "";
  const walk = (n: Node) => n.childNodes.forEach((c) => {
    const prev = c.previousSibling, block = c.nodeName === "DIV" || c.nodeName === "P";
    if (prev && (block || prev.nodeName === "DIV" || prev.nodeName === "P")) out += "\n";
    if (c.nodeType === Node.TEXT_NODE) out += c.nodeValue ?? "";
    // <br> cuối khối chỉ giữ chỗ cho dòng trống.
    else if (c.nodeName === "BR") out += c.nextSibling ? "\n" : "";
    else walk(c);
  });
  walk(el);
  return el.lastChild?.nodeType === Node.TEXT_NODE ? out.replace(/\n$/, "") : out;
}
function writeText(el: HTMLElement, text: string, caret = text.length, focus = true) {
  el.textContent = text;
  if (!focus) return;
  el.focus();
  const node = el.firstChild;
  const s = getSelection();
  if (!s) return;
  const r = document.createRange();
  if (node) r.setStart(node, Math.min(caret, node.textContent?.length ?? 0)); else r.setStart(el, 0);
  r.collapse(true);
  s.removeAllRanges(); s.addRange(r);
}

export function Composer({ s, model, setModel, bypass, say, home, onNew, seed, onSeeded, onModK, onGuide, onSettings,
  pal: palExtra, sid = null, bar, can, folder }: {
  s: CodeSession; model: string; setModel: (k: string) => void; bypass: boolean; say: (m: string) => void;
  home?: boolean; onNew: () => void; seed?: { text: string; n: number; atts?: Att[] }; onSeeded?: () => void;
  /** Hướng dẫn và Cài đặt của không gian (menu ⋮), việc thêm cho bảng lệnh ⌘K (khung workspace, GitHub…). */
  onGuide?: () => void; onSettings?: () => void; pal?: () => PalItem[];
  /** ⌘K: trả về true khi nơi khác đã nhận phím (luồng đang có đoạn bôi chọn thì mở Inline Edit). */
  onModK?: () => boolean;
  /** Phiên đang mở (tầng hội thoại của bảng chọn model mà Prism đọc). */
  sid?: number | null;
  /** Không dùng ở đây: Prism đọc prop này trên fiber quanh ô soạn để biết gốc workspace. */
  agentScripts?: { workspaceScriptsDir: string };
  /** Hàng dưới ô soạn: phiên đang làm ở đâu. */
  bar?: ReactNode;
  /** Tài khoản được dùng tính năng này không. */
  can: (f: Feature) => boolean;
  /** Thư mục trên máy Mac của phiên: tệp của nó không tìm được qua workspace đám mây. */
  folder: string | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  useFootFit(foot);
  const ctxRing = useRef<RingApi>(null), usageRing = useRef<RingApi>(null);
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [si, setSi] = useState(0);
  const [mention, setMention] = useState<Mention | null>(null);
  const [mi, setMi] = useState(0);
  const [doc, setDoc] = useState(false);
  const [errOpen, setErrOpen] = useState(false);
  const [upload, setUpload] = useState(false);
  const [drag, setDrag] = useState(false);
  const [pal, setPal] = useState(false);
  const [narrow, setNarrow] = useState(false);
  // Connector, kỹ năng, ghi chú Brain chọn cho tin đang soạn: gửi thành trường riêng, không chỉ là chữ.
  const [picks, setPicks] = useState<Pick[]>([]);
  const toggle = (p: Pick) => setPicks((x) => togglePick(x, p));
  const setProject = (p: ProjRef | null) => {
    s.setProject(p);
    say(p ? tf("Phiên này dùng dự án {name}", { name: p.name }) : tr("Phiên không còn thuộc dự án này"));
  };
  const a = useAttach(say, (items) => s.addCtx(items.map((x) => ({ ...x, off: true }))));
  useEffect(() => { loadEncoder(); }, []);
  useEffect(() => { if (home) box.current?.focus(); }, [home]);
  // Ô soạn của chủ nhà gốc (Lexical) đưa chữ đúng của nó qua thuộc tính này; Prism so nó với bản viết lại trước khi
  // khôi phục bản nháp (prompt-enhancer-client.js).
  useEffect(() => {
    const el = box.current;
    if (el) Object.defineProperty(el, "__lexicalTextContent", { configurable: true, get: () => textOf(el) });
  }, []);
  // Chữ gợi ý trong ô trống theo độ rộng của ô (điện thoại hiện câu ngắn).
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setNarrow(el.clientWidth < 520));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const read = () => {
    const el = box.current;
    if (!el) return;
    const t = textOf(el);
    const c = caretOf(el);
    setText(t); setCaret(c);
    const m = mentionAt(t, c);
    setMention(m); if (!m) setDoc(false);
    setMi(0); setSi(0);
  };
  // Đổi phiên không giật bàn phím của điện thoại lên: chỉ giữ tiêu điểm khi ô soạn đang có.
  const dropDraft = useDraft(sid, { text, atts: a.atts, files: a.files, picks }, (d) => {
    const el = box.current;
    if (el) writeText(el, d.text, d.text.length, document.activeElement === el);
    setText(d.text); setCaret(d.text.length); setMention(null); setDoc(false);
    a.restore(d.files, d.atts);
    setPicks(d.picks);
  });
  // Đứng sau useDraft: câu gợi ý tới cùng lúc với đổi phiên thì nó là chữ cần thấy, không phải bản nháp vừa trả lại.
  useEffect(() => {
    if (!seed || !box.current) return;
    writeText(box.current, seed.text); setText(seed.text); setCaret(seed.text.length);
    const add = seed.atts;
    if (add?.length) a.setAtts((x) => [...x, ...add]);
    // Câu gợi ý chỉ điền một lần: ô soạn mở lại (vào phiên rồi về trang chủ) không điền lại câu cũ.
    onSeeded?.();
  }, [seed]); // eslint-disable-line react-hooks/exhaustive-deps
  const put = (t: string, c = t.length) => {
    if (box.current) writeText(box.current, t, c);
    setText(t); setCaret(c); setMention(null); setDoc(false);
    if (!t) dropDraft();
  };
  const clearAll = () => { a.clear(); setPicks([]); put(""); };
  // Esc đóng bảng lệnh / cho đúng chữ đang gõ; gõ tiếp thì bảng mở lại.
  const [shut, setShut] = useState("");
  const skills = useSlashSkills(mention || text === shut ? "" : text, can);
  const slash = mention || text === shut ? [] : [...slashItems(text), ...skills];
  const own = useMemo(() => (mention ? mentionItems(mention.q, s.ctx) : []), [mention, s.ctx]);
  const mitems = useMentionPicks(mention && !doc ? mention.q : null, folder ? null : sid, can, own);
  const pickSlash = (x: SlashItem) => {
    if (!x.pick) { put(x.cmd + " "); return; }
    toggle(x.pick); put("");
  };

  const submit = (strict = false) => {
    const t = text.trim();
    const { files, atts } = a.take();
    if (s.busy) {
      // Tệp không ghép được vào bước đang chạy: tin có đính kèm vào hàng "gửi sau" nguyên vẹn (chữ và tệp), không
      // tin nào bị bỏ và không gì dừng lượt đang chạy.
      if (files.length || atts.length || (t && picks.length)) {
        if (s.sendOrLater(t, { files, atts, picks })) clearAll();
        return;
      }
      if (!t) return;
      s.steer(t, strict);
      put("");
      return;
    }
    if (s.send(t, { files, atts, strict, picks })) clearAll();
  };
  const pickMention = (it: MentionItem) => {
    if (it.g === "Docs") { setDoc(true); return; }
    if (!mention) return;
    if (it.login) { void signIn(it.login, say, () => openPlace("connectors")); setMention(null); return; }
    if (it.pick || it.project) {
      if (it.pick) toggle(it.pick); else setProject(it.project!);
      put(text.slice(0, mention.start) + text.slice(caret), mention.start);
      return;
    }
    const r = insertMention(text, mention, caret, it.ins);
    if (it.ctxId) s.setCtx((c) => c.map((x) => (x.id === it.ctxId ? { ...x, off: false } : x)));
    put(r.text, r.caret);
  };
  const addDoc = async (url: string) => {
    if (!url.trim()) return;
    const name = docName(url);
    say(tr("Đang tải tài liệu…"));
    let body = `(Tài liệu liên kết) ${url.trim()}`, done = tr("Đã thêm tài liệu vào ngữ cảnh");
    try { body = redact(await scrapeDoc(url)).text; }
    catch (e) {
      console.warn("[code-space] không tải được tài liệu", e);
      done = tr("Không tải được nội dung, chỉ lưu liên kết");
    }
    s.addCtx([{ name, text: body, size: body.length, kind: "doc" }]);
    if (mention) put(insertMention(text, mention, caret, "docs:" + name.slice(0, 30)).text);
    setDoc(false); setMention(null);
    say(done);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (slash.length) {
      if (e.key === "ArrowDown") { e.preventDefault(); setSi((si + 1) % slash.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setSi((si - 1 + slash.length) % slash.length); return; }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault(); pickSlash(slash[Math.min(si, slash.length - 1)]); return;
      }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setShut(text); return; }
    }
    if (mention && e.key === "Escape") {
      e.preventDefault(); e.stopPropagation(); setMention(null); setDoc(false); return;
    }
    if (mention && !doc && mitems.length) {
      if (e.key === "ArrowDown") { e.preventDefault(); setMi((mi + 1) % mitems.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setMi((mi - 1 + mitems.length) % mitems.length); return; }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault(); pickMention(mitems[Math.min(mi, mitems.length - 1)]); return;
      }
    }
    if (e.key !== "Enter" || e.shiftKey) return;
    e.preventDefault();
    submit(e.metaKey || e.ctrlKey);
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (a.pasteFiles(Array.from(e.clipboardData.files ?? []))) { e.preventDefault(); return; }
    const t = e.clipboardData.getData("text");
    if (!t) return;
    const r = redact(t);
    if (r.count) say(tf("Đã bảo vệ {n} thông tin nhạy cảm tại trình duyệt", { n: r.count }));
    const att = pasteAtt(r.text);
    if (att) { e.preventDefault(); a.setAtts((x) => [...x, att]); return; }
    // Ô soạn là contenteditable="true" như ô soạn của chủ nhà gốc (Prism tìm đúng thuộc tính đó để vẽ con trỏ mượt,
    // gợi ý chữ…): luôn dán chữ thuần, không mang định dạng HTML của nơi chép; đoạn có khóa bí mật dán bản đã che.
    e.preventDefault();
    document.execCommand("insertText", false, r.text);
    read();
  };

  // Tệp thả ra ngoài ô soạn cũng vào ô soạn. Không ai nhận thì trình duyệt rời trang để mở chính tệp đó, mất bản nháp.
  const dropped = useRef(a.onDrop); dropped.current = a.onDrop;
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      const d = e.dataTransfer;
      if (e.defaultPrevented || !d?.types.includes("Files")) return;
      void dropped.current({ preventDefault: () => e.preventDefault(), dataTransfer: d });
    };
    window.addEventListener("dragover", over); window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragover", over); window.removeEventListener("drop", drop); };
  }, []);

  // Ước lượng ngữ cảnh của phiên: lịch sử, tệp ngữ cảnh đang bật, lời nhắc hệ thống (công cụ khi có workspace), bản
  // nháp.
  const tok = countTokens;
  // Đếm lại cả hội thoại và các tệp ở từng phím thì gõ khựng ở phiên dài: chỉ đếm lại khi chính phần đó đổi. Đang có
  // lượt chạy thì câu trả lời đổi liên tục, chờ xong mới đếm.
  const enc = useDev((d) => d.encVer);
  const still = s.busy ? s.path.length : s.path;
  const hist = useMemo(() => histOf(s.path).reduce((n, x) => n + tok(unredact(x.user)) + tok(x.ai)
    + x.atts.reduce((k, y) => k + tok(y.text), 0), 0), [still, enc]); // eslint-disable-line react-hooks/exhaustive-deps
  const max = modelCtx(model) ?? MAX_TOK;
  const { roomFor } = s;
  const fit = useMemo(() => fitFiles(s.ctx.filter((c) => !c.off), roomFor(histOf(s.path))),
    [s.ctx, still, max]); // eslint-disable-line react-hooks/exhaustive-deps
  const files = useMemo(() => fit.reduce((n, c) => n + tok(c.text), 0),
    [fit, enc]); // eslint-disable-line react-hooks/exhaustive-deps
  const sys = useMemo(() => tok(MODE_SYS[s.mode] ?? "") + tok(RULES_SYS) + tok(ruleText(s.rules)),
    [s.mode, s.rules, enc]); // eslint-disable-line react-hooks/exhaustive-deps
  const use = ctxUse({
    hist, files, sys: sys + (s.wsOk ? 2400 : 0), draft: tok(text) + a.atts.reduce((n, x) => n + tok(x.text), 0),
  }, max);
  const cut = new Map(fit.flatMap((f) => (f.cut ? [[f.name, f.cut] as const] : [])));
  const show = (t: string) => unredact(t);
  const summarize = () => void s.summarize();
  const exportMd = () => {
    const url = URL.createObjectURL(new Blob([exportText(s.path, codeSpaceName(), show)], { type: "text/markdown" }));
    const el = document.createElement("a");
    el.href = url; el.download = "levitate-chat.md"; el.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
    say(tr("Đã xuất cuộc trò chuyện .md"));
  };
  const palItems = (): PalItem[] => [
    { t: trc("Phiên mới", "codeSpace"), d: tr("Bắt đầu phiên code mới"), f: onNew },
    ...(palExtra?.() ?? []),
    { t: tr("Xuất cuộc trò chuyện (.md)"), d: tr("Tải về toàn bộ hội thoại"), f: exportMd },
    ...MODES.map((x) => ({
      t: `${tr("Chuyển chế độ")}: ${tr(x.short)}`, d: tr(x.desc), k: `${x.k} ${x.short}`,
      f: () => { s.setMode(x.k); say(`${tr("Chế độ")}: ${tr(x.short)}`); },
    })),
    ...PRESETS.map((x) => ({
      t: `${trc("Đổi luật", "codeSpace")}: ${x.label}`, d: tr(x.rule),
      f: () => { s.setRules({ ...s.rules, preset: x.k }); say(tf("Đã áp dụng: {name}", { name: x.label })); },
    })),
    ...s.path.filter((n) => n.user).map((n) => ({
      t: `${tr("Tìm")}: ${unredact(n.user).slice(0, 60)}`, d: tr("Nhảy tới tin nhắn này"),
      f: () => document.getElementById("cs-n" + n.id)?.scrollIntoView({ behavior: "smooth", block: "center" }),
    })),
  ];
  // Phím tắt của không gian: ⌘K bảng lệnh, ⌘⇧C chép code block cuối, ⌘⇧⌫ bỏ mọi đính kèm.
  const hk = useRef<(e: KeyboardEvent) => void>(() => {});
  hk.current = (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.shiftKey && e.key.toLowerCase() === "k") {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!onModK?.()) setPal(true);
    }
    else if (mod && e.shiftKey && e.key.toLowerCase() === "c") {
      const c = lastCode(s.path.map((n) => ({ user: n.user, ai: unredact(n.ai) })));
      if (!c) return;
      e.preventDefault();
      void navigator.clipboard?.writeText(c).then(() => say(tr("Đã sao chép code block cuối cùng")),
        (x: unknown) => console.warn("[code-space] không chép được", x));
    } else if (mod && e.shiftKey && e.key === "Backspace") {
      e.preventDefault(); a.clear(); say(tr("Đã xóa các tệp đính kèm"));
    }
  };
  useEffect(() => {
    // Ô soạn ở trang chủ và ô soạn trong hội thoại không cùng lúc có mặt: chỉ một bộ phím tắt chạy.
    const h = (e: KeyboardEvent) => hk.current(e);
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, []);

  const lastN = s.path[s.path.length - 1];
  const busyPlan = s.busy && lastN?.plan?.length ? {
    id: lastN.id, total: lastN.plan.length, done: lastN.plan.filter((p) => p.status === "completed").length,
    now: lastN.plan.find((p) => p.status === "in_progress")?.content,
  } : null;
  const name = codeSpaceName();
  // Không có gợi ý câu nhắn tiếp riêng của chủ nhà: việc đó là của Prompt Suggester trong Prism (cùng phím Tab).
  const hint = s.busy
    ? narrow ? tr("Nhắn thêm vào việc đang làm…") : tr("Nhắn thêm: ↵ ghép vào việc đang làm, ⌘↵ gửi sau khi xong")
    : narrow ? tf("Giao việc cho {name}…", { name })
      : tf("Giao việc cho {name}… gõ @ để chọn tệp, / để chọn lệnh", { name });
  const ready = !!text.trim() || !!a.atts.length || !!a.files.length;
  const subs: SubKind[] = [...(can("connectors") ? ["conn" as const] : []),
    ...(can("skills") ? ["skill" as const] : []),
    "note", ...(can("projects") ? ["project" as const] : [])];
  // Mở thư mục là việc của thanh ngữ cảnh (desk/deskbar.tsx ghi nó vào sổ lệnh); chụp màn hình dùng hộp chọn của macOS.
  const mac = desk() ? { folder: () => {
    const it = commandItems().find((x) => x.k === "desk-folder");
    if (it) it.f(); else say(tr("Đợi lượt này xong rồi hãy đổi thư mục."));
  },
    shot: () => void import("../desktop/plusmenu")
      .then((m) => m.deskCapture((f) => { a.addFiles(f); return undefined; }, say)) } : undefined;
  return (
    <div className="ag-composer-shell cs-composer" data-drag={drag || undefined}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); }}
      onDrop={(e) => { setDrag(false); void a.onDrop(e); }}>
      <div data-testid="agent-input-box">
        {/* Nằm trong khối này như chủ nhà gốc: linh vật của Prism đứng lên nóc thẻ, không che nút bỏ tin. */}
        <QueueCard items={s.queue} onCancel={s.unqueue} />
        {s.keyAsk && <KeyNote ask={s.keyAsk} onAnswer={(fill) => void s.answerKeys(fill)} />}
        <div className="surface-composer">
          <div className="surface-composer-card" ref={card}>
            {busyPlan && (
              // Danh sách việc của lượt đang chạy: bấm để tới danh sách đầy đủ trong lượt. Nằm trong thẻ ô soạn vì dải
              // ngay trên thẻ là chỗ linh vật của Prism đứng, đặt ở đó thì chữ bị linh vật che.
              <button type="button" data-testid="step-plan-chip" className="cs-chip cs-plan-chip"
                onClick={() => document.getElementById("cs-plan" + busyPlan.id)?.scrollIntoView({
                  behavior: "smooth", block: "center" })}>
                <I.CheckCircle size={14} />
                <span>{tf("{done}/{total} việc", { done: busyPlan.done, total: busyPlan.total })}</span>
                {busyPlan.now && <span className="cs-muted cs-chip-t" data-notr>{busyPlan.now}</span>}
              </button>
            )}
            {errOpen && <ErrorBox onClose={() => setErrOpen(false)}
              onAdd={(x) => {
                a.setAtts((v) => [...v, { ...x, text: redact(x.text).text }]);
                say(tr("Đã đính kèm log lỗi"));
              }} />}
            <AttachRow a={a} say={say}
              onPill={(label, prompt) => { if (s.send(label, { ...a.take(), hid: prompt, picks })) clearAll(); }} />
            <PickChips picks={picks} onRemove={toggle} />
            {/* Khung của ô soạn và chữ gợi ý như bản gốc (div.relative.w-full p.pointer-events-none): Prism đổi chữ gợi
                ý theo cài đặt của nó, và ẩn chữ đó khi vẽ câu gợi ý nhắn tiếp vào khung này.
                data-notr: chữ người dùng gõ không đi qua bộ dịch trang (mỗi phím dò cả từ điển trên toàn bản nháp, và
                giao diện tiếng Anh sẽ dịch luôn bản nháp trùng một câu giao diện). */}
            <div className="relative w-full">
              <div ref={box} role="combobox" aria-expanded={!!slash.length || !!mention} aria-label={hint}
                aria-controls="cs-cmd" contentEditable suppressContentEditableWarning spellCheck={false}
                className="cs-editor" data-testid="cs-editor" data-notr onInput={read}
                onKeyUp={(e) => { if (/^Arrow(Left|Right)$/.test(e.key)) read(); }}
                onClick={read} onKeyDown={onKey} onPaste={onPaste} />
              {!text && <p className="pointer-events-none absolute" aria-hidden="true">{hint}</p>}
            </div>
            {/* Hai ô như thanh dưới của bản gốc: ô trái (nút +, model trong hai lớp div.flex) giãn và co được, ô phải
                (chế độ, quyền, ngữ cảnh, mức dùng, ⋮, gửi / dừng) nhường chữ của nó trước, xem useFootFit. */}
            <div ref={foot} className="agy-composer-footer" data-testid="input-box-bottom-toolbar">
              <div className="cs-foot-l">
                <PlusMenu onFiles={(f, dir) => void a.onFiles(f, dir)} onUpload={() => setUpload(true)}
                  onErr={() => setErrOpen(true)} mac={mac} subs={subs} picks={picks} onPick={toggle}
                  project={s.project} setProject={setProject} say={say} />
                <div className="flex">
                  <div className="flex"><ModelMenu model={model} setModel={setModel} say={say} sid={sid}
                    over={card} /></div>
                </div>
              </div>
              {/* Con cuối của thanh: Prism chèn cụm số đo ngay trước nó, tức ngay sau tên model như ở chủ nhà gốc. */}
              <div className="cs-foot-r">
                <ModeMenu mode={s.mode} setMode={s.setMode} say={say} over={card} />
                <PermMenu sid={sid} mode={s.perm.mode} allow={s.perm.allow} setMode={s.setPermMode}
                  resetAllow={s.resetAllow} bypass={bypass} say={say} over={card} />
                <CtxRing use={use} ctx={s.ctx} setCtx={s.setCtx} tok={tok} cut={cut} onSummarize={summarize}
                  canSum={s.path.length > 1 && !s.busy} api={ctxRing} alt={card} />
                <UsageRing model={model} api={usageRing} alt={card} />
                <MoreMenu rules={s.rules} setRules={s.setRules} view={s.view} setView={s.setView} style={s.style}
                  setStyle={s.setStyle} onNew={onNew} onExport={exportMd} onSummarize={summarize}
                  canSum={s.path.length > 1 && !s.busy} say={say} onGuide={onGuide} onSettings={onSettings}
                  rings={{ ctx: ctxRing, usage: usageRing }} />
                {s.busy && ready && (
                  <button type="button" data-testid="cs-steer-button" className="cs-send"
                    aria-label={trc("Nhắn thêm", "codeSpace")}
                    title={tr("↵ ghép vào việc đang làm · ⌘↵ gửi sau khi xong")}
                    onClick={() => submit()}><I.Arrow size={16} /></button>
                )}
                {s.busy ? (
                  <label className="cs-stop-w">
                    <button type="button" data-testid="input-cancel-button" className="cs-send cs-stop"
                      aria-label={tr("Dừng")} title={tr("Dừng & giữ lại")} onClick={s.stop}>
                      {/* Ô vuông dừng là một span như ở chủ nhà gốc: Prism vẽ vòng quay trên nền nút và tô đúng span
                          này nổi lên trên; một svg trần sẽ nằm khuất dưới vòng. */}
                      <span className="cs-stop-i" aria-hidden /></button></label>
                ) : (
                  <button type="button" data-testid="send-button" className="cs-send" aria-label={tr("Gửi")}
                    title={tr("Gửi · ⌘↵ chỉ trả về code")} disabled={!ready} onClick={() => submit()}>
                    <I.Arrow size={16} /></button>
                )}
              </div>
            </div>
            {drag && <div className="cs-drop" data-testid="cs-drop-veil">
              {tr("Thả tệp, thư mục hoặc .zip để gửi kèm tin nhắn")}</div>}
          </div>
        </div>
      </div>
      {bar}
      {!!slash.length && <SlashMenu anchor={card} items={slash} at={Math.min(si, slash.length - 1)} onHover={setSi}
        onPick={pickSlash} />}
      {mention && <MentionMenu anchor={card} items={mitems} at={mi} onHover={setMi} onPick={pickMention} doc={doc}
        onDoc={(u) => void addDoc(u)} onDocCancel={() => { setDoc(false); setMention(null); box.current?.focus(); }} />}
      {upload && (
        <UploadDialog onClose={() => setUpload(false)} onFiles={(f) => { setUpload(false); a.addFiles(f); }} />
      )}
      {pal && <Palette items={palItems()} onClose={() => setPal(false)} />}
    </div>
  );
}
