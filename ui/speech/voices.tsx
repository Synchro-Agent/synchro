"use client";
// Trang Giọng: giọng của tài khoản và Thư viện ElevenLabs trong một danh sách. Bấm một giọng thì chi tiết của nó mở
// thành tấm bên. Tạo giọng mới nằm ở create.tsx.
import { useState } from "react";
import { useApp } from "../store";
import { copySay } from "../copytext";
import { tf, tr, trc, untranslated } from "../i18n";
import { PhIcon } from "../phicon";
import { del, fmtNum, on, post, reloadVoices, useMyVoices, usePlan, type Voice } from "./client";
import { Field, FoldGroup, Line, Option, Row, Seg } from "./controls";
import { CreateTool } from "./create";
import { useFrameInfo } from "./frame";
import { MenuButton, MenuItem, Stage, type Side } from "./shell";
import { Hear } from "./orb";
import { VoiceRows, VoiceSearch, kindName } from "./voicelist";
import { placeOf, useVoiceFind } from "./voicefind";
import type { ToolProps } from "./view";

export const VoicesTool = (p: ToolProps & { area: "voices" | "create" }) =>
  (p.area === "create" ? <CreateTool {...p} /> : <Voices {...p}
    key={p.sub === "lib" || p.sub === "library" ? "lib" : "mine"} />);
/** Chỗ lưu giọng của gói. full: thêm hay tạo giọng nữa sẽ bị ElevenLabs từ chối. text: chỉ khi gần hết chỗ. */
export const useSlots = () => {
  const v = usePlan()?.voices, left = v?.limit ? Math.max(0, v.limit - v.used) : 0;
  return { text: v?.limit && v.used >= v.limit * 0.9 ? tf("Còn {n} chỗ lưu giọng", { n: left }) : "",
    full: !!v?.limit && !left };
};

function Voices({ say, sub, setSub, go, setVoice, admin }: ToolProps) {
  const app = useApp(), plan = usePlan(), { phone, panel, setPanel, help, other, wide } = useFrameInfo();
  const mine = useMyVoices(), slots = useSlots(), lib = (sub === "lib" || sub === "library") && !!plan?.library;
  const find = useVoiceFind(lib ? "library" : "manage", true);
  const [sel, setSel] = useState<Voice | null>(null), [ticks, setTicks] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState("");
  const cur = sel && (lib ? find.shelf.voices?.find((v) => v.id === sel.id) ?? sel
    : mine?.find((v) => v.id === sel.id) ?? sel);
  const added = !lib || !!cur?.added || !!cur?.mine;
  // Mã dán vào có thể là giọng ngoài tài khoản: đọc được, nhưng không có gì để xóa, giao hay biến đổi.
  const kept = !!cur && (lib || !!mine?.some((v) => v.id === cur.id));
  const look = (v: Voice) => { setSel(v); setPanel("facts"); };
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
      if (then) then({ ...v, id: j.voiceId, mine: true });
      else say(tf("Đã thêm “{name}” vào Giọng của tôi", { name: v.name }));
    } catch (e) { say((e as Error).message); }
    setBusy("");
  };
  const remove = (l: Voice[]) => app.confirm(l.length > 1 ? tf("Xóa {n} giọng?", { n: l.length })
    : tf("Xóa giọng “{name}”?",
    { name: l[0].name }), "Giọng mất khỏi tài khoản ElevenLabs, không hoàn tác được.", "Xóa", async () => {
    const bad: string[] = [];
    for (const v of l) await del("voices", v.id).catch((e: Error) => bad.push(e.message));
    await reloadVoices(true);
    setTicks(null); setSel(null); setPanel("");
    say(bad[0] ?? (l.length > 1 ? tf("Đã xóa {n} giọng", { n: l.length })
      : tf("Đã xóa “{name}”", { name: l[0].name })));
  });
  const marked = (mine ?? []).filter((v) => ticks?.has(v.id));
  const flip = (v: Voice) => setTicks((t) => {
    const n = new Set(t);
    if (!n.delete(v.id)) n.add(v.id);
    return n;
  });
  const many = !lib && !!mine?.some(canDel), noRoom = !added && slots.full;
  const tab = (k: string) => { setSel(null); setTicks(null); setPanel(""); setSub(k); };
  const use = cur && <>
    {(cur.need || noRoom) && <p className="sx-p">{cur.need ? tf("Giọng này cần gói {plan}.", { plan: cur.need })
      : tr("Đã hết chỗ lưu giọng của gói. Xóa bớt một giọng rồi thêm.")}</p>}
    <button type="button" className="sx-btn big ink wide" disabled={!!cur.need || noRoom || !!busy}
      onClick={() => { if (added) pick(cur); else void add(cur, pick); }}>
      {added ? tr("Dùng để đọc văn bản") : trc("Thêm và dùng", "Speech")}</button></>;
  const facts: Side | null = panel === "facts" && cur ? { k: "facts", title: trc("Chi tiết giọng", "Speech"), foot: use,
    body: <Facts v={cur} lib={lib && !added} kept={kept} say={say} admin={admin && kept}
      canDel={canDel(cur) && !lib && kept} onDelete={() => remove([cur])}
      onRemix={on(plan, "remix") && !lib && kept && cur.category !== "premade"
        ? () => { setVoice(cur); go("create", "remix"); } : undefined} /> }
    : panel === "help" && help ? { k: "help", title: tr("Cách dùng"), body: help } : null;
  const make = plan?.connected !== false && <button type="button" onClick={() => go("create")}
    className={`sx-btn ${facts?.k === "facts" && wide ? "" : "ink"}`}><PhIcon ph="plus" size={16} />
    <span>{trc("Tạo giọng mới", "Speech")}</span></button>;
  return (
    <Stage side={facts}>
      <div className="sx-seek">
        {plan?.library && <Seg label={trc("Giọng", "Speech")} showLabel={false} value={lib ? "lib" : "mine"}
          onChange={tab} options={[["mine", trc("Giọng của tôi", "Speech")], ["lib", trc("Thư viện", "Speech")]]} />}
        <VoiceSearch find={find} />
        <span className="grow" />{make}
        <MenuButton className="sx-ib" width={220} title={trc("Thêm", "Speech")} label={trc("Thêm", "Speech")}
          menu={(close) => <>
            {many && <MenuItem icon="list-checks" label={trc("Chọn nhiều", "Speech")}
              onClick={() => { close(); setPanel(""); setTicks(new Set()); }} />}
            {help && <MenuItem icon="question" label="Cách dùng" onClick={() => { close(); setPanel("help"); }} />}</>}>
          <PhIcon ph="dots-three" /></MenuButton></div>
      <section className="sx-card sx-list" aria-label={trc("Giọng", "Speech")}>
        <div className="sx-lst">
          {slots.text && <p className="sx-p pad num">{slots.text}</p>}
          <VoiceRows find={find} value={facts?.k === "facts" ? cur?.id : null} busy={busy} full={slots.full}
            ticks={ticks && { ids: ticks, can: canDel, flip }} onPick={look} onAdd={(v) => void add(v)}
            foot={lib && <a className="sx-lk pad" href="https://elevenlabs.io/app/voice-library" target="_blank"
              rel="noopener">Mở thư viện ở ElevenLabs</a>} /></div>
        {ticks && <div className="sx-bar"><span className="grow mut num">
          {tf("{n} giọng đã chọn", { n: marked.length })}</span>
          <button type="button" className="sx-btn" onClick={() => setTicks(null)}>Xong</button>
          <button type="button" className="sx-btn bad" disabled={!marked.length} onClick={() => remove(marked)}>
            {trc("Xóa", "Speech")}</button></div>}
      </section>
      {!phone && other}
    </Stage>
  );
}

function Facts({ v, lib, kept, say, admin, canDel, onDelete, onRemix }: {
  v: Voice; lib: boolean; kept: boolean; say: (m: string) => void; admin: boolean; canDel: boolean;
  onDelete: () => void; onRemix?: () => void;
}) {
  const own = admin && !!v.holder && v.holder !== "purge";
  return (
    <FoldGroup>
      <div className="sx-who"><Hear voice={v} size={104} /><b data-notr>{v.name}</b>
        <small data-notr={untranslated(v.desc) || undefined}>{v.desc}</small></div>
      <section>
        {v.accent && <Line label={trc("Vùng", "Speech")} value={<span data-notr>{placeOf(v)}</span>} />}
        <Line label={trc("Tiếng", "Speech")} value={v.lang || trc("chưa đo", "Speech")} />
        {lib ? <Line label={trc("Đang dùng", "Speech")} value={tf("{n} người", { n: fmtNum(v.uses ?? 0) })} />
          : kept && <Line label={trc("Nguồn", "Speech")} value={kindName(v)} />}
        <Line label={trc("Chép mã giọng", "Speech")} icon="copy"
          onClick={() => void copySay(v.id, say, "Đã chép mã giọng")} />
      </section>
      {(own || onRemix || canDel) && <section>
        {own && <Holder key={v.id} v={v} say={say} />}
        {onRemix && <Line label="Làm giọng khác từ giọng này" icon="caret-right" onClick={onRemix} />}
        {canDel && <Line label="Xóa giọng" bad onClick={onDelete} />}
      </section>}
    </FoldGroup>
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
