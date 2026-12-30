"use client";
// Đổi giọng và Lọc tạp âm: một tệp vào, một bản mới ra, hai làn chạy cùng giờ để so ngay với bản gốc.
import { useState } from "react";
import * as I from "../icons";
import { each, type BulkAct } from "../bulk";
import { tf, tr, trc } from "../i18n";
import { VOICE_CREDIT_PER_MIN } from "../../shared/speech/data";
import { del, download, on, usePlan, type Item } from "./client";
import { H2, Line, Row, Slider, Toggle } from "./controls";
import { perMin, priceFor, setFields, useModel, useVoiceBox } from "./choose";
import { Recent, fileOfItem, itemLane, jobLane, sendForm, toClone, useFileTool } from "./made";
import { Screen } from "./shell";
import { MAX_MB, sourceFile } from "./source";
import type { Swap } from "../../shared/types/speechfollow";
import type { ToolProps } from "./view";

// ElevenLabs không nhận đoạn ngắn hơn chừng này để đổi giọng. Nói ngay khi có tệp, không chờ gửi lên mới biết.
const MIN_CHANGER_SEC = 4.6;
const ACCEPT = "audio/*,video/*";
type Made = { item: Item; swaps?: Swap[] };
const pct = (n: number) => `${Math.round(n)}%`;

export function ChangerTool({ say, voice, setVoice, go }: ToolProps) {
  const t = useFileTool("changer", ACCEPT, say), m = useModel("changer"), { file, sec, job, made } = t;
  const [stab, setStab] = useState(50), [sim, setSim] = useState(75), [style, setStyle] = useState(0);
  const [boost, setBoost] = useState(true), [den, setDen] = useState(false);
  const box = useVoiceBox({ label: trc("Đổi sang", "Speech"), voice, onVoice: setVoice, note: m.note("voice"),
    onCreate: () => go("create") });
  const max = m.limits.maxSec ?? 300;
  const bad = file && sec > 0 ? sec < MIN_CHANGER_SEC
    ? tf("Bản thu dài {n} giây, cần ít nhất {m} giây.", { n: sec.toLocaleString(undefined,
      { maximumFractionDigits: 1 }),
      m: MIN_CHANGER_SEC.toLocaleString() })
    : sec > max ? tf("Bản thu dài hơn {n} phút. Cắt ngắn rồi thử lại.", { n: Math.round(max / 60) }) : "" : "";
  const run = () => job.run(async (signal) => {
    if (!file || !voice) return;
    const fd = new FormData();
    fd.set("file", file, file.name);
    setFields(fd, { voice: voice.id, voiceName: voice.name, stability: stab / 100, similarity: sim / 100,
      style: style / 100, boost, denoise: den, ...m.fields });
    const j = await sendForm<Made>("changer", fd, signal);
    m.took(j.swaps); t.added(j.item);
  });
  const lanes = [
    ...jobLane(job, { name: voice?.name ?? "", title: file?.name ?? "", again: () => void run() }),
    ...t.items.map((it) => itemLane(it, { name: String(it.meta.voiceName || tr("Giọng mới")), sub: tr("Giọng mới"),
      fresh: it.id === made.fresh, onDelete: () => made.remove(it) })),
    ...t.src()];
  const plain = style === 0 && boost && !m.extras;
  const rack = <>
    {box.box}
    <section>
      <Slider label="Độ ổn định" min={0} max={100} step={1} value={stab} show={pct(stab)} onChange={setStab} />
      <Slider label="Giống giọng đích" min={0} max={100} step={1} value={sim} show={pct(sim)} onChange={setSim} />
    </section>
    <section>
      <Toggle label="Lọc tạp âm trước" checked={den} onChange={setDen} />
      {m.row}
      <Row id="fine" label="Chi tiết giọng" value={plain ? "Mặc định" : style ? pct(style) : ""}>
        <Slider label="Phong cách" min={0} max={100} step={1} value={style} show={pct(style)} onChange={setStyle} />
        <Toggle label="Rõ người nói" checked={boost} onChange={setBoost} />
        {m.extras}
      </Row>
      {m.formatRow}
    </section>
  </>;
  const price = priceFor(m.model?.cost ?? perMin(VOICE_CREDIT_PER_MIN), { sec });
  return <Screen voice={voice ?? undefined} tall={t.has && !box.page} rack={box.bare ? null : rack}
    act={box.bare ? null : { label: trc("Đổi giọng", "Speech"), icon: "arrows-left-right", run: () => void run(),
      disabled: !file || !voice || !!bad || !!t.old, note: bad || undefined, price: file && !t.old ? price : undefined,
      busy: job.busy }}
    page={box.page ?? (t.has ? t.row() : null)}
    deck={box.page ? null : t.has ? t.deck(lanes) : t.drop(tr("Đổi giọng bản thu nào?"),
      tf("Tới {n} phút mỗi lần. Nhấn nhá và cảm xúc của bạn được giữ nguyên.", { n: Math.round(max / 60) }),
      { record: { key: "Ghi âm trực tiếp", max }, recent: <Recent kinds={["changer"]} icon="arrows-left-right"
        onOpen={made.open} /> })} />;
}

export function IsolateTool({ say, go }: ToolProps) {
  const plan = usePlan(), t = useFileTool("isolate", ACCEPT, say), m = useModel("isolate"),
    { file, sec, job, made } = t;
  const run = () => job.run(async (signal) => {
    if (!file) return;
    const fd = new FormData();
    fd.set("file", file, file.name);
    setFields(fd, m.fields);
    const j = await sendForm<Made>("isolate", fd, signal);
    m.took(j.swaps); t.added(j.item);
  });
  const done = t.items[0];
  // Mang bản đã lọc sang công cụ khác làm tệp nguồn của nó.
  const next = (f: (x: File) => void) => () => {
    if (done) fileOfItem(done).then(f, (e: Error) => say(e.message));
  };
  const lanes = [
    ...jobLane(job, { name: trc("Đã lọc", "Speech"), title: file?.name ?? "", again: () => void run() }),
    ...t.items.map((it) => itemLane(it, { name: trc("Đã lọc", "Speech"), sub: tr("Chỉ giọng nói"),
      fresh: it.id === made.fresh, onDelete: () => made.remove(it) })),
    ...t.src()];
  const rack = done && !job.on ? <section>
    <H2>Làm tiếp với bản đã lọc</H2>
    {on(plan, "stt") && <Line label="Chép lời" icon="arrow-right"
      onClick={next((f) => { sourceFile.set(f); go("stt", "file"); })} />}
    {on(plan, "changer") && <Line label={trc("Đổi giọng", "Speech")} icon="arrow-right"
      onClick={next((f) => { sourceFile.set(f); go("changer"); })} />}
    {on(plan, "ivc") && <Line label={trc("Nhân bản giọng", "Speech")} icon="arrow-right"
      onClick={next((f) => { toClone(f); go("create", "clone"); })} />}
  </section> : m.row && m.info.models.length > 1 ? <section>{m.row}{m.extras}</section> : null;
  const songs = <>{tf("Giữ lại giọng nói, bỏ nhạc nền và tiếng ồn. Tới {n} MB.", { n: m.limits.maxMB ?? MAX_MB })}
    {on(plan, "music") && <>{" "}{tr("Bài hát thì dùng")}{" "}
      <button type="button" className="sx-lk" onClick={() => go("music", "stems")}>{tr("Tách nhạc")}</button>.</>}</>;
  return <Screen tall={t.has} rack={rack} page={t.has ? t.row() : null}
    act={done && !job.on
      ? { label: "Tải bản đã lọc", short: trc("Tải", "Speech"), icon: "download-simple",
        run: () => download(done.url!) }
      : { label: trc("Lọc tạp âm", "Speech"), icon: "funnel-simple", run: () => void run(), disabled: !file,
        price: file ? priceFor(m.model?.cost ?? perMin(VOICE_CREDIT_PER_MIN), { sec }) : undefined, busy: job.busy }}
    deck={t.has ? t.deck(lanes) : t.drop(tr("Bản thu nào cần sạch tiếng?"), songs, { record: { key: "Ghi âm" },
      recent: <Recent kinds={["isolate"]} icon="funnel-simple" onOpen={made.open} /> })} />;
}

// Trang cũ còn gọi các tên này từ đây cho tới khi khung mới thay xong.
export { MusicTool, SfxTool } from "./sound";
/** Chọn hàng loạt cho các danh sách bản đã tạo của Speech: tải về, xóa nhiều bản cùng lúc. */
export function itemActs(setItems: (f: (l: Item[] | null) => Item[] | null) => void,
  say: (m: string) => void): BulkAct<Item>[] {
  return [
    { id: "dl", label: "Tải về", icon: <I.Download size={16} />, stay: true, when: (l) => l.some((x) => !!x.url),
      run: (l) => each(l.filter((x) => !!x.url), async (x) => { download(x.url!);
        await new Promise((r) => setTimeout(r, 350)); }) },
    { id: "del", label: "Xóa", icon: <I.Trash size={16} />, danger: true,
      confirm: (l) => ({ title: `Xóa ${l.length} bản?`,
        text: "Các bản đã chọn và tệp của chúng sẽ bị xóa, không hoàn tác được.", ok: "Xóa" }),
      run: async (l) => { const gone = new Set<string>(); await each(l,
        async (x) => { await del("items", x.id); gone.add(x.id); });
          setItems((li) => li?.filter((x) => !gone.has(x.id)) ?? null); say(`Đã xóa ${gone.size} bản`); } },
  ];
}
