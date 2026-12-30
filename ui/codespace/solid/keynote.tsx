// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hỏi trước khi đưa khóa đã ẩn ra khỏi trình duyệt để điền vào tệp mà lượt vừa rồi viết.
import { useState } from "react";
import { tf, trc } from "../../i18n";
import * as I from "../../icons";
import type { KeyAsk } from "./keys";

export function KeyNote({ ask, onAnswer }: { ask: KeyAsk; onAnswer: (fill: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const pick = (fill: boolean) => { setBusy(true); onAnswer(fill); };
  return (
    <div className="agy-callout cs-wsnote cs-keynote" role="group" data-testid="cs-key-note">
      <I.Alert size={15} />
      <span className="cs-flex">
        {tf("{files} cần khóa đã ẩn. Điền khóa thật vào tệp trong workspace?", { files: ask.files.join(", ") })}</span>
      <button type="button" className="cs-chip" disabled={busy} onClick={() => pick(true)}>
        {trc("Điền khóa", "codeSpace")}</button>
      <button type="button" className="cs-chip" disabled={busy} onClick={() => pick(false)}>
        {trc("Để trống", "codeSpace")}</button>
    </div>
  );
}
