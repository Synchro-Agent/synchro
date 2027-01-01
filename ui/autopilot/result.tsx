"use client";
// Chữ và sản phẩm của một kết quả Autopilot.
import { useMemo, useState, type ReactNode } from "react";
import { artIsDeck, artKindLabel, splitArtifacts } from "../../shared/artifacts";
import { isDeck } from "../../shared/artdoc";
import { artState } from "../../shared/vfs";
import { apiFetch, statusText } from "../apierr";
import { ArtIcon } from "../artifactcard";
import { tr } from "../i18n";
import * as I from "../icons";
import { Markdown } from "../md";
import { Spinner } from "../spinner";

/** Máy chủ giữ tối đa chừng này chữ của một kết quả (server/tasks.ts keepResult): dài hơn thì artifact cuối bị cắt. */
const KEPT_TEXT = 60_000;

/** Một sản phẩm của lần chạy: bản trình bày, trang web, tài liệu. Tính năng khác lưu sản phẩm vào kết quả thì dùng
 *  chính thẻ này. action: việc làm được ngay với nó, ví dụ tải về. */
export function OutputCard({ icon, title, sub, open, action }: {
  icon: ReactNode; title: string; sub: string; open: () => void; action?: ReactNode;
}) {
  return <div className="auj-out"><button type="button" onClick={open}>{icon}
    <span className="au-tx"><b data-notr>{title}</b><span>{sub}</span></span></button>{action}</div>;
}

/** Xuất một bản trình bày trong kết quả lượt thành .pptx ở máy chủ rồi tải về: kết quả việc tự động không vào kho
 *  artifact và không có khung xem để xuất ngay trong trình duyệt. */
async function downloadPptx(run: string, ident: string) {
  const r = await apiFetch("/api/artifacts/pptx", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ run, identifier: ident }) });
  if (!r.ok) {
    // Trang lỗi của máy chủ trung gian không phải JSON: nói theo mã trạng thái.
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    throw new Error(j.error || statusText(r.status));
  }
  const blob = await r.blob();
  const a = document.createElement("a");
  a.download = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "presentation.pptx";
  a.href = URL.createObjectURL(blob);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
function Pptx({ run, ident, say }: { run: string; ident: string; say: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const get = async () => {
    if (busy) return;
    setBusy(true);
    try { await downloadPptx(run, ident); say(tr("Đã tải tệp PowerPoint")); }
    catch (e) { say(tr((e as Error).message)); } finally { setBusy(false); }
  };
  return <button type="button" className="btn sm" disabled={busy} aria-busy={busy} aria-label={tr("Tải PowerPoint")}
    onClick={() => void get()}>{busy ? <Spinner className="art-spin sm" /> : <I.Download size={14} />}
    <span data-notr>PowerPoint</span></button>;
}

const FIGURE = /^[*_~≈<>≤≥ ]*[+\-−–]?[$€£¥]?\d[\d.,\s]*(?:%|[a-zđ₫$€£¥]{1,5}|tr|tỷ|triệu|nghìn)?[*_ ]*$/i;
const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
/** Cột toàn con số mà model không nói canh bên nào thì canh phải, để so hàng trên với hàng dưới. */
export function figuresRight(text: string): string {
  const l = text.split("\n");
  let code = false;
  for (let i = 1; i < l.length; i++) {
    if (/^\s*(```|~~~)/.test(l[i])) code = !code;
    if (code || !l[i - 1].includes("|") || !/^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/.test(l[i])) continue;
    let end = i + 1;
    while (end < l.length && l[end].includes("|")) end++;
    const rows = l.slice(i + 1, end);
    // Dấu | nằm trong ô thì không đếm cột ở đây được: để nguyên bảng.
    if (!rows.length || rows.some((r) => r.includes("\\|"))) continue;
    const table = rows.map(cells);
    l[i] = `|${cells(l[i]).map((c, k) => (!c.includes(":") && table.every((r) => FIGURE.test(r[k] ?? ""))
      ? "---:" : c)).join("|")}|`;
  }
  return l.join("\n");
}

type Props = {
  run: string; text: string; say: (m: string) => void;
  /** Mở đoạn chat kết quả cùng khung xem artifact này. */
  onArt: (ident: string) => void;
};
/** Chữ như trong đoạn chat, mỗi artifact một thẻ ở đúng chỗ nó xuất hiện lần đầu. Riêng tài liệu Markdown hiện thẳng
 *  như văn bản để đọc ngay tại đây. */
export function ResultText({ run, text, say, onArt }: Props) {
  const segs = useMemo(() => splitArtifacts(text), [text]);
  const arts = useMemo(() => artState([text]), [text]);
  const cut = text.length >= KEPT_TEXT;
  // Bản vá dùng chung identifier với bản đầy đủ: chỉ bản đầy đủ mới xuất được.
  const decks = useMemo(() => new Set(segs.flatMap((s) => (
    s.kind === "art" && !s.art.patch && s.art.complete && isDeck(s.art) ? [s.art.ident] : []))), [segs]);
  return <article className="mdx auj-md">{segs.map((s, i) => {
    if (s.kind === "text") return <Markdown key={i} text={figuresRight(s.text)} say={say} />;
    const id = s.art.ident, art = arts.get(id);
    if (!art || segs.findIndex((g) => g.kind === "art" && g.art.ident === id) !== i) return null;
    if (art.type === "markdown") return <Markdown key={i} text={figuresRight(art.content)} say={say} />;
    // Bản lưu bị cắt không có nghĩa là model viết dở: đoạn chat kết quả vẫn giữ bản đầy đủ.
    const whole = cut ? { ...art, complete: true } : art;
    return <OutputCard key={i} icon={<ArtIcon type={art.type} deck={artIsDeck(whole)} size={20} />} title={art.title}
      sub={tr(artKindLabel(whole, false))} open={() => onArt(id)}
      action={decks.has(id) ? <Pptx run={run} ident={id} say={say} /> : undefined} />;
  })}</article>;
}
