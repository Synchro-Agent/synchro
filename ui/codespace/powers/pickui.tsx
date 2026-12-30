"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Chọn connector, kỹ năng, ghi chú Brain, dự án cho tin đang soạn: trang con của nút + (tìm được, chọn nhiều), và các
// chip của thứ đã chọn trong ô soạn, trong bong bóng tin đã gửi.
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import * as I from "../../icons";
import { ConnLogo } from "../../connlogo";
import { tf, tr, trc } from "../../i18n";
import {
  type ConnRow, loadConns, loadSkills, signIn, type SkillRow, useCatalog, useCatalogWatch, useLibs, useNotes,
} from "./catalog";
import { matchRows, type Pick, samePick } from "./picks";
import { openPlace, type PlaceKey } from "./placestore";
import { loadProjects, type ProjRef, useProjects } from "./projects";

export type SubKind = "conn" | "skill" | "note" | "project";
export const SUBS: { k: SubKind; icon: ReactNode; label: () => string; place: PlaceKey; manage: () => string }[] = [
  { k: "conn", icon: <I.Connectors size={15} />, label: () => "Connector", place: "connectors",
    manage: () => tr("Quản lý connector") },
  { k: "skill", icon: <I.Plugins size={15} />, label: () => trc("Skill", "tên mục"), place: "skills",
    manage: () => tr("Mở Kho kỹ năng") },
  { k: "note", icon: <I.Brain size={15} />, label: () => trc("Ghi chú Brain", "Levitate"), place: "brain",
    manage: () => trc("Mở Brain", "Levitate") },
  { k: "project", icon: <I.Layers size={15} />, label: () => tr("Dự án"), place: "projects",
    manage: () => tr("Mở trang dự án") },
];
export const pickIcon = (k: Pick["k"] | "project", size = 14) => (k === "conn" ? <I.Connectors size={size} />
  : k === "skill" ? <I.Plugins size={size} /> : k === "note" ? <I.Brain size={size} /> : <I.Layers size={size} />);

/** Chip của thứ đã chọn. onRemove: đang soạn, bỏ được; không có thì là tin đã gửi. */
export function PickChips({ picks, onRemove }: { picks: Pick[]; onRemove?: (p: Pick) => void }) {
  if (!picks.length) return null;
  return (
    <div className="cs-attach cs-picks" data-testid={onRemove ? "cs-picks" : "cs-picks-sent"}>
      {picks.map((p) => (
        <span key={p.k + p.id} className="cs-att cs-pick" data-k={p.k} title={p.label}>
          {pickIcon(p.k)}<span className="cs-att-n" data-notr>{p.label}</span>
          {onRemove && <button type="button" className="cs-att-x" aria-label={tf("Bỏ {name}", { name: p.label })}
            onClick={() => onRemove(p)}><I.X size={13} /></button>}
        </span>
      ))}
    </div>
  );
}

function PickRow({ icon, label, desc, on, off, act, onPick }: {
  icon: ReactNode; label: string; desc?: string; on: boolean; off?: boolean; act?: ReactNode; onPick: () => void;
}) {
  return (
    <div className="cs-pk-row">
      <button type="button" role="menuitemcheckbox" aria-checked={on} disabled={off} title={desc}
        className="agy-overlay-item cs-mi cs-pk" data-testid="cs-pick-row" onClick={onPick}>
        <span className="cs-pk-i">{icon}</span>
        <span className="cs-pk-t"><b data-notr>{label}</b>
          {desc && <span className="cs-muted" data-notr>{desc}</span>}</span>
        {on && <I.Check size={14} />}</button>
      {act}
    </div>
  );
}
const Note = ({ children }: { children: ReactNode }) => <div className="cs-menu-note" role="status">{children}</div>;
const Failed = ({ again }: { again: () => void }) => <div className="cs-menu-note cs-pk-bad" role="alert">
  <span>{tr("Chưa tải được danh sách.")}</span>
  <button type="button" className="cs-chip" onClick={again}>{tr("Thử lại")}</button></div>;

type SubProps = { q: string; picks: Pick[]; onPick: (p: Pick) => void; say: (m: string) => void;
  leave: (k: PlaceKey) => void };
function Conns({ q, picks, onPick, say, leave }: SubProps) {
  const { conns, bad } = useCatalog();
  const [busy, setBusy] = useState("");
  useEffect(() => { void loadConns(); }, []);
  if (bad.conns && !conns) return <Failed again={() => void loadConns(true)} />;
  if (!conns) return <Note>{tr("Đang tải…")}</Note>;
  const rows = matchRows(conns.filter((c) => c.state !== "off"), q, 60);
  if (!rows.length) return <Note>{conns.length
      ? tr("Không có connector nào khớp.") : tr("Chưa kết nối ứng dụng nào.")}</Note>;
  const login = async (c: ConnRow) => {
    setBusy(c.id);
    await signIn(c, say, () => leave("connectors"));
    setBusy("");
  };
  return rows.map((c) => {
    const p: Pick = { k: "conn", id: c.id, label: c.label };
    return <PickRow key={c.id} label={c.label} on={picks.some((x) => samePick(x, p))} off={c.state !== "ok"}
      icon={<ConnLogo logo={c.logo} color={c.color} icon={c.icon} site={c.site} name={c.label} size={18} />}
      desc={c.state === "block" ? tr("Quản trị viên chưa cho phép")
        : c.state === "login" ? c.desc || tr("Mất kết nối") : undefined}
      onPick={() => onPick(p)}
      act={c.state === "login" &&
        <button type="button" className="cs-chip" data-testid="cs-pick-login" disabled={busy === c.id}
          onClick={(e) => {
            // Nút tắt đi trong lúc chờ thì mất tiêu điểm, chữ gõ tiếp rơi vào ô soạn: đưa về ô tìm trước.
            e.currentTarget.closest(".cs-pk-menu")?.querySelector("input")?.focus();
            void login(c);
          }}>{tr("Đăng nhập lại")}</button>} />;
  });
}
function Skills({ q, picks, onPick }: SubProps) {
  const { skills, bad } = useCatalog();
  const more = useLibs(true, q);
  useEffect(() => { void loadSkills(); }, []);
  if (bad.skills && !skills) return <Failed again={() => void loadSkills(true)} />;
  if (!skills) return <Note>{tr("Đang tải…")}</Note>;
  const mine = matchRows(skills, q, 60), seen = new Set(mine.map((s) => s.id));
  const rows: SkillRow[] = [...mine, ...(q.trim().length > 1 ? more.rows ?? [] : []).filter((s) => !seen.has(s.id))];
  if (!rows.length) return <Note>{q.trim() ? tr("Không có skill nào khớp.") : tr("Chưa bật skill nào.")}</Note>;
  return rows.map((s) => {
    const p: Pick = { k: "skill", id: s.id, label: s.label };
    return <PickRow key={s.id} label={s.label} desc={s.desc} on={picks.some((x) => samePick(x, p))}
      icon={s.lib ? <I.Package size={15} /> : <I.Plugins size={15} />} onPick={() => onPick(p)} />;
  });
}
function Notes({ q, picks, onPick }: SubProps) {
  const { rows, bad, again } = useNotes(true, q);
  if (bad) return <Failed again={again} />;
  if (!rows) return <Note>{tr("Đang tải…")}</Note>;
  if (!rows.length) return <Note>{q.trim() ? tr("Không có ghi chú nào khớp.")
      : tr("Brain chưa có ghi chú nào.")}</Note>;
  return rows.map((n) => {
    const p: Pick = { k: "note", id: n.id, label: n.label };
    return <PickRow key={n.id} label={n.label} desc={n.desc} on={picks.some((x) => samePick(x, p))}
      icon={<I.FileText size={15} />} onPick={() => onPick(p)} />;
  });
}
/** Dự án thuộc cả phiên, không phải một tin: chọn thì thay, bấm lại dự án đang dùng thì bỏ. */
export function ProjectRows({ q, cur, onPick }: {
  q: string; cur: ProjRef | null; onPick: (p: ProjRef | null) => void }) {
  const { list, failed } = useProjects();
  useEffect(() => { void loadProjects(); }, []);
  if (failed && !list) return <Failed again={() => void loadProjects()} />;
  if (!list) return <Note>{tr("Đang tải…")}</Note>;
  const rows = matchRows(list.filter((p) => !p.archived).map((p) => ({ ...p, label: p.name })), q, 60);
  if (!rows.length) return <Note>{list.length ? tr("Không có dự án nào khớp.") : tr("Chưa có dự án nào.")}</Note>;
  return rows.map((p) => <PickRow key={p.id} label={p.name} desc={p.desc || undefined} on={cur?.id === p.id}
    icon={<I.Layers size={15} />} onPick={() => onPick(cur?.id === p.id ? null : { id: p.id, name: p.name })} />);
}

export type SubState = { picks: Pick[]; onPick: (p: Pick) => void; project: ProjRef | null;
  setProject: (p: ProjRef | null) => void; say: (m: string) => void };
/** Một trang con của nút +: tên và nút quay lại, ô tìm, danh sách, lối sang trang quản lý. */
export function PlusSub({ kind, picks, onPick, project, setProject, say, back, close }: SubState & {
  kind: SubKind; back: () => void; close: () => void;
}) {
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useCatalogWatch();
  const d = SUBS.find((x) => x.k === kind)!;
  const leave = (k: PlaceKey) => { close(); openPlace(k); };
  const key = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    const all = [...box.current!.querySelectorAll<HTMLElement>('input,[role="menuitemcheckbox"]:not(:disabled)')];
    const i = all.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
  };
  const sub = { q, picks, onPick, say, leave };
  return (
    <div ref={box} data-testid="context-menu-submenu-popup" data-kind={kind} role="menu" aria-label={d.label()}
      className="cs-menu cs-pk-menu" onKeyDown={key}>
      <div className="cs-pk-h">
        <button type="button" className="cs-icon" aria-label={tr("Quay lại")} title={tr("Quay lại")} onClick={back}>
          <I.ChevronL size={14} /></button>
        <input className="agy-field cs-ta" autoFocus={matchMedia("(pointer: fine)").matches} value={q}
          aria-label={tf("Tìm trong {name}", { name: d.label() })}
          placeholder={tf("Tìm trong {name}", { name: d.label() })}
          onChange={(e) => setQ(e.target.value)} /></div>
      <div className="cs-pk-list">
        {kind === "conn" ? <Conns {...sub} /> : kind === "skill" ? <Skills {...sub} />
          : kind === "note" ? <Notes {...sub} />
          : <ProjectRows q={q} cur={project} onPick={(p) => { setProject(p); close(); }} />}
      </div>
      <button type="button" role="menuitem" className="agy-overlay-item cs-mi cs-pk-all" data-testid="cs-pick-manage"
        onClick={() => leave(d.place)}>
          <span className="cs-mi-l">{d.icon}{d.manage()}</span><I.ChevronR size={13} /></button>
    </div>
  );
}
