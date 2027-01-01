"use client";
// Nút và menu chọn model của ô soạn tin: Tự động, các hãng đã kết nối (mỗi hãng một menu con), và thanh trượt mức nỗ
// lực ở cuối (ui/efforttrack.tsx) - chỗ duy nhất chọn mức nỗ lực trên web.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  allowsModel, AUTO_EFFORTS, clampEffort, codeGroups, codeViewOnly, effortCap, isEffort, modelEfforts, type Effort,
  type ProviderInfo,
} from "../shared/catalog";
import { ModelLogo, ProviderLogo } from "./brands";
import { useClickAway } from "./clickaway";
import { fit as fitFloat } from "./floatfit";
import { getLang, tf, tr } from "./i18n";
import * as I from "./icons";
import { lazyView } from "./lazy";
import { setActiveEffort } from "./llm";
import { useMenuAim } from "./menuaim";
import { AUTO, modelName, refreshModels, useModels } from "./models";
import { resetClock } from "./resetfmt";
import { Spinner } from "./spinner";
import { useApp, usePref } from "./store";
import { Menu } from "./ui";

// Menu cách mép màn hình ít nhất chừng này (như mọi menu khác).
const EDGE = 12;
/** Tên các mức nỗ lực; thanh trượt (ui/efforttrack.tsx) dùng chung. */
export const EFFORT_NAMES: Record<Effort, string> = {
  minimal: "Tối thiểu", low: "Thấp", medium: "Trung bình", high: "Cao", extra: "Cao hơn", max: "Tối đa",
  ultra: "Ultra",
};
// Danh sách model trong menu con của từng hãng (đội hình theo bậc): chỉ cần khi mở bộ chọn model, nạp trước lúc mở.
// Bấm hãng trước khi tệp về kịp (mạng chậm): menu con có dòng đang tải, tệp về thì danh sách thay vào chỗ đó.
const ModelsLoading = () => <div className="mload" role="status"><Spinner className="art-spin sm" />
  <span>Đang tải danh sách model…</span></div>;
const ProviderSub = lazyView(() => import("./modellist").then((m) => m.ProviderSub), <ModelsLoading />);
// Mạng chậm: giữ sẵn chỗ cao bằng thanh (104px, efforttrack.css), không thì thanh về làm menu cao thêm, các hãng
// trượt đi dưới con trỏ và menu con đang mở đổi sang hãng khác.
const EffortTrack = lazyView(() => import("./efforttrack").then((m) => m.EffortTrack),
  <div style={{ height: 104 }} aria-hidden />);

/** Lệnh /model trong ô soạn tin mở menu chọn model bằng sự kiện này. */
export const MODEL_MENU = "synchro:model-menu";
// Câu giải thích Tự động ở bộ chọn model. code: ở Synchro Code — "agent" khi tài khoản có agent / model viết code (chỉ
// kể các nhóm đó, đúng phần Tự động chọn trong đó), "plain" khi chưa có cái nào (Tự động dùng model thường của hãng).
// n: các nhóm hãng trong ngoặc. Mỗi câu là một chuỗi liền để bản dịch tiếng Anh nhận ra cả câu.
const autoCode = (n: string) =>
  `Ưu tiên agent và model viết code${n}: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó`;
const autoPlain = (n: string) =>
  `Dùng model thường của từng hãng${n}: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó`;
const autoDesc = (code: "agent" | "plain" | null, n: string) => (code === "agent" ? autoCode(n)
  : code === "plain" ? autoPlain(n)
    : `Chọn qua mọi hãng đã kết nối${n}: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó`);
// Cỡ logo model trên nút chọn model (cùng cỡ ô logo hãng trong menu).
const LOGO16 = { width: 16, height: 16 };
// Vừa đổi model: icon model nảy nhẹ (synchro-ds.css, [data-fiber]). Gắn lên khối chứa cả ô soạn tin lẫn nút
// model: ở đoạn chat nút model nằm dưới ô soạn, ngoài ô.
function flashModel(from: HTMLElement | null) {
  const box = from?.closest<HTMLElement>(".dock,.hero-col");
  if (!box) return;
  delete box.dataset.fiber;
  void box.offsetWidth; // đọc bố cục để trình duyệt thấy thuộc tính mất rồi có lại: hoạt ảnh chạy lại từ đầu
  box.dataset.fiber = "";
  setTimeout(() => { delete box.dataset.fiber; }, 900);
}

export function ModelPicker({ model, setModel, prefix }: { model: string; setModel: (m: string) => void;
  prefix?: string }) {
  const [mm, setMm] = useState(false);
  // Lệnh /model trong ô soạn tin mở menu này.
  useEffect(() => {
    if (prefix) return;
    const h = () => setMm(true);
    window.addEventListener(MODEL_MENU, h);
    return () => window.removeEventListener(MODEL_MENU, h);
  }, [prefix]);
  const [sub, setSub] = useState<null | string>(null);
  const [subPos, setSubPos] = useState<React.CSSProperties>({});
  const [subLeft, setSubLeft] = useState<number | string>("calc(100% + 8px)");
  const [effort, setEffort] = usePref("effort", "auto");
  const [allFor, setAllFor] = useState<Set<string>>(() => new Set());
  const { say, me, openSettings } = useApp();
  const { providers: groups, allowed, loaded, effort: caps } = useModels();
  // Synchro Code (có tiền tố): mỗi hãng là agent viết code của hãng (Claude Code, Codex…) khi tài khoản dùng được,
  // không thì model thường của hãng (shared/codemodels.ts); máy chủ đã tính theo tài khoản. Chat không thấy model chỉ
  // dành cho Code (codeViewOnly) để bộ chọn của chat giữ như trước.
  const providers = useMemo(() => (prefix ? codeGroups(groups) : groups
    .map((p) => ({ ...p, models: p.models.filter((m) => !codeViewOnly(p.kind, m)) })).filter((p) => p.models.length)),
  [groups, prefix]);
  const gname = (p: ProviderInfo) => (prefix && p.code?.on ? p.code.agent ?? p.name : p.name);
  const coding = prefix ? providers.filter((p) => p.code?.coding) : [];
  const told = coding.length ? coding : providers;
  const names = told.length ? ` (${told.map(gname).join(", ")})` : "";
  const autoKind = !prefix ? null : coding.length ? "agent" as const : "plain" as const;
  // Mức nỗ lực thật sự dùng: mức người dùng chọn, hạ theo giới hạn quản trị viên đặt cho model và các mức model hỗ trợ.
  // Tự động chọn model thì chưa biết hãng nào trả lời: chỉ có các mức hãng nào cũng hiểu.
  const group = providers.find((p) => p.models.some((m) => m.key === model)), kind = group?.kind;
  const levels = model === AUTO ? AUTO_EFFORTS : modelEfforts(kind, group?.models.find((m) => m.key === model));
  const cap = effortCap(caps, model);
  // "Tự động": máy chủ chọn mức theo độ khó của từng việc (vẫn trong giới hạn quản trị viên đặt).
  const autoEff = effort === "auto";
  // Đổi model giữ mức gần nhất model mới có; lựa chọn gốc vẫn còn, quay lại model cũ thì mức cũ trở lại.
  const eff = clampEffort(isEffort(effort) ? effort : "medium", cap, levels);
  useEffect(() => { setActiveEffort(autoEff ? "auto" : eff); }, [eff, autoEff]);
  // Danh sách model mở ngang hàng với tên hãng; không đủ chỗ phía dưới thì neo vào đáy menu và mọc lên trên, dài quá
  // thì cuộn. Đo chiều cao thật của khung lúc nó gắn vào trang (MsubBody): ước lượng theo số dòng từng bỏ sót ghi chú
  // gói, nên danh sách Gemini bị đặt ngang hàng rồi phải cuộn trong một khung thấp dù phía trên còn nhiều chỗ.
  const subAnchor = useRef({ off: 0, below: 0, menuBottom: 0 });
  // Cửa sổ hẹp: danh sách model nằm đè lên menu, rê chuột mà mở thì nó hiện ngay dưới con trỏ và cú bấm vào tên hãng
  // rơi trúng một model. Không đủ chỗ hai bên thì chỉ mở khi bấm.
  const beside = () => {
    const r = mref.current?.querySelector(".model-menu")?.getBoundingClientRect();
    return !!r && (r.right + 276 <= window.innerWidth || r.left >= 276);
  };
  // Rê chéo từ tên hãng sang danh sách model của nó lướt qua các hãng khác: chưa đổi khi con trỏ còn hướng tới đó.
  const aim = useMenuAim(mm, () => mref.current?.querySelector(".model-sub:not(.out)"));
  // Lúc hết chờ thì menu con đang mở có thể đã khác lúc con trỏ vào dòng.
  const subNow = useRef(sub);
  useLayoutEffect(() => { subNow.current = sub; }, [sub]);
  const hoverProv = (id: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect(), menu = el.closest(".model-menu")?.getBoundingClientRect() ?? r;
    const below = window.innerHeight - r.top - 12;
    // Danh sách hãng cuộn được khi menu thấp: tính chỗ của hàng theo chỗ đang thấy, không theo offsetTop.
    const off = el.offsetTop - (el.closest(".mm-list")?.scrollTop ?? 0);
    subAnchor.current = { off, below, menuBottom: menu.bottom };
    if (id === subNow.current) return;
    // Chỗ tạm ngang hàng với tên hãng cho lúc danh sách chưa về; danh sách về thì placeSub đo và đặt lại theo chiều
    // cao thật.
    setSubPos(below >= 140 ? { top: off - 6 } : { bottom: 0 });
    setSub(id);
  };
  // tall: đang mở "Xem tất cả model": khung được cao hết chỗ trống của màn hình thay vì dừng ở 420px, để người
  // vừa xin xem cả danh sách thấy được nhiều dòng nhất mà không phải cuộn trong một khung thấp.
  const placeSub = (scroller: HTMLElement, tall: boolean) => {
    const panel = scroller.closest<HTMLElement>(".msub-models"), a = subAnchor.current;
    if (!panel) return;
    const cap = tall ? Infinity : 420;
    const need = panel.offsetHeight - scroller.clientHeight + scroller.scrollHeight;
    setSubPos(need <= a.below
      ? { top: a.off - 6, maxHeight: Math.min(cap, a.below) }
      : { bottom: 0, maxHeight: Math.min(cap, Math.max(160, a.menuBottom - 12)) });
  };
  const mref = useClickAway(() => { setMm(false); setSub(null); });
  const close = () => { setMm(false); setSub(null); };
  // Đo trước khi vẽ: mở bằng bàn phím, menu con từng hiện ở chỗ cũ rồi mới nhảy, phần dời vào màn hình tính theo chỗ
  // cũ nên cách menu chính 80-200px.
  useLayoutEffect(() => {
    if (!sub) return;
    const m = mref.current?.querySelector(".model-menu") as HTMLElement | null;
    if (!m) return;
    const r = m.getBoundingClientRect();
    const w = 260, vw = window.innerWidth;
    // Ưu tiên bên phải menu, rồi bên trái; màn hình hẹp quá thì đặt sát mép phải màn hình (đè lên menu) để không bị
    // cắt.
    let x = r.right + 8;
    if (x + w > vw - 8) { x = r.left - 8 - w; if (x < 8) x = Math.max(8, vw - 8 - w); }
    setSubLeft(x - r.left);
  }, [sub, mm]); // eslint-disable-line react-hooks/exhaustive-deps
  // Đổi chỗ mà không đổi cỡ thì bộ theo dõi kích thước không báo: tính lại phần dời ngay.
  useLayoutEffect(() => { mref.current?.querySelectorAll<HTMLElement>(".model-sub").forEach(fitFloat); }, [sub,
    subLeft, subPos]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (mm) { refreshModels(); ProviderSub.preload(); EffortTrack.preload(); } }, [mm]);
  // Mỗi lần mở menu, các hãng trở về đội hình ngắn (không giữ "Xem tất cả model" của lần trước).
  useEffect(() => { if (mm) setAllFor(new Set()); }, [mm]);
  // Menu mở ra bị tràn khỏi màn hình (nút nằm giữa ô soạn tin trên điện thoại): dịch ngang cho vừa.
  const [shift, setShift] = useState(0);
  useEffect(() => {
    if (!mm) { setShift(0); return; }
    // Menu canh mép phải theo nút; đo sau khi menu đã gắn (bỏ qua hiệu ứng phóng to lúc mở).
    const raf = requestAnimationFrame(() => {
      const m = mref.current?.querySelector(".model-menu") as HTMLElement | null,
        w = mref.current?.getBoundingClientRect();
      if (!m || !w) return;
      const left = w.right - m.offsetWidth, vw = window.innerWidth;
      setShift(left < 12 ? 12 - left : w.right > vw - 12 ? vw - 12 - w.right : 0);
    });
    return () => cancelAnimationFrame(raf);
  }, [mm]);
  // Cửa sổ thấp: menu chỉ cao hết chỗ trống phía nó mở ra, danh sách hãng cuộn, thanh mức nỗ lực luôn thấy. Đo theo bố
  // cục (offsetTop) vì menu đang phóng to dần; mở lên trên hay xuống dưới là do CSS của từng trang.
  const [room, setRoom] = useState<number>();
  useLayoutEffect(() => {
    if (!mm) return;
    const fit = () => {
      const m = mref.current?.querySelector<HTMLElement>(".model-menu"), w = mref.current?.getBoundingClientRect();
      if (!m || !w) return;
      const top = w.top + m.offsetTop, down = m.offsetTop > 0;
      setRoom(Math.max(180, Math.floor(down ? innerHeight - top - EDGE : top + m.offsetHeight - EDGE)));
    };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, [mm]); // eslint-disable-line react-hooks/exhaustive-deps
  const subX = { left: subLeft };
  // Mỗi hãng chỉ hiện đội hình theo bậc như ứng dụng của hãng; model đời trước vẫn ở "Xem tất cả model".
  // Synchro Code (có tiền tố) thêm model chỉ viết code của hãng vào đội hình. Ô của mỗi bậc ưu tiên model người
  // dùng được phép dùng: quản trị viên chỉ cho bản cũ thì bản cũ đứng ở đội hình, không bị đẩy vào "Xem tất cả".
  const ownPlans = useMemo(() => new Set(providers.filter((p) => p.source === "plan").map((p) => p.kind as string)),
    [providers]);
  const can = useCallback((k: string) => allowsModel(allowed, k), [allowed]);
  const toggleAll = (id: string) => setAllFor((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const ok = (k: string) => k === AUTO || allowsModel(allowed, k);
  const pick = (k: string) => {
    if (!ok(k)) { close(); say("Quản trị viên chưa cho phép tài khoản của bạn dùng model này"); return; }
    if (k !== model) flashModel(mref.current);
    setModel(k); close();
  };
  // Model không có mức để chọn thì nút không ghi mức nào.
  const eLabel = levels.length < 2 ? "" : tr(autoEff ? "Tự động" : EFFORT_NAMES[eff]);
  const showEff = !!eLabel && !(model === AUTO && autoEff);
  const none = loaded && !providers.length;
  return (
    <div ref={mref} style={{ position: "relative" }} onKeyDown={(e) => { if (e.key === "ArrowLeft" && sub
      && (e.target as HTMLElement).closest(".model-sub")) setSub(null); }}>
      <button className="model-btn" data-tip="Chọn model"
        aria-label={prefix
          ? `${prefix}: ${none ? tr("Chưa có model") : model ? tr(modelName(model)) : tr("Chọn model")}` : undefined}
        aria-haspopup="menu" aria-expanded={mm}
        onPointerEnter={() => { if (!mm) { refreshModels(); ProviderSub.preload(); EffortTrack.preload(); } }}
        onClick={() => { setMm(!mm); setSub(null); }}>{!none && model ? (
          model === AUTO ? <span className="vlogo" style={LOGO16} aria-hidden><I.Sparkle size={16} /></span>
            : <ModelLogo k={model} />) : null}{prefix ? (
        // Trong Synchro Code: thêm tiền tố "Model:" để phân biệt với hai nút "Chế độ"/"Quyền" bên cạnh; dưới 1100px
        // CSS ẩn nhãn, chỉ còn icon.
        <span className="mp-lbl"><span className="mp-k">{prefix}</span>: {none ? "Chưa có model" : model
          ? modelName(model) : "Chọn model"}{showEff && <> <span className="muted">{eLabel}</span></>}</span>
      ) : (<><span className="mp-t">{none ? "Chưa có model" : model ? modelName(model) : "Chọn model"}</span>{showEff
        && <> <span className="muted">{eLabel}</span></>}</>)}<I.Chevron size={14} /></button>
      <Menu open={mm} className="model-menu" style={{ position: "absolute", maxHeight: room, ...(shift
        ? { translate: `${shift}px 0` } : {}) }}>
        {none && (
          <div className="mempty">
            <b>Chưa kết nối model nào</b>
            <span>{me?.isAdmin
              ? "Đăng nhập gói Claude, ChatGPT, Gemini hoặc Grok của bạn, hoặc nhập khóa API dùng chung."
              : "Đăng nhập gói Claude, ChatGPT, Gemini hoặc Grok của bạn để bắt đầu."}</span>
            <button className="btn dark" onClick={() => { close(); openSettings?.("Providers");
              }}>Mở Cài đặt → Providers</button>
          </div>
        )}
        {/* Khung kính không tự cuộn (nền và viền của nó sẽ trôi theo): phần cuộn là danh sách hãng. Cuộn thì menu con
            mất chỗ neo nên đóng lại. */}
        <div className="mm-list" onScroll={() => setSub(null)}>
        {!none && (
          <button className="menu-item mline mauto" onClick={() => pick(AUTO)}
            onMouseEnter={(e) => aim.enter(e, () => setSub(null))}>
            <span className="vlogo mauto-ic" style={{ width: 16, height: 16 }} aria-hidden>
              <I.Sparkle size={16} /></span>
            <span className="mauto-t"><b>Tự động</b><em>{autoDesc(autoKind, names)}</em></span>
            {model === AUTO && <span className="ck"><I.Check /></span>}
          </button>
        )}
        {!none && <hr />}
        {/* Danh sách chưa về (máy chủ vừa khởi động lại còn kiểm tra đăng nhập gói): báo đang tải thay vì để trống. */}
        {!loaded && <ModelsLoading />}
        {providers.map((pv) => (
          <button key={pv.id} aria-haspopup="menu" aria-expanded={sub === pv.id}
            className={`menu-item mline mprov ${sub === pv.id ? "is-sel" : ""}`}
            onClick={(e) => { aim.drop(); hoverProv(pv.id, e.currentTarget); }}
            onMouseEnter={(e) => {
              const el = e.currentTarget;
              if (beside()) aim.enter(e, () => hoverProv(pv.id, el));
            }}>
            <ProviderLogo p={pv} /><span className="mname-t" data-notr>{gname(pv)}</span>
            <span className="sc">
              {pv.models.some((m) => m.key === model) && <i className="dot" />}<I.ChevronR size={16} /></span>
          </button>
        ))}
        </div>
        {!none && <hr />}
        {!none && loaded && <EffortTrack levels={levels} vendor={model === AUTO ? AUTO : kind} cap={cap}
          value={autoEff ? AUTO : eff} onPick={setEffort} onEnter={(e) => aim.enter(e, () => setSub(null))} />}
        {providers.map((pv) => (
          <Menu key={pv.id} open={sub === pv.id} className="model-sub msub-models" style={{ ...subX, ...subPos,
            width: 260 }}>
            {pv.plan && <PlanNote pv={pv} />}
            <ProviderSub pv={pv} on={sub === pv.id} place={placeSub} model={model} ok={ok} pick={pick}
              opts={{ selected: model, code: !!prefix, agent: !!pv.code?.on, ownPlans, kind: pv.kind, ok: can }}
              all={allFor.has(pv.id)} onAll={() => toggleAll(pv.id)} />
          </Menu>
        ))}
      </Menu>
    </div>
  );
}

// Ghi chú gói subscription trong menu con của hãng: gói hết hạn mức (đề nghị dùng khóa API, chỉ chuyển khi người dùng
// bấm), đang dùng khóa API thay gói (quay lại gói), hay cần đăng nhập lại.

function PlanNote({ pv }: { pv: ProviderInfo }) {
  const p = pv.plan!;
  const at = (t: number) => resetClock(t, getLang());
  const set = (on: boolean) => fetch(`/api/engines/${p.cli}/use-api`, { method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ on }) }).then(() => refreshModels()).catch(() => {});
  if (pv.source === "api" && p.usingApiUntil) return (
    <div className="msub-note msub-plan">
      <span>{tf("Đang dùng khóa API dùng chung thay gói tới {at}.", { at: at(p.usingApiUntil) })}</span>
      <button className="lnk" onClick={() => set(false)}>{tr("Quay lại gói")}</button>
    </div>
  );
  // Theo trạng thái từ chối lâu dài (như thẻ Providers), không theo cờ vài phút mà việc tự chọn model dùng.
  if (p.refused || p.relogin) {
    return <div className="msub-note msub-plan"><span>{tr("Gói cần đăng nhập lại ở Cài đặt → Providers.")}</span></div>;
  }
  if (p.blockedUntil) return (
    <div className="msub-note msub-plan">
      <span>{tf("Gói đã hết hạn mức, hồi lại {at}.", { at: at(p.blockedUntil) })}</span>
      {p.hasApi && <button className="lnk" onClick={() => set(true)}>{tr("Dùng khóa API dùng chung")}</button>}
    </div>
  );
  return <div className="msub-note msub-plan"><span>{tr("Từ gói của bạn")}</span></div>;
}
