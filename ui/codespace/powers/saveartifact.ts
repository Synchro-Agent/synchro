// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hai chiều giữa Artifacts và workspace: một tệp của phiên thành artifact (CSS, JS và hình đi cùng được nhúng vào, vì
// artifact là một tệp đứng riêng), và một artifact thành tệp của phiên.
import { artFileName, type ArtType } from "../../../shared/artifacts";
import { tr } from "../../i18n";
import { json, WsError, wsOp, type FileNow } from "../../wsclient";
import { pathUrl, siteApi } from "../studio/api";

const MAX = 400_000;
const TYPES: Record<string, ArtType> = { html: "html", htm: "html", jsx: "react", tsx: "react", svg: "svg",
  md: "markdown",
  markdown: "markdown", mmd: "mermaid", d2: "d2" };
const ext = (p: string) => /\.([\w]+)$/.exec(p)?.[1].toLowerCase() ?? "";
const local = (u: string | null): u is string => !!u && !/^(?:[a-z][\w+.-]*:|\/\/|#|data:)/i.test(u);

/** Đường dẫn trong workspace của một địa chỉ ghi trong trang page. */
const near = (page: string, u: string) => decodeURIComponent(new URL(u, `http://x/${page}`).pathname).slice(1);
const asData = (b: Blob) => new Promise<string>((ok, bad) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result));
  r.onerror = () => bad(r.error);
  r.readAsDataURL(b);
});

/** Nhúng CSS, JS, hình của trang vào chính trang. missing: tệp không nhúng được (không có, hay quá lớn). */
async function inline(page: string, html: string, get: (path: string) => Promise<Blob>) {
  const doc = new DOMParser().parseFromString(html, "text/html"), missing: string[] = [];
  let size = html.length;
  const one = async (el: Element, attr: string, put: (b: Blob) => Promise<void>) => {
    const u = el.getAttribute(attr);
    if (!local(u)) return;
    const path = near(page, u);
    try {
      const b = await get(path), n = attr === "src" && el.tagName !== "SCRIPT" ? b.size * 1.37 : b.size;
      if (size + n > MAX) { missing.push(path); return; }
      size += n;
      await put(b);
    } catch (e) {
      console.warn("[code-space] không nhúng được", path, e);
      missing.push(path);
    }
  };
  for (const el of doc.querySelectorAll('link[rel~="stylesheet"][href]')) await one(el, "href", async (b) => {
    const st = doc.createElement("style");
    st.textContent = await b.text();
    el.replaceWith(st);
  });
  for (const el of doc.querySelectorAll("script[src]")) await one(el, "src", async (b) => {
    // Chuỗi đóng thẻ nằm trong mã sẽ cắt đôi trang.
    el.textContent = (await b.text()).replace(/<\/script/gi, "<\\/script");
    el.removeAttribute("src");
  });
  for (const el of doc.querySelectorAll("img[src]"))
    await one(el, "src", async (b) => el.setAttribute("src", await asData(b)));
  return { html: `<!doctype html>\n${doc.documentElement.outerHTML}`, missing };
}

/**
 * Lưu một tệp của phiên thành artifact. text: nội dung đang có trong tay (thư mục trên máy Mac, máy chủ không đọc
 * được); không có thì đọc từ workspace. Lỗi ném ra mang câu đọc được cho người dùng.
 */
export async function saveAsArtifact(o: { sid: number; path: string; text?: string; title?: string;
  /** Tệp đi cùng trang khi nội dung không nằm trong workspace; tên là đường dẫn tính từ gốc thư mục. */
  files?: File[] }): Promise<{ id: string; title: string; missing: string[] }> {
  const type = TYPES[ext(o.path)] ?? "code", name = o.path.split("/").pop() ?? o.path;
  const base = o.text === undefined ? await siteApi.base(o.sid) : "";
  const get = async (path: string): Promise<Blob> => {
    if (o.files) {
      const f = o.files.find((x) => x.name === path);
      if (!f) throw new Error(path);
      return f;
    }
    const r = await fetch(pathUrl(base, path));
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.blob();
  };
  let content = o.text ?? await (await get(o.path)).text(), missing: string[] = [];
  const named = type === "html" ? /<title[^>]*>([^<]{1,200})<\/title>/i.exec(content)?.[1].trim() : "";
  if (type === "html" && (base || o.files)) ({ html: content, missing } = await inline(o.path, content, get));
  if (!content.trim()) throw new Error(tr("Tệp này chưa có nội dung."));
  if (content.length > MAX) throw new Error(tr("Tệp quá lớn để thành artifact (tối đa 400 KB)."));
  const title = (o.title || named || name).slice(0, 200);
  const { ids } = await json<{ ids: (string | null)[] }>(await fetch("/api/artifacts", { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify({ conv: `code-${o.sid}`, items: [{
      ident: o.path.replace(/[^\w.-]+/g, "-").slice(-80), title, type,
      lang: type === "code" ? ext(o.path) || null : null,
      content }] }) }));
  if (!ids[0]) throw new Error(tr("Chưa lưu được artifact. Hãy thử lại."));
  return { id: ids[0], title, missing };
}

type Art = { title: string; type: ArtType; lang: string | null; versions: { content: string }[] };
export async function readArtifact(id: string): Promise<{ name: string; text: string }> {
  const { artifact: a } = await json<{ artifact: Art }>(await fetch(`/api/artifacts/${encodeURIComponent(id)}`));
  return { name: artFileName(a), text: a.versions.at(-1)!.content };
}
/** Chép artifact vào workspace của phiên, không ghi đè tệp trùng tên mà khác nội dung. Trả về đường dẫn đã ghi. */
export async function copyArtifact(sid: number, a: { name: string; text: string }): Promise<string> {
  const dot = a.name.lastIndexOf("."), stem = a.name.slice(0, dot), tail = a.name.slice(dot);
  for (let i = 1; i < 50; i++) {
    const path = i === 1 ? a.name : `${stem}-${i}${tail}`;
    const now = await wsOp<FileNow>("read", sid, { path }).catch((e: unknown) => {
      if (e instanceof WsError && e.message === "Không tìm thấy tệp") return null;
      throw e;
    });
    if (now?.content === a.text) return path;
    if (now) continue;
    await wsOp("write", sid, { path, content: a.text, base: "" });
    return path;
  }
  throw new Error(tr("Workspace đã có quá nhiều tệp cùng tên này."));
}
