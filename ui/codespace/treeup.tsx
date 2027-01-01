"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Đưa tệp từ máy người dùng vào cây tệp của phiên: thả vào một thư mục của cây, hay nút Tải lên. Tệp lớn đi theo khúc
// (ui/chunkup.ts) nên tới 100 MB vẫn qua được máy chủ, đứt mạng thì gửi tiếp. Các tệp đi lần lượt; đóng khung Tệp hay
// sang phiên khác thì vẫn gửi tiếp.
import { useRef } from "react";
import { create } from "zustand";
import * as I from "../icons";
import { tf, tr } from "../i18n";
import type { TreeUp } from "../codepanes";
import { stageForm } from "../chunkup";
import { WAIT_NET } from "../sending";
import { json } from "../wsclient";
import { MAX_FILE_BYTES } from "../../shared/fileproc/types";
import { readEntry, type Entry } from "./attach";

type Say = (m: string) => void;
type Job = { sid: number; dir: string; name: string; file: File; say: Say };

/** Một tệp vào thư mục dir của phiên; name gồm cả thư mục con khi thả nguyên một thư mục. Trả đường dẫn đã đặt. */
export async function sendToSession(sid: number, dir: string, name: string, file: File,
  o: { signal?: AbortSignal; onProgress?: (sent: number) => void; onWait?: () => void } = {}): Promise<string> {
  if (file.size > MAX_FILE_BYTES) throw new Error(tr("Tệp quá lớn (tối đa 100 MB)."));
  const fd = new FormData();
  for (const [k, v] of Object.entries({ sid: String(sid), dir, name })) fd.append(k, v);
  fd.append("file", file);
  const body = await stageForm(fd, "code", o);
  return (await json<{ path: string }>(await fetch("/api/ws/upload", { method: "POST", body, signal: o.signal }))).path;
}

/** Vài tên đầu, phần còn lại gộp thành số. */
const some = (l: string[]) => l.slice(0, 3).join(", ") + (l.length > 3 ? ` +${l.length - 3}` : "");

type Now = { sid: number; name: string; at: number; of: number; pct: number; off?: boolean };
/** now: tệp đang gửi. landed: tăng mỗi khi một tệp đã vào cây, để cây đọc lại. */
const useUp = create<{ now: Now | null; landed: number }>(() => ({ now: null, landed: 0 }));
const line: Job[] = [];
let stop: AbortController | null = null;

async function pump() {
  if (stop) return;
  stop = new AbortController();
  const { signal } = stop, bad: string[] = [];
  let done = 0, at = 0, why = "", say: Say | null = null;
  for (let j = line.shift(); j; j = line.shift()) {
    const { sid, name, file } = j;
    say = j.say; at++;
    const show = (sent: number) => useUp.setState({ now: { sid, name, at, of: at + line.length,
      pct: file.size ? Math.floor((sent / file.size) * 100) : 100 } });
    const onWait = () => useUp.setState(({ now }) => ({ now: now && { ...now, off: true } }));
    show(0);
    try {
      await sendToSession(sid, j.dir, name, file, { signal, onProgress: show, onWait });
      done++;
      useUp.setState((s) => ({ landed: s.landed + 1 }));
    } catch (e) {
      if (signal.aborted) break;
      console.warn("[code-space] không đưa được tệp vào phiên", e);
      bad.push(name); why = (e as Error).message;
    }
  }
  line.length = 0;
  stop = null;
  useUp.setState({ now: null });
  if (bad.length) {
    say?.(tf("Chưa đưa lên được {names}: {why}", { why: tr(why), names: some(bad) }));
  } else if (done) say?.(tf("Đã đưa lên {n} tệp", { n: done }));
}

/** Những gì vừa thả, thư mục thì gồm mọi tệp bên trong. Trình duyệt dọn dữ liệu thả ngay sau sự kiện, nên phần đầu phải
 *  chạy ngay trong đó. */
async function dropped(d: DataTransfer): Promise<Entry[]> {
  const ents = [...d.items].map((i) => i.webkitGetAsEntry?.()).filter((x): x is FileSystemEntry => !!x);
  if (!ents.length) return [...d.files].map((file) => ({ path: file.name, file }));
  const out: Entry[] = [];
  for (const e of ents) await readEntry(e, "", out);
  return out;
}

/** Tệp đang gửi vào phiên này. Tách riêng để mỗi nấc phần trăm chỉ vẽ lại dòng này, không vẽ lại cả khung. */
function Sending({ sid }: { sid: number }) {
  const now = useUp((s) => s.now);
  if (now?.sid !== sid) return null;
  const step = now.off ? tr(WAIT_NET) : now.pct < 100 ? `${now.pct}%` : tr("Đang lưu vào phiên…");
  return (
    <div className="fp-up" role="status" data-testid="cs-tree-up">
      <span className="cv-ell" data-notr>{now.name}</span>
      <span>{step}{now.of > 1 ? ` · ${now.at}/${now.of}` : ""}</span>
      <button type="button" className="icon-btn" aria-label={tr("Hủy")} title={tr("Hủy")}
        onClick={() => stop?.abort()}><I.X size={13} /></button>
    </div>
  );
}

/** Phần tải lên của khung Tệp; undefined khi chưa có phiên. */
export function useTreeUp(sid: number | null, say: Say): TreeUp | undefined {
  const landed = useUp((s) => s.landed);
  const pick = useRef<HTMLInputElement>(null);
  if (sid === null) return undefined;
  const add = (dir: string, list: Entry[]) => {
    // Tệp quá lớn thì nói ngay: để tới lượt nó mới nói thì có khi đã sau vài phút.
    const big = list.filter((x) => x.file.size > MAX_FILE_BYTES), fit = list.filter((x) => !big.includes(x));
    if (big.length) {
      say(tf("Chưa đưa lên được {names}: {why}", { why: tr("Tệp quá lớn (tối đa 100 MB)."),
        names: some(big.map((x) => x.path)) }));
    }
    if (!fit.length) return;
    line.push(...fit.map((x) => ({ sid, dir, name: x.path, file: x.file, say })));
    void pump();
  };
  return {
    landed, pick: () => pick.current?.click(),
    bar: <>
      <input ref={pick} type="file" multiple hidden data-testid="cs-tree-input" onChange={(e) => {
        const l = [...e.target.files ?? []]; e.target.value = "";
        add(".", l.map((file) => ({ path: file.name, file })));
      }} />
      <Sending sid={sid} />
    </>,
    drop: (d, dir) => void dropped(d).then((l) => add(dir, l), (e: Error) => {
      console.warn("[code-space] không đọc được thứ vừa thả", e);
      say(tr("Không đọc được tệp vừa thả."));
    }),
  };
}
