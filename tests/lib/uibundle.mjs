// Đóng gói thành phần giao diện thật (ui/*.tsx) cho Chrome ẩn mà không cần máy chủ Next: dùng webpack đi kèm Next và
// TypeScript của dự án, nên bài kiểm bấm đúng nút, chạy đúng mã của ứng dụng, chỉ có các API là do bài kiểm đóng vai.
// Dùng: const b = await bundleUi(`import { X } from "./ui/x"; …`); phát b.dir ở /b/ rồi nạp /b/main.js;
// xong gọi b.remove().
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const root = process.cwd();
const R = createRequire(path.join(root, "package.json"));

/** Chạy webpack với cấu hình chung cộng `more`; lỗi dịch thì dọn `dir` rồi ném. */
async function pack(dir, more) {
  const W = R("next/dist/compiled/webpack/webpack");
  W.init();
  const { webpack } = W;
  const compiler = webpack({
    mode: "production",
    devtool: false,
    context: root,
    // UIB_CACHE=<thư mục>: giữ phần đã dịch cho lần sau, để chạy đi chạy lại một bài thử không dịch lại cả giao diện.
    cache: process.env.UIB_CACHE ? { type: "filesystem", cacheDirectory: process.env.UIB_CACHE } : false,
    optimization: { minimize: false },
    performance: { hints: false },
    resolve: { extensions: [".tsx", ".ts", ".mjs", ".js", ".json"], modules: [path.join(root, "node_modules")] },
    module: { rules: [{ test: /\.(tsx?|css)$/, loader: path.join(root, "tests/lib/tsloader.cjs") }] },
    ...more(webpack),
  });
  const remove = () => rmSync(dir, { recursive: true, force: true });
  const stats = await new Promise((y, n) => compiler.run((e, s) => (e ? n(e) : y(s))));
  if (stats.hasErrors()) {
    remove();
    throw new Error(stats.toString({ all: false, errors: true }).slice(0, 4000));
  }
  return remove;
}

export async function bundleUi(entry) {
  // Ngoài repo: node_modules có thể là liên kết tới bản dùng chung của một thư mục làm việc khác.
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "synchro-uib-")));
  // Tệp vào nằm trong thư mục tạm; đường dẫn "./ui/…" của nó tính từ gốc repo.
  const file = path.join(dir, "entry.tsx");
  writeFileSync(
    file,
    entry.replace(/(["'])\.\/((?:ui|shared|app)\/[^"']+)\1/g, (_, q, p) => q + path.join(root, p) + q),
  );
  const remove = await pack(dir, (webpack) => ({
    entry: file,
    target: "web",
    output: { path: dir, filename: "main.js", chunkFilename: "c-[id].js", publicPath: "/b/" },
    plugins: [new webpack.DefinePlugin({ "process.env.NODE_ENV": '"production"', "process.env": "({})" })],
  }));
  return { dir, remove };
}

/**
 * Gom một tệp TypeScript của app Mac (desktop/src/…) thành một tệp CommonJS chạy được bằng node, trả đường dẫn của
 * nó. Không dùng esbuild của app Mac: máy CI chỉ cài gói của thư mục gốc.
 */
export async function bundleNode(entry) {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "synchro-nodeb-")));
  const remove = await pack(dir, () => ({
    entry: path.join(root, entry),
    target: "node",
    externals: { electron: "commonjs electron" },
    output: { path: dir, filename: "main.cjs", library: { type: "commonjs2" } },
  }));
  return { file: path.join(dir, "main.cjs"), remove };
}
