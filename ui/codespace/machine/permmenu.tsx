"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Bộ chọn quyền của ô soạn: ba mức thường, và Toàn quyền đứng riêng bên dưới vì nó mở rộng hơn hẳn.
import type { RefObject } from "react";
import * as I from "../../icons";
import { tf, tr } from "../../i18n";
import type { PermMode } from "../../../shared/types/code";
import { Popper, useMenu } from "../menus";
import { DOWNLOAD, permName, useMode } from "./mode";

// tone: tên tông màu của Prism (safe, edit, turbo); nó không biết tông nào khác.
const PERMS: { k: PermMode; desc: string; tone: string }[] = [
  { k: "ask", tone: "safe",
    desc: "Hỏi bạn trước mỗi lần sửa tệp hay chạy lệnh (lệnh chỉ đọc như xem, tìm, git status thì không hỏi)." },
  { k: "edits", tone: "edit",
    desc: "Tự sửa tệp, chỉ hỏi trước khi chạy lệnh có thể thay đổi máy (cài gói, xóa, push…)." },
  { k: "auto", tone: "turbo",
    desc: "Không hỏi gì: Synchro tự sửa tệp và chạy lệnh để làm xong việc." },
];
const FULL_MAC = "Tệp, lệnh, ứng dụng, màn hình và Chrome của bạn. Đọc trang web hay thư xong chỉ hỏi trước việc "
  + "nguy hiểm.";
const AUTO_MAC = "Tự sửa tệp và chạy lệnh. Đọc trang web hay thư xong thì hỏi lại trước khi thao tác trên máy.";
const FULL_OLD = "Cập nhật Synchro trên máy này để dùng Toàn quyền.";
const FULL_WEB = "Dùng Chrome của bạn trước, đọc trang web xong không hỏi lại.";

const permIcon = (k: PermMode) => (k === "ask" ? <I.Shield size={14} /> : k === "edits" ? <I.Pencil size={14} />
  : k === "auto" ? <I.Rocket size={14} /> : <I.Power size={14} />);

export function PermMenu({ sid, mode, allow, setMode, resetAllow, bypass, say, over }: {
  sid: number | null; mode: PermMode; allow: string[]; setMode: (m: PermMode) => void; resetAllow: () => void;
  /** Cài đặt "Cho phép chế độ Tự động". */
  bypass: boolean;
  say: (m: string) => void; over: RefObject<HTMLElement | null>;
}) {
  const { open, setOpen, ref } = useMenu();
  const ui = useMode({ sid, mode, setMode, say });
  const name = permName(ui.mode);
  const tone = PERMS.find((p) => p.k === ui.mode)?.tone ?? "turbo";
  const locked = (k: PermMode) => (k === "full" && ui.old)
    || (!bypass && (k === "auto" || (k === "full" && !ui.onMac)));
  const row = (k: PermMode, tint: string, desc: string) => {
    const off = locked(k);
    return (
      <button key={k} type="button" role="menuitemradio" aria-checked={k === ui.mode} aria-disabled={off}
        data-testid={`permissions-preset-option-${k}`} data-perm-tone={tint}
        className="agy-overlay-item cs-perm-row" onClick={() => { if (!off) { setOpen(false); ui.pick(k); } }}>
        <span data-icon="" className="cs-perm-i">{permIcon(k)}</span>
        <span className="cs-perm-t">
          <b>{permName(k)}</b>
          <em>{off && !(k === "full" && ui.old)
            ? tr("Đang tắt ở Cài đặt → Quyền và an toàn (Cho phép chế độ Tự động).") : tr(desc)}</em>
        </span>
        <span className="cs-perm-c">{k === ui.mode && <I.Check size={14} />}</span>
      </button>
    );
  };
  return (
    <div ref={ref} className="cs-pop-anchor">
      <button type="button" data-testid="permissions-selector-trigger" data-ag-perm-mode={tone} data-mode={ui.mode}
        className="cs-chip" aria-haspopup="menu" aria-expanded={open} aria-label={`${tr("Quyền")}: ${name}`}
        title={`${tr("Quyền")}: ${name}`} onClick={() => setOpen(!open)}>
        {permIcon(ui.mode)}
        <span className="cs-chip-t">{name}</span><I.Chevron size={13} />
      </button>
      {open && (
        <Popper anchor={ref} over={over}>
          {/* Dòng quyền như menu quyền của chủ nhà gốc: biểu tượng trong [data-icon], tên và mô tả, dấu chọn ở
              cuối. Prism tìm biểu tượng ở đúng [data-icon] để đổi sang hai tông; thiếu nó thì Prism thay mất dấu
              chọn. */}
          <div data-testid="permissions-menu" role="menu" className="cs-menu cs-perm">
            {PERMS.map((p) => row(p.k, p.tone, p.k === "auto" && ui.onMac ? AUTO_MAC : p.desc))}
            <div className="cs-perm-full" role="group" aria-label={permName("full")}>
              {row("full", "turbo", ui.old ? FULL_OLD : ui.onMac ? FULL_MAC : FULL_WEB)}
              {!ui.onMac && !ui.old && (
                <p className="cs-perm-note">{tr("Ứng dụng và màn hình cần Synchro trên máy Mac.")}{" "}
                  <a href={DOWNLOAD} target="_blank" rel="noopener">{tr("Tải về")}</a></p>
              )}
            </div>
            {allow.length > 0 && (
              <div data-testid="permissions-project-options" className="cs-perm-allow">
                <div className="cs-mgroup-h">{tr("Luôn cho phép trong phiên này")}</div>
                <div data-testid="permission-target-editor" className="cs-menu-note" data-notr>{allow.join(", ")}</div>
                <button type="button" className="agy-overlay-item cs-mi" data-testid="cs-perm-reset"
                  onClick={() => {
                    resetAllow(); setOpen(false);
                    say(tr("Đã bỏ các quyền \"luôn cho phép\" của phiên"));
                  }}>
                  <span className="cs-mi-l"><I.Retry size={14} />
                    {tf("Bỏ {n} quyền \"luôn cho phép\"", { n: allow.length })}</span></button>
              </div>
            )}
          </div>
        </Popper>
      )}
    </div>
  );
}
