"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hướng dẫn dùng Levitate (7 thẻ như khung Code cũ: Bắt đầu, Chế độ, Lệnh & @, Phím tắt, Code & chạy thử, Ngữ cảnh, Bảo
// mật), mở từ menu ⋮ của ô soạn và bảng lệnh ⌘K. Hộp thoại của Prism (.agy-dialog), thẻ bằng
// .agy-aux-tab, khối nội dung bằng .agy-tip-card, phím bằng .agy-shortcut-keycap.
import { useState, type ReactNode } from "react";
import * as I from "../icons";
import { tf, tr, trc, trs } from "../i18n";
import { SLASH } from "../devtools";
import { useDesk } from "../desktop/bridge";
import { Dialog } from "./attach";
import { toMiddle } from "./strip";
import { codeSpaceName } from "./name";

type Tab = "start" | "modes" | "cmd" | "keys" | "run" | "ctx" | "safe";
const TABS: { k: Tab; l: string; i: ReactNode }[] = [
  { k: "start", l: "Bắt đầu", i: <I.Rocket size={14} /> },
  { k: "modes", l: "Chế độ", i: <I.Layers size={14} /> },
  { k: "cmd", l: "Lệnh & @", i: <I.Slash size={14} /> },
  { k: "keys", l: "Phím tắt", i: <I.Keyboard size={14} /> },
  { k: "run", l: "Code & chạy thử", i: <I.Play size={14} /> },
  { k: "ctx", l: "Ngữ cảnh", i: <I.Folder size={14} /> },
  { k: "safe", l: "Bảo mật", i: <I.Shield size={14} /> },
];
const KEYS: [string, string][] = [
  ["↵", "Gửi tin nhắn"], ["Shift ↵", "Xuống dòng"], ["⌘ ↵", "Gửi ở chế độ nghiêm ngặt (chỉ trả về code)"],
  ["↵", "Khi agent đang làm: nhắn thêm vào việc đang làm"], ["⌘ ↵", "Khi agent đang làm: gửi sau khi lượt xong"],
  ["⌘ K", "Đang bôi chọn code: Inline Edit · Không: bảng lệnh nhanh"], ["⌘ Shift C", "Sao chép code block cuối cùng"],
  ["⌘ Shift ⌫", "Bỏ mọi tệp đính kèm"], ["Alt ↑ ↓", "Nhảy giữa các tin nhắn của bạn"], ["Tab", "Dùng câu gợi ý"],
  ["Esc", "Đóng bảng / menu đang mở"],
];

// Thẻ của từng mục: tiêu đề (tên chế độ giữ nguyên), nội dung một câu hay nhiều câu (mỗi câu một khóa dịch); n: câu
// có tên không gian ({name}).
// web: thẻ nói về thứ chỉ có trong ứng dụng, kèm đường tới trang tải; trong ứng dụng thì không cần.
type CardDef = { i: ReactNode; t: string; raw?: true; d: string | string[]; n?: true; web?: true };
const CARDS: Partial<Record<Tab, CardDef[]>> = {
  start: [
    { i: <I.Chat2 size={15} />, t: "1. Mô tả việc cần làm",
      d: ["Gõ vào ô soạn, ↵ để gửi, Shift ↵ để xuống dòng.", "Bấm một gợi ý ở màn phiên mới để điền sẵn câu."] },
    { i: <I.Clip size={15} />, t: "2. Đính kèm ngữ cảnh",
      d: "Nút + để thêm tệp, thư mục, .zip hay log lỗi; kéo thả hoặc dán thẳng vào ô soạn cũng được." },
    { i: <I.Play size={15} />, t: "3. Xem và chạy kết quả", n: true,
      d: "{name} làm trong workspace riêng: sửa tệp, chạy lệnh, mở Xem trước, Terminal, Tệp ở đầu khung." },
    { i: <I.GitHub size={15} />, t: "Repo GitHub",
      d: "Bấm GitHub dưới ô soạn để kết nối và clone repo vào phiên; bấm tên nhánh để tạo hoặc chuyển nhánh." },
    { i: <I.Monitor size={15} />, t: "Thư mục trên máy của bạn", web: true,
      d: ["Synchro Desktop mở thẳng một thư mục trên máy Mac, chạy lệnh và Terminal ngay ở đó.",
        "Ứng dụng còn duyệt từng đoạn thay đổi, làm trên bản sao riêng của nhánh và chạy app iPhone bằng Xcode."] },
    { i: <I.Sliders size={15} />, t: "Luật dự án",
      d: "Menu ⋮ của ô soạn → Luật dự án: chọn bộ công cụ có sẵn hoặc tự viết luật riêng, gắn vào mọi yêu cầu." },
  ],
  modes: [
    { i: <I.Flow size={15} />, t: "Tự động",
      d: "Tự lập kế hoạch khi việc lớn, viết code khi việc đã rõ, gỡ lỗi khi gặp lỗi, chuyển qua lại trong một lượt." },
    { i: <I.Layers size={15} />, t: "Plan", raw: true,
      d: "Chỉ phân tích cấu trúc và lập kế hoạch từng bước, không viết code dài." },
    { i: <I.Code size={15} />, t: "Code", raw: true, d: "Sinh code hoàn chỉnh, chạy được, kèm ghi chú ngắn." },
    { i: <I.Alert size={15} />, t: "Debug", raw: true,
      d: "Đọc kỹ lỗi và log, nêu giả thuyết nguyên nhân rồi mới đề xuất cách sửa." },
    { i: <I.Enter size={15} />, t: "Chế độ nghiêm ngặt",
      d: "⌘ ↵ để gửi: chỉ trả lời đúng yêu cầu bằng code, không giải thích thừa." },
    { i: <I.Shield size={15} />, t: "Quyền",
      d: "Hỏi trước, Tự sửa tệp hay Tự động: chọn ở ô soạn cho từng phiên, mặc định ở Cài đặt." },
  ],
  run: [
    { i: <I.Code size={15} />, t: "Tên tệp và so sánh", d: ["Tên tệp lấy từ dòng // filepath:.",
      "Mỗi code block có sao chép, tải về, so sánh với lượt trước, Chấp nhận / Từ chối thay đổi."] },
    { i: <I.Layers size={15} />, t: "Ghép code tự động",
      d: "Đoạn // ... existing code ... được ghép vào tệp gốc; Bung đoạn code bị ẩn để xem đầy đủ." },
    { i: <I.Play size={15} />, t: "Chạy ngay",
      d: "HTML/JS trong khung xem trước · Python bằng Pyodide · Node bằng WebContainer · hoặc sandbox máy chủ." },
    { i: <I.Wrench size={15} />, t: "Auto-Fix", raw: true,
      d: "Chạy lỗi thì thanh Auto-Fix nhờ sửa và chạy lại, tối đa 3 lần." },
    { i: <I.Pencil size={15} />, t: "Bôi chọn code",
      d: "Bôi chọn trong code block để Giải thích, Inline Edit (⌘ K) hoặc Báo lỗi dòng này, kèm số dòng." },
    { i: <I.Terminal size={15} />, t: "Khung bên phải",
      d: ["Các nút ở đầu khung mở Xem trước, Thay đổi, Terminal và Tệp; nút + của khung mở thêm Trình duyệt.",
        "Kéo mép để đổi độ rộng, nút phóng to để xem rộng."] },
    { i: <I.Compare size={15} />, t: "Xem lại thay đổi",
      d: "Khung Thay đổi cho biết từng lượt hay cả phiên đã sửa những dòng nào, kể cả khi lượt đó đã tự commit." },
    { i: <I.Globe size={15} />, t: "Đưa lên web",
      d: ["Nút Đưa lên web ở cuối lượt hoặc trong menu ⋮ cho trang bạn làm một địa chỉ riêng để gửi đi.",
        "Bạn xem trước đúng bản sẽ công khai, chọn ai mở được, cập nhật hay gỡ xuống lúc nào cũng được."] },
    { i: <I.Connect size={15} />, t: "Chia sẻ phiên",
      d: "Đường dẫn chỉ đọc tới hội thoại và code đã đổi, có hạn; khóa và đường dẫn riêng trên máy được che trước." },
    { i: <I.Grid size={15} />, t: "Xem dữ liệu",
      d: "Khung Dữ liệu mở bảng SQLite, Postgres, MySQL của dự án để xem, lọc và tải CSV, không bao giờ ghi vào." },
  ],
  ctx: [
    { i: <I.Gauge size={15} />, t: "Thanh ngữ cảnh",
      d: "Vòng tròn ở ô soạn cho biết ngữ cảnh đã dùng bao nhiêu; gần đầy thì bấm Làm gọn phiên." },
    { i: <I.Folder size={15} />, t: "Tệp ngữ cảnh",
      d: "Bật, tắt, ghim từng tệp đã đính kèm để tiết kiệm token; bảng tổng quan của phiên cũng liệt kê chúng." },
    { i: <I.Branch size={15} />, t: "Nhánh hội thoại",
      d: "Sửa một tin đã gửi để tạo nhánh mới, chuyển qua lại bằng ‹ 1/2 ›." },
    { i: <I.Chat2 size={15} />, t: "Nhắn thêm khi đang chạy",
      d: "Tin gửi lúc agent đang làm được ghép vào việc đó, không dừng nó. Chỉ nút Dừng mới dừng." },
  ],
  safe: [
    { i: <I.ShieldCheck size={15} />, t: "Che thông tin bí mật",
      d: "Khóa API, mã truy cập, mật khẩu được thay bằng <REDACTED_KEY_N> trước khi gửi, chỉ hiện lại trên máy bạn." },
    { i: <I.Package size={15} />, t: "Kiểm tra gói",
      d: "Gói npm, pip, cargo trong câu trả lời được kiểm tra có tồn tại để phát hiện gói giả." },
    { i: <I.Clip size={15} />, t: "Dán nhiều dòng", d: "Dán hơn 15 dòng thì thành thẻ gọn kèm gợi ý hành động." },
    { i: <I.Globe size={15} />, t: "Trang web",
      d: "Trình duyệt của Synchro hỏi trước khi dùng trang mới; quản lý trang được phép và bị chặn ở Cài đặt." },
  ],
};

// Bộ chuyển nhánh ‹ 1/2 › trong câu là một cụm: dấu cách không ngắt dòng để không rơi dấu › xuống dòng dưới.
const whole = (s: string) => s.replace(/‹ (\S+) ›/g, "‹\u00a0$1\u00a0›");

function Card({ c, name }: { c: CardDef; name: string }) {
  return (
    <div className="agy-tip-card cs-g-card">
      <b className="cs-g-t">{c.i}{c.raw ? c.t : tr(c.t)}</b>
      <p className="cs-muted">{Array.isArray(c.d) ? trs(...c.d) : c.n ? tf(c.d, { name }) : whole(tr(c.d))}
        {c.web && <>{" "}<a href="/download" target="_blank" rel="noreferrer">{tr("Tải ứng dụng")}</a></>}</p>
    </div>
  );
}
const Kbd = ({ k }: { k: string }) => (
  <span className="cs-g-keys">
    {k.split(" ").map((x, i) => <kbd key={i} className="agy-shortcut-keycap">{x}</kbd>)}</span>
);

export function Guide({ onClose }: { onClose: () => void }) {
  const [t, setT] = useState<Tab>("start");
  const name = codeSpaceName(), desk = useDesk();
  return (
    <Dialog label={tf("Hướng dẫn dùng {name}", { name })} onClose={onClose} wide>
      <div className="cs-g" data-testid="cs-guide">
        <div className="cs-g-tabs cs-strip" role="tablist">
          {TABS.map((x) => (
            <button key={x.k} type="button" role="tab" aria-selected={t === x.k} className="agy-aux-tab cs-aux"
              data-testid={`cs-guide-${x.k}`}
              onClick={(e) => { setT(x.k); toMiddle(e.currentTarget); }}>{x.i}{tr(x.l)}</button>
          ))}
        </div>
        <div className="cs-g-body" role="tabpanel" key={t}>
          {CARDS[t]?.filter((c) => !c.web || !desk).map((c) => <Card key={c.t} c={c} name={name} />)}
          {t === "cmd" && <>
            <div className="agy-tip-card cs-g-card">
              <b className="cs-g-t"><I.Slash size={15} />{trc("Lệnh /", "codeSpace")}</b>
              {SLASH.map((x) => <div key={x.cmd} className="cs-g-line cs-g-cmd"><code>{x.cmd}</code>
                <span className="cs-muted">{tr(x.desc)}</span></div>)}
            </div>
            <div className="agy-tip-card cs-g-card">
              <b className="cs-g-t"><I.Search size={15} />{tr("Nhắc đến @")}</b>
              <div className="cs-g-line cs-g-cmd"><code>@Codebase</code><span className="cs-muted">
                {tr("Tự chọn các hàm, lớp liên quan nhất trong tệp đã đính kèm.")}</span></div>
              <div className="cs-g-line cs-g-cmd"><code>@Docs</code><span className="cs-muted">
                {tr("Dán URL tài liệu, Synchro tải nội dung về làm ngữ cảnh.")}</span></div>
              <div className="cs-g-line cs-g-cmd"><code data-notr>@{trc("tệp", "codeSpace")}</code>
                <span className="cs-muted">{tr("Nhắc đến một tệp, thư mục hay hàm trong ngữ cảnh.")}</span></div>
            </div>
            <p className="cs-muted cs-small">{tr("↑ ↓ để chọn, Tab hoặc ↵ để chèn vào ô soạn.")}</p>
          </>}
          {t === "keys" && (
            <div className="cs-g-keylist">
              {KEYS.map(([k, d]) => <div key={k + d} className="cs-g-line"><Kbd k={k} /><span>{tr(d)}</span></div>)}
              <p className="cs-muted cs-small">{tr("Trên Windows và Linux dùng Ctrl thay cho ⌘.")}</p>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
