"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Ô soạn tin của không gian Levitate theo cấu trúc ô soạn mà Prism trang trí (agent-input-box, surface-composer-card,
// thanh dưới input-box-bottom-toolbar có nút + ở ô đầu, bộ chọn model, bộ chọn quyền, nút gửi / dừng). Dữ liệu và hành
// vi là của Synchro Code: đính kèm mọi loại tệp, lệnh / và @, chế độ làm việc, luật dự án, kiểu trả lời, kiểu xem, chế
// độ nghiêm ngặt (⌘↵), bảng ngữ cảnh, mức dùng, bảng lệnh ⌘K. Khi agent đang làm: ↵ ghép tin vào việc đang làm, ⌘↵ gửi
// sau khi xong; chỉ nút Dừng mới dừng lượt.
import { useEffect, useMemo, useRef, useState } from "react";
import * as I from "../icons";
import { tf, tr, trc } from "../i18n";
import { codeSpaceName } from "./name";
import { ModelFiber } from "./hoststore";
import { AUTO, modelName, refreshModels, useModels } from "../models";
import { setActiveEffort } from "../llm";
import { usePref } from "../store";
import { useClickAway } from "../clickaway";
import {
  allowsModel, clampEffort, codeGroups, effortCap, effortsFor, isEffort, type ProviderInfo,
} from "../../shared/catalog";
import type { PermMode } from "../../shared/types/code";
import { codeOnly } from "../../shared/modelrules";
import { codeNote } from "../modellist";
import { MODE_SYS, MODES, PRESETS } from "../codeconst";
import { redact, unredact } from "../devtools";
import { countTokens, loadEncoder, scrapeDoc } from "../heavy";
import { useDev } from "../devstore";
import {
  type Att, ctxUse, docName, exportText, insertMention, lastCode, mentionAt, mentionItems, pasteAtt, RULES_SYS,
  ruleText, slashItems, type Mention, type MentionItem,
} from "./compose";
import type { CodeSession } from "./session";
import { AttachRow, ErrorBox, UploadDialog, useAttach } from "./attach";
import {
  CtxRing, MentionMenu, ModeMenu, MoreMenu, Palette, PlusMenu, Popper, QueueCard, SlashMenu, UsageRing, type PalItem,
} from "./menus";

const EFFORT_NAME: Record<string, string> = {
  auto: "Tự động", low: "Thấp", medium: "Trung bình", high: "Cao", extra: "Cao hơn", max: "Tối đa",
};
const PERMS: { k: PermMode; label: string; desc: string; tone: string }[] = [
  { k: "ask", label: "Hỏi trước", tone: "safe",
    desc: "Hỏi bạn trước mỗi lần sửa tệp hay chạy lệnh (lệnh chỉ đọc như xem, tìm, git status thì không hỏi)." },
  { k: "edits", label: "Tự sửa tệp", tone: "edit",
    desc: "Tự sửa tệp, chỉ hỏi trước khi chạy lệnh có thể thay đổi máy (cài gói, xóa, push…)." },
  { k: "auto", label: "Tự động", tone: "turbo",
    desc: "Không hỏi gì: Synchro tự sửa tệp và chạy lệnh để làm xong việc." },
];

/** Các nhóm model của Code: nhóm có agent / model viết code đứng trước, rồi tới model thường của hãng; trong mỗi nhóm,
 *  model riêng cho code (Grok Build, codex…) đứng trước model thường. */
export function useCodeModels() {
  const m = useModels();
  const groups = useMemo(() => {
    const gs = codeGroups(m.providers).map((p) => ({
      ...p, models: [...p.models.filter((x) => codeOnly(x.key)), ...p.models.filter((x) => !codeOnly(x.key))],
    }));
    return [...gs.filter((p) => p.code?.coding), ...gs.filter((p) => !p.code?.coding)];
  }, [m.providers]);
  return { ...m, groups };
}
const groupName = (p: ProviderInfo) => (p.code?.on ? p.code.agent ?? p.name : p.name);
// Câu giải thích Tự động: chỉ kể các nhóm có agent / model viết code (đúng phần Tự động chọn trong đó); chưa có nhóm
// nào thì Tự động dùng model thường của từng hãng. Mỗi câu là một chuỗi liền để bản dịch nhận ra cả câu.
function autoDesc(groups: ProviderInfo[]) {
  const coding = groups.filter((p) => p.code?.coding);
  const told = coding.length ? coding : groups;
  const n = told.length ? ` (${told.map(groupName).join(", ")})` : "";
  return coding.length
    ? `Ưu tiên agent và model viết code${n}: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó`
    : `Dùng model thường của từng hãng${n}: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó`;
}

function ModelMenu({ model, setModel, say, sid }: {
  model: string; setModel: (k: string) => void; say: (m: string) => void; sid: number | null;
}) {
  const [open, setOpen] = useState(false);
  const [effort, setEffort] = usePref("codeEffort", "auto");
  const { groups, allowed, loaded, effort: caps } = useCodeModels();
  const ref = useClickAway(() => setOpen(false));
  const kind = groups.find((p) => p.models.some((x) => x.key === model))?.kind;
  const auto = effort === "auto";
  const eff = clampEffort(isEffort(effort) ? effort : "medium", effortCap(caps, model), kind);
  useEffect(() => { setActiveEffort(auto ? "auto" : eff); }, [eff, auto]);
  useEffect(() => { if (open) refreshModels(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [open]);
  const pick = (k: string) => {
    if (k !== AUTO && !allowsModel(allowed, k)) {
      say(tr("Quản trị viên chưa cho phép tài khoản của bạn dùng model này"));
      return;
    }
    setModel(k); setOpen(false);
  };
  const none = loaded && !groups.length;
  const levels = ["auto", ...effortsFor(kind)];
  // Các model trong bảng cùng mức nỗ lực của nhóm, cho bốn tầng React mà thanh mức của Prism đọc (hoststore.tsx).
  const fiberModels = useMemo(() => groups.flatMap((p) => p.models.filter((x) => allowsModel(allowed, x.key))
    .map((x) => ({ key: x.key, name: x.name, efforts: effortsFor(p.kind) }))), [groups, allowed]);
  const pickBoth = (k: string, e: string) => { pick(k); setEffort(e); };
  return (
    <div ref={ref} className="cs-pop-anchor">
      <button type="button" data-testid="model-selector-trigger" className="cs-chip" aria-haspopup="menu"
        aria-expanded={open} onClick={() => setOpen(!open)}>
        <span data-notr>{none ? tr("Chưa có model") : tr(modelName(model || AUTO))}</span>
        {!(model === AUTO && auto) && (
          <span className="cs-muted cs-chip-t">{tr(EFFORT_NAME[auto ? "auto" : eff])}</span>
        )}
        <I.Chevron size={13} />
      </button>
      {open && (
        <Popper anchor={ref}><div className="agy-overlay cs-overlay">
          <ModelFiber models={fiberModels} model={model} effort={auto ? "medium" : eff} sid={sid} open={open}
            setOpen={setOpen} pick={pickBoth}>
          <div data-testid="model-selector-panel" role="menu" className="cs-menu">
            {!loaded && <div className="cs-menu-note" role="status">{tr("Đang tải danh sách model…")}</div>}
            {none && <div className="cs-menu-note">{tr("Chưa kết nối model nào")}</div>}
            {!none && (
              <div role="menuitem" tabIndex={0} data-testid="model-selector-item" data-selected={model === AUTO}
                data-auto="" className="cs-mi" onClick={() => pick(AUTO)}
                onKeyDown={(e) => e.key === "Enter" && pick(AUTO)}>
                <span>{tr("Tự động")}</span>
                <em data-testid="cs-auto-desc">{tr(autoDesc(groups))}</em>
                {model === AUTO && <I.Check size={14} />}
              </div>
            )}
            {groups.map((p) => (
              <div key={p.id} className="cs-mgroup" role="group" aria-label={groupName(p)} data-testid="cs-model-group">
                <div className="cs-mgroup-h" data-notr>{groupName(p)}</div>
                {(() => {
                  const note = codeNote(p, p.models.some((x) => codeOnly(x.key)));
                  return note && <div className="cs-mgroup-note">{note}</div>;
                })()}
                {p.models.map((x) => {
                  const ok = allowsModel(allowed, x.key);
                  return (
                    <div key={x.key} role="menuitem" tabIndex={0} data-testid="model-selector-item"
                      data-selected={model === x.key} data-key={x.key} aria-disabled={!ok} className="cs-mi"
                      onClick={() => pick(x.key)} onKeyDown={(e) => e.key === "Enter" && pick(x.key)}>
                      <span data-notr>{x.name}</span>
                      {model === x.key && <I.Check size={14} />}
                    </div>
                  );
                })}
              </div>
            ))}
            {!none && (
              <div data-testid="model-selector-effort-group" className="cs-effort" role="radiogroup"
                aria-label={tr("Mức nỗ lực")}>
                <div data-testid="model-selector-effort-header" className="cs-mgroup-h">{tr("Mức nỗ lực")}</div>
                <div data-testid="model-selector-effort-group-row" className="cs-effort-row">
                  {levels.map((k) => (
                    <button key={k} type="button" role="radio" data-testid="model-selector-effort-option"
                      aria-checked={auto ? k === "auto" : k === eff} onClick={() => setEffort(k)}>
                      {tr(EFFORT_NAME[k])}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
          </ModelFiber>
        </div></Popper>
      )}
    </div>
  );
}

function PermMenu({ mode, allow, setMode, resetAllow, bypass, say }: {
  mode: PermMode; allow: string[]; setMode: (m: PermMode) => void; resetAllow: () => void; bypass: boolean;
  say: (m: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useClickAway(() => setOpen(false));
  const cur = PERMS.find((p) => p.k === mode) ?? PERMS[0];
  const pick = (p: (typeof PERMS)[number]) => {
    if (p.k === "auto" && !bypass) return;
    setMode(p.k); setOpen(false);
    say(`${tr("Chế độ quyền")}: ${tr(p.label)}`);
  };
  return (
    <div ref={ref} className="cs-pop-anchor">
      <button type="button" data-testid="permissions-selector-trigger" data-ag-perm-mode={cur.tone} className="cs-chip"
        aria-haspopup="menu" aria-expanded={open} aria-label={`${tr("Quyền")}: ${tr(cur.label)}`}
        onClick={() => setOpen(!open)}>
        {mode === "ask" ? <I.Shield size={14} /> : mode === "edits" ? <I.Pencil size={14} /> : <I.Rocket size={14} />}
        <span className="cs-chip-t">{tr(cur.label)}</span><I.Chevron size={13} />
      </button>
      {open && (
        <Popper anchor={ref}>
          <div data-testid="permissions-menu" role="menu" className="cs-menu cs-perm">
            {PERMS.map((p) => {
              const off = p.k === "auto" && !bypass;
              return (
                <div key={p.k} role="menuitemradio" tabIndex={0} aria-checked={p.k === mode} aria-disabled={off}
                  data-testid={`permissions-preset-option-${p.k}`} data-perm-tone={p.tone} className="cs-mi"
                  onClick={() => pick(p)} onKeyDown={(e) => { if (e.key === "Enter") pick(p); }}>
                  <span>{tr(p.label)}</span>
                  <em>{off ? tr("Đang tắt ở Cài đặt → Synchro Code (Cho phép chế độ Tự động).") : tr(p.desc)}</em>
                  {p.k === mode && <I.Check size={14} />}
                </div>
              );
            })}
            {allow.length > 0 && (
              <div data-testid="permissions-project-options" className="cs-perm-allow">
                <div className="cs-mgroup-h">{tr("Luôn cho phép trong phiên này")}</div>
                <div data-testid="permission-target-editor" className="cs-menu-note" data-notr>{allow.join(", ")}</div>
                <button type="button" className="agy-overlay-item cs-mi" data-testid="cs-perm-reset"
                  onClick={() => {
                    resetAllow(); setOpen(false);
                    say(tr("Đã bỏ các quyền \"luôn cho phép\" của phiên"));
                  }}>
                  <span className="cs-mi-l"><I.Retry size={14} />
                    {tf("Bỏ {n} quyền \"luôn cho phép\"", { n: allow.length })}</span></button>
              </div>
            )}
          </div>
        </Popper>
      )}
    </div>
  );
}

// Ô soạn là contentEditable (Prism vẽ con trỏ mượt trên nó): đọc / ghi chữ và vị trí con trỏ bằng Selection.
function caretOf(el: HTMLElement) {
  const s = getSelection();
  if (!s?.rangeCount || !el.contains(s.anchorNode)) return (el.textContent ?? "").length;
  const r = s.getRangeAt(0).cloneRange();
  r.selectNodeContents(el);
  r.setEnd(s.getRangeAt(0).endContainer, s.getRangeAt(0).endOffset);
  return r.toString().length;
}
function writeText(el: HTMLElement, text: string, caret = text.length) {
  el.textContent = text;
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
  pal: palExtra, sid = null }: {
  s: CodeSession; model: string; setModel: (k: string) => void; bypass: boolean; say: (m: string) => void;
  home?: boolean; onNew: () => void; seed?: { text: string; n: number; atts?: Att[] }; onSeeded?: () => void;
  /** Hướng dẫn và Cài đặt của không gian (menu ⋮), việc thêm cho bảng lệnh ⌘K (khung workspace, GitHub…). */
  onGuide?: () => void; onSettings?: () => void; pal?: () => PalItem[];
  /** ⌘K: trả về true khi nơi khác đã nhận phím (luồng đang có đoạn bôi chọn thì mở Inline Edit). */
  onModK?: () => boolean;
  /** Phiên đang mở (tầng hội thoại của bảng chọn model mà Prism đọc). */
  sid?: number | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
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
  const a = useAttach(say, (items) => s.addCtx(items.map((x) => ({ ...x, off: true }))));
  useDev((d) => d.encVer);
  useEffect(() => { loadEncoder(); }, []);
  useEffect(() => { if (home) box.current?.focus(); }, [home]);
  useEffect(() => {
    if (!seed || !box.current) return;
    writeText(box.current, seed.text); setText(seed.text); setCaret(seed.text.length);
    const add = seed.atts;
    if (add?.length) a.setAtts((x) => [...x, ...add]);
    // Câu gợi ý chỉ điền một lần: ô soạn mở lại (vào phiên rồi về trang chủ) không điền lại câu cũ.
    onSeeded?.();
  }, [seed]); // eslint-disable-line react-hooks/exhaustive-deps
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
    const t = el.innerText.replace(/\n$/, "");
    const c = caretOf(el);
    setText(t); setCaret(c);
    const m = mentionAt(t, c);
    setMention(m); if (!m) setDoc(false);
    setMi(0); setSi(0);
  };
  const put = (t: string, c = t.length) => {
    if (box.current) writeText(box.current, t, c);
    setText(t); setCaret(c); setMention(null); setDoc(false);
  };
  const clearAll = () => { put(""); a.clear(); };
  const slash = mention ? [] : slashItems(text);
  const mitems = useMemo(() => (mention ? mentionItems(mention.q, s.ctx) : []), [mention, s.ctx]);

  const submit = (strict = false) => {
    const t = text.trim();
    const { files, atts } = a.take();
    if (s.busy) {
      // Tệp không ghép được vào bước đang chạy: tin có đính kèm vào hàng "gửi sau" nguyên vẹn (chữ và tệp), không
      // tin nào bị bỏ và không gì dừng lượt đang chạy.
      if (files.length || atts.length) { if (s.sendOrLater(t, { files, atts })) clearAll(); return; }
      if (!t) return;
      s.steer(t, strict);
      put("");
      return;
    }
    if (s.send(t, { files, atts, strict })) clearAll();
  };
  const pickMention = (it: MentionItem) => {
    if (it.g === "Docs") { setDoc(true); return; }
    if (!mention) return;
    const r = insertMention(text, mention, caret, it.ins);
    if (it.ctxId) s.setCtx((c) => c.map((x) => (x.id === it.ctxId ? { ...x, off: false } : x)));
    put(r.text, r.caret);
  };
  const addDoc = async (url: string) => {
    if (!url.trim()) return;
    const name = docName(url);
    say(tr("Đang tải tài liệu…"));
    let body = `(Tài liệu liên kết) ${url.trim()}`;
    try { body = redact(await scrapeDoc(url)).text; }
    catch (e) {
      console.warn("[code-space] không tải được tài liệu", e);
      say(tr("Không tải được nội dung, chỉ lưu liên kết"));
    }
    s.addCtx([{ name, text: body, size: body.length, kind: "doc" }]);
    if (mention) put(insertMention(text, mention, caret, "docs:" + name.slice(0, 30)).text);
    setDoc(false); setMention(null);
    say(tr("Đã thêm tài liệu vào ngữ cảnh"));
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (slash.length) {
      if (e.key === "ArrowDown") { e.preventDefault(); setSi((si + 1) % slash.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setSi((si - 1 + slash.length) % slash.length); return; }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault(); put(slash[Math.min(si, slash.length - 1)].cmd + " "); return;
      }
    }
    if (mention && !doc && mitems.length) {
      if (e.key === "ArrowDown") { e.preventDefault(); setMi((mi + 1) % mitems.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setMi((mi - 1 + mitems.length) % mitems.length); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pickMention(mitems[mi]); return; }
      if (e.key === "Escape") { e.preventDefault(); setMention(null); return; }
    }
    // Gợi ý câu nhắn tiếp (hiện mờ trong ô trống): Tab để dùng.
    if (e.key === "Tab" && !e.shiftKey && !text && s.suggest && !s.busy) { e.preventDefault(); put(s.suggest); return; }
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

  // Ước lượng ngữ cảnh của phiên: lịch sử, tệp ngữ cảnh đang bật, lời nhắc hệ thống (công cụ khi có workspace), bản
  // nháp.
  const tok = countTokens;
  const use = ctxUse({
    hist: s.path.reduce((n, x) => n + tok(unredact(x.user)) + tok(x.ai)
      + x.atts.reduce((k, y) => k + tok(y.text), 0), 0),
    files: s.ctx.filter((c) => !c.off).reduce((n, c) => n + tok(c.text), 0),
    sys: tok(MODE_SYS[s.mode] ?? "") + tok(RULES_SYS) + tok(ruleText(s.rules)) + (s.wsOk ? 2400 : 0),
    draft: tok(text) + a.atts.reduce((n, x) => n + tok(x.text), 0),
  });
  const show = (t: string) => unredact(t);
  const summarize = () => { if (s.summarize(show)) say(tr("Đã làm gọn luồng chat để giải phóng ngữ cảnh")); };
  const exportMd = () => {
    const url = URL.createObjectURL(new Blob([exportText(s.path, codeSpaceName(), show)], { type: "text/markdown" }));
    const el = document.createElement("a");
    el.href = url; el.download = "levitate-chat.md"; el.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
    say(tr("Đã xuất cuộc trò chuyện .md"));
  };
  const palItems = (): PalItem[] => [
    ...MODES.map((x) => ({
      t: `${tr("Chuyển chế độ")}: ${tr(x.short)}`, d: tr(x.desc), k: `${x.k} ${x.short}`,
      f: () => { s.setMode(x.k); say(`${tr("Chế độ")}: ${tr(x.short)}`); },
    })),
    ...PRESETS.map((x) => ({
      t: `${trc("Đổi luật", "codeSpace")}: ${x.label}`, d: tr(x.rule),
      f: () => { s.setRules({ ...s.rules, preset: x.k }); say(tf("Đã áp dụng: {name}", { name: x.label })); },
    })),
    { t: tr("Xuất cuộc trò chuyện (.md)"), d: tr("Tải về toàn bộ hội thoại"), f: exportMd },
    { t: tr("Phiên mới"), d: tr("Bắt đầu phiên code mới"), f: onNew },
    ...(palExtra?.() ?? []),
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
  const hint = s.busy
    ? narrow ? tr("Nhắn thêm vào việc đang làm…") : tr("Nhắn thêm: ↵ ghép vào việc đang làm, ⌘↵ gửi sau khi xong")
    : s.suggest ? `${s.suggest}    ⇥ Tab`
      : narrow ? tf("Giao việc cho {name}…", { name })
        : tf("Giao việc cho {name}… gõ @ để chọn tệp, / để chọn lệnh", { name });
  const can = !!text.trim() || !!a.atts.length || !!a.files.length;
  return (
    <div className="ag-composer-shell cs-composer" data-drag={drag || undefined}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); }}
      onDrop={(e) => { setDrag(false); void a.onDrop(e); }}>
      <QueueCard items={s.queue} onCancel={s.unqueue} />
      {busyPlan && (
        // Danh sách việc của lượt đang chạy, gọn trên ô soạn: bấm để tới danh sách đầy đủ trong lượt.
        <button type="button" data-testid="step-plan-chip" className="cs-chip cs-plan-chip"
          onClick={() => document.getElementById("cs-plan" + busyPlan.id)?.scrollIntoView({
            behavior: "smooth", block: "center" })}>
          <I.CheckCircle size={14} />
          <span>{tf("{done}/{total} việc", { done: busyPlan.done, total: busyPlan.total })}</span>
          {busyPlan.now && <span className="cs-muted cs-chip-t" data-notr>{busyPlan.now}</span>}
        </button>
      )}
      <div data-testid="agent-input-box">
        <div className="surface-composer">
          <div className="surface-composer-card" ref={card}>
            {errOpen && <ErrorBox onClose={() => setErrOpen(false)}
              onAdd={(x) => {
                a.setAtts((v) => [...v, { ...x, text: redact(x.text).text }]);
                say(tr("Đã đính kèm log lỗi"));
              }} />}
            <AttachRow a={a} say={say}
              onPill={(label, prompt) => { if (s.send(label, { ...a.take(), hid: prompt })) clearAll(); }} />
            <div ref={box} role="combobox" aria-expanded={!!slash.length || !!mention} aria-label={hint}
              aria-controls="cs-cmd" contentEditable suppressContentEditableWarning spellCheck={false}
              data-placeholder={hint}
              data-empty={!text} data-suggest={(!s.busy && !!s.suggest && !text) || undefined} className="cs-editor"
              data-testid="cs-editor" onInput={read} onKeyUp={(e) => { if (/^Arrow(Left|Right)$/.test(e.key)) read(); }}
              onClick={read} onKeyDown={onKey} onPaste={onPaste} />
            {/* Hai ô như thanh dưới của bản gốc: ô trái (nút +, model trong hai lớp div.flex, chế độ, quyền) giãn và
                co được, ô phải (ngữ cảnh, mức dùng, ⋮, gửi / dừng) giữ nguyên cỡ. */}
            <div className="agy-composer-footer" data-testid="input-box-bottom-toolbar">
              <div className="cs-foot-l">
                <PlusMenu onFiles={(f, dir) => void a.onFiles(f, dir)} onUpload={() => setUpload(true)}
                  onErr={() => setErrOpen(true)} />
                <div className="flex">
                  <div className="flex"><ModelMenu model={model} setModel={setModel} say={say} sid={sid} /></div>
                </div>
                <ModeMenu mode={s.mode} setMode={s.setMode} say={say} />
                <PermMenu mode={s.perm.mode} allow={s.perm.allow} setMode={s.setPermMode} resetAllow={s.resetAllow}
                  bypass={bypass} say={say} />
              </div>
              <div className="cs-foot-r">
                <CtxRing use={use} ctx={s.ctx} setCtx={s.setCtx} tok={tok} onSummarize={summarize}
                  canSum={s.path.length > 1 && !s.busy} />
                <UsageRing model={model} />
                <MoreMenu rules={s.rules} setRules={s.setRules} view={s.view} setView={s.setView} style={s.style}
                  setStyle={s.setStyle} onNew={onNew} onExport={exportMd} onSummarize={summarize}
                  canSum={s.path.length > 1 && !s.busy} say={say} onGuide={onGuide} onSettings={onSettings} />
                {s.busy && can && (
                  <button type="button" data-testid="cs-steer-button" className="cs-send"
                    aria-label={trc("Nhắn thêm", "codeSpace")}
                    title={tr("↵ ghép vào việc đang làm · ⌘↵ gửi sau khi xong")}
                    onClick={() => submit()}><I.Arrow size={16} /></button>
                )}
                {s.busy ? (
                  <button type="button" data-testid="input-cancel-button" className="cs-send cs-stop"
                    aria-label={tr("Dừng")} title={tr("Dừng & giữ lại")} onClick={s.stop}><I.Stop size={14} /></button>
                ) : (
                  <button type="button" data-testid="send-button" className="cs-send" aria-label={tr("Gửi")}
                    title={tr("Gửi · ⌘↵ chỉ trả về code")} disabled={!can} onClick={() => submit()}>
                    <I.Arrow size={16} /></button>
                )}
              </div>
            </div>
            {drag && <div className="cs-drop" data-testid="cs-drop-veil">
              {tr("Thả tệp, thư mục hoặc .zip để gửi kèm tin nhắn")}</div>}
          </div>
        </div>
      </div>
      {!!slash.length && <SlashMenu anchor={card} items={slash} at={Math.min(si, slash.length - 1)} onHover={setSi}
        onPick={(cmd) => put(cmd + " ")} />}
      {mention && <MentionMenu anchor={card} items={mitems} at={mi} onHover={setMi} onPick={pickMention} doc={doc}
        onDoc={(u) => void addDoc(u)} onDocCancel={() => { setDoc(false); setMention(null); box.current?.focus(); }} />}
      {upload && (
        <UploadDialog onClose={() => setUpload(false)} onFiles={(f) => { setUpload(false); a.addFiles(f); }} />
      )}
      {pal && <Palette items={palItems()} onClose={() => setPal(false)} />}
    </div>
  );
}
