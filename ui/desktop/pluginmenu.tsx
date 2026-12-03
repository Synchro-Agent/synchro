// Menu con "Plugins" của nút + (chỉ trong Synchro Desktop): máy chủ MCP cục bộ và tiện ích .mcpb đã cài trên máy, công
// tắc theo đoạn chat, số công cụ, lỗi; cuối menu mở Connectors → Nâng cao → Trên máy này trong Cài đặt của Synchro.
"use client";
import "../styles/desktop-compose.css";
import { useEffect, useState } from "react";
import * as I from "../icons";
import { tf, tr } from "../i18n";
import type { DeskPlugin } from "../../shared/desktop/protocol";
import { useApp } from "../store";
import { askLocalMcp, desk } from "./bridge";

export function PluginMenu({ chat, onBack, onClose,
  say }: { chat: string; onBack: () => void; onClose: () => void; say: (m: string) => void }) {
  const app = useApp();
  const [list, setList] = useState<DeskPlugin[] | null>(null);
  const [err, setErr] = useState(false);
  const load = () => {
    const d = desk();
    if (!d) return;
    setErr(false);
    d.plugins(chat).then(setList).catch((e: unknown) => {
      console.warn("[desk] plugins:", e);
      setErr(true);
      setList([]);
    });
  };
  useEffect(load, [chat]);
  const flip = (p: DeskPlugin) => {
    const d = desk();
    if (!d) return;
    setList((l) => l?.map((x) => (x.id === p.id ? { ...x, on: !p.on } : x)) ?? l);
    d.setPlugin(chat, p.id, !p.on).catch((e: unknown) => {
      console.warn("[desk] setPlugin:", e);
      say("Chưa đổi được plugin, hãy thử lại");
      load();
    });
  };
  return (
    <div className="menu cm-fly" role="menu">
      <button className="menu-item cm-back" onClick={onBack}><I.ChevronL size={16} />{tr("Plugin trên máy")}</button>
      <div className="cm-list">
        {list === null ? <div className="cm-empty"><span className="art-spin sm" /></div>
          : err ? (
            <div className="cm-empty cm-err">
              <span>{tr("Không tải được")}</span><span className="cm-dot">·</span>
              <button className="cn-link" onClick={load}>{tr("Thử lại")}</button>
            </div>)
            : !list.length ? <div className="cm-empty">{tr("Chưa cài máy chủ MCP hay tiện ích nào trên máy này")}</div>
              : list.map((p) => (
                <div key={p.id} className="menu-item cm-conn desk-plugin">
                  <I.Package size={18} />
                  <span className="cv-ell" data-notr>{p.name}</span>
                  {p.error ? <span className="cm-cnt cm-dup" title={p.error}>{tr("Lỗi")}</span>
                    : <span className="cm-cnt">{tf("{n} công cụ", { n: p.tools })}</span>}
                  <button className={`toggle ${p.on ? "on" : ""}`} role="switch" aria-checked={p.on}
                    aria-label={`${p.on ? tr("Tắt") : tr("Bật")} ${p.name}`} onClick={() => flip(p)} />
                </div>))}
      </div>
      <hr />
      <button className="menu-item" onClick={() => { onClose(); askLocalMcp(); app.openSettings?.("Connectors"); }}>
        <I.Gear />{tr("Quản lý trong Connectors…")}
      </button>
    </div>
  );
}
