"use client";
// Trang Giọng: giọng của tài khoản và Thư viện ElevenLabs. Danh sách ở giữa, chi tiết của giọng đang chọn bên cạnh.
// Tạo giọng nằm ở create.tsx.
import { useState } from "react";
import { useApp } from "../store";
import { copySay } from "../copytext";
import { tf, tr, trc, untranslated } from "../i18n";
import { PhIcon } from "../phicon";
import { del, fmtNum, on, post, reloadVoices, useMyVoices, usePlan, type Voice } from "./client";
import { Field, Line, Option, Row } from "./controls";
import { CreateTool } from "./create";
import { useFrameInfo } from "./frame";
import { Screen, type ActProps } from "./shell";
import { Hear, useStroke, type StrokeVoice } from "./stroke";
import { VoiceList, kindName } from "./voicelist";
import { placeOf, useVoiceFind } from "./voicefind";
import type { ToolProps } from "./view";

export const VoicesTool = (p: ToolProps & { area: "voices" | "create" }) =>
  (p.area === "create" ? <CreateTool {...p} /> : <Voices {...p}
    key={p.sub === "lib" || p.sub === "library" ? "lib" : "mine"} />);
/** Đã hết chỗ lưu giọng của gói: thêm hay tạo giọng nữa sẽ bị ElevenLabs từ chối. */
export const useSlots = () => {
  const v = usePlan()?.voices;
  return { text: v?.limit ? tf("{n} / {m} chỗ", { n: v.used, m: v.limit }) : "", full: !!v?.limit
    && v.used >= v.limit };
};

function Voices({ say, sub, go, voice, setVoice, admin }: ToolProps) {
  const app = useApp(), plan = usePlan(), { phone } = useFrameInfo(), mine = useMyVoices(), slots = useSlots();
  const lib = (sub === "lib" || sub === "library") && !!plan?.library;
  const find = useVoiceFind(lib ? "library" : "manage", true);
  const [sel, setSel] = useState<Voice | null>(null), [ticks, setTicks] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState("");
  // Mã dán vào ô tìm thấy giọng nào thì phần chi tiết là của giọng đó; mã không thấy thì để trống.
  const id = find.id, first = lib ? find.shelf.voices?.[0] : mine?.find((v) => v.id === voice?.id) ?? mine?.[0];
  const cur = id.k === "ok" ? id.voice : id.k !== "none" ? null
    : (sel && (lib ? sel : mine?.find((v) => v.id === sel.id))) || first || null;
  const added = !lib || !!cur?.added || !!cur?.mine;
  // Mã dán vào có thể là giọng ngoài tài khoản: đọc được, nhưng không có gì để xóa, giao hay phối lại.
  const kept = !!cur && (lib || !!mine?.some((v) => v.id === cur.id));
  // Giọng cũ chưa rõ chủ thì thành viên vẫn thấy nhưng chỉ gỡ được giọng máy chủ ghi là của họ. Giọng lấy từ Thư viện
  // dùng chung cho cả nhóm nên chỉ quản trị viên gỡ.
  const canDel = (v: Voice) => v.category !== "premade" && (admin || (!!v.canDelete && !v.lib));
  const pick = (v: Voice) => { setVoice(v); go("tts"); };
  const add = async (v: Voice, then?: (v: Voice) => void) => {
    setBusy(v.id);
    try {
      const j = await post<{ voiceId: string }>("voices/add", { owner: v.owner, id: v.id, name: v.name });
      await reloadVoices(true);
      find.shelf.mark(v.id, { added: true });
      if (then) then({ ...v, id: j.voiceId, mine: true }); else say(tf("Đã thêm “{name}” vào Của tôi",
        { name: v.name }));
    } catch (e) { say((e as Error).message); }
    setBusy("");
  };
  const remove = (l: Voice[]) => app.confirm(l.length > 1 ? tf("Xóa {n} giọng?", { n: l.length })
    : tf("Xóa giọng “{name}”?",
    { name: l[0].name }), "Giọng mất khỏi tài khoản ElevenLabs, không hoàn tác được.", "Xóa", async () => {
    const bad: string[] = [];
    for (const v of l) await del("voices", v.id).catch((e: Error) => bad.push(e.message));
    await reloadVoices(true);
    setTicks(null); setSel(null);
    say(bad[0] ?? (l.length > 1 ? tf("Đã xóa {n} giọng", { n: l.length })
      : tf("Đã xóa “{name}”", { name: l[0].name })));
  });
  const marked = (mine ?? []).filter((v) => ticks?.has(v.id));
  const flip = (v: Voice) => setTicks((t) => {
    const n = new Set(t);
    if (!n.delete(v.id)) n.add(v.id);
    return n;
  });
  const act: ActProps | null = ticks
    ? { label: trc("Xóa", "Speech"), icon: "trash", tone: "bad", disabled: !marked.length, run: () => remove(marked),
      price: tf("{n} giọng đã chọn", { n: marked.length }) }
    : !cur ? null
      : cur.need ? { label: added ? "Dùng giọng này" : "Thêm và dùng", disabled: true,
        note: tf("Giọng này cần gói {plan}.", { plan: cur.need }) }
        : added ? { label: "Dùng giọng này", icon: "check", run: () => pick(cur) }
          : { label: "Thêm và dùng", icon: "plus", run: () => void add(cur, pick), disabled: slots.full || !!busy,
            note: slots.full ? "Đã hết chỗ lưu giọng của gói. Xóa bớt một giọng rồi thêm." : undefined };
  const many = !lib && !!mine?.some(canDel);
  const foot = lib && <a className="sx-lk" href="https://elevenlabs.io/app/voice-library" target="_blank"
    rel="noopener">Mở thư viện ở ElevenLabs</a>;
  return <Screen act={act}
    tools={!phone && <><span className="mut num sx-slot">{slots.text}</span>
      {many && <button type="button" className="sx-btn" onClick={() => setTicks(ticks ? null : new Set())}>
        {ticks ? "Xong" : trc("Chọn nhiều", "Speech")}</button>}</>}
    rack={cur && !ticks ? <>
      {phone && many && <section><Line label="Chọn nhiều để xóa" onClick={() => setTicks(new Set())} /></section>}
      <Facts v={cur} lib={lib && !added} kept={kept} say={say} admin={admin && kept}
        canDel={canDel(cur) && !lib && kept}
        onDelete={() => remove([cur])}
        onRemix={on(plan, "remix") && !lib && kept && cur.category !== "premade"
          ? () => { setVoice(cur); go("create", "remix"); } : undefined} />
    </> : phone && ticks ? <section><Line label="Xong" onClick={() => setTicks(null)} /></section> : null}
    page={<VoiceList mode={lib ? "library" : "manage"} find={find} value={cur?.id} busy={busy} full={slots.full}
      ticks={ticks && { ids: ticks, can: canDel, flip }} onPick={setSel} onCreate={() => go("create")} foot={foot}
      onUse={(v) => (lib && !v.added && !v.mine ? void add(v) : pick(v))} />} />;
}

/** Cao độ trung bình của bản nghe thử, thành một chữ. */
const pitchOf = (s: StrokeVoice["stroke"]) => {
  if (!s?.length) return trc("chưa đo", "Speech");
  const n = s.reduce((a, x) => a + x[0], 0) / s.length;
  return n < 33 ? trc("Trầm", "Speech") : n < 66 ? "Vừa" : "Cao";
};
function Facts({ v, lib, kept, say, admin, canDel, onDelete, onRemix }: {
  v: Voice; lib: boolean; kept: boolean; say: (m: string) => void; admin: boolean; canDel: boolean; onDelete: () => void;
    onRemix?: () => void;
}) {
  const own = admin && !!v.holder && v.holder !== "purge";
  return (
    <>
      <section className="sx-vb"><Hear voice={v} size="l" />
        <div className="sx-vn"><span className="grow"><b className="cut" data-notr>{v.name}</b>
          <small className="cut" data-notr={untranslated(v.desc) || undefined}>{v.desc}</small></span></div></section>
      <section>
        {v.accent && <Line label={trc("Vùng", "Speech")} value={<span data-notr>{placeOf(v)}</span>} />}
        <Line label={trc("Tiếng", "Speech")} value={v.lang || trc("chưa đo", "Speech")} />
        <Line label={trc("Cao độ", "Speech")} value={pitchOf(useStroke(v as StrokeVoice))} />
        {lib ? <Line label={trc("Đang dùng", "Speech")} value={tf("{n} người", { n: fmtNum(v.uses ?? 0) })} />
          : kept && <Line label={trc("Nguồn", "Speech")} value={kindName(v)} />}
        <Line label="Voice ID" icon="copy" onClick={() => void copySay(v.id, say, "Đã chép Voice ID")} />
      </section>
      {(own || onRemix || canDel) && <section>
        {own && <Holder key={v.id} v={v} say={say} />}
        {onRemix && <Line label="Phối lại giọng này" icon="caret-right" onClick={onRemix} />}
        {canDel && <Line label="Xóa giọng" bad onClick={onDelete} />}
      </section>}
    </>
  );
}
/** Quản trị viên giao giọng cho đúng người, hoặc mở cho cả nhóm. Giọng có trước khi Synchro ghi chủ thì chưa có chủ. */
function Holder({ v, say }: { v: Voice; say: (m: string) => void }) {
  const [email, setEmail] = useState(v.holder?.includes("@") ? v.holder : ""), one = !!v.holder?.includes("@");
  const save = (owner: string, close: () => void) => {
    if (!owner.trim()) return;
    post("voices/owner", { id: v.id, owner: owner.trim() }).then(() => reloadVoices(true)).then(() => {
      say(tr("Đã đổi người dùng giọng này")); close();
    }).catch((e: Error) => say(e.message));
  };
  const now = v.holder === "none" ? trc("Chưa có chủ", "Speech") : v.holder === "shared" ? "Mọi người trong nhóm"
    : v.holder === "orphan" ? trc("Không còn chủ", "Speech") : <span data-notr>{v.holder}</span>;
  return (
    <Row id="own" label="Ai dùng được" value={now}>{(close: () => void) => <>
      <Option label="Mọi người trong nhóm" on={v.holder === "shared"} onClick={() => save("shared", close)} />
      <Option label="Giao cho một người" on={one}
        onClick={() => document.getElementById("sx-owner")?.querySelector("input")?.focus()} />
      <div id="sx-owner"><Field label="Email của người đó" type="email" value={email} onChange={setEmail}
        maxLength={200}
        onEnter={() => save(email, close)} />
        <button type="button" className="sx-btn" disabled={!email.trim()} onClick={() => save(email, close)}>
          <PhIcon ph="check" size={16} />Giao</button></div>
    </>}</Row>
  );
}
