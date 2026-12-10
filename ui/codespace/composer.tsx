"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của không gian Runo với Obsidian Prism, xem ui/codespace/README.md)
// Ô soạn tin của không gian Runo theo cấu trúc ô soạn mà Prism trang trí (agent-input-box, thanh dưới có bộ chọn model,
// bộ chọn quyền, nút gửi / dừng). Dữ liệu và hành vi là của Synchro: model viết code xếp trước, mức nỗ lực theo giới
// hạn quản trị viên đặt, ba chế độ quyền, khi agent đang làm thì Enter là nhắn thêm vào việc đang làm.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import * as I from "../icons";
import { tf, tr, trc } from "../i18n";
import { codeSpaceName } from "./mark";
import { AUTO, modelName, refreshModels, useModels } from "../models";
import { setActiveEffort } from "../llm";
import { usePref } from "../store";
import { FLOATING, useClickAway } from "../clickaway";
import {
  allowsModel, clampEffort, codeGroups, effortCap, effortsFor, isEffort, type ProviderInfo,
} from "../../shared/catalog";
import type { PermMode } from "../../shared/types/code";
import { codeOnly } from "../../shared/modelrules";
import { codeNote } from "../modellist";

const EFFORT_NAME: Record<string, string> = {
  auto: "Tự động", low: "Thấp", medium: "Trung bình", high: "Cao", extra: "Cao hơn", max: "Tối đa",
};
const PERMS: { k: PermMode; label: string; desc: string; tone: string }[] = [
  { k: "ask", label: "Hỏi trước", tone: "safe",
    desc: "Hỏi bạn trước mỗi lần sửa tệp hay chạy lệnh (lệnh chỉ đọc như xem, tìm, git status thì không hỏi)." },
  { k: "edits", label: "Tự sửa tệp", tone: "edit",
    desc: "Tự sửa tệp, chỉ hỏi trước khi chạy lệnh có thể thay đổi máy (cài gói, xóa, push…)." },
  { k: "auto", label: "Tự động", tone: "turbo",
    desc: "Không hỏi gì: Synchro tự sửa tệp và chạy lệnh để làm xong việc." },
];

/** Các nhóm model của Code: nhóm có agent / model viết code đứng trước, rồi tới model thường của hãng; trong mỗi nhóm,
 *  model riêng cho code (Grok Build, codex…) đứng trước model thường. */
export function useCodeModels() {
  const m = useModels();
  const groups = useMemo(() => {
    const gs = codeGroups(m.providers).map((p) => ({
      ...p, models: [...p.models.filter((x) => codeOnly(x.key)), ...p.models.filter((x) => !codeOnly(x.key))],
    }));
    return [...gs.filter((p) => p.code?.coding), ...gs.filter((p) => !p.code?.coding)];
  }, [m.providers]);
  return { ...m, groups };
}
// Thanh dưới của ô soạn cắt phần tràn (Prism rút gọn nhãn model khi hẹp), nên khung chọn model / quyền nằm trong đó sẽ
// bị cắt mất. Khung được gắn vào <body> như popper của bản gốc, đặt ngay trên nút mở, và mang FLOATING để cú bấm vào
// khung không bị tính là bấm ra ngoài.
function Popper({ anchor, children }: { anchor: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  const [at, setAt] = useState<{ left: number; bottom: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (r) setAt({ left: Math.max(8, Math.min(r.left, innerWidth - 348)), bottom: innerHeight - r.top + 8 });
    };
    place();
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => { removeEventListener("resize", place); removeEventListener("scroll", place, true); };
  }, [anchor]);
  if (!at) return null;
  return createPortal(
    <div data-radix-popper-content-wrapper="" {...{ [FLOATING]: "" }} className="cs-pop" style={at}>{children}</div>,
    document.body,
  );
}
const groupName = (p: ProviderInfo) => (p.code?.on ? p.code.agent ?? p.name : p.name);

function ModelMenu({ model, setModel, say }: {
  model: string; setModel: (k: string) => void; say: (m: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [effort, setEffort] = usePref("codeEffort", "auto");
  const { groups, allowed, loaded, effort: caps } = useCodeModels();
  const ref = useClickAway(() => setOpen(false));
  const kind = groups.find((p) => p.models.some((x) => x.key === model))?.kind;
  const auto = effort === "auto";
  const eff = clampEffort(isEffort(effort) ? effort : "medium", effortCap(caps, model), kind);
  useEffect(() => { setActiveEffort(auto ? "auto" : eff); }, [eff, auto]);
  useEffect(() => { if (open) refreshModels(); }, [open]);
  const pick = (k: string) => {
    if (k !== AUTO && !allowsModel(allowed, k)) {
      say(tr("Quản trị viên chưa cho phép tài khoản của bạn dùng model này"));
      return;
    }
    setModel(k); setOpen(false);
  };
  const none = loaded && !groups.length;
  const levels = ["auto", ...effortsFor(kind)];
  return (
    <div ref={ref} className="cs-pop-anchor">
      <button type="button" data-testid="model-selector-trigger" className="cs-chip" aria-haspopup="menu"
        aria-expanded={open} onClick={() => setOpen(!open)}>
        <span data-notr>{none ? tr("Chưa có model") : tr(modelName(model || AUTO))}</span>
        {!(model === AUTO && auto) && <span className="cs-muted">{tr(EFFORT_NAME[auto ? "auto" : eff])}</span>}
        <I.Chevron size={13} />
      </button>
      {open && (
        <Popper anchor={ref}><div className="agy-overlay cs-overlay">
          <div data-testid="model-selector-panel" role="menu" className="cs-menu">
            {!loaded && <div className="cs-menu-note" role="status">{tr("Đang tải danh sách model…")}</div>}
            {none && <div className="cs-menu-note">{tr("Chưa kết nối model nào")}</div>}
            {!none && (
              <div role="menuitem" tabIndex={0} data-testid="model-selector-item" data-selected={model === AUTO}
                className="cs-mi" onClick={() => pick(AUTO)} onKeyDown={(e) => e.key === "Enter" && pick(AUTO)}>
                <span>{tr("Tự động")}</span>
                <em>
                  {tr("Ưu tiên agent và model viết code: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất")}
                </em>
                {model === AUTO && <I.Check size={14} />}
              </div>
            )}
            {groups.map((p) => (
              <div key={p.id} className="cs-mgroup" role="group" aria-label={groupName(p)}>
                <div className="cs-mgroup-h" data-notr>{groupName(p)}</div>
                {(() => {
                  const note = codeNote(p, p.models.some((x) => codeOnly(x.key)));
                  return note && <div className="cs-mgroup-note">{note}</div>;
                })()}
                {p.models.map((x) => {
                  const ok = allowsModel(allowed, x.key);
                  return (
                    <div key={x.key} role="menuitem" tabIndex={0} data-testid="model-selector-item"
                      data-selected={model === x.key} aria-disabled={!ok} className="cs-mi"
                      onClick={() => pick(x.key)} onKeyDown={(e) => e.key === "Enter" && pick(x.key)}>
                      <span data-notr>{x.name}</span>
                      {model === x.key && <I.Check size={14} />}
                    </div>
                  );
                })}
              </div>
            ))}
            {!none && (
              <div data-testid="model-selector-effort-group" className="cs-effort" role="radiogroup"
                aria-label={tr("Mức nỗ lực")}>
                <div data-testid="model-selector-effort-header" className="cs-mgroup-h">{tr("Mức nỗ lực")}</div>
                <div data-testid="model-selector-effort-group-row" className="cs-effort-row">
                  {levels.map((k) => (
                    <button key={k} type="button" role="radio" data-testid="model-selector-effort-option"
                      aria-checked={auto ? k === "auto" : k === eff} onClick={() => setEffort(k)}>
                      {tr(EFFORT_NAME[k])}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div></Popper>
      )}
    </div>
  );
}

function PermMenu({ mode, setMode, bypass }: { mode: PermMode; setMode: (m: PermMode) => void; bypass: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useClickAway(() => setOpen(false));
  const cur = PERMS.find((p) => p.k === mode) ?? PERMS[0];
  return (
    <div ref={ref} className="cs-pop-anchor">
      <button type="button" data-testid="permissions-selector-trigger" data-ag-perm-mode={cur.tone} className="cs-chip"
        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {mode === "ask" ? <I.Shield size={14} /> : mode === "edits" ? <I.Pencil size={14} /> : <I.Rocket size={14} />}
        <span>{tr(cur.label)}</span><I.Chevron size={13} />
      </button>
      {open && (
        <Popper anchor={ref}>
          <div data-testid="permissions-menu" role="menu" className="cs-menu cs-perm">
            {PERMS.filter((p) => p.k !== "auto" || bypass).map((p) => (
              <div key={p.k} role="menuitemradio" tabIndex={0} aria-checked={p.k === mode} data-perm-tone={p.tone}
                className="cs-mi" onClick={() => { setMode(p.k); setOpen(false); }}
                onKeyDown={(e) => { if (e.key === "Enter") { setMode(p.k); setOpen(false); } }}>
                <span>{tr(p.label)}</span><em>{tr(p.desc)}</em>
                {p.k === mode && <I.Check size={14} />}
              </div>
            ))}
          </div>
        </Popper>
      )}
    </div>
  );
}

export function Composer({ busy, onSend, onSteer, onStop, model, setModel, mode, setMode, bypass, say, home }: {
  busy: boolean; onSend: (t: string) => boolean; onSteer: (t: string) => Promise<boolean>; onStop: () => void;
  model: string; setModel: (k: string) => void; mode: PermMode; setMode: (m: PermMode) => void; bypass: boolean;
  say: (m: string) => void; home?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(true);
  useEffect(() => { if (home) box.current?.focus(); }, [home]);
  const take = () => {
    const el = box.current;
    const t = (el?.innerText ?? "").trim();
    return { el, t };
  };
  const submit = async () => {
    const { el, t } = take();
    if (!t || !el) return;
    if (busy) {
      if (await onSteer(t)) { el.textContent = ""; setEmpty(true); }
      return;
    }
    if (onSend(t)) { el.textContent = ""; setEmpty(true); }
  };
  const hint = busy ? tr("Nhắn thêm vào việc đang làm…") : tf("Giao việc cho {name}…", { name: codeSpaceName() });
  return (
    <div className="ag-composer-shell cs-composer">
      <div data-testid="agent-input-box">
        <div className="surface-composer">
          <div className="surface-composer-card">
            <div ref={box} role="combobox" aria-expanded={false} aria-label={hint} contentEditable="plaintext-only"
              suppressContentEditableWarning data-placeholder={hint} data-empty={empty} className="cs-editor"
              onInput={(e) => setEmpty(!(e.currentTarget.textContent ?? "").trim())}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                void submit();
              }} />
            <div className="agy-composer-footer" data-testid="input-box-bottom-toolbar">
              {/* Nút model nằm hai lớp div.flex như bản gốc: nút mở menu đặt thẳng trong ô đầu tiên bị Prism coi là nút
                  thêm ngữ cảnh tròn 28px. */}
              <div className="cs-foot-l">
                <div className="flex">
                  <div className="flex"><ModelMenu model={model} setModel={setModel} say={say} /></div>
                </div>
              </div>
              <PermMenu mode={mode} setMode={setMode} bypass={bypass} />
              <span className="cs-flex" />
              {busy && !empty && (
                <button type="button" data-testid="cs-steer-button" className="cs-send"
                  aria-label={trc("Nhắn thêm", "codeSpace")}
                  onClick={() => void submit()}><I.Arrow size={16} /></button>
              )}
              {busy ? (
                <button type="button" data-testid="input-cancel-button" className="cs-send cs-stop"
                  aria-label={tr("Dừng")} onClick={onStop}><I.Stop size={14} /></button>
              ) : (
                <button type="button" data-testid="send-button" className="cs-send" aria-label={tr("Gửi")}
                  disabled={empty} onClick={() => void submit()}><I.Arrow size={16} /></button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
