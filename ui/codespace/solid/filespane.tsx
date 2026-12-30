"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Tệp của phiên trên đám mây: cây thư mục (tìm cả cây không cần dấu, tạo, đổi tên, xóa, tải lên, tải về, kéo thả)
// hoặc tệp đang mở, mỗi tệp một thẻ trên dải thẻ của khung bên phải.
import { type DragEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import * as I from "../../icons";
import { tf, tr, trc } from "../../i18n";
import { WORK } from "../../../shared/workroot";
import { isAway } from "../../clickaway";
import { useCodeUi, wsOp } from "../../wsclient";
import { Dialog } from "../attach";
import { MenuItem, MenuList } from "../desk/menu";
import { Popper } from "../menus";
import { AskLine } from "../repo";
import {
  baseName, isDiff, movedDocs, openDoc, refreshDoc, removedDocs, saveDoc, setAct, useDoc,
} from "./filedocs";
import { download, dropped, type Ent, joinPath, nameFault, parentOf, ROOT, type Up, upload } from "./fileops";
import { FileView } from "./fileview";
import { useLayer } from "../../esclayer";

type Say = (m: string) => void;
/** Địa chỉ file:// của một tệp trong workspace phiên. */
const fileUri = (sid: number, p: string) =>
  `file://${WORK}/s${sid}/${p.replace(/^\.?\//, "").split("/").map(encodeURIComponent).join("/")}`;

/** Các thư mục đã đọc của phiên và thư mục nào đang mở. */
function useTree(sid: number, on: boolean) {
  const [dirs, setDirs] = useState<Record<string, Ent[] | undefined>>({});
  const [bad, setBad] = useState("");
  const [exp, setExp] = useState<Set<string>>(new Set([ROOT]));
  const load = useCallback(async (p: string) => {
    try {
      const r = await wsOp<{ entries: Ent[] }>("list", sid, { path: p });
      setDirs((d) => ({ ...d, [p]: r.entries }));
      if (p === ROOT) setBad("");
    } catch (e) {
      // Không đọc được thư mục gốc: nói lý do kèm nút thử lại, không hiện như thư mục trống (tưởng mất tệp).
      console.warn("[code-space] không đọc được thư mục", e);
      setDirs((d) => ({ ...d, [p]: d[p] ?? [] }));
      if (p === ROOT) setBad((e as Error).message);
    }
  }, [sid]);
  const refresh = useCallback(() => { for (const p of exp) void load(p); }, [exp, load]);
  // Quay lại cây thư mục: đọc lại các thư mục đang mở, vẫn hiện danh sách cũ trong lúc đọc.
  useEffect(() => { if (on) refresh(); }, [on, sid]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (p: string) => {
    if (!exp.has(p) && !dirs[p]) void load(p);
    setExp((x) => { const n = new Set(x); if (!n.delete(p)) n.add(p); return n; });
  };
  const show = (list: string[]) => {
    setExp((x) => new Set([...x, ...list]));
    for (const p of [ROOT, ...list]) void load(p);
  };
  return { dirs, bad, exp, load, refresh, toggle, show };
}

/** Tìm theo tên trong cả cây, ở máy chủ. null: ô tìm trống. n: đổi số này là tìm lại. */
function useFind(sid: number, q: string, n: number) {
  const [hits, setHits] = useState<{ q: string; files: string[]; more: boolean; bad?: string } | null>(null);
  const want = q.trim();
  useEffect(() => {
    if (!want) { setHits(null); return; }
    let dead = false;
    const t = setTimeout(() => {
      wsOp<{ files: string[]; more: boolean }>("find", sid, { q: want }).then(
        (r) => { if (!dead) setHits({ q: want, ...r }); },
        (e: Error) => {
          console.warn("[code-space] không tìm được tệp", e);
          if (!dead) setHits({ q: want, files: [], more: false, bad: e.message });
        });
    }, 180);
    return () => { dead = true; clearTimeout(t); };
  }, [sid, want, n]);
  return want ? hits ?? { q: "", files: [], more: false } : null;
}

type Ask = { k: "file" | "dir"; at: string } | { k: "name"; ent: Ent } | { k: "rm"; ent: Ent };
type Menu = { ent: Ent | null; from: RefObject<HTMLElement | null> };

/** Hộp hỏi tên (tạo, đổi tên) và hộp hỏi trước khi xóa. */
function Asks({ ask, onClose, run }: { ask: Ask; onClose: () => void; run: (a: Ask, name: string) => void }) {
  if (ask.k === "rm") {
    return (
      <Dialog label={tf("Xóa {name}?", { name: ask.ent.name })} onClose={onClose}>
        <p className="cs-muted cs-ask-t">{ask.ent.dir ? tr("Thư mục và mọi tệp bên trong sẽ bị xóa khỏi phiên này.")
          : tr("Tệp sẽ bị xóa khỏi phiên này.")}</p>
        <div className="cs-row-btns">
          <button type="button" className="cs-chip" onClick={onClose}>{tr("Hủy")}</button>
          <button type="button" className="cs-chip" data-danger="" data-testid="cs-file-rm-ok" autoFocus
            onClick={() => run(ask, "")}>{tr("Xóa")}</button>
        </div>
      </Dialog>
    );
  }
  const title = ask.k === "name" ? tf("Đổi tên {name}", { name: ask.ent.name })
    : ask.k === "file" ? tr("Tên tệp mới") : tr("Tên thư mục mới");
  return <AskLine title={title} init={ask.k === "name" ? ask.ent.name : ""} need check={nameFault}
    ok={ask.k === "name" ? tr("Đổi tên") : tr("Tạo")} onCancel={onClose} onOk={(v) => run(ask, v)} />;
}

function Tree({ sid, on, say, desk }: { sid: number; on: boolean; say: Say; desk: boolean }) {
  const t = useTree(sid, on);
  const [q, setQ] = useState("");
  const [again, setAgain] = useState(0);
  const hits = useFind(sid, q, again);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [up, setUp] = useState("");
  const [into, setInto] = useState<string | null>(null);
  const plus = useRef<HTMLButtonElement>(null);
  const pickFile = useRef<HTMLInputElement>(null), pickDir = useRef<HTMLInputElement>(null);
  const upAt = useRef(ROOT);
  const closeMenu = () => setMenu(null);
  useLayer(!!menu, closeMenu);
  useEffect(() => {
    if (!menu) return;
    const h = (e: MouseEvent) => { if (isAway(menu.from.current, e.target)) setMenu(null); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [menu]);
  // Có nơi xin đưa một tệp ra trước: mở các thư mục chứa nó, cuộn tới và đánh dấu dòng của nó.
  const at = useCodeUi((s) => s.treeAt);
  const mark = at?.sid === sid ? at.path : "";
  const show = (path: string) => {
    const parts = path.split("/").slice(0, -1);
    t.show(parts.map((_, i) => parts.slice(0, i + 1).join("/")));
  };
  useEffect(() => { if (mark) { setAct(sid, null); setQ(""); show(mark); } }, [at?.n, sid]); // eslint-disable-line
  const markRow = useCallback((el: HTMLButtonElement | null) => el?.scrollIntoView({ block: "nearest" }), []);

  const put = async (dir: string, list: Up[]) => {
    if (!list.length) return;
    const r = await upload(sid, dir, list, (n) => setUp(tf("Đang đưa lên {n}/{total}", { n, total: list.length })));
    setUp("");
    say(r.note);
    if (r.done.length) t.show(dir === ROOT ? [] : [dir]);
  };
  const pick = (dir: string, whole: boolean) => { upAt.current = dir; (whole ? pickDir : pickFile).current?.click(); };
  const picked = (l: FileList | null) => {
    void put(upAt.current, [...l ?? []].map((file) => ({ name: file.webkitRelativePath || file.name, file })));
  };
  const run = async (a: Ask, name: string) => {
    setAsk(null);
    try {
      if (a.k === "rm") {
        await wsOp("rm", sid, { path: a.ent.path });
        removedDocs(sid, a.ent.path);
        await t.load(parentOf(a.ent.path));
      } else if (a.k === "name") {
        const to = joinPath(parentOf(a.ent.path), name);
        if (to === a.ent.path) return;
        await wsOp("mv", sid, { path: a.ent.path, to });
        movedDocs(sid, a.ent.path, to);
        show(to);
      } else {
        const path = joinPath(a.at, name);
        await wsOp("new", sid, { path, dir: a.k === "dir" });
        show(path);
        if (a.k === "file") await openDoc(sid, path, false, say);
      }
      if (q) setQ("");
    } catch (e) {
      console.warn("[code-space] thao tác tệp lỗi", e);
      say((e as Error).message);
    }
  };
  // Thả lên một thư mục thì vào thư mục đó, lên một tệp thì vào thư mục chứa nó, chỗ trống là thư mục gốc.
  const target = (e: DragEvent) => {
    const row = (e.target as Element).closest<HTMLElement>("[data-into]");
    return row?.dataset.into ?? ROOT;
  };
  const files = (e: DragEvent) => [...e.dataTransfer.types].includes("Files");
  const over = (e: DragEvent) => {
    if (!files(e)) return;
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    setInto(target(e));
  };
  const drop = (e: DragEvent) => {
    if (!files(e)) return;
    e.preventDefault(); e.stopPropagation();
    const dir = target(e);
    setInto(null);
    void dropped(e.dataTransfer).then((l) => put(dir, l), (x: Error) => {
      console.warn("[code-space] không đọc được tệp vừa thả", x);
      say(tr("Không đọc được tệp vừa thả."));
    });
  };

  const row = (e: Ent, depth: number, sub?: string) => (
    <div key={e.path} className="cs-frow" data-into={e.dir ? e.path : parentOf(e.path)}
      data-hot={(into === e.path && e.dir) || undefined}
      onContextMenu={(ev) => {
        ev.preventDefault();
        setMenu({ ent: e, from: { current: ev.currentTarget.querySelector<HTMLElement>(".cs-frow-m") } });
      }}>
      <button type="button" className="fp-row" style={{ paddingLeft: 8 + depth * 14 }} title={e.path}
        ref={e.path === mark ? markRow : undefined} aria-current={e.path === mark || undefined}
        aria-expanded={e.dir ? t.exp.has(e.path) : undefined}
        onClick={() => (e.dir ? t.toggle(e.path) : void openDoc(sid, e.path, false, say))}>
        {e.dir ? <span className={`ag-chev ${t.exp.has(e.path) ? "on" : ""}`}><I.ChevronR size={11} /></span>
          : <span className="fp-sp" />}
        <I.M icon={e.dir ? "Folder" : "File"} size={14} /><span className="cv-ell" data-notr>{e.name}</span>
        {sub && <span className="cs-frow-d" data-notr>{sub}</span>}</button>
      <button type="button" className="cs-icon cs-frow-m" aria-haspopup="menu" aria-label={tr("Thêm thao tác")}
        aria-expanded={menu?.ent?.path === e.path} onClick={(ev) => {
          const from = { current: ev.currentTarget };
          setMenu((m) => (m?.ent?.path === e.path ? null : { ent: e, from }));
        }}><I.Dots size={14} /></button>
    </div>
  );
  const rows: React.ReactNode[] = [];
  const walk = (p: string, depth: number) => {
    for (const e of t.dirs[p] ?? []) {
      rows.push(row(e, depth));
      if (e.dir && t.exp.has(e.path)) walk(e.path, depth + 1);
    }
  };
  if (!hits) walk(ROOT, 0);
  const found = hits?.files.map((path) => row({ name: baseName(path), path, dir: false, size: 0 }, 0,
    parentOf(path) === ROOT ? undefined : parentOf(path)));
  const wait = <div className="fp-note"><span className="cs-spin" aria-hidden />{tr("Đang tải…")}</div>;
  const fail = (what: string, why: string, again: () => void) => (
    <div className="fp-note" role="alert"><span>{what} <span>{why}</span></span>
      <button type="button" className="cs-chip" onClick={again}><I.Retry size={13} />{tr("Thử lại")}</button></div>
  );
  const m = menu?.ent ?? null, dir = !m ? ROOT : m.dir ? m.path : parentOf(m.path);
  const act = (f: () => void) => () => { closeMenu(); f(); };
  const make = (
    <>
      <MenuItem icon={<I.File size={15} />} label={tr("Tệp mới")} testid="cs-file-new"
        onPick={act(() => setAsk({ k: "file", at: dir }))} />
      <MenuItem icon={<I.Folder size={15} />} label={tr("Thư mục mới")} testid="cs-dir-new"
        onPick={act(() => setAsk({ k: "dir", at: dir }))} />
      <MenuItem icon={<I.Upload size={15} />} label={tr("Tải tệp lên")} testid="cs-file-up"
        onPick={act(() => pick(dir, false))} />
      <MenuItem icon={<I.Layers size={15} />} label={tr("Tải cả thư mục")} testid="cs-dir-up"
        onPick={act(() => pick(dir, true))} />
    </>
  );
  return (
    <div className="fp-tree" onDragOver={over} onDrop={drop} data-hot={into === ROOT || undefined}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setInto(null); }}>
      <div className="fp-search"><I.Search size={14} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={trc("Tìm tệp", "codeSpace")}
          aria-label={trc("Tìm tệp", "codeSpace")}
          onKeyDown={(e) => { if (e.key === "Escape" && q) { e.stopPropagation(); setQ(""); } }} />
        <button type="button" className="icon-btn" onClick={t.refresh} aria-label={tr("Làm mới")}
          title={tr("Làm mới")}><I.Retry size={13} /></button>
        <button ref={plus} type="button" className="icon-btn" aria-haspopup="menu" data-testid="cs-files-add"
          aria-expanded={!!menu && !menu.ent} aria-label={tr("Tạo hoặc tải lên")} title={tr("Tạo hoặc tải lên")}
          onClick={() => setMenu((x) => (x && !x.ent ? null : { ent: null, from: plus }))}><I.Plus size={14} />
        </button></div>
      <input ref={pickFile} type="file" hidden multiple data-testid="cs-files-pick"
        onChange={(e) => { picked(e.target.files); e.target.value = ""; }} />
      <input ref={pickDir} type="file" hidden multiple {...({ webkitdirectory: "", directory: "" } as object)}
        onChange={(e) => { picked(e.target.files); e.target.value = ""; }} />
      {up && <div className="cs-files-up" role="status"><span className="cs-spin" aria-hidden />{up}</div>}
      <div className="fp-rows" data-into={ROOT}>
        {hits ? hits.bad ? fail(tr("Chưa tìm được."), hits.bad, () => setAgain((x) => x + 1))
          : found!.length ? <>{found}{hits.more && <div className="fp-note">
            {tr("Còn nhiều tệp khớp nữa. Gõ thêm để thu hẹp.")}</div>}</>
          : hits.q ? <div className="fp-note">{tr("Không có tệp nào khớp.")}</div> : wait
          : t.bad ? fail(tr("Chưa đọc được danh sách tệp."), t.bad, t.refresh)
          : t.dirs[ROOT] === undefined ? wait : rows.length ? rows
          : <div className="fp-note">{tr("Thư mục trống. Kéo tệp vào đây, mở repo GitHub hoặc nhờ Levitate tạo tệp.")}
          </div>}
      </div>
      {!desk && <p className="cs-files-desk">
        {tr("Muốn làm việc trong một thư mục trên máy thì mở Levitate trong Synchro Desktop.")}{" "}
        <a href="/download" target="_blank" rel="noreferrer">{tr("Tải ứng dụng")}</a></p>}
      {menu && (
        <Popper anchor={menu.from} right>
          <MenuList close={closeMenu} from={menu.from}>
            {!m ? make : m.dir ? <>{make}<hr className="cs-menu-hr" /></> : <>
              <MenuItem icon={<I.Eye size={15} />} label={tr("Mở")}
                onPick={act(() => void openDoc(sid, m.path, false, say))} />
              <MenuItem icon={<I.Download size={15} />} label={tr("Tải về")} testid="cs-file-dl"
                onPick={act(() => void download(sid, m.path).catch((e: Error) => say(e.message)))} />
            </>}
            {m && <>
              <MenuItem icon={<I.Pencil size={15} />} label={tr("Đổi tên")} testid="cs-file-name"
                onPick={act(() => setAsk({ k: "name", ent: m }))} />
              <MenuItem icon={<I.Trash size={15} />} label={tr("Xóa")} danger testid="cs-file-rm"
                onPick={act(() => setAsk({ k: "rm", ent: m }))} />
            </>}
          </MenuList>
        </Popper>
      )}
      {ask && <Asks ask={ask} onClose={() => setAsk(null)} run={(a, v) => void run(a, v)} />}
    </div>
  );
}

export function FilesPane({ sid, act, visible, say, desk }: {
  sid: number; act: string | null; visible: boolean; say: Say; desk: boolean;
}) {
  const d = useDoc(sid, act);
  // Vừa quay lại thẻ này: tệp có thể đã đổi trong lúc ở nơi khác.
  useEffect(() => { if (visible && act) void refreshDoc(sid, act); }, [visible, act, sid]);
  useEffect(() => {
    if (!visible || !act) return;
    const back = () => { if (document.visibilityState === "visible") void refreshDoc(sid, act); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [visible, act, sid]);
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); if (d) void saveDoc(sid, d.path, say); }
  };
  return (
    <div className="fp" onKeyDown={onKey}>
      {d && (
        // Khung xem một tệp mang lớp, địa chỉ và cỡ tệp như khung xem tệp của chủ nhà gốc: Omni của Prism đặt thanh
        // đổi "Xem trước / Mã nguồn" và trang xem của nó lên đúng khung này. Bản so sánh không phải một tệp.
        // Khóa riêng: về cây tệp hay sang bản so sánh thì phần tử này phải rời trang, không thì Omni coi tệp còn mở,
        // trang xem và thanh của nó che cây tệp, che bản so sánh.
        <div key={isDiff(d) ? "diff-view" : d.compare ? "compare-view" : "file-view"}
          className="fp-main relative h-full w-full" data-omni-file-size={d.size}
          data-active-file-uri={isDiff(d) || d.compare ? undefined : fileUri(sid, d.path)}>
          <FileView sid={sid} d={d} say={say} /></div>
      )}
      {/* Cây ở lại trong trang khi đang xem một tệp: quay về thì các thư mục đang mở và chỗ cuộn còn nguyên. */}
      <div className="cs-files-tree" hidden={!!d}>
        <Tree key={sid} sid={sid} on={visible && !d} say={say} desk={desk} /></div>
    </div>
  );
}
