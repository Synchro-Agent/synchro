"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hộp thoại "Chia sẻ phiên": bên trái là đúng bản sẽ công khai (máy chủ dựng và lọc), bên phải chọn kèm gì, giữ bao
// lâu, rồi một nút. Đã có đường dẫn thì mở ra là địa chỉ, hạn, lượt xem, cập nhật, ngừng.
import { useCallback, useEffect, useRef, useState } from "react";
import { fmtSize } from "../../fileicon";
import { tf, tr, trc, trs, useLangVer } from "../../i18n";
import { CodeShareBody } from "../../codeshareview";
import type { SharePreview } from "../../../shared/types/share";
import { Dialog } from "../attach";
import type { SpaceCtx } from "../frame/spacectx";
import type { ShareAsk } from "./open";
import { Choice, LinkRow, Note, Wait, when } from "./parts";
import { shareApi, shareUrl, type ShareLink, Unsynced } from "./shareapi";

const days4 = () => [{ k: 1, t: trc("1 ngày", "đưa lên web") }, { k: 7, t: trc("7 ngày", "đưa lên web") },
  { k: 30, t: trc("30 ngày", "đưa lên web") }, { k: 0, t: trc("Không hạn", "đưa lên web") }];
const DAY = 86_400_000;
/** Lựa chọn đủ dài cho hạn đang có, để "Cập nhật" không lặng lẽ rút ngắn hạn người dùng đã chọn. */
const daysOf = (s: ShareLink | null) => {
  if (!s) return 7;
  if (!s.expiresAt) return 0;
  const left = (s.expiresAt - Date.now()) / DAY;
  return left <= 1 ? 1 : left <= 7 ? 7 : 30;
};
type Step = "load" | "live" | "stop" | "make";

export function ShareDialog({ c, sid, ask, onClose }: {
  c: SpaceCtx; sid: number; ask: ShareAsk; onClose: () => void;
}) {
  useLangVer();
  const [link, setLink] = useState<ShareLink | null>(null);
  const [st, setSt] = useState<Step>("load");
  const [err, setErr] = useState("");
  useEffect(() => {
    let on = true;
    shareApi.status(sid).then((s) => {
      if (!on) return;
      setLink(s);
      // Gọi từ một câu trả lời: người dùng muốn bản tới câu đó, vào thẳng phần xem trước.
      setSt(s && !ask.node ? "live" : "make");
    }, (e: unknown) => on && setErr((e as Error).message));
    return () => { on = false; };
  }, [sid, ask.node]);
  return (
    <Dialog label={tr("Chia sẻ phiên")} onClose={onClose} wide={st === "make"}>
      <div className="cs-ship" data-step={st} data-testid="cs-share">
        {err ? <Note bad>{tr(err)}</Note>
          : st === "load" ? <Wait>{tr("Đang mở")}</Wait>
          : st === "make" ? <Make c={c} sid={sid} node={ask.node} link={link} close={onClose}
            back={link ? () => setSt("live") : undefined}
            done={(s) => { setLink(s); setSt("live"); }} />
          : link && <Live link={link} sid={sid} say={c.say} asking={st === "stop"}
              ask={(v) => setSt(v ? "stop" : "live")}
            set={setLink} update={() => setSt("make")} onStop={onClose} />}
      </div>
    </Dialog>
  );
}

function Make({ c, sid, node, link, back, done, close }: {
  c: SpaceCtx; sid: number; node?: number; link: ShareLink | null; back?: () => void; done: (s: ShareLink) => void;
  close: () => void;
}) {
  const [p, setP] = useState<SharePreview | null>(null);
  const [code, setCode] = useState(true);
  const [atts, setAtts] = useState<Set<string>>(new Set());
  const [days, setDays] = useState(() => daysOf(link));
  const [local, setLocal] = useState<"" | "ask" | "yes">("");
  const [busy, setBusy] = useState<"" | "look" | "send">("look");
  const [err, setErr] = useState("");
  const run = useRef<AbortController | null>(null), first = useRef(true);
  const look = useCallback(async (w: { code: boolean; atts: Set<string>; local: boolean }) => {
    run.current?.abort();
    const at = run.current = new AbortController();
    setBusy("look");
    setErr("");
    try {
      const r = await shareApi.preview(sid, { node, code: w.code, attach: [...w.atts], local: w.local,
        again: !first.current }, at.signal);
      if (at.signal.aborted) return;
      first.current = false;
      setP(r);
      setBusy("");
    } catch (e) {
      if (at.signal.aborted) return;
      setBusy("");
      if (e instanceof Unsynced) setLocal("ask");
      else setErr((e as Error).message);
    }
  }, [sid, node]);
  useEffect(() => {
    void look({ code: true, atts: new Set(), local: false });
    return () => run.current?.abort();
  }, [look]);
  const again = (x: { code?: boolean; atts?: Set<string> }) =>
    void look({ code: x.code ?? code, atts: x.atts ?? atts, local: local === "yes" });

  if (local === "ask") {
    return (
      <><p>{trs("Phiên này chỉ lưu trong trình duyệt vì bạn đang tắt đồng bộ.",
        "Chia sẻ sẽ lưu một bản chụp trên máy chủ của Synchro.")}</p>
        <div className="cs-row-btns">
          <button type="button" className="cs-chip" onClick={close}>{tr("Hủy")}</button>
          <button type="button" className="cs-chip" data-primary data-testid="cs-share-local" onClick={() => {
            setLocal("yes");
            void look({ code, atts, local: true });
          }}>{trc("Tiếp tục", "đưa lên web")}</button>
        </div></>
    );
  }
  if (!p) {
    return busy ? <Wait>{c.folder ? tr("Đang chờ bạn đồng ý trong ứng dụng trên máy Mac")
      : tr("Đang dựng bản xem trước")}</Wait> : (
      <><Note bad>{tr(err)}</Note>
        <div className="cs-row-btns">
          {c.folder && code && <button type="button" className="cs-chip" onClick={() => {
            setCode(false);
            again({ code: false });
          }}>{tr("Chia sẻ không kèm code")}</button>}
          <button type="button" className="cs-chip" data-primary onClick={() => again({})}>{tr("Thử lại")}</button>
        </div></>
    );
  }
  const send = async () => {
    setBusy("send");
    try { done(await shareApi.publish(sid, p.key, days)); } catch (e) {
      // Bản xem trước quá nửa giờ: dựng lại để người dùng thấy trước khi bấm lần nữa.
      if ((e as { status?: number }).status === 409) await look({ code, atts, local: local === "yes" });
      setBusy("");
      setErr((e as Error).message);
    }
  };
  return (
    <div className="cs-ship-review">
      <div className="cs-ship-view cs-share-view" data-testid="cs-share-view" tabIndex={0}
        aria-label={tr("Bản xem trước")} data-busy={busy === "look" || undefined}>
        <div className="cs-share-title" data-notr>{p.snap.title}</div>
        <CodeShareBody snap={p.snap} />
      </div>
      <div className="cs-ship-side">
        {err && <Note bad>{tr(err)}</Note>}
        <section>
          <h3>{tr("Sẽ chia sẻ")}</h3>
          <p>{[tf("{n} câu trả lời", { n: p.turns }), p.files && tf("{n} tệp đã đổi", { n: p.files })].filter(Boolean)
            .join(" · ")}</p>
          <p className="cs-muted" data-testid="cs-share-hidden">{p.hidden
            ? tf("Đã che {n} khóa và mật khẩu.", { n: p.hidden })
            : tr("Không thấy khóa hay mật khẩu nào.")}</p>
          <p className="cs-muted">{trs("Đầu ra của công cụ, ghi chú và tên thư mục trên máy không có trong bản này.",
            "Bạn vẫn nên đọc qua trước khi gửi.")}</p>
          <label className="cs-ship-tick"><input type="checkbox" checked={code} data-testid="cs-share-code"
            onChange={() => { setCode(!code); again({ code: !code }); }} />
            <span>{tr("Kèm code đã đổi")}</span></label>
        </section>
        {!!p.atts.length && (
          <section>
            <h3>{tr("Tệp bạn đã gửi kèm")}</h3>
            <div className="cs-share-atts">{p.atts.map((a) => (
              <label key={a.id} className="cs-ship-tick"><input type="checkbox" checked={atts.has(a.id)}
                data-testid="cs-share-att" onChange={() => {
                  const n = new Set(atts);
                  if (!n.delete(a.id)) n.add(a.id);
                  setAtts(n);
                  again({ atts: n });
                }} /><span><span data-notr>{a.name}</span>
                  <span className="cs-muted">{a.size !== null && fmtSize(a.size)}</span></span></label>
            ))}</div>
          </section>
        )}
        <Choice legend={tr("Đường dẫn mở được trong")} name="cs-share-days" row value={days} items={days4()}
          onChange={setDays} />
        <p className="cs-muted">{tr("Ai có đường dẫn đều đọc được, không cần tài khoản.")}</p>
        <div className="cs-row-btns">
          {back && <button type="button" className="cs-chip" onClick={back}>{tr("Quay lại")}</button>}
          <button type="button" className="cs-chip" data-primary data-testid="cs-share-go" disabled={!!busy}
            onClick={() => void send()}>
            {busy === "send" ? trc("Đang tạo", "đưa lên web") : link ? tr("Cập nhật") : tr("Tạo đường dẫn")}</button>
        </div>
      </div>
    </div>
  );
}

function Live({ link, sid, say, asking, ask, set, update, onStop }: {
  link: ShareLink; sid: number; say: (m: string) => void; asking: boolean; ask: (v: boolean) => void;
  set: (s: ShareLink | null) => void; update: () => void; onStop: () => void;
}) {
  const [busy, setBusy] = useState(false);
  // Hạn đang có đã ghi ở dòng trên; ở đây chỉ đánh dấu lựa chọn vừa bấm.
  const [days, setDays] = useState(-1);
  const run = (p: Promise<unknown>, done: string) => {
    setBusy(true);
    p.then(() => say(done), (e: unknown) => say(tr((e as Error).message))).finally(() => setBusy(false));
  };
  if (asking) {
    return (
      <><p>{tr("Đường dẫn sẽ ngừng hoạt động ngay và bản chụp bị xóa.")}</p>
        <p className="cs-muted">{tr("Chia sẻ lại sau này sẽ có đường dẫn mới.")}</p>
        <div className="cs-row-btns">
          <button type="button" className="cs-chip" onClick={() => ask(false)}>{tr("Hủy")}</button>
          <button type="button" className="cs-chip" data-primary data-testid="cs-share-stop-ok" disabled={busy}
            onClick={() => run(shareApi.stop(sid).then(onStop), tr("Đã ngừng chia sẻ"))}>{tr("Ngừng chia sẻ")}</button>
        </div></>
    );
  }
  return (
    <>
      <div className="cs-ship-live">
        <LinkRow url={shareUrl(link)} say={say} testid="cs-share" />
        <p className="cs-muted">{[tf("Bản chụp lúc {when}", { when: when(link.updatedAt) }),
          link.expiresAt ? tf("hết hạn {when}", { when: when(link.expiresAt) }) : trc("không hạn", "đưa lên web"),
          tf("{n} lượt xem", { n: link.views })].join(" · ")}</p>
      </div>
      <Choice legend={tr("Đổi hạn, tính từ bây giờ")} name="cs-share-days" row busy={busy} value={days}
        items={days4()} onChange={(d) => { setDays(d); run(shareApi.expiry(sid, d).then(set), tr("Đã đổi hạn")); }} />
      <div className="cs-row-btns">
        <button type="button" className="cs-chip" data-testid="cs-share-stop" onClick={() => ask(true)}>
          {tr("Ngừng chia sẻ")}</button>
        <button type="button" className="cs-chip" data-primary data-testid="cs-share-update" onClick={update}>
          {tr("Cập nhật bản chia sẻ")}</button>
      </div>
    </>
  );
}
