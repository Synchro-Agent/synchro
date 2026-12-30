"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Mục "Quyền và an toàn" của hộp thoại Cài đặt: mức mặc định của phiên mới, và Toàn quyền của máy Mac này.
import { tr, trc, trs } from "../../i18n";
import type { CodePrefs } from "../../codesync";
import { desk, useDesk } from "../../desktop/bridge";
import { useMachine } from "../../desktop/machine";
import { Badge, Card, Choice, Line, Toggle } from "../settingskit";
import { DOWNLOAD, PERM_LABEL } from "./mode";

export function PermTab({ cp, save, say }: {
  cp: CodePrefs; save: (p: Partial<CodePrefs>) => void; say: (m: string) => void;
}) {
  const mac = useMachine(null), app = useDesk();
  // Trên máy Mac, Toàn quyền có dòng riêng: nó do app bật và áp cho mọi phiên, không phải một mức nhớ ở máy chủ.
  const perms = (Object.keys(PERM_LABEL) as CodePrefs["permMode"][])
    .filter((k) => (k === "full" ? !app && cp.allowBypass : k !== "auto" || cp.allowBypass));
  const full = (on: boolean) => {
    const api = desk()?.machine;
    if (!api) return;
    (on ? api.askFull(null) : api.turnOff()).then((ok) => {
      if (on ? ok : true) say(on ? tr("Đã bật Toàn quyền trên máy này") : tr("Đã bỏ Toàn quyền trên máy này"));
    }, (e: unknown) => {
      console.warn("[code-space] đổi Toàn quyền của máy:", e);
      say(tr("Chưa đổi được, hãy thử lại"));
    });
  };
  return <>
    <Card title={tr("Quyền")}>
      {mac && (
        <Line t={tr("Toàn quyền trên máy này")}
          d={mac.granted ? trs(
            "Levitate dùng tệp, lệnh, ứng dụng, màn hình và Chrome của bạn mà không hỏi.",
            "Tạm dừng, nhật ký và nút về Tự động luôn ở trên ô soạn khi nó đang làm.")
            : trs(
              "Levitate dùng được tệp, lệnh, ứng dụng, màn hình và Chrome của bạn mà không hỏi.",
              "Bấm Bật rồi xác nhận trong cửa sổ của app.")}>
          {mac.granted && <Badge ok>{trc("Đang bật", "codeSpace")}</Badge>}
          <button type="button" className="cs-setdlg-btn" data-testid="cs-set-full" onClick={() => full(!mac.granted)}>
            {mac.granted ? tr("Bỏ toàn quyền trên máy này") : trc("Bật", "codeSpace")}</button></Line>
      )}
      <Line t={tr("Cho phép chế độ Tự động")}
        d={trs(
          "Cho phiên chạy ở chế độ Tự động:",
          "Synchro sửa tệp và chạy lệnh không hỏi.",
          "Cần cho việc tự sửa pull request khi bạn vắng mặt.")}>
        <Toggle label={tr("Cho phép chế độ Tự động")} on={cp.allowBypass} set={(v) => save({ allowBypass: v })} />
      </Line>
      <Line t={tr("Quyền mặc định")}
        d={<>{trs(
          "Hỏi trước: hỏi trước mỗi lần sửa tệp và mỗi lệnh có thể thay đổi gì đó.",
          "Tự sửa tệp: sửa thoải mái, hỏi trước các lệnh đó.",
          "Tự động: không hỏi.")}{" "}
        {mac ? tr("Dùng cho phiên không ở Toàn quyền.") : app ? tr("Cập nhật Synchro trên máy này để dùng Toàn quyền.")
          : tr("Toàn quyền: như Tự động, dùng Chrome của bạn trước và đọc trang web xong không hỏi lại.")}{" "}
        {tr("Đổi riêng cho một phiên ở ô soạn.")}
        {!app && <>{" "}{tr("Ứng dụng và màn hình cần Synchro trên máy Mac.")}{" "}
          <a href={DOWNLOAD} target="_blank" rel="noopener">{tr("Tải về")}</a></>}</>}>
        <Choice label={tr("Quyền mặc định")} value={app && cp.permMode === "full" ? "auto" : cp.permMode}
          set={(k) => save({ permMode: k })} options={perms.map((k) => [k, tr(PERM_LABEL[k])])} /></Line>
    </Card>
    <Card title={tr("An toàn và ngữ cảnh")}>
      <Line t={tr("Che thông tin bí mật")}
        d={tr("Khóa API, mã truy cập và mật khẩu được che trước khi gửi đi, rồi hiện lại trong code bạn nhận về.")}>
        <Badge ok>{trc("Luôn bật", "codeSpace")}</Badge></Line>
      <Line t={tr("Cửa sổ ngữ cảnh")}
        d={trs(
          "Tệp đính kèm và lịch sử hội thoại tính vào giới hạn của model bạn chọn.",
          "Tệp lớn được cắt còn phần liên quan nhất.")} />
    </Card>
  </>;
}
