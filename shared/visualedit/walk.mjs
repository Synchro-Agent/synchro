// Đi qua thư mục của dự án để biết: trang nào xem được, nội dung mã nguồn nào có thể chứa phần tử đang chọn, và thư mục
// có đổi gì không. Hàm đứng một mình: trên mây nó được gửi kèm lệnh vào workspace, trong Synchro Desktop thì tiến trình
// chính gọi thẳng. Không đọc tệp bí mật, không đi theo liên kết ra ngoài thư mục.

/** @param {typeof import("node:fs")} fs  @param {typeof import("node:path")} path  @param {string} root */
export function walker(fs, path, root) {
  const SKIP = /^(?:node_modules|bower_components|dist|build|out|vendor|coverage|venv|__pycache__|target|\..*)$/;
  const CODE = /\.(?:html?|vue|svelte|[cm]?jsx?|tsx?|css|json)$/i, BUNDLE = /\.min\.|\.d\.ts$|lock\.json$|\.bundle\./i;
  const CAP = { files: 8000, one: 400_000, all: 3_000_000 };
  const rel = (p) => path.relative(root, p).split(path.sep).join("/");
  /** Mọi tệp thường dưới dir. deep: cả thư mục dựng sẵn (dist, build), để tìm trang xem được. */
  const files = (dir, deep, max = CAP.files) => {
    const out = [], go = (d, n) => {
      let ents = [];
      try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (out.length >= max) return;
        const built = deep && /^(?:dist|build|out)$/.test(e.name);
        if (e.isDirectory()) { if (n < 12 && (built || !SKIP.test(e.name))) go(path.join(d, e.name), n + 1); }
        else if (e.isFile() && !e.name.startsWith(".")) out.push(path.join(d, e.name));
      }
    };
    go(dir, 0);
    return out;
  };
  const stat = (p) => { try { return fs.statSync(p); } catch { return null; } };
  const read = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return ""; } };
  /** Thư mục dự án chứa tệp này: nơi gần nhất có package.json, không thì thư mục gốc. */
  const home = (at) => {
    for (let d = path.dirname(path.resolve(root, at)); d.startsWith(root); d = path.dirname(d)) {
      if (d !== root && stat(path.join(d, "package.json"))) return d;
      if (d === root) break;
    }
    return root;
  };
  return {
    /** Mã nguồn có thể chứa phần tử. page: chỉ trang tĩnh (HTML, CSS). needles: chữ và lớp của phần tử; dự án lớn thì
     *  chỉ lấy tệp có một trong các chữ đó. more: vẫn còn tệp chưa lấy. */
    sources({ page = "", needles = [] } = {}) {
      const list = files(page ? home(page) : root, !!page).filter((p) => CODE.test(p) && !BUNDLE.test(p)
        && (!page || /\.(?:html?|css)$/i.test(p) || rel(p) === page));
      let more = list.length >= CAP.files;
      const sized = list.map((p) => ({ p, s: stat(p)?.size ?? 0 })).filter((f) => {
        // Tệp to thường là dữ liệu hay mã đã gộp; trang đang xem thì luôn lấy.
        if (f.s <= CAP.one || rel(f.p) === page) return true;
        if (!/\.json$/i.test(f.p)) more = true;
        return false;
      });
      const total = sized.reduce((n, f) => n + f.s, 0), all = [];
      let got = 0;
      for (const f of sized) {
        const always = rel(f.p) === page || /\.css$|(?:^|\/)package\.json$/i.test(f.p);
        if (total > CAP.all && !always && !needles.length) { more = true; continue; }
        const text = read(f.p);
        if (total > CAP.all && !always && !needles.some((n) => text.includes(n))) continue;
        got += text.length;
        if (got > CAP.all && !always) { more = true; continue; }
        all.push({ path: rel(f.p), text });
      }
      return { files: all, more };
    },
    /** Trang, ảnh, PDF xem được, mới sửa đứng trước; và lệnh chạy máy chủ dev nếu dự án cần. */
    pages() {
      const SEE = /\.(?:html?|svg|png|jpe?g|webp|avif|gif|pdf|docx|xls[xm]|csv|pptx)$/i, list = files(root, true);
      const pages = list.filter((p) => SEE.test(p)).map((p) => ({ path: rel(p), at: stat(p)?.mtimeMs ?? 0,
        size: stat(p)?.size ?? 0 })).sort((a, b) => b.at - a.at).slice(0, 200);
      const dev = [];
      for (const p of list.filter((x) => path.basename(x) === "package.json").slice(0, 12)) {
        try {
          const j = JSON.parse(read(p)), s = j.scripts ?? {}, k = ["dev", "start", "serve"].find((x) => s[x]);
          if (k) dev.push({ dir: rel(path.dirname(p)), cmd: `npm run ${k}` });
        } catch { /* package.json viết dở: không có lệnh nào để gợi ý */ }
      }
      return { pages, dev };
    },
    /** Dấu của mọi tệp quanh trang: khác đi nghĩa là có tệp vừa đổi. */
    stamp(page) {
      let n = 0, h = 7;
      for (const p of files(home(page), true, 3000)) {
        const s = stat(p);
        if (!s) continue;
        n++;
        for (const c of `${rel(p)}${s.size}${Math.round(s.mtimeMs)}`) h = (h * 31 + c.charCodeAt(0)) | 0;
      }
      return { stamp: `${n}.${h >>> 0}` };
    },
    /** Tệp đầu tiên có thật trong danh sách; thư mục thì lấy index.html của nó. */
    first(list) {
      const top = fs.realpathSync(root);
      for (const c of list) {
        const p = path.resolve(root, c);
        for (const q of [p, path.join(p, "index.html"), `${p}.html`]) {
          const s = stat(q);
          if (!s?.isFile()) continue;
          // Liên kết trỏ ra ngoài thư mục của phiên không được phục vụ.
          const real = fs.realpathSync(q);
          if (real !== top && !real.startsWith(top + path.sep)) continue;
          return { path: rel(q), real: path.relative(top, real).split(path.sep).join("/"), size: s.size };
        }
      }
      return null;
    },
  };
}
