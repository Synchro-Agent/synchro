// Model dùng iPhone hay iPad trong một lượt thì khung tự hiện cạnh đoạn chat, đúng một lần cho lượt ấy: người dùng đóng
// khung giữa chừng thì khung không bật lại ở bước sau. Đoạn chat không đang mở thì chưa tính là đã hiện, nên người dùng
// quay lại giữa lượt vẫn thấy máy ở bước kế tiếp.
export type ShowDeps = {
  viewed(): string | null;
  open(udid: string): void;
  /** Khung của đoạn chat này xem máy nào. */
  choose(chat: string, udid: string): void;
};

export class Show {
  private last = new Map<string, { turn: string; udid: string }>();
  constructor(private d: ShowDeps) {}

  /** Một bước của model trên máy udid; rỗng khi chưa có máy cụ thể (chỉ dựng cho iOS). */
  step(chat: string, turn: string, udid: string) {
    const was = this.last.get(chat);
    const open = was?.turn !== turn && chat === this.d.viewed();
    // Người dùng tự chọn máy khác để xem thì để yên, chỉ đổi khi chính model chuyển sang máy khác.
    if (udid && (open || was?.udid !== udid)) this.d.choose(chat, udid);
    this.last.set(chat, { turn: open ? turn : was?.turn ?? "", udid: udid || (was?.udid ?? "") });
    if (open) this.d.open(udid);
  }
}
