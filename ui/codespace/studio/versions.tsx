"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Các bản của trang: mỗi lượt của Levitate và mỗi lần bạn chỉnh tay là một mục, mở ra xem trước và sau cạnh nhau hay
// kéo vạch chia. Chỉ để xem: không có nút quay lại bản cũ.
import { useEffect, useRef, useState } from "react";
import * as I from "../../icons";
import { getLang, tf, tr, trc } from "../../i18n";
import { Spinner } from "../../spinner";
import { MenuItem, MenuList } from "../desk/menu";
import type { SpaceCtx } from "../frame/spacectx";
import { type At, pathUrl, siteApi } from "./api";
import { Drop, type Target } from "./bar";
import { Device } from "./device";
import { Stage } from "../../previewstage";

/** id: mã lượt, hay mã lần chỉnh. */
export type Version = { k: "node" | "edit"; id: string; name: string; when: string; shots: boolean };

const when = (ms: number) => {
  const d = new Date(ms), l = getLang() === "en" ? "en-GB" : "vi-VN",
    day = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(l, { hour: "2-digit", minute: "2-digit",
    ...(day ? {} : { day: "numeric", month: "numeric" }) });
};
async function load(c: SpaceCtx, sid: number, target: Target): Promise<Version[]> {
  const [turns, kept] = await Promise.all([siteApi.turns(sid), siteApi.edits(sid)]);
  const said = new Map(c.turns().map((t) => [t.id, t.text])), shots = new Set(kept.shots);
  const all = turns.map((id): Version => ({ k: "node", id: String(id), when: when(id), shots: shots.has(String(id)),
    name: said.get(id)?.split("\n")[0].slice(0, 80) || tr("Một lượt của Levitate") }));
  // Lượt đang chạy chưa có bản sau.
  const run = c.busy ? String(c.turns().at(-1)?.id) : "";
  return [...all.filter((v) => v.id !== run), ...kept.edits.map((e): Version => ({ k: "edit", id: e.id,
    when: when(Number(e.id)), shots: shots.has(e.id), name: tf("Bạn chỉnh {n} chỗ", { n: e.n }) }))]
    .filter((v) => target.k === "file" || v.shots).sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 30);
}

function List({ c, sid, target, cur, pick, close }: { c: SpaceCtx; sid: number; target: Target; cur: Version | null;
  pick: (v: Version | null) => void; close: () => void; }) {
  const [list, setList] = useState<Version[] | string | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(c, sid, target).then(setList, (e: Error) => setList(e.message)); }, []);
  if (!list) return <div className="cs-st-none"><Spinner size={14} /></div>;
  if (typeof list === "string") return <div className="cs-st-none">{list}</div>;
  return <>
    <MenuItem icon={<I.Eye size={14} />} label={tr("Bản hiện tại")} checked={!cur}
      onPick={() => { close(); pick(null); }} />
    {!!list.length && <div className="cs-st-sec">{tr("Xem trước và sau")}</div>}
    {list.map((v) => <MenuItem key={v.id} icon={v.k === "node" ? <I.Sparkle size={14} /> : <I.Pencil size={14} />}
      label={v.name} desc={v.when} checked={cur?.id === v.id} testid="cs-st-ver"
      onPick={() => { close(); pick(v); }} />)}
    {!list.length && <div className="cs-st-none">{tr("Mỗi lượt và mỗi lần chỉnh sẽ có một mục ở đây.")}</div>}
  </>;
}
export function Versions(p: { c: SpaceCtx; sid: number; target: Target; cur: Version | null;
  pick: (v: Version | null) => void }) {
  return (
    <Drop cls="cs-icon" testid="cs-st-vers" title={trc("Các bản", "codeSpace")} face={<I.History size={15} />} right>
      {(close, btn) => <MenuList close={close} from={btn} testid="cs-st-vers-menu">
        <List {...p} close={close} /></MenuList>}
    </Drop>
  );
}

/** Trang của một bên. Hai bên cuộn cùng nhau. */
function useSide(on: boolean, sid: number, at: At, path: string, dark: boolean, moved: (x: number, y: number) => void) {
  const box = useRef<HTMLDivElement>(null), stage = useRef<Stage | null>(null), [none, setNone] = useState(false);
  const say = useRef(moved);
  say.current = moved;
  const key = JSON.stringify(at);
  useEffect(() => {
    if (!on || !box.current) return;
    const s = stage.current = new Stage(box.current, { ready: () => undefined,
      msg: (m) => { if (m.t === "at") say.current(m.x, m.y); } }, tr("Xem trước"));
    s.dark(dark);
    let off = false;
    siteApi.base(sid, at).then(async (b) => {
      const url = pathUrl(b, path), r = await fetch(url, { method: "HEAD" });
      if (off) return;
      setNone(r.status === 404);
      if (r.status !== 404) s.open(url, false);
    }).catch((e: unknown) => { if (!off) { setNone(true); console.warn("[studio] bản cũ", e); } });
    return () => { off = true; s.destroy(); stage.current = null; };
  }, [on, sid, key, path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => stage.current?.dark(dark), [dark]);
  return { box, stage, none };
}

export function Compare({ sid, v, target, size, dark, close }: {
  sid: number; v: Version; target: Target; size: number; dark: boolean; close: () => void;
}) {
  const [split, setSplit] = useState(true), [x, setX] = useState(50);
  const file = target.k === "file" && !(target.k === "file" && !target.path) ? target.path : "";
  const at = (side: "before" | "after"): At => (v.k === "node" ? { node: Number(v.id), side } : { edit: v.id, side });
  // Cuộn một bên thì bên kia theo; bỏ tin dội lại của chính lần cuộn đó.
  const lead = useRef({ who: "", t: 0 });
  const link = (who: "a" | "b", other: () => Stage | null | undefined) => (sx: number, sy: number) => {
    const now = performance.now();
    if (lead.current.who && lead.current.who !== who && now - lead.current.t < 400) return;
    lead.current = { who, t: now };
    other()?.scrollTo(sx, sy);
  };
  const a = useSide(!!file, sid, at("before"), file, dark, link("a", () => b.stage.current));
  const b = useSide(!!file, sid, at("after"), file, dark, link("b", () => a.stage.current));
  const [pics, setPics] = useState<{ before: string; after: string } | null>(null);
  useEffect(() => {
    if (file) return;
    siteApi.shots(sid, v.id).then(setPics, (e: unknown) => console.warn("[studio] ảnh của bản cũ", e));
  }, [file, sid, v.id]);
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.parentElement!;
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = box.getBoundingClientRect();
      setX(Math.max(2, Math.min(98, ((ev.clientX - r.left) / r.width) * 100)));
    };
    const el = e.currentTarget;
    el.addEventListener("pointermove", move);
    el.addEventListener("lostpointercapture", () => el.removeEventListener("pointermove", move), { once: true });
  };
  const side = (k: "before" | "after", s: typeof a) => (
    <div className="cs-st-half" data-side={k} style={split && k === "before" ? { clipPath: `inset(0 ${100 - x}% 0 0)` }
      : undefined}>
      {file ? <div ref={s.box} className="cs-st-box" /> : pics?.[k]
        && <img src={`data:image/jpeg;base64,${pics[k]}`} alt={k === "before" ? trc("Trước", "codeSpace")
          : trc("Sau", "codeSpace")} />}
      {(file ? s.none : pics && !pics[k]) && <p className="cs-st-gone">{tr("Lúc đó chưa có trang này")}</p>}
      <span className="cs-st-tag">{k === "before" ? trc("Trước", "codeSpace") : trc("Sau", "codeSpace")}</span>
    </div>
  );
  return (
    <div className="cs-st-cmp" data-testid="cs-st-compare" data-split={split || undefined}>
      <div className="cs-st-cmp-h">
        <span className="cs-ell" data-notr title={v.name}>{v.name}</span><em>{v.when}</em>
        <div className="cs-st-seg" role="group" aria-label={trc("Cách so", "codeSpace")}>
          <button type="button" aria-pressed={split} onClick={() => setSplit(true)}>
            {trc("Vạch chia", "codeSpace")}</button>
          <button type="button" aria-pressed={!split} data-testid="cs-st-side" onClick={() => setSplit(false)}>
            {trc("Cạnh nhau", "codeSpace")}</button>
        </div>
        <button type="button" className="cs-icon" data-testid="cs-st-compare-x" aria-label={tr("Về bản hiện tại")}
          title={tr("Về bản hiện tại")} onClick={close}><I.X size={14} /></button>
      </div>
      <Device size={split ? size : 0}>
        {side("after", b)}{side("before", a)}
        {split && <div className="cs-st-bar-x" role="slider" tabIndex={0} aria-label={trc("Vạch chia", "codeSpace")}
          aria-valuenow={Math.round(x)} aria-valuemin={0} aria-valuemax={100} style={{ left: `${x}%` }}
            onPointerDown={drag}
          onKeyDown={(e) => {
            const d = e.key === "ArrowLeft" ? -5 : e.key === "ArrowRight" ? 5 : 0;
            if (d) { e.preventDefault(); setX((n) => Math.max(2, Math.min(98, n + d))); }
          }}><i /></div>}
      </Device>
    </div>
  );
}
