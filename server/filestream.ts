// Gửi một tệp trên đĩa thành thân phản hồi, đọc tới đâu gửi tới đó (video, âm thanh, tệp lớn, có Range).
// Không dùng Readable.toWeb: người xem tua video hay đóng trang đúng lúc đoạn kế tiếp đang chờ đọc thì nó vẫn ghi vào luồng
// đã đóng, thành lỗi không ai bắt ("Controller is already closed") của cả tiến trình đang chạy lượt của mọi người.
import "server-only";
import fs from "node:fs";

export function fileStream(file: string, range: { start?: number; end?: number } = {}): ReadableStream<Uint8Array> {
  const src = fs.createReadStream(file, range), it = src[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    // Lỗi đọc (tệp vừa bị xóa) và lần ghi sau khi đã hủy đều nằm trong promise của pull: luồng tự báo lỗi cho bên nhận.
    async pull(ctl) {
      const n = await it.next();
      if (n.done) ctl.close();
      else ctl.enqueue(n.value as Uint8Array);
    },
    cancel() { src.destroy(); },
  });
}
