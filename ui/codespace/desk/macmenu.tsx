"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Menu "Thêm" của thanh thư mục: khung Màn hình máy Mac (điều khiển ứng dụng) và máy chủ MCP cục bộ của phiên, bật tắt
// theo từng phiên. Cài và gỡ máy chủ vẫn ở Cài đặt → Connectors.
import { useCallback, useEffect, useState } from "react";
import * as I from "../../icons";
import { tf, tr } from "../../i18n";
import { desk } from "../../desktop/bridge";
import type { DeskPlugin } from "../../../shared/desktop/protocol";
import { DeskMenu } from "./menu";

export function MacMenu({ chat, screen, say, close }: { chat: string | null; screen: boolean;
  say: (m: string) => void; close: () => void }) {
  const [list, setList] = useState<DeskPlugin[] | null>(null);
  const load = useCallback(() => {
    const d = desk();
    if (!d || !chat) { setList([]); return; }
    d.plugins(chat).then(setList, (e: unknown) => {
      console.warn("[code-space] máy chủ MCP:", e);
      setList([]);
    });
  }, [chat]);
  useEffect(() => {
    load();
    return desk()?.mcp.onChange(load);
  }, [load]);
  const flip = (p: DeskPlugin) => {
    setList((l) => l?.map((x) => (x.id === p.id ? { ...x, on: !p.on } : x)) ?? l);
    desk()?.setPlugin(chat!, p.id, !p.on).catch((e: unknown) => {
      console.warn("[code-space] bật máy chủ MCP:", e);
      say(tr("Chưa đổi được, hãy thử lại"));
      load();
    });
  };
  return (
    <DeskMenu close={close} right>
      {screen && (
        <button type="button" role="menuitem" className="cdk-item"
          onClick={() => { close(); desk()?.togglePanel("computer"); }}>
          <I.Monitor size={15} />{tr("Màn hình máy Mac")}</button>
      )}
      <div className="cdk-info">{!list ? tr("Đang tải…") : list.length ? tr("Máy chủ MCP trên máy")
        : tr("Chưa có máy chủ MCP trên máy. Thêm ở Cài đặt → Connectors.")}</div>
      {list?.map((p) => (
        <button key={p.id} type="button" role="menuitemcheckbox" aria-checked={p.on} className="cdk-item cdk-plug"
          title={p.error} onClick={() => flip(p)}>
          <I.Package size={15} /><span className="cdk-t" data-notr>{p.name}</span>
          <span className="cdk-note">{p.error ? tr("Lỗi") : tf("{n} công cụ", { n: p.tools })}</span>
          <span className="cdk-sw" aria-hidden /></button>
      ))}
    </DeskMenu>
  );
}
