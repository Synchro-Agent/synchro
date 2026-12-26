"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Các mục cài đặt của riêng Synchro trong hộp thoại Cài đặt gốc của chủ nhà (ui/codespace/settingsdialog.tsx): Phiên,
// Quyền và an toàn, Trình duyệt, GitHub, Trình soạn mã, Chạy thử. Đây là tính năng thật của Synchro, không thuộc bề mặt
// Prism, nên nằm ở các mục riêng cạnh mục Giao diện (nơi Prism tự gắn thẻ cài đặt của nó). Chúng được dựng bằng đúng
// các điều khiển gốc mà style.css của Prism khoác áo trong hộp thoại Cài đặt của chủ nhà (thẻ .agy-card.divide-y, nhóm
// phân đoạn [data-slot=toggle-group] với nút [data-pressed], ô .agy-field / .agy-textarea), nên Prism vẽ chúng cùng
// kiểu với trung tâm cài đặt của nó; phần Prism không khoác (khung dòng, công tắc, chip) lấy đúng số đo và biến màu của
// settings-panel.js trong structure.css. Mỗi dòng đọc / ghi đúng chỗ cũ: /api/code/prefs cho cài đặt ở máy chủ, khóa
// lưu của trình duyệt cho cài đặt ở máy.
// Không có dòng phông / cỡ chữ của trình soạn (font-customizer của Prism trang trí đúng .monaco-editor .view-lines)
// và không có dòng gợi ý tin nhắn kế tiếp (trùng Prompt Suggester của Prism): hai việc đó để Prism làm.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import * as I from "../icons";
import { tf, tr, trc, trs } from "../i18n";
import { usePref } from "../store";
import { useCaps } from "../capsclient";
import { saveCodePrefs, useCodePrefs, type CodePrefs } from "../codesync";
import { MODES, PRESETS } from "../codeconst";
import { STYLE_LABEL, type CodeStyle } from "../../shared/codestyle";
import { TVIEW_LABEL } from "../agentui";
import { fold } from "../listbox";
import { useRowStarts } from "./fit";
import { useViewPref, type StepsView } from "./viewpref";
import type { Rules } from "./compose";

type Say = (m: string) => void;
export type SynTab = "sessions" | "perm" | "browser" | "github" | "editor" | "run";
export const SYN_TABS: SynTab[] = ["sessions", "perm", "browser", "github", "editor", "run"];
// Tên mục ngắn, trùng chữ ở chỗ khác của Synchro: dịch theo ngữ cảnh của không gian Code.
export const synTabLabel = (k: SynTab) => ({
  sessions: trc("Phiên", "codeSpace"), perm: trc("Quyền và an toàn", "codeSpace"),
  browser: trc("Trình duyệt", "codeSpace"), github: trc("GitHub", "codeSpace"),
  editor: trc("Trình soạn mã", "codeSpace"), run: trc("Chạy thử", "codeSpace"),
})[k];
const synTabNote = (k: SynTab) => ({
  sessions: tr("Mặc định của phiên mới, đồng bộ và dữ liệu phiên Code."),
  perm: tr("Agent được tự làm gì, và thông tin nào được che trước khi gửi đi."),
  browser: tr("Trình duyệt của Synchro mà agent dùng ở chat và Code."),
  github: tr("Nhánh và pull request Synchro tạo từ phiên Code."),
  editor: tr("Khung soạn mã cạnh hội thoại."),
  run: tr("Nơi code block chạy khi bạn bấm Chạy thử."),
})[k];
const PERM_L: Record<CodePrefs["permMode"], string> = { ask: "Hỏi trước", edits: "Tự sửa tệp", auto: "Tự động" };
const ARCH_L: [number, string][] = [[0, "Không bao giờ"], [1, "Sau 1 ngày"], [3, "Sau 3 ngày"], [7, "Sau 7 ngày"],
  [30, "Sau 30 ngày"]];
const cookieL = (k: CodePrefs["cookies"]) => ({
  keep: trc("Luôn giữ", "codeSpace"), "until-stop": tr("Tới khi trình duyệt dừng"), session: tr("Theo từng phiên"),
})[k];
const COOKIES: CodePrefs["cookies"][] = ["keep", "until-stop", "session"];
const RUNNER: Record<string, string> = {
  workspace: "Code chạy trong một container mới, tách biệt trên máy chủ Synchro, xóa ngay sau khi xong.",
  e2b: "Code chạy trong sandbox đám mây E2B tách biệt, xóa ngay sau khi xong.",
  local: "Chạy giả lập trên máy này, trong sandbox của macOS (không đọc được tệp của bạn).",
};

// ---- Dòng cài đặt: nhóm có tiêu đề nhỏ trên một thẻ chia vạch, mỗi dòng chữ bên trái (tiêu đề + mô tả) và điều khiển
// bên phải, xuống dòng khi hẹp như dòng của settings-panel.js; dòng "stacked" luôn đặt điều khiển dưới chữ (dòng có
// thêm ô nhập). Nhóm gấp / mở được và cả hộp có ô tìm như trung tâm cài đặt của Prism: đang tìm thì mọi
// mục cùng hiện, chỉ còn dòng khớp, nhóm đang gấp cũng mở ra.
const Finding = createContext({ q: "", tab: "" });
function Card({ title, children }: { title: string; children: ReactNode }) {
  const { q, tab } = useContext(Finding);
  const [shut, setShut] = usePref<Record<string, boolean>>("codeSetFolds", {});
  const key = `${tab}/${title}`;
  const open = !!q || !shut[key];
  return (
    <section className="cs-setdlg-group" data-group={title}>
      <button type="button" className="cs-setdlg-group-t" aria-expanded={open} disabled={!!q}
        onClick={() => setShut({ ...shut, [key]: open })}>
        <span>{q ? `${synTabLabel(tab as SynTab)} · ${title}` : title}</span><I.Chevron size={14} /></button>
      {open && <div className="agy-card divide-y cs-setdlg-card">{children}</div>}
    </section>
  );
}
function Line({ t, d, children, stacked }: { t: string; d?: ReactNode; children?: ReactNode; stacked?: boolean }) {
  const { q } = useContext(Finding);
  if (q && !fold(`${t} ${typeof d === "string" ? d : ""}`).includes(q)) return null;
  return (
    <div className="cs-setdlg-row" data-row={t} data-stacked={stacked ? "" : undefined}>
      <div className="cs-setdlg-row-t">
        <span data-k="t">{t}</span>
        {d && <span data-k="d">{d}</span>}
      </div>
      {children && <div className="cs-setdlg-ctl">{children}</div>}
    </div>
  );
}
function Toggle({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="cs-setdlg-switch"
    data-ui-kind="switch" data-switch-on={on ? "1" : "0"} onClick={() => set(!on)}>
    <span className="ag-cs-switch-thumb" aria-hidden /></button>;
}
function Choice<K extends string>({ value, set, options, label }: {
  value: K; set: (k: K) => void; options: [K, string][]; label: string;
}) {
  const group = useRef<HTMLDivElement>(null);
  useRowStarts(group);
  return (
    <div ref={group} className="cs-setdlg-seg" data-slot="toggle-group" role="radiogroup" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} data-value={k}
          data-pressed={value === k ? "" : undefined} onClick={() => value !== k && set(k)}>{l}</button>
      ))}
    </div>
  );
}
const Badge = ({ ok, children }: { ok?: boolean; children: ReactNode }) => (
  <span className="cs-setdlg-badge" data-ok={ok ? "" : undefined}>{children}</span>
);

// Danh sách trang được phép / bị chặn cho công cụ trình duyệt (dùng cho cả chat và Levitate).
function Sites({ cp, save }: { cp: CodePrefs; save: (p: Partial<CodePrefs>) => void }) {
  const [v, setV] = useState({ sites: "", blocked: "" });
  const col = (k: "sites" | "blocked", ph: string) => {
    const add = () => { const x = v[k].trim(); if (x) { save({ [k]: [...cp[k], x] }); setV({ ...v, [k]: "" }); } };
    return (
      <div className="cs-setdlg-sites" data-sites={k}>
        <div>{k === "sites" ? tr("Trang được phép") : tr("Trang bị chặn")}
          <span className="cs-muted"> · {cp[k].length}</span></div>
        <div className="cs-setdlg-inline">
          <input className="agy-field cs-setdlg-input" value={v[k]} placeholder={ph} aria-label={ph}
            onChange={(e) => setV({ ...v, [k]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
          <button type="button" className="cs-setdlg-btn" disabled={!v[k].trim()} onClick={add}>{tr("Thêm")}</button>
        </div>
        <div className="cs-setdlg-chips">
          {!cp[k].length && <span className="cs-muted">{k === "sites"
            ? trs(
              "Chưa có trang nào.",
              "Trang bạn chọn “Luôn cho phép” sẽ hiện ở đây.") : tr("Chưa chặn trang nào.")}</span>}
          {cp[k].map((h) => (
            <span key={h} className="cs-setdlg-chip" data-notr>{h}
              <button type="button" aria-label={tf("Bỏ {name}", { name: h })}
                onClick={() => save({ [k]: cp[k].filter((x) => x !== h) })}><I.X size={11} /></button></span>
          ))}
        </div>
      </div>
    );
  };
  return <>{col("sites", "example.com")}{col("blocked", "ads.example.com")}</>;
}

function SessionsTab({ cp, save, nSessions, onClearAll }: {
  cp: CodePrefs; save: (p: Partial<CodePrefs>) => void; nSessions: number; onClearAll: () => Promise<void>;
}) {
  const [mode, setMode] = usePref("codeMode", "auto");
  const [rules, setRules] = usePref<Rules>("codeRules", { preset: "next", custom: "" });
  const view = useViewPref();
  const [sure, setSure] = useState(false);
  const [wiping, setWiping] = useState(false);
  return <>
    <Card title={tr("Mặc định")}>
      <Line t={tr("Chế độ mặc định")}
        d={tr("Chế độ của phiên mới. Plan chỉ lập kế hoạch, Code viết code hoàn chỉnh, Debug truy nguyên nhân lỗi.")}>
        <Choice label={tr("Chế độ mặc định")} value={mode} set={setMode}
          options={MODES.map((m) => [m.k, tr(m.short)] as [string, string])} /></Line>
      <Line stacked t={tr("Luật theo bộ công cụ")}
        d={tr("Thêm vào mọi yêu cầu để câu trả lời theo đúng bộ công cụ của bạn.")}>
        <Choice label={tr("Luật theo bộ công cụ")} value={rules.preset} set={(k) => setRules({ ...rules, preset: k })}
          options={[...PRESETS.map((p) => [p.k, p.label] as [string, string]), ["custom", tr("Luật tùy chỉnh")],
            ["none", tr("Không có luật")]]} />
        {rules.preset === "custom" && (
          <textarea className="agy-textarea cs-setdlg-ta" rows={3} aria-label={tr("Luật tùy chỉnh")}
            value={rules.custom}
            placeholder={tr("Ví dụ: dùng Go 1.22, không dùng biến toàn cục, trả lỗi tường minh")}
            onChange={(e) => setRules({ ...rules, custom: e.target.value })} />
        )}
      </Line>
      <Line t={tr("Kiểu trả lời")} d={trs(
        "Cách Synchro viết câu trả lời ở phiên mới.",
        "Menu ⋮ của phiên đổi riêng cho phiên đó.")}>
        <Choice label={tr("Kiểu trả lời")} value={cp.style} set={(k) => save({ style: k as CodeStyle })}
          options={(Object.keys(STYLE_LABEL) as CodeStyle[]).map((k) => [k, tr(STYLE_LABEL[k])])} /></Line>
      <Line t={tr("Kiểu xem mặc định")}
        d={trs(
          "Bình thường gấp các bước công cụ.",
          "Chi tiết mở mọi bước kèm đầu vào và kết quả.",
          "Suy nghĩ của model bật riêng ở mục Giao diện.")}>
        <Choice label={tr("Kiểu xem mặc định")} value={view.steps} set={view.setSteps}
          options={(["normal", "verbose"] as StepsView[]).map((k) => [k, tr(TVIEW_LABEL[k])])} /></Line>
    </Card>
    <Card title={trc("Phiên", "codeSpace")}>
      <Line t={tr("Phân loại trạng thái phiên")}
        d={trs(
          "Sau mỗi lượt, một model nhanh đánh dấu phiên ở thanh bên: cần bạn, chờ xem lại, hay đã xong.",
          "Tính vào mức dùng.")}>
        <Toggle label={tr("Phân loại trạng thái phiên")} on={cp.classify} set={(v) => save({ classify: v })} /></Line>
      <Line t={tr("Đồng bộ phiên giữa các thiết bị")}
        d={trs(
          "Giữ phiên Code trên máy chủ Synchro để làm tiếp ở máy khác hay điện thoại.",
          "Việc Synchro làm nền (sửa pull request) cũng hiện trong phiên.")}>
        <Toggle label={tr("Đồng bộ phiên giữa các thiết bị")} on={cp.sync} set={(v) => save({ sync: v })} /></Line>
      <Line t={tr("Lưu trữ phiên không hoạt động")}
        d={tr("Chuyển phiên lâu không dùng vào Đã lưu trữ. Phiên đang chạy và phiên đã ghim không bị lưu trữ.")}>
        <Choice label={tr("Lưu trữ phiên không hoạt động")} value={String(cp.archiveAfter)}
          set={(k) => save({ archiveAfter: Number(k) })}
          options={ARCH_L.map(([k, l]) => [String(k), tr(l)] as [string, string])} /></Line>
    </Card>
    <Card title={trc("Dữ liệu", "codeSpace")}>
      <Line t={tr("Phiên Code")} d={<>{cp.sync
        ? tf("{n} phiên ở trình duyệt này, đồng bộ với máy chủ Synchro.", { n: nSessions })
        : tf("{n} phiên lưu ở trình duyệt này.", { n: nSessions })}
      {sure && <span className="cs-setdlg-warn">{cp.sync
        ? trs(
          "Mọi phiên Code sẽ bị xóa khỏi trình duyệt này và máy chủ Synchro, cả ở các thiết bị khác.",
          "Không hoàn tác được.")
        : tr("Mọi phiên Code lưu ở trình duyệt này sẽ bị xóa. Không hoàn tác được.")}</span>}</>}>
        <button type="button" className="cs-setdlg-btn" data-danger={sure ? "" : undefined}
          data-testid="cs-set-clear" disabled={!nSessions || wiping} onMouseLeave={() => setSure(false)}
          onClick={async () => {
            if (!sure) { setSure(true); return; }
            setWiping(true); await onClearAll(); setWiping(false); setSure(false);
          }}>{sure ? tr("Bấm lần nữa để xóa hết") : tr("Xóa tất cả")}</button></Line>
    </Card>
  </>;
}

function PermTab({ cp, save }: { cp: CodePrefs; save: (p: Partial<CodePrefs>) => void }) {
  const perms = (Object.keys(PERM_L) as CodePrefs["permMode"][]).filter((k) => k !== "auto" || cp.allowBypass);
  return <>
    <Card title={tr("Quyền")}>
      <Line t={tr("Cho phép chế độ Tự động")}
        d={trs(
          "Cho phiên chạy ở chế độ Tự động:",
          "Synchro sửa tệp và chạy lệnh không hỏi.",
          "Cần cho việc tự sửa pull request khi bạn vắng mặt.")}>
        <Toggle label={tr("Cho phép chế độ Tự động")} on={cp.allowBypass} set={(v) => save({ allowBypass: v })} />
      </Line>
      <Line t={tr("Quyền mặc định")}
        d={trs(
          "Hỏi trước: hỏi trước mỗi lần sửa tệp và mỗi lệnh có thể thay đổi gì đó.",
          "Tự sửa tệp: sửa thoải mái, hỏi trước các lệnh đó.",
          "Tự động: không hỏi.",
          "Đổi riêng cho một phiên ở ô soạn.")}>
        <Choice label={tr("Quyền mặc định")} value={cp.permMode} set={(k) => save({ permMode: k })}
          options={perms.map((k) => [k, tr(PERM_L[k])])} /></Line>
    </Card>
    <Card title={tr("An toàn và ngữ cảnh")}>
      <Line t={tr("Che thông tin bí mật")}
        d={tr("Khóa API, mã truy cập và mật khẩu được che trước khi gửi đi, rồi hiện lại trong code bạn nhận về.")}>
        <Badge ok>{trc("Luôn bật", "codeSpace")}</Badge></Line>
      <Line t={tr("Cửa sổ ngữ cảnh")}
        d={trs(
          "Tệp đính kèm và lịch sử hội thoại tính vào giới hạn của model bạn chọn.",
          "Tệp lớn được cắt còn phần liên quan nhất.")} />
    </Card>
  </>;
}

function BrowserTab({ cp, save, say }: { cp: CodePrefs; save: (p: Partial<CodePrefs>) => void; say: Say }) {
  const [wiping, setWiping] = useState(false);
  const [sites, setSites] = useState(false);
  const [auto, setAuto] = usePref("codeAutoBrowser", true);
  const wipe = async () => {
    setWiping(true);
    try {
      const r = await fetch("/api/browser", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "wipe" }) });
      const j = r.ok ? null : await r.json().catch(() => null) as { error?: string } | null;
      say(r.ok ? tr("Đã xóa dữ liệu duyệt web") : j?.error ?? tr("Chưa xóa được dữ liệu duyệt web"));
    } catch (e) {
      console.warn("[code-space] xóa dữ liệu duyệt web lỗi", e);
      say(tr("Chưa xóa được dữ liệu duyệt web"));
    }
    setWiping(false);
  };
  return (
    <Card title={tr("Trình duyệt của Synchro")}>
      <Line t={tr("Tự mở khung trình duyệt")}
        d={tr("Khi agent dùng trình duyệt, khung Trình duyệt tự mở cạnh hội thoại.")}>
        <Toggle label={tr("Tự mở khung trình duyệt")} on={auto} set={setAuto} /></Line>
      <Line stacked t={trc("Giữ cookie", "codeSpace")}
        d={trs(
          "Luôn giữ: tới khi bạn xóa.",
          "Tới khi trình duyệt dừng: xóa mỗi lần trình duyệt chạy lại.",
          "Theo từng phiên: mỗi phiên chat hay Code bắt đầu chưa đăng nhập, không thấy đăng nhập của phiên khác.")}>
        <Choice label={trc("Giữ cookie", "codeSpace")} value={cp.cookies} set={(k) => save({ cookies: k })}
          options={COOKIES.map((k) => [k, cookieL(k)])} /></Line>
      <Line t={tr("Xóa dữ liệu duyệt web")}
        d={tr("Đăng xuất trình duyệt của Synchro khỏi mọi trang, xóa cookie và dữ liệu trang ngay.")}>
        <button type="button" className="cs-setdlg-btn" disabled={wiping} onClick={() => void wipe()}>
          {wiping ? trc("Đang xóa…", "codeSpace") : trc("Xóa ngay", "codeSpace")}</button></Line>
      <Line t={tr("Hỏi trước khi dùng trang mới")}
        d={trs(
          "Ở chat và Code, Synchro hỏi trước khi dùng trình duyệt trên trang chưa có trong danh sách được phép.",
          "Trang bị chặn luôn bị từ chối.",
          "Máy chủ cục bộ của workspace không hỏi.")}>
        <Toggle label={tr("Hỏi trước khi dùng trang mới")} on={cp.siteAsk} set={(v) => save({ siteAsk: v })} />
      </Line>
      <Line t={tr("Trang được phép và bị chặn")}
        d={tf("{a} được phép · {b} bị chặn", { a: cp.sites.length, b: cp.blocked.length })}>
        <button type="button" className="cs-setdlg-btn" aria-expanded={sites} onClick={() => setSites(!sites)}>
          {sites ? tr("Xong") : tr("Quản lý")}</button></Line>
      {sites && <Sites cp={cp} save={save} />}
    </Card>
  );
}

function GithubTab({ cp, save }: { cp: CodePrefs; save: (p: Partial<CodePrefs>) => void }) {
  return (
    <Card title={tr("Pull request")}>
      <Line t={tr("Tiền tố nhánh")} d={tr("Thêm vào trước tên nhánh Synchro tạo, ví dụ synchro/fix-login.")}>
        <input className="agy-field cs-setdlg-input" data-size="sm" aria-label={tr("Tiền tố nhánh")}
          defaultValue={cp.branchPrefix} key={cp.branchPrefix} placeholder="synchro"
          onBlur={(e) => e.target.value !== cp.branchPrefix && save({ branchPrefix: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} /></Line>
      <Line t={tr("Tự tạo pull request")}
        d={trs(
          "Push từ một phiên Code thì Synchro mở pull request luôn, không hỏi.",
          "Push từ nhánh chính thì việc được chuyển sang nhánh mới theo tiền tố trước.")}>
        <Toggle label={tr("Tự tạo pull request")} on={cp.autoPr} set={(v) => save({ autoPr: v })} /></Line>
      <Line t={tr("Tự sửa pull request")} d={<>
        {trs(
          "Synchro theo dõi pull request nó mở.",
          "Khi CI lỗi hay có người góp ý, nó sửa trong chính phiên đó, push lên nhánh và trả lời trên pull request.")}
        {!cp.allowBypass && <span className="cs-setdlg-warn">
          {tr("Bật Cho phép chế độ Tự động ở mục Quyền: việc sửa chạy khi bạn vắng mặt, không ai duyệt.")}</span>}</>}>
        <Toggle label={tr("Tự sửa pull request")} on={cp.autoFix} set={(v) => save({ autoFix: v })} /></Line>
      <Line t={tr("Lưu trữ sau khi gộp hay đóng")}
        d={trs(
          "Pull request được gộp hay đóng thì lưu trữ phiên.",
          "Sau khi gộp, Synchro còn xóa nhánh trên GitHub và workspace của phiên, trừ khi còn phần chưa push.")}>
        <Toggle label={tr("Lưu trữ sau khi gộp hay đóng")} on={cp.autoArchivePr}
          set={(v) => save({ autoArchivePr: v })} />
      </Line>
    </Card>
  );
}

function EditorTab() {
  const [edTheme, setEdTheme] = usePref("codeEdTheme", "Auto");
  return (
    <Card title={tr("Trình soạn mã")}>
      <Line t={tr("Giao diện trình soạn")} d={trs(
        "Giao diện của khung soạn mã.",
        "Tự động theo giao diện đang dùng.")}>
        <Choice label={tr("Giao diện trình soạn")} value={edTheme} set={setEdTheme}
          options={[["Auto", tr("Tự động")], ["Light", trc("Sáng", "codeSpace")],
            ["Dark", trc("Tối", "codeSpace")]]} /></Line>
    </Card>
  );
}

function RunTab() {
  const { runner } = useCaps();
  const [iso, setIso] = useState(true);
  useEffect(() => setIso(!!window.crossOriginIsolated), []);
  return (
    <Card title={tr("Chạy code")}>
      <Line t="HTML / JavaScript" d={tr("Chạy trong khung xem trước tách biệt cạnh hội thoại.")}>
        <Badge ok>{tr("Sẵn sàng")}</Badge></Line>
      <Line t="Python" d={tr("Chạy ngay trong trình duyệt bằng Pyodide, không cần máy chủ.")}>
        <Badge ok>{tr("Sẵn sàng")}</Badge></Line>
      <Line t="Node.js" d={tr("Chạy trong WebContainer ở trình duyệt. Cần HTTPS.")}>
        <Badge ok={iso}>{iso ? tr("Sẵn sàng") : trc("Cần HTTPS", "codeSpace")}</Badge></Line>
      {runner && <Line t={tr("Sandbox máy chủ")} d={tr(RUNNER[runner] ?? "Code chạy trên máy chủ Synchro.")}>
        <Badge ok>{tr("Sẵn sàng")}</Badge></Line>}
    </Card>
  );
}

/** Thân của một mục Synchro trong hộp thoại Cài đặt của chủ nhà: div.p-6 > h2 + p + các thẻ, như thân mục của chủ nhà
 *  gốc (không mang mốc data-prism-anchor: thẻ của Prism chỉ gắn vào mục Giao diện). */
export function SynchroTab({ tab, say, nSessions, onClearAll }: {
  tab: SynTab; say: Say; nSessions: number; onClearAll: () => Promise<void>;
}) {
  const cp = useCodePrefs();
  const save = async (p: Partial<CodePrefs>) => { const e = await saveCodePrefs(p); if (e) say(e); };
  const [text, setText] = useState("");
  const q = fold(text.trim());
  const local = (k: SynTab) => k === "editor" || k === "run";
  const bodyOf = (tab: SynTab) => (!cp && !local(tab) ? <div className="cs-muted" role="status">{tr("Đang tải…")}</div>
    : tab === "sessions" ? <SessionsTab cp={cp!} save={save} nSessions={nSessions} onClearAll={onClearAll} />
      : tab === "perm" ? <PermTab cp={cp!} save={save} />
        : tab === "browser" ? <BrowserTab cp={cp!} save={save} say={say} />
          : tab === "github" ? <GithubTab cp={cp!} save={save} />
            : tab === "editor" ? <EditorTab /> : <RunTab />);
  return (
    <div className="p-6" data-syn-tab={tab}>
      <h2>{synTabLabel(tab)}</h2>
      <p>{synTabNote(tab)}</p>
      <div className="cs-setdlg-find">
        <I.Search size={14} />
        <input type="text" value={text} placeholder={tr("Tìm cài đặt…")} aria-label={tr("Tìm cài đặt…")}
          data-testid="cs-set-find" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape" && text) { e.stopPropagation(); setText(""); } }} />
        {text && <button type="button" aria-label={tr("Xóa chữ đang tìm")} onClick={() => setText("")}>
          <I.X size={12} /></button>}
      </div>
      <div className="cs-setdlg-stack">
        {(q ? SYN_TABS : [tab]).map((k) => (
          <Finding.Provider key={k} value={{ q, tab: k }}>{bodyOf(k)}</Finding.Provider>
        ))}
        <div className="cs-setdlg-none" role="status">{tr("Không có cài đặt nào khớp.")}</div>
      </div>
    </div>
  );
}
