/** Giữ các địa chỉ blob đang có trình phát dùng: mỗi lần gọi đưa danh sách còn dùng, địa chỉ nào rời danh sách mới bị
 *  thu hồi. Thu hồi ngay lúc chọn tệp mới từng làm hỏng trình phát của kết quả cũ vẫn đang hiện. */
export function blobKeep() {
  let live: string[] = [];
  return (urls: (string | null | undefined)[]) => {
    const now = [...new Set(urls.filter((x): x is string => !!x))];
    for (const u of live) if (!now.includes(u)) URL.revokeObjectURL(u);
    live = now;
  };
}
