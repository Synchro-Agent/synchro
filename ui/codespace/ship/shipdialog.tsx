"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hộp thoại "Đưa lên web": chọn thứ đưa lên, dựng nếu cần, xem đúng bản sẽ công khai cùng mọi cảnh báo, rồi một nút.
// Đã đưa lên thì mở ra là địa chỉ, người xem, cập nhật, gỡ. Mọi bước là cú bấm của người dùng; máy chủ kiểm lại hết.
import { useCallback, useEffect, useRef, useState } from "react";
import * as I from "../../icons";
import { tf, tr, trc, trs, useLangVer } from "../../i18n";
import { fmtSize } from "../../fileicon";
import type { ShipBuildState, ShipCheck, ShipSite } from "../../../shared/types/ship";
import type { ShipChoice, ShipPlan } from "../../../shared/shippack";
import { Dialog } from "../attach";
import type { SpaceCtx } from "../frame/spacectx";
import { type ShipAsk, shipApi, siteUrl, useSite } from "./open";
import { Choice, LinkRow, Note, Wait, when } from "./parts";
import { AUDIENCE, hitName } from "./words";

type Step = { k: "plan" } | { k: "pick"; plan: ShipPlan } | { k: "build"; b: ShipBuildState }
  | { k: "wait" } | { k: "review"; c: ShipCheck; err?: string } | { k: "live" } | { k: "down" }
  | { k: "err"; msg: string; again: () => void };
const msg = (e: unknown) => (e as Error).message;
/** Đúng những lệnh sẽ chạy: "npm install, npm run build · web". */
const buildLine = (b: NonNullable<ShipPlan["build"]>) => [b.install && "install", "run build"].filter(Boolean)
  .map((x) => `${b.tool} ${x}`).join(", ") + (b.dir === "." ? "" : ` · ${b.dir}`);
const tick = (h: ShipCheck["hits"][number]) => `${h.file}:${h.line}:${h.what}`;

export function ShipDialog({ c, sid, ask, onClose }: {
  c: SpaceCtx; sid: number; ask: ShipAsk; onClose: () => void;
}) {
  useLangVer();
  const site = useSite(sid);
  const [st, setSt] = useState<Step>({ k: "plan" });
  const alive = useRef(true);
  const gone = useRef(new AbortController());
  useEffect(() => {
    alive.current = true;
    gone.current = new AbortController();
    return () => { alive.current = false; gone.current.abort(); };
  }, []);
  /** Chạy một bước dài: đang chờ thì hiện vòng quay, lỗi thì hiện câu của máy chủ và cho thử lại. */
  const go = useCallback(async (f: () => Promise<Step>, wait: Step = { k: "wait" }) => {
    setSt(wait);
    try {
      const next = await f();
      if (alive.current) setSt(next);
    } catch (e) {
      if (alive.current) setSt({ k: "err", msg: msg(e), again: () => void go(f, wait) });
    }
  }, []);
  const plan = useCallback(() => go(async () => ({ k: "pick", plan: await shipApi.plan(sid, ask.path) }),
    { k: "plan" }), [go, sid, ask.path]);
  const check = useCallback((x: { choice?: string; lang?: string; text?: string }) =>
    go(async () => ({ k: "review", c: await shipApi.check(sid, x, gone.current.signal) })), [go, sid]);
  // Mở hộp thoại: có khối trong câu trả lời thì xem thẳng khối đó; đã lên web thì ra màn địa chỉ; không thì nhìn dự án.
  const began = useRef(false);
  useEffect(() => {
    if (began.current || site === undefined) return;
    began.current = true;
    if (ask.block) void check(ask.block);
    else if (site && !site.blocked) setSt({ k: "live" });
    else void plan();
  }, [site, ask.block, check, plan]);
  const setBuild = useCallback((b: ShipBuildState) => setSt({ k: "build", b }), []);
  const replan = useCallback(() => void plan(), [plan]);
  const seed = (t: string) => { c.seed(t); onClose(); };
  const wide = st.k === "review";
  return (
    <Dialog label={tr("Đưa lên web")} onClose={onClose} wide={wide}>
      <div className="cs-ship" data-step={st.k} data-testid="cs-ship">
        {site?.blocked ? <Note bad>{tr("Trang của phiên này đã bị quản trị viên gỡ, không đưa lên lại được.")}</Note>
          : st.k === "plan" ? <Wait>{tr("Đang xem dự án")}</Wait>
          : st.k === "wait" ? <Wait>{c.folder ? tr("Đang chờ bạn đồng ý trong ứng dụng trên máy Mac")
            : tr("Đang kiểm tra từng tệp")}</Wait>
          : st.k === "err" ? (
            <><Note bad>{tr(st.msg)}</Note>
              <div className="cs-row-btns">
                <button type="button" className="cs-chip" onClick={() => void plan()}>
                  {trc("Chọn lại", "đưa lên web")}</button>
                <button type="button" className="cs-chip" data-primary onClick={st.again}>{tr("Thử lại")}</button>
              </div></>
          )
          : st.k === "pick" ? <Pick plan={st.plan} source={site?.source} seed={seed} c={c}
            pick={(id) => void check({ choice: id })}
            build={() => void go(async () => ({ k: "build", b: await shipApi.build(sid) }))} />
          : st.k === "build" ? <Build sid={sid} b={st.b} set={setBuild} back={replan}
            fix={(log) => seed(tr("Lệnh build của dự án bị lỗi, hãy tìm nguyên nhân và sửa:")
              + `\n\n\`\`\`\n${log}\n\`\`\``)} />
          : st.k === "review" ? <Review c={st.c} err={st.err} site={site ?? null} seed={seed} back={() => void plan()}
            open={(p) => { c.openPane("files", p); onClose(); }}
            publish={async (x) => {
              const cur = st.c;
              try {
                await shipApi.publish(sid, { choice: cur.choice, hash: cur.hash, ...x });
                if (alive.current) setSt({ k: "live" });
              } catch (e) {
                // Tệp vừa đổi: dựng lại đúng danh sách mới để người dùng xem trước khi bấm lần nữa.
                const again = ask.block && cur.choice.startsWith("t:") ? ask.block : { choice: cur.choice };
                const changed = (e as { status?: number }).status === 409;
                const c2 = changed ? await shipApi.check(sid, again, gone.current.signal).catch(() => cur) : cur;
                if (alive.current) setSt({ k: "review", c: c2, err: msg(e) });
              }
            }} />
          : site ? <Live site={site} sid={sid} say={c.say} asking={st.k === "down"}
            ask={(v) => setSt({ k: v ? "down" : "live" })} other={replan}
            update={() => void check({ choice: site.source })} onDown={onClose} />
          : null}
      </div>
    </Dialog>
  );
}

function Pick({ plan, source, pick, build, seed, c }: {
  plan: ShipPlan; source?: string; pick: (id: string) => void; build: () => void; seed: (t: string) => void;
  c: SpaceCtx;
}) {
  const [more, setMore] = useState(false);
  // Đã đưa lên thứ nào thì thứ đó đứng đầu, phần còn lại giữ thứ tự của máy chủ.
  const sorted = [...plan.choices].sort((a, b) => Number(b.id === source) - Number(a.id === source));
  const list = more ? sorted : sorted.slice(0, 5);
  const none = !plan.choices.length && !plan.build;
  return (
    <>
      {plan.build && (
        <div className="cs-ship-build">
          <div><b>{plan.choices.some((x) => x.old) ? tr("Bản đã dựng cũ hơn mã nguồn") : tr("Dự án cần dựng trước")}</b>
            <span className="cs-muted" data-notr>{buildLine(plan.build)}</span></div>
          <button type="button" className="cs-chip" data-primary data-testid="cs-ship-build" onClick={build}>
            {trc("Dựng trang", "đưa lên web")}</button>
        </div>
      )}
      {!!list.length && <div className="cs-ship-list" role="list">{list.map((x) => (
        <button key={x.id} type="button" role="listitem" className="cs-ship-pick" data-testid="cs-ship-pick"
          onClick={() => pick(x.id)}>
          {x.kind === "site" ? <I.Folder size={16} /> : <I.File size={16} />}
          <span className="cs-ship-pick-t"><span data-notr>{x.path}</span>
            <span className="cs-muted">{pickInfo(x)}</span></span>
          <I.ChevronR size={14} /></button>
      ))}</div>}
      {sorted.length > list.length && <button type="button" className="cs-changed-more" onClick={() => setMore(true)}>
        {tf("Hiện thêm {n} trang", { n: sorted.length - list.length })}</button>}
      {plan.server && (
        <Note><p>{tr("Dự án này cần máy chủ riêng để chạy, nên chưa đưa lên web ở đây được.")}{" "}
          <span className="cs-muted" data-notr>{plan.server}</span></p>
          {!!plan.choices.length && <p className="cs-muted">
            {tr("Các trang riêng ở trên vẫn đưa lên được.")}</p>}
          <div className="cs-ship-acts">
            <button type="button" className="cs-chip" data-testid="cs-ship-static" onClick={() => seed(tf(
              "Chuyển dự án {name} này sang bản tĩnh (chỉ HTML, CSS, JS) để đưa lên web được, giữ nguyên giao diện.",
              { name: plan.server }))}>{tr("Nhờ Levitate chuyển sang bản tĩnh")}</button>
            <button type="button" className="cs-chip" onClick={() => c.openPane("files")}>
              {tr("Mở Tệp để tải về")}</button>
          </div></Note>
      )}
      {none && !plan.server && <Note>{trs("Chưa có trang nào trong phiên này.",
        "Cần một tệp HTML, SVG, hoặc dự án web có lệnh build.")}</Note>}
      {plan.router && !plan.next && (
        <Note><p>{trs("Trang này chuyển màn bằng đường dẫn, địa chỉ trên web chưa hỗ trợ cách đó.",
          "Màn đầu có thể trống.")}</p>
          <div className="cs-ship-acts"><button type="button" className="cs-chip" onClick={() => seed(tf(
            "Chuyển dự án này sang định tuyến bằng # (hash routing), hiện đang dùng {what} ở {file}.",
            { what: plan.router!.what, file: plan.router!.p }))}>{tr("Nhờ Levitate chuyển sang định tuyến bằng #")}
          </button></div></Note>
      )}
    </>
  );
}
const pickInfo = (x: ShipChoice) => [x.kind === "site" ? tf("{n} tệp", { n: x.files }) : "", fmtSize(x.bytes),
  x.old ? tr("cũ hơn mã nguồn") : when(x.at)].filter(Boolean).join(" · ");

function Build({ sid, b, set, back, fix }: {
  sid: number; b: ShipBuildState; set: (b: ShipBuildState) => void; back: () => void; fix: (log: string) => void;
}) {
  const box = useRef<HTMLPreElement>(null);
  const run = b.state === "run";
  useEffect(() => {
    if (!run) return;
    const t = setTimeout(() => {
      shipApi.buildLog(sid).then((n) => (n.state === "ok" ? back() : set(n)), (e: unknown) => {
        console.warn("[ship] nhật ký dựng", e);
        set({ ...b });
      });
    }, 1200);
    return () => clearTimeout(t);
  }, [run, b, sid, set, back]);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [b.log]);
  const tail = b.log.split("\n").slice(-60).join("\n").trim();
  return (
    <>
      <div className="cs-ship-run">{run ? <span className="cs-spin" aria-hidden /> : <I.Alert size={15} />}
        <span>{run ? tr("Đang dựng trang") : b.state === "stop" ? tr("Đã dừng")
          : b.state === "slow" ? tr("Dựng quá 15 phút nên đã dừng") : tr("Dựng trang bị lỗi")}</span>
        <code data-notr>{b.step}</code></div>
      <pre ref={box} className="cs-trace cs-ship-log" data-notr aria-label={tr("Đầu ra của lệnh dựng")}>
        {b.log || " "}</pre>
      <div className="cs-row-btns">
        {run ? <button type="button" className="cs-chip" data-testid="cs-ship-stop"
          onClick={() => shipApi.buildLog(sid, true).then(set, (e: unknown) => console.warn("[ship] dừng dựng", e))}>
          {tr("Dừng")}</button>
          : <><button type="button" className="cs-chip" onClick={back}>{tr("Quay lại")}</button>
            {b.state === "fail" && <button type="button" className="cs-chip" data-primary onClick={() => fix(tail)}>
              {tr("Nhờ Levitate sửa")}</button>}</>}
      </div>
    </>
  );
}

function Review({ c, err, site, seed, back, open, publish }: {
  c: ShipCheck; err?: string; site: ShipSite | null; seed: (t: string) => void; back: () => void;
  open: (p: string) => void; publish: (x: { title: string; visibility: string; ticks: string[] }) => Promise<void>;
}) {
  const [title, setTitle] = useState(site?.title || c.title);
  const [vis, setVis] = useState<ShipSite["visibility"]>(site?.visibility ?? "link");
  const [ticks, setTicks] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const stop = c.hits.filter((h) => h.level === "block"), need = c.hits.filter((h) => h.level === "tick");
  const hints = c.hits.filter((h) => h.level === "hint");
  const ok = !stop.length && need.every((h) => ticks.has(tick(h))) && !!title.trim() && !busy;
  const at = (h: ShipCheck["hits"][number]) => (
    <span className="cs-ship-at" data-notr>{h.file}:{h.line} <code>{h.mask}</code></span>
  );
  const inFile = c.choice.startsWith("t:");
  return (
    <div className="cs-ship-review">
      <div className="cs-ship-view">
        <iframe key={c.preview} src={c.preview} title={tr("Bản xem trước")} data-testid="cs-ship-frame"
          sandbox="allow-scripts allow-forms allow-modals allow-popups" referrerPolicy="no-referrer" />
      </div>
      <div className="cs-ship-side">
        {err && <Note bad>{tr(err)}</Note>}
        {!!stop.length && (
          <Note bad><p>{tr("Phải bỏ những giá trị này trước khi công khai")}</p>
            <ul>{stop.slice(0, 6).map((h) => <li key={tick(h)}>{hitName(h)}<br />{at(h)}
              {!inFile && <button type="button" className="cs-link" onClick={() => open(h.file)}>
                {trc("Mở tệp", "đưa lên web")}</button>}
            </li>)}</ul>
            {stop.length > 6 && <p className="cs-muted">{tf("và {n} chỗ khác", { n: stop.length - 6 })}</p>}
            <div className="cs-ship-acts"><button type="button" className="cs-chip" data-testid="cs-ship-fixkey"
              onClick={() => seed(tf("Bỏ khóa và mật khẩu khỏi phần chạy trên trình duyệt: {list}.", {
                list: [...new Set(stop.map((h) => `${h.file}:${h.line}`))].slice(0, 8).join(", ") }))}>
              {tr("Nhờ Levitate bỏ khóa này")}</button></div></Note>
        )}
        <section>
          <h3>{tr("Sẽ công khai")}</h3>
          <p>{[c.pages > 1 && tf("có {n} trang", { n: c.pages }), tf("{n} tệp", { n: c.files }), fmtSize(c.bytes)]
            .filter(Boolean).join(" · ")}{" "}
            {c.list.length > 1 && <button type="button" className="cs-link" aria-expanded={all}
              onClick={() => setAll(!all)}>{all ? tr("Ẩn danh sách") : tr("Xem danh sách")}</button>}</p>
          {all && <ul className="cs-ship-files" data-notr>{c.list.map((f) => <li key={f}>{f}</li>)}</ul>}
          {need.map((h) => (
            <label key={tick(h)} className="cs-ship-tick"><input type="checkbox" checked={ticks.has(tick(h))}
              onChange={() => setTicks((s) => {
                const n = new Set(s);
                if (!n.delete(tick(h))) n.add(tick(h));
                return n;
              })} /><span>{hitName(h)}: {tr("sẽ công khai")}{at(h)}</span></label>
          ))}
          {!!c.outside.length && <p className="cs-muted">{tr("Trang sẽ không gọi được tới:")}{" "}
            <span data-notr>{c.outside.slice(0, 6).join(", ")}
              {c.outside.length > 6 && ` +${c.outside.length - 6}`}</span></p>}
          {!!hints.length && <p className="cs-muted">{tr("Có trong trang:")}{" "}
            {hints.slice(0, 4).map((h, i) => <span key={tick(h)}>{i > 0 && ", "}{hitName(h)}{" "}
              <span data-notr>{h.mask}</span></span>)}</p>}
          {!!c.left.length && <p className="cs-muted">{tf("{n} tệp riêng tư hoặc không cần thiết được bỏ lại.",
            { n: c.left.length })}</p>}
        </section>
        <label className="cs-ship-field"><span>{trc("Tên trang", "đưa lên web")}</span>
          <input className="agy-field cs-field" value={title} maxLength={120} data-testid="cs-ship-title"
            onChange={(e) => setTitle(e.target.value)} /></label>
        <Audience value={vis} onChange={setVis} />
        <div className="cs-row-btns">
          {!inFile && <button type="button" className="cs-chip" onClick={back}>
            {trc("Chọn lại", "đưa lên web")}</button>}
          <button type="button" className="cs-chip" data-primary data-testid="cs-ship-go" disabled={!ok}
            onClick={() => { setBusy(true); void publish({ title, visibility: vis, ticks: [...ticks] })
              .finally(() => setBusy(false)); }}>
            {busy ? tr("Đang đưa lên") : site ? tr("Cập nhật") : tr("Đưa lên web")}</button>
        </div>
      </div>
    </div>
  );
}

const Audience = (x: { value: ShipSite["visibility"]; onChange: (v: ShipSite["visibility"]) => void;
  busy?: boolean }) => <Choice legend={tr("Ai mở được")} name="cs-ship-aud" items={AUDIENCE} {...x} />;

function Live({ site, sid, say, asking, ask, other, update, onDown }: {
  site: ShipSite; sid: number; say: (m: string) => void; asking: boolean; ask: (v: boolean) => void;
  other: () => void; update: () => void; onDown: () => void;
}) {
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const url = siteUrl(site);
  useEffect(() => {
    let on = true;
    // Không đọc được dự án lúc này (workspace đang tắt) thì chỉ không nói được bản trên web cũ hay mới.
    shipApi.stale(sid).then((v) => on && setStale(v), (e: unknown) => console.warn("[ship] so với bản trên web", e));
    return () => { on = false; };
  }, [sid, site.at]);
  const run = (p: Promise<unknown>, done: string) => {
    setBusy(true);
    p.then(() => say(done), (e: unknown) => say(tr(msg(e)))).finally(() => setBusy(false));
  };
  if (asking) {
    return (
      <><p>{tr("Đường dẫn sẽ ngừng hoạt động ngay.")}</p>
        <p className="cs-muted">{tr("Đưa lên lại sau này vẫn dùng đường dẫn cũ.")}</p>
        <div className="cs-row-btns">
          <button type="button" className="cs-chip" onClick={() => ask(false)}>{tr("Hủy")}</button>
          <button type="button" className="cs-chip" data-primary data-testid="cs-ship-down-ok" disabled={busy}
            onClick={() => run(shipApi.down(sid).then(onDown), tr("Đã gỡ trang"))}>
            {trc("Gỡ xuống", "đưa lên web")}</button>
        </div></>
    );
  }
  return (
    <>
      <div className="cs-ship-live">
        <b data-notr>{site.title}</b>
        <LinkRow url={url} say={say} testid="cs-ship" quiet={stale} />
        <p className="cs-muted">{tf("Đưa lên {when}", { when: when(site.at) })} ·{" "}
          {tf("{n} lượt mở", { n: site.opens })}</p>
      </div>
      {stale && (
        <div className="cs-ship-build"><div><b>{tr("Bản trên web cũ hơn")}</b>
          <span className="cs-muted">{tr("Dự án đã đổi sau lần đưa lên.")}</span></div>
          <button type="button" className="cs-chip" data-primary data-testid="cs-ship-update" onClick={update}>
            {tr("Cập nhật")}</button></div>
      )}
      <Audience value={site.visibility} busy={busy}
        onChange={(v) => run(shipApi.visibility(sid, v), tr("Đã đổi người xem"))} />
      <div className="cs-row-btns">
        <button type="button" className="cs-chip" data-testid="cs-ship-down" onClick={() => ask(true)}>
          {trc("Gỡ xuống", "đưa lên web")}</button>
        <button type="button" className="cs-chip" data-testid="cs-ship-other" onClick={other}>
          {tr("Đưa lên thứ khác")}</button>
      </div>
    </>
  );
}
