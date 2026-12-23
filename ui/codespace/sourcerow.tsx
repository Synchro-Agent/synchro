"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Dòng "Giấy phép" ở mục Giao diện của hộp thoại Cài đặt: Levitate là phần mềm tự do, nên người dùng phải thấy được
// giấy phép, tác giả gốc và nơi lấy mã nguồn của đúng phần đó. Địa chỉ và tên giấy phép ở shared/spacename.ts.
import * as I from "../icons";
import { tf, trc } from "../i18n";
import { CODE_SPACE_LICENSE, CODE_SPACE_SOURCE } from "../../shared/spacename";
import { codeSpaceName } from "./name";

export function SourceRow() {
  return (
    <div className="cs-setdlg-row" data-testid="cs-source-row">
      <div className="cs-setdlg-row-t">
        <span data-k="t">{tf("Giấy phép {license}", { license: CODE_SPACE_LICENSE })}</span>
        <span data-k="d">{tf("Giao diện {name} dựa trên Obsidian Prism của RMvdesi: phần mềm tự do, không bảo hành.",
          { name: codeSpaceName() })}</span>
      </div>
      <div className="cs-setdlg-ctl">
        <a className="cs-setdlg-btn" href={CODE_SPACE_SOURCE} target="_blank" rel="noreferrer">
          {trc("Mã nguồn", "codeSpace")}<I.External size={12} /></a>
      </div>
    </div>
  );
}
