// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hai chỗ chữ của Prism phải nói đúng việc xảy ra trên Levitate, qua đường Prism đã chừa sẵn, không sửa tệp Prism:
//   - menu chuột phải trên đường dẫn: "Hiện trong thư mục" và "Mở bằng ứng dụng mặc định" là việc của máy có sẵn tệp;
//     trên web chúng hiện tệp trong cây tệp của khung Tệp và tải tệp về. Prism lấy chữ từ window.__agCsLocales, nên
//     bảng chữ đó được bọc lại lúc Prism đặt nó vào cửa sổ;
//   - phần tự dịch chữ chủ nhà của Prism (chỉ zh-CN, tra từ điển của ứng dụng gốc) chỉ khớp vài chữ của Levitate nên
//     giao diện thành lẫn hai thứ tiếng. Prism tự nhường khi thẻ html cho biết chủ nhà đã có bản dịch riêng
//     (data-translated, host-i18n-runtime.js); chọn hẳn "Bật" trong cài đặt của Prism thì nó vẫn dịch.
// Hàm không dùng gì ngoài tham số w vì mã của nó còn được chép nguyên vào <script> đầu tài liệu.

type Words = Record<string, unknown>;
type Locales = { getUiStrings?: (lang?: string) => Words };

export function installHostWords(w: Window) {
  const page = w as unknown as { __agCsLocales?: Locales };
  const had = Object.getOwnPropertyDescriptor(page, "__agCsLocales");
  if (had && had.set) return;
  const reveal: Record<string, string> = {
    "zh-CN": "在文件树中显示", "zh-TW": "在檔案樹中顯示", en: "Show in file tree", ja: "ファイルツリーに表示",
    ko: "파일 트리에서 보기", es: "Mostrar en el árbol de archivos", fr: "Afficher dans l’arborescence",
    de: "Im Dateibaum anzeigen", tr: "Dosya ağacında göster", vi: "Hiện trong cây tệp",
  };
  const save: Record<string, string> = {
    "zh-CN": "下载文件", "zh-TW": "下載檔案", en: "Download file", ja: "ファイルをダウンロード", ko: "파일 다운로드",
    es: "Descargar archivo", fr: "Télécharger le fichier", de: "Datei herunterladen", tr: "Dosyayı indir",
    vi: "Tải tệp về",
  };
  const done = new WeakSet<object>();
  const wrap = function (loc: Locales | undefined) {
    if (!loc || typeof loc.getUiStrings !== "function" || done.has(loc)) return loc;
    const own = loc.getUiStrings;
    loc.getUiStrings = function (lang) {
      const id = (lang && reveal[lang] ? lang : w.document.documentElement.getAttribute("data-ag-cs-lang")) || "en";
      return Object.assign({}, own.call(loc, lang),
        { omniRevealFolder: reveal[id] || reveal.en, omniOpenExternal: save[id] || save.en });
    };
    done.add(loc);
    return loc;
  };
  let cur = wrap(page.__agCsLocales);
  Object.defineProperty(page, "__agCsLocales", { configurable: true, enumerable: true,
    get: function () { return cur; }, set: function (v) { cur = wrap(v); } });
  w.document.documentElement.setAttribute("data-translated", "");
}

/** Cho <script> đầu tài liệu của /code: chạy trước mọi script Prism mà daemon đặt cho tab. */
export const HOST_WORDS_BOOT = `(${installHostWords.toString()})(window);`;
