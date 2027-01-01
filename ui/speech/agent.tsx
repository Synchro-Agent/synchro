"use client";
// Trợ lý giọng nói: gọi bằng micro theo cấu hình của người dùng. Có Eleven Realtime thì nghe, nghĩ, nói đều ở
// ElevenLabs; không thì chạy nối tiếp (chép lời, model chat của Synchro, giọng ElevenLabs đọc). Lời thoại hiện ngay
// thành kịch bản và được lưu khi gác máy.
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, usePref } from "../store";
import { copySay } from "../copytext";
import { locale, tf, tr, trc } from "../i18n";
import { endHold } from "../livehold";
import { takeMic, type MicWhy } from "../mic";
import { PhIcon } from "../phicon";
import { startRealtime, type RtHandlers, type RtPhase } from "../realtime";
import { startCascade } from "../voicecall";
import { AGENT_CREDIT_PER_MIN, AGENT_TEMPLATES } from "../../shared/speech/data";
import type { Swap } from "../../shared/types/speechfollow";
import { checkMic, del, fmtDur, micError, post, refreshPlan, useMyVoices, usePlan, type Item,
  type Voice } from "./client";
import { Area, Field, LangRow, Line, Pick, Slider, Toggle } from "./controls";
import { perMin, priceFor, useModel, useVoicePick } from "./choose";
import { flushCalls, queueCall } from "./keep";
import { useLevels } from "./levels";
import { Failed, readItem, useMade } from "./made";
import { Script } from "./script";
import { In, Pearl, Screen } from "./shell";
import type { ToolProps } from "./view";

// langSet: người dùng tự chọn ngôn ngữ cố định (bản trước lưu sẵn "vi"; chưa tự chọn thì tự nhận).
type Cfg = { name: string; first: string; prompt: string; lang: string; langSet?: boolean; voiceId: string;
  voiceName: string; interrupt: boolean; eager: number; maxMin: number };
const T0 = AGENT_TEMPLATES[0];
const CFG0: Cfg = { name: T0.name, first: T0.first, prompt: T0.prompt, lang: "", voiceId: "", voiceName: "",
  interrupt: true, eager: 50, maxMin: 10 };
type Turn = { who: "ai" | "me"; text: string };
type Conn = { close: () => void; sync?: () => void };
const ABOUT: Record<string, string> = {
  "Trợ lý chung": "Chuyện gì cũng được", "Chăm sóc khách hàng": "Nghe rồi hướng dẫn",
  "Gia sư tiếng Anh": "Luyện nói, sửa lỗi nhẹ nhàng", "Lễ tân phòng khám": "Đặt lịch, hỏi giờ khám",
  "Tư vấn bán hàng": "Hỏi nhu cầu, gợi ý sản phẩm", "Đặt phòng khách sạn": "Ngày ở, số khách, loại phòng",
  "Bạn đọc sách": "Bàn về cuốn sách đang đọc",
};
const LENGTHS = [3, 5, 10, 30];
const same = (a: string, b: string) => a === b || a === tr(b);

export function AgentTool({ say, go, voice: shared }: ToolProps) {
  const app = useApp(), plan = usePlan(), rt = !!plan?.realtime, m = useModel("agent"), mine = useMyVoices();
  const [cfg, setCfg] = usePref<Cfg>("spAgent", CFG0);
  const c0 = { ...CFG0, ...cfg, ...(cfg.langSet ? {} : { lang: "" }) };
  // Tên, lời chào, cách làm việc còn đúng chữ gốc của một mẫu: hiện và dùng theo ngôn ngữ giao diện. So cả bản tiếng
  // Anh của mẫu, để đổi cài đặt khi đang ở tiếng Anh rồi quay về tiếng Việt vẫn thấy chữ Việt. Chữ tự gõ giữ nguyên.
  const loc = (v: string, k: "name" | "first" | "prompt") => {
    const t = AGENT_TEMPLATES.find((x) => x[k] === v || tr(x[k], "en") === v);
    return t ? tr(t[k]) : v;
  };
  const c = { ...c0, name: loc(c0.name, "name"), first: loc(c0.first, "first"), prompt: loc(c0.prompt, "prompt") };
  const set = (p: Partial<Cfg>) => setCfg({ ...c, ...p });
  const [phase, setPhase] = useState<"idle" | RtPhase>("idle"), [lines, setLines] = useState<Turn[]>([]);
  const [caption, setCaption] = useState(""), [heard, setHeard] = useState(""), [sec, setSec] = useState(0);
  const [muted, setMuted] = useState(false), [micErr, setMicErr] = useState("");
  const made = useMade("agent", say), old = made.items.find((x) => x.id === made.active);
  const [past, setPast] = useState<{ id: string; lines: Turn[] } | null>(null);
  const conn = useRef<Conn | null>(null), turns = useRef<Turn[]>([]), secs = useRef(0), mute = useRef(false);
  const said = useRef(""), told = useRef("");
  useEffect(() => { mute.current = muted; conn.current?.sync?.(); }, [muted]);
  const micLv = useRef(0), aiLv = useRef(0);
  const both = useMemo(() => ({ get current() { return Math.max(micLv.current, aiLv.current); },
    set current(_v) {} }), []);
  const live = phase !== "idle", talking = live && phase !== "connecting", wave = useLevels(both, talking);

  const voiceId = c.voiceId || shared?.id || "";
  const voice = mine?.find((v) => v.id === voiceId) ?? (shared?.id === voiceId ? shared : null);
  const who = useVoicePick({ label: trc("Giọng trợ lý", "Speech"), voice, onCreate: () => go("create"),
    onVoice: (v: Voice) => set({ voiceId: v.id, voiceName: v.name }) });

  useEffect(() => {
    if (!talking) return;
    const t = setInterval(() => setSec(++secs.current), 1000);
    return () => clearInterval(t);
  }, [talking]);
  // Cuộc gọi đang chạy hay đang nối: hủy ac là micro và kết nối đóng ở bất cứ bước nào, kể cả khi quyền tới muộn.
  const run = useRef<{ ac: AbortController; free: () => void } | null>(null);
  const end = (msg?: string, why?: MicWhy) => {
    const r = run.current;
    if (!r) return;
    run.current = null;
    r.free(); r.ac.abort(); conn.current = null;
    // Câu đang nói dở lúc gác máy cũng là lời thoại.
    const rest: Turn[] = [];
    if (said.current) rest.push({ who: "me", text: said.current });
    if (told.current) rest.push({ who: "ai", text: told.current });
    said.current = ""; told.current = "";
    const ls = turns.current = [...turns.current, ...rest];
    setLines(ls); setPhase("idle"); setCaption(""); setHeard(""); setMuted(false);
    // Gọi nối tiếp trừ credit theo từng lần nghe và đọc: đọc lại số còn lại ở đầu trang.
    if (why !== "page") void refreshPlan();
    if (msg) say(msg);
    if (!ls.length) return;
    queueCall({ title: `${c.name} · ${new Date().toLocaleString(locale())}`, lines: ls, seconds: secs.current,
      lang: c.lang });
    // Trang đang đóng: gửi đi mà không kịp nghe trả lời rồi gửi lại lần sau sẽ thành hai bản. Để lần mở sau lưu.
    if (why === "page") return;
    void flushCalls().then(({ error }) => { if (error && why !== "signout") say(error); });
  };
  const leave = useRef(() => {});
  useEffect(() => {
    leave.current = () => {
      if (!run.current) return;
      end();
      say(turns.current.length ? "Đã kết thúc cuộc gọi và tắt micro. Lời thoại nằm trong Đã tạo." : "Đã tắt micro.");
    };
  });
  useEffect(() => () => leave.current(), []);
  // Lời thoại lần trước chưa lên được máy chủ (trang đóng giữa cuộc gọi, mất mạng): lưu nốt khi mở lại.
  useEffect(() => { void flushCalls(); }, []);

  const start = async () => {
    run.current?.ac.abort();
    const r = { ac: new AbortController(), free: takeMic((why) => end(undefined, why)) }, { signal } = r.ac;
    run.current = r; turns.current = []; said.current = ""; told.current = ""; secs.current = 0;
    setLines([]); setSec(0); setPhase("connecting"); setMicErr(""); made.setActive("");
    // Lỗi micro nằm lại trên trang cho tới lần gọi sau, nên không báo thêm một lần ở góc.
    const fail = (text: string, mic: boolean) => {
      run.current = null; r.free(); r.ac.abort(); setPhase("idle");
      if (mic) setMicErr(text); else say(text);
    };
    // Mở thử micro trước: trình duyệt chặn thì nói rõ cách cho phép ngay trên trang, không để nút đứng im.
    const bad = await checkMic();
    if (signal.aborted) return;
    if (bad) { fail(bad, true); return; }
    try {
      const s = await post<{ value?: string; url: string; model: string; voice: string; cascade?: boolean;
        hold?: string;
        swaps?: Swap[] }>("agent/session", { model: m.id, voice: voiceId, prompt: c.prompt, lang: c.lang,
        eagerness: c.eager < 34 ? "low" : c.eager < 67 ? "medium" : "high", interrupt: c.interrupt, maxMin: c.maxMin });
      if (signal.aborted) { endHold(s.hold, 0); return; }
      m.took(s.swaps);
      const handlers: RtHandlers = {
        onPhase: setPhase,
        onCaption: (t) => { told.current = t; setCaption(t); },
        onUser: (t) => { said.current = t; setHeard(t); },
        onTurn: (u, a) => {
          turns.current = [...turns.current, ...(u ? [{ who: "me" as const, text: u }] : []), { who: "ai", text: a }];
          said.current = ""; told.current = "";
          setLines(turns.current); setCaption(""); setHeard("");
        },
        onError: (t) => say(t), onClose: () => end("Cuộc gọi đã kết thúc"),
      };
      const common = { micLevel: micLv, outLevel: aiLv, muted: () => mute.current, barge: () => c.interrupt,
        greet: c.first, signal };
      let x: Conn;
      if (s.cascade || !s.value) {
        x = await startCascade({ ...common, system: c.prompt, voice: voiceId || undefined, maxSeconds: c.maxMin * 60 },
          handlers);
      } else {
        if (voiceId && !s.voice) say("Giọng đã chọn chưa dùng được cho cuộc gọi, trợ lý dùng giọng mặc định.");
        x = await startRealtime({ ...common, url: s.url, model: s.model, secret: s.value, hold: s.hold }, handlers);
      }
      if (signal.aborted) x.close(); else conn.current = x;
    } catch (e) {
      if (signal.aborted) return;
      const name = (e as { name?: string } | null)?.name ?? "", mic = micError(e);
      const text = /^(NotAllowed|NotFound|NotReadable|Security|Overconstrained|Abort)Error$/.test(name)
        ? mic : (e as Error).message || mic;
      fail(text, text === mic);
    }
  };

  // ---- cuộc gọi cũ ----
  const wait = old && past?.id !== old.id ? old.id : "";
  useEffect(() => {
    if (!wait) return;
    let on = true;
    readItem<{ lines: Turn[] }>(wait).then((j) => on && setPast({ id: wait, lines: j.data?.lines ?? [] }),
      (e: Error) => { if (on) { say(e.message); setPast({ id: wait, lines: [] }); } });
    return () => { on = false; };
  }, [wait, say]);
  const drop = (it: Item) => app.confirm("Xóa cuộc gọi này?", "Lời thoại sẽ bị xóa, không hoàn tác được.", "Xóa",
    () => del("items", it.id).then(() => made.setItems((l) => l.filter((x) => x.id !== it.id)))
      .catch((e: Error) => say(e.message)));
  const back = () => { made.setActive(""); setLines([]); setMicErr(""); };

  const shown: Turn[] = old ? (past?.id === old.id ? past.lines : []) : [...lines,
    ...(heard ? [{ who: "me" as const, text: heard }] : []), ...(caption ? [{ who: "ai" as const, text: caption }]
      : [])];
  const text = shown.map((l) => `${l.who === "me" ? trc("Bạn", "Speech") : c.name}: ${l.text}`).join("\n");
  const cost = rt ? m.model?.cost ?? perMin(AGENT_CREDIT_PER_MIN) : null, open = live || !!old || !!lines.length;
  const eager = c.eager < 34 ? tr("Kiên nhẫn") : c.eager < 67 ? tr("Vừa") : tr("Nhanh");
  const keys: (keyof Cfg)[] = ["name", "first", "prompt", "lang", "interrupt", "eager", "maxMin"];
  // Chọn một trợ lý khác không phải là tùy chỉnh: so với đúng trợ lý đang chọn.
  const chosen = AGENT_TEMPLATES.find((t) => same(c.prompt, t.prompt) && same(c.first, t.first));
  const base = { ...CFG0, ...(chosen && { name: tr(chosen.name), first: tr(chosen.first),
    prompt: tr(chosen.prompt) }) };
  const changed = m.changed + keys.filter((k) => c[k] !== base[k]
    && !(typeof base[k] === "string" && same(c[k] as string, base[k] as string))).length;
  const list = <><Pearl /><In>
    {micErr && <Failed text={micErr} />}
    {AGENT_TEMPLATES.map((t) => (
      <button key={t.label} type="button" className={`sx-bl bare ${chosen === t ? "on" : ""}`}
        aria-pressed={chosen === t}
        onClick={() => set({ name: tr(t.name), first: tr(t.first), prompt: tr(t.prompt) })}>
        <b className="cut">{t.label}</b><small className="cut">{ABOUT[t.label]}</small>
        {chosen === t ? <PhIcon ph="check" /> : <span />}</button>))}
  </In></>;
  const call = <>{live && <Pearl level={both} on={talking} />}<In>
    {live && !shown.length && <><h2>{phase === "connecting" ? trc("Đang nối", "Speech") : "Nói đi, đang nghe"}</h2>
      <p className="sx-lead">Lời của hai bên hiện ở đây.</p></>}
    {!live && !shown.length && <p className="sx-p">{old && past?.id !== old.id ? "Đang mở lời thoại"
      : "Cuộc gọi này không có lời thoại."}</p>}
    <div aria-live="polite"><Script lines={shown.map((l, i) => ({ id: String(i), who: l.who, text: l.text }))}
      names={{ me: trc("Bạn", "Speech"), ai: old ? old.title.split(" · ")[0] : c.name }} /></div>
  </In></>;
  return <Screen page={open ? call : list} onBack={open && !live ? back : undefined} notes={m.notes}
    picks={!live && who.pick} sides={[!live && who.side]}
    foot={live ? <button type="button" className="sx-tb" aria-pressed={muted} onClick={() => setMuted(!muted)}>
      <PhIcon ph={muted ? "microphone" : "microphone-slash"} /><span>{muted ? "Bật micro" : "Tắt micro"}</span></button>
      : open && !!shown.length && <><button type="button" className="sx-tb"
        onClick={() => void copySay(text, say, "Đã sao chép")}><PhIcon ph="copy" /><span>Chép lời thoại</span></button>
        <span className="grow" />{old && <button type="button" className="sx-tb" onClick={() => drop(old)}>
          Xóa cuộc gọi này</button>}</>}
    set={live ? null : { say: <>
      <Field label="Tên" value={c.name} onChange={(name) => set({ name })} maxLength={60} />
      <Area label={trc("Lời chào", "Speech")} value={c.first} onChange={(first) => set({ first })} rows={2}
        maxLength={1000} placeholder={tr("Để trống thì trợ lý chờ bạn nói trước")} />
      <Area label="Cách làm việc" value={c.prompt} onChange={(prompt) => set({ prompt })} rows={4} maxLength={8000} />
      <Toggle label="Cho nói chen" checked={c.interrupt} onChange={(interrupt) => set({ interrupt })} />
      <Slider label="Chờ bạn nói hết" min={0} max={100} step={1} value={c.eager} show={eager} left={tr("Kiên nhẫn")}
        right={tr("Nhanh")} onChange={(v) => set({ eager: v })} />
      <LangRow value={c.lang} onChange={(lang) => set({ lang, langSet: true })} />
      <Pick id="max" label="Gọi tối đa" value={String(c.maxMin)} onChange={(v) => set({ maxMin: Number(v) })}
        options={LENGTHS.map((n) => ({ k: String(n), name: tf("{n} phút", { n }) }))} /></>, more: rt && m.row }}
    changed={changed} isNew={m.isNew}
    onReset={() => { setCfg({ ...base, voiceId: c.voiceId, voiceName: c.voiceName }); m.reset(); }}
    act={live
      ? { label: trc("Kết thúc", "Speech"), icon: "phone-x", tone: "plain", run: () => end(),
        price: cost ? priceFor(cost, { sec }) : undefined }
      : { label: open ? trc("Gọi lại", "Speech") : trc("Gọi", "Speech"), icon: "phone", run: () => void start(),
        price: cost ?? undefined }}
    deck={live ? { lanes: [{ id: "call", name: c.name, sub: "", title: c.name, peaks: wave, live: true,
      voice: voiceId || undefined }],
      onActive: () => {}, title: phase === "connecting" ? trc("Đang nối", "Speech")
        : tf("Đang nói chuyện với {name}", { name: c.name }),
      rec: { on: true, label: trc("Kết thúc", "Speech"), icon: "phone-x", onClick: () => end(), time: fmtDur(sec),
        twin: true } }
        : null} />;
}
