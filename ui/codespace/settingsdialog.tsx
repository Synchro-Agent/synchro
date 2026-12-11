"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hộp thoại Cài đặt gốc của chủ nhà, dựng theo hợp đồng mà Prism chờ ở cửa sổ chủ nhà (workbench/replica.html
// "Native Settings Dialog", host-settings-bridge.cjs appearanceNav): hộp thoại light DOM
// [role=dialog][aria-modal=true], cột điều hướng của chủ nhà với mục Appearance mang data-testid="settings-nav-item-Appearance", và thân
// div.p-6 > h2[data-prism-anchor=appearance] + p + div.space-y-2. Thẻ cài đặt của Obsidian Prism (settings-panel.js) tự
// gắn vào thân đó khi hộp thoại mở; Levitate không vẽ hàng nào của Prism. Tab Appearance của chủ nhà chỉ có hàng sáng /
// tối của chính chủ nhà (cài đặt giao diện của Synchro), như hàng sáng / tối của chủ nhà ở replica.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import * as I from "../icons";
import { tf, tr, trc } from "../i18n";
import { codeSpaceName } from "./name";
import { setHostTheme, useHostTheme, type HostTheme } from "./hosttheme";

const THEMES: { k: HostTheme; label: () => string; icon: React.ReactNode }[] = [
  { k: "auto", label: () => tr("Theo hệ thống"), icon: <I.Monitor size={14} /> },
  { k: "light", label: () => trc("Sáng", "codeSpace"), icon: <I.Sun size={14} /> },
  { k: "dark", label: () => trc("Tối", "codeSpace"), icon: <I.Moon size={14} /> },
];

/** Hộp thoại Cài đặt của chủ nhà, mở bằng nút settings-button ở chân thanh bên. Esc, nút đóng hay bấm nền để đóng
 *  (Prism cũng đóng nó bằng cách phát Esc lên hộp thoại khi chuyển người dùng sang Prism Dock). */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const theme = useHostTheme();
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  return createPortal(
    <div className="cs-setdlg-scrim" role="presentation" data-testid="cs-settings-scrim"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={tr("Cài đặt")} className="cs-setdlg">
        <nav className="cs-setdlg-nav" aria-label={tr("Mục cài đặt")}>
          <div className="cs-setdlg-title">{tr("Cài đặt")}</div>
          <button type="button" className="cs-setdlg-tab" data-testid="settings-nav-item-Appearance"
            data-active="true" aria-current="page">{trc("Giao diện", "codeSpace")}</button>
          <div className="cs-flex" />
          <button type="button" className="cs-setdlg-tab cs-setdlg-close" onClick={onClose}>
            {tr("Đóng cài đặt (Esc)")}</button>
        </nav>
        <div className="cs-setdlg-body">
          <div className="p-6">
            <h2 data-prism-anchor="appearance">{trc("Giao diện", "codeSpace")}</h2>
            <p>{tf("Nền sáng hay tối của {name}. Cài đặt của Obsidian Prism nằm ngay bên dưới.",
              { name: codeSpaceName() })}</p>
            <div className="space-y-2">
              <div className="cs-setdlg-card">
                <div className="cs-setdlg-row">
                  <div className="cs-setdlg-row-t">
                    <div>{tr("Chế độ sáng tối")}</div>
                    <div className="cs-muted">{tr("Dùng chung cài đặt giao diện của Synchro")}</div>
                  </div>
                  <div className="cs-setdlg-seg" role="radiogroup" aria-label={tr("Chế độ sáng tối")}>
                    {THEMES.map((t) => (
                      <button key={t.k} type="button" role="radio" aria-checked={theme === t.k}
                        data-testid={`cs-host-theme-${t.k}`} onClick={() => setHostTheme(t.k)}>
                        {t.icon}<span>{t.label()}</span></button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
