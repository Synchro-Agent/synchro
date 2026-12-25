"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Bước chạy trên máy Mac trong một lượt: tên việc theo ngôn ngữ đang dùng, và ảnh trước / sau của app hay trang web mà
// agent đã tự xem. Xem lại được ở mọi nơi mở phiên, không chỉ trong app.
import "./macsteps.css";
import { deskLabelEn } from "../../../shared/desktop/steps";
import type { AStep, ToolStep } from "../../agentui";
import { isEn, tr, trc } from "../../i18n";

/** Nhãn máy chủ gửi về ("Đọc tệp a.ts"): giao diện tiếng Anh thì dịch tên việc, giữ nguyên đường dẫn. */
export const macText = (s: string) => (isEn() ? deskLabelEn(s) ?? s : s);
/** Nhãn của bước chạy trên máy ("Dựng bằng Xcode"); rỗng khi không phải công cụ trên máy. */
export const macLabel = (t: ToolStep) => (t.summary && deskLabelEn(t.summary) ? macText(t.summary) : "");
/** Tên của một bước chưa có tên riêng: nhãn của công cụ trên máy, không có thì tên công cụ. */
export const macName = (t: ToolStep) => macLabel(t) || tr(t.name);

const LOOK = new Set(["sim_screenshot", "preview_look"]);
/** Ảnh cuối agent tự xem khi làm xong, kèm ảnh đầu lượt của cùng thứ đó nếu đã khác đi. */
export function MacShots({ steps }: { steps: AStep[] }) {
  const all = steps.filter((s): s is ToolStep => s.k === "tool" && LOOK.has(s.name) && !!s.image && s.ok !== false);
  const last = all.at(-1);
  if (!last) return null;
  const first = all.find((s) => s.name === last.name)!;
  const show = first.image === last.image ? [last] : [first, last];
  return (
    <div className="cdk-shots" data-testid="cdk-shots">
      {show.map((s) => {
        const name = s === last ? trc("Sau khi sửa", "ảnh") : trc("Lúc đầu", "ảnh");
        return (
          <figure key={s.id}>
            <img src={`data:image/jpeg;base64,${s.image}`} alt={show.length > 1 ? name : tr("Ảnh chụp màn hình")} />
            {show.length > 1 && <figcaption>{name}</figcaption>}
          </figure>
        );
      })}
    </div>
  );
}
