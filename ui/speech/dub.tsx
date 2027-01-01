"use client";
// Lồng tiếng: một video, nhiều thứ tiếng, mỗi thứ tiếng một làn. ElevenLabs làm mất vài phút; rời trang vẫn chạy, và
// phần trăm chỉ hiện khi họ báo thời gian dự kiến.
import { useEffect, useMemo, useState } from "react";
import { useApp, usePref } from "../store";
import { locale, tf, tr, trc } from "../i18n";
import { DUB_CREDIT_PER_MIN, DUB_LANGS, estMinCredits } from "../../shared/speech/data";
import { ago, del, fmtDur, on, running, useItems, usePlan, usePoll, postForm, type Item } from "./client";
import { Field, LangRow, Row, Slider, Toggle } from "./controls";
import { perMin } from "./choose";
import type { Lane } from "./deck";
import { useFrameInfo } from "./frame";
import { fileUrl, itemLane, jobLane, useFileSec, useJob } from "./made";
import { PickPanel } from "./picks";
import { Picture, VideoButton } from "./picture";
import { hush, player } from "./player";
import { Screen } from "./shell";
import { MAX_MB, SourceDrop, SourceRow, sizeText, useSourceFile } from "./source";
import { secOf } from "./transcript";
import type { ItemExtra } from "../../shared/types/speechfollow";
import { useGift } from "./place";
import type { ToolProps } from "./view";

const ACCEPT = "audio/*,video/*", USUAL = ["en", "ja", "ko"], MOST = 9, CAP = 0.95;
const langName = (code: unknown) => tr(DUB_LANGS.find(([c]) => c === code)?.[1] ?? String(code ?? ""));
/** Phần đã chạy so với thời gian ElevenLabs dự kiến; null khi họ không báo. Chưa xong thật thì không quá 95%. */
export function dubPart(it: Pick<Item, "createdAt" | "meta">, now: number): { part: number | null; left: number;
  late: boolean } {
  const all = Number((it.meta as ItemExtra).expectedSec) || 0, gone = Math.max(0, (now - it.createdAt) / 1000);
  return { part: all ? Math.min(CAP, gone / all) : null, left: Math.max(0, all - gone), late: !!all && gone > all };
}
const waitNote = (it: Item, now: number) => {
  const { left, late, part } = dubPart(it, now), stay = tr("Rời trang vẫn chạy, xong sẽ báo.");
  if (late) return tr("Lâu hơn dự kiến, vẫn đang chạy");
  if (part === null) return `${tr("Đang lồng tiếng")}. ${stay}`;
  const t = left < 60 ? tr("còn dưới một phút") : tf("còn khoảng {n} phút", { n: Math.ceil(left / 60) });
  return `${t[0].toLocaleUpperCase(locale())}${t.slice(1)}. ${stay}`;
};
function useClock(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 3000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}
// Nguồn đang mở khi không phải tệp: liên kết vừa dán, hoặc tên một dự án cũ.
let last: { url?: string; name?: string } = {};

export function DubTool({ say }: ToolProps) {
  const { tab } = useFrameInfo();
  const plan = usePlan(), app = useApp(), [file, setFile] = useSourceFile(), sec = useFileSec(file);
  const [src, setSrc] = useState(last), job = useJob("dub", say);
  const [to, setTo] = usePref<string[]>("spDubTo", ["en"]), [from, setFrom] = useState(""),
    [people, setPeople] = useState(0);
  const [bg, setBg] = useState(true), [wm, setWm] = useState(true), [hd, setHd] = useState(false);
  // Chưa có video thì chưa có bản nào để bày: chỉ đọc danh sách khi biết đang làm với video nào.
  const [items, setItems] = useItems(file || src.name || src.url ? ["dub"] : []);
  usePoll(items, setItems, "dub");
  const [stock, setStock] = useState(false), [a, setA] = useState(""), [b, setB] = useState("");
  const [active, setActive] = useState(""), [show, setShow] = useState(false);
  const open = (x: typeof last) => { last = x; setSrc(x); setActive(""); setShow(false); job.setErr(""); };
  const take = (f: File) => { hush(tab.k); open({}); setFile(f); };
  const fresh = () => { hush(tab.k); open({}); setFile(null); };
  const reopen = (it: Item) => { open({ name: it.title }); setActive(it.id); };
  useGift("dub", ({ item }) => { if (item) reopen(item); });
  // Các bản của cùng một video mang cùng tên, kể cả bản làm từ lần trước.
  const name = src.name ?? (src.url ? src.url.replace(/^https?:\/\//, "").slice(0, 80) : file?.name ?? "");
  const mine = useMemo(() => (items ?? []).filter((x) => name && x.title === name), [items, name]);
  const now = useClock(mine.some(running)), original = !src.name && !src.url ? file : null;
  const clean = on(plan, "dubClean"), marked = !clean || wm;
  const rate = marked ? DUB_CREDIT_PER_MIN.marked : DUB_CREDIT_PER_MIN.clean;
  // Cắt đoạn thì chỉ tính đoạn đó; bỏ trống "Đến" là tới hết tệp.
  const s0 = secOf(a), s1 = secOf(b), part = s1 > s0 ? (sec ? Math.min(sec, s1) : s1) - s0 : Math.max(0, sec - s0);
  const ready = (!!original || !!src.url) && !!to.length;
  const run = () => job.run(async (signal) => {
    const bad: string[] = [];
    let sent = 0;
    for (const target of to) {
      const fd = new FormData();
      if (original) fd.set("file", original, original.name); else fd.set("url", src.url ?? "");
      const o = { target, source: from, speakers: people || "", keepBackground: bg, watermark: marked, hd,
        noClone: stock,
        start: s0, end: s1 };
      for (const [k, v] of Object.entries(o)) fd.set(k, String(v));
      try {
        const j = await postForm<{ item: Item }>("dub", fd, signal);
        setItems((l) => [j.item, ...(l ?? [])]);
        sent++;
      } catch (e) {
        if (signal.aborted) return;
        bad.push(`${langName(target)}: ${(e as Error).message}`);
      }
    }
    if (sent) say(tf("Đang lồng {n} thứ tiếng", { n: sent }));
    if (bad.length) throw new Error(bad.join(" "));
  });
  const remove = (it: Item) => app.confirm("Xóa bản này?",
    "Bản này và tệp của nó sẽ bị xóa, không hoàn tác được.", "Xóa",
    () => del("items", it.id).then(() => {
      if (player.now().src === it.url) player.close();
      setItems((l) => l?.filter((x) => x.id !== it.id) ?? null);
    }).catch((e: Error) => say(e.message)));
  const lanes: Lane[] = [
    ...jobLane(job, { name: trc("Đang gửi", "Speech"), title: name, again: () => void run() }),
    ...mine.map((it) => itemLane(it, { name: langName(it.meta.target), title: name, onDelete: () => remove(it),
      ...(running(it) ? { run: { part: dubPart(it, now).part, note: waitNote(it, now) } }
        : it.meta.status === "failed"
          ? { src: undefined, err: { text: String(it.meta.error || tr("Không lồng tiếng được.")) } }
          : {}) })),
    ...(original ? [{ id: "src", name: tr("Bản gốc"), title: name, src: fileUrl(original), sec }] : [])];
  const cur = lanes.find((l) => l.id === active) ?? lanes.find((l) => l.src) ?? lanes[0];
  const dubbed = mine.find((x) => x.id === cur?.id && x.mime?.startsWith("video"));
  const film = original?.type.startsWith("video") ? original : null, seen = !!film || !!dubbed;
  const flip = (c: string) => setTo(to.includes(c) ? to.filter((x) => x !== c) : [...to, c]);
  // Thứ tiếng hay dùng đứng đầu, còn lại theo thứ tự quen của danh sách; bật tắt không làm hàng nào nhảy chỗ.
  const langs = [...USUAL, ...DUB_LANGS.map(([c]) => c).filter((c) => !USUAL.includes(c))];
  const auto = trc("Tự đếm", "Speech"), cutOn = !!(s0 || s1);
  const changed = [!!from, !!people, !bg, clean && !wm, cutOn, hd, stock].filter(Boolean).length;
  const reset = () => { setFrom(""); setPeople(0); setBg(true); setWm(true); setA(""); setB(""); setHd(false);
    setStock(false); };
  const info = original ? [sec ? fmtDur(sec) : "", sizeText(original.size)].filter(Boolean).join(" · ")
    : src.url ? tr("Video gốc nằm ở liên kết đã dán") : mine[0] ? ago(mine[0].createdAt) : "";
  const source = { accept: ACCEPT, onFile: take };
  const look = seen && <VideoButton on={show} onClick={() => setShow(!show)} />;
  if (!name) {
    return <Screen page={<SourceDrop title={tr("Đưa video vào đây")} icon="translate" {...source}
      link={{ onLink: (url) => { setFile(null); open({ url }); } }}
      note={tf("Video hoặc bản thu, tới {n} MB. Lớn hơn thì dán liên kết. {m} thứ tiếng.",
        { n: MAX_MB, m: DUB_LANGS.length })} />} />;
  }
  const into = trc("Lồng sang", "Speech");
  return <Screen tall
    picks={!src.name && <PickPanel k="to" label={into} value={to.length ? to.map(langName).join(", ")
      : trc("Chọn thứ tiếng", "Speech")} />}
    sides={[{ k: "to", title: into, body: langs.map((c) => <Toggle key={c} label={langName(c)} checked={to.includes(c)}
      onChange={() => flip(c)} />) }]}
    set={src.name ? null : { say: <>
      <LangRow id="src" label={trc("Tiếng gốc", "Speech")} value={from} onChange={setFrom} />
      <Row id="nsp" label="Số người nói" value={people ? <span className="num">{people}</span> : auto}>
        <Slider label={trc("Số người", "Speech")} min={0} max={MOST} step={1} value={people}
          show={people ? String(people) : auto} left={auto} right={String(MOST)} onChange={setPeople} /></Row>
      <Toggle label="Dùng giọng có sẵn" checked={stock} onChange={setStock} /></>,
    sound: <Toggle label="Giữ nhạc nền" checked={bg} onChange={setBg} />,
    more: <>
      <Row id="cut" label="Đoạn cần lồng" value={cutOn ? <span
        className="num">{fmtDur(s0)} – {s1 ? fmtDur(s1) : trc("hết", "Speech")}</span>
        : trc("Cả bài", "Speech")}><div className="sx-two">
        <Field label={trc("Từ", "Speech")} value={a} onChange={setA} placeholder="0:00" maxLength={8} />
        <Field label={trc("Đến", "Speech")} value={b} onChange={setB} placeholder={trc("hết", "Speech")}
          maxLength={8} /></div></Row>
      <Toggle label="Hình nét nhất" checked={hd} onChange={setHd} />
      <Toggle label="Gắn watermark" checked={marked} onChange={setWm} disabled={!clean} hint={clean
        ? tf("Tắt thì tốn thêm {n}%",
          { n: Math.round((DUB_CREDIT_PER_MIN.clean / DUB_CREDIT_PER_MIN.marked - 1) * 100) })
        : "Gói hiện tại luôn có watermark"} /></> }}
    changed={changed} onReset={reset}
    act={src.name ? null : { label: trc("Lồng tiếng", "Speech"), icon: "translate", run: () => void run(),
      disabled: !ready, note: !to.length ? "Chọn ít nhất một thứ tiếng." : undefined, busy: job.busy,
      price: ready ? part ? estMinCredits(part, rate) * to.length : perMin(rate * to.length) : undefined }}
    page={<><SourceRow name={name} info={info} onOther={fresh} source={source}>{look}</SourceRow>
      {show && seen && <Picture file={film} video={dubbed?.url ?? undefined} src={cur?.src} />}</>}
    deck={{ lanes, active: cur?.id, onActive: setActive, keep: "time", title: cur?.name }} />;
}
