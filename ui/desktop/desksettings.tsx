"use client";
// Cài đặt → This Mac (chỉ hiện khi trang chạy trong Synchro Desktop): trạng thái máy (kết nối, tên máy, tạm dừng /
// tiếp tục, máy chủ thử nghiệm: cửa sổ app tràn viền, không có thanh trạng thái nào khác), "Hỏi trước khi thao tác"
// (mặc định tắt: chế độ Tự động), thư mục đã cấp, nhật ký hoạt động của máy, mở cùng máy, phím tắt, cập nhật. Không có
// thẻ hay trang cấp quyền nào: quyền macOS do chính macOS hỏi khi cần. Mọi dữ liệu đọc từ máy qua
// window.synchroDesktop; nới quyền (tắt Hỏi, cho phép từ thiết bị khác) thì app hỏi lại bằng hộp thoại gốc của macOS.
import "../styles/desktop-settings.css";
import { Fragment, useCallback, useEffect, useState } from "react";
import * as I from "../icons";
import { locale, tf, tr, trc } from "../i18n";
import type {
  DeskActivity, DeskGrant, DeskSettings, DeskSettingsPatch, DeskStatus, DeskUpdate, SynchroDesktopWebApi,
} from "../../shared/desktop/webapi";
import { Dropdown } from "../listbox";
import { useDesk, useDeskStatus } from "./bridge";

type Kit = {
  Row: (p: { t: React.ReactNode; d?: React.ReactNode; children?: React.ReactNode }) => React.ReactElement;
  H: (p: { children: React.ReactNode; first?: boolean }) => React.ReactElement;
  Toggle: (p: { on: boolean; set: (v: boolean) => void; disabled?: boolean; label?: string }) => React.ReactElement;
};
type Say = (m: string) => void;

// Câu dài của mục (chữ gốc tiếng Anh như các mục Cài đặt khác, dịch qua từ điển).
const ASK_D = [
  "By default Synchro just does the work on this Mac.",
  "When it has just read content from the web or an email, it asks first.",
  "That covers running commands, controlling apps and risky actions.",
  "Deleted files go to the Trash, deleting anything for good always asks first, and sudo needs your own password.",
];
const REMOTE_D = [
  "Chats on your phone or another computer can also work on this Mac without asking here.",
  "Risky actions still wait for your approval on this Mac.",
];
const FOLDERS_D = "Synchro works only inside folders you add to a chat. Remove one here to take back access.";
const ACTIVITY_D = "Everything Synchro did or was blocked from doing on this Mac. Kept 90 days, only on this Mac.";
const TAMPERED = "Tệp quyền đã bị sửa ngoài Synchro, nên Synchro chuyển sang hỏi trước.";
const UNSIGNED = "Bản này chưa ký bằng chứng chỉ Apple nên không tự cập nhật; Synchro mở trang tải.";
const TEST_D = "Synchro trên máy này đang nối tới {s} thay cho máy chủ chính thức.";

const PHASE: Record<DeskStatus["phase"], [string, "ok" | "busy" | "warn" | "off"]> = {
  online: ["Đã kết nối", "ok"],
  connecting: ["Đang kết nối…", "busy"],
  offline: ["Mất kết nối", "off"],
  paused: ["Đang tạm dừng", "warn"],
  locked: ["Máy đang khóa", "warn"],
  unpaired: ["Cần đăng nhập lại", "warn"],
  "signed-out": ["Chưa đăng nhập", "off"],
};
// Quyết định trong nhật ký hoạt động: chữ ngắn theo nghĩa với người dùng (dịch theo ngữ cảnh "hoạt động").
const decision = (k: string): string => {
  switch (k) {
    case "auto": return trc("Tự chạy", "hoạt động");
    case "rule": return trc("Luôn cho phép", "hoạt động");
    case "session": return trc("Trong phiên", "hoạt động");
    case "once": return trc("Cho phép lần này", "hoạt động");
    case "denied": return trc("Bị từ chối", "hoạt động");
    case "blocked": return trc("Bị chặn", "hoạt động");
    case "paused": return trc("Đang tạm dừng", "hoạt động");
    case "locked": return trc("Máy đang khóa", "hoạt động");
    case "timeout": return trc("Hết giờ chờ", "hoạt động");
    case "busy": return trc("Máy bận", "hoạt động");
    case "bad_input": return trc("Tham số sai", "hoạt động");
    case "bad_mac": return trc("Chữ ký sai", "hoạt động");
    case "wrong_account": return trc("Sai tài khoản", "hoạt động");
    case "expired": return trc("Hết hạn", "hoạt động");
    default: return k;
  }
};
const fail = (say: Say, what: string) => (e: unknown) => {
  console.warn(`[desk] ${what}:`, e);
  say((e as Error)?.message || "Chưa làm được, hãy thử lại");
};

/** Phím tắt dạng Electron ("Alt+Space") từ một lần bấm phím; null khi chưa có phím chính hay thiếu phím bổ trợ. */
export function accelOf(e: Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">) {
  const mods = [e.ctrlKey && "Control", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Command"]
    .filter(Boolean);
  if (!mods.length || ["Meta", "Control", "Alt", "Shift"].includes(e.key)) return null;
  const k = e.code === "Space" ? "Space" : /^Key[A-Z]$/.test(e.code) ? e.code.slice(3)
    : /^Digit\d$/.test(e.code) ? e.code.slice(5) : /^F\d{1,2}$/.test(e.code) ? e.code : null;
  return k ? [...mods, k].join("+") : null;
}
const keyLabel = (a: string) => a.replace("Command", "⌘").replace("Control", "⌃").replace("Alt", "⌥")
  .replace("Shift", "⇧").replace(/\+/g, "");

function KeyField({ value, ok, onSet }: { value: string; ok: boolean; onSet: (v: string) => void }) {
  const [rec, setRec] = useState(false);
  return (
    <button className={`btn dk-key ${rec ? "on" : ""}`} aria-pressed={rec} onClick={() => setRec(!rec)}
      onBlur={() => setRec(false)}
      onKeyDown={(e) => {
        if (!rec) return;
        e.preventDefault();
        if (e.key === "Escape") return setRec(false);
        const a = accelOf(e.nativeEvent);
        if (a) { setRec(false); onSet(a); }
      }}>
      {rec ? tr("Nhấn tổ hợp phím…") : <span className="dk-key-t" data-notr>{keyLabel(value)}</span>}
      {!ok && !rec && (
        <span className="dk-warn" title={tr("Ứng dụng khác đang dùng phím này")}><I.Alert size={13} /></span>
      )}
    </button>
  );
}

function Device({ d, st, say, pauseKey }: {
  d: SynchroDesktopWebApi; st: DeskStatus | null; say: Say; pauseKey: string | null;
}) {
  if (!st) return null;
  const [label, tone] = PHASE[st.phase];
  const keyTip = pauseKey ? ` (${keyLabel(pauseKey)})` : "";
  return (
    <div className="dk-dev">
      <div className="dk-dev-ic"><I.Monitor size={18} /></div>
      <div className="dk-dev-t">
        <b data-notr>{st.device?.name ?? trc("Máy này", "thiết bị")}</b>
        <span className="dk-dev-s"><i className={`dk-dot ${tone}`} />{tr(label)}
          {st.user && <span className="dk-dev-u" data-notr> · {st.user.email}</span>}
          <span className="dk-dev-u" data-notr> · Synchro {d.version}</span></span>
        {st.issue && <span className="dk-issue" role="status">{tr(st.issue.text)}</span>}
      </div>
      {st.issue?.signin && (
        <button className="btn dark" onClick={() => d.signIn().catch(fail(say, "signIn"))}>
          {tr("Đăng nhập lại")}</button>
      )}
      {(st.phase === "online" || st.phase === "connecting" || st.phase === "offline") && (
        <button className="btn" data-tip={tr("Dừng ngay mọi việc Synchro đang làm trên máy này") + keyTip}
          onClick={() => d.pause().then(() => say("Đã tạm dừng Synchro trên máy này"), fail(say, "pause"))}>
          <I.Pause size={14} />{tr("Tạm dừng")}</button>
      )}
      {/* Tiếp tục: app hỏi lại bằng hộp thoại gốc của macOS (trang không tự bỏ tạm dừng được). */}
      {st.phase === "paused" && (
        <button className="btn dark" data-tip={tr("Tiếp tục Synchro trên máy này") + keyTip}
          onClick={() => d.askResume().then((ok) => { if (ok) say("Synchro đã tiếp tục trên máy này"); },
            fail(say, "askResume"))}><I.Play size={14} />{trc("Tiếp tục", "tạm dừng")}</button>
      )}
    </div>
  );
}

function Folders({ d, say }: { d: SynchroDesktopWebApi; say: Say }) {
  const [list, setList] = useState<DeskGrant[] | null>(null);
  const load = useCallback(() => {
    d.grants().then(setList, fail(say, "grants"));
  }, [d, say]);
  useEffect(() => {
    load();
    return d.onFolders(() => load());
  }, [d, load]);
  if (!list) return <div className="dk-empty"><span className="art-spin sm" /></div>;
  if (!list.length) {
    return <p className="dk-empty">{tr("Chưa có thư mục nào. Thêm bằng nút + → Thêm thư mục trong ô soạn tin.")}</p>;
  }
  return (
    <div className="dk-list" role="list">
      {list.map((g) => (
        <div key={`${g.chat}:${g.id}`} className="dk-item" role="listitem">
          <I.Folder size={16} />
          <div className="dk-item-t">
            <b data-notr>{g.name}</b>
            <span className="dk-path" data-notr title={g.path}>{g.path}</span>
          </div>
          <span className="dk-tag">{g.mode === "rw" ? trc("Đọc và ghi", "thư mục") : trc("Chỉ đọc", "thư mục")}</span>
          <span className="dk-tag">{tr(g.scope === "all" ? "Mọi đoạn chat" : "Một đoạn chat")}</span>
          <button className="icon-btn" aria-label={tf("Gỡ thư mục {name}", { name: g.name })}
            data-tip={tf("Gỡ thư mục {name}", { name: g.name })}
            onClick={() => d.removeFolder(g.chat || "all", g.id).then(() => {
              say(tf("Synchro không còn dùng thư mục {name}", { name: g.name }));
              load();
            }, fail(say, "removeFolder"))}><I.X size={14} /></button>
        </div>
      ))}
    </div>
  );
}

function Activity({ d, say }: { d: SynchroDesktopWebApi; say: Say }) {
  const [a, setA] = useState<DeskActivity | null>(null);
  const [day, setDay] = useState<string | undefined>(undefined);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) d.activity({ day }).then(setA, fail(say, "activity"));
  }, [d, day, open, say]);
  const time = (ts: number) => new Date(ts).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
  return (
    <div className="dk-act">
      <button className="dk-more" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`dk-chev ${open ? "on" : ""}`}><I.ChevronR size={13} /></span>{tr("Xem nhật ký hoạt động")}
      </button>
      {open && !a && <div className="dk-empty"><span className="art-spin sm" /></div>}
      {open && a && (
        <>
          <div className="dk-act-bar">
            {a.days.length > 0 && (
              <Dropdown className="s-dd dk-day" minWidth={150} search={false} label={tr("Ngày")} value={a.day ?? ""}
                placeholder={a.day ?? ""} onChange={setDay} options={a.days.map((x) => ({ value: x, label: x }))} />
            )}
            {a.day && (
              <button className="btn" onClick={() => d.exportActivity(a.day!).catch(fail(say, "exportActivity"))}>
                <I.Download size={14} />{trc("Xuất CSV", "hoạt động")}</button>
            )}
          </div>
          {a.broken !== null && (
            <p className="dk-issue" role="alert">{tf("Nhật ký đã bị thay đổi từ dòng {n}.", { n: a.broken })}</p>
          )}
          {!a.lines.length ? <p className="dk-empty">{tr("Chưa có hoạt động nào.")}</p> : (
            <div className="dk-log" role="list">
              {a.lines.map((l, i) => (
                <div key={`${l.ts}-${i}`} className={`dk-log-r ${l.ok ? "" : "bad"}`} role="listitem">
                  <span className="dk-log-t" data-notr>{time(l.ts)}</span>
                  <code data-notr>{l.tool}</code>
                  <span className="dk-log-x" data-notr title={l.summary || l.err || l.target}>
                    {l.target || l.summary || l.err}</span>
                  <span className="dk-tag">{decision(l.decision)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function updateText(u: DeskUpdate): string {
  switch (u.status) {
    case "checking": return tr("Đang kiểm tra…");
    case "none": return tr("Bạn đang dùng bản mới nhất");
    case "available": return tf("Có bản mới {v}", { v: u.version ?? "" });
    case "downloading": return tf("Đang tải bản {v}…", { v: u.version ?? "" });
    case "ready": return tf("Bản {v} đã tải xong", { v: u.version ?? "" });
    case "error": return tr("Không kiểm tra được bản mới");
    case "unsupported": return tr("Bản đang chạy từ mã nguồn không tự cập nhật");
    default: return tr("Chưa kiểm tra");
  }
}

function Updates({ d, say, Row }: { d: SynchroDesktopWebApi; say: Say; Row: Kit["Row"] }) {
  const [u, setU] = useState<DeskUpdate | null>(null);
  useEffect(() => {
    d.update().then(setU, fail(say, "update"));
    return d.onUpdate(setU);
  }, [d, say]);
  if (!u) return null;
  const busy = u.status === "checking" || u.status === "downloading";
  return (
    <Row t="Synchro Desktop" d={<>{tf("Phiên bản {v}", { v: u.current })} · {updateText(u)}
      {u.status === "available" && !u.signed && (
        <span className="dk-note">{tr(UNSIGNED)}</span>
      )}</>}>
      {u.status === "ready" || (u.status === "available" && !u.signed)
        ? <button className="btn dark" onClick={() => d.installUpdate().catch(fail(say, "installUpdate"))}>
          {tr(u.signed ? "Khởi động lại để cập nhật" : "Mở trang tải")}</button>
        : <button className="btn" disabled={busy} onClick={() => d.checkUpdate().then(setU, fail(say, "checkUpdate"))}>
          {tr("Kiểm tra cập nhật")}</button>}
    </Row>
  );
}

export function DeskSettingsPanel({ kit, say }: { kit: Kit; say: Say }) {
  const { Row, H, Toggle } = kit;
  const d = useDesk();
  const st = useDeskStatus();
  const [s, setS] = useState<DeskSettings | null>(null);
  useEffect(() => {
    if (d) d.settings().then(setS, fail(say, "settings"));
  }, [d, say, st?.phase]);
  if (!d) return null;
  const set = (p: DeskSettingsPatch) => d.setSettings(p).then(setS, (e: unknown) => {
    fail(say, "setSettings")(e);
    d.settings().then(setS, fail(say, "settings"));
  });
  return (
    <Fragment>
      <Device d={d} st={st} say={say} pauseKey={s?.hotkeys.pause ?? null} />
      {st?.shell?.testServer && (
        <Row t={<span className="dk-test-t">{tr("Máy chủ thử nghiệm")}</span>}
          d={<span data-notr>{tf(TEST_D, { s: st.server })}</span>} />
      )}
      <H>Actions</H>
      {s && <>
        <Row t="Ask before acting" d={<>{ASK_D.map((x) => tr(x)).join(" ")}
          {s.tampered && <span className="dk-note warn">{tr(TAMPERED)}</span>}</>}>
          <Toggle on={s.ask} set={(v) => void set({ ask: v })} />
        </Row>
        <Row t="Allow from your other devices" d={REMOTE_D.map((x) => tr(x)).join(" ")}>
          <Toggle on={s.remote} set={(v) => void set({ remote: v })} />
        </Row>
        {s.rules > 0 && (
          <Row t="Remembered permissions" d={tf("{n} việc bạn đã chọn Luôn cho phép.", { n: s.rules })}>
            <button className="btn" onClick={() => void set({ forgetRules: true })}>{trc("Quên hết", "quyền")}</button>
          </Row>
        )}
      </>}
      <H>Folders</H>
      <p className="d dk-lead">{tr(FOLDERS_D)}</p>
      <Folders d={d} say={say} />
      <H>Activity</H>
      <p className="d dk-lead">{tr(ACTIVITY_D)}</p>
      <Activity d={d} say={say} />
      <H>App</H>
      {s && <>
        <Row t="Open at login" d="Synchro runs in the menu bar as soon as you log in.">
          <Toggle on={s.openAtLogin} set={(v) => void set({ openAtLogin: v })} />
        </Row>
        <Row t="Hide Dock icon" d="Synchro stays in the menu bar.">
          <Toggle on={s.hideDock} set={(v) => void set({ hideDock: v })} />
        </Row>
        <Row t="Quick ask shortcut" d="Ask Synchro from anywhere.">
          <KeyField value={s.hotkeys.quick} ok={s.hotkeys.quickOk} onSet={(v) => void set({ quick: v })} />
        </Row>
        <Row t="Pause shortcut" d="Stops everything Synchro is doing on this Mac right away.">
          <KeyField value={s.hotkeys.pause} ok={s.hotkeys.pauseOk} onSet={(v) => void set({ pause: v })} />
        </Row>
      </>}
      <H>Updates</H>
      <Updates d={d} say={say} Row={Row} />
    </Fragment>
  );
}
