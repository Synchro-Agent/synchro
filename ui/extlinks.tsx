"use client";
// Hai kết nối của tiện ích Synchro nhìn từ app: Web và Desktop, mỗi bên một dòng (trạng thái, trình duyệt đã ghép, bật
// / tắt, Dừng), và Autopilot khi nó đang làm trên Chrome. Dùng ở khung trình duyệt cạnh chat và Cài đặt → Extension.
import { useState } from "react";
import * as I from "./icons";
import { tf, trc } from "./i18n";
import { otherSurface, SURFACES, type Lane, type Surface } from "../shared/surface";

type Tab = { title: string; url: string } | null;
type Last = { kind: string; label: string; at: number } | null;
export type ExtDevice = {
  id: string; name: string; browser: string | null; createdAt: number; lastSeen: number | null; connected: boolean;
  active: boolean; scope: "all" | "group" | null; tab: Tab; acting: boolean; paused?: boolean; last: Last;
  version: string | null; surface?: Surface;
};
/** via: kết nối mà đoạn chat ở nơi đó đang dùng (của chính nó, hoặc dùng chung của nơi kia); null là chưa có. */
export type ExtSurface = {
  paired: boolean; connected: boolean; via: Surface | null; off: boolean; mine: boolean; acting: boolean;
  paused: boolean; tab: Tab; last: Last;
  /** far: đang tạm dừng bằng nút ở Synchro nên chạy tiếp được từ đây. holds: tiện ích nhận lệnh Tạm dừng từ Synchro. */
  far?: boolean; holds?: boolean;
};
export type ExtState = {
  allowed: boolean; connected: boolean; devices: ExtDevice[]; target: "synchro" | "user"; mine: boolean;
  here?: Surface; surfaces?: Record<Surface, ExtSurface>; task?: { acting: boolean; paused: boolean; tab: Tab } | null;
  /** Số bản tiện ích máy chủ đang phát. */
  latest?: string | null;
  /** Vài thao tác gần nhất, mới nhất đứng đầu. */
  log?: { s: Lane; d: string; kind: string; label: string; at: number }[];
};
type Ops = {
  stop: (s: Lane) => void; off: (s: Surface, off: boolean) => void; remove: (id: string, name: string) => void;
  rename?: (id: string, name: string) => void;
  /** Mở phần lấy mã; mã thuộc nơi đang mở, nên chỉ dòng của nơi này có nút. Bỏ trống: bước ghép đã hiện sẵn ở chỗ khác. */
  pair?: () => void;
};

/** Tên thao tác cho dòng nhật ký: chỉ có chữ trên trang ("true", "12A2") thì không rõ Synchro đã làm gì. */
export const DID: Record<string, string> = {
  navigate: "Mở trang", click: "Bấm", type: "Gõ", key: "Nhấn phím", select: "Chọn", hover: "Rê chuột", drag: "Kéo thả",
  upload: "Tải tệp",
};
export const hostOf = (u: string) => { try { return new URL(u).host || u; } catch { return u; } };
export const hereOf = (st: ExtState | null): Surface => st?.here ?? "web";
const NONE: ExtSurface = {
  paired: false, connected: false, via: null, off: false, mine: false, acting: false, paused: false, tab: null,
  last: null,
};
/**
 * Hai kết nối; lúc deploy trang mới có thể còn nói chuyện với máy chủ cũ (chưa gửi surfaces), khi đó mọi trình duyệt
 * là của web.
 */
export function surfacesOf(st: ExtState): Record<Surface, ExtSurface> {
  if (st.surfaces) return st.surfaces;
  const d = st.devices.find((x) => x.active) ?? st.devices.find((x) => x.connected);
  const web: ExtSurface = {
    ...NONE, paired: st.devices.length > 0, connected: !!d, via: d ? "web" : null, acting: !!d?.acting,
    paused: !!d?.paused, tab: d?.tab ?? null, last: d?.last ?? null,
  };
  return { web, desktop: { ...NONE, via: web.via } };
}
/**
 * Cần nhắc cập nhật: trước 1.1 tiện ích chỉ giữ một kết nối, ghép nơi này thì mất nơi kia; bản 1.1 bấm Dừng ở khung
 * chat mà các bước còn lại vẫn chạy trong Chrome, và hai bên có khi lấy nhầm tab hay tệp của nhau. Chỉ so hai số đầu:
 * bản vá (số thứ ba) không đáng để bắt người dùng cài lại.
 */
export const outdated = (v: string | null, latest?: string | null) => {
  const num = (x: string) => { const m = /^(\d+)\.(\d+)/.exec(x); return m && Number(m[1]) * 1000 + Number(m[2]); };
  const have = num(v ?? "");
  return have !== null && have < (num(latest ?? "") ?? 1002);
};

export const LANE_NAME = { web: "Web", desktop: "Desktop", task: "Autopilot" } as const;
const SHARED = { web: "Dùng chung kết nối Web", desktop: "Dùng chung kết nối Desktop" } as const;
export const USES = {
  web: "Đoạn chat ở web dùng Chrome của bạn", desktop: "Đoạn chat ở Desktop dùng Chrome của bạn",
} as const;
const OFF_TIP = {
  web: "Tắt thì đoạn chat ở web không dùng Chrome của bạn. Autopilot không đổi.",
  desktop: "Tắt thì đoạn chat ở Desktop không dùng Chrome của bạn. Autopilot không đổi.",
} as const;
const FROM = { web: "Ghép nối từ Synchro Web", desktop: "Ghép nối từ Synchro Desktop" } as const;
export function statusOf(s: Surface, v: ExtSurface, here: Surface) {
  if (v.off) return "Đang tắt";
  if (v.paused) return "Đã tạm dừng trên Chrome";
  if (v.acting) return "Synchro đang điều khiển";
  if (v.connected) return "Đã kết nối";
  if (v.via) return SHARED[v.via];
  if (v.paired) return "Ngoại tuyến";
  return s === here ? "Chưa ghép nối" : FROM[s];
}
export const LaneIcon = ({ s }: { s: Lane }) => s === "web" ? <I.Globe size={16} />
  : s === "desktop" ? <I.Monitor size={16} /> : <I.Autopilot size={16} />;
const StopBtn = ({ on }: { on: () => void }) =>
  <button className="btn dark sm ext-lnk-stop" onClick={on}><I.Stop size={12} />Dừng</button>;
const OnTab = ({ tab }: { tab: Tab }) => tab && (
  <div className="ext-lnk-tab">
    <span className="cv-ell" data-notr>{tab.title || hostOf(tab.url)}</span><code data-notr>{hostOf(tab.url)}</code>
  </div>
);

/** Một trình duyệt đã ghép: quyền, số bản (ở Cài đặt), đổi tên, ngắt. */
function DeviceRow({ d, ops, full }: { d: ExtDevice; ops: Ops; full?: boolean }) {
  const [name, setName] = useState<string | null>(null);
  const { rename } = ops;
  if (rename && name !== null) {
    const save = () => { setName(null); if (name.trim() !== d.name) rename(d.id, name.trim()); };
    return (
      <div className="ext-row">
        <input className="field ext-name" value={name} maxLength={60} autoFocus aria-label="Tên trình duyệt"
          placeholder="Tên tự động" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) save();
            if (e.key === "Escape") { e.stopPropagation(); setName(null); }
          }} />
        <button className="btn sm" onClick={() => setName(null)}>Hủy</button>
        <button className="btn sm dark" onClick={save}>Lưu</button>
      </div>
    );
  }
  const rights = d.scope === "group" ? "Nhóm tab Synchro" : full ? "Mọi tab đang mở" : "Toàn quyền · mọi tab";
  return (
    <div className="ext-row">
      <span className={`ext-dot ${d.connected ? "on" : ""}`} /><span className="cv-ell" data-notr>{d.name}</span>
      <span className="ext-row-s"><span>{d.connected ? rights : "Ngoại tuyến"}</span>
        {full && d.connected && d.version && <> · {tf("bản {v}", { v: d.version })}</>}</span>
      {rename && <button className="icon-btn" onClick={() => setName(d.name)} aria-label="Đổi tên" data-tip="Đổi tên">
        <I.Pencil size={16} /></button>}
      <button className="icon-btn" onClick={() => ops.remove(d.id, d.name)} aria-label="Gỡ trình duyệt này"
        data-tip="Gỡ trình duyệt này"><I.Trash size={16} /></button>
    </div>
  );
}

/** full: bản đầy đủ ở Cài đặt → Extension. pairing: phần lấy mã, hiện ngay trong ngăn của nơi đang mở. */
export function ExtLinks({ st, ops, busy, full, pairing }: {
  st: ExtState; ops: Ops; busy?: boolean; full?: boolean; pairing?: React.ReactNode;
}) {
  const here = hereOf(st), all = surfacesOf(st);
  const order = [here, otherSurface(here)];
  return (
    <div className="ext-links">
      {order.map((s) => {
        const v = all[s], mine = st.devices.filter((d) => (d.surface ?? "web") === s);
        // Lượt chat ở đây đang chạy và vừa thao tác: coi như đang điều khiển, để nút Dừng không nhấp nháy giữa hai thao
        // tác.
        const recent = !!busy && s === here && !!v.via && !!v.last && Date.now() - v.last.at < 30_000;
        const acting = v.acting || recent;
        // Đang tạm dừng trên Chrome: lượt vẫn mở, chờ người dùng, nên vẫn phải dừng hẳn được từ đây.
        const open = acting || (v.paused && !v.off);
        const dot = acting ? "acting" : v.via && !v.off ? "on" : "";
        return (
          <section key={s} className={`ext-lnk${open ? " acting" : ""}${v.off ? " off" : ""}`} aria-label={LANE_NAME[s]}>
            <div className="ext-lnk-h">
              <span className="ext-lnk-i"><LaneIcon s={s} /></span>
              <div className="ext-lnk-t">
                <b>
                  <span data-notr>{LANE_NAME[s]}</span>
                  {s === here && <span className="ext-here">{trc("Tại đây", "tiện ích Chrome")}</span>}
                </b>
                <span className="ext-lnk-s"><i className={`ext-dot ${dot}`} />
                  <span className="cv-ell">{statusOf(s, { ...v, acting }, here)}</span></span>
              </div>
              {open && <StopBtn on={() => ops.stop(s)} />}
              {s === here && ops.pair && !pairing && !v.off && (full || !v.paired) &&
                <button className="btn sm" onClick={ops.pair}>{v.paired
                  ? trc("Ghép thêm", "tiện ích Chrome") : trc("Ghép nối", "tiện ích Chrome")}</button>}
              <button className={`toggle ${v.off ? "" : "on"}`} role="switch" aria-checked={!v.off}
                aria-label={USES[s]} onClick={() => ops.off(s, !v.off)}
                data-tip={OFF_TIP[s]} />
            </div>
            {open && <OnTab tab={v.tab} />}
            {!open && s === here && v.last && (
              <div className="ext-last"><span>Thao tác gần nhất</span>
                <span className="cv-ell" data-notr>{v.last.kind === "navigate" ? hostOf(v.last.label) : v.last.label}</span></div>
            )}
            {s === here && !v.paired && v.via && !v.off && (
              <p className="ext-note">Không cần ghép thêm: Synchro dùng chung kết nối đang có.</p>
            )}
            {mine.map((d) => <DeviceRow key={d.id} d={d} ops={ops} full={full} />)}
            {s === here && pairing}
          </section>
        );
      })}
      {st.task && (
        <section className="ext-lnk acting" aria-label={LANE_NAME.task}>
          <div className="ext-lnk-h">
            <span className="ext-lnk-i"><LaneIcon s="task" /></span>
            <div className="ext-lnk-t"><b data-notr>{LANE_NAME.task}</b>
              <span className="ext-lnk-s"><i className="ext-dot acting" />
                <span className="cv-ell">{st.task.paused ? "Đã tạm dừng trên Chrome" : "Synchro đang điều khiển"}</span></span>
            </div>
            <StopBtn on={() => ops.stop("task")} />
          </div>
          <OnTab tab={st.task.tab} />
        </section>
      )}
      {st.devices.some((d) => outdated(d.version, st.latest)) && (
        <p className="ext-note ext-old">Tiện ích có bản mới: tải về, chép đè vào thư mục cũ rồi bấm tải lại.</p>
      )}
    </div>
  );
}
/** Có nơi nào đang nối được Chrome không, dùng cho chấm trạng thái trên thanh chọn trình duyệt. */
export const liveHere = (st: ExtState | null) => (st ? surfacesOf(st)[hereOf(st)] : NONE);
export const isPaired = (st: ExtState | null) => !!st && SURFACES.some((s) => surfacesOf(st)[s].paired);
