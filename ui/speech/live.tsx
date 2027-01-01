"use client";
// Chép lời trực tiếp: nói tới đâu chữ hiện tới đó. Lời đã chép nằm trong bản nháp trên máy tới khi lưu vào lịch sử, nên
// rời trang, mất mạng hay đăng xuất đều không mất.
import { useEffect, useRef, useState } from "react";
import { copySay } from "../copytext";
import { tr, trc } from "../i18n";
import { takeMic } from "../mic";
import { PhIcon } from "../phicon";
import { startScribe, type Scribe } from "../scribe";
import { useApp } from "../store";
import { STT_CREDIT_PER_MIN } from "../../shared/speech/data";
import { fmtDur, micError } from "./client";
import { langOptions } from "./controls";
import { perMin, priceFor, useModel } from "./choose";
import { liveDraft, useLiveDraft } from "./keep";
import { KeyTermsRow, useKeyTerms } from "./keyterms";
import { useLevels } from "./levels";
import { PickOne } from "./picks";
import { In, Pearl, Screen } from "./shell";
import { Failed, openMade } from "./made";
import { useGift } from "./place";
import type { ToolProps } from "./view";

type Run = { ac: AbortController; free: () => void; x?: Scribe; timer?: ReturnType<typeof setInterval>;
  /** Bấm Dừng và lưu: câu cuối về rồi mới lưu. */ keep?: boolean; saved?: Promise<void> };

export function LiveTool({ say, go }: ToolProps) {
  const app = useApp(), d = useLiveDraft(), { lines, sec } = d, m = useModel("live"), [keys, setKeys] = useKeyTerms();
  const [st, setSt] = useState<"off" | "opening" | "on">("off"), [partial, setPartial] = useState("");
  const [lang, setLang] = useState(d.lang), [blocked, setBlocked] = useState("");
  const level = useRef(0), wave = useLevels(level, st === "on");
  /** Giây lúc câu đang nghe bắt đầu, để ghi cạnh câu khi nó chốt. */
  const from = useRef<number | null>(null);
  const run = useRef<Run | null>(null), last = useRef<Run | null>(null);
  // Bản đã lưu mở ở trang bản chép: ở đó có tên người nói và các kiểu tải.
  useGift("live", ({ item }) => { if (item) { openMade("stt", item); go("stt", "file"); } });
  const save = async () => {
    if (!liveDraft.get().lines.length || liveDraft.get().saved) return;
    try { await liveDraft.save(); say("Đã lưu bản chép lời"); } catch (e) { say((e as Error).message); }
  };
  // Một chỗ dừng duy nhất cho mọi lý do. now: trang đang đóng, đăng xuất hay chỗ khác cần micro, không chờ câu cuối.
  const halt = (now = false) => {
    const r = run.current;
    if (!r) return;
    run.current = null; last.current = r;
    clearInterval(r.timer); r.free();
    if (r.x) r.x.stop(now); else r.ac.abort();
    setSt("off");
  };
  const start = async () => {
    // Vừa dừng đã bật lại: lần trước còn chờ câu cuối. Đóng nó ngay nhưng giữ chữ đang nghe dở làm câu chốt.
    last.current?.x?.stop(true);
    const r: Run = { ac: new AbortController(), free: takeMic(() => halt(true)) };
    run.current = r;
    setPartial(""); setBlocked(""); setSt("opening");
    // Bản trước đang được lưu thì chờ xong: chép tiếp vào nó sẽ lưu cùng những câu ấy thành hai bản.
    await last.current?.saved;
    if (run.current !== r) return;
    // Bản trước đã lưu thì bắt đầu bản mới; chưa lưu thì chép tiếp vào đó, không xóa lời người dùng chưa kịp lưu.
    if (liveDraft.get().saved) liveDraft.clear();
    from.current = null;
    try {
      const x = await startScribe({ lang, level, keyterms: keys, signal: r.ac.signal }, {
        onPartial: (t) => { if (t) from.current ??= liveDraft.get().sec; setPartial(t); },
        onCommit: (t) => { liveDraft.add(t, lang, from.current ?? undefined); from.current = null; }, onError: say,
        onClose: () => {
          if (r.keep) r.saved = save();
          if (run.current !== r) return;
          run.current = null; clearInterval(r.timer); r.free(); setSt("off");
        },
      });
      if (run.current !== r) return;
      if (!x) { halt(); say("Không mở được chép lời trực tiếp."); return; }
      r.x = x; setSt("on");
      r.timer = setInterval(() => liveDraft.sec(liveDraft.get().sec + 1), 1000);
    } catch (e) {
      if (r.ac.signal.aborted) return;
      halt(); setBlocked(micError(e));
    }
  };
  const finish = () => { if (run.current) run.current.keep = true; halt(); };
  // Rời Chép lời trực tiếp (đổi công cụ, đổi mục): tắt micro ngay, câu cuối về sau vẫn vào bản nháp.
  const leave = useRef(() => {});
  useEffect(() => {
    leave.current = () => {
      if (!run.current) return;
      halt();
      say(liveDraft.get().lines.length ? "Đã tắt micro. Lời đã chép được giữ ở Chép lời trực tiếp." : "Đã tắt micro.");
    };
  });
  useEffect(() => () => leave.current(), []);
  const clear = () => {
    if (d.saved) liveDraft.clear();
    else app.confirm("Xóa bản chép này?", "Lời đã chép chưa lưu vào Đã tạo sẽ mất.", "Xóa", liveDraft.clear);
  };
  const toClip = () => void copySay(lines.join(" "), say, "Đã sao chép");
  const cost = m.model?.cost ?? perMin(STT_CREDIT_PER_MIN), live = st !== "off", text = !!lines.length || !!partial;
  const langs = langOptions(m.model?.langs);
  return <Screen notes={m.notes}
    picks={<PickOne label="Ngôn ngữ" value={lang} options={langs} onChange={setLang} />}
    set={{ copy: <KeyTermsRow max={m.limits.keyterms ?? 50} />, more: m.row }}
    changed={m.changed + (keys.length ? 1 : 0)} isNew={m.isNew} onReset={() => { setKeys([]); m.reset(); }}
    act={live
      ? { label: "Dừng và lưu", icon: "stop", tone: "plain", run: finish, price: sec ? priceFor(cost, { sec }) : cost }
      : { label: blocked ? "Thử lại" : trc("Bật micro", "Speech"), icon: "microphone", run: () => void start(),
        price: cost }}
    deck={live ? { lanes: [{ id: "mic", name: "Micro", sub: "", title: tr("Đang nghe"), peaks: wave,
      live: true }],
      onActive: () => {}, title: tr(st === "on" ? "Đang nghe" : "Đang mở micro"),
      rec: { on: true, label: trc("Dừng", "Speech"), icon: "stop", onClick: finish, time: fmtDur(sec),
        twin: true } } : null}
    foot={!!lines.length && <>
      <button type="button" className="sx-tb" onClick={toClip}><PhIcon ph="copy" />
        <span>{trc("Chép chữ", "Speech")}</span></button>
      {!live && !d.saved && <button type="button" className="sx-tb" onClick={() => void save()}>
        <PhIcon ph="check" /><span>{trc("Lưu", "Speech")}</span></button>}
      <span className="grow" />
      {!live && <button type="button" className="sx-tb" onClick={clear}>{trc("Xóa", "Speech")}</button>}</>}
    page={<>{(live || !text) && <Pearl level={level} on={st === "on"} />}<In className={text ? "" : "mid"}>
      {!text && <><h2>{blocked ? "Micro đang bị chặn" : live ? "Nói đi, đang nghe" : "Nói, chữ hiện ngay"}</h2>
        <p role={blocked ? "alert" : undefined}>{blocked
          || "Hợp để ghi biên bản họp hay đọc nháp. Chữ được giữ lại khi bạn rời trang."}</p></>}
      {blocked && text && <Failed text={blocked} />}
      {text && <div className="sx-livet" aria-live="polite">{lines.map((t, i) => <p key={i} data-notr>
        <span>{t}</span>
        {(d.at?.[i] ?? -1) >= 0 && <small className="num" aria-hidden="true">{fmtDur(d.at![i])}</small>}</p>)}
        {partial && <p className="part" data-notr><span>{partial}</span></p>}</div>}
    </In></>} />;
}
