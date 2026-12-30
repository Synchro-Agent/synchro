"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hộp thoại Cài đặt gốc của chủ nhà, dựng theo hợp đồng mà Prism chờ ở cửa sổ chủ nhà (workbench/replica.html
// "Native Settings Dialog", host-settings-bridge.cjs appearanceNav): hộp thoại light DOM
// [role=dialog][aria-modal=true], cột điều hướng của chủ nhà với mục Appearance mang
// data-testid="settings-nav-item-Appearance", và thân div.p-6 > h2[data-prism-anchor=appearance] + p + div.space-y-2.
// Thẻ cài đặt của Obsidian Prism (settings-panel.js) tự gắn vào thân đó khi hộp thoại mở; Levitate không vẽ hàng nào
// của Prism. Tab Appearance của chủ nhà có hàng sáng / tối của chính chủ nhà (cài đặt giao diện của Synchro), như hàng
// sáng / tối của chủ nhà ở replica, và công tắc hiện suy nghĩ; dựng bằng thẻ gốc mà Prism khoác áo. Các mục còn lại là
// tính năng của riêng Synchro (ui/codespace/settings.tsx), như replica có mục thứ hai của chủ nhà cạnh Appearance.
import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import * as I from "../icons";
import { tf, tr, trc } from "../i18n";
import { codeSpaceName } from "./name";
import { useViewPref } from "./viewpref";
import { toMiddle } from "./strip";
import { setHostTheme, useHostTheme, type HostTheme } from "./hosttheme";
import { SourceRow } from "./sourcerow";
import { SYN_TABS, SynchroTab, synTabLabel, type SynTab } from "./settings";

const HOST_MODES: { k: HostTheme; label: () => string; icon: React.ReactNode }[] = [
  { k: "auto", label: () => tr("Theo hệ thống"), icon: <I.Monitor size={14} /> },
  { k: "light", label: () => trc("Sáng", "codeSpace"), icon: <I.Sun size={14} /> },
  { k: "dark", label: () => trc("Tối", "codeSpace"), icon: <I.Moon size={14} /> },
];
export type SetTab = "appearance" | SynTab;

function Appearance() {
  const theme = useHostTheme();
  const { thinking, setThinking } = useViewPref();
  return (
    <div className="p-6">
      <h2 data-prism-anchor="appearance">{trc("Giao diện", "codeSpace")}</h2>
      <p>{tf("Nền sáng hay tối của {name}.", { name: codeSpaceName() })}</p>
      <div className="space-y-2 cs-setdlg-own">
        <div className="agy-card divide-y cs-setdlg-card">
          <div className="cs-setdlg-row">
            <div className="cs-setdlg-row-t">
              <span data-k="t">{tr("Chế độ sáng tối")}</span>
              <span data-k="d">{tr("Dùng chung cài đặt giao diện của Synchro")}</span>
            </div>
            <div className="cs-setdlg-ctl">
              <div className="cs-setdlg-seg" data-slot="toggle-group" role="radiogroup"
                aria-label={tr("Chế độ sáng tối")}>
                {HOST_MODES.map((t) => (
                  <button key={t.k} type="button" role="radio" aria-checked={theme === t.k}
                    data-pressed={theme === t.k ? "" : undefined} data-testid={`cs-host-theme-${t.k}`}
                    onClick={() => setHostTheme(t.k)}>{t.icon}<span>{t.label()}</span></button>
                ))}
              </div>
            </div>
          </div>
          {/* Công tắc hiện suy nghĩ của chủ nhà: thẻ đồng bộ ở mục AI của Prism Dock tìm đúng mốc này
              (host-settings-bridge.cjs showThinking) để bật tắt thay, hay đưa người dùng tới đây. Prism đọc lại
              aria-checked ngay sau khi bấm nên trạng thái phải vẽ xong trong lần bấm đó. */}
          <div className="cs-setdlg-row">
            <div className="cs-setdlg-row-t">
              <span data-k="t">{tr("Hiện suy nghĩ của model")}</span>
              <span data-k="d">{tr("Phần suy luận hiện trong câu trả lời khi model gửi")}</span>
            </div>
            <div className="cs-setdlg-ctl">
              <button type="button" role="switch" className="cs-setdlg-switch" data-testid="show-thinking-toggle"
                data-ui-kind="switch" data-switch-on={thinking ? "1" : "0"}
                aria-checked={thinking} aria-label={tr("Hiện suy nghĩ của model")}
                onClick={() => flushSync(() => setThinking(!thinking))}>
                <span className="ag-cs-switch-thumb" aria-hidden /></button>
            </div>
          </div>
          <SourceRow />
        </div>
      </div>
    </div>
  );
}

/** Hộp thoại Cài đặt của chủ nhà, mở bằng nút settings-button ở chân thanh bên, menu ⋮, bảng lệnh hay địa chỉ
 *  /code#settings. Esc, nút đóng hay bấm nền để đóng (Prism cũng đóng nó bằng cách phát Esc lên hộp thoại khi chuyển
 *  người dùng sang Prism Dock). */
export function SettingsDialog({ start, onClose, say, nSessions, onClearAll }: {
  /** Mục mở sẵn. */
  start?: string;
  onClose: () => void; say: (m: string) => void; nSessions: number; onClearAll: () => Promise<void>;
}) {
  const [tab, setTab] = useState<SetTab>(SYN_TABS.find((k) => k === start) ?? "appearance");
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  // Mở thẳng một mục đứng cuối dải thẻ của điện thoại: thẻ của mục đó phải nằm trong tầm mắt.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = strip.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (on) toMiddle(on, "instant");
  }, []);
  const navBtn = (k: SetTab, label: string, testid: string) => (
    <button key={k} type="button" role="tab" className="cs-setdlg-tab" data-testid={testid}
      data-active={String(tab === k)} aria-selected={tab === k}
      onClick={(e) => { setTab(k); toMiddle(e.currentTarget); }}>{label}</button>
  );
  return createPortal(
    <div className="cs-setdlg-scrim" role="presentation" data-testid="cs-settings-scrim"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={tr("Cài đặt")} className="cs-setdlg">
        <nav className="cs-setdlg-nav" aria-label={tr("Mục cài đặt")}>
          <div className="cs-setdlg-title">{tr("Cài đặt")}</div>
          {/* Cột dọc ở màn rộng; điện thoại thì cùng dải thẻ này nằm ngang trên đầu, thân hộp thoại rộng hết màn. */}
          <div ref={strip} className="cs-setdlg-tabs cs-strip" role="tablist" aria-label={tr("Mục cài đặt")}>
            {navBtn("appearance", trc("Giao diện", "codeSpace"), "settings-nav-item-Appearance")}
            {SYN_TABS.map((k) => navBtn(k, synTabLabel(k), `cs-set-tab-${k}`))}
          </div>
          <button type="button" className="cs-setdlg-tab cs-setdlg-close" aria-label={tr("Đóng cài đặt (Esc)")}
            onClick={onClose}><span>{tr("Đóng cài đặt (Esc)")}</span><I.X size={16} /></button>
        </nav>
        {/* Mỗi mục là một thân mới (key): thẻ Prism gắn vào thân Giao diện đi cùng thân đó khi đổi mục, và Prism gắn
            lại khi mốc Giao diện trở lại, như khi chủ nhà gốc thay nội dung thân. */}
        <div className="cs-setdlg-body" key={tab}>
          {tab === "appearance" ? <Appearance />
            : <SynchroTab tab={tab} say={say} nSessions={nSessions} onClearAll={onClearAll} />}
        </div>
      </div>
    </div>,
    document.body,
  );
}
