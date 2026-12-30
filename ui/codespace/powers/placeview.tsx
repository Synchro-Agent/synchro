"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Một mục của Synchro (Connectors, Kỹ năng, Brain, Dự án, Artifacts) trong khung của Levitate. Ruột là chính thành phần
// của Synchro, cùng dữ liệu với trang chat; khung lo đầu trang, lối ra, và những gì các thành phần đó gọi tới app.
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { installA11y } from "../../a11y";
import * as I from "../../icons";
import type { AuthUser } from "../../auth";
import { useCaps } from "../../capsclient";
import { tf, tr } from "../../i18n";
import { lazyView } from "../../lazy";
import { AppCtx, type AppApi } from "../../store";
import { Confirm } from "../../modals";
import { Boundary } from "../../ui";
import { useCodeUi } from "../../wsclient";
import type { SpaceCtx } from "../frame/spacectx";
import { canSee, openPreview } from "../studio/open";
import { openPlace, setPlace, type Place, type PlaceKey } from "./placestore";
import { ProjectsPlace } from "./projectsplace";
import { copyArtifact, readArtifact } from "./saveartifact";

const Customize = lazyView(() => import("../../pluginsui").then((m) => m.CustomizePage));
const Connectors = lazyView(() => import("../../connectorsui").then((m) => m.ConnectorsPanel));
const Brain = lazyView(() => import("../../brainui").then((m) => m.BrainWorkspace));
const Gallery = lazyView(() => import("../../artifactui").then((m) => m.ArtifactsGallery));

const TITLE: Record<PlaceKey, () => string> = {
  connectors: () => tr("Skill và công cụ"), skills: () => tr("Skill và công cụ"), brain: () => "Brain",
  projects: () => tr("Dự án"), artifacts: () => "Artifacts",
};
// Lớp nổi của các thành phần Synchro: đang mở thì Esc là của nó.
const ABOVE = ".overlay,.art-modal,.menu:not(.out),[role=dialog],[role=menu],[role=listbox]";
const TYPING = "input,textarea,select,[contenteditable=true]";

type Ask = { title: string; text: string; ok: string; fn: () => void; safe?: boolean };

export function PlaceView({ c, at, lead }: { c: SpaceCtx; at: Place; lead?: ReactNode }) {
  const [me, setMe] = useState<AuthUser | null>(c.me);
  const [ask, setAsk] = useState<Ask | null>(null);
  const box = useRef<HTMLElement>(null), ctx = useRef(c);
  useEffect(() => { ctx.current = c; });
  const close = useCallback(() => setPlace(null), []);
  // Vùng hội thoại bên dưới vẫn sống nhưng không nhận phím và không đọc lên; các lớp nổi (gắn vào body) lấy màu của
  // Levitate qua cùng dấu này.
  useEffect(() => {
    document.body.dataset.csPlace = at.k;
    return () => { delete document.body.dataset.csPlace; };
  }, [at.k]);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, [at.k, at.id]);
  // Menu và hộp thoại của Synchro cần bộ bàn phím của trang chat: Esc, mũi tên, giữ tiêu điểm trong hộp.
  useEffect(() => installA11y(), []);
  useEffect(() => {
    let busy = false;
    // Xem trước khi ai khác xử lý phím: menu hay hộp đang mở sẽ tự đóng, và ô đang gõ tự dùng Esc của nó.
    const before = (e: KeyboardEvent) => {
      if (e.key === "Escape") busy = !!document.querySelector(ABOVE) || !!(e.target as Element).closest?.(TYPING);
    };
    const after = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      // Hộp thoại của các trang này đóng khi bấm ra nền; Esc bấm hộ vào hộp trên cùng, như ở trang chat.
      const z = (o: Element) => Number(getComputedStyle(o).zIndex) || 0;
      const top = [...document.querySelectorAll(".overlay")].filter((o) => !o.closest(".closing"))
        .reduce<Element | null>((a, o) => (a && z(a) > z(o) ? a : o), null);
      if (top) top.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      else if (!busy) close();
    };
    window.addEventListener("keydown", before, true);
    window.addEventListener("keydown", after);
    return () => { window.removeEventListener("keydown", before, true); window.removeEventListener("keydown", after); };
  }, [close]);
  const app = useMemo<AppApi>(() => ({
    say: (m) => ctx.current.say(m), me, setMe, close, goCode: close,
    // Tài khoản, gói và nhà cung cấp chỉnh ở Cài đặt của trang chat.
    openSettings: (tab) => location.assign(`/#s=${encodeURIComponent(tab ?? "General")}`),
    upgrade: () => location.assign("/#s=Billing"), exportData: () => location.assign("/#s=Privacy"),
    wipe: () => location.assign("/#s=Privacy"), logout: () => location.assign("/#s=Account"),
    ask: (text) => { close(); ctx.current.seed(text); },
    confirm: (title, text, ok, fn, o) => setAsk({ title, text, ok, fn, safe: o?.safe }),
    allow: (f) => {
      if (me?.perms.features[f] !== false) return true;
      ctx.current.say(me.verifyGated?.includes(f) ? tr("Xác minh email để dùng tính năng này.")
        : tr("Quản trị viên chưa cho phép tài khoản của bạn dùng tính năng này."));
      return false;
    },
  }), [me, close]);
  const f = me?.perms.features;
  const exit = <button type="button" className="cs-icon" data-testid="cs-place-close"
    aria-label={tr("Đóng")} title={tr("Về phiên đang mở (Esc)")} onClick={close}>
    <I.X size={16} /></button>;
  return (
    <AppCtx.Provider value={app}>
      <section ref={box} className="cs-place" data-testid="cs-place-view" data-place={at.k} tabIndex={-1}
        aria-label={TITLE[at.k]()}>
        {/* Brain có thanh trên của chính nó: hai nút của khung vào đó thay vì thêm một hàng nữa. */}
        {at.k !== "brain" && <header className="cs-place-h">
          {lead}
          <h2 data-notr>{TITLE[at.k]()}</h2>
          <span className="cs-flex" />
          {exit}
        </header>}
        {/* Một mục lỗi khi vẽ không kéo sập phiên đang mở bên dưới. */}
        <div className="cs-place-b"><Boundary resetKey={at.k}>
          {(at.k === "connectors" || at.k === "skills") && <Customize tab={at.k === "skills" ? "hub" : "connectors"}
            setTab={(t) => openPlace(t === "hub" ? "skills" : "connectors")} connectors={<Connectors />}
            feats={{ skills: f?.skills !== false, connectors: f?.connectors !== false }} />}
          {at.k === "brain" && <Brain lead={lead} workbar={exit} />}
          {at.k === "projects" && <ProjectsPlace c={c} id={at.id} close={close} />}
          {at.k === "artifacts" && <ArtifactsPlace c={c} close={close} />}
        </Boundary></div>
      </section>
      {ask && <Confirm title={ask.title} text={ask.text} ok={ask.ok} safe={ask.safe} onCancel={() => setAsk(null)}
        onOk={() => { setAsk(null); ask.fn(); }} />}
    </AppCtx.Provider>
  );
}

function ArtifactsPlace({ c, close }: { c: SpaceCtx; close: () => void }) {
  const caps = useCaps(), [q, setQ] = useState("");
  const openHere = async (id: string) => {
    try {
      const a = await readArtifact(id);
      if (c.folder) {
        // Trang web không ghi vào thư mục trên máy: tệp đi kèm một tin và agent ghi, theo đúng quyền của phiên.
        close();
        c.seed(tf("Lưu tệp {name} đính kèm vào thư mục này.", { name: a.name }), [a]);
        return;
      }
      const path = await copyArtifact(c.ensureSid(), a);
      close();
      if (canSee(path)) openPreview({ path });
      else { c.openPane("files"); useCodeUi.getState().showFile(path); }
      c.say(tf("Đã chép vào workspace của phiên: {path}", { path }));
    } catch (e) {
      console.warn("[code-space] mở artifact trong Levitate:", e);
      c.say((e as Error).message);
    }
  };
  const openChat = (conv: string) => {
    const s = /^code-(\d+)$/.exec(conv);
    if (s) { close(); c.go(Number(s[1])); return true; }
    if (!/^\d+$/.test(conv)) return false;
    location.assign(`/#c=${conv}`);
    return true;
  };
  return (
    <div className="page ds-page"><div className="page-in cs-place-arts">
      <label className="ds-search"><I.Search size={16} /><input value={q} placeholder={tr("Tìm artifact")}
        aria-label={tr("Tìm artifact")} onChange={(e) => setQ(e.target.value)} /></label>
      <Gallery tab={0} q={q} ai={caps.caps.ai} say={c.say} onOpenChat={openChat}
        hint={tr("Lưu một trang hay tài liệu từ khung Xem trước, hoặc nhờ Synchro làm trong khung chat.")}
        onUse={{ label: tr("Mở trong Levitate"), run: (id) => void openHere(id) }} />
    </div></div>
  );
}
