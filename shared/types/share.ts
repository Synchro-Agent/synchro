// Bản chụp đoạn chat chia sẻ công khai (server/sharesnap.ts dựng, ui/shareview.tsx hiện).
// Chỉ có kiểu (xóa khi biên dịch): mô-đun gốc xuất lại các kiểu này nên mã đang nhập từ đó không đổi.
import type { ArtType } from "../artifacts";

/** Một dòng việc của agent: đọc n tệp, chạy lệnh t, sửa n tệp, tìm, mở trang web, dùng công cụ khác; bad: việc hỏng. */
export type ShareStep = {
  v: "read" | "run" | "edit" | "find" | "web" | "tool" | "more"; n?: number; t?: string; bad?: true;
};
/** hunks trống là chỉ còn tên và số dòng; hid: tệp giữ bí mật nên không hiện nội dung; left: số dòng đã lược bớt. */
export type ShareFile = {
  path: string; state: "new" | "edit" | "gone"; add: number; del: number; hunks?: { head: string; lines: string[] }[];
  left?: number; hid?: true;
};
/** Phần riêng của phiên Levitate. Trang xem cũ không biết các loại này và bỏ qua. */
export type CodeSeg = { k: "steps"; items: ShareStep[] } | { k: "plan"; items: { t: string; done: boolean }[] }
  | { k: "ask"; q: string; a: string[] } | { k: "steer"; t: string }
  | { k: "team"; members: { role: string; name: string }[]; tasks: { t: string; name: string; ok: boolean }[] }
  | { k: "diff"; files: ShareFile[] } | { k: "file"; name: string; t: string }
  | { k: "img"; name: string; src: string };

// Từ server/sharesnap.ts.
export type ShareSeg = CodeSeg | { k: "text"; t: string } | { k: "art"; title: string; type: ArtType; lang: string | null; content: string } | { k: "old"; title: string };
export type ShareMsg = { r: "u" | "a"; segs: ShareSeg[]; files?: number; outs?: number };
// imgs: ảnh ngoài trong artifact đã được nhúng vào bản chụp (sharestore.ts); missing: số ảnh không nhúng được. Bản chụp cũ chưa có trường này được nhúng khi có người mở lần đầu.
// kind "code": bản chụp phiên Levitate (server/codeshare.ts dựng, ui/codeshareview.tsx hiện); không có là đoạn chat.
export type ShareSnap = { title: string; msgs: ShareMsg[]; imgs?: { missing: number }; kind?: "code" };

/** Tệp gửi kèm trong phiên mà người chia sẻ có thể chọn đưa vào bản chụp. */
export type ShareAtt = { id: string; name: string; img: boolean; size: number | null };
/** Bản xem trước của "Chia sẻ phiên": đúng thứ sẽ công khai. key: bấm chia sẻ là công khai bản này. hidden: số khóa đã che;
 *  files: số tệp đã đổi có trong bản này; turns: số câu trả lời. */
export type SharePreview = {
  key: string; snap: ShareSnap; hidden: number; atts: ShareAtt[]; files: number; turns: number;
};
