"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phần thêm của hai bảng gõ nhanh. Sau @: tệp trong workspace, connector, ghi chú Brain, dự án. Sau /: kỹ năng và thư
// viện kỹ năng.
import { useEffect, useMemo, useState } from "react";
import type { Feature } from "../../../shared/catalog";
import { trc } from "../../i18n";
import { wsOp } from "../../wsclient";
import type { MentionItem, SlashItem } from "../compose";
import { loadConns, loadSkills, useCatalog, useCatalogWatch, useLibs, useNotes } from "./catalog";
import { matchRows } from "./picks";
import { loadProjects, useProjects } from "./projects";

type Can = (f: Feature) => boolean;
/** Tệp trong workspace đám mây của phiên khớp chữ đang gõ. */
function useWsFiles(sid: number | null, q: string) {
  const [files, setFiles] = useState<string[]>([]);
  useEffect(() => {
    setFiles([]);
    if (sid === null || !q) return;
    let dead = false;
    const t = setTimeout(() => {
      wsOp<{ files: string[] }>("find", sid, { q }).then((r) => { if (!dead) setFiles(r.files.slice(0, 6)); },
        (e: unknown) => console.warn("[code-space] tìm tệp cho @:", e));
    }, 200);
    return () => { dead = true; clearTimeout(t); };
  }, [sid, q]);
  return files;
}
/** q: chữ sau @, null khi bảng đang đóng. sid: phiên có workspace đám mây, null thì không tìm tệp ở đó. */
export function useMentionPicks(q: string | null, sid: number | null, can: Can, have: MentionItem[]): MentionItem[] {
  const on = q !== null, text = q ?? "";
  const files = useWsFiles(on ? sid : null, text);
  const { conns } = useCatalog(), { list } = useProjects();
  const notes = useNotes(on, text).rows;
  useCatalogWatch();
  const conn = can("connectors"), proj = can("projects");
  useEffect(() => {
    if (!on) return;
    if (conn) void loadConns();
    if (proj) void loadProjects();
  }, [on, conn, proj]);
  return useMemo(() => {
    if (!on) return have;
    const known = new Set(have.map((x) => x.label));
    const more: MentionItem[] = files.filter((f) => !known.has(f)).map((f) => ({ g: "File", label: f, ins: f }));
    const cx = conn ? matchRows((conns ?? []).filter((c) => c.state === "ok" || c.state === "login"), text, 5)
      .map((c): MentionItem => ({ g: "Connector", label: c.label, ins: "", login: c.state === "login" ? c : undefined,
        pick: { k: "conn", id: c.id, label: c.label } })) : [];
    const br = (notes ?? []).slice(0, 5).map((n): MentionItem => ({ g: "Brain", label: n.label, ins: "",
      pick: { k: "note", id: n.id, label: n.label } }));
    const pj = proj ? matchRows((list ?? []).filter((p) => !p.archived)
      .map((p) => ({ id: p.id, label: p.name })), text, 5)
      .map((p): MentionItem => ({ g: "Dự án", label: p.label, ins: "", project: { id: p.id, name: p.label } })) : [];
    const docs = have.filter((x) => x.g === "Docs");
    return [...have.filter((x) => x.g === "File"), ...more, ...have.filter((x) => x.g !== "File" && x.g !== "Docs"),
      ...cx, ...br, ...pj, ...docs];
  }, [on, text, have, files, conns, notes, list, conn, proj]);
}

const WORD = /^\/([\p{L}\p{M}\p{N}._-]*)$/u;
/** Kỹ năng và thư viện kỹ năng khớp chữ sau /; chỉ khớp theo tên, để Enter không chọn nhầm vì một chữ trong mô tả. */
export function useSlashSkills(text: string, can: Can): SlashItem[] {
  const m = WORD.exec(text), q = m?.[1] ?? "", on = !!m && can("skills");
  const { skills } = useCatalog(), libs = useLibs(on, q);
  useEffect(() => { if (on) void loadSkills(); }, [on]);
  return useMemo(() => {
    if (!on) return [];
    const mine = matchRows(skills ?? [], q, 30, true), seen = new Set(mine.map((s) => s.id));
    const more = q.length > 1 ? (libs.rows ?? []).filter((s) => !seen.has(s.id)).slice(0, 10) : [];
    const all = [...mine.filter((s) => !s.lib), ...mine.filter((s) => s.lib), ...more];
    return all.map((s) => ({ cmd: s.label, desc: s.desc || trc("Skill", "tên mục"),
      pick: { k: "skill", id: s.id, label: s.label },
      lib: s.lib }));
  }, [on, q, skills, libs.rows]);
}
