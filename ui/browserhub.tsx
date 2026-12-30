"use client";
// Trình duyệt cạnh khung chat và trang Trình duyệt: chọn nơi Synchro làm việc khi bạn nhờ — trình duyệt của Synchro (BrowserPane, xem
// trực tiếp ngay đây) hoặc Chrome / Edge / Brave của bạn qua tiện ích Synchro (extension/): cài và ghép nối, trạng thái kết nối,
// Synchro đang làm gì trên Chrome của bạn, nút Dừng. Phần cài đặt + ghép nối (ExtSetup) dùng chung với Cài đặt → Extension
// (ui/exttab.tsx).
import "./styles/codeview.css";
import { useCallback, useEffect, useRef, useState } from "react";
import * as I from "./icons";
import { BrowserPane } from "./codepanes";
import { loadCaps, useCaps } from "./capsclient";
import { ExtLinks, hereOf, isPaired, liveHere, type ExtState } from "./extlinks";
import { Spinner } from "./spinner";
import { toastBelow } from "./toastplace";
import type { Lane, Surface } from "../shared/surface";

type Say = (m: string) => void;
export type { ExtDevice, ExtState } from "./extlinks";
type Where = "synchro" | "user";

const post = async (body: Record<string, unknown>) => {
  const r = await fetch("/api/browser/ext", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Không kết nối được máy chủ.");
  return j;
};

/** Trình duyệt của bạn: các trình duyệt đã ghép nối, đang kết nối, Synchro đang làm gì (hỏi lại định kỳ khi live). */
export function useExt(live: boolean, every = 2500) {
  const [st, setSt] = useState<ExtState | null>(null);
  const reload = useCallback(async () => {
    const r = await fetch("/api/browser/ext", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setSt(await r.json());
  }, []);
  useEffect(() => {
    reload();
    if (!live) return;
    const i = setInterval(() => { if (!document.hidden) reload(); }, every);
    return () => clearInterval(i);
  }, [live, every, reload]);
  return { st, reload, setSt };
}

/** Cài tiện ích và ghép nối: tải .zip, cài bằng Developer mode, mã ghép nối một lần (chờ trình duyệt nối về). */
export function ExtSetup({ st, reload, say, pairOnly }: { st: ExtState | null; reload: () => void; say: Say; pairOnly?: boolean }) {
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const before = useRef<string[]>([]);
  // Mã lấy ở đây thì trình duyệt mới thuộc nơi này; trình duyệt vừa ghép ở nơi kia cùng lúc không phải của mã này.
  const here = hereOf(st);
  const fresh = code && st?.devices.find((d) => (d.surface ?? "web") === here && !before.current.includes(d.id));
  useEffect(() => {
    if (!code || fresh) return;
    const i = setInterval(() => { setNow(Date.now()); reload(); }, 1500);
    return () => clearInterval(i);
  }, [code, fresh, reload]);
  // Trình duyệt vừa ghép nối xong: nạp lại lựa chọn của tài khoản (trình duyệt đầu tiên thành nơi Synchro làm mặc định).
  useEffect(() => { if (fresh) loadCaps(true); }, [fresh?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = code ? Math.max(0, code.expiresAt - now) : 0;
  const getCode = async () => {
    setBusy(true);
    try { before.current = st?.devices.map((d) => d.id) ?? []; setCode(await post({ op: "code" })); setNow(Date.now()); }
    catch (e) { say((e as Error).message); }
    finally { setBusy(false); }
  };
  const copy = (t: string, m: string) => { navigator.clipboard?.writeText(t).then(() => say(m), () => {}); };
  const pairStep = (
    <div className="ext-step">
      <span className="ext-n">{pairOnly ? <I.Connect size={14} /> : "3"}</span>
      <div>
        <b>Ghép nối với tài khoản của bạn</b>
        {fresh ? <p className="ext-ok"><I.Check size={14} /><span>Đã kết nối <b data-notr>{fresh.name}</b><br />Từ giờ cứ nhờ Synchro trong khung chat, ví dụ “mở Gmail trên Chrome của tôi”.</span></p>
          : code && left > 0 ? <>
            <div className="ext-code"><code data-notr>{code.code}</code><button className="icon-btn" onClick={() => copy(code.code, "Đã sao chép mã")} aria-label="Sao chép mã" data-tip="Sao chép mã"><I.Copy size={16} /></button></div>
            <p>Bấm biểu tượng Synchro trên thanh công cụ của Chrome, nhập mã này rồi bấm Kết nối. Mã dùng một lần, hết hạn sau <span data-notr>{Math.floor(left / 60000)}:{String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}</span>.</p>
            <p className="ext-wait"><Spinner className="ag-spin" />Đang chờ trình duyệt kết nối…</p>
          </> : <>
            <p>Mỗi tài khoản Synchro ghép nối trình duyệt của mình bằng một mã riêng; trên máy khác cứ đăng nhập tài khoản của bạn rồi làm lại các bước này.</p>
            <button className="btn dark" disabled={busy || !st?.allowed} onClick={getCode}>{code ? "Lấy mã mới" : "Lấy mã ghép nối"}</button>
          </>}
      </div>
    </div>
  );
  if (pairOnly) return <div className="ext-setup">{pairStep}</div>;
  return (
    <div className="ext-setup">
      <div className="ext-step">
        <span className="ext-n">1</span>
        <div>
          <b>Tải tiện ích Synchro</b>
          <p>Dùng cho Chrome, Microsoft Edge, Brave và các trình duyệt nhân Chromium khác.</p>
          <a className="btn" href="/api/browser/ext/download" download><I.Download size={16} />Tải tiện ích (.zip)</a>
        </div>
      </div>
      <div className="ext-step">
        <span className="ext-n">2</span>
        <div>
          <b>Cài vào trình duyệt</b>
          <ol>
            <li>Giải nén tệp vừa tải, được thư mục <code data-notr>synchro-chrome</code> (tải nhiều lần thì tên có thêm số, như <code data-notr>synchro-chrome (1)</code>).</li>
            <li>Mở trang quản lý tiện ích: {["chrome", "edge", "brave"].map((b) => <button key={b} className="ext-url" onClick={() => copy(`${b}://extensions`, `Đã sao chép ${b}://extensions`)} data-tip="Sao chép, rồi dán vào thanh địa chỉ"><code data-notr>{b}://extensions</code><I.Copy size={12} /></button>)}</li>
            <li>Bật Developer mode (Chế độ dành cho nhà phát triển) ở góc trên bên phải.</li>
            <li>Bấm Load unpacked (Tải tiện ích đã giải nén) rồi chọn thư mục vừa giải nén: thư mục có tệp <code data-notr>manifest.json</code> ngay bên trong.</li>
            <li>Bấm biểu tượng mảnh ghép trên thanh công cụ và ghim Synchro để dễ mở.</li>
          </ol>
        </div>
      </div>
      {pairStep}
    </div>
  );
}

/** Việc làm được với hai kết nối. onStop: dừng luôn lượt chat đang chạy ở đây (khung trình duyệt cạnh chat). */
export function useLinkOps(ext: ReturnType<typeof useExt>, say: Say, pair: () => void, onStop?: () => void) {
  const { st, reload, setSt } = ext;
  const run = async (body: Record<string, unknown>, done?: string) => {
    try {
      const j = await post(body);
      if (j.devices) setSt((s) => (s ? { ...s, ...j } : j));
      if (done) say(done);
    } catch (e) { say((e as Error).message); }
    reload();
  };
  return {
    pair,
    stop: (s: Lane) => { if (s === hereOf(st)) onStop?.(); run({ op: "stop", surface: s }); },
    off: (s: Surface, off: boolean) => { run({ op: "off", surface: s, off }); },
    rename: (id: string, name: string) => { void run({ op: "rename", id, name }); },
    remove: (id: string, name: string) => { run({ op: "remove", id }, `Đã gỡ ${name}`).then(() => loadCaps(true)); },
  };
}
/** Dòng dưới hai kết nối: ghép thêm trình duyệt (tải, cài, lấy mã) mở ngay tại chỗ. */
function AddBrowser({ ext, say, add, setAdd }: {
  ext: ReturnType<typeof useExt>; say: Say; add: Add; setAdd: (v: Add) => void;
}) {
  return <>
    <div className="ext-list-h ext-add">
      <a className="btn sm" href="/api/browser/ext/download" download><I.Download size={14} />Tải tiện ích (.zip)</a>
      <button className="btn sm" onClick={() => setAdd(add ? "" : "all")}>{add ? "Đóng" : "Thêm trình duyệt"}</button>
    </div>
    {add && <ExtSetup st={ext.st} reload={ext.reload} say={say} pairOnly={add === "pair"} />}
  </>;
}
export type Add = "" | "pair" | "all";

/** Chrome của bạn trong khung trình duyệt: hai kết nối, đang làm gì, Dừng; chưa có trình duyệt nào thì hướng dẫn cài. */
function ChromePanel({ ext, say, busy, onStop }: {
  ext: ReturnType<typeof useExt>; say: Say; busy?: boolean; onStop?: () => void;
}) {
  const { st, reload } = ext;
  const [add, setAdd] = useState<Add>("");
  // Đổi tên chỉ có ở Cài đặt → Extension: khung cạnh chat hẹp, giữ một nút cho mỗi trình duyệt.
  const ops = { ...useLinkOps(ext, say, () => setAdd("pair"), onStop), rename: undefined };
  if (!st) return <div className="bp-empty"><Spinner className="ag-spin" />Đang kiểm tra…</div>;
  if (!st.allowed) return <div className="brw-off"><I.Globe size={24} /><b>Chrome của bạn</b><span>Máy chủ chưa bật dịch vụ workspace nên chưa nối được trình duyệt của bạn.</span></div>;
  if (!st.devices.length) return (
    <div className="ext-panel">
      <div className="ext-hero"><b>Cho Synchro làm việc trên Chrome của bạn</b><span>Cài tiện ích Synchro một lần, rồi cứ nhờ trong khung chat. Synchro tự mở trang, bấm, gõ, điền biểu mẫu ngay trên trình duyệt của bạn, với các tài khoản bạn đã đăng nhập sẵn, với mọi model.</span></div>
      <ExtSetup st={st} reload={reload} say={say} />
    </div>
  );
  return (
    <div className="ext-panel">
      <ExtLinks st={st} ops={ops} busy={busy} />
      {!st.connected && <p className="ext-note">Chưa kết nối: mở trình duyệt có cài tiện ích Synchro, tiện ích tự kết nối.</p>}
      <AddBrowser ext={ext} say={say} add={add} setAdd={setAdd} />
      <p className="ext-note">Bạn xem trực tiếp ngay trên trình duyệt của mình. Tab Synchro đang làm có viền đậm quanh trang và dải cho biết Web, Desktop hay Autopilot đang điều khiển, với nút Dừng. Mỗi bên làm ở nhóm tab riêng, không đè lên tab bạn đang xem.</p>
      <div className="ext-try">
        <span>Thử nhờ trong khung chat</span>
        {["Mở Gmail trên Chrome của tôi và tóm tắt các thư chưa đọc", "Đọc trang tôi đang mở trên Chrome rồi tóm tắt", "Điền biểu mẫu đang mở trong tab của tôi bằng thông tin của tôi"].map((t) => <code key={t}>{t}</code>)}
      </div>
    </div>
  );
}

/** Khung trình duyệt: chọn trình duyệt của Synchro hay Chrome của bạn (lựa chọn này là nơi Synchro làm việc mặc định khi bạn nhờ). */
export function BrowserHub({ ticket, synchro, prefer, visible, say, onClose, onExpand, expanded, autoOpen, setAutoOpen, onStop, busy }: {
  ticket: () => Promise<string>; synchro: { available: boolean; reason?: string }; prefer?: { v: Where; n: number } | null; visible: boolean; say: Say;
  onClose?: () => void; onExpand?: () => void; expanded?: boolean; autoOpen?: boolean; setAutoOpen?: (v: boolean) => void; onStop?: () => void; busy?: boolean;
}) {
  const caps = useCaps();
  const ext = useExt(visible);
  const paired = isPaired(ext.st);
  const [view, setView] = useState<Where>(() => (caps.caps.mine || !synchro.available ? "user" : "synchro"));
  const picked = useRef(false); // người dùng đã tự chọn: danh sách nạp xong sau đó không được giật khung về chỗ khác
  // Synchro vừa bắt đầu làm ở trình duyệt nào thì khung chuyển sang trình duyệt đó.
  useEffect(() => { if (prefer) setView(prefer.v); }, [prefer?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (ext.st && !prefer && !picked.current) {
      setView(ext.st.target === "user" || !synchro.available ? "user" : "synchro");
    }
  }, [ext.st?.target]); // eslint-disable-line react-hooks/exhaustive-deps
  // Lựa chọn này chỉ của nơi đang mở (web hay Desktop): xem trình duyệt của Synchro ở web không đổi thói quen ở
  // Desktop.
  const choose = async (v: Where) => {
    setView(v);
    picked.current = true;
    if (!ext.st || v === ext.st.target || (v === "user" && !paired)) return;
    try {
      const j = await post({ op: "prefer", mine: v === "user" });
      ext.setSt((s) => (s ? { ...s, ...j } : j));
      loadCaps(true);
    } catch (e) { say((e as Error).message); }
  };
  const live = liveHere(ext.st);
  return (
    <div className="bh">
      <div className="bh-h" ref={toastBelow}>
        <div className="seg bh-seg" role="tablist">
          <button role="tab" aria-selected={view === "synchro"} className={view === "synchro" ? "on" : ""} onClick={() => choose("synchro")} disabled={!synchro.available} data-tip={synchro.available ? "Synchro làm việc trong trình duyệt riêng của nó, bạn xem trực tiếp ở đây" : synchro.reason}>
            <I.Globe size={14} />Trình duyệt của Synchro
          </button>
          <button role="tab" aria-selected={view === "user"} className={view === "user" ? "on" : ""} onClick={() => choose("user")} data-tip="Synchro làm việc ngay trên Chrome / Edge / Brave của bạn, với các tài khoản bạn đã đăng nhập">
            <span className={`ext-dot ${live.via ? "on" : ""} ${live.acting ? "acting" : ""}`} />Chrome của bạn
          </button>
        </div>
        <div className="bh-acts">
          {onExpand && <button className="icon-btn" onClick={onExpand} aria-label={expanded ? "Thu nhỏ" : "Phóng to"} data-tip={expanded ? "Thu nhỏ" : "Phóng to"}>{expanded ? <I.M icon="Collapse" size={16} /> : <I.M icon="Expand" size={16} />}</button>}
          {onClose && <button className="icon-btn" onClick={onClose} aria-label="Đóng trình duyệt" data-tip="Đóng"><I.X size={15} /></button>}
        </div>
      </div>
      {view === "synchro" && synchro.available
        ? <BrowserPane ticket={ticket} visible={visible} say={say} autoOpen={autoOpen} setAutoOpen={setAutoOpen} onStop={onStop} />
        : view === "synchro" ? <div className="brw-off"><I.Globe size={24} /><b>Trình duyệt của Synchro</b><span>{synchro.reason ?? "Đang kiểm tra…"}</span></div>
        : <ChromePanel ext={ext} say={say} busy={busy} onStop={onStop} />}
    </div>
  );
}

/** Cài đặt → Khả năng → Trình duyệt của bạn: hai kết nối (bật / tắt, gỡ trình duyệt), tải tiện ích, ghép nối thêm. */
export function ExtSettings({ say }: { say: Say }) {
  const ext = useExt(true, 5000);
  const { st, reload } = ext;
  const [add, setAdd] = useState<Add>("");
  const ops = useLinkOps(ext, say, () => setAdd("pair"));
  if (!st?.allowed) return null;
  return (
    <div className="cap-ext cap-links">
      {st.devices.length ? <>
        <ExtLinks st={st} ops={ops} />
        <AddBrowser ext={ext} say={say} add={add} setAdd={setAdd} />
      </> : <ExtSetup st={st} reload={reload} say={say} />}
    </div>
  );
}
