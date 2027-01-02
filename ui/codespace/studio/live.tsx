"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Trang do máy chủ thử dựng (npm run dev…): mở trong trình duyệt của workspace và xem qua màn hình trực tiếp sẵn có,
// nên không có cổng nào của workspace lộ ra ngoài. Bộ chỉ phần tử chạy trong thế giới riêng của trang đó
// (workspace/browser-pick.mjs), khung sáng do chính trang vẽ.
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import * as I from "../../icons";
import { tr, trc } from "../../i18n";
import { parseMsg, type FromPage } from "../../../shared/visualedit/protocol";
import { STYLE_PROPS } from "../../../shared/visualedit/types";
import { useScreenInput } from "../../screeninput";
import { createScreenView, type ScreenState, type ScreenView } from "../../screenview";
import { Spinner } from "../../spinner";
import { wsOp } from "../../wsclient";
import { SIZES } from "./bar";

export type LiveApi = {
  send: (m: Record<string, unknown>) => void; reload: () => void;
  /** Ảnh JPEG của phần đang hiện, rỗng khi chưa có hình. */
  picture: () => string;
};

export function Live({ sid, url, active, size, dark, on, msg, went, load, api }: {
  sid: number; url: string; active: boolean; size: number; dark: boolean; on: boolean;
  msg: (m: FromPage) => void; went: (url: string) => void; load: (on: boolean) => void;
  api: React.Ref<LiveApi>;
}) {
  const view = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), sv = useRef<ScreenView | null>(null);
  const [st, setSt] = useState<ScreenState>("connecting"), [blank, setBlank] = useState(true);
  const [err, setErr] = useState("");
  const now = useRef({ size, msg, went, load, url });
  now.current = { size, msg, went, load, url };
  const at = useRef("");
  const inp = useScreenInput(sv, tr("Gõ vào trang"));
  const pick = (m: Record<string, unknown>) => sv.current?.send({ t: "pick", m });
  useEffect(() => {
    // Hình đầu tiên thường là trang trống hay trang cũ của trình duyệt: đợi tới lúc đúng trang cần xem có gì đó để
    // xem rồi mới cho hiện, trước đó là vòng chờ chứ không phải màn trắng.
    let shown = false, loading = false, over = 0, done = false;
    const settle = () => {
      if (done || !shown) return;
      if (over < (loading ? 2 : 1) && (loading || !same(at.current, now.current.url) || plain(cv.current!))) return;
      done = true; setBlank(false);
    };
    // Tải xong mà vẫn trắng, hay tải mãi không xong: cho xem đúng như nó đang có.
    const late = [12000, 40000].map((ms) => window.setTimeout(() => { over++; settle(); }, ms));
    const v = sv.current = createScreenView({
      view: view.current!, canvas: cv.current!,
      ticket: async () => (await wsOp<{ url: string }>("ticket", sid, { kind: "screen" })).url,
      viewport: () => {
        const w = now.current.size, h = SIZES.find((s) => s.w === w)?.h ?? 900;
        return w ? { w, h, mobile: w < 800 } : null;
      },
      onState: (s) => { if (s === "connecting") at.current = ""; setSt(s); },
      onShown: () => { shown = true; settle(); },
      onMsg: (j) => {
        if (j.t === "pick") { const m = parseMsg(j.m); if (m) now.current.msg(m); }
        else if (j.t === "nav" && typeof j.url === "string") {
          const first = !at.current;
          at.current = j.url;
          // Vừa nối: trình duyệt có thể đang ở trang khác, đưa nó về trang cần xem.
          if (first && !same(j.url, now.current.url)) v.send({ t: "go", url: now.current.url });
          else if (!first && /^https?:/.test(j.url)) { now.current.url = j.url; now.current.went(j.url); }
          settle();
        } else if (j.t === "error" && j.error) setErr(String(j.error));
        else if (j.t === "loading") { loading = j.on === true; now.current.load(loading); if (loading) setErr("");
          settle(); }
        else if (j.t === "cursor" && view.current) {
          view.current.style.cursor = /^[\w-]+$/.test(String(j.c)) ? String(j.c) : "default";
        }
      },
      observe: (e) => { if (e.k === "draw") settle(); else if (e.k === "decerr")
        console.warn("[studio] giải mã hình:", e.e); },
    });
    // Rời trang thì trả trình duyệt của workspace về như cũ: hết bộ chỉ phần tử, hết nền sáng tối đang ép.
    return () => {
      late.forEach(clearTimeout); now.current.load(false);
      for (const m of [{ t: "end" }, { t: "scheme", v: "" }]) v.send({ t: "pick", m });
      v.dispose(); sv.current = null;
    };
  }, [sid]);
  useEffect(() => { sv.current?.setVisible(active); }, [active, sid]);
  useEffect(() => { sv.current?.sendSize(); }, [size]);
  useEffect(() => { if (at.current && !same(at.current, url)) sv.current?.send({ t: "go", url }); }, [url]);
  useEffect(() => { if (st === "open") pick({ t: "scheme", v: dark ? "dark" : "light" }); }, [dark, st]);
  useEffect(() => { if (st === "open") pick(on ? { t: "begin", props: STYLE_PROPS } : { t: "end" }); }, [on, st]);
  useImperativeHandle(api, () => ({
    send: pick, reload: () => sv.current?.send({ t: "reload" }),
    picture: () => {
      const c = cv.current;
      if (!c?.width || blank) return "";
      const k = Math.min(1, 1280 / c.width), o = document.createElement("canvas");
      o.width = Math.round(c.width * k); o.height = Math.round(c.height * k);
      o.getContext("2d")!.drawImage(c, 0, 0, o.width, o.height);
      return o.toDataURL("image/jpeg", 0.75);
    },
  }), [blank]);
  return (
    <div ref={view} className="cs-st-live" data-size={size || undefined} data-testid="cs-st-live" {...inp.view}>
      <canvas ref={cv} aria-label={tr("Trang đang mở")} style={{ visibility: blank ? "hidden" : "visible" }} />
      {inp.keys}
      {blank && st !== "closed" && <div className="cs-st-wait"><Spinner size={16} />{tr("Đang mở trình duyệt")}</div>}
      {st === "closed" && <div className="cs-st-wait">{tr("Trình duyệt của workspace đã ngắt.")}
        <button type="button" className="cs-chip" onClick={() => sv.current?.connect()}><I.Retry size={14} />
          {trc("Nối lại", "codeSpace")}</button></div>}
      {err && <div className="cs-st-wait" role="alert">{err}</div>}
    </div>
  );
}
/** Hình chỉ có một màu: trang chưa vẽ gì. */
function plain(c: HTMLCanvasElement): boolean {
  const o = document.createElement("canvas"), g = o.getContext("2d", { willReadFrequently: true })!;
  o.width = o.height = 48;
  g.drawImage(c, 0, 0, 48, 48);
  const d = g.getImageData(0, 0, 48, 48).data;
  for (let i = 4; i < d.length; i++) if (Math.abs(d[i] - d[i % 4]) > 6) return false;
  return true;
}
const same = (a: string, b: string) => {
  try { return new URL(a).href === new URL(b).href; } catch { return false; }
};
