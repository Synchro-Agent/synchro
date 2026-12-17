// Chữ trong ô soạn tin khi đọc chính tả: lời nghe được ghi tiếp sau chữ có sẵn, câu tạm được thay dần cho tới khi chốt.
// Người dùng vẫn gõ được trong lúc đọc và trong gần một giây sau khi bấm dừng (hãng còn gửi câu cuối): chữ họ tự gõ,
// tự sửa không bao giờ bị lời nghe được ghi đè.
export type Dictated = { partial: (cur: string, t: string) => string; commit: (cur: string, t: string) => string };

const gap = (s: string) => (s.trim() ? s.trimEnd() + " " : "");

/** Mỗi hàm nhận chữ đang có trong ô và trả về chữ mới. commit: câu đã chốt; partial: câu đang nghe dở ("" là hết). */
export function dictate(): Dictated {
  // shown: đúng chữ lần trước ghi vào ô ("" là chưa ghi gì); khác chữ đang có là người dùng vừa gõ hay sửa.
  // mid: trong ô đang có một câu nghe dở.
  let base = "", said = "", shown = "", mid = false;
  const edited = (cur: string) => !shown || !cur.startsWith(shown);
  const restart = (cur: string) => { base = gap(cur); said = ""; shown = cur; };
  const put = (cur: string, t: string) => {
    // Gõ thêm ở cuối: giữ phần đó ở sau lời đang nghe.
    const extra = cur.slice(shown.length);
    shown = base + said + t;
    mid = !!t;
    return shown + extra;
  };
  return {
    partial: (cur, t) => {
      if (edited(cur)) {
        // Sửa hay xóa ngay trong câu đang nghe dở: để yên ô của họ, câu đó ghi vào sau khi chốt.
        if (!t || mid) { mid &&= !!t; return cur; }
        restart(cur);
      }
      return put(cur, t);
    },
    commit: (cur, t) => {
      if (edited(cur)) restart(cur);
      said += t + " ";
      return put(cur, "");
    },
  };
}
