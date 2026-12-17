// Lưu trễ cho ô gõ từng chữ: gom các lần gõ liền nhau thành một lần lưu, lần sau chờ lần trước xong để chữ cũ không về
// sau mà đè chữ mới. flush: lưu ngay phần còn chờ (rời ô, đóng trang chép lời).
export function lateSave<T>(save: (v: T) => Promise<unknown>, ms = 600) {
  let timer: ReturnType<typeof setTimeout> | undefined, next: { v: T } | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  const flush = () => {
    clearTimeout(timer);
    if (!next) return chain;
    const { v } = next;
    next = null;
    chain = chain.then(() => save(v));
    return chain;
  };
  return { push: (v: T) => { next = { v }; clearTimeout(timer); timer = setTimeout(flush, ms); }, flush };
}
