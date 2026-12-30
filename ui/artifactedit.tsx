"use client";
// Người dùng tự chỉnh artifact: trang web, slide, hình SVG, ứng dụng React thì bấm vào phần nào sửa phần đó (cùng bộ
// chỉnh với khung Xem trước của Levitate); tài liệu thì sửa chữ từng đoạn. Bấm Lưu mới thành một phiên bản mới của
// artifact.
import { type RefObject, useContext, useEffect, useImperativeHandle, useRef, useState } from "react";
import { buildDocCore, externalImageUrls, H2I, isDeck, libUrls, swapUrls } from "../shared/artdoc";
import type { Ask } from "../shared/visualedit/ask";
import { Engine, sum } from "../shared/visualedit/engine";
import { pageHtml, pickerScript } from "../shared/visualedit/page";
import { EditSession } from "../shared/visualedit/session";
import { answerFrame, type ArtVersion, bridge, dataUrl, isDark, type StoreRef,
  useDark, useDeckFit } from "./artifactui";
import { rebase } from "./artpatch";
import * as I from "./icons";
import { tr, trc } from "./i18n";
import { IconSetContext } from "./iconset";
import { Markdown } from "./md";
import { mdBlocks, setBlock } from "./mdblocks";
import { Stage } from "./previewstage";
import { chooseImage, veIcon, veText } from "./visualeditui";
import "./styles/artifactedit.css";

/** Phần chỉnh dở của artifact đóng khung lúc chưa lưu được (câu trả lời đang chạy): mở chỉnh lại thì thấy tiếp. */
const drafts = new Map<string, { base: string; text: string }>();
type Parts = { back: (k: "undo" | "redo") => void; reset: (text: string) => void };
type PartProps = {
  art: ArtVersion; start: string; part: RefObject<Parts | null>;
  changed: (text: string, can: { undo: boolean; redo: boolean }) => void;
};
export type ArtifactEditProps = {
  art: ArtVersion; ai: boolean; store?: StoreRef; say: (m: string) => void;
  /** Câu trả lời đang chạy: chưa lưu được. */
  busy?: boolean;
  onSave: (a: ArtVersion, after: string) => void;
  onAsk?: (text: string) => void;
  close: () => void;
};

export default function ArtifactEdit({ art, ai, store, say, busy, onSave, onAsk, close }: ArtifactEditProps) {
  const key = `${store && "art" in store ? store.art.conv : ""}/${art.ident}`, kept = drafts.get(key);
  const base = useRef(art), text = useRef(kept?.base === art.content ? kept.text : art.content),
    part = useRef<Parts>(null);
  const [can, setCan] = useState({ undo: false, redo: false }),
    [dirty, setDirty] = useState(text.current !== art.content);
  const last = useRef({ busy, onSave, onAsk, close });
  last.current = { busy, onSave, onAsk, close };
  const [start] = useState(text.current);

  const changed = (t: string, c: { undo: boolean; redo: boolean }) => {
    text.current = t; setCan(c); setDirty(t !== base.current.content);
  };
  const save = () => {
    if (text.current !== base.current.content) last.current.onSave(base.current, text.current);
    text.current = base.current.content; // rời khung thì không lưu lần nữa
    drafts.delete(key);
  };
  // Artifact có bản mới trong lúc đang chỉnh: đặt phần đã chỉnh lên bản đó.
  useEffect(() => {
    if (art.content === base.current.content) return;
    const mine = text.current, next = rebase(base.current.content, mine, art.content);
    base.current = art;
    if (next === null)
      say(tr("Artifact vừa có bản mới sửa đúng chỗ bạn đang chỉnh, nên phần chỉnh tay không giữ được."));
    text.current = next ?? art.content;
    setDirty(text.current !== art.content);
    part.current?.reset(text.current);
  }, [art, say]);
  // Đóng khung hay sang artifact khác khi chưa bấm Lưu: vẫn lưu, không để mất.
  useEffect(() => () => {
    if (text.current === base.current.content) return;
    if (last.current.busy) drafts.set(key, { base: base.current.content, text: text.current });
    else last.current.onSave(base.current, text.current);
  }, [key]);
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [dirty]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      if ((e.target as Element).closest?.("input,textarea,[contenteditable]")) return;
      e.preventDefault();
      part.current?.back(e.shiftKey ? "redo" : "undo");
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
  const ask = (a: Ask) => {
    if (last.current.busy) { say(tr("Chờ trả lời xong rồi sửa")); return; }
    save();
    // Bản vừa lưu phải vào đoạn chat trước câu nhờ.
    setTimeout(() => last.current.onAsk?.(`${tr("Sửa artifact")} “${art.title}” (identifier="${art.ident}"): ${
      tr("chỉ thay đổi đúng phần tử tôi chỉ vào, giữ nguyên mọi phần khác.")}\n<point_edit>\n${a.text}\n</point_edit>\n${
      tr("Yêu cầu")}: ${a.title}`), 0);
    last.current.close();
  };
  const drop = () => { text.current = base.current.content; drafts.delete(key); close(); };
  const common = { art, start, part, changed };
  return (
    <div className="ae" data-testid="art-edit">
      <div className="ae-bar" role="toolbar" aria-label={trc("Tự chỉnh", "artifact")}>
        <button type="button" className="icon-btn" disabled={!can.undo} onClick={() => part.current?.back("undo")}
          aria-label="Hoàn tác" data-tip="Hoàn tác" data-testid="ae-undo"><I.Restore size={16} /></button>
        <button type="button" className="icon-btn ae-flip" disabled={!can.redo}
          onClick={() => part.current?.back("redo")}
          aria-label={trc("Làm lại", "artifact")} data-tip={trc("Làm lại", "artifact")}
          data-testid="ae-redo"><I.Restore size={16} /></button>
        <span className="ae-said" role="status">{busy ? tr("Chờ trả lời xong rồi lưu") : ""}</span>
        <button type="button" className="btn" onClick={drop} data-testid="ae-drop">
          {dirty ? tr("Bỏ thay đổi") : tr("Đóng")}</button>
        <button type="button" className="btn dark" disabled={!dirty || busy} data-testid="ae-save"
          onClick={() => { save(); close(); }}>{tr("Lưu bản mới")}</button>
      </div>
      {art.type === "markdown" ? <DocEdit {...common} say={say} /> : <PageEdit {...common} ai={ai} store={store}
        say={say}
        ask={onAsk ? ask : undefined} />}
    </div>
  );
}

// ---- Trang, slide, hình, ứng dụng
/** Ảnh ngoài và ảnh đã tạo mà trang dùng, dạng nhúng: trang trong khung cô lập không tự tải được. */
async function pictures(text: string, ms = 6000): Promise<Map<string, string>> {
  const got = new Map<string, string>();
  let t = 0;
  await Promise.race([new Promise<void>((ok) => { t = window.setTimeout(ok, ms); }),
    Promise.all(externalImageUrls(text).map(async (u) => { const d = await dataUrl(u); if (d) got.set(u, d); }))]);
  clearTimeout(t);
  return got;
}
const FILE = { html: "index.html", svg: "hinh.svg", react: "App.tsx" } as Record<string, string>;
const chat = (vi: string) => veText(vi).replaceAll("Levitate", "Synchro");

function PageEdit({ art, start, part, changed, ai, store, say, ask }: PartProps & {
  ai: boolean; store?: StoreRef; say: (m: string) => void; ask?: (a: Ask) => void;
}) {
  const box = useRef<HTMLDivElement>(null), side = useRef<HTMLDivElement>(null), room = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null), icons = useContext(IconSetContext), dark = useDark(), deck = isDeck(art);
  const [slides, setSlides] = useState({ n: 0, cur: 0 });
  const last = useRef({ changed, ai, store, say, ask });
  last.current = { changed, ai, store, say, ask };
  const fit = useDeckFit(room);
  useEffect(() => stage.current?.dark(dark), [dark]);
  useEffect(() => {
    if (!box.current || !side.current) return;
    const path = FILE[art.type], page = art.type !== "react", origin = location.origin;
    let text = start, imgs = new Map<string, string>(), sel: number[] | null = null, off = false, turn = 0;
    const s = stage.current = new Stage(box.current, {
      msg: (m) => {
        if (m.t === "ready") return;
        if (m.t === "open") { if (/^https?:/i.test(m.href)) window.open(m.href, "_blank", "noopener,noreferrer");
          return; }
        if (m.t === "pick") {
          // Trong khung ảnh đã được nhúng: trả lại địa chỉ viết trong mã.
          const src = m.pick.attrs.src;
          if (src?.startsWith("data:")) for (const [u, d] of imgs) if (d.startsWith(src)) m.pick.attrs.src = u;
        }
        ses.recv(m);
      },
      ready: (rev) => {
        if (rev) eng.frame(rev);
        s.send({ t: "on", on: true });
        s.send({ t: "sel", path: sel });
      },
      slides: (n, cur) => setSlides({ n, cur }),
      other: (d, w, ch) => void answerFrame(d, w, ch, last.current),
    }, art.title);
    s.dark(isDark());
    const open = async (keep: boolean) => {
      const n = ++turn;
      imgs = await pictures(text);
      if (off || n !== turn) return;
      const src = swapUrls(page ? pageHtml(text, { path }) : text, imgs);
      s.open((ch) => buildDocCore(art.type, src, origin, ch, isDark(), pickerScript(ch, text, libUrls(origin, H2I)[0])
        + bridge(ch, origin), deck ? { fixed: null } : undefined, art.title), keep);
    };
    const eng = new Engine({
      load: async () => ({ files: [{ path, text }], ...(page ? { page: path } : {}) }),
      read: async () => ({ text, hash: sum(text) }),
      write: async (_p, next, base) => {
        if (base !== sum(text)) return "moved";
        text = next;
        return { hash: sum(text) };
      },
    }, () => last.current.changed(text, { undo: eng.canUndo, redo: eng.canRedo }));
    const ses = new EditSession({
      box: side.current, writer: eng, t: chat, icon: veIcon(icons), hot: false, send: (m) => s.send(m),
      reload: (p) => { sel = p; void open(true); },
      ask: (a) => { if (last.current.ask) last.current.ask(a); else ses.settled(); },
      page: () => (page ? path : ""), show: (src) => imgs.get(src) ?? src,
        leave: () => s.send({ t: "sel", path: null }),
      open: () => undefined,
      pickImage: async () => {
        const f = await chooseImage();
        if (!f) return null;
        const r = await fetch("/api/outputs", { method: "POST", body: f }), j = await r.json().catch(() => ({}));
        if (!r.ok) { last.current.say(j.error || tr("Chưa tải ảnh lên được")); return null; }
        const d = await dataUrl(j.url);
        if (d) imgs.set(j.url, d);
        return j.url as string;
      },
    });
    part.current = { back: (k) => void ses.back(k),
      reset: (t) => { text = t; eng.reset(); void open(true); } };
    void open(false);
    return () => { off = true; part.current = null; ses.close(); s.destroy(); stage.current = null; };
  }, [art.ident, art.type, icons, deck]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (to: number) => stage.current?.send({ t: "slide", to });
  return (
    <div className="ae-main">
      <div className="ae-col">
        <div className={`ae-room${deck ? " deck" : ""}`} ref={room}>
          <div className={deck ? "ae-box deck-frame" : "ae-box"} ref={box} style={deck ? fit : undefined}
            data-testid="ae-box" />
        </div>
        {slides.n > 1 && <div className="ae-foot">
          <button type="button" className="icon-btn" disabled={!slides.cur} onClick={() => go(slides.cur - 1)}
            aria-label="Slide trước"><span className="flip"><I.ChevronR size={16} /></span></button>
          <span className="deck-count">{tr("Slide")} {slides.cur + 1} / {slides.n}</span>
          <button type="button" className="icon-btn" disabled={slides.cur >= slides.n - 1} data-testid="ae-next"
            onClick={() => go(slides.cur + 1)} aria-label="Slide sau"><I.ChevronR size={16} /></button></div>}
      </div>
      <aside className={`ae-side${ask ? "" : " no-ask"}`} ref={side} aria-label={trc("Tự chỉnh", "artifact")} />
    </div>
  );
}

// ---- Tài liệu
function DocEdit({ start, part, changed, say }: PartProps & { say: (m: string) => void }) {
  const [text, setText] = useState(start), [at, setAt] = useState(-1), [draft, setDraft] = useState("");
  const past = useRef<string[]>([]), next = useRef<string[]>([]), now = useRef(start);
  const put = (t: string) => {
    now.current = t; setText(t);
    changed(t, { undo: !!past.current.length, redo: !!next.current.length });
  };
  useImperativeHandle(part, () => ({
    back: (k) => {
      const [from, to] = k === "undo" ? [past, next] : [next, past], t = from.current.pop();
      if (t === undefined) return;
      to.current.push(now.current); setAt(-1); put(t);
    },
    reset: (t) => { past.current = []; next.current = []; setAt(-1); put(t); },
  }));
  const bs = mdBlocks(text);
  const open = (i: number) => { setAt(i); setDraft(text.slice(bs[i].from, bs[i].to)); };
  const done = () => {
    const b = bs[at];
    setAt(-1);
    if (at === bs.length && draft.trim()) commit(`${text.replace(/\s*$/, "")}${text.trim() ? "\n\n" : ""}${draft}\n`);
    else if (b && draft !== text.slice(b.from, b.to)) commit(setBlock(text, b, draft));
  };
  const commit = (t: string) => { past.current.push(now.current); next.current = []; put(t); };
  const area = <textarea className="ae-text" value={draft} autoFocus aria-label={tr("Sửa đoạn này")}
    data-testid="ae-text"
    ref={(e) => { if (e) { e.style.height = "0"; e.style.height = `${e.scrollHeight}px`; } }} spellCheck={false}
      data-notr
    onChange={(e) => setDraft(e.target.value)} onBlur={done}
    onFocus={(e) => e.target.setSelectionRange(draft.length, draft.length)}
    onKeyDown={(e) => {
      if (e.key === "Escape") { e.stopPropagation(); setAt(-1); }
      else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); done(); }
    }} />;
  return (
    <div className="ae-doc art-md mdx">
      {bs.map((b, i) => (at === i ? <div key={i}>{area}</div>
        : <div key={i} className="ae-block" role="button" tabIndex={0} data-testid="ae-block"
          aria-label={tr("Sửa đoạn này")}
          onClick={(e) => { if (!(e.target as Element).closest("button")) { e.preventDefault(); open(i); } }}
          onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) {
            e.preventDefault(); open(i); } }}>
          <Markdown text={text.slice(b.from, b.to)} say={say} viz /></div>))}
      {at === bs.length ? area : <button type="button" className="btn ae-add" data-testid="ae-add"
        onClick={() => { setAt(bs.length); setDraft(""); }}><I.Plus size={14} />{trc("Thêm đoạn", "artifact")}</button>}
    </div>
  );
}
