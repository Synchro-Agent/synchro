"use client";
// Công cụ ElevenLabs vừa mở: mẫu nhập dựng từ danh mục, không viết tay. Tệp và chữ dài nằm trong thẻ, thông số còn lại
// nằm trong tấm Tùy chỉnh. Kết quả hiện theo loại: tiếng và video thành làn, chữ thành trang, thông tin thành
// bảng.
import { useEffect, useRef, useState } from "react";
import { getLang, locale, tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { Spinner } from "../spinner";
import type { Control, MoreFact, MoreTool as Tool } from "../../shared/types/speechfollow";
import { download, fmtNum, useItems, useMyVoices, type Item } from "./client";
import { Area, ControlView, Row, Option, type Values } from "./controls";
import type { Lane } from "./deck";
import { catalogNow, creditsFor, moreJob, newRun, reloadCatalog, runMore, useCatalogState } from "./follow";
import { useFrameInfo } from "./frame";
import { useSourceFile } from "./source";
import { itemLane } from "./made";
import { Picture } from "./picture";
import { useGift } from "./place";
import type { SpeechError } from "./plan";
import { Screen } from "./shell";
import type { ToolProps } from "./view";

const labelOf = (c: Control) => (getLang() === "en" && c.en ? c.en.label : c.label);
const isUp = (it: Item) => ["running", "queued", "converting"].includes(String(it.meta.status));

export function MoreTool({ sub, go, admin }: ToolProps) {
  const { cat, ready } = useCatalogState(), found = cat.more.find((t) => t.id === sub);
  // Công cụ tắt giữa lúc đang dùng: giữ mẫu đang mở và chữ đã gõ, chỉ không cho chạy.
  const [last, setLast] = useState<Tool | null>(found ?? null);
  useEffect(() => { if (found) setLast(found); }, [found]);
  const tool = found ?? (last?.id === sub ? last : null);
  if (tool) return <Form key={tool.id} tool={tool} off={!found} go={go} admin={!!admin} />;
  return <Screen page={<div className="sx-in">{ready ? <h2>Công cụ này vừa tắt.</h2>
    : <p className="sx-live" role="status"><Spinner className="sx-spin" />Đang tải…</p>}</div>} />;
}

function Form({ tool, off, go, admin }: { tool: Tool; off: boolean } & Pick<ToolProps, "go" | "admin">) {
  const { announce, setPanel } = useFrameInfo(), voices = useMyVoices(tool.controls.some((c) => c.kind === "voice"));
  const [vals, setVals] = useState<Values>({}), [files, setFiles] = useState<Record<string, File>>({});
  const [bad, setBad] = useState<{ field?: string; text: string } | null>(null);
  const [busy, setBusy] = useState(0), [facts, setFacts] = useState<MoreFact[] | null>(null);
  const [items, setItems] = useItems(["more"]), [now, setNow] = useState("");
  useGift(`more:${tool.id}`, ({ item }) => { if (item) setNow(item.id); });
  // Một mã cho một lần bấm: rớt mạng rồi bấm lại vẫn là lần đó, không trả tiền hai lần. Đổi dữ liệu nhập thì là lần
  // mới.
  const run = useRef(""), [from] = useSourceFile();
  const of = (k: Control["kind"]) => tool.controls.filter((c) => c.kind === k);
  const put = (c: Control, v: Values[string]) => {
    run.current = ""; setBad(null);
    setVals((x) => ({ ...x, [c.name]: v }));
  };
  const setFile = (c: Control, f: File | undefined) => {
    if (!f) return;
    if (c.maxMB && f.size > c.maxMB * 1048576) {
      setBad({ field: c.name, text: tf("Tệp này lớn hơn {n} MB.", { n: c.maxMB }) });
      return;
    }
    run.current = ""; setBad(null); setFiles((x) => ({ ...x, [c.name]: f }));
  };
  // Tệp đã chọn ở công cụ khác của Speech: vào sẵn ô đầu tiên nhận đúng loại.
  const first = of("file")[0];
  useEffect(() => {
    if (!first || !from || files[first.name]) return;
    const ok = (first.accept ?? "").split(",").some((a) => a.trim() && from.type.startsWith(a.trim().split("/")[0]));
    if (ok) setFile(first, from);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ một lần khi mở
  }, []);
  const missing = tool.controls.filter((c) => c.required && c.def === undefined
    && (c.kind === "file" ? !files[c.name] : vals[c.name] === undefined || vals[c.name] === ""));
  const list = (items ?? []).filter((x) => x.meta.tool === tool.id);
  const up = list.filter(isUp).map((x) => x.id).join();
  useEffect(() => {
    if (!up) return;
    let live = true;
    const t = setInterval(() => {
      for (const id of up.split(",")) {
        void moreJob(id).then((j) => {
          if (!live) return;
          setItems((l) => l?.map((x) => (x.id === id ? j.item : x)) ?? null);
          if (!isUp(j.item)) announce(tf(j.item.meta.status === "failed"
            ? "Không làm xong “{name}”" : "Đã xong “{name}”", { name: tool.name }));
        }).catch((e: Error) => console.warn("[speech] chưa hỏi được việc đang chạy:", e.message));
      }
    }, 5000);
    return () => { live = false; clearInterval(t); };
  }, [up, setItems, announce, tool.name]);

  const start = async () => {
    if (missing.length) {
      setBad({ field: missing[0].name, text: tf("Còn thiếu: {name}.", { name: labelOf(missing[0]) }) });
      return;
    }
    run.current ||= newRun();
    setBusy(Date.now()); setBad(null); setFacts(null);
    try {
      const j = await runMore(tool, vals, files, run.current);
      run.current = "";
      if (j.facts) setFacts(j.facts);
      if (j.item) { setItems((l) => [j.item!, ...(l ?? [])]); setNow(j.item.id); }
    } catch (e) {
      const x = e as SpeechError;
      if (x.code === "stale") {
        await reloadCatalog();
        // Mẫu vẽ lại theo danh mục mới; giá trị của ô còn tên cũ vẫn ở đó.
        const next = catalogNow().more.some((t) => t.id === tool.id);
        setBad({ text: next ? "Công cụ vừa đổi. Đã đọc lại, chữ của bạn vẫn còn." : "Công cụ này vừa tắt." });
      } else {
        if (x.code === "off") void reloadCatalog();
        setBad({ field: x.field, text: x.code === "off" ? "Công cụ này vừa tắt." : x.message });
      }
    } finally { setBusy(0); }
  };

  const errAt = (name?: string) => bad && bad.field === name && (
    <p className="sx-err" role="alert"><PhIcon ph="warning-circle" size={16} /><span>{bad.text}</span></p>);
  const known = new Set(tool.controls.map((c) => c.name));
  const cur = list.find((x) => x.id === now) ?? list[0];
  const text = tool.gives === "text" ? String(cur?.meta.text ?? cur?.meta.preview ?? "") : "";
  const media = tool.gives === "audio" || tool.gives === "video";
  const lanes: Lane[] = media ? list.map((x) => isUp(x)
    ? { id: x.id, name: trc("Kết quả", "Speech"), title: x.title,
      run: { part: typeof x.meta.part === "number" ? x.meta.part : null,
      note: tr("Việc này lâu. Bạn đóng trang được, xong sẽ báo.") } }
    : itemLane(x, { name: trc("Kết quả", "Speech") })) : [];
  const page = <>
    {tool.gives === "video" && cur?.url && <Picture key={cur.id} video={cur.url} src={cur.url} />}
    <div className="sx-in">
      {facts && <><h2>Kết quả</h2><dl className="sx-dl">{facts.map((f) => (
        <div key={f.name} style={{ display: "contents" }}>
          <dt data-notr>{f.name}</dt><dd data-notr>{fact(f.value)}</dd></div>))}
      </dl></>}
      {text && <article className="sx-paper" data-z="md" data-notr>{text}</article>}
      <p className="sx-lead" data-notr>{tool.desc}</p>
      {tool.adminOnly && <p className="sx-adm">Mẫu nhập tự dựng theo mô tả của ElevenLabs. Hiện chỉ quản trị thấy.{" "}
        {admin && <button type="button" className="sx-lk" onClick={() => go("changes")}>Mở cho mọi người</button>}</p>}
      {!!of("file").length && <div className="sx-files">{of("file").map((c) => (
        <FileBox key={c.name} control={c} file={files[c.name]} bad={bad?.field === c.name}
          onFile={(f) => setFile(c, f)} />))}
      </div>}
      {of("file").map((c) => <div key={c.name}>{errAt(c.name)}</div>)}
      {of("longText").map((c) => <div key={c.name}>
        <Area label={c.required ? labelOf(c) : tf("{name}, không bắt buộc", { name: labelOf(c) })} rows={5}
          value={String(vals[c.name] ?? c.def ?? "")} maxLength={c.maxLength} onChange={(v) => put(c, v)} />
        {errAt(c.name)}</div>)}
      {bad && (!bad.field || !known.has(bad.field)) && errAt(bad.field)}
      {(tool.gives === "image" || tool.gives === "file") && list.filter((x) => x.url).map((x) => (
        <div key={x.id} className="sx-got"><PhIcon ph="package" size={20} />
          <span className="grow"><b className="cut" data-notr>
          {x.title}</b><small className="num">{fmtNum(x.size / 1024)} KB</small></span>
          <button type="button" className="sx-btn" onClick={() => download(x.url!)}>
            <PhIcon ph="download-simple" size={16} />Tải về</button></div>))}
    </div>
  </>;
  // Cả công cụ là mới thì từng thông số không cần dấu mới nữa.
  const side = tool.controls.filter((c) => c.kind !== "file" && c.kind !== "longText")
    .map((c) => (tool.isNew ? { ...c, isNew: false } : c));
  const rows = side.length ? <>{side.map((c) => <div key={c.name}>
    {c.kind === "voice"
      ? <Row id={`x-${c.name}`} label={labelOf(c)} isNew={c.isNew}
          value={<span data-notr>{voices?.find((v) => v.id === vals[c.name])?.name ?? "—"}</span>}>
          {(close) => (voices ?? []).map((v) => <Option key={v.id} label={<span data-notr>{v.name}</span>} hint={v.desc}
            need={v.need} on={v.id === vals[c.name]} onClick={() => { put(c, v.id); close(); }} />)}</Row>
      : <ControlView control={c} value={vals[c.name]} onChange={(v) => put(c, v)} />}
    {errAt(c.name)}</div>)}</> : null;
  const chars = of("longText").reduce((n, c) => n + String(vals[c.name] ?? "").length, 0);
  const cost = tool.cost && (tool.cost.per === "char" || tool.cost.per === "run")
    ? creditsFor(tool.cost, { chars }) : null;
  const gone = off ? "Công cụ này vừa tắt." : undefined;
  const act = { label: trc("Chạy", "Speech"), icon: "play", run: () => void start(), disabled: off,
    price: cost ?? tool.cost ?? undefined,
    busy: busy ? { since: busy } : null,
    note: gone ?? (tool.cost ? undefined : "Chưa rõ giá. Trừ theo số ElevenLabs báo khi xong.") };
  // Chỗ thiếu hay sai nằm trong tấm Tùy chỉnh thì mở tấm ra, để thấy ngay ô cần sửa.
  const hidden = side.some((c) => c.name === bad?.field), show = useRef(setPanel);
  useEffect(() => { show.current = setPanel; });
  useEffect(() => { if (hidden) show.current("set"); }, [hidden, bad]);
  return <Screen page={page} set={{ more: rows }} act={act}
    changed={side.filter((c) => vals[c.name] !== undefined && vals[c.name] !== c.def).length}
    onReset={() => { run.current = ""; setBad(null); setVals((x) => Object.fromEntries(
      Object.entries(x).filter(([k]) => !side.some((c) => c.name === k)))); }}
    isNew={side.some((c) => c.isNew)} deck={lanes.length
    ? { lanes, active: cur?.id, onActive: setNow } : null} />;
}

const fact = (v: MoreFact["value"]) => typeof v === "boolean" ? (v ? trc("Có", "Speech") : "Không")
  : typeof v === "number" ? v.toLocaleString(locale(), { maximumFractionDigits: 3 }) : v;

/** Loại tệp nhận được, bằng chữ: "audio/*,.srt" thành "Âm thanh, SRT". */
const kindsOf = (accept = "") => accept.split(",").map((a) => a.trim()).filter(Boolean).map((a) =>
  a.startsWith("audio/") ? trc("Âm thanh", "Speech") : a.startsWith("video/") ? "Video"
    : a.startsWith("image/") ? trc("Hình ảnh", "Speech") : a.replace(/^.*[./]/, "").toUpperCase())
  .filter((x, i, l) => l.indexOf(x) === i).join(", ");
function FileBox({ control: c, file, bad, onFile }: {
  control: Control; file?: File; bad: boolean; onFile: (f?: File) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <label className={`sx-file ${file ? "has" : ""} ${over || bad ? "over" : ""}`}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); onFile(e.dataTransfer.files[0]); }}>
      <input type="file" accept={c.accept} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
      <PhIcon ph={file ? "check" : "upload-simple"} size={20} />
      <span><b className="cut" data-notr={file ? true : undefined}>{file?.name ?? labelOf(c)}</b>
        <small>{file ? "Bấm để đổi" : [kindsOf(c.accept), c.maxMB && tf("tới {n} MB", { n: c.maxMB })]
          .filter(Boolean).join(", ")}</small></span>
    </label>
  );
}
