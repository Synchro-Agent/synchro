"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Cài đặt của Levitate, vẽ như Prism Dock: một shadow root của Synchro nạp nguyên văn ba tệp CSS của Dock (dock-tokens,
// dock-layout, dock-components) và chỉ dùng lớp của Dock (.prism-dock, .dock-rail / .rail-btn, .dock-head, .dock-group,
// .dock-row, .dock-switch, .dock-segment, .prism-select, .dock-input, .dock-textarea, .btn-subtle…), nên trông như
// chính Dock mà không chạm tệp nào của Prism. Mọi dòng của mục "Synchro Code" ở Cài đặt chat cũ đều ở đây, đọc / ghi
// đúng chỗ cũ (/api/code/prefs cho cài đặt ở máy chủ, khóa lưu của trình duyệt cho cài đặt ở máy). Ghi công Obsidian
// Prism (GPL-3.0) chỉ ở mục Giao diện, sau dòng "Giấy phép & ghi công".
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import * as I from "../icons";
import { tf, tr, trc, trs } from "../i18n";
import { usePref } from "../store";
import { useCaps } from "../capsclient";
import { saveCodePrefs, useCodePrefs, type CodePrefs } from "../codesync";
import { MODES, PRESETS } from "../codeconst";
import { STYLE_LABEL, type CodeStyle } from "../../shared/codestyle";
import { TVIEW_LABEL, type TView } from "../agentui";
import type { Rules } from "./compose";
import { codeSpaceName } from "./name";
import { dockCss, prismTheme, setPrismTheme, THEMES, type PrismTheme } from "./prism";

const PRISM_SRC = "https://github.com/RMvdesi/obsidian-prism";
const LEGAL = ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"];
type Say = (m: string) => void;
export type SetTab = "sessions" | "perm" | "browser" | "github" | "editor" | "run" | "look";
const TABS: { k: SetTab; icon: ReactNode }[] = [
  { k: "sessions", icon: <I.Chat2 size={17} /> }, { k: "perm", icon: <I.ShieldCheck size={17} /> },
  { k: "browser", icon: <I.Globe size={17} /> }, { k: "github", icon: <I.GitHub size={17} /> },
  { k: "editor", icon: <I.Code size={17} /> }, { k: "run", icon: <I.Play size={17} /> },
  { k: "look", icon: <I.Palette size={17} /> },
];
// Tên mục ngắn, trùng chữ ở chỗ khác của Synchro: dịch theo ngữ cảnh của không gian Code.
const tabLabel = (k: SetTab) => ({
  sessions: trc("Phiên", "codeSpace"), perm: trc("Quyền và an toàn", "codeSpace"),
  browser: trc("Trình duyệt", "codeSpace"), github: trc("GitHub", "codeSpace"),
  editor: trc("Trình soạn mã", "codeSpace"), run: trc("Chạy thử", "codeSpace"), look: trc("Giao diện", "codeSpace"),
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

// ---- Dòng cài đặt bằng đúng lớp của Dock (cùng cấu trúc với dock-ui-kit.js: toggleRow, segmentRow, selectRow).
function Info({ t, d }: { t: string; d?: ReactNode }) {
  return (
    <div className="dock-row-info">
      <div className="ctrl-label-line"><span className="dock-row-title">{t}</span></div>
      {d && <div className="ctrl-desc">{d}</div>}
    </div>
  );
}
function Row({ t, d, children, stacked }: { t: string; d?: ReactNode; children?: ReactNode; stacked?: boolean }) {
  return (
    <div className={stacked ? "dock-row is-stacked" : "dock-row"} data-row={t}>
      <Info t={t} d={d} />{children && (stacked ? children : <div className="ctrl-action">{children}</div>)}
    </div>
  );
}
function Switch({ on, set, label, disabled }: { on: boolean; set: (v: boolean) => void; label: string;
  disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled}
      className={on ? "dock-switch is-on" : "dock-switch"} onClick={() => set(!on)} />
  );
}
function Seg<K extends string>({ value, set, options, label }: {
  value: K; set: (k: K) => void; options: [K, string][]; label: string;
}) {
  return (
    <div className="dock-segment" role="radiogroup" aria-label={label} data-seg-count={options.length}>
      {options.map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} data-value={k}
          className={value === k ? "dock-seg-btn is-active" : "dock-seg-btn"} onClick={() => value !== k && set(k)}>
          {l}</button>
      ))}
    </div>
  );
}
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="dock-group" data-dock-section={title}>
      <div className="group-head"><h3 className="group-title">{title}</h3></div>
      {children}
    </section>
  );
}
const Badge = ({ ok, children }: { ok?: boolean; children: ReactNode }) => (
  <span className={ok ? "micro-badge is-ok" : "micro-badge is-warn"}>{children}</span>
);

// Danh sách trang được phép / bị chặn cho công cụ trình duyệt (dùng cho cả chat và Levitate).
function Sites({ cp, save }: { cp: CodePrefs; save: (p: Partial<CodePrefs>) => void }) {
  const [v, setV] = useState({ sites: "", blocked: "" });
  const col = (k: "sites" | "blocked", ph: string) => {
    const add = () => { const x = v[k].trim(); if (x) { save({ [k]: [...cp[k], x] }); setV({ ...v, [k]: "" }); } };
    return (
      <div className="dock-binding-box" data-sites={k}>
        <span className="dock-row-title">{k === "sites" ? tr("Trang được phép") : tr("Trang bị chặn")}
          <span className="dock-muted"> · {cp[k].length}</span></span>
        <div className="dock-inline-group">
          <input className="dock-input" value={v[k]} placeholder={ph} aria-label={ph}
            onChange={(e) => setV({ ...v, [k]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
          <button type="button" className="btn-subtle dock-btn-sm" disabled={!v[k].trim()} onClick={add}>
            {tr("Thêm")}</button>
        </div>
        <div className="dock-inline-group">
          {!cp[k].length && <span className="dock-muted">{k === "sites"
            ? trs(
              "Chưa có trang nào.",
              "Trang bạn chọn “Luôn cho phép” sẽ hiện ở đây.") : tr("Chưa chặn trang nào.")}</span>}
          {cp[k].map((h) => (
            <span key={h} className="dock-badge" data-notr>{h}
              <button type="button" className="head-btn" aria-label={tf("Bỏ {name}", { name: h })}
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
  const [tview, setTview] = usePref<TView>("codeView", "normal");
  const [sure, setSure] = useState(false);
  const [wiping, setWiping] = useState(false);
  return <>
    <Group title={tr("Mặc định")}>
      <Row stacked t={tr("Chế độ mặc định")}
        d={tr("Chế độ của phiên mới. Plan chỉ lập kế hoạch, Code viết code hoàn chỉnh, Debug truy nguyên nhân lỗi.")}>
        <Seg label={tr("Chế độ mặc định")} value={mode} set={setMode}
          options={MODES.map((m) => [m.k, tr(m.short)] as [string, string])} /></Row>
      <Row stacked t={tr("Luật theo bộ công cụ")} d={tr("Thêm vào mọi yêu cầu để câu trả lời theo đúng bộ công cụ của bạn.")}>
        <Seg label={tr("Luật theo bộ công cụ")} value={rules.preset} set={(k) => setRules({ ...rules, preset: k })}
          options={[...PRESETS.map((p) => [p.k, p.label] as [string, string]), ["custom", tr("Luật tùy chỉnh")],
            ["none", tr("Không có luật")]]} /></Row>
      {rules.preset === "custom" && (
        <textarea className="dock-textarea" rows={3} aria-label={tr("Luật tùy chỉnh")} value={rules.custom}
          placeholder={tr("Ví dụ: dùng Go 1.22, không dùng biến toàn cục, trả lỗi tường minh")}
          onChange={(e) => setRules({ ...rules, custom: e.target.value })} />
      )}
      <Row stacked t={tr("Kiểu trả lời")} d={trs(
        "Cách Synchro viết câu trả lời ở phiên mới.",
        "Menu ⋮ của phiên đổi riêng cho phiên đó.")}>
        <Seg label={tr("Kiểu trả lời")} value={cp.style} set={(k) => save({ style: k as CodeStyle })}
          options={(Object.keys(STYLE_LABEL) as CodeStyle[]).map((k) => [k, tr(STYLE_LABEL[k])])} /></Row>
      <Row stacked t={tr("Kiểu xem mặc định")}
        d={trs(
          "Bình thường gấp các bước công cụ.",
          "Suy nghĩ hiện cả phần suy luận khi model gửi.",
          "Chi tiết mở mọi bước kèm đầu vào và kết quả.")}>
        <Seg label={tr("Kiểu xem mặc định")} value={tview} set={setTview}
          options={(["normal", "thinking", "verbose"] as TView[]).map((k) => [k, tr(TVIEW_LABEL[k])])} /></Row>
    </Group>
    <Group title={trc("Phiên", "codeSpace")}>
      <Row t={tr("Phân loại trạng thái phiên")}
        d={trs(
          "Sau mỗi lượt, một model nhanh đánh dấu phiên ở thanh bên: cần bạn, chờ xem lại, hay đã xong.",
          "Tính vào mức dùng.")}>
        <Switch label={tr("Phân loại trạng thái phiên")} on={cp.classify} set={(v) => save({ classify: v })} /></Row>
      <Row t={tr("Đồng bộ phiên giữa các thiết bị")}
        d={trs(
          "Giữ phiên Code trên máy chủ Synchro để làm tiếp ở máy khác hay điện thoại.",
          "Việc Synchro làm nền (sửa pull request) cũng hiện trong phiên.")}>
        <Switch label={tr("Đồng bộ phiên giữa các thiết bị")} on={cp.sync} set={(v) => save({ sync: v })} /></Row>
      <Row t={tr("Gợi ý câu nhắn tiếp")}
        d={trs(
          "Sau mỗi câu trả lời, ô soạn gợi ý câu nhắn tiếp theo; bấm Tab để dùng.",
          "Tính thêm một chút vào mức dùng.")}>
        <Switch label={tr("Gợi ý câu nhắn tiếp")} on={cp.suggest} set={(v) => save({ suggest: v })} /></Row>
      <Row stacked t={tr("Lưu trữ phiên không hoạt động")}
        d={tr("Chuyển phiên lâu không dùng vào Đã lưu trữ. Phiên đang chạy và phiên đã ghim không bị lưu trữ.")}>
        <Seg label={tr("Lưu trữ phiên không hoạt động")} value={String(cp.archiveAfter)}
          set={(k) => save({ archiveAfter: Number(k) })}
          options={ARCH_L.map(([k, l]) => [String(k), tr(l)] as [string, string])} /></Row>
    </Group>
    <Group title={trc("Dữ liệu", "codeSpace")}>
      <Row t={tr("Phiên Code")} d={cp.sync
        ? tf("{n} phiên ở trình duyệt này, đồng bộ với máy chủ Synchro.", { n: nSessions })
        : tf("{n} phiên lưu ở trình duyệt này.", { n: nSessions })}>
        <button type="button" className={sure ? "dock-btn-danger" : "btn-subtle"} data-testid="cs-set-clear"
          disabled={!nSessions || wiping} onMouseLeave={() => setSure(false)}
          onClick={async () => {
            if (!sure) { setSure(true); return; }
            setWiping(true); await onClearAll(); setWiping(false); setSure(false);
          }}>{sure ? tr("Bấm lần nữa để xóa hết") : tr("Xóa tất cả")}</button></Row>
      {sure && <p className="dock-muted">{cp.sync
        ? trs(
          "Mọi phiên Code sẽ bị xóa khỏi trình duyệt này và máy chủ Synchro, cả ở các thiết bị khác.",
          "Không hoàn tác được.")
        : tr("Mọi phiên Code lưu ở trình duyệt này sẽ bị xóa. Không hoàn tác được.")}</p>}
    </Group>
  </>;
}

function PermTab({ cp, save }: { cp: CodePrefs; save: (p: Partial<CodePrefs>) => void }) {
  const perms = (Object.keys(PERM_L) as CodePrefs["permMode"][]).filter((k) => k !== "auto" || cp.allowBypass);
  return <>
    <Group title={tr("Quyền")}>
      <Row t={tr("Cho phép chế độ Tự động")}
        d={trs(
          "Cho phiên chạy ở chế độ Tự động:",
          "Synchro sửa tệp và chạy lệnh không hỏi.",
          "Cần cho việc tự sửa pull request khi bạn vắng mặt.")}>
        <Switch label={tr("Cho phép chế độ Tự động")} on={cp.allowBypass} set={(v) => save({ allowBypass: v })} /></Row>
      <Row stacked t={tr("Quyền mặc định")}
        d={trs(
          "Hỏi trước: hỏi trước mỗi lần sửa tệp và mỗi lệnh có thể thay đổi gì đó.",
          "Tự sửa tệp: sửa thoải mái, hỏi trước các lệnh đó.",
          "Tự động: không hỏi.",
          "Đổi riêng cho một phiên ở ô soạn.")}>
        <Seg label={tr("Quyền mặc định")} value={cp.permMode} set={(k) => save({ permMode: k })}
          options={perms.map((k) => [k, tr(PERM_L[k])])} /></Row>
    </Group>
    <Group title={tr("An toàn và ngữ cảnh")}>
      <Row t={tr("Che thông tin bí mật")}
        d={tr("Khóa API, mã truy cập và mật khẩu được che trước khi gửi đi, rồi hiện lại trong code bạn nhận về.")}>
        <Badge ok>{trc("Luôn bật", "codeSpace")}</Badge></Row>
      <Row t={tr("Cửa sổ ngữ cảnh")}
        d={trs(
          "Tệp đính kèm và lịch sử hội thoại tính vào giới hạn của model bạn chọn.",
          "Tệp lớn được cắt còn phần liên quan nhất.")} />
    </Group>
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
  return <>
    <Group title={tr("Trình duyệt của Synchro")}>
      <Row t={tr("Tự mở khung trình duyệt")}
        d={tr("Khi agent dùng trình duyệt, khung Trình duyệt tự mở cạnh hội thoại.")}>
        <Switch label={tr("Tự mở khung trình duyệt")} on={auto} set={setAuto} /></Row>
      <Row stacked t={trc("Giữ cookie", "codeSpace")}
        d={trs(
          "Luôn giữ: tới khi bạn xóa.",
          "Tới khi trình duyệt dừng: xóa mỗi lần trình duyệt chạy lại.",
          "Theo từng phiên: mỗi phiên chat hay Code bắt đầu chưa đăng nhập, không thấy đăng nhập của phiên khác.")}>
        <Seg label={trc("Giữ cookie", "codeSpace")} value={cp.cookies} set={(k) => save({ cookies: k })}
          options={COOKIES.map((k) => [k, cookieL(k)])} /></Row>
      <Row t={tr("Xóa dữ liệu duyệt web")}
        d={tr("Đăng xuất trình duyệt của Synchro khỏi mọi trang, xóa cookie và dữ liệu trang ngay.")}>
        <button type="button" className="btn-subtle" disabled={wiping} onClick={() => void wipe()}>
          {wiping ? trc("Đang xóa…", "codeSpace") : trc("Xóa ngay", "codeSpace")}</button></Row>
      <Row t={tr("Hỏi trước khi dùng trang mới")}
        d={trs(
          "Ở chat và Code, Synchro hỏi trước khi dùng trình duyệt trên trang chưa có trong danh sách được phép.",
          "Trang bị chặn luôn bị từ chối.",
          "Máy chủ cục bộ của workspace không hỏi.")}>
        <Switch label={tr("Hỏi trước khi dùng trang mới")} on={cp.siteAsk} set={(v) => save({ siteAsk: v })} /></Row>
      <Row t={tr("Trang được phép và bị chặn")}
        d={tf("{a} được phép · {b} bị chặn", { a: cp.sites.length, b: cp.blocked.length })}>
        <button type="button" className="btn-subtle" aria-expanded={sites} onClick={() => setSites(!sites)}>
          {sites ? tr("Xong") : tr("Quản lý")}</button></Row>
      {sites && <Sites cp={cp} save={save} />}
    </Group>
  </>;
}

function GithubTab({ cp, save }: { cp: CodePrefs; save: (p: Partial<CodePrefs>) => void }) {
  return (
    <Group title={tr("Pull request")}>
      <Row t={tr("Tiền tố nhánh")} d={tr("Thêm vào trước tên nhánh Synchro tạo, ví dụ synchro/fix-login.")}>
        <input className="dock-input dock-input-sm" aria-label={tr("Tiền tố nhánh")} defaultValue={cp.branchPrefix}
          key={cp.branchPrefix} placeholder="synchro"
          onBlur={(e) => e.target.value !== cp.branchPrefix && save({ branchPrefix: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} /></Row>
      <Row t={tr("Tự tạo pull request")}
        d={trs(
          "Push từ một phiên Code thì Synchro mở pull request luôn, không hỏi.",
          "Push từ nhánh chính thì việc được chuyển sang nhánh mới theo tiền tố trước.")}>
        <Switch label={tr("Tự tạo pull request")} on={cp.autoPr} set={(v) => save({ autoPr: v })} /></Row>
      <Row t={tr("Tự sửa pull request")} d={<>
        {trs(
          "Synchro theo dõi pull request nó mở.",
          "Khi CI lỗi hay có người góp ý, nó sửa trong chính phiên đó, push lên nhánh và trả lời trên pull request.")}
        {!cp.allowBypass && <span className="ctrl-override-hint">
          {tr("Bật Cho phép chế độ Tự động ở mục Quyền: việc sửa chạy khi bạn vắng mặt, không ai duyệt.")}</span>}</>}>
        <Switch label={tr("Tự sửa pull request")} on={cp.autoFix} set={(v) => save({ autoFix: v })} /></Row>
      <Row t={tr("Lưu trữ sau khi gộp hay đóng")}
        d={trs(
          "Pull request được gộp hay đóng thì lưu trữ phiên.",
          "Sau khi gộp, Synchro còn xóa nhánh trên GitHub và workspace của phiên, trừ khi còn phần chưa push.")}>
        <Switch label={tr("Lưu trữ sau khi gộp hay đóng")} on={cp.autoArchivePr}
          set={(v) => save({ autoArchivePr: v })} />
      </Row>
    </Group>
  );
}

function EditorTab() {
  const [edTheme, setEdTheme] = usePref("codeEdTheme", "Auto");
  const [cf, setCf] = usePref("codeFont", "");
  const [size, setSize] = usePref("codeSize", "13");
  return (
    <Group title={tr("Trình soạn mã")}>
      <Row stacked t={tr("Giao diện trình soạn")} d={trs(
        "Giao diện của khung soạn mã.",
        "Tự động theo giao diện đang dùng.")}>
        <Seg label={tr("Giao diện trình soạn")} value={edTheme} set={setEdTheme}
          options={[["Auto", tr("Tự động")], ["Light", trc("Sáng", "codeSpace")],
            ["Dark", trc("Tối", "codeSpace")]]} /></Row>
      <Row t={tr("Phông chữ code")} d={tr("Phông đơn cách cho code block và trình soạn. Phải có sẵn trên máy bạn.")}>
        <input className="dock-input" aria-label={tr("Phông chữ code")} placeholder="JetBrains Mono" value={cf}
          onChange={(e) => setCf(e.target.value)} /></Row>
      <Row stacked t={tr("Cỡ chữ code")} d={tr("Áp cho code block và trình soạn.")}>
        <Seg label={tr("Cỡ chữ code")} value={size} set={setSize}
          options={["12", "13", "14", "16"].map((x) => [x, x] as [string, string])} /></Row>
    </Group>
  );
}

function RunTab() {
  const { runner } = useCaps();
  const [iso, setIso] = useState(true);
  useEffect(() => setIso(!!window.crossOriginIsolated), []);
  return (
    <Group title={tr("Chạy code")}>
      <Row t="HTML / JavaScript" d={tr("Chạy trong khung xem trước tách biệt cạnh hội thoại.")}>
        <Badge ok>{tr("Sẵn sàng")}</Badge></Row>
      <Row t="Python" d={tr("Chạy ngay trong trình duyệt bằng Pyodide, không cần máy chủ.")}>
        <Badge ok>{tr("Sẵn sàng")}</Badge></Row>
      <Row t="Node.js" d={tr("Chạy trong WebContainer ở trình duyệt. Cần HTTPS.")}>
        <Badge ok={iso}>{iso ? tr("Sẵn sàng") : trc("Cần HTTPS", "codeSpace")}</Badge></Row>
      {runner && <Row t={tr("Sandbox máy chủ")} d={tr(RUNNER[runner] ?? "Code chạy trên máy chủ Synchro.")}>
        <Badge ok>{tr("Sẵn sàng")}</Badge></Row>}
    </Group>
  );
}

function LookTab({ onGuide, onClose }: { onGuide: () => void; onClose: () => void }) {
  const [theme, setTheme] = useState<PrismTheme>(prismTheme);
  const [credit, setCredit] = useState(false);
  const openDock = () => {
    onClose();
    const b = document.querySelector<HTMLElement>('[data-testid="pane-titlebar-toolbar"] [aria-label*="Prism Dock"]');
    if (b) b.click(); else console.warn("[code-space] chưa thấy nút Prism Dock");
  };
  return <>
    <Group title={trc("Giao diện", "codeSpace")}>
      <Row stacked t={trc("Chủ đề", "codeSpace")} d={tr("Bốn chủ đề của Obsidian Prism: hai nền tối, hai nền sáng.")}>
        <Seg label={trc("Chủ đề", "codeSpace")} value={theme} set={(k) => { setPrismTheme(k); setTheme(k); }}
          options={THEMES.map((t) => [t.k, t.label] as [PrismTheme, string])} /></Row>
      <Row t={tr("Mọi cài đặt giao diện")} d={tr("Màu nhấn, chuyển động, phông chữ, bo góc… trong Prism Dock.")}>
        <button type="button" className="btn-subtle" data-testid="cs-open-dock" onClick={openDock}>
          {tr("Mở Prism Dock")}</button></Row>
      <Row t={tr("Hướng dẫn")} d={tf("Cách làm việc với {name}: chế độ, lệnh, phím tắt, chạy thử, ngữ cảnh, bảo mật.",
        { name: codeSpaceName() })}>
        <button type="button" className="btn-subtle" data-testid="cs-open-guide" onClick={onGuide}>
          {tr("Mở hướng dẫn")}</button></Row>
      <button type="button" className="dock-fold-summary" aria-expanded={credit} data-testid="cs-credit-row"
        onClick={() => setCredit(!credit)}>
        <span>{tr("Giấy phép & ghi công")}</span><I.ChevronR size={13} /></button>
      {credit && (
        <div className="dock-fold-body" data-testid="cs-credit">
          <p className="dock-muted">{tf(
            "Giao diện của {name} dùng Obsidian Prism của RMvdesi, giấy phép GPL-3.0, không chỉnh sửa.",
            { name: codeSpaceName() })}</p>
          <p className="dock-muted">
            {tr("Cùng các dự án gốc mà Prism ghi công trong NOTICE và THIRD_PARTY_NOTICES.md.")}</p>
          <p className="dock-muted" data-notr>Obsidian Prism · RMvdesi · <a href={PRISM_SRC} target="_blank"
            rel="noreferrer">{PRISM_SRC}</a> · GPL-3.0</p>
          <p className="dock-inline-group">
            {LEGAL.map((f) => (
              <a key={f} className="dock-mono" href={`/code-space/prism/${f}`} target="_blank" rel="noreferrer"
                data-notr>{f}</a>
            ))}
            <a className="dock-mono" href="/code-space/README.md" target="_blank" rel="noreferrer"
              data-notr>README.md</a>
          </p>
        </div>
      )}
    </Group>
  </>;
}

// Bố cục của riêng trang này trong shadow root (chỉ chia chỗ, không màu, không phông): Dock gốc đặt các khối này bằng
// JS của nó, ở đây là React nên cần vài luật xếp chỗ.
const LAYOUT = `
.cs-set-scrim{position:fixed;inset:0;pointer-events:auto}
.dock-main [hidden]{display:none!important}
.dock-badge{display:inline-flex;align-items:center;gap:4px}
.dock-badge .head-btn{width:16px;height:16px}
.dock-fold-summary{display:flex;align-items:center;justify-content:space-between;width:100%;cursor:pointer}
.dock-fold-summary[aria-expanded="true"] svg{rotate:90deg}
.dock-fold-body{display:flex;flex-direction:column;gap:6px}
.dock-fold-body p{margin:0}
.dock-search-input{flex:1;min-width:0}`;

/** Trang Cài đặt của Levitate (khung Prism Dock), mở từ chân thanh bên, bảng lệnh ⌘K hay địa chỉ /code#settings. */
export function Settings({ tab, setTab, onClose, onGuide, say, nSessions, onClearAll }: {
  tab: SetTab; setTab: (t: SetTab) => void; onClose: () => void; onGuide: () => void; say: Say; nSessions: number;
  onClearAll: () => Promise<void>;
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [root, setRoot] = useState<ShadowRoot | null>(null);
  const [css, setCss] = useState("");
  const [q, setQ] = useState("");
  const cp = useCodePrefs();
  const save = async (p: Partial<CodePrefs>) => { const e = await saveCodePrefs(p); if (e) say(e); };
  useEffect(() => {
    if (!host || root) return;
    setRoot(host.shadowRoot ?? host.attachShadow({ mode: "open" }));
  }, [host, root]);
  useEffect(() => {
    let dead = false;
    dockCss().then((t) => { if (!dead) setCss(t); }, (e: unknown) => console.error("[code-space] CSS của Dock", e));
    return () => { dead = true; };
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    document.addEventListener("keydown", k, true);
    return () => document.removeEventListener("keydown", k, true);
  }, [onClose]);
  // Ô tìm của Dock: ẩn dòng không khớp (tìm không dấu, cả chữ mô tả) trong mục đang mở.
  useEffect(() => {
    if (!root) return;
    const k = q.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    root.querySelectorAll<HTMLElement>(".dock-main .dock-row").forEach((r) => {
      const t = (r.textContent ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      r.hidden = !!k && !t.includes(k);
    });
  });
  const light = useMemo(() => THEMES.find((t) => t.k === prismTheme())?.dark === false, []);
  const cur = TABS.find((t) => t.k === tab) ?? TABS[0];
  const body = !cp && tab !== "editor" && tab !== "run" && tab !== "look"
    ? <div className="dock-empty-state" role="status">{tr("Đang tải…")}</div>
    : tab === "sessions" ? <SessionsTab cp={cp!} save={save} nSessions={nSessions} onClearAll={onClearAll} />
      : tab === "perm" ? <PermTab cp={cp!} save={save} />
        : tab === "browser" ? <BrowserTab cp={cp!} save={save} say={say} />
          : tab === "github" ? <GithubTab cp={cp!} save={save} />
            : tab === "editor" ? <EditorTab /> : tab === "run" ? <RunTab />
              : <LookTab onGuide={onGuide} onClose={onClose} />;
  return createPortal(
    <div ref={setHost} data-testid="cs-settings" data-dock-layout="overlay" data-agy-dock="1"
      data-theme={light ? "light" : "dark"}>
      {root && createPortal(<>
        <style>{css}</style>
        <style>{LAYOUT}</style>
        <div className="cs-set-scrim" onMouseDown={onClose} />
        <div className="prism-dock" role="dialog" aria-modal="true" aria-label={tr("Cài đặt")} hidden={!css}>
          <div className="dock-head">
            <div className="dock-head-top">
              <h2 className="dock-title">{tf("Cài đặt {name}", { name: codeSpaceName() })} · {tabLabel(cur.k)}</h2>
              <div className="dock-head-actions">
                <button type="button" className="head-btn" data-testid="cs-settings-close" aria-label={tr("Đóng")}
                  title={tr("Đóng")} onClick={onClose}><I.X size={16} /></button>
              </div>
            </div>
            <label className="dock-search-wrap">
              <I.Search size={14} />
              <input className="dock-search-input" value={q} placeholder={tr("Tìm cài đặt…")}
                aria-label={tr("Tìm cài đặt…")} onChange={(e) => setQ(e.target.value)} />
            </label>
          </div>
          <main className="dock-main" data-tab={tab}>{body}</main>
          <nav className="dock-rail" aria-label={tr("Mục cài đặt")}>
            <div className="rail-bottom-group">
              {TABS.map((t) => (
                <button key={t.k} type="button" className={t.k === tab ? "rail-btn is-active" : "rail-btn"}
                  data-testid={`cs-set-tab-${t.k}`} aria-pressed={t.k === tab} aria-label={tabLabel(t.k)}
                  title={tabLabel(t.k)} onClick={() => setTab(t.k)}>{t.icon}</button>
              ))}
            </div>
          </nav>
        </div>
      </>, root)}
    </div>,
    document.body,
  );
}
