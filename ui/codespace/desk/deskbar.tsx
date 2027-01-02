"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phần của Levitate chỉ có trong Synchro Desktop: dải kéo cửa sổ với Lùi / Tới (DeskFrame) và thanh ngữ cảnh của phiên
// trên máy Mac (DeskBar). Phiên mở một thư mục trên máy thì mọi lượt chạy trong thư mục đó, bằng shell của người dùng;
// không mở thì chạy trên đám mây như trên web. Nội dung tệp không đi qua trang.
import "./codedesk.css";
import { useEffect, useLayoutEffect } from "react";
import * as I from "../../icons";
import { getLang, tf, tr, trc, useLangVer } from "../../i18n";
import { desk, useDeskFolders } from "../../desktop/bridge";
import { useDeskCompose } from "../../desktop/compose";
import { DeskRow } from "../../desktop/deskrow";
import { ChipRow, type Chip } from "../frame/chips";
import { addCommands } from "../frame/commands";
import { cloudChip, type BarProps, useRepoChips } from "../frame/contextbar";
import { deskPalette } from "../frame/palette";
import { Sum } from "../frame/headtools";
import { hostTheme, useHostTheme } from "../hosttheme";
import { projectChip } from "../powers/projectchip";
import { openShip } from "../ship/open";
import { keepArt } from "../studio/open";
import { ShipChip } from "../ship/shiphost";
import { MacMenu } from "./macmenu";
import { MenuItem } from "./menu";
import { useCode, useFolder } from "./usefolder";

/** Đứng ở gốc trang một lần: dải kéo, báo cho app phiên và giao diện đang mở, nhận tin từ khung của app. */
export function DeskFrame({ sid, ask, seed }: {
  sid: number | null; ask: (text: string) => void; seed: (text: string) => void;
}) {
  const langVer = useLangVer();
  const chat = sid === null ? null : `code-${sid}`;
  // Đổi sáng tối hay bảng màu của Prism thì các khung của app đổi theo ngay, không chờ sang phiên khác.
  const theme = useHostTheme();
  // Layout effect: app phải biết phiên đang mở trước khi khung bên phải xin đặt khung của app vào trang.
  useLayoutEffect(() => {
    const t = hostTheme();
    const tell = (palette?: ReturnType<typeof deskPalette>) => desk()?.setView({ chat,
      lang: getLang() === "en" ? "en" : "vi", theme: t === "auto" ? "system" : t, ...(palette ? { palette } : {}) });
    const first = deskPalette();
    tell(first);
    let last = JSON.stringify(first);
    const later = () => {
      const p = deskPalette(), sig = JSON.stringify(p);
      if (sig !== last) { last = sig; tell(p); }
    };
    let raf = 0;
    const mo = new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(later); });
    mo.observe(document.documentElement, { attributes: true,
      attributeFilter: ["data-ag-cs-theme", "data-ag-cs-palette", "data-theme", "data-ag-cs-style"] });
    // Bảng màu của Prism tới sau trang vài trăm mili giây.
    const t1 = setTimeout(later, 1500), t2 = setTimeout(later, 5000);
    // Nhịp đang chờ của lần trước mang giao diện cũ: bỏ đi, không thì nó đè lên tin vừa gửi.
    return () => { mo.disconnect(); cancelAnimationFrame(raf); clearTimeout(t1); clearTimeout(t2); };
  }, [chat, langVer, theme]);
  // Chỉ nhận tin dành cho đúng phiên đang mở: người dùng có thể đã sang phiên khác ngay sau khi bấm ở khung.
  useDeskCompose((c) => {
    if (!chat || c.chat !== chat) return;
    if (c.ship !== undefined) return openShip(c.ship ? { path: c.ship } : {});
    if (c.keep) return keepArt({ ...c.keep, files: c.files });
    if (!c.text) return;
    if (c.send) ask(c.text);
    // Khung của app chỉ gợi ý câu hỏi (bảng dữ liệu): điền vào ô soạn, người dùng tự gửi.
    else if (!c.files.length && !c.folder) seed(c.text);
  });
  return <DeskRow />;
}

/** Số dòng đổi trong thư mục trên máy, cạnh nút Thay đổi ở đầu khung. */
export function MacSum({ chat }: { chat: string }) {
  const code = useCode(chat, useDeskFolders(chat));
  return code?.files ? <Sum add={code.add} del={code.del} /> : null;
}

export function DeskBar(p: BarProps) {
  const { c, used, create } = p;
  const f = useFolder({ sid: c.sid, used, busy: c.busy, create, say: c.say });
  const repo = useRepoChips(p);
  const { folder, code, away, lock } = f;
  const then = (close: () => void, run: () => void) => () => { close(); run(); };
  // Cùng việc với chip thư mục, cho bảng lệnh ⌘K và nút + của ô soạn.
  useEffect(() => addCommands("desk-folder", () => (lock ? [] : [{ t: tr("Mở thư mục trên máy"),
    d: tr("Levitate làm việc ngay trong thư mục đó"), k: "desk-folder", f: f.pick }])));
  const chips: Chip[] = [];
  if (folder) {
    chips.push({ k: "folder", cls: "cdk-main", icon: <I.Folder size={14} />, text: folder.name, raw: true,
      title: folder.path, menu: (close) => <>
        <div className="cdk-info" data-notr>{folder.tree?.from ?? folder.path}</div>
        {/* App bản cũ chưa có lệnh mở Finder: không hiện mục bấm vào không làm gì. */}
        {!!desk()?.revealFolder && <MenuItem icon={<I.Icon name="FolderOpen" size={15} />} label={tr("Mở trong Finder")}
          onPick={then(close, f.reveal)} />}
        <MenuItem icon={<I.FolderPlus size={15} />} label={trc("Mở thư mục khác", "phiên")} off={lock}
          desc={used ? tr("ở phiên mới") : undefined} onPick={then(close, f.pick)} />
        <MenuItem icon={<I.X size={15} />} label={tr("Ngắt kết nối")} off={lock} onPick={then(close, f.cut)} />
      </> });
    if (code?.git && desk()?.code) {
      const t = folder.tree;
      chips.push({ k: "branch", cls: "cdk-branch", icon: <I.Branch size={14} />, raw: !t, title: code.branch,
        text: t ? trc("Bản riêng", "phiên") : code.branch || "HEAD", menu: (close) => <>
          <div className="cdk-info">{t
            ? tf("Đang sửa trong bản riêng, nhánh {b}. Thư mục gốc chưa đổi.", { b: t.branch })
            : tr("Tách một bản riêng để Levitate sửa mà không đụng tới thư mục gốc.")}</div>
          {t ? <>
            <MenuItem icon={<I.Merge size={15} />} label={trc("Nhập về", "bản riêng")} off={lock}
              onPick={then(close, () => f.tree("merge"))} />
            <MenuItem icon={<I.X size={15} />} label={tr("Bỏ bản riêng")} off={lock}
              onPick={then(close, () => f.tree("drop"))} />
          </> : <MenuItem icon={<I.Branch size={15} />} label={tr("Tách bản riêng")} off={lock}
            onPick={then(close, () => f.tree("on"))} />}
        </> });
    }
    chips.push({ k: "place", cls: "cdk-place", icon: <I.Monitor size={14} />, text: tr("Máy Mac này"),
      menu: () => <>
        <div className="cdk-info">{tr("Levitate đọc, sửa tệp và chạy lệnh ngay trên máy này, trong thư mục của phiên.")}
        </div>
        <MacMenu chat={f.chat} say={c.say} /></> });
  } else {
    chips.push({ k: "folder", cls: "cdk-main cdk-pick", icon: <I.FolderPlus size={14} />, off: lock,
      text: away ? tr("Chọn lại thư mục") : trc("Mở thư mục", "phiên"), run: f.pick });
    chips.push(...repo.chips, cloudChip(p));
  }
  chips.push(...projectChip(c));
  if (f.pending) chips.push({ k: "pending", cls: "cdk-pending", extra: true, icon: <I.Icon name="ShieldCheck" size={14} />,
    text: tf("{n} việc chờ duyệt", { n: f.pending }), run: () => desk()?.showApprovals() });
  const note = folder ? (code?.error ? tr(code.error) : undefined)
    : away ? tf(away.kind === "other" ? "{name} nằm trên máy Mac khác" : "Máy này mất quyền với {name}",
      { name: away.name }) : undefined;
  return <><ChipRow chips={chips} note={note}><ShipChip c={c} /></ChipRow>{repo.dialogs}</>;
}
