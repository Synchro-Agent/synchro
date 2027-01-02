// Ảnh người dùng chọn thì đặt vào đâu trong dự án và viết vào mã thế nào. Không đọc đĩa.
const dirOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));

/** Chỗ đặt ảnh mới: nơi trang đã để ảnh, không thì thư mục images cạnh trang; dự án có máy chủ dev (page rỗng) thì vào
 *  public. ref: đường dẫn viết vào mã cho một tệp nằm ở đó. */
export function imagePlace(page: string, pages: { path: string }[]): { dir: string; ref: (path: string) => string } {
  if (page) {
    const top = dirOf(page), up = top ? `${top}/` : "";
    const had = pages.find((p) => /\.(?:png|jpe?g|webp|avif|gif|svg)$/i.test(p.path) && p.path.startsWith(up)
      && p.path !== page);
    return { dir: had ? dirOf(had.path) || "." : `${up}images`, ref: (p) => p.slice(up.length) };
  }
  const pub = pages.find((p) => /(?:^|\/)public\//.test(p.path))?.path;
  const root = pub ? pub.slice(0, pub.lastIndexOf("public/") + 7) : "public/";
  return { dir: root.slice(0, -1), ref: (p) => `/${p.startsWith(root) ? p.slice(root.length) : p}` };
}
