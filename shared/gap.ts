/** Lượt xong mà còn thiếu thứ câu trả lời nói tới. files: tệp model nói đã tạo nhưng không có; art: artifact viết dở
 *  hay trống; cut: câu trả lời bị cắt vì quá dài. Máy chủ gửi kèm kết quả lượt (server/chat/delivery.ts). */
export type Gap = { files?: string[]; art?: string; cut?: boolean };

/** Lời báo cho người dùng: khóa từ điển kèm giá trị chèn vào. */
export function gapSay(g: Gap): { key: string; vars: Record<string, string> }[] {
  return [
    ...(g.files?.length ? [{ vars: { list: g.files.join(", ") },
      key: "Model nói đã có {list} nhưng Synchro không nhận được tệp đó. Nhắn “tạo lại tệp” hoặc đổi model." }] : []),
    ...(g.art ? [{ vars: { title: g.art },
      key: "“{title}” chưa viết xong. Nhắn “làm nốt” để model hoàn thành." }] : []),
    ...(g.cut ? [{ vars: {},
      key: "Câu trả lời dừng giữa chừng vì quá dài. Nhắn “viết tiếp” để đọc phần còn lại." }] : []),
  ];
}
/** Lời báo tiếng Việt thành một đoạn, cho nơi chỉ chứa được chữ (dòng kết quả Autopilot). */
export const gapText = (g: Gap) => gapSay(g)
  .map(({ key, vars }) => key.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "")).join("\n");
/** Lời báo trong lịch sử gửi model. Artifact dở phải gửi lại trọn: phần viết tiếp nằm ở một câu trả lời khác thì không
 *  ghép được. */
export const gapNote = (g: Gap) => gapText(g) + (g.art ? " Làm nốt thì gửi trọn artifact đó, cùng identifier." : "");
/** Dữ liệu từ mạng: chỉ nhận đúng dạng. */
export function parseGap(v: unknown): Gap | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const files = Array.isArray(o.files) ? o.files.filter((f): f is string => typeof f === "string").slice(0, 6) : [];
  const g: Gap = { ...(files.length ? { files } : {}), ...(typeof o.art === "string" && o.art ? { art: o.art } : {}),
    ...(o.cut === true ? { cut: true } : {}) };
  return Object.keys(g).length ? g : undefined;
}
