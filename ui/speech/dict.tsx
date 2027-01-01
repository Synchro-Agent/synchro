"use client";
// Từ điển phát âm: gặp chữ này thì đọc thế này, bằng cách viết thay hoặc phiên âm IPA. Sửa ngay trong bảng, tự lưu khi
// gõ xong; bật từ điển nào thì mọi bản đọc theo từ điển đó.
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp, usePref } from "../store";
import { tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { api, post, setDicts, useDicts, type Dict, type Item, type Rule } from "./client";
import { Field, Line, Toggle } from "./controls";
import { creditsFor, savedModel, useCatalog } from "./follow";
import { useFrameInfo } from "./frame";
import { MenuButton } from "./layers";
import { itemLane, jobLane, useJob, useMade } from "./made";
import { In, Screen } from "./shell";
import type { ToolProps } from "./view";

type R = Rule & { key: number };
type Sel = { id: string; version: string; name: string };
const EXAMPLES: [string, string][] = [["AI", "ây ai"], ["Synchro", "xin-crô"], ["TP.HCM", "thành phố Hồ Chí Minh"],
  ["kg", "ki lô gam"], ["CEO", "xi i âu"]];
const MOST = 3, PAUSE = 900;
let seq = 1;
const row = (r?: Partial<Rule>): R => ({ key: seq++, word: "", type: "alias", say: "", alphabet: "ipa", cs: false,
  ...r });
/** Các dòng đủ hai vế, đúng dạng máy chủ nhận. */
export const rulesOf = (rows: Rule[]): Rule[] => rows.filter((r) => r.word.trim() && r.say.trim())
  .map(({ word, type, say, alphabet, cs }) => ({ word: word.trim(), type, say: say.trim(), alphabet, cs }));
type Edit = { id: string | null; name: string; rows: R[]; saved: string; version?: string };
const print = (rows: Rule[]) => JSON.stringify(rulesOf(rows));

export function DictTool({ say, voice }: ToolProps) {
  const { phone } = useFrameInfo();
  const app = useApp(), list = useDicts(true), made = useMade("dict", say), job = useJob("dict", say),
    cat = useCatalog();
  const [sel, setSel] = usePref<Sel[]>("spDicts", []), [last, setLast] = usePref("spDictOpen", "");
  const [edit, setEdit] = useState<Edit | null>(null), [state, setState] = useState<"" | "save" | "bad">("");
  const [why, setWhy] = useState(""), [name, setName] = useState("");
  const now = useRef(edit), saving = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => { now.current = edit; }, [edit]);

  // Lưu lần lượt, không chồng lên nhau: bản sau cùng luôn là bản nằm trên máy chủ.
  const save = useCallback(() => {
    saving.current = saving.current.then(async () => {
      const e = now.current, text = e ? print(e.rows) : "";
      if (!e || text === e.saved || (!e.id && text === "[]")) return;
      setState("save");
      try {
        let d: Dict;
        if (e.id) {
          d = (await post<{ dict: Dict }>("dicts/rules", { id: e.id, rules: rulesOf(e.rows) })).dict;
          setDicts((l) => l.map((x) => (x.id === e.id ? { ...x, version: d.version, count: d.count } : x)));
          setSel((l) => l.map((s) => (s.id === e.id ? { ...s, version: d.version } : s)));
        } else {
          d = (await post<{ dict: Dict }>("dicts", { name: e.name, desc: "", rules: rulesOf(e.rows) })).dict;
          setDicts((l) => [{ ...d, createdAt: Date.now() }, ...l]);
          setSel((l) => (l.length < MOST ? [...l, { id: d.id, version: d.version, name: d.name }] : l));
          setLast(d.id);
        }
        const done = { id: d.id, saved: text, version: d.version };
        if (now.current && now.current.id === e.id) now.current = { ...now.current, ...done };
        setEdit((x) => (x && x.id === e.id ? { ...x, ...done } : x));
        setState("");
      } catch (err) { setState("bad"); setWhy((err as Error).message); }
    });
    return saving.current;
  }, [setLast, setSel]);
  const dirty = !!edit && print(edit.rows) !== edit.saved && !(!edit.id && print(edit.rows) === "[]");
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => void save(), PAUSE);
    return () => clearTimeout(t);
  }, [dirty, edit, save]);
  // Rời trang khi chưa kịp nghỉ tay: lưu ngay.
  useEffect(() => () => void save(), [save]);

  const open = useCallback(async (d: Dict) => {
    await save();
    setLast(d.id); setState("");
    try {
      const { dict } = await api<{ dict: Dict }>(`dicts?id=${encodeURIComponent(d.id)}`),
        rows = (dict.rules ?? []).map(row);
      setEdit({ id: d.id, name: d.name, rows: [...rows, row()], saved: print(rows), version: d.version });
    } catch (e) { say((e as Error).message); }
  }, [save, say, setLast]);
  const fresh = (n = tr("Từ của tôi")) => { void save(); setState("");
    setEdit({ id: null, name: n, rows: [row()], saved: "[]" }); };
  // Có từ điển thì mở lại cái dùng lần trước; chưa có thì bảng trống đã sẵn sàng để gõ.
  const begun = useRef(false);
  useEffect(() => {
    if (!list || begun.current) return;
    begun.current = true;
    if (list.length) void open(list.find((d) => d.id === last) ?? list[0]);
    else setEdit({ id: null, name: tr("Từ của tôi"), rows: [row()], saved: "[]" });
  }, [list, last, open]);

  const put = (key: number, p: Partial<R>) => setEdit((e) => {
    if (!e) return e;
    const rows = e.rows.map((r) => (r.key === key ? { ...r, ...p } : r)), end = rows[rows.length - 1];
    return { ...e, rows: end.word || end.say ? [...rows, row()] : rows };
  });
  const [gone, setGone] = useState<{ r: R; at: number } | null>(null);
  const drop = (r: R) => {
    setGone({ r, at: edit?.rows.indexOf(r) ?? 0 });
    setEdit((e) => e && { ...e, rows: e.rows.filter((x) => x.key !== r.key) });
  };
  const undo = () => {
    if (!gone) return;
    setEdit((e) => e && { ...e, rows: [...e.rows.slice(0, gone.at), gone.r, ...e.rows.slice(gone.at)] });
    setGone(null);
  };
  const flip = (d: Dict) => {
    if (sel.some((s) => s.id === d.id)) setSel(sel.filter((s) => s.id !== d.id));
    else if (sel.length >= MOST) say("Bật được tối đa ba từ điển. Tắt bớt một cái.");
    else setSel([...sel, { id: d.id, version: d.version, name: d.name }]);
  };
  const archive = (d: { id: string; name: string }) => app.confirm(tf("Cất từ điển “{name}”?", { name: d.name }),
    "Các bản đọc sau không dùng từ điển này nữa.", "Cất từ điển", async () => {
      try {
        await post("dicts/archive", { id: d.id });
        setDicts((l) => l.filter((x) => x.id !== d.id));
        setSel((l) => l.filter((s) => s.id !== d.id));
        const next = (list ?? []).find((x) => x.id !== d.id);
        setEdit(null);
        if (next) void open(next); else fresh();
      } catch (e) { say((e as Error).message); }
    });

  const words = rulesOf(edit?.rows ?? []);
  const text = (l: Rule[]) => tf("Đọc thử: {words}.", { words: l.map((r) => r.word).join(", ") });
  // Nghe bằng giọng đang chọn, có áp từ điển: tốn credit như đọc văn bản. Lưu trước để nghe đúng cách đọc vừa gõ.
  const hear = (l: Rule[]) => job.run(async (signal) => {
    if (!voice) throw new Error(tr("Chọn giọng ở Đọc văn bản trước."));
    await save();
    const e = now.current;
    if (!e?.id) return;
    const j = await api<{ item: Item }>("tts", { method: "POST", signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: text(l), voice: voice.id, voiceName: voice.name,
        dicts: [{ id: e.id, version: e.version ?? "" }] }) });
    made.add(j.item);
  });
  const cost = savedModel(cat, "tts", null).model?.cost;
  const lanes = [...jobLane(job, { name: tr("Nghe thử"), title: edit?.name ?? "" }),
    ...made.items.slice(0, 1).map((it) => itemLane(it, { name: tr("Nghe thử"), fresh: it.id === made.fresh }))];
  const kinds: [Rule["type"], string][] = [["alias", trc("Đọc thay", "Speech")], ["phoneme", "IPA"]];
  const menu = (close: () => void) => <>
    {list?.map((d) => { const here = edit?.id === d.id; return (
      <div key={d.id} data-notr><Toggle label={d.name} checked={sel.some((s) => s.id === d.id)}
        onChange={() => flip(d)} hint={here ? tf("{n} từ, đang mở", { n: d.count })
        : <button type="button" className="sx-lk" onClick={() => { close(); void open(d); }}>
          {tf("{n} từ", { n: d.count })}, {tr("mở")}</button>} /></div>); })}
    {edit && !edit.id && <Field label="Tên" value={name || edit.name} maxLength={100}
      onChange={(v) => { setName(v); setEdit({ ...edit, name: v.trim() || tr("Từ của tôi") }); }} />}
    <Line label={trc("Tạo từ điển", "Speech")} icon="plus" onClick={() => { close(); fresh(); }} />
    {edit?.id && <Line label="Cất từ điển" bad onClick={() => { close();
      archive({ id: edit.id!, name: edit.name }); }} />}
    <p className="sx-p">Bật tối đa ba. Bôi đen một chữ khi đang soạn rồi bấm Sửa cách đọc để thêm nhanh.</p></>;
  const blank = !list?.length && !words.length;
  return <Screen deck={lanes.length ? { lanes, onActive: () => {}, active: lanes[0].id } : null}
    act={{ label: "Nghe thử cả bảng", icon: "play", tone: "plain", run: () => void hear(words), busy: job.busy,
      disabled: !words.length, price: words.length ? creditsFor(cost, { chars: text(words).length }) ?? undefined
        : undefined }}
    foot={<><MenuButton className="sx-tb" width={320} pad label={trc("Từ điển", "Speech")}
      sheet={phone && trc("Từ điển", "Speech")} menu={menu}><PhIcon ph="book-open" />
      <span className="cut" data-notr>{edit?.name ?? trc("Từ điển", "Speech")}</span>
      <PhIcon ph="caret-down" size={12} /></MenuButton><span className="grow" />
      <span className={state === "bad" ? "sx-bad" : "mut"} role="status">{state === "bad" ? why : state === "save"
      ? trc("Đang lưu", "Speech")
      : gone ? <>{tf("Đã bỏ {word}", { word: gone.r.word || trc("dòng trống", "Speech") })}{" "}
        <button type="button" className="sx-lk" onClick={undo}>{trc("Lấy lại", "Speech")}</button></>
        : "Tự lưu khi bạn gõ xong"}</span></>}
    page={<In>
      {blank && <p className="sx-lead">Bật từ điển nào thì mọi bản đọc theo từ điển đó.</p>}
      {!edit ? <div className="sx-sk" role="status" aria-label={tr("Đang mở từ điển")}><i /><i /><i /><i /></div>
        : <div className="sx-dt"><span>{trc("Gặp chữ", "Speech")}</span><span>{trc("Cách dạy", "Speech")}</span>
          <span>{trc("Đọc là", "Speech")}</span><span />
          {edit.rows.map((r) => <Entry key={r.key} r={r} kinds={kinds} put={put}
            full={!!(r.word.trim() && r.say.trim())}
            onHear={() => void hear([r])} onDrop={() => drop(r)} busy={job.on} />)}</div>}
      {edit && !words.length && <div className="sx-words"><span>{trc("Mẫu", "Speech")}</span>
        <p>{EXAMPLES.map(([w, s]) => (
        <button key={w} type="button" data-notr onClick={() => setEdit({ ...edit,
          rows: [...edit.rows.filter((x) => x.word || x.say), row({ word: w, say: s }), row()] })}>{w}</button>))}</p>
            </div>}
    </In>} />;
}
function Entry({ r, kinds, put, full, busy, onHear, onDrop }: {
  r: R; kinds: [Rule["type"], string][]; put: (key: number, p: Partial<R>) => void; full: boolean; busy: boolean;
  onHear: () => void; onDrop: () => void;
}) {
  const any = !!(r.word || r.say);
  return (
    <>
      <input value={r.word} maxLength={100} placeholder={trc("Từ mới", "Speech")}
        aria-label={trc("Gặp chữ", "Speech")} data-notr
        onChange={(e) => put(r.key, { word: e.target.value })} />
      <MenuButton className="k" label={trc("Cách dạy", "Speech")} menu={(close) => kinds.map(([k, n]) => (
        <button key={k} type="button" role="menuitemradio" aria-checked={r.type === k} className="sx-opt"
          onClick={() => { put(r.key, { type: k }); close(); }}>
            <span>{n}</span>{r.type === k && <PhIcon ph="check" size={16} />}
        </button>))}>{r.type === "alias" ? trc("Đọc thay", "Speech") : "IPA"}
        <PhIcon ph="caret-down" size={12} /></MenuButton>
      <input value={r.say} maxLength={200}
        placeholder={r.type === "alias" ? trc("Cách đọc", "Speech") : "eɪ aɪ"} data-notr
        aria-label={trc("Đọc là", "Speech")} onChange={(e) => put(r.key, { say: e.target.value })} />
      <span className="ac">{full && <button type="button" className="sx-ib sm" title="Nghe thử" disabled={busy}
        aria-label={tf("Nghe thử {name}", { name: r.word })} onClick={onHear}><PhIcon ph="play" size={16} /></button>}
        {any && <button type="button" className="sx-ib sm" title={trc("Bỏ", "Speech")}
          aria-label={tf("Bỏ {name}", { name: r.word || r.say })} onClick={onDrop}><PhIcon ph="x" size={16} />
            </button>}</span>
    </>
  );
}
