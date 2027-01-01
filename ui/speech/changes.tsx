"use client";
// "ElevenLabs đổi gì": trang của quản trị viên. Công cụ mới bật tới đâu, thay đổi theo ngày, các nguồn Synchro đang
// đọc, model mặc định của từng công cụ và model không dùng. Thành viên không có trang này.
import { useEffect, useRef, useState } from "react";
import { NO_SERVER } from "../apierr";
import { locale, tf, tr, trc } from "../i18n";
import { Spinner } from "../spinner";
import type { AdminTool, FollowChange, FollowSource, SpeechAdmin, SpeechAdminAction,
  ToolKey } from "../../shared/types/speechfollow";
import { ago, fmtNum, reloadVoices } from "./client";
import { FoldGroup, H2, Line, Option, Row, Seg, Toggle } from "./controls";
import { reloadCatalog } from "./follow";
import { PickPanel } from "./picks";
import { Screen } from "./shell";
import type { ToolProps } from "./view";

async function admin(body?: SpeechAdminAction): Promise<SpeechAdmin & { changed?: boolean }> {
  const r = await fetch("/api/admin/speech", body ? { method: "POST", body: JSON.stringify(body),
    headers: { "content-type": "application/json" } } : undefined).catch(() => { throw new Error(NO_SERVER); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Lỗi ${r.status}`);
  return j;
}

const toolNames = (): Record<ToolKey, string> => ({ tts: "Đọc văn bản", dialogue: "Hội thoại",
  speak: "Đọc câu trả lời", stt: trc("Chép lời", "Speech"), live: "Chép lời trực tiếp", agent: "Trợ lý giọng nói",
  sfx: "Tiếng động", music: "Nhạc", videoMusic: "Nhạc cho video", stems: trc("Tách giọng hát và nhạc", "Speech"),
  isolate: trc("Lọc tạp âm", "Speech"), changer: trc("Đổi giọng", "Speech"), design: "Tạo giọng",
  remix: trc("Biến đổi giọng", "Speech"), dub: trc("Lồng tiếng", "Speech"), podcast: "Podcast", book: "Sách nói",
  native: trc("Trình đọc cho trang web", "Speech"), align: trc("Khớp lời", "Speech") });
type Change = FollowChange["items"][number];
const KIND = (k: Change["kind"]) => ({ model: "Model", voice: "Giọng", tool: trc("Công cụ", "thay đổi"),
  param: trc("Thông số", "Speech"), format: trc("Tệp", "Speech"), default: "Mặc định", plan: "Gói",
  price: trc("Giá", "Speech"), source: trc("Nguồn", "Speech") })[k];
const WHAT = (w: Change["what"]) => ({ new: trc("mới", "Speech"), changed: trc("đổi", "Speech"),
  ending: trc("sắp ngừng", "Speech"), gone: trc("đã ngừng", "Speech"), back: "đã trở lại" })[w];
const sourceName = (k: FollowSource["key"]) => ({ models: "Model và gói", spec: "Mô tả API",
  docs: trc("Trang model", "Speech"), live: "Chép lời trực tiếp" })[k];
const clock = (t: number) => new Date(t).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
const dayOf = (t: number) => new Date(t).toLocaleDateString(locale(),
  { day: "numeric", month: "long", year: "numeric" });

/** Gom các lượt đọc cùng ngày lại; ngày mới nhất ở trên. */
export function byDay(l: FollowChange[]): [day: string, items: Change[]][] {
  const out = new Map<string, Change[]>();
  for (const c of [...l].sort((a, b) => b.at - a.at)) {
    if (c.items.length) out.set(dayOf(c.at), [...(out.get(dayOf(c.at)) ?? []), ...c.items]);
  }
  return [...out];
}

export function ChangesTool({ say }: ToolProps) {
  const [d, setD] = useState<SpeechAdmin | null>(null), name = toolNames();
  const [err, setErr] = useState(""), [busy, setBusy] = useState("");
  const sayRef = useRef(say);
  useEffect(() => { sayRef.current = say; });
  const load = () => {
    setErr("");
    // Mở trang là đã xem: dấu ở menu credit tắt đi.
    admin().then((j) => { setD(j); return admin({ action: "seen" }); }).then(setD)
      .catch((e: Error) => setErr(e.message));
  };
  useEffect(load, []);
  const send = async (id: string, a: SpeechAdminAction) => {
    setBusy(id);
    try {
      const j = await admin(a);
      setD(j);
      if (a.action === "check") say(tr(j.changed ? "Đã đọc xong, có thay đổi mới" : "Không có gì mới"));
      void reloadCatalog();
      // Máy chủ vừa đọc lại cả giọng: trang đang mở lấy luôn, không đợi vòng hỏi sau.
      if (a.action === "check") void reloadVoices();
    } catch (e) { say((e as Error).message); } finally { setBusy(""); }
  };
  const checking = busy === "check" || !!d?.state.running;
  // Máy chủ trả tên đã dịch sang tiếng Việt kèm nguyên văn của ElevenLabs: giao diện tiếng Anh dùng nguyên văn.
  const said = (t: AdminTool) => (locale() === "en-US" ? t.orig : t);
  const tool = (t: AdminTool) => (
    <div key={t.id} className={`sx-ft ${t.state === "listed" || t.state === "gone" ? "off" : ""}`}>
      <span><b data-notr>{said(t).name}</b>
        <small data-notr={t.why ? undefined : true}>{t.why ?? said(t).desc}</small></span>
      {t.state !== "listed" && t.state !== "gone" && (
        <Seg label={said(t).name} showLabel={false} value={t.state}
          onChange={(state) => void send(t.id, { action: "tool", id: t.id, state })}
          options={[["off", trc("Tắt", "Speech")], ["admin", trc("Quản trị", "Speech")],
            ["open", trc("Mọi người", "Speech")]]} />)}
    </div>
  );
  const days = byDay(d?.changes ?? []);
  const page = (
    <div className="sx-in">
      {err && <p className="sx-err" role="alert"><span>{err}</span>
        <button type="button" className="sx-btn sm" onClick={load}>Thử lại</button></p>}
      {!d && !err && <p className="sx-live" role="status"><Spinner className="sx-spin" />Đang tải…</p>}
      {!!d?.tools.length && <><h2>Công cụ mới</h2><div className="sx-fl">{d.tools.map(tool)}</div></>}
      {days.map(([day, l]) => (
        <section key={day}><h2 className="sx-gap">{day}</h2>
          <ul className="sx-ch">{l.map((c, i) => (
            <li key={i}><span>{KIND(c.kind)}</span><p>{c.text}</p><small>{WHAT(c.what)}</small></li>))}</ul>
              </section>))}
      {d && !days.length && <p className="sx-p">Chưa có thay đổi nào được ghi lại.</p>}
    </div>
  );
  const used = (k: ToolKey) => d?.models.filter((m) => m.tools.includes(k) && m.stage !== "retired") ?? [];
  const blocked = d?.models.filter((m) => m.blocked).length ?? 0;
  const state = d && (
    <FoldGroup>
      <section><H2>Tự kiểm tra</H2>
        <Line label={trc("Lần cuối", "Speech")} value={d.state.last ? ago(d.state.last) : "chưa có"} />
        <Line label={trc("Lần tới", "Speech")}
          value={d.state.off || !d.state.next ? "đang tắt" : clock(d.state.next)} /></section>
      <section><H2>Nguồn</H2>
        {d.sources.map((s) => <Line key={s.key} label={sourceName(s.key)} value={s.ok ? trc("tốt", "Speech")
          : <span className="sx-bad" title={s.why}>{tf("lỗi từ {time}",
            { time: s.since ? clock(s.since) : "?" })}</span>} />)}
        <p className="sx-p">Nguồn lỗi thì giữ danh mục cũ, người dùng không bị ảnh hưởng.</p></section>
      <section><H2>Mặc định</H2>
        {d.defaults.filter((x) => x.options.length).map((x) => (
          <Row key={x.tool} id={`def-${x.tool}`} label={name[x.tool]}
            value={<span data-notr>{x.options.find((o) => o.id === x.id)?.name ?? "—"}</span>}>
            {(close) => {
              const put = (id: string | null) => { close(); void send(x.tool,
                { action: "default", tool: x.tool, id }); };
              return <>
                <Option label="Tự chọn bản mới nhất ổn định" on={!x.pinned} onClick={() => put(null)} />
                {x.options.map((o) => <Option key={o.id} label={<span data-notr>{o.name}</span>}
                  on={x.pinned && o.id === x.id} onClick={() => put(o.id)} />)}</>;
            }}
          </Row>))}
        <Row id="block" label="Model không dùng" value={blocked ? fmtNum(blocked) : "Không có"}>
          {(Object.keys(name) as ToolKey[]).filter((k) => used(k).length).map((k) => (
            <div key={k}><h3>{name[k]}</h3>{used(k).map((m) => (
              <Toggle key={m.id} label={m.name} hint={m.blocked && !m.blocked.byAdmin ? m.blocked.why : undefined}
                checked={!m.blocked} disabled={!!busy}
                onChange={(v) => void send(m.id, { action: "block", model: m.id, on: !v })} />))}</div>))}
        </Row></section>
    </FoldGroup>
  );
  return <Screen title={tr("ElevenLabs đổi gì")} page={page}
    picks={d && <PickPanel k="state" label="Nguồn và mặc định" value={d.state.last ? ago(d.state.last) : "chưa có"} />}
    sides={[state && { k: "state", title: tr("Nguồn và mặc định"), body: state }]}
    act={{ label: checking ? "Đang kiểm tra" : "Kiểm tra ngay", tone: "plain",
    icon: "arrow-clockwise", disabled: checking, run: () => void send("check", { action: "check" }) }} />;
}
