"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Chỗ gắn của khung Xem trước trong trang: nhận lời xin mở, đặt lệnh vào ⌘K, và sau mỗi lượt thì xem phiên có máy chủ
// thử nào vừa chạy để mời mở.
import { useEffect, useRef } from "react";
import { tf, tr } from "../../i18n";
import { filesOf } from "../frame/fold";
import { addCommands } from "../frame/commands";
import type { SpaceCtx } from "../frame/spacectx";
import { useCodeUi } from "../../wsclient";
import type { CNode } from "../session";
import { siteApi } from "./api";
import { isUi, openPreview, portUrl, seeOf, setPorts, useStudio } from "./open";

export function StudioHost({ c }: { c: SpaceCtx }) {
  const ask = useStudio((s) => s.ask), ctx = useRef(c);
  ctx.current = c;
  useEffect(() => {
    if (!ask) return;
    useStudio.setState({ ask: null });
    ctx.current.openPane("preview", ask.path || ask.url ? { ...ask, n: Date.now() } : undefined);
  }, [ask]);
  const keep = useStudio((s) => s.keep);
  useEffect(() => {
    const { sid, say } = ctx.current;
    if (!keep) return;
    useStudio.setState({ keep: null });
    if (!sid) return;
    void import("../powers/saveartifact").then((m) => m.saveAsArtifact({ sid, ...keep })).then((r) => {
      say(r.missing.length ? tf("Đã lưu “{t}” vào Artifacts, thiếu tệp: {l}", { t: r.title, l: r.missing.join(", ") })
        : tf("Đã lưu “{t}” vào Artifacts", { t: r.title }));
    }).catch((e: unknown) => { console.warn("[studio] lưu thành artifact", e); say((e as Error).message); });
  }, [keep]);
  const st = useCodeUi((s) => s.status), cloud = !!st?.available && !c.folder;
  useEffect(() => (c.sid && (cloud || c.folder) ? addCommands("studio", () => [{ t: tr("Mở xem trước"),
    d: tr("Xem trang, slide, ảnh của phiên và chỉnh ngay trên đó"), f: () => openPreview() }]) : undefined),
  [c.sid, c.folder, cloud]);
  // Lượt vừa xong và máy đang chạy: có máy chủ nào trả về trang web thì ghi lại (không bật máy chỉ để hỏi).
  const was = useRef(false);
  useEffect(() => {
    const ended = was.current && !c.busy;
    was.current = c.busy;
    const sid = c.sid;
    if (!ended || !sid || !cloud || !st?.running) return;
    siteApi.ports(sid).then((l) => setPorts(sid, l), (e: unknown) => console.warn("[studio] máy chủ thử", e));
  }, [c.busy, c.sid, cloud, st?.running]);
  return null;
}

/** Nút "Mở xem trước" ở cuối dòng tóm tắt của lượt đã xong, khi lượt đó đổi thứ nhìn thấy được. */
export function TurnPreview({ n, sid }: { n: CNode; sid: number | null }) {
  const ports = useStudio((s) => (sid ? s.ports[sid] : undefined));
  const paths = filesOf(n.steps ?? []).map((f) => f.path), see = seeOf(paths);
  if (!sid || !n.done || !(see || (ports?.length && paths.some(isUi)))) return null;
  return (
    <button type="button" className="cs-fold-a" data-testid="cs-turn-preview" onClick={() => openPreview(
      ports?.length && !paths.some((p) => /\.html?$/i.test(p)) ? { url: portUrl(ports[0]) } : { path: see })}>
      {tr("Xem trước")}</button>
  );
}
