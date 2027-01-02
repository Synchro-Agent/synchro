// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phần thuần của khung workspace trong Levitate: khung soạn / chạy thử một code block (chạy bằng gì, tài liệu cho khung
// xem trước, lời nhờ Auto-Fix), độ rộng khung bên phải, tên nhánh mặc định, nhãn cài đặt. Không phụ thuộc React để kiểm
// thử được không cần trình duyệt (tests/api/levitate-session.test.mjs).

/** Khung soạn của một code block (cùng dạng với ui/devstore.ts để khung chat cũ và Levitate đọc chung). */
export type Panel = {
  name: string; lang: string; code: string; tab: "code" | "preview"; runnable: boolean; fix?: number;
};
/** Cách chạy: khung xem trước trong trang, Python bằng Pyodide, Node bằng WebContainer. */
export type Tier = "frame" | "pyodide" | "webcontainer";

const RUNNABLE = /^(html|js|javascript|py|python)$/i;
export const runnable = (lang: string) => RUNNABLE.test(lang);
/** Code cần Node thật (require, import, process, fs…) thì chạy trong WebContainer; JS thuần chạy ngay trong khung. */
export const needsNode = (code: string) => /\brequire\(|^\s*import\s.+from\s|process\.|node:|\bfs\b/m.test(code);
export function tierOf(lang: string, code: string): Tier {
  if (/^(py|python)$/i.test(lang)) return "pyodide";
  if (/^html$/i.test(lang)) return "frame";
  return needsNode(code) ? "webcontainer" : "frame";
}
/** Mở một code block trong khung soạn: bấm Chạy thử thì mở thẳng thẻ Xem trước / Chạy. */
export function panelFor(b: { lang: string; code: string; name: string; run?: boolean }): Panel {
  const r = runnable(b.lang);
  return { name: b.name, lang: b.lang, code: b.code, tab: b.run && r ? "preview" : "code", runnable: r };
}

// Lỗi trong khung xem trước báo ra ngoài qua postMessage, để thanh Auto-Fix biết mà hiện.
const HOOK = "<script>addEventListener(\"error\",e=>parent.postMessage({nx:\"err\",m:e.message},\"*\"));"
  + "const __ce=console.error;console.error=(...a)=>{parent.postMessage({nx:\"err\",m:a.join(\" \")},\"*\");__ce(...a)}"
  + "</script>";
/** Tài liệu cho khung xem trước: HTML chạy nguyên; JS in console.log ra trang trắng. */
export function previewDoc(lang: string, code: string) {
  if (/^html$/i.test(lang)) return HOOK + code;
  const safe = code.replace(/<\/script/gi, "<\\/script");
  return "<body style=\"font:13px ui-monospace,Menlo,monospace;padding:14px;color:#222\">"
    + "<pre id=\"o\" style=\"margin:0;white-space:pre-wrap\"></pre><script>const o=document.getElementById(\"o\");"
    + "const lg=(...a)=>{o.textContent+=a.map(x=>typeof x===\"object\"?JSON.stringify(x):String(x))"
    + ".join(\" \")+\"\\n\"};"
    + "console.log=lg;console.error=(...a)=>{lg(\"✖\",...a);parent.postMessage({nx:\"err\",m:a.join(\" \")},\"*\")};"
    + `try{${safe}\n}catch(e){lg("✖",e.message);parent.postMessage({nx:"err",m:e.message},"*")}</script></body>`;
}

/** Số lần Auto-Fix tối đa cho một khối (lần thứ ba lỗi nữa thì dừng, để người dùng xem). */
export const MAX_FIX = 3;
/** Lời nhờ sửa gửi đi (ẩn khỏi bong bóng: người dùng chỉ thấy dòng "Auto-Fix"). */
export const fixPrompt = (name: string, err: string, code: string) =>
  `Code trong ${name} chạy bị lỗi:\n${err}\n\nCode hiện tại:\n\`\`\`\n${code}\n\`\`\`\n`
  + "Hãy trả về bản sửa hoàn chỉnh trong một code block.";
/** Lượt Auto-Fix xong: khối chạy được cuối cùng của câu trả lời thành khung mới, đếm lần sửa. */
export function fixedPanel(blocks: { lang: string; code: string }[], n: number): Panel | null {
  const b = blocks.filter((x) => runnable(x.lang)).pop();
  if (!b) return null;
  const ext = /html/i.test(b.lang) ? "html" : /py/i.test(b.lang) ? "py" : "js";
  return { name: "fixed." + ext, lang: b.lang, code: b.code, tab: "preview", runnable: true, fix: n };
}
/** Lỗi chạy mới mà khối đang trong vòng Auto-Fix (chưa quá MAX_FIX lần) thì tự sửa tiếp. */
export const autoFixAgain = (fix: number | undefined) => (fix ?? 0) > 0 && (fix ?? 0) < MAX_FIX;

/** Độ rộng khung bên phải: không hẹp hơn 320px, chừa ít nhất 380px cho hội thoại (và bảng tổng quan nếu mở); cửa sổ nhỏ
 *  thì không quá nửa cửa sổ. */
export const clampPaneW = (w: number, view: number, rail = 0) =>
  Math.round(Math.max(320, Math.min(view - rail - 380, view <= 1100 ? view / 2 : view, w)));
export const PANE_W = 560;

const two = (n: number) => String(n).padStart(2, "0");
/** Tên nhánh gợi ý khi tạo nhánh mới: tiền tố trong Cài đặt cộng ngày hôm nay theo giờ của người dùng. */
export const branchDefault = (prefix: string, now = new Date()) =>
  `${(prefix || "synchro").replace(/\/+$/, "")}/${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
/** Tên nhánh git hợp lệ: cùng điều kiện với máy chủ (server/codegit.ts), để báo ngay khi gõ. */
export const okBranch = (b: string) => /^[A-Za-z0-9._/-]{1,100}$/.test(b) && !b.includes("..") && !b.startsWith("-");

/** Repo của phiên viết gọn cho đầu khung: owner/repo → repo. */
export const repoShort = (repo: string) => repo.split("/").pop() || repo;
