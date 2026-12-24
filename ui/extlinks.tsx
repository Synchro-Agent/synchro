"use client";
// Hai kết nối của tiện ích Synchro nhìn từ app: Web và Desktop, mỗi bên một dòng (trạng thái, trình duyệt đã ghép, bật
// / tắt, Dừng), và Autopilot khi nó đang làm trên Chrome. Dùng ở khung trình duyệt cạnh chat và Cài đặt → Khả năng.
import * as I from "./icons";
import { trc } from "./i18n";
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
};
export type ExtState = {
  allowed: boolean; connected: boolean; devices: ExtDevice[]; target: "synchro" | "user"; mine: boolean;
  here?: Surface; surfaces?: Record<Surface, ExtSurface>; task?: { acting: boolean; paused: boolean; tab: Tab } | null;
};
type Ops = {
  stop: (s: Lane) => void; off: (s: Surface, off: boolean) => void; remove: (id: string, name: string) => void;
  /** Mở phần lấy mã; mã thuộc nơi đang mở, nên chỉ dòng của nơi này có nút. */
  pair: () => void;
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
 * chat mà các bước còn lại vẫn chạy trong Chrome, và hai bên có khi lấy nhầm tab hay tệp của nhau.
 */
const outdated = (v: string | null) => {
  const m = /^(\d+)\.(\d+)/.exec(v ?? "");
  return !!m && (Number(m[1]) < 1 || (Number(m[1]) === 1 && Number(m[2]) < 2));
};

const NAME = { web: "Web", desktop: "Desktop", task: "Autopilot" } as const;
const SHARED = { web: "Dùng chung kết nối Web", desktop: "Dùng chung kết nối Desktop" } as const;
const USES = {
  web: "Đoạn chat ở web dùng Chrome của bạn", desktop: "Đoạn chat ở Desktop dùng Chrome của bạn",
} as const;
const OFF_TIP = {
  web: "Tắt thì đoạn chat ở web không dùng Chrome của bạn. Autopilot không đổi.",
  desktop: "Tắt thì đoạn chat ở Desktop không dùng Chrome của bạn. Autopilot không đổi.",
} as const;
const FROM = { web: "Ghép nối từ Synchro Web", desktop: "Ghép nối từ Synchro Desktop" } as const;
function statusOf(s: Surface, v: ExtSurface, here: Surface) {
  if (v.off) return "Đang tắt";
  if (v.paused) return "Đã tạm dừng trên Chrome";
  if (v.acting) return "Synchro đang điều khiển";
  if (v.connected) return "Đã kết nối";
  if (v.via) return SHARED[v.via];
  if (v.paired) return "Ngoại tuyến";
  return s === here ? "Chưa ghép nối" : FROM[s];
}
const Icon = ({ s }: { s: Lane }) => s === "web" ? <I.Globe size={16} />
  : s === "desktop" ? <I.Monitor size={16} /> : <I.Autopilot size={16} />;
const StopBtn = ({ on }: { on: () => void }) =>
  <button className="btn dark sm ext-lnk-stop" onClick={on}><I.Stop size={12} />Dừng</button>;
const OnTab = ({ tab }: { tab: Tab }) => tab && (
  <div className="ext-lnk-tab">
    <span className="cv-ell" data-notr>{tab.title || hostOf(tab.url)}</span><code data-notr>{hostOf(tab.url)}</code>
  </div>
);

export function ExtLinks({ st, ops, busy }: { st: ExtState; ops: Ops; busy?: boolean }) {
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
          <section key={s} className={`ext-lnk${open ? " acting" : ""}${v.off ? " off" : ""}`} aria-label={NAME[s]}>
            <div className="ext-lnk-h">
              <span className="ext-lnk-i"><Icon s={s} /></span>
              <div className="ext-lnk-t">
                <b>
                  <span data-notr>{NAME[s]}</span>
                  {s === here && <span className="ext-here">{trc("Tại đây", "tiện ích Chrome")}</span>}
                </b>
                <span className="ext-lnk-s"><i className={`ext-dot ${dot}`} />
                  <span className="cv-ell">{statusOf(s, { ...v, acting }, here)}</span></span>
              </div>
              {open && <StopBtn on={() => ops.stop(s)} />}
              {s === here && !v.paired && !v.off &&
                <button className="btn sm" onClick={ops.pair}>{trc("Ghép nối", "tiện ích Chrome")}</button>}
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
            {mine.map((d) => (
              <div key={d.id} className="ext-row">
                <span className={`ext-dot ${d.connected ? "on" : ""}`} /><span className="cv-ell" data-notr>{d.name}</span>
                <span className="ext-row-s">{!d.connected ? "Ngoại tuyến"
                  : d.scope === "group" ? "Nhóm tab Synchro" : "Toàn quyền · mọi tab"}</span>
                <button className="icon-btn" onClick={() => ops.remove(d.id, d.name)} aria-label="Gỡ trình duyệt này"
                  data-tip="Gỡ trình duyệt này"><I.Trash size={16} /></button>
              </div>
            ))}
          </section>
        );
      })}
      {st.task && (
        <section className="ext-lnk acting" aria-label={NAME.task}>
          <div className="ext-lnk-h">
            <span className="ext-lnk-i"><Icon s="task" /></span>
            <div className="ext-lnk-t"><b data-notr>{NAME.task}</b>
              <span className="ext-lnk-s"><i className="ext-dot acting" />
                <span className="cv-ell">{st.task.paused ? "Đã tạm dừng trên Chrome" : "Synchro đang điều khiển"}</span></span>
            </div>
            <StopBtn on={() => ops.stop("task")} />
          </div>
          <OnTab tab={st.task.tab} />
        </section>
      )}
      {st.devices.some((d) => outdated(d.version)) && (
        <p className="ext-note ext-old">Tiện ích có bản mới: tải về, chép đè vào thư mục cũ rồi bấm tải lại.</p>
      )}
    </div>
  );
}
/** Có nơi nào đang nối được Chrome không, dùng cho chấm trạng thái trên thanh chọn trình duyệt. */
export const liveHere = (st: ExtState | null) => (st ? surfacesOf(st)[hereOf(st)] : NONE);
export const isPaired = (st: ExtState | null) => !!st && SURFACES.some((s) => surfacesOf(st)[s].paired);
