// Tệp nào thuộc phần GPL-3.0 của Levitate (Obsidian Prism và phần nối viết cho nó), một danh sách duy nhất cho
// tools/export-levitate.mjs (dựng repo công khai) và tests/api/levitate-boundary.test.mjs (Synchro không nhập tệp nào
// trong danh sách). Mọi tệp ngoài danh sách là mã đóng của Synchro. Thêm tệp mới cho Levitate thì đặt vào một thư mục
// đã có ở đây, hoặc thêm một dòng.

/**
 * Người giữ bản quyền phần nối, in trong NOTICE của repo công khai. Chủ sở hữu CHƯA CHỌN tên này: để trống thì xuất
 * dừng lại. Điền tên người hoặc tên công ty thật, đúng như muốn mọi người đọc thấy.
 */
export const COPYRIGHT_HOLDER = "";

/** [đường dẫn, mô tả cho FILES.md]. Kết thúc bằng "/" là cả thư mục, bằng "*" là mọi tệp bắt đầu như vậy. */
export const GPL_PATHS = [
  ["vendor/obsidian-prism/", "Obsidian Prism, server side (upstream + Vietnamese)"],
  ["vendor/PRISM.sha256", "hashes of that tree"],
  ["vendor/README.md", "origin and modifications of that tree"],
  ["public/code-space/", "Obsidian Prism, page side; layout adapter CSS; self-hosted OFL fonts"],
  ["ui/codespace/", "adapter, page: the host shell that Prism decorates"],
  ["app/code/", "adapter: the /code page"],
  ["app/api/code/prism/", "adapter: HTTP routes of the transport"],
  ["server/prism*", "adapter, server: daemon process, transport, bridges"],
  ["server/codeprism.ts", "adapter, server: one daemon process per account"],
  ["shared/prism*", "adapter: conversation ids, owner of the browser usage cache"],
  ["tools/prism-vi/", "rebuilds the Vietnamese addition from an upstream clone"],
  ["tests/prism-vendor/", "upstream suites on the vendored tree"],
  ["tests/api/code-prism-vendor.test.mjs", "integrity of the server tree"],
  ["tests/api/code-space.test.mjs", "integrity of the page tree"],
];

export const under = (f, p) =>
  (p.endsWith("*") ? f.startsWith(p.slice(0, -1)) : p.endsWith("/") ? f.startsWith(p) : f === p);
export const isGpl = (f) => GPL_PATHS.some(([p]) => under(f, p));

/** Tệp của upstream (nguyên văn, hoặc upstream + bản dịch có ghi chú): không thêm dòng SPDX của mình vào đó. */
export const isUpstream = (f) =>
  /^(vendor\/obsidian-prism|public\/code-space\/prism|tests\/prism-vendor\/ported)\//.test(f);

/**
 * Tệp không phải mã (không mang được dòng SPDX) đã xem và biết là của phần GPL. Tệp khác loại này nằm trong một thư mục
 * GPL có thể là ghi chép nội bộ đặt nhầm chỗ, nên bản xuất dừng lại cho tới khi có người thêm nó vào đây.
 */
export const isPlain = (f) => ["vendor/README.md", "vendor/PRISM.sha256", "public/code-space/README.md",
  "public/code-space/PRISM.sha256", "ui/codespace/README.md"].includes(f)
  || /^public\/code-space\/fonts\/(OFL-\w+\.txt|[\w-]+\.woff2)$/.test(f)
  || /^tools\/prism-vi\/data\/[\w.-]+\.(json|txt)$/.test(f);

/** Hai cây chép từ upstream và danh sách mã băm của chúng: [danh sách, thư mục]. */
export const MANIFESTS = [
  ["vendor/PRISM.sha256", "vendor/obsidian-prism"],
  ["public/code-space/PRISM.sha256", "public/code-space/prism"],
];
