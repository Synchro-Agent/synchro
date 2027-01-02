"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Xem trước: trang HTML, slide, SVG, ảnh, PDF của phiên và trang do máy chủ thử dựng. Bật Chỉnh thì bấm vào phần
// nào trên trang là sửa được phần đó, ghi thẳng vào tệp. Tự nạp lại khi tệp đổi, giữ chỗ đang cuộn.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parseColor } from "../../../shared/visualedit/color";
import { unroot } from "../../../shared/visualedit/page";
import { imagePlace } from "../../../shared/visualedit/place";
import type { FromPage } from "../../../shared/visualedit/protocol";
import * as I from "../../icons";
import { tf, tr, trc } from "../../i18n";
import { Stage } from "../../previewstage";
import { Spinner } from "../../spinner";
import { useCodeUi } from "../../wsclient";
import type { PaneProps } from "../frame/panes";
import { openShip } from "../ship/open";
import { type Dev, type Page, pathUrl, siteApi } from "./api";
import { Bar, type Dark, nameOf, type Target } from "./bar";
import { Device } from "./device";
import { type Surface, useEditing } from "./editing";
import { Live, type LiveApi } from "./live";
import { canSee, keepArt, portUrl, type PreviewAsk, setPorts, useStudio } from "./open";
import { Compare, type Version, Versions } from "./versions";

/** Trang đang xem của từng phiên: đóng khung rồi mở lại vẫn ở đó. */
const seen = new Map<number, Target>();
const NO_PORTS: number[] = [];
const EDITS = /\.(?:html?|svg)$/i;
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
/** Levitate đang ở nền tối. */
function pageDark(): boolean {
  const c = parseColor(getComputedStyle(document.documentElement).getPropertyValue("--background"))
    ?? parseColor(getComputedStyle(document.body).backgroundColor);
  return !!c && (c.r * 299 + c.g * 587 + c.b * 114) / 1000 < 128;
}
export function PreviewPane(p: PaneProps) {
  return p.sid === null ? null : <Studio key={p.sid} {...p} sid={p.sid} />;
}
function Studio({ sid, active, say, arg, c }: PaneProps & { sid: number }) {
  const [target, setTarget] = useState<Target | null>(seen.get(sid) ?? null);
  const [pages, setPages] = useState<Page[] | null>(null), [dev, setDev] = useState<Dev[]>([]);
  const [bad, setBad] = useState("");
  const [size, setSize] = useState(0), [mode, setMode] = useState<Dark>("auto"), [auto, setAuto] = useState(pageDark);
  const [full, setFull] = useState(false), [edit, setEdit] = useState(false), [busy, setBusy] = useState(false);
  const [ver, setVer] = useState<Version | null>(null), [slides, setSlides] = useState({ n: 0, cur: 0 });
  const [errs, setErrs] = useState<string[]>([]), [wide, setWide] = useState(0);
  const ports = useStudio((s) => s.ports[sid]) ?? NO_PORTS, dark = mode === "auto" ? auto : mode === "dark";
  const running = useCodeUi((s) => s.status?.running), file = target?.k === "file" ? target.path : "";
  const box = useRef<HTMLDivElement>(null), side = useRef<HTMLDivElement>(null), stage = useRef<Stage | null>(null);
  const surface = useRef<Surface | null>(null), live = useRef<LiveApi | null>(null), stamp = useRef(""),
    base = useRef("");
  const editing = useRef<ReturnType<typeof useEditing> | null>(null);
  const fail = useCallback((e: unknown) => { setBusy(false); setBad((e as Error).message); }, []);

  const go = useCallback((t: Target | null) => {
    setTarget(t); setVer(null); setErrs([]); setSlides({ n: 0, cur: 0 }); setWide(0); setBad("");
    if (t) seen.set(sid, t); else seen.delete(sid);
    if (t?.k !== "file" || !EDITS.test(t.path)) setEdit(t?.k === "url" ? (v) => v : false);
  }, [sid]);
  const list = useCallback(async () => {
    const r = await siteApi.pages(sid);
    setPages(r.pages); setDev(r.dev);
    return r;
  }, [sid]);

  // Mở lần đầu: trang được chỉ định, không thì trang vừa xem, không thì máy chủ thử đang chạy, rồi tới trang mới nhất.
  const want = arg as (PreviewAsk & { n: number }) | undefined;
  useEffect(() => {
    if (want?.url) go({ k: "url", url: want.url });
    else if (want?.path) go({ k: "file", path: want.path });
  }, [want?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let off = false;
    void list().then(async (r) => {
      if (off || want?.url || want?.path || seen.get(sid)) return;
      const page = r.pages.find((p) => /\.html?$/i.test(p.path)) ?? r.pages[0];
      if (!page || r.dev.length) {
        const l = await siteApi.ports(sid);
        if (off) return;
        setPorts(sid, l);
        if (l.length) { go({ k: "url", url: portUrl(l[0]) }); return; }
      }
      if (page) go({ k: "file", path: page.path });
    }).catch((e: unknown) => { if (!off) { setPages([]); fail(e); } });
    return () => { off = true; };
  }, [sid]); // eslint-disable-line react-hooks/exhaustive-deps

  const nudge = useRef(0);
  const restamp = useCallback(() => {
    clearTimeout(nudge.current);
    nudge.current = window.setTimeout(() => {
      if (file) siteApi.stamp(sid, file).then((s) => { stamp.current = s; },
        (e: unknown) => console.warn("[studio] dấu tệp", e));
    }, 150);
  }, [sid, file]);
  const images = useMemo(() => imagePlace(file, pages ?? []), [file, pages]);
  const editShot = useRef({ id: "", before: "" });
  const ed = editing.current = useEditing({
    c, sid, box: side, surface, page: file, on: edit && !ver, images, wrote: restamp, leave: () => setEdit(false),
    began: (id) => { editShot.current = { id, before: live.current?.picture() ?? "" }; },
    show: (src) => (file && /^\/(?!\/)/.test(src) ? `${base.current}~${encodeURIComponent(dirOf(file))}${src}` : src),
  });
  const page = useRef("");
  page.current = file;
  const heard = useCallback((m: FromPage) => {
    if (m.t === "ready") editing.current?.ready(m.rev);
    else if (m.t === "err") setErrs((l) => (l.includes(m.m) || l.length > 19 ? l : [...l, m.m]));
    else if (m.t === "open") follow.current(m.href);
    else if (m.t === "pick") {
      const f = page.current;
      editing.current?.msg(f ? { ...m, pick: unroot(m.pick, `${base.current}~${encodeURIComponent(dirOf(f))}/`) } : m);
    } else editing.current?.msg(m);
  }, []);
  /** Bấm liên kết trong trang: tệp của phiên thì mở ở đây, trang ngoài thì mở thẻ mới của trình duyệt. */
  const follow = useRef((_href: string) => {});
  follow.current = (href) => {
    const own = new URL(base.current || "/", location.href).href, u = new URL(href);
    if (!href.startsWith(own)) {
      if (/^https?:$/.test(u.protocol)) window.open(u.href, "_blank", "noopener,noreferrer");
      return;
    }
    let p = decodeURIComponent(u.href.slice(own.length).replace(/[?#].*$/, ""));
    // "/gioi-thieu" của trang nằm trong thư mục con: tìm từ thư mục đó đi lên, như máy chủ làm.
    const m = /^~([^/]*)\/(.*)$/.exec(p);
    const has = (x: string) => pages?.find((y) => [x, `${x ? `${x}/` : ""}index.html`, `${x}.html`]
      .includes(y.path))?.path;
    if (m) for (let d = m[1]; ; d = dirOf(d)) {
      const hit = has((d ? `${d}/` : "") + m[2].replace(/\/$/, ""));
      if (hit || !d) { p = hit ?? m[2]; break; }
    } else p = has(p.replace(/\/$/, "")) ?? p;
    if (canSee(p)) go({ k: "file", path: p }); else say(tf("Không có trang {p}", { p }));
  };

  // ---- Trang dựng từ tệp
  const open = useCallback((keep: boolean) => {
    if (!file) return;
    setBusy(true);
    if (!keep) setErrs([]);
    siteApi.base(sid).then((b) => { base.current = b; stage.current?.open(pathUrl(b, file), keep); }).catch(fail);
  }, [sid, file, fail]);
  useEffect(() => {
    if (!file || !box.current) return;
    const s = stage.current = new Stage(box.current, { msg: heard,
      ready: (rev, w) => { setBusy(false); if (w) setWide(w); editing.current?.ready(rev); },
      slides: (n, cur) => setSlides({ n, cur }) }, nameOf({ k: "file", path: file }));
    s.dark(dark);
    surface.current = { hot: false, send: (m) => s.send(m), shot: () => s.send({ t: "shot" }),
      reload: () => open(true) };
    stamp.current = "";
    restamp();
    open(false);
    return () => { s.destroy(); stage.current = null; surface.current = null; };
  }, [file, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => stage.current?.dark(dark), [dark]);
  const url = target?.k === "url" ? target.url : "";
  useEffect(() => {
    if (!url) return;
    surface.current = { hot: true, send: (m) => live.current?.send(m), shot: () => live.current?.send({ t: "shot" }),
      reload: () => live.current?.reload() };
    return () => { surface.current = null; };
  }, [url]);

  // ---- Tự nạp lại: sau mỗi bước của Levitate, khi lượt xong, và khi một tệp được lưu ở khung Tệp
  const check = useCallback(() => {
    if (!file || !active) return;
    siteApi.stamp(sid, file).then((s) => {
      if (!stamp.current || s === stamp.current) { stamp.current ||= s; return; }
      stamp.current = s;
      editing.current?.stale();
      open(true);
    }, (e: unknown) => console.warn("[studio] tệp có đổi không", e));
  }, [sid, file, active, open]);
  const step = c.step, first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!running) return;
    const t = setTimeout(check, 350);
    return () => clearTimeout(t);
  }, [step, c.busy, active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const saved = (e: Event) => { if ((e as CustomEvent<{ sid: number }>).detail.sid === sid) check(); };
    addEventListener("synchro:file-saved", saved);
    return () => removeEventListener("synchro:file-saved", saved);
  }, [sid, check]);
  // Lượt xong: có thể có trang mới; chưa có gì để xem thì mở luôn trang đó.
  const was = useRef(c.busy);
  useEffect(() => {
    const ended = was.current && !c.busy;
    was.current = c.busy;
    if (!ended) return;
    void list().then((r) => {
      const p = r.pages.find((x) => /\.html?$/i.test(x.path)) ?? r.pages[0];
      if (!seen.get(sid) && p) go({ k: "file", path: p.path });
    }).catch((e: unknown) => console.warn("[studio] danh sách trang", e));
  }, [c.busy, sid, list, go]);

  // ---- Máy chủ thử: ảnh trước và sau mỗi lượt, mỗi lần chỉnh, để xem lại
  const taken = useRef("");
  const keepShots = useCallback((id: string, before: string) => {
    // Đợi máy chủ thử nạp lại xong phần vừa đổi.
    setTimeout(() => {
      const after = live.current?.picture() ?? "";
      if (!before || !after || before === after) return;
      Promise.all([siteApi.shot(sid, id, "before", before), siteApi.shot(sid, id, "after", after)])
        .catch((e: unknown) => console.warn("[studio] giữ ảnh của trang", e));
    }, 2500);
  }, [sid]);
  useEffect(() => {
    if (!url) return;
    if (c.busy) { taken.current = live.current?.picture() ?? ""; return; }
    const id = c.turns().at(-1)?.id, before = taken.current;
    taken.current = "";
    if (id && before) keepShots(String(id), before);
  }, [c.busy, url, keepShots]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!url || edit) return;
    const { id, before } = editShot.current;
    editShot.current = { id: "", before: "" };
    if (id) keepShots(id, before);
  }, [edit, url, keepShots]);

  // ---- Nền sáng tối theo Levitate; Esc thoát toàn màn hình rồi mới thoát chỉnh
  useEffect(() => {
    const o = new MutationObserver(() => setAuto(pageDark()));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    if (!active || !(full || edit)) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        if (document.querySelector(".cs-menu")) return;
        if (full) setFull(false); else setEdit(false);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && edit
        && !(e.target as Element).closest?.("input,textarea,[contenteditable]")) {
        e.preventDefault();
        if (e.shiftKey) editing.current?.redo(); else editing.current?.undo();
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [active, full, edit]);

  const runDev = () => c.send(tf(
    "Chạy máy chủ thử của dự án ({cmd}{dir}) ở nền để tôi xem trước, rồi cho tôi biết địa chỉ.",
    { cmd: dev[0].cmd, dir: dev[0].dir && dev[0].dir !== "." ? tf(", trong thư mục {d}", { d: dev[0].dir }) : "" }));
  const fixErrs = () => {
    c.send(tr("Trang xem trước báo lỗi, hãy tìm nguyên nhân và sửa."), { atts: [{ k: "error", name: tr("Lỗi của trang"),
      text: [`${trc("Trang", "codeSpace")}: ${target ? file || url : ""}`, ...errs].join("\n") }] });
    setErrs([]);
  };
  // Slide đặt cỡ cố định rộng hơn khung: thu nhỏ cho thấy trọn trang. Trang thường thì để tràn đúng như thật.
  const fit = size || (slides.n > 1 ? wide : 0);
  const canEdit = !!target && !ver && (target.k === "url" || EDITS.test(target.path));
  return (
    <div className="cs-st" data-testid="cs-studio" data-full={full || undefined}
      data-edit={(edit && canEdit) || undefined}>
      <Bar target={target} pages={pages ?? []} ports={ports} busy={busy} size={size} setSize={setSize} dark={mode}
        setDark={setMode} pick={go} canEdit={canEdit} edit={edit} setEdit={setEdit} full={() => setFull(!full)}
        isFull={full} keep={EDITS.test(file) ? () => keepArt({ path: file }) : null} opened={() => {
          void list().catch((e: unknown) => console.warn("[studio] danh sách trang", e));
          siteApi.ports(sid).then((l) => setPorts(sid, l), (e: unknown) => console.warn("[studio] máy chủ thử", e));
        }}
        reload={() => { editing.current?.stale(); setErrs([]); if (file) open(true); else live.current?.reload(); }}
        undo={ed.can.undo ? ed.undo : null} redo={ed.can.redo ? ed.redo : null}
        ship={() => openShip(file ? { path: file } : {})}
        versions={target && <Versions c={c} sid={sid} target={target} cur={ver}
          pick={(v) => { setEdit(false); setVer(v); }} />} />
      <div className="cs-st-main">
        {ver && target ? <Compare key={ver.id} sid={sid} v={ver} target={target} size={fit} dark={dark}
          close={() => setVer(null)} /> : null}
        <div className="cs-st-col" hidden={!!ver}>
          {file && <Device size={fit}><div ref={box} className="cs-st-box" data-testid="cs-st-box" /></Device>}
          {url && <Live sid={sid} url={url} active={active} size={size} dark={dark} on={edit} msg={heard} api={live}
            load={setBusy}
            went={(u) => { setTarget({ k: "url", url: u }); seen.set(sid, { k: "url", url: u }); }} />}
          {!target && !bad && (pages === null ? <div className="cs-st-wait"><Spinner size={16} /></div>
            : <Empty dev={dev} busy={c.busy} run={runDev} />)}
          {bad && <div className="cs-st-wait" role="alert">{bad}
            <button type="button" className="cs-chip" onClick={() => { setBad(""); if (file) open(true);
              else void list().catch(fail); }}>
              <I.Retry size={14} />{tr("Thử lại")}</button></div>}
          {(slides.n > 1 || !!errs.length) && (
            <div className="cs-st-foot">
              {slides.n > 1 && <div className="cs-st-slides">
                <button type="button" className="cs-icon" aria-label={tr("Slide trước")} disabled={!slides.cur}
                  onClick={() => stage.current?.send({ t: "slide", to: slides.cur - 1 })}>
                  <I.ChevronL size={14} /></button>
                <span data-testid="cs-st-slide">{slides.cur + 1} / {slides.n}</span>
                <button type="button" className="cs-icon" aria-label={tr("Slide sau")} data-testid="cs-st-next"
                  disabled={slides.cur >= slides.n - 1}
                  onClick={() => stage.current?.send({ t: "slide", to: slides.cur + 1 })}>
                  <I.ChevronR size={14} /></button></div>}
              {!!errs.length && <button type="button" className="cs-chip cs-st-errs" data-testid="cs-st-errs"
                title={errs.join("\n")}
                onClick={fixErrs}><I.Alert size={14} />{tf("{n} lỗi, nhờ sửa", { n: errs.length })}</button>}
            </div>
          )}
        </div>
        {edit && canEdit && <aside ref={side} className="cs-st-side" data-testid="cs-st-side-panel"
          aria-label={tr("Chỉnh trên trang")} />}
      </div>
    </div>
  );
}
function Empty({ dev, busy, run }: { dev: Dev[]; busy: boolean; run: () => void }) {
  return (
    <div className="cs-st-empty" data-testid="cs-st-empty">
      <I.Eye size={22} />
      <p>{dev.length ? tr("Dự án này cần máy chủ thử để xem được trang.")
        : tr("Chưa có gì để xem. Trang, slide, ảnh, PDF Levitate làm ra sẽ hiện ở đây.")}</p>
      {!!dev.length && <button type="button" className="cs-chip" data-primary data-testid="cs-st-dev" disabled={busy}
        onClick={run}>
        <I.Play size={14} />{tr("Nhờ Levitate chạy")}</button>}
    </div>
  );
}
