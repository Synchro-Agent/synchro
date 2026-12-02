"use client";
// Hàng trên cùng của cửa sổ Synchro Desktop (chỉ có trong app, cửa sổ không có thanh tiêu đề): một dải cao --top-row
// trải hết bề ngang, kéo được cửa sổ, đèn giao thông của macOS nổi ở đầu trái. Ngay sau đèn là Lùi / Tới (lịch sử điều
// hướng trong app; chủ dự án chốt hai nút này chỉ có trên desktop: trình duyệt đã có sẵn). Thanh trên của từng màn
// (thanh trên chung, Code, Speech, Bộ não) nằm đúng trên dải này, chừa chỗ cho đèn và hai nút. Toàn màn hình không có
// đèn: dải ẩn đi, trang trở lại như trên web, còn Lùi / Tới vào đầu thanh trên của màn (DeskNavInline). Không gắn
// ⌘[ / ⌘]: Bộ não dùng hai phím đó cho lịch sử ghi chú; màn có lịch sử riêng cho hai nút mượn qua ui/navstep.ts.
// CSS của app (hàng trên cùng, chỗ chừa cho đèn, vùng kéo cửa sổ) đi cùng tệp này: chỉ app tải nó.
import "../styles/desktop.css";
import { useEffect, useState } from "react";
import { tr } from "../i18n";
import * as I from "../icons";
import { useNavStep } from "../navstep";

/** Navigation API của Chromium (Electron có sẵn): biết lùi / tới được không mà không đoán từ history.length. */
type NavApi = {
  canGoBack: boolean;
  canGoForward: boolean;
  addEventListener(t: "currententrychange", f: () => void): void;
  removeEventListener(t: "currententrychange", f: () => void): void;
};
const navApi = (): NavApi | null => (window as unknown as { navigation?: NavApi }).navigation ?? null;

function useHistoryNav(): { back: boolean; fwd: boolean } {
  const [s, setS] = useState({ back: false, fwd: false });
  useEffect(() => {
    const n = navApi();
    if (!n) return;
    let live = true;
    const read = () => { if (live) setS({ back: n.canGoBack, fwd: n.canGoForward }); };
    read();
    // Router của Next ghi lịch sử (pushState) ngay trong useInsertionEffect, và sự kiện này bắn đồng bộ trong lời gọi
    // đó: đổi state ngay lúc ấy thì React báo lỗi, nên đọc lại sau khi React vẽ xong.
    const later = () => queueMicrotask(read);
    n.addEventListener("currententrychange", later);
    return () => {
      live = false;
      n.removeEventListener("currententrychange", later);
    };
  }, []);
  return s;
}

function DeskNav({ className }: { className: string }) {
  const nav = useHistoryNav();
  const step = useNavStep();
  const back = tr("Quay lại");
  const fwd = tr("Tiến tới");
  const canBack = !!step?.canBack || nav.back;
  const canFwd = !!step?.canFwd || nav.fwd;
  return (
    <div className={className} role="group" aria-label={tr("Điều hướng trong app")} data-notr>
      <button type="button" className="icon-btn dr-btn" disabled={!canBack}
        onClick={() => (step?.canBack ? step.back() : history.back())} aria-label={back} data-tip={back}>
        <I.ChevronL size={17} /></button>
      <button type="button" className="icon-btn dr-btn" disabled={!canFwd}
        onClick={() => (step?.canFwd ? step.fwd() : history.forward())} aria-label={fwd} data-tip={fwd}>
        <I.ChevronR size={17} /></button>
    </div>
  );
}

export function DeskRow() {
  return <div className="deskrow"><DeskNav className="dr-nav" /></div>;
}

/** Lùi / Tới ở đầu thanh trên của màn, chỉ hiện khi cửa sổ toàn màn hình (CSS: ui/styles/desktop.css). */
export function DeskNavInline() {
  return <DeskNav className="dr-nav dr-inline" />;
}
