"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Một lần chỉnh tay trong khung Xem trước: từ lúc bấm Chỉnh tới lúc bấm Xong. Giữ phần ghi tệp, hoàn tác và khung
// chỉnh; không biết trang được dựng bằng tệp tĩnh hay máy chủ thử, chỉ nói chuyện với nó qua Surface.
import { type RefObject, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Ask } from "../../../shared/visualedit/ask";
import { Engine } from "../../../shared/visualedit/engine";
import type { FromPage } from "../../../shared/visualedit/protocol";
import { EditSession } from "../../../shared/visualedit/session";
import { ingestFile, readyFiles } from "../../filestate";
import { tr, trc, useLangVer } from "../../i18n";
import { IconSetContext } from "../../iconset";
import { chooseImage, veIcon, veText } from "../../visualeditui";
import { useCodeUi } from "../../wsclient";
import type { SpaceCtx } from "../frame/spacectx";
import { cloudStore, EditLog, siteApi } from "./api";

export type Surface = {
  send: (m: Record<string, unknown>) => void;
  /** Dựng lại trang từ tệp, rồi chọn lại phần tử ở path. */
  reload: (path: number[] | null) => void;
  /** Máy chủ thử tự nạp lại phần vừa đổi. */
  hot: boolean;
  /** Ảnh của phần tử đang chọn. */
  shot: () => void;
};
type One = { eng: Engine; ses: EditSession; log: EditLog; path: number[] | null };

const stampName = () => new Date().toTimeString().slice(0, 8).replace(/:/g, "");
async function fileOf(jpeg: string): Promise<{ name: string }[]> {
  if (!jpeg) return [];
  const name = `${trc("phan-tu", "codeSpace")}-${stampName()}.jpg`;
  ingestFile(new File([await (await fetch(jpeg)).blob()], name, { type: "image/jpeg" }), undefined, { raw: true });
  const r = await readyFiles([name]);
  for (const e of r.errors) console.warn("[studio] ảnh của phần tử", e);
  return r.ok.map((f) => ({ name: f.name }));
}

export function useEditing(o: {
  c: SpaceCtx; sid: number; box: RefObject<HTMLElement | null>; surface: RefObject<Surface | null>;
  /** Tệp của trang, rỗng khi trang do máy chủ thử dựng. */
  page: string;
  /** Thư mục đặt ảnh mới, và đường dẫn ghi vào mã cho một ảnh vừa đặt ở đó. */
  images: { dir: string; ref: (path: string) => string };
  /** Địa chỉ dùng được trong khung cho đường dẫn vừa ghi. */
  show?: (src: string) => string;
  /** Đã ghi vào tệp. */
  wrote: () => void;
  /** Bắt đầu một lần chỉnh; id là mã của nó trong danh sách các bản. */
  began: (id: string) => void;
  leave: () => void;
  on: boolean;
}) {
  const last = useRef(o);
  last.current = o;
  // Khung chỉnh dựng một lần bằng DOM thuần: đổi ngôn ngữ thì dựng lại.
  const icons = useContext(IconSetContext), lang = useLangVer();
  const cur = useRef<One | null>(null), rev = useRef(""), waits = useRef(0),
    shots = useRef<((j: string) => void)[]>([]);
  const [can, setCan] = useState({ undo: false, redo: false });

  const ask = useCallback(async (a: Ask, about: boolean) => {
    const { c, surface } = last.current;
    // Ảnh giúp model thấy đúng phần đang nói tới; trang không cho chụp thì gửi không ảnh.
    const jpeg = !about ? "" : await new Promise<string>((ok) => {
      const t = setTimeout(() => ok(""), 6000);
      shots.current.push((j) => { clearTimeout(t); ok(j); });
      surface.current?.shot();
    });
    const files = await fileOf(jpeg).catch((e: unknown) => { console.warn("[studio] ảnh của phần tử", e); return []; });
    // Tin xếp sau một lượt đang chạy: lượt đó xong thì chưa phải lượt làm việc này.
    waits.current = last.current.c.busy ? 2 : 1;
    c.send(a.title, { atts: [{ name: tr("Phần tử trên trang"), text: a.text }], files });
  }, []);

  useEffect(() => {
    const { sid, box } = last.current;
    if (!o.on || !box.current) return;
    const log = new EditLog(sid, () => last.current.page);
    last.current.began(log.id);
    const eng = new Engine(cloudStore(sid, () => last.current.page, log), () => {
      setCan({ undo: eng.canUndo, redo: eng.canRedo });
      last.current.wrote();
    });
    if (rev.current) eng.frame(rev.current);
    const one: One = { eng, log, path: null, ses: new EditSession({
      box: box.current, writer: eng, t: veText, icon: veIcon(icons), hot: !!last.current.surface.current?.hot,
      send: (m) => last.current.surface.current?.send(m),
      reload: (path) => { one.path = path; last.current.surface.current?.reload(path); },
      ask: (a) => void ask(a, !!one.ses.current && a.text.includes("<phan_tu>")),
      page: () => last.current.page,
      show: (src) => last.current.show?.(src) ?? src,
      leave: () => last.current.leave(),
      open: (path) => { last.current.c.openPane("files"); useCodeUi.getState().showFile(path); },
      pickImage: async () => {
        const f = await chooseImage();
        if (!f) return null;
        const im = last.current.images;
        try {
          return im.ref(await siteApi.upload(last.current.sid, im.dir, f, f.name));
        } catch (e) { last.current.c.say((e as Error).message); return null; }
      },
    }) };
    cur.current = one;
    last.current.surface.current?.send({ t: "on", on: true });
    return () => {
      last.current.surface.current?.send({ t: "on", on: false });
      one.ses.close(); log.flush();
      cur.current = null;
      setCan({ undo: false, redo: false });
    };
  }, [o.on, o.page, o.sid, icons, ask, lang]);

  const busy = useRef(o.c.busy);
  useEffect(() => {
    const ended = busy.current && !o.c.busy;
    busy.current = o.c.busy;
    if (!ended) return;
    cur.current?.eng.stale();
    if (waits.current && --waits.current) return;
    cur.current?.ses.settled();
  }, [o.c.busy]);

  return {
    can,
    undo: () => void cur.current?.ses.back("undo"), redo: () => void cur.current?.ses.back("redo"),
    /** Trang vừa dựng xong từ tệp có dấu này. */
    ready: (r: string) => {
      rev.current = r;
      const x = cur.current;
      if (!x) return;
      if (r) x.eng.frame(r);
      last.current.surface.current?.send({ t: "on", on: true });
      const sf = last.current.surface.current;
      sf?.send({ t: "sel", path: sf.hot ? x.ses.current?.path ?? null : x.path });
    },
    /** Tệp đổi ở nơi khác. */
    stale: () => { cur.current?.eng.stale(); if (cur.current) cur.current.path = cur.current.ses.current?.path ?? null;
      },
    msg: (m: FromPage) => {
      if (m.t === "shot") { for (const f of shots.current.splice(0)) f(m.jpeg); return; }
      cur.current?.ses.recv(m);
    },
  };
}
