// Một lần chạy của Autopilot đã dùng những gì: đếm từ nhật ký bước của lượt (chữ máy chủ ghi, server/chat/tools.ts
// describe), lưu gọn cùng kết quả lúc xong vì nhật ký chỉ giữ 7 ngày. Lưu loại và số lần, không lưu câu: giao diện ghép
// câu theo ngôn ngữ đang dùng.
// Hàm thuần, dùng chung cho máy chủ, giao diện và kiểm thử.

export type StepKind =
  | "search" | "read" | "chrome" | "browser" | "code" | "command" | "file" | "image" | "brain" | "skill" | "connector"
  | "artifact" | "ask" | "tool";
/** n: số lần dùng; name: tên connector ("Google Sheets"). */
export type Used = { k: StepKind; n: number; name?: string };

const BROWSER = new RegExp("^(?:mở|đóng|chuyển|xem các tab|quay lại trang|tới trang sau|tải lại trang|đọc trang$|đọc chữ "
  + "trên trang|tìm “|chụp màn hình|bấm|rê chuột|gõ “|nhấn|chọn|cuộn trang|kéo thả|tải tệp|đọc tệp .* vừa tải|xem các "
  + "tệp đã tải|chặn (?:quyền|trang)|cho trang|chờ trang|trả lời hộp thoại|chạy javascript|xem log|làm .*thao tác|dùng "
  + "trình duyệt)");
const HEADS: [StepKind, RegExp][] = [
  ["chrome", /chrome của bạn/], ["ask", /đề xuất|autopilot/], ["search", /^tìm trên web/],
  ["read", /^đọc trang(?: web)?[: ].*[./]/], ["skill", /skill|^mở thư viện/], ["code", /^chạy (?:code|script)/],
  ["image", /^(?:tạo|sửa|tìm) ảnh/], ["brain", /^nhớ lại|bộ não/], ["artifact", /artifact|^dựng bản/],
  ["command", /^chạy (?:lệnh|kiểm thử)|^(?:git|gh|npm) /], ["browser", /^trình duyệt:/], ["browser", BROWSER],
  ["file", /tệp|thư mục|^(?:sửa|ghi) |^tìm "/],
];
/** Loại của một bước, đọc từ chữ của nó. Không nhận ra thì là "tool". */
export function stepKind(text: string): { k: StepKind; name?: string } {
  const s = text.replace(/^Đang\s+/i, "").trim(), low = s.toLowerCase();
  const conn = /^dùng ([^:·]{2,40}?)(?: ·|:)/i.exec(s);
  if (conn) return { k: "connector", name: conn[1].trim() };
  return { k: HEADS.find(([, re]) => re.test(low))?.[0] ?? "tool" };
}

/** Gộp các bước thành vài mục, theo thứ tự dùng lần đầu. */
export function usedOf(events: { kind: string; text: string }[]): Used[] {
  const out: Used[] = [];
  for (const e of events) {
    if (e.kind !== "tool") continue;
    const { k, name } = stepKind(e.text), had = out.find((x) => x.k === k && x.name === name);
    if (had) had.n++; else out.push({ k, n: 1, ...(name ? { name } : {}) });
  }
  return out.slice(0, 12);
}
