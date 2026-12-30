"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Dự án trong Levitate: cùng danh sách và trang chi tiết với trang chat. "Đoạn chat" của dự án ở đây là các phiên
// Levitate thuộc dự án đó.
import { useCallback, useEffect, useRef, useState } from "react";
import * as I from "../../icons";
import { flushSession, getServerSession, pushSession, setSessionBase } from "../../codesync";
import type { CodeItem } from "../../hometypes";
import { tf, tr } from "../../i18n";
import { lazyView, ViewLoading } from "../../lazy";
import { usePref, type Chat, type Project } from "../../store";
import { ls } from "../../userscope";
import { json } from "../../wsclient";
import type { SpaceCtx } from "../frame/spacectx";
import { Confirm, ProjectModal } from "../../modals";
import { startInProject } from "../session";
import { openPlace } from "./placestore";
import {
  asProj, createProject, deleteProjects, loadProjects, patchProject, readProject, useProjects,
} from "./projects";

const List = lazyView(() => import("../../projects").then((m) => m.ProjectsPage));
const Detail = lazyView(() => import("../../projects").then((m) => m.ProjectPage));
type Props = { c: SpaceCtx; close: () => void };
const oops = (c: SpaceCtx) => (e: unknown) => { console.warn("[code-space] dự án:", e); c.say((e as Error).message); };
const refOf = (raw: string | null) => {
  try { return asProj((JSON.parse(raw ?? "null") as { project?: unknown } | null)?.project)?.id; }
  catch (e) { console.warn("[code-space] phiên lưu trên máy hỏng", e); return undefined; }
};

export function ProjectsPlace({ id, ...p }: Props & { id?: number }) {
  const { c } = p, { list, failed } = useProjects();
  const [form, setForm] = useState<"new" | Project | null>(null), [del, setDel] = useState<Project[] | null>(null);
  useEffect(() => { void loadProjects(); }, []);
  const find = (x: number) => list?.find((y) => y.id === x) ?? null;
  const drop = async (gone: Project[]) => {
    const ids = gone.map((x) => x.id);
    try {
      await deleteProjects(ids);
      if (c.project && ids.includes(c.project.id)) c.setProject(null);
      if (id && ids.includes(id)) openPlace("projects");
      c.say(gone.length > 1 ? tf("Đã xóa {n} dự án", { n: gone.length }) : tr("Đã xóa dự án"));
    } catch (e) { oops(c)(e); }
  };
  return <>
    {id ? <One key={id} {...p} id={id} edit={setForm} del={(x) => setDel([x])} />
      : list ? <List projects={list} chats={[]} onNew={() => setForm("new")} onOpen={(x) => openPlace("projects", x)}
        patch={(x, f) => void patchProject(x, f).catch(oops(c))} onEdit={(x) => setForm(find(x))}
        onDelete={(x) => { const y = find(x); if (y) setDel([y]); }}
        onDeleteMany={(ids) => void drop(list.filter((x) => ids.includes(x.id)))} say={c.say} />
        : failed ? <Failed say={tr("Chưa tải được danh sách dự án.")}
          again={() => void loadProjects()} /> : <ViewLoading />}
    {form === "new" && <ProjectModal onClose={() => setForm(null)} onCreate={(n, d) => {
      setForm(null);
      void createProject(n, d).then((r) => openPlace("projects", r.id), oops(c));
    }} />}
    {form && form !== "new" && <ProjectModal init={{ name: form.name, desc: form.desc }} title="Chỉnh sửa dự án"
      ok="Lưu"
      onClose={() => setForm(null)} onCreate={(name, desc) => {
        const x = form.id;
        setForm(null);
        void patchProject(x, { name, desc }).then(() => {
          if (c.project?.id === x) c.setProject({ id: x, name }); }, oops(c));
      }} />}
    {del && <Confirm title={del.length > 1 ? tf("Xóa {n} dự án?", { n: del.length }) : tr("Xóa dự án?")} ok={tr("Xóa")}
      text={tr("Hướng dẫn, tệp và bộ nhớ của dự án sẽ bị xóa. Đoạn chat và phiên bên trong vẫn được giữ lại.")}
      onCancel={() => setDel(null)} onOk={() => { const g = del; setDel(null); void drop(g); }} />}
  </>;
}

function Failed({ say, again }: { say: string; again: () => void }) {
  return <div className="cs-place-err" role="alert"><p>{say}</p>
    <button type="button" className="btn" onClick={again}>{tr("Thử lại")}</button></div>;
}

function One({ c, close, id, edit, del }: Props & {
  id: number; edit: (p: Project) => void; del: (p: Project) => void }) {
  const [p, setP] = useState<Project | null | undefined>(), [bad, setBad] = useState(false);
  const [chats, again] = useSessions(id), upd = useProjects((s) => s.list?.find((x) => x.id === id)?.upd);
  const read = useCallback(() => {
    setBad(false);
    readProject(id).then(setP, (e: unknown) => { console.warn("[code-space] đọc dự án:", e); setBad(true); });
  }, [id]);
  // Sửa tên ở hộp thoại hay ở danh sách: bản đầy đủ đang xem đọc lại.
  const seen = useRef<number | undefined>(undefined);
  useEffect(() => { if (upd !== seen.current || upd === undefined) { seen.current = upd; read(); } }, [upd, read]);
  if (bad) return <Failed say={tr("Chưa tải được dự án.")} again={read} />;
  if (p === undefined) return <ViewLoading />;
  if (p === null) return <Failed say={tr("Dự án này đã bị xóa.")} again={() => openPlace("projects")} />;
  const patch = (_: number, f: Partial<Project>) => {
    // Hiện ngay bản vừa sửa: hai lần thêm tệp liền nhau phải cộng vào nhau, không lần sau đè lần trước.
    setP({ ...p, ...f });
    void patchProject(id, f).then((x) => { seen.current = x.upd; setP(x); }, (e: unknown) => { oops(c)(e); read(); });
  };
  const ref = { id, name: p.name }, mine = c.project?.id === id;
  return <Detail proj={p} chats={chats} patch={patch} say={c.say} onBack={() => openPlace("projects")}
    onOpenChat={(x) => { close(); c.go(x); }} onEdit={() => edit(p)} onDelete={() => del(p)}
    onChats={(ids, what) => {
      if (what === "delete") { c.remove(...ids); return; }
      void Promise.all(ids.map((x) => (x === c.sid ? c.setProject(null) : leave(x)))).catch(oops(c)).then(again);
    }}
    composer={<div className="cs-proj-go">
      <button type="button" className="btn dark" data-testid="cs-proj-new" onClick={() => {
        close();
        if (c.sid === null) c.setProject(ref); else { startInProject(ref); c.go(null); }
      }}><I.Plus size={15} />{tr("Phiên mới trong dự án")}</button>
      {c.sid !== null && <button type="button" className="btn" data-testid="cs-proj-use" disabled={mine}
        onClick={() => { c.setProject(ref); close(); c.say(tf("Phiên này dùng dự án {name}", { name: p.name })); }}>
        {mine ? tr("Phiên đang mở thuộc dự án này") : tr("Dùng cho phiên đang mở")}</button>}
    </div>} />;
}

/** Đưa một phiên không mở ở đây ra khỏi dự án: bản trong trình duyệt và bản trên máy chủ. */
async function leave(id: number) {
  const raw = ls.get("codeS:" + id);
  if (raw) ls.set("codeS:" + id, JSON.stringify({ ...JSON.parse(raw) as object, project: null }));
  const far = await getServerSession(id);
  if (!far?.data) return;
  setSessionBase(id, far.updated);
  pushSession(id, far.title, { ...far.data, project: null });
  if (!await flushSession(id)) throw new Error(tr("Chưa lưu được thay đổi. Hãy thử lại."));
}
/** Phiên Levitate thuộc dự án: máy chủ biết phiên đã đồng bộ, trình duyệt biết phiên chỉ có ở máy này. */
function useSessions(project: number): [Chat[], () => void] {
  const [list] = usePref<CodeItem[]>("codeList", []), [far, setFar] = useState<number[]>([]);
  const [n, setN] = useState(0);
  useEffect(() => {
    let dead = false;
    fetch(`/api/code/sessions?project=${project}`, { cache: "no-store" }).then((r) => json<{ ids: number[] }>(r))
      .then((j) => { if (!dead) setFar(j.ids); }, (e: unknown) => console.warn("[code-space] phiên của dự án:", e));
    return () => { dead = true; };
  }, [project, n]);
  const mine = (x: CodeItem) => {
    const raw = ls.get("codeS:" + x.id);
    return raw ? refOf(raw) === project : far.includes(x.id);
  };
  return [list.filter(mine).map((x) => ({ id: x.id, title: x.title, project, upd: x.upd ?? x.id, msgs: [] })),
    () => setN((x) => x + 1)];
}
