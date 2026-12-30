"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Nội dung một tệp đang mở: trình soạn, bản so sánh, tệp nhị phân. Tệp trên đĩa đã khác bản đang sửa thì hỏi ngay trên
// đầu tệp: giữ bản của mình, lấy bản mới, hay xem hai bản cạnh nhau rồi mới quyết.
import dynamic from "next/dynamic";
import { useEffect } from "react";
import type { Monaco as MonacoApi } from "@monaco-editor/react";
import * as I from "../../icons";
import { tf, tr, trc } from "../../i18n";
import { Dialog } from "../attach";
import { useHostDark } from "../modelicon";
import {
  answerClose, baseName, compareDoc, dirty, dropDoc, editDoc, type FileDoc, isDiff, openOf, saveDoc, settle,
  useCloseAsk,
} from "./filedocs";
import { DiffLines } from "./difflines";
import { download } from "./fileops";

const Loading = () => <div className="cs-ed-load">{tr("Đang mở trình soạn…")}</div>;
const Editor = dynamic(() => import("@monaco-editor/react"), { ssr: false, loading: Loading });
const Compare = dynamic(() => import("@monaco-editor/react").then((m) => m.DiffEditor),
  { ssr: false, loading: Loading });
const LANG: Record<string, string> = {
  ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  py: "python", html: "html", css: "css", scss: "scss", json: "json", md: "markdown", go: "go", rs: "rust",
  sh: "shell", yml: "yaml", yaml: "yaml", sql: "sql", java: "java", rb: "ruby", php: "php", c: "c", cpp: "cpp",
  h: "c", xml: "xml", svg: "xml", toml: "ini", vue: "html",
};
const langOf = (p: string) => LANG[p.split(".").pop()?.toLowerCase() ?? ""] ?? "plaintext";
const EDITOR = { minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false, automaticLayout: true,
  padding: { top: 8 } };

// Trình soạn giữ bản của mỗi tệp theo địa chỉ này; hai phiên cùng có src/a.ts là hai tệp khác nhau.
const modelPath = (sid: number, path: string) => `s${sid}/${path}`;
let api: MonacoApi | null = null;
/** Bỏ bản mà trình soạn giữ của những tệp đã đóng: mở lại phải thấy tệp trên đĩa, không phải bản cũ. */
function sweep(sid: number) {
  if (!api) return;
  const uri = (p: string) => api!.Uri.parse(modelPath(sid, p)).toString();
  const keep = new Set(openOf(sid).docs.map((d) => uri(d.path))), mine = uri("");
  for (const m of api.editor.getModels()) {
    const u = m.uri.toString();
    if (u.startsWith(mine) && !keep.has(u) && !m.isAttachedToEditor()) m.dispose();
  }
}

type Say = (m: string) => void;
function Clash({ sid, d, say }: { sid: number; d: FileDoc; say: Say }) {
  const now = d.clash!, mine = dirty(d);
  const text = now.gone
    ? mine ? tr("Tệp này đã bị xóa ở nơi khác. Phần bạn đang sửa vẫn còn ở đây.") : tr("Tệp này đã bị xóa ở nơi khác.")
    : tr("Tệp đã được sửa ở nơi khác trong lúc bạn sửa.");
  return (
    <div className="cs-clash" role="alert" data-testid="cs-clash">
      <I.Alert size={15} /><span>{text}</span>
      <div className="cs-clash-b">
        {now.gone ? <>
          <button type="button" className="cs-chip" data-testid="cs-clash-theirs" onClick={() => dropDoc(sid, d.path)}>
            {trc("Đóng tệp", "codeSpace")}</button>
          <button type="button" className="cs-chip" data-primary data-testid="cs-clash-mine"
            onClick={() => void settle(sid, d.path, true, say)}>{tr("Lưu lại tệp này")}</button>
        </> : <>
          {now.content !== undefined && !now.truncated && (
            <button type="button" className="cs-chip" data-testid="cs-clash-compare" aria-pressed={!!d.compare}
              onClick={() => compareDoc(sid, d.path, !d.compare)}>
              {d.compare ? tr("Thôi so sánh") : trc("So sánh", "codeSpace")}</button>
          )}
          <button type="button" className="cs-chip" data-testid="cs-clash-theirs"
            onClick={() => void settle(sid, d.path, false, say)}>{tr("Lấy bản mới")}</button>
          <button type="button" className="cs-chip" data-primary data-testid="cs-clash-mine"
            onClick={() => void settle(sid, d.path, true, say)}>{tr("Giữ bản của tôi")}</button>
        </>}
      </div>
    </div>
  );
}

export function FileView({ sid, d, say }: { sid: number; d: FileDoc; say: Say }) {
  const theme = useHostDark() ? "vs-dark" : "light";
  useEffect(() => () => sweep(sid), [sid, d.path]);
  if (d.binary) {
    return <div className="fp-empty" data-testid="binary-file-no-preview">
      <b>{tr("Tệp nhị phân")}</b><span>{tr("Không hiển thị được dạng văn bản.")}</span>
      <button type="button" className="cs-chip" onClick={() => void download(sid, d.path).catch((e: Error) =>
        say(e.message))}><I.Download size={14} />{tr("Tải về")}</button></div>;
  }
  if (isDiff(d)) return <DiffLines className="fp-diff" lines={d.content.split("\n")} />;
  return <>
    {d.clash && <Clash sid={sid} d={d} say={say} />}
    {d.truncated && (
      <div className="cs-clash" data-testid="cs-file-cut"><I.InfoCircle size={15} />
        <span>{tr("Tệp quá lớn nên chỉ hiện phần đầu, không sửa ở đây được.")}</span>
        <div className="cs-clash-b"><button type="button" className="cs-chip" onClick={() => void download(sid, d.path)
          .catch((e: Error) => say(e.message))}>{tr("Tải về")}</button></div></div>
    )}
    {d.compare && d.clash?.content !== undefined ? (
      <div className="fp-ed" data-testid="cs-compare">
        <div className="cs-compare-h"><span>{tr("Bản trên đĩa")}</span><span>{tr("Bản của bạn")}</span></div>
        <Compare height="100%" theme={theme} original={d.clash.content} modified={d.content}
          language={langOf(d.path)} originalModelPath={`cmp-a/${modelPath(sid, d.path)}`}
          modifiedModelPath={`cmp-b/${modelPath(sid, d.path)}`}
          options={{ ...EDITOR, readOnly: true, renderSideBySide: true, useInlineViewWhenSpaceIsLimited: true }} />
      </div>
    ) : (
      <div className="fp-ed">
        <Editor height="100%" theme={theme} path={modelPath(sid, d.path)} language={langOf(d.path)} value={d.content}
          onMount={(_e, m) => { api = m; }} onChange={(v) => editDoc(sid, d.path, v ?? "")}
          options={{ ...EDITOR, wordWrap: "on", readOnly: d.truncated }} />
        {dirty(d) && !d.clash && <button type="button" className="cs-chip fp-save" data-primary
          data-testid="cs-file-save" onClick={() => void saveDoc(sid, d.path, say)}>{tr("Lưu (⌘S)")}</button>}
      </div>
    )}
  </>;
}

/** Đóng một tệp còn sửa dở. */
export function CloseAsk({ say }: { say: Say }) {
  const ask = useCloseAsk();
  if (!ask) return null;
  const go = (how: "save" | "drop" | "stay") => () => void answerClose(how, say);
  return (
    <Dialog label={tf("Lưu thay đổi của {name}?", { name: baseName(ask.path) })} onClose={go("stay")}>
      <p className="cs-muted cs-ask-t">{tr("Không lưu thì phần bạn vừa sửa sẽ mất.")}</p>
      <div className="cs-row-btns">
        <button type="button" className="cs-chip" onClick={go("stay")}>{tr("Hủy")}</button>
        <button type="button" className="cs-chip" data-testid="cs-close-drop" onClick={go("drop")}>
          {trc("Không lưu", "codeSpace")}</button>
        <button type="button" className="cs-chip" data-primary data-testid="cs-close-save" autoFocus
          onClick={go("save")}>{tr("Lưu")}</button>
      </div>
    </Dialog>
  );
}
