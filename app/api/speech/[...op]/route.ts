import fs from "node:fs";
import {
  audit, AuthError, bodyOf, can, current, deniedMsg, findByEmail, getUser, isAdmin, isOwner, limit, sameOrigin,
  type UserRow,
} from "../../../../server/authstore";
import {
  SpeechErr, addSpend, adjustSpend, audioOf, audioSecOf, blobSecOf, checkBudget, deleteItem, effectsCatalog, el, elJson,
    forgetVoiceOwner,
  getItem, isPrivateVoice, itemFile, jsonBody, langName, library, listItems, MAX_OWN_VOICES, mintRealtime, need,
    ownedVoices,
  plan, priceOf, saveItem, scribeToken, servedBy, setVoiceOwner, sideRead, sideWrite, speechBudget, speechSharedOut,
    spendDay,
  spender, spent, spentMeasured, spentOn, spentToday, updateItem, usageNow, voiceHidden, voiceOut, voiceOwner,
    VOICE_ORPHAN,
  VOICE_PURGE, VOICE_SHARED, type Feat, type Item, type Plan, type VoiceRaw,
} from "../../../../server/speechapi";
import { callTool, withQuery, type Picked } from "../../../../server/speechcall";
import { catalog, followRev, speechOpened } from "../../../../server/speechfollow";
import { moreJob, runMore } from "../../../../server/speechmore";
import { markedAudio, sendPreview, withMarks } from "../../../../server/speechmarks";
import { findVoice, forgetVoices, gateVoices, noteLibrary, voiceFor, voiceDeleted, voices,
} from "../../../../server/speechvoices";
import type { SpeechUse } from "../../../../server/limitmsg";
import { fileStream } from "../../../../server/filestream";
import { claimDict, archiveDict, dictOpenTo } from "../../../../server/speechdict";
import { closeHold, openHold } from "../../../../server/speechhold";
import {
  DUB_CREDIT_PER_MIN, PROJECT_HOLD, STT_CREDIT_PER_MIN, VOICE_CREDIT_PER_MIN, estMinCredits, estSfxCredits,
} from "../../../../shared/speech/data";
import { lineTimes, wordTimes } from "../../../../shared/speech/marks";
import { abilities } from "../../../../shared/speech/follow/rules";
import { BASE_FORMAT } from "../../../../shared/speech/follow/tools";
import type { ItemExtra, Swap, ToolKey } from "../../../../shared/types/speechfollow";

// Thời lượng (giây) của MP3 128 kbps theo số byte: ước lượng chi phí nhạc khi người dùng để AI tự chọn độ dài.
const mp3Sec = (bytes: number) => (bytes * 8) / 128_000;
// Độ tăng credit của gói quanh lần gọi được nhận tới cap × ước lượng (spentMeasured): Nhạc đã đo trên bản thật (12,5 credit/giây) nên chỉ chừa 50%;
// Tách stem mới có giá tạm nên chừa rộng hơn; Nhạc cho video chưa có giá nào đo được nên không chặn.
const MEASURE_CAP = { music: 1.5, stems: 4, video: Infinity };
import { stagedForm } from "../../../../server/fileproc/staged";
import { MAX_FILE_BYTES } from "../../../../shared/fileproc/types";
import { longJob } from "../../../../server/drain";
import { quickCall } from "../../../../server/ai/anymodel";
import { timed } from "../../../../server/servertiming";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Speech (ElevenLabs): một đường API cho mọi công cụ. Khóa ElevenLabs nằm ở máy chủ; trình duyệt chỉ nhận âm thanh, chữ và khóa tạm.
type Ctx = { params: Promise<{ op: string[] }> };
const MB = 1024 * 1024, MAX_UP = MAX_FILE_BYTES;
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, lo: number, hi: number, d: number) => { if (v === null || v === undefined || v === "") return d; const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const bool = (v: unknown, d = false) => (v === undefined || v === null || v === "" ? d : v === true || v === "true" || v === "1" || v === 1);
// Credit hiện cho người xem: chủ sở hữu thấy số dùng chung thật của tài khoản ElevenLabs; mọi tài khoản khác CHỈ thấy hạn mức
// giọng AI của riêng họ trong ngày (spentToday / hạn mức). Không để lộ số credit dùng chung của cả hệ thống cho tài khoản không phải chủ.
const nextUtcMidnight = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1); };
function userCredits(u: UserRow | null, p: Plan) {
  if (u && isOwner(u)) return { used: p.credits.used, limit: p.credits.limit, resetAt: p.credits.resetAt };
  const b = speechBudget(), cap = u && isAdmin(u) ? 0 : u?.email_verified ? b.user : b.unverified;
  // Mức chung đã cạn thì thao tác nào cũng bị chặn: báo cờ shared để giao diện hiện còn 0, không hiện số riêng còn nguyên (không lộ số dùng chung).
  return { used: u ? spentToday(u.id) : 0, limit: cap, resetAt: nextUtcMidnight(), ...(cap > 0 && speechSharedOut() ? { shared: true } : {}) };
}
const viewer = () => { const uid = spender.getStore(); return (uid ? getUser(uid) : null) ?? null; };
const ok = async (o: Record<string, unknown>) => Response.json({ ...o, credits: userCredits(viewer(), await plan()) });
/** Lấy những gì trang gửi về model, định dạng, tùy chọn: thân JSON hay biểu mẫu đều cùng tên. */
const askedOf = (b: Record<string, unknown> | FormData) => (b instanceof FormData
  ? { model: b.get("model"), format: b.get("format"), extra: b.get("extra") }
    : { model: b.model, format: b.format, extra: b.extra });
const swapsOf = (swaps: Swap[]) => (swaps.length ? { swaps } : {});
/** Cài đặt đã dùng, lưu cùng sản phẩm để mở lại đúng như cũ. */
const setOf = (x: Picked, o: Omit<NonNullable<ItemExtra["set"]>,
  "model" | "format" | "extra"> = {}): ItemExtra["set"] => {
  const extra = { ...x.extra, ...x.query };
  return { ...(x.model ? { model: x.model.id } : {}), format: x.format, ...o,
    ...(Object.keys(extra).length ? { extra } : {}) };
};
/** Giới hạn của công cụ theo danh mục, không vượt mức Synchro tự đặt để giữ máy chủ. */
const limitOf = (tool: ToolKey, name: string, d: number) => catalog().tools[tool]?.limits[name] ?? d;
const setExtra = (fd: FormData, x: Picked) => { for (const [k, v] of Object.entries(x.extra)) fd.set(k, String(v)); };
async function file(form: FormData, key: string, max = MAX_UP) {
  const f = form.get(key);
  if (!(f instanceof File) || !f.size) return null;
  if (f.size > max) throw new SpeechErr(`Tệp "${f.name}" lớn hơn ${Math.round(max / MB)} MB. Dán liên kết tới tệp thay vì tải lên, hoặc cắt ngắn tệp.`, 413);
  return f;
}
const titleOf = (t: string, n = 70) => { const s = t.replace(/\[[^\]]{1,30}\]/g, "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s || "Không tên"; };
const settingsOf = (b: Record<string, unknown>) => {
  const s = (b.settings ?? {}) as Record<string, unknown>;
  return {
    stability: num(s.stability, 0, 1, 0.5), similarity_boost: num(s.similarity, 0, 1, 0.75), style: num(s.style, 0, 1, 0),
    speed: num(s.speed, 0.7, 1.2, 1), use_speaker_boost: bool(s.boost, true),
  };
};
// Hiệu ứng âm thanh của Đọc văn bản / Hội thoại: { filter, space, noise, distance (0–1), send (0–1), pan (-1–1) } → audio_effects.
async function effectsOf(b: Record<string, unknown>) {
  const e = (b.effects && typeof b.effects === "object" ? b.effects : null) as Record<string, unknown> | null;
  if (!e) return undefined;
  const cat = await effectsCatalog();
  const pick = (v: unknown, list: { id: string }[]) => (typeof v === "string" && list.some((x) => x.id === v) ? v : undefined);
  const out: Record<string, unknown> = {};
  const f = pick(e.filter, cat.filters), sp = pick(e.space, cat.spaces), no = pick(e.noise, cat.noises);
  if (f) out.filter_preset_id = f;
  if (sp) { out.environment_id = sp; out.send_level = num(e.send, 0, 1, 1); }
  if (no) out.background_noise_id = no;
  const dist = num(e.distance, 0, 1, 0), pan = num(e.pan, -1, 1, 0);
  if (dist > 0) out.distance = dist;
  if (pan !== 0) out.pan = pan;
  return Object.keys(out).length ? out : undefined;
}
// Từ điển phát âm áp vào lúc đọc: [{ id, version }] → pronunciation_dictionary_locators (tối đa 3 từ điển, như ElevenLabs).
function dictsOf(u: UserRow, b: Record<string, unknown>) {
  const list = (Array.isArray(b.dicts) ? b.dicts : []).map((d: { id?: unknown; version?: unknown }) => ({ pronunciation_dictionary_id: str(d.id, 60), version_id: str(d.version, 60) }))
    // Từ điển không còn của người này (của người khác, đã lưu trữ) thì đọc bình thường, không chặn cả lần đọc.
    .filter((d) => d.pronunciation_dictionary_id && d.version_id && dictOpenTo(d.pronunciation_dictionary_id, u))
    .slice(0, 3);
  return list.length ? list : undefined;
}
// Định dạng có vang / lệch kênh cần âm thanh stereo: PCM / μ-law không dùng được với hiệu ứng đó.
const stereoOk = (fmt: string, fx?: Record<string, unknown>) => !fx || (!fx.environment_id && !fx.pan) || /^(mp3|opus|wav)/.test(fmt);

const voiceIds = (b: Record<string, unknown>, form: FormData | null) => {
  const lines = Array.isArray(b.lines) ? (b.lines as { voice?: unknown }[]).map((l) => l?.voice) : [];
  return [b.voice, b.host, b.guest, ...lines, form?.get("voice")].filter((x): x is string => typeof x === "string" && !!x);
};
/** Quản trị viên xem chủ của giọng riêng: email, hoặc trạng thái. */
const voiceHolder = (id: string) => {
  const o = voiceOwner(id);
  return o === null ? "none" : o === VOICE_SHARED ? "shared" : o === VOICE_ORPHAN ? "orphan" : o === VOICE_PURGE ? "purge" : getUser(o)?.email ?? "orphan";
};
/** Gán chủ cho giọng không rõ chủ hoặc gán sai, hoặc đánh dấu cho mọi thành viên. Giọng đang chờ xóa thì không: chủ của nó đã yêu cầu xóa khi xóa tài khoản. */
function assignVoice(u: UserRow, b: Record<string, unknown>) {
  if (!isAdmin(u)) throw new SpeechErr("Chỉ quản trị viên mới gán được chủ của giọng.", 403);
  const id = str(b.id, 60), who = str(b.owner, 254).toLowerCase();
  if (!id || !who) throw new SpeechErr("Thiếu giọng hoặc người được gán.");
  if (voiceOwner(id) === VOICE_PURGE) throw new SpeechErr("Giọng này đang chờ xóa cùng tài khoản đã xóa.", 409);
  const t = who === "shared" ? null : findByEmail(who);
  if (who !== "shared" && !t) throw new SpeechErr("Không tìm thấy tài khoản có email này.", 404);
  setVoiceOwner(id, t?.id ?? VOICE_SHARED);
  audit("speech_voice_owner", { actor: u, target: t, detail: `${id}${t ? "" : " shared"}` });
  return Response.json({ ok: true, holder: voiceHolder(id) });
}
const claimVoice = (voice: string) => { const uid = spender.getStore(); if (uid) setVoiceOwner(voice, uid); };

type DictRow = {
  id: string; name: string; description?: string | null; latest_version_id: string; latest_version_rules_num: number;
  creation_time_unix: number;
};
/** Mọi từ điển trong tài khoản dùng chung. Đọc hết các trang rồi mới lọc theo chủ: từ điển của một người có thể nằm sau
 *  hàng trăm cái của người khác. */
async function allDicts(): Promise<DictRow[]> {
  const out: DictRow[] = [];
  let cursor = "";
  for (let page = 0; page < 20; page++) {
    const q = new URLSearchParams({ page_size: "100", sort: "creation_time_unix", sort_direction: "DESCENDING" });
    if (cursor) q.set("cursor", cursor);
    const j = await elJson<{ pronunciation_dictionaries: DictRow[]; has_more?: boolean; next_cursor?: string | null }>(
      `/v1/pronunciation-dictionaries?${q}`, { feat: "dict" });
    out.push(...j.pronunciation_dictionaries);
    if (!j.has_more || !j.next_cursor) break;
    cursor = j.next_cursor;
  }
  return out;
}
/** Danh mục theo quyền và ngôn ngữ của người xem. Số bản không đổi thì trình duyệt giữ bản đang có. */
function sendCatalog(req: Request, u: UserRow, lang: string) {
  const admin = isAdmin(u), cat = catalog({ admin, lang }),
    tag = `"${cat.rev}-${admin ? "a" : "u"}-${lang}-${new Date().toISOString().slice(0, 10)}"`;
  const headers = { etag: tag, "cache-control": "private, no-cache", vary: "cookie" };
  return req.headers.get("if-none-match") === tag ? new Response(null, { status: 304, headers })
    : Response.json(cat, { headers });
}
async function GETop(req: Request, u: UserRow, op: string) {
  const q = new URL(req.url).searchParams;
  if (op === "catalog") return sendCatalog(req, u, q.get("lang") === "en" ? "en" : "vi");
  if (op === "more/job") return Response.json({ item: await moreJob(u, q.get("id") ?? "") });
  if (op === "plan") {
    const p = await plan({ fresh: q.get("fresh") === "1" });
    speechOpened();
    return Response.json({ ...p, owner: isOwner(u), credits: userCredits(u, p), rev: followRev() });
  }
  if (op === "voices") {
    if (q.get("lib") === "1") {
      await need("tts");
      const p = await plan();
      if (!p.library) throw new SpeechErr("Gói ElevenLabs Free không dùng được giọng Thư viện qua API.", 403, "plan");
      const r = await library({ search: str(q.get("q"), 80), language: str(q.get("lang"), 10), gender: str(q.get("gender"), 20), age: str(q.get("age"), 20), use: str(q.get("use"), 40),
        sort: str(q.get("sort"), 30) || "trending", page: num(q.get("page"), 0, 50, 0), free: p.tier === "free" });
      noteLibrary(r.voices);
      return Response.json(r);
    }
    if (q.get("id")) return Response.json({ voice: await findVoice(u, q.get("id")!.trim()) });
    const p = await plan();
    // Gói Free: giọng lấy từ Thư viện không dùng được qua API nên không hiện.
    const admin = isAdmin(u);
    const list = (await voices({ fresh: q.get("fresh") === "1", behind: true })).filter((v) => (p.library || !v.lib)
      && (admin || !voiceHidden(v, u.id)))
      .map((v) => ({ ...v, canDelete: admin || voiceOwner(v.id) === u.id, ...(admin && (isPrivateVoice(v) || (v.lib && voiceOwner(v.id))) ? { holder: voiceHolder(v.id) } : {}) }));
    const s = str(q.get("q"), 80).toLowerCase();
    return Response.json({ voices: s ? list.filter((v) => `${v.name} ${v.desc} ${v.lang} ${v.accent} ${v.use}`.toLowerCase().includes(s)) : list });
  }
  if (op === "items") {
    if (q.get("id")) { const it = getItem(u, q.get("id")!); if (!it) throw new SpeechErr("Không tìm thấy mục này.", 404); return Response.json({ item: it, data: sideRead(u, it.id) }); }
    const kinds = str(q.get("kinds"), 200).split(",").filter(Boolean);
    return Response.json({ items: listItems(u, kinds, num(q.get("limit"), 1, 100, 40), num(q.get("before"), 0, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)) });
  }
  if (op === "preview") return sendPreview(u, str(q.get("voice"), 60));
  if (op === "file") return sendFile(req, u, q.get("id") ?? "", q.get("dl") === "1");
  if (op === "effects") { await need("tts"); return Response.json(await effectsCatalog()); }
  if (op === "dicts") {
    await need("dict");
    if (q.get("id")) {
      gateDict(u, q.get("id")!);
      const d = await elJson<{ id: string; name: string; description?: string | null; latest_version_id: string; latest_version_rules_num: number; rules?: Rule[] }>(`/v1/pronunciation-dictionaries/${encodeURIComponent(q.get("id")!)}`, { feat: "dict" });
      return Response.json({ dict: { id: d.id, name: d.name, desc: d.description ?? "", version: d.latest_version_id, count: d.latest_version_rules_num, rules: (d.rules ?? []).map(ruleOut) } });
    }
    const mine = (await allDicts()).filter((d) => dictOpenTo(d.id, u));
    return Response.json({ dicts: mine.map((d) => ({ id: d.id, name: d.name, desc: d.description ?? "", version: d.latest_version_id, count: d.latest_version_rules_num, createdAt: d.creation_time_unix * 1000 })) });
  }
  if (op === "native") return nativeStatus(u, q.get("id") ?? "");
  if (op === "dub") return dubStatus(u, q.get("id") ?? "");
  if (op === "project") return projectStatus(u, q.get("id") ?? "");
  if (op === "pvc") {
    await need("pvc");
    const voice = str(q.get("voice"), 40);
    await gateVoices(u, [voice]);
    const r = await el(`/v1/voices/pvc/${encodeURIComponent(voice)}/captcha`, { feat: "pvc" });
    const ct = r.headers.get("content-type") ?? "";
    if (/image/.test(ct)) return Response.json({ image: `data:${ct};base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}` });
    return Response.json(await r.json().catch(() => ({})));
  }
  throw new SpeechErr("Không có thao tác này.", 404);
}

function sendFile(req: Request, u: UserRow, id: string, dl: boolean) {
  const f = itemFile(u, id);
  if (!f) throw new SpeechErr("Không tìm thấy tệp âm thanh.", 404);
  const size = fs.statSync(f.path).size;
  const h: Record<string, string> = { "content-type": f.mime, "accept-ranges": "bytes", "cache-control": "private, max-age=86400" };
  if (dl) h["content-disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`;
  // Hỗ trợ tua (Range) để trình phát nhảy tới mốc thời gian trong bản chép lời.
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") ?? "");
  if (m) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    return new Response(fileStream(f.path, { start, end }), {
      status: 206,
      headers: { ...h, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) },
    });
  }
  return new Response(fileStream(f.path), { headers: { ...h, "content-length": String(size) } });
}

/** Tên người nói do người dùng đặt trong bản chép lời: mỗi tên 60 ký tự, tối đa 50 người; tên trống thì về mặc định. */
function saveNames(u: UserRow, b: Record<string, unknown>) {
  const id = str(b.id, 40), n = b.names;
  if (!getItem(u, id)) throw new SpeechErr("Không tìm thấy mục này.", 404);
  if (!n || typeof n !== "object" || Array.isArray(n)) throw new SpeechErr("Tên người nói không hợp lệ.");
  const names = Object.fromEntries(Object.entries(n).map(([k, v]) => [k.slice(0, 60), str(v, 60)])
    .filter(([, v]) => v).slice(0, 50));
  return Response.json({ item: updateItem(u, id, { meta: { names } }) });
}

// ---- tạo âm thanh ----
const LIST_TEXT = 5000;
const longText = (n: number, m: { name: string; maxChars: number | null } | null) => {
  const max = m?.maxChars ?? 0;
  if (max && n > max) throw new SpeechErr(`Văn bản dài ${n.toLocaleString("vi-VN")} ký tự, quá giới hạn ${max.toLocaleString("vi-VN")} ký tự mỗi lần của ${m!.name} trong gói này. Chia nhỏ văn bản hoặc chọn model khác.`);
};
const NO_STEREO = "Hiệu ứng vang và lệch kênh cần định dạng MP3, Opus hoặc WAV. Đổi định dạng rồi thử lại.";
/** Eleven v3, v4 chỉ nhận độ ổn định 0 (Sáng tạo), 0,5 (Tự nhiên) hoặc 1 (Ổn định). */
const steady = (vs: ReturnType<typeof settingsOf>, x: Picked) => (x.model?.can.stability3
  ? { ...vs, stability: Math.round(vs.stability * 2) / 2 } : vs);
async function tts(u: UserRow, b: Record<string, unknown>) {
  await need("tts");
  const text = str(b.text, 50_000);
  if (!text) throw new SpeechErr("Hãy nhập văn bản cần đọc.");
  const lang = str(b.lang, 8), want = str(b.voice, 40), vs = settingsOf(b), fx = await effectsOf(b),
    dicts = dictsOf(u, b);
  const { out: r, used, swaps } = await callTool(u, "tts", { ...askedOf(b), feat: "tts", voices: [want],
    hint: { lang, text, name: str(b.voiceName, 80) } }, (x) => {
    if (!x.model) throw new SpeechErr("ElevenLabs chưa trả về model đọc văn bản nào cho khóa này.", 502);
    longText(text.length, x.model);
    if (fx && !stereoOk(x.format, fx)) throw new SpeechErr(NO_STEREO);
    const body: Record<string, unknown> = { text, model_id: x.model.id, voice_settings: steady(vs, x),
      apply_text_normalization: ["on", "off"].includes(String(b.normalize)) ? b.normalize : "auto" };
    if (lang) body.language_code = lang;
    if (b.seed !== undefined && b.seed !== ""
      && Number.isFinite(Number(b.seed))) body.seed = Math.floor(Number(b.seed)) % 4294967295;
    if (fx) body.audio_effects = fx;
    if (dicts) body.pronunciation_dictionary_locators = dicts;
    return withMarks(x.model.id, text.length, (tail) => el(withQuery(
      `/v1/text-to-speech/${encodeURIComponent(x.voice(want))}${tail}`, { output_format: x.format, ...x.query }),
      { ...jsonBody({ ...body, ...x.extra }), feat: "tts", odd: x.odd }));
  });
  const model = used.model!, voice = used.voice(want), to = swaps.find((s) => s.kind === "voice");
  const cost = spentOn(r, "tts", model, { chars: text.length });
  const { align, ...a } = await markedAudio(r, used.format), words = wordTimes(text.slice(0, LIST_TEXT), align);
  // Danh sách lịch sử chỉ mang phần đầu của văn bản dài (nhẹ); bản đủ nằm ở tệp đi kèm để "Dùng lại" không mất
  // đoạn sau.
  const more = text.length > LIST_TEXT;
  const item = saveItem(u, "tts", titleOf(text), {
    text: text.slice(0, LIST_TEXT), ...(more ? { more } : {}), ...(words.length ? { timed: true } : {}),
    voice, voiceName: to?.to ?? str(b.voiceName, 80),
      model: model.id,
    modelName: model.name, format: used.format, chars: text.length, cost, settings: steady(vs, used), lang,
    effects: fx ?? null, dicts: dicts?.length ?? 0, provider: servedBy(r),
    set: setOf(used, { lang, settings: { stability: vs.stability, similarity: vs.similarity_boost, style: vs.style,
      speed: vs.speed, boost: vs.use_speaker_boost } }), ...swapsOf(swaps),
  }, a);
  if (more || words.length) sideWrite(u, item.id, { ...(more ? { text } : {}), ...(words.length ? { words } : {}) });
  return ok({ item: withWords(item, words), ...swapsOf(swaps) });
}
/** Mốc từng từ nằm ở tệp đi kèm (danh sách chỉ ghi là có); bản vừa tạo mang luôn theo câu trả lời. */
const withWords = (item: Item, words: unknown[]): Item =>
  (words.length ? { ...item, meta: { ...item.meta, words } } : item);
async function dialogue(u: UserRow, b: Record<string, unknown>) {
  await need("dialogue");
  const lines = (Array.isArray(b.lines) ? b.lines : []).map((l: { text?: unknown; voice?: unknown; name?: unknown }) => ({ text: str(l.text, 5000), voice_id: str(l.voice, 40), name: str(l.name, 60) })).filter((l) => l.text && l.voice_id).slice(0, 200);
  if (!lines.length) throw new SpeechErr("Thêm ít nhất một lời thoại và chọn giọng cho người nói.");
  const lang = str(b.lang, 8), fx = await effectsOf(b), dicts = dictsOf(u, b),
    chars = lines.reduce((n, l) => n + l.text.length, 0);
  const { out: r, used, swaps } = await callTool(u, "dialogue", { ...askedOf(b), feat: "dialogue",
    voices: lines.map((l) => l.voice_id),
    hint: { lang, text: lines[0].text } }, (x) => {
    if (!x.model) throw new SpeechErr("Hội thoại nhiều giọng cần model Eleven v3 hoặc v4, khóa này chưa có.");
    if (fx && !stereoOk(x.format, fx)) throw new SpeechErr(NO_STEREO);
    const body = { inputs: lines.map(({ text, voice_id }) => ({ text, voice_id: x.voice(voice_id) })),
      model_id: x.model.id, ...(lang ? { language_code: lang } : {}), ...(fx ? { audio_effects: fx } : {}),
      ...(dicts ? { pronunciation_dictionary_locators: dicts } : {}), ...x.extra };
    return withMarks(`dialogue:${x.model.id}`, chars, (tail) => el(withQuery(`/v1/text-to-dialogue${tail}`,
      { output_format: x.format, ...x.query }), { ...jsonBody(body), feat: "dialogue", timeout: 240_000, odd: x.odd }));
  });
  const model = used.model!, cost = spentOn(r, "dialogue", model, { chars });
  const { align, segments, ...a } = await markedAudio(r, used.format),
    words = lineTimes(lines.map((l) => l.text), align, segments);
  const said = lines.map((l) => { const id = used.voice(l.voice_id);
    return id === l.voice_id ? l : { ...l, voice_id: id,
      name: swaps.find((s) => s.kind === "voice" && s.toId === id)?.to ?? l.name }; });
  const item = saveItem(u, "dialogue", titleOf(lines.map((l) => l.text).join(" ")),
    { lines: said, ...(words.length ? { timed: true } : {}), model: model.id,
    modelName: model.name, format: used.format, chars, cost,
    speakers: [...new Set(said.map((l) => l.name || l.voice_id))],
    set: setOf(used, { lang }), ...swapsOf(swaps) }, a);
  if (words.length) sideWrite(u, item.id, { words });
  return ok({ item: withWords(item, words), ...swapsOf(swaps) });
}
// Đọc to trong khung chat và chế độ giọng nói: model nhanh nhất, phát dần khi âm thanh còn đang tạo, không lưu vào lịch sử.
async function speak(u: UserRow, b: Record<string, unknown>) {
  await need("tts");
  const text = str(b.text, 5000).replace(/```[\s\S]*?(```|$)/g, " ").replace(/[*_#>`|]/g, "").replace(/\s+/g, " ").trim();
  if (!text) throw new SpeechErr("Không có nội dung để đọc.");
  const speed = num(b.speed, 0.7, 1.2, 1), want = str(b.voice, 40);
  let said = text;
  const { out: r, used, swaps } = await callTool(u, "speak", { feat: "tts", voices: [want], hint: { text } }, (x) => {
    said = text.slice(0, x.model?.maxChars ?? 5000);
    // Tham số chờ ngắn chỉ các model đời v2 nhận; model v4 trả lỗi 400 nên nút đọc to hỏng hẳn trên gói có model này.
    const q = { output_format: BASE_FORMAT, optimize_streaming_latency: x.model && abilities(x.model.id).latency ? 2
      : undefined };
    return el(withQuery(`/v1/text-to-speech/${encodeURIComponent(x.voice(want))}/stream`, q), {
      ...jsonBody({ text: said, model_id: x.model?.id, voice_settings: {
        stability: 0.5, similarity_boost: 0.75, speed } }), feat: "tts", odd: x.odd,
    });
  });
  spentOn(r, "speak", used.model, { chars: said.length });
  return new Response(r.body, { headers: { "content-type": r.headers.get("content-type") ?? "audio/mpeg",
    "cache-control": "no-store", "x-accel-buffering": "no", "x-speech-provider": servedBy(r) ?? "",
    ...(swaps.length ? { "x-speech-swap": encodeURIComponent(JSON.stringify(swaps)) } : {}) } });
}
/** Từ khóa cần nghe đúng: số lượng theo giới hạn của ElevenLabs, danh sách hỏng thì chép không có từ khóa. */
function termsOf(raw: FormDataEntryValue | null): string[] {
  let list: unknown = [];
  try { list = JSON.parse(String(raw ?? "[]")); } catch (e) {
    console.warn("[speech] bỏ danh sách từ khóa hỏng:", (e as Error).message); }
  return (Array.isArray(list) ? list : []).slice(0, limitOf("stt", "keyterms", 100))
    .flatMap((k) => (typeof k === "string" && k.trim() ? [k.trim().slice(0, limitOf("stt", "keytermChars", 49))] : []));
}
async function stt(u: UserRow, form: FormData) {
  await need("stt");
  const f = await file(form, "file");
  const url = str(form.get("url"), 2000);
  if (!f && !url) throw new SpeechErr("Chọn tệp âm thanh / video hoặc dán liên kết.");
  if (url && !/^https?:\/\//i.test(url)) throw new SpeechErr("Liên kết phải bắt đầu bằng http:// hoặc https://");
  const fd = new FormData();
  if (f) fd.set("file", f, f.name); else fd.set("source_url", url);
  const lang = str(form.get("lang"), 8);
  if (lang) fd.set("language_code", lang);
  const diar = bool(form.get("diarize"), true);
  fd.set("diarize", String(diar));
  const ns = Number(form.get("speakers"));
  if (diar && ns >= 1 && ns <= limitOf("stt", "speakers", 32)) fd.set("num_speakers", String(Math.floor(ns)));
  fd.set("tag_audio_events", String(bool(form.get("events"), true)));
  fd.set("timestamps_granularity", ["none", "word", "character"].includes(String(form.get("granularity"))) ? String(form.get("granularity")) : "word");
  if (bool(form.get("noVerbatim"))) fd.set("no_verbatim", "true");
  if (diar && bool(form.get("roles"))) fd.set("detect_speaker_roles", "true");
  if (diar && bool(form.get("speakerLibrary"))) fd.set("use_speaker_library", "true");
  const edit = str(form.get("edit"), limitOf("stt", "editChars", 2000));
  if (edit) fd.set("transcript_edit", edit);
  if (bool(form.get("entities"))) fd.set("entity_detection", "all");
  if (bool(form.get("redact"))) { fd.set("entity_redaction", "all"); fd.set("entity_redaction_mode", "entity_type"); }
  for (const k of termsOf(form.get("keyterms"))) fd.append("keyterms", k);
  const { out: r, used, swaps } = await callTool(u, "stt", { ...askedOf(form), feat: "stt" }, (x) => {
    if (!x.model) throw new SpeechErr("ElevenLabs chưa có model chép lời nào dùng được với gói này.", 403, "plan");
    const body = new FormData();
    body.set("model_id", x.model.id);
    for (const [k, v] of fd) body.append(k, v);
    setExtra(body, x);
    return el(withQuery("/v1/speech-to-text", x.query), { method: "POST", body, feat: "stt", timeout: 290_000,
      odd: x.odd });
  });
  const model = used.model!;
  const j = (await r.json()) as { language_code?: string; language_probability?: number; text: string; audio_duration_secs?: number; words?: { text: string; start?: number; end?: number; type: string; speaker_id?: string }[]; entities?: unknown[];
    edited_transcript?: string | { text?: string; edited_text?: string; error?: string } | null };
  // Bản đã chỉnh theo câu lệnh của người dùng (transcript_edit), nếu có.
  const et = j.edited_transcript;
  const edited = typeof et === "string" ? et : et?.text ?? et?.edited_text ?? "";
  const words = (j.words ?? []).map((w) => ({ t: w.text, s: w.start ?? 0, e: w.end ?? 0, k: w.type === "spacing" ? 0 : w.type === "audio_event" ? 2 : 1, sp: w.speaker_id ?? "" }));
  const dur = words.length ? words[words.length - 1].e : 0;
  // Hãng tính theo độ dài tệp. Bản trả lời có độ dài thì dùng; không thì tới từ cuối; tệp không có lời nào thì đo từ tệp.
  const heard = j.audio_duration_secs || dur || (f ? await blobSecOf(f) : 0);
  const cost = spentOn(r, "stt", model, { sec: heard });
  const speakers = [...new Set(words.map((w) => w.sp).filter(Boolean))];
  const name = f?.name ?? url.replace(/^https?:\/\//, "").slice(0, 80);
  const item = saveItem(u, "stt", name, { lang: j.language_code ?? "", langName: langName(j.language_code ?? ""),
    prob: j.language_probability ?? 0, dur, speakers, words: words.length, preview: j.text.slice(0, 300),
    source: f ? "file" : "url", url: f ? null : url, model: model.id, modelName: model.name, edited: !!edited, cost,
    provider: servedBy(r), ...swapsOf(swaps) },
    f && f.size <= MAX_UP ? { buf: Buffer.from(await f.arrayBuffer()), mime: f.type || "audio/mpeg", ext: (f.name.split(".").pop() || "mp3").toLowerCase().slice(0, 5) } : undefined);
  sideWrite(u, item.id, { text: j.text, words, entities: j.entities ?? [], edited });
  return ok({ item, data: { text: j.text, words, entities: j.entities ?? [], edited }, ...swapsOf(swaps) });
}
async function sfx(u: UserRow, b: Record<string, unknown>) {
  await need("sfx");
  const text = str(b.text, limitOf("sfx", "chars", 450));
  if (!text) throw new SpeechErr("Mô tả âm thanh cần tạo.");
  const sec = b.duration ? num(b.duration, limitOf("sfx", "minSec", 0.5), limitOf("sfx", "maxSec", 30), 5) : null;
  const loop = bool(b.loop), influence = num(b.influence, 0, 1, 0.3);
  const { out: r, used, swaps } = await callTool(u, "sfx", { ...askedOf(b), feat: "sfx" }, (x) => el(
    withQuery("/v1/sound-generation", { output_format: x.format, ...x.query }), {
      ...jsonBody({ text, loop, prompt_influence: influence, model_id: x.model?.id,
        ...(sec ? { duration_seconds: sec } : {}), ...x.extra }), feat: "sfx", odd: x.odd }));
  // Để AI chọn độ dài thì hãng tính một giá cố định cho mỗi lần, không theo giây.
  const cost = sec ? spentOn(r, "sfx", used.model, { sec }) : spent(r, estSfxCredits(null));
  const item = saveItem(u, "sfx", titleOf(text), { text, loop, duration: sec, influence, model: used.model?.id,
    format: used.format, cost, set: setOf(used), ...swapsOf(swaps) }, await audioOf(r, used.format));
  return ok({ item, ...swapsOf(swaps) });
}
async function music(u: UserRow, b: Record<string, unknown>) {
  await need("music");
  const prompt = str(b.prompt, limitOf("music", "chars", 2000));
  if (!prompt) throw new SpeechErr("Mô tả bản nhạc bạn muốn.");
  // Lời bài hát: tự viết theo mô tả (mặc định), không lời, hoặc lời người dùng tự soạn.
  const lyrics = str(b.lyrics, 4000), instrumental = !lyrics && bool(b.instrumental);
  const ms = b.seconds ? Math.round(num(b.seconds, limitOf("music", "minSec", 3), limitOf("music", "maxSec", 300),
    30) * 1000) : 0;
  // ElevenLabs không báo chi phí của Nhạc trong header: đo độ tăng credit của gói quanh lần gọi (spentMeasured).
  const before = await usageNow();
  const { out: r, used, swaps } = await callTool(u, "music", { ...askedOf(b), feat: "music" }, (x) => el(
    withQuery("/v1/music", { output_format: x.format, ...x.query }), {
      ...jsonBody({ prompt, force_instrumental: instrumental, model_id: x.model?.id,
        ...(lyrics ? { lyrics_text: lyrics } : {}), ...(ms ? { music_length_ms: ms } : {}), ...x.extra }),
        feat: "music", timeout: 290_000, odd: x.odd }));
  const a = await audioOf(r, used.format), sec = ms ? ms / 1000 : songSec(a);
  const cost = await spentMeasured(r, before, priceOf("music", used.model, { sec }),
    { tool: "music", cap: MEASURE_CAP.music, sec });
  const item = saveItem(u, "music", titleOf(prompt), { prompt, seconds: ms ? ms / 1000 : null, instrumental,
    lyrics: !!lyrics, model: used.model?.id, format: used.format, cost, set: setOf(used), ...swapsOf(swaps) }, a);
  return ok({ item, ...swapsOf(swaps) });
}
/** Độ dài bản nhạc khi AI tự chọn: WAV đọc từ header, còn lại coi như MP3 128 kbps. */
const songSec = (a: { buf: Buffer; ext: string }) => (a.ext === "wav" ? audioSecOf(a.buf) : mp3Sec(a.buf.length));
const copyOf = (fd: FormData) => { const to = new FormData(); for (const [k, v] of fd) to.append(k, v); return to; };
/** Câu trả lời có thể là âm thanh, hoặc một tệp ZIP khi người dùng xin tách riêng từng phần. */
async function fileOf(r: Response, fmt: string) {
  const a = await audioOf(r, fmt);
  return a.buf.subarray(0, 2).toString("latin1") === "PK" ? { ...a, mime: "application/zip", ext: "zip" } : a;
}
// Nhạc cho video: ElevenLabs xem video rồi sáng tác nhạc nền khớp nhịp, có thể thêm tiếng động theo cảnh.
async function videoMusic(u: UserRow, form: FormData) {
  await need("music");
  const f = await file(form, "file");
  if (!f) throw new SpeechErr("Chọn video cần làm nhạc nền.");
  const fd = new FormData();
  fd.append("videos", f, f.name);
  const desc = str(form.get("prompt"), limitOf("videoMusic", "chars", 4000));
  if (desc) fd.set("description", desc);
  for (const t of str(form.get("tags"), 300).split(",").map((x) => x.trim()).filter(Boolean).slice(0, 10)) fd.append("tags", t);
  fd.set("add_sfx", String(bool(form.get("sfx"))));
  const before = await usageNow();
  const { out: r, used, swaps } = await callTool(u, "videoMusic", { ...askedOf(form), feat: "music" }, (x) => {
    const body = copyOf(fd);
    if (x.model) body.set("model_id", x.model.id);
    setExtra(body, x);
    return el(withQuery("/v1/music/video-to-music", { output_format: x.format, ...x.query }),
      { method: "POST", body, feat: "music", timeout: 290_000, odd: x.odd });
  });
  const a = await fileOf(r, used.format);
  // Giá của Nhạc cho video chưa đo trên bản thật: nhận mọi độ tăng (ước lượng theo giá Nhạc chỉ dùng khi không đo được) và ghi log để biết giá thật.
  const sec = songSec(a);
  const cost = await spentMeasured(r, before, priceOf("videoMusic", used.model, { sec }),
    { tool: "music/video", cap: MEASURE_CAP.video, sec, log: true });
  // Tiêu đề lưu kiểu Việt (tên tệp tải về); giao diện hiện tiêu đề theo ngôn ngữ từ meta.video (ui/speech/client.ts itemTitle).
  const item = saveItem(u, "music", `Nhạc cho ${f.name}`.slice(0, 120), { prompt: desc, video: f.name,
    sfx: bool(form.get("sfx")), model: used.model?.id, format: used.format, cost, set: setOf(used), ...swapsOf(swaps) },
    a);
  return ok({ item, ...swapsOf(swaps) });
}
// Tách stem: tách bài hát thành giọng hát và nhạc (2 stem) hoặc giọng, trống, bass, guitar, piano, khác (6 stem). Kết quả là tệp ZIP.
async function stems(u: UserRow, form: FormData) {
  await need("music");
  const f = await file(form, "file");
  if (!f) throw new SpeechErr("Chọn bài hát hoặc tệp âm thanh cần tách.");
  // Trang cũ chỉ gửi số phần; trang mới gửi thẳng model. Tên model bắt đầu bằng số phần nó tách.
  const ways = catalog().tools.stems?.models ?? [], word = form.get("stems") === "6" ? "six" : "two";
  const want = str(form.get("model"), 60) || ways.find((m) => m.id.startsWith(word))?.id;
  // Ước lượng theo thời lượng bài: dự phòng khi gói chưa kịp tăng, và mốc chặn độ tăng lẫn việc của người khác dùng chung khóa.
  const sec = await blobSecOf(f);
  const before = await usageNow();
  const { out: r, used, swaps } = await callTool(u, "stems", { ...askedOf(form), model: want, feat: "music" }, (x) => {
    const fd = new FormData();
    fd.set("file", f, f.name);
    if (x.model) fd.set("stem_variation_id", x.model.id);
    setExtra(fd, x);
    // Định dạng của từng phần trong tệp ZIP; không chọn thì để hãng quyết như trước.
    return el(withQuery("/v1/music/stem-separation", { output_format: x.format === BASE_FORMAT ? undefined : x.format,
      ...x.query }), { method: "POST", body: fd, feat: "music", timeout: 290_000, odd: x.odd });
  });
  const parts = used.model?.id.startsWith("six") ? 6 : used.model?.id.startsWith("two") ? 2 : 0;
  const cost = await spentMeasured(r, before, priceOf("stems", used.model, { sec }),
    { tool: "music/stems", cap: MEASURE_CAP.stems, sec, log: true });
  const ct = (r.headers.get("content-type") ?? "application/zip").split(";")[0];
  const buf = Buffer.from(await r.arrayBuffer());
  const zip = /zip/.test(ct) || buf.subarray(0, 2).toString() === "PK";
  const item = saveItem(u, "stems", `${parts || ""} stem · ${f.name}`.trim().slice(0, 120),
    { source: f.name, stems: parts || null, model: used.model?.id, format: used.format, cost, ...swapsOf(swaps) },
    { buf, mime: zip ? "application/zip" : ct, ext: zip ? "zip" : "mp3" });
  return ok({ item, ...swapsOf(swaps) });
}
// Hãng không báo credit thì tính theo độ dài bản trả về: bằng bản gửi đi, mà luôn là âm thanh nên đo được cả khi gửi video.
const voiceCost = (r: Response, out: Buffer) => {
  return spent(r, estMinCredits(audioSecOf(out), VOICE_CREDIT_PER_MIN));
};
async function isolate(u: UserRow, form: FormData) {
  await need("isolate");
  const f = await file(form, "file");
  if (!f) throw new SpeechErr("Chọn tệp âm thanh hoặc video cần lọc.");
  const { out: r, swaps } = await callTool(u, "isolate", { ...askedOf(form), feat: "isolate" }, (x) => {
    const fd = new FormData();
    fd.set("audio", f, f.name);
    setExtra(fd, x);
    return el(withQuery("/v1/audio-isolation", x.query), { method: "POST", body: fd, feat: "isolate", timeout: 290_000,
      odd: x.odd });
  });
  const a = await audioOf(r);
  const cost = voiceCost(r, a.buf);
  const item = saveItem(u, "isolate", f.name, { source: f.name, size: f.size, cost, ...swapsOf(swaps) }, a);
  return ok({ item, ...swapsOf(swaps) });
}
async function changer(u: UserRow, form: FormData) {
  await need("changer");
  const f = await file(form, "file");
  const want = str(form.get("voice"), 40);
  if (!f) throw new SpeechErr("Chọn hoặc ghi âm đoạn giọng cần đổi.");
  if (!want) throw new SpeechErr("Chọn giọng muốn đổi sang.");
  const settings = { stability: num(form.get("stability"), 0, 1, 0.5), similarity_boost: num(form.get("similarity"), 0,
    1, 0.75), style: num(form.get("style"), 0, 1, 0), use_speaker_boost: bool(form.get("boost"), true) };
  const denoise = bool(form.get("denoise"));
  const { out: r, used, swaps } = await callTool(u, "changer", { ...askedOf(form), feat: "changer", voices: [want],
    hint: { name: str(form.get("voiceName"), 80) } }, (x) => {
    if (!x.model) throw new SpeechErr("ElevenLabs chưa có model đổi giọng nào dùng được với gói này.", 403, "plan");
    const fd = new FormData();
    fd.set("audio", f, f.name); fd.set("model_id", x.model.id);
    fd.set("voice_settings", JSON.stringify(settings));
    fd.set("remove_background_noise", String(denoise));
    setExtra(fd, x);
    return el(withQuery(`/v1/voice-changer/${encodeURIComponent(x.voice(want))}`,
      { output_format: x.format, ...x.query }), { method: "POST", body: fd, feat: "changer", timeout: 290_000,
      odd: x.odd });
  });
  const a = await audioOf(r, used.format), cost = spentOn(r, "changer", used.model, { sec: audioSecOf(a.buf) });
  const to = swaps.find((s) => s.kind === "voice");
  const item = saveItem(u, "changer", f.name, { source: f.name, voice: used.voice(want),
    voiceName: to?.to ?? str(form.get("voiceName"), 80), model: used.model?.id, format: used.format, cost,
    set: setOf(used, { settings: { stability: settings.stability, similarity: settings.similarity_boost,
      style: settings.style, boost: settings.use_speaker_boost, denoise } }), ...swapsOf(swaps) }, a);
  return ok({ item, ...swapsOf(swaps) });
}
async function align(u: UserRow, form: FormData) {
  await need("align");
  const f = await file(form, "file");
  const text = str(form.get("text"), 100_000);
  if (!f || !text) throw new SpeechErr("Cần cả tệp âm thanh và văn bản để căn.");
  const fd = new FormData(); fd.set("file", f, f.name); fd.set("text", text);
  const r = await el("/v1/forced-alignment", { method: "POST", body: fd, feat: "align", timeout: 290_000 });
  const j = await r.json() as { words: { text: string; start: number; end: number }[]; loss?: number };
  const est = estMinCredits(j.words.at(-1)?.end ?? 0, STT_CREDIT_PER_MIN);
  const cost = spent(r, est);
  const item = saveItem(u, "align", f.name, { words: j.words.length, cost, loss: j.loss ?? null, preview: text.slice(0, 200) });
  const words = j.words.map((w) => ({ t: w.text, s: w.start, e: w.end }));
  sideWrite(u, item.id, { words, text });
  return ok({ item, data: { words, text } });
}

// ---- giọng ----
type Preview = { audio_base_64: string; generated_voice_id: string; media_type?: string; duration_secs?: number };
const previews = (j: { previews: Preview[]; text: string }) => ({ text: j.text, previews: j.previews.map((x) => ({ id: x.generated_voice_id, audio: `data:${x.media_type || "audio/mpeg"};base64,${x.audio_base_64}`, dur: x.duration_secs ?? 0 })) });
/** Các bản nghe thử của giọng thiết kế: hãng tính theo số ký tự của câu đọc thử, một lần cho cả loạt. */
async function heardPreviews(r: Response, tool: "design" | "remix", used: Picked, swaps: Swap[]) {
  const j = await r.json() as { previews: Preview[]; text: string };
  spentOn(r, tool, used.model, { chars: j.text?.length ?? 0 });
  return ok({ ...previews(j), ...swapsOf(swaps) });
}
/** Mức bám lời tả trong khoảng model nhận: có model hẹp hơn khoảng chung và từ chối cả lời gọi khi vượt. */
const guideOf = (tool: "design" | "remix", v: unknown, model?: string) => {
  const at = (n: string, d: number) => limitOf(tool, `${n}@${model}`, limitOf(tool, n, d));
  return num(v, at("minGuide", 0), at("maxGuide", 100), 5);
};
async function design(u: UserRow, b: Record<string, unknown>) {
  await need("design");
  const desc = str(b.desc, limitOf("design", "chars", 1000)), least = limitOf("design", "minChars", 20);
  if (desc.length < least) throw new SpeechErr(`Mô tả giọng cần ít nhất ${least} ký tự.`);
  const text = str(b.text, 1000);
  if (text && (text.length < 100)) throw new SpeechErr("Câu nghe thử cần 100–1000 ký tự, hoặc bật “Tự viết câu nghe thử”.");
  const { out: r, used, swaps } = await callTool(u, "design", { ...askedOf(b), feat: "design" }, (x) => el(
    withQuery("/v1/text-to-voice/design", { output_format: BASE_FORMAT, ...x.query }), {
      ...jsonBody({ voice_description: desc, model_id: x.model?.id, ...(text ? { text } : { auto_generate_text: true }),
        guidance_scale: guideOf("design", b.guidance, x.model?.id), should_enhance: bool(b.enhance), ...x.extra }),
      feat: "design", timeout: 180_000, odd: x.odd }));
  return heardPreviews(r, "design", used, swaps);
}
async function remix(u: UserRow, b: Record<string, unknown>) {
  await need("remix");
  const voice = str(b.voice, 40), desc = str(b.desc, limitOf("remix", "chars", 1000));
  if (!voice || desc.length < limitOf("remix", "minChars", 5)) throw new SpeechErr("Chọn giọng gốc và mô tả cách đổi.");
  const text = str(b.text, 1000);
  // Không đổi sang giọng khác ở đây: phối từ một giọng người dùng không chọn thì ra giọng họ không muốn.
  const { out: r, used, swaps } = await callTool(u, "remix", { ...askedOf(b), feat: "remix" }, (x) => el(
    withQuery(`/v1/text-to-voice/${encodeURIComponent(voice)}/remix`, { output_format: BASE_FORMAT, ...x.query }), {
      ...jsonBody({ voice_description: desc, ...(b.model && x.model ? { model_id: x.model.id } : {}),
        ...(text.length >= 100 ? { text } : { auto_generate_text: true }), guidance_scale: guideOf("remix", b.guidance,
          x.model?.id), prompt_strength: num(b.strength, 0, 1, 0.5), ...x.extra }),
      feat: "remix", timeout: 180_000, odd: x.odd }));
  return heardPreviews(r, "remix", used, swaps);
}
async function saveDesigned(b: Record<string, unknown>) {
  const id = str(b.id, 80), name = str(b.name, 60) || "Giọng mới", desc = str(b.desc, 1000) || name;
  if (!id) throw new SpeechErr("Chọn bản nghe thử muốn lưu.");
  const v = await elJson<VoiceRaw>("/v1/text-to-voice", {
    ...jsonBody({ voice_name: name, voice_description: desc.length >= 20 ? desc : `${desc} (Synchro)`.padEnd(20, "."),
    generated_voice_id: id }), feat: "design" });
  forgetVoices();
  claimVoice(v.voice_id);
  return ok({ voice: voiceOut(v) });
}
async function ivc(form: FormData) {
  await need("ivc");
  const name = str(form.get("name"), 60);
  if (!name) throw new SpeechErr("Đặt tên cho giọng.");
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 25);
  if (!files.length) throw new SpeechErr("Thêm ít nhất một đoạn âm thanh mẫu.");
  for (const f of files) if (f.size > 10 * MB) throw new SpeechErr(`Mẫu "${f.name}" lớn hơn 10 MB (ElevenLabs chỉ nhận mẫu giọng tới cỡ này).`);
  const fd = new FormData();
  fd.set("name", name);
  for (const f of files) fd.append("files", f, f.name);
  fd.set("remove_background_noise", String(bool(form.get("denoise"))));
  const desc = str(form.get("desc"), 500);
  if (desc) fd.set("description", desc);
  const j = await elJson<{ voice_id: string; requires_verification: boolean }>("/v1/voices/add", { method: "POST", body: fd, feat: "ivc", timeout: 180_000 });
  forgetVoices();
  claimVoice(j.voice_id);
  return ok({ voiceId: j.voice_id, verify: j.requires_verification });
}
async function pvc(b: Record<string, unknown> | FormData, action: string) {
  await need("pvc");
  if (action === "create") {
    const o = b as Record<string, unknown>;
    const j = await elJson<{ voice_id: string }>("/v1/voices/pvc", { ...jsonBody({ name: str(o.name, 60) || "Giọng chuyên sâu", language: str(o.lang, 8) || "vi", description: str(o.desc, 500) || null }), feat: "pvc" });
    forgetVoices();
    claimVoice(j.voice_id);
    return ok({ voiceId: j.voice_id });
  }
  const form = b as FormData, voice = encodeURIComponent(str(form.get("voice"), 40));
  if (action === "samples") {
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 25);
    if (!files.length) throw new SpeechErr("Thêm tệp âm thanh mẫu.");
    const fd = new FormData();
    for (const f of files) fd.append("files", f, f.name);
    fd.set("remove_background_noise", String(bool(form.get("denoise"))));
    const j = await elJson<{ sample_id: string; duration_secs?: number }[]>(`/v1/voices/pvc/${voice}/samples`, { method: "POST", body: fd, feat: "pvc", timeout: 290_000 });
    return ok({ samples: j.map((s) => ({ id: s.sample_id, dur: s.duration_secs ?? 0 })) });
  }
  if (action === "verify") {
    const f = await file(form, "recording", 20 * MB);
    if (!f) throw new SpeechErr("Ghi âm câu xác minh trước.");
    const fd = new FormData(); fd.set("recording", f, f.name);
    const j = await elJson<{ status: string }>(`/v1/voices/pvc/${voice}/captcha`, { method: "POST", body: fd, feat: "pvc" });
    return ok({ status: j.status });
  }
  if (action === "train") {
    const j = await elJson<{ status: string }>(`/v1/voices/pvc/${voice}/train`, { ...jsonBody({}), feat: "pvc" });
    return ok({ status: j.status });
  }
  throw new SpeechErr("Không có thao tác này.", 404);
}
async function addLibrary(u: UserRow, b: Record<string, unknown>) {
  await need("tts");
  const owner = str(b.owner, 80), id = str(b.id, 40), name = str(b.name, 60) || "Giọng thư viện";
  if (!owner || !id) throw new SpeechErr("Thiếu thông tin giọng.");
  const before = await voices({ fresh: true });
  const j = await elJson<{ voice_id: string }>(`/v1/voices/add/${encodeURIComponent(owner)}/${encodeURIComponent(id)}`, { ...jsonBody({ new_name: name }), feat: "tts" });
  forgetVoices();
  // Quản trị viên thêm là thêm cho mọi người như trước; thành viên thêm thì là giọng của họ: họ xóa được, tính vào số
  // giọng riêng và người khác không thấy. Giọng đã có sẵn (cùng một mã): không giành của ai. Của người khác thì mở cho
  // cả hai, vốn đang mở cho mọi người thì giữ nguyên.
  const got = j.voice_id, had = before.some((v) => v.id === got), holder = had ? voiceOwner(got) : null;
  const other = holder !== null && ![u.id, VOICE_ORPHAN, VOICE_PURGE].includes(holder);
  if (isAdmin(u) || other) setVoiceOwner(got, VOICE_SHARED);
  else if (!had || holder !== null) claimVoice(got);
  return ok({ voiceId: j.voice_id });
}

// ---- lồng tiếng và Studio (chạy lâu ở ElevenLabs: tạo xong thì hỏi lại trạng thái) ----
async function dub(u: UserRow, form: FormData) {
  const p = await need("dub");
  const f = await file(form, "file");
  const url = str(form.get("url"), 2000);
  const target = str(form.get("target"), 10);
  if (!f && !url) throw new SpeechErr("Chọn video / âm thanh hoặc dán liên kết.");
  if (!target) throw new SpeechErr("Chọn ngôn ngữ muốn lồng tiếng sang.");
  const fd = new FormData();
  if (f) fd.set("file", f, f.name); else fd.set("source_url", url);
  fd.set("target_lang", target);
  fd.set("source_lang", str(form.get("source"), 10) || "auto");
  const ns = Number(form.get("speakers"));
  fd.set("num_speakers", String(ns >= 1 && ns <= limitOf("dub", "speakers", 32) ? Math.floor(ns) : 0));
  // Gói chưa có lồng tiếng không watermark thì luôn gắn watermark (ElevenLabs bắt buộc).
  const marked = !p.features.dubClean || bool(form.get("watermark"), true);
  fd.set("watermark", String(marked));
  fd.set("drop_background_audio", String(!bool(form.get("keepBackground"), true)));
  // Tùy chọn nâng cao: độ phân giải cao nhất, dùng giọng thư viện thay vì nhân bản giọng gốc, cắt đoạn (giây).
  if (bool(form.get("hd"))) fd.set("highest_resolution", "true");
  if (bool(form.get("noClone"))) fd.set("disable_voice_cloning", "true");
  const st = num(form.get("start"), 0, 86400, 0), en = num(form.get("end"), 0, 86400, 0);
  if (st > 0) fd.set("start_time", String(Math.floor(st)));
  if (en > st) fd.set("end_time", String(Math.floor(en)));
  const name = f?.name ?? url.replace(/^https?:\/\//, "").slice(0, 80);
  fd.set("name", name.slice(0, 100));
  const { out: j, swaps } = await callTool(u, "dub", { ...askedOf(form), feat: "dub" }, (x) => {
    const body = copyOf(fd);
    setExtra(body, x);
    return elJson<{ dubbing_id: string; expected_duration_sec?: number }>(withQuery("/v1/dubbing", x.query),
      { method: "POST", body, feat: "dub", timeout: 290_000, odd: x.odd });
  });
  // Trừ ngay theo độ dài hãng dự tính (hoặc đoạn người dùng cắt); lồng xong thì tính lại theo độ dài thật.
  const perMin = marked ? DUB_CREDIT_PER_MIN.marked : DUB_CREDIT_PER_MIN.clean;
  const cost = estMinCredits(j.expected_duration_sec || (en > st ? en - st : 0), perMin) || PROJECT_HOLD;
  addSpend(u.id, cost);
  const item = saveItem(u, "dub", name, { cost, perMin, dubbingId: j.dubbing_id, target, targetName: langName(target),
    status: "dubbing", expected: j.expected_duration_sec ?? null,
    ...(j.expected_duration_sec ? { expectedSec: j.expected_duration_sec } : {}), ...swapsOf(swaps),
    video: !!f?.type.startsWith("video") || /youtu|tiktok|vimeo|\.mp4/i.test(url) });
  return ok({ item, ...swapsOf(swaps) });
}
/** Việc chạy lâu đã xong (hoặc hỏng): sửa khoản đã trừ lúc gửi theo chi phí thật, đúng một lần cho mỗi mục. Mục có từ
 *  trước khi ghi khoản trừ thì để nguyên. Đọc lại mục ngay trước khi sửa vì hai lần hỏi trạng thái có thể chạy chồng. */
function settle(u: UserRow, id: string, real: number | null): Record<string, unknown> {
  const it = getItem(u, id), m = it?.meta;
  if (!it || !m || typeof m.cost !== "number" || m.settled) return {};
  const cost = real ?? m.cost;
  adjustSpend(u.id, cost - m.cost, spendDay(it.createdAt));
  updateItem(u, id, { meta: { settled: true, cost } });
  return { settled: true, cost };
}
/** Hỏi trạng thái một việc lâu. ElevenLabs không còn việc đó (đã xóa ở trang của họ, đổi sang tài khoản khác) thì mục
 *  được ghi là hỏng: để nguyên thì nó mãi "đang chạy", và trang hỏi lại không ngừng. */
async function askJob<T>(u: UserRow, id: string, path: string, feat: Feat): Promise<{ job: T } | { item: Item | null }> {
  try { return { job: await elJson<T>(path, { feat }) }; } catch (e) {
    if (!(e instanceof SpeechErr) || e.code !== "missing") throw e;
    console.warn("[speech] việc không còn ở ElevenLabs:", id, path);
    settle(u, id, 0);
    return { item: updateItem(u, id, { meta: { status: "failed", error: "ElevenLabs không còn giữ việc này." } }) };
  }
}
async function dubStatus(u: UserRow, id: string) {
  const it = getItem(u, id);
  if (!it || it.kind !== "dub") throw new SpeechErr("Không tìm thấy dự án lồng tiếng.", 404);
  const m = it.meta as { dubbingId: string; target: string; status: string };
  if (m.status === "dubbed" && it.url) return Response.json({ item: it });
  const got = await askJob<{ status: string; error?: string | null; media_metadata?: { duration?: number } | null }>(
    u, id, `/v1/dubbing/${encodeURIComponent(m.dubbingId)}`, "dub");
  if ("item" in got) return Response.json(got);
  const j = got.job;
  if (j.status === "dubbed") {
    const r = await el(`/v1/dubbing/${encodeURIComponent(m.dubbingId)}/audio/${encodeURIComponent(m.target)}`, { feat: "dub", timeout: 290_000 });
    const a = await audioOf(r);
    const sec = j.media_metadata?.duration ?? 0, perMin = Number(it.meta.perMin) || 0;
    settle(u, id, sec > 0 && perMin ? estMinCredits(sec, perMin) : null);
    return ok({ item: updateItem(u, id, { meta: { status: "dubbed", duration: sec || null }, file: a }) });
  }
  if (j.status === "failed") settle(u, id, 0);
  return Response.json({ item: updateItem(u, id, { meta: { status: j.status === "failed" ? "failed" : "dubbing", error: j.error ?? null } }) });
}
async function podcast(u: UserRow, b: Record<string, unknown>) {
  await need("podcast");
  const src = b.source as { type?: string; text?: string; url?: string } | undefined;
  const source = src?.type === "url" ? { type: "url", url: str(src.url, 2000) } : { type: "text", text: str(src?.text, 100_000) };
  if (!("url" in source ? source.url : source.text)) throw new SpeechErr("Thêm nội dung nguồn cho podcast.");
  const host = str(b.host, 40), guest = str(b.guest, 40);
  if (!host || (b.mode !== "bulletin" && !guest)) throw new SpeechErr("Chọn giọng người dẫn" + (b.mode !== "bulletin" ? " và khách mời." : "."));
  const bulletin = b.mode === "bulletin", lang = str(b.lang, 8), focus = str(b.focus, 1000);
  const { out: j, used, swaps } = await callTool(u, "podcast", { ...askedOf(b), feat: "podcast",
    voices: bulletin ? [host] : [host, guest], hint: { lang } }, (x) => {
    const mode = bulletin ? { type: "bulletin", bulletin: { host_voice_id: x.voice(host) } }
      : { type: "conversation", conversation: { host_voice_id: x.voice(host), guest_voice_id: x.voice(guest) } };
    return elJson<{ project: { project_id: string; name?: string } }>(withQuery("/v1/studio/podcasts", x.query), {
      ...jsonBody({ model_id: x.model?.id, mode, source, duration_scale: ["short", "long"].includes(String(b.length))
        ? b.length : "default", ...(lang ? { language: lang } : {}), ...(focus ? { instructions_prompt: focus } : {}),
        ...x.extra }),
      feat: "podcast", timeout: 120_000, odd: x.odd,
    });
  });
  const item = saveItem(u, "podcast", j.project.name || titleOf("url" in source ? String(source.url)
    : String(source.text)), { projectId: j.project.project_id, status: "converting", model: used.model?.id,
    voice: used.voice(host), cost: PROJECT_HOLD, ...swapsOf(swaps) });
  addSpend(u.id, PROJECT_HOLD);
  return ok({ item, ...swapsOf(swaps) });
}
async function book(u: UserRow, form: FormData) {
  await need("book");
  const f = await file(form, "file");
  const voice = str(form.get("voice"), 40);
  if (!f) throw new SpeechErr("Chọn tệp sách (EPUB, PDF, DOCX, TXT, HTML).");
  if (!voice) throw new SpeechErr("Chọn giọng người đọc.");
  const quality = str(form.get("quality"), 20);
  const { out: j, used, swaps } = await callTool(u, "book", { ...askedOf(form), feat: "book", voices: [voice],
    hint: { name: str(form.get("voiceName"), 80) } }, (x) => {
    const fd = new FormData();
    fd.set("name", f.name.replace(/\.[^.]+$/, "").slice(0, 100));
    if (x.model) fd.set("default_model_id", x.model.id);
    fd.set("default_title_voice_id", x.voice(voice)); fd.set("default_paragraph_voice_id", x.voice(voice));
    fd.set("from_document", f, f.name);
    fd.set("auto_convert", "true");
    fd.set("quality_preset", ["standard", "high", "ultra", "ultra_lossless"].includes(quality) ? quality : "high");
    setExtra(fd, x);
    return elJson<{ project: { project_id: string; name?: string } }>(withQuery("/v1/studio/projects", x.query),
      { method: "POST", body: fd, feat: "book", timeout: 290_000, odd: x.odd });
  });
  const item = saveItem(u, "book", j.project.name || f.name, { projectId: j.project.project_id, status: "converting",
    voice: used.voice(voice), model: used.model?.id, cost: PROJECT_HOLD, ...swapsOf(swaps) });
  addSpend(u.id, PROJECT_HOLD);
  return ok({ item, ...swapsOf(swaps) });
}
async function projectStatus(u: UserRow, id: string) {
  const it = getItem(u, id);
  if (!it || !["podcast", "book"].includes(it.kind)) throw new SpeechErr("Không tìm thấy dự án.", 404);
  const m = it.meta as { projectId: string; status: string };
  if (m.status === "done" && it.url) return Response.json({ item: it });
  const feat: Feat = it.kind === "book" ? "book" : "podcast";
  const pid = encodeURIComponent(m.projectId);
  const got = await askJob<{ state?: string; can_be_downloaded?: boolean; chapters?: { name: string; state?: string;
    statistics?: { characters_converted?: number } | null }[] }>(u, id, `/v1/studio/projects/${pid}`, feat);
  if ("item" in got) return Response.json(got);
  const j = got.job;
  const snaps = await elJson<{ snapshots: { project_snapshot_id: string }[] }>(`/v1/studio/projects/${pid}/snapshots`, { feat }).catch(() => ({ snapshots: [] }));
  const chapters = (j.chapters ?? []).map((c) => ({ name: c.name, state: c.state ?? "" }));
  if (snaps.snapshots.length && j.state !== "converting") {
    const r = await el(`/v1/studio/projects/${pid}/snapshots/${encodeURIComponent(snaps.snapshots[0].project_snapshot_id)}/stream`, { ...jsonBody({ convert_to_mpeg: true }), feat, timeout: 290_000 });
    const file = await audioOf(r);
    // Hãng báo số ký tự đã đọc của từng chương: tính theo đó. Không báo thì giữ khoản đã trừ.
    const read = (j.chapters ?? []).reduce((n, c) => n + (c.statistics?.characters_converted ?? 0), 0);
    settle(u, id, read ? priceOf("book", { id: String(it.meta.model ?? "") }, { chars: read }) : null);
    return ok({ item: updateItem(u, id, { meta: { status: "done", chapters }, file }) });
  }
  if (j.state === "failed") settle(u, id, 0);
  return Response.json({ item: updateItem(u, id, { meta: { status: j.state === "failed" ? "failed" : "converting", chapters } }) });
}

// ---- từ điển phát âm ----
// Quy tắc: thay một từ bằng cách đọc khác (alias, ví dụ "AI" → "ây ai") hoặc phiên âm IPA / CMU (phoneme, chỉ một số model hỗ trợ).
type Rule = { string_to_replace: string; type: "alias" | "phoneme"; alias?: string; phoneme?: string; alphabet?: string; case_sensitive?: boolean; word_boundaries?: boolean };
const ruleOut = (r: Rule) => ({ word: r.string_to_replace, type: r.type, say: (r.type === "alias" ? r.alias : r.phoneme) ?? "", alphabet: r.alphabet ?? "", cs: r.case_sensitive ?? false });
function rulesIn(v: unknown): Rule[] {
  const out: Rule[] = [];
  for (const x of (Array.isArray(v) ? v : []).slice(0, 1000) as { word?: unknown; type?: unknown; say?: unknown; alphabet?: unknown; cs?: unknown }[]) {
    const word = str(x.word, 100), say = str(x.say, 200);
    if (!word || !say) continue;
    if (x.type === "phoneme") out.push({ string_to_replace: word, type: "phoneme", phoneme: say, alphabet: x.alphabet === "cmu-arpabet" ? "cmu-arpabet" : "ipa", case_sensitive: bool(x.cs, false) });
    else out.push({ string_to_replace: word, type: "alias", alias: say, case_sensitive: bool(x.cs, false) });
  }
  return out;
}
type DictRes = { id: string; name?: string; version_id: string; version_rules_num: number };
/** Từ điển của người khác trả lời y như không có, để không lộ là nó tồn tại. */
function gateDict(u: UserRow, id: string) {
  if (!dictOpenTo(id, u)) throw new SpeechErr("Không tìm thấy từ điển này. Có thể nó đã được lưu trữ.", 404, "missing");
}
async function dictCreate(u: UserRow, b: Record<string, unknown>) {
  await need("dict");
  const name = str(b.name, 100), rules = rulesIn(b.rules);
  if (!name) throw new SpeechErr("Đặt tên cho từ điển.");
  if (!rules.length) throw new SpeechErr("Thêm ít nhất một quy tắc: từ cần đọc và cách đọc.");
  const j = await elJson<DictRes>("/v1/pronunciation-dictionaries/add-from-rules", { ...jsonBody({ name, description: str(b.desc, 500) || null, rules }), feat: "dict" });
  claimDict(j.id, u.id);
  return Response.json({ dict: { id: j.id, name, desc: str(b.desc, 500), version: j.version_id, count: j.version_rules_num, rules: rules.map(ruleOut) } });
}
async function dictRules(u: UserRow, b: Record<string, unknown>) {
  await need("dict");
  const id = str(b.id, 60), rules = rulesIn(b.rules);
  if (!id) throw new SpeechErr("Thiếu từ điển.");
  gateDict(u, id);
  const j = await elJson<DictRes>(`/v1/pronunciation-dictionaries/${encodeURIComponent(id)}/set-rules`, { ...jsonBody({ rules }), feat: "dict" });
  return Response.json({ dict: { id, version: j.version_id, count: j.version_rules_num, rules: rules.map(ruleOut) } });
}
async function dictArchive(u: UserRow, b: Record<string, unknown>) {
  await need("dict");
  const id = str(b.id, 60);
  if (!id) throw new SpeechErr("Thiếu từ điển.");
  gateDict(u, id);
  await archiveDict(id);
  return Response.json({ ok: true });
}

// ---- Audio Native: trình phát nhúng vào trang web, tự đọc bài viết cho người xem ----
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
async function native(u: UserRow, b: Record<string, unknown>) {
  await need("native");
  const title = str(b.title, 200), text = str(b.text, 200_000);
  if (!text) throw new SpeechErr("Dán nội dung bài viết cần đọc.");
  // Định dạng HTML ElevenLabs yêu cầu: <html><body><div> các đoạn <p> </div></body></html>.
  const html = `<html><body><div>${text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}</div></body></html>`;
  const voice = str(b.voice, 40), fd = new FormData();
  fd.set("name", (title || titleOf(text)).slice(0, 100));
  if (title) fd.set("title", title);
  const author = str(b.author, 100);
  if (author) fd.set("author", author);
  for (const [k, f] of [["text_color", "textColor"], ["background_color", "bgColor"]] as const) { const c = str(b[f], 9); if (/^#[0-9a-f]{3,8}$/i.test(c)) fd.set(k, c); }
  fd.set("auto_convert", "true");
  fd.set("file", new Blob([html], { type: "text/html" }), "article.html");
  const { out: j, used, swaps } = await callTool(u, "native", { ...askedOf(b), feat: "native",
    voices: voice ? [voice] : [], hint: { text, name: str(b.voiceName, 80) } }, (x) => {
    const body = copyOf(fd);
    if (voice) body.set("voice_id", x.voice(voice));
    if (b.model && x.model) body.set("model_id", x.model.id);
    setExtra(body, x);
    return elJson<{ project_id: string; converting: boolean;
      html_snippet: string }>(withQuery("/v1/audio-native", x.query), { method: "POST", body, feat: "native",
      timeout: 120_000, odd: x.odd });
  });
  const cost = priceOf("native", used.model, { chars: text.length });
  addSpend(u.id, cost);
  const item = saveItem(u, "native", title || titleOf(text), { cost, projectId: j.project_id, snippet: j.html_snippet,
    status: j.converting ? "converting" : "ready", voice: used.voice(voice),
    voiceName: swaps.find((s) => s.kind === "voice")?.to ?? str(b.voiceName, 80), chars: text.length,
    preview: text.slice(0, 300), ...swapsOf(swaps) });
  return ok({ item, ...swapsOf(swaps) });
}
async function nativeStatus(u: UserRow, id: string) {
  const it = getItem(u, id);
  if (!it || it.kind !== "native") throw new SpeechErr("Không tìm thấy trình phát Audio Native.", 404);
  const m = it.meta as { projectId: string; status: string };
  if (m.status === "ready") return Response.json({ item: it });
  const got = await askJob<{ enabled: boolean; settings?: { status?: string; audio_url?: string | null } | null }>(
    u, id, `/v1/audio-native/${encodeURIComponent(m.projectId)}/settings`, "native");
  if ("item" in got) return Response.json(got);
  const j = got.job;
  const st = String(j.settings?.status ?? "").toLowerCase();
  const ready = !!j.settings?.audio_url || /ready|done|complete|converted/.test(st);
  return Response.json({ item: updateItem(u, id, { meta: { status: /fail|error/.test(st) ? "failed" : ready ? "ready" : "converting", audioUrl: j.settings?.audio_url ?? null } }) });
}

// ---- đoạn văn đọc khi ghi âm mẫu nhân bản giọng ----
// Như ElevenLabs: mỗi lần ghi âm, người dùng đọc to một đoạn văn mới (đủ thanh điệu, âm, nhịp, cảm xúc nhẹ) để mẫu giọng phong phú.
// AI viết đoạn mới theo chủ đề ngẫu nhiên; chưa có model hoặc lỗi thì lấy đoạn có sẵn.
const SCRIPT_TOPICS = ["một buổi sáng ở chợ quê", "chuyến du lịch biển đáng nhớ", "cách nấu một món ăn gia đình", "kỷ niệm ngày đầu đi học", "một cuốn sách yêu thích", "dự báo thời tiết cuối tuần",
  "giới thiệu một sản phẩm công nghệ", "lời chúc mừng sinh nhật bạn thân", "câu chuyện về chú chó nhỏ", "hướng dẫn trồng cây trong chậu", "một trận bóng đá kịch tính", "lời chào khách đến thăm thành phố"];
const SCRIPT_BANK: Record<"vi" | "en", string[]> = {
  vi: [
    "Sáng nay trời trong xanh, gió nhẹ thổi qua hàng cây trước nhà. Tôi pha một tách cà phê, mở cửa sổ và nghe tiếng chim ríu rít. Bạn có bao giờ để ý rằng những buổi sáng yên tĩnh như thế này giúp mình suy nghĩ rõ ràng hơn không? Hôm nay tôi có ba việc cần làm: gọi điện cho mẹ, đi chợ mua rau, và viết xong bản kế hoạch còn dang dở. Nghe thì đơn giản, nhưng nếu không sắp xếp thời gian hợp lý, mọi thứ sẽ rối tung lên ngay. Thôi, bắt đầu thôi nào!",
    "Chào mừng các bạn đến với chương trình hôm nay! Chúng ta sẽ cùng khám phá một vùng đất tuyệt đẹp ở miền Trung, nơi có biển xanh, cát trắng và những món ăn khiến ai cũng phải nhớ mãi. Buổi sáng, bạn có thể dạo bộ dọc bờ biển, ngắm thuyền đánh cá trở về. Buổi trưa, hãy thử một tô mì Quảng nóng hổi. Và khi hoàng hôn buông xuống, đừng quên ngồi lại bên những người bạn, kể cho nhau nghe một câu chuyện thật vui. Còn chần chừ gì nữa, lên đường thôi!",
    "Ông tôi thường kể rằng, ngày xưa làng mình chỉ có một con đường đất nhỏ chạy ven sông. Mỗi mùa nước lên, cả làng lại cùng nhau đắp đê, người khiêng đất, người nấu cơm, tiếng cười nói vang cả một vùng. Có năm nước lớn quá, đến tận nửa đêm mọi người vẫn chưa nghỉ. Thế mà sáng hôm sau, ai nấy vẫn tươi cười chào nhau. Mỗi lần nghe kể, tôi lại tự hỏi: điều gì đã giúp họ vững vàng đến vậy? Có lẽ chính là tình làng nghĩa xóm.",
    "Xin chào, tôi là trợ lý ảo của cửa hàng. Hôm nay chúng tôi có chương trình ưu đãi đặc biệt: giảm hai mươi phần trăm cho tất cả sản phẩm trong tuần lễ vàng, từ thứ hai đến chủ nhật. Nếu bạn đặt hàng trước mười giờ sáng, đơn hàng sẽ được giao ngay trong ngày. Bạn cần tư vấn thêm về kích cỡ, màu sắc hay cách thanh toán? Đừng ngại, hãy nhắn cho chúng tôi bất cứ lúc nào. Cảm ơn bạn đã tin tưởng và đồng hành cùng chúng tôi!",
  ],
  en: [
    "This morning the sky was clear and a light breeze moved through the trees outside my window. I made a cup of coffee, opened the curtains and listened to the birds. Have you ever noticed how quiet mornings help you think more clearly? Today I have three things to do: call my mother, pick up some groceries, and finally finish the plan I started last week. It sounds simple, but without a little planning, everything quickly falls apart. Well, let's get started!",
    "Welcome to today's show! We're exploring a beautiful stretch of coastline, with turquoise water, white sand and food you'll remember for years. In the morning, take a slow walk along the beach and watch the fishing boats come home. At lunch, try a steaming bowl of noodles from a small family stall. And when the sun goes down, sit with friends and share a story or two. So what are you waiting for? Pack your bags and let's go!",
    "My grandfather used to say that our village once had just one narrow dirt road along the river. Every flood season, everyone worked together to build up the banks: some carried soil, others cooked rice, and the laughter could be heard for miles. One year the water rose so high that nobody rested until midnight. Yet the next morning, they all greeted each other with a smile. Whenever I hear that story, I wonder: what made them so strong? Maybe it was simply each other.",
  ],
};
async function script(u: UserRow, b: Record<string, unknown>) {
  const lang = str(b.lang, 8) === "en" ? "en" : "vi";
  const avoid = str(b.avoid, 3000);
  const bank = () => { const list = SCRIPT_BANK[lang].filter((t) => t !== avoid); return list[Math.floor(Math.random() * list.length)]; };
  let ai = true;
  try { limit("script:" + u.id, 60, 60 * 60_000); } catch { ai = false; }
  if (ai) {
    const topic = SCRIPT_TOPICS[Math.floor(Math.random() * SCRIPT_TOPICS.length)];
    const system = lang === "en"
      ? "Write one natural English paragraph of 110 to 150 words for someone to read aloud while recording a voice sample. Use varied sentence lengths, one question, one exclamation, a number, and everyday words with a wide range of sounds. Output only the paragraph: no title, no quotes, no markdown, no brackets."
      : "Viết một đoạn văn tiếng Việt tự nhiên dài 110 đến 150 từ để người dùng đọc to khi ghi âm mẫu giọng. Câu dài ngắn xen kẽ, có một câu hỏi, một câu cảm thán, một con số viết bằng chữ, dùng từ ngữ đời thường có đủ các thanh điệu và vần. Chỉ trả về đoạn văn: không tiêu đề, không dấu ngoặc kép bao quanh, không markdown, không ngoặc vuông.";
    try {
      const { text } = await quickCall(u, system, lang === "en" ? `Topic: ${topic}` : `Chủ đề: ${topic}`, { maxTokens: 600, job: "speech-script" });
      // Chỉ nhận một đoạn văn thuần: có định dạng Markdown, danh sách hay nhiều đoạn thì dùng đoạn có sẵn.
      if (/\*\*|^#|\n\s*(?:\d+[.)]|[-*•])\s|\n\s*\n/m.test(text.trim())) throw new Error("not a paragraph");
      const t = text.replace(/^[\s"“”'#*]+|[\s"“”'*]+$/g, "").replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
      if (t.length >= 160 && t.length <= 1600) return Response.json({ text: t, source: "ai" });
    } catch {}
  }
  return Response.json({ text: bank(), source: "bank" });
}

// ---- trò chuyện giọng nói ----
async function agentSession(u: UserRow, b: Record<string, unknown>) {
  const p = await need("agent");
  try { limit("voice:" + u.id, 30, 60 * 60_000); } catch { throw new SpeechErr("Bạn đã mở quá nhiều cuộc gọi thử. Hãy thử lại sau.", 429); }
  // Khóa chưa có quyền Realtime (convai_write) hoặc gói hết phút Realtime: trình duyệt gọi bằng chế độ nối tiếp
  // (Scribe nghe → model chat trả lời → giọng ElevenLabs đọc), vẫn là giọng AI thật.
  if (!p.realtime) return Response.json({ cascade: true });
  const instructions = [str(b.prompt, 8000) || "Bạn là trợ lý giọng nói thân thiện.", "Đây là hội thoại bằng giọng nói: trả lời tự nhiên như người thật, câu ngắn; không dùng Markdown, danh sách hay ký hiệu."].join("\n\n");
  const want = str(b.voice, 40), v = want ? await voiceFor(u, want, { lang: str(b.lang, 8) }) : { id: "" };
  try {
    const s = await mintRealtime({ model: str(b.model, 60), voice: v.id, instructions,
      language: str(b.lang, 8) || undefined,
      eagerness: (["low", "medium", "high"] as const).find((x) => x === b.eagerness) ?? "medium", interrupt: bool(b.interrupt, true), maxSeconds: num(b.maxMin, 1, 60, 10) * 60 });
    // Chỉ giữ credit khi phiên Realtime thật sự mở được: gọi nối tiếp trả theo từng lần nghe và đọc của nó.
    return Response.json({ ...s, ...swapsOf([...(s.swaps ?? []), ...(v.swap ? [v.swap] : [])]),
      hold: openHold(u.id, "call", s.model) });
  } catch (e) {
    const err = e as SpeechErr;
    if (err.code === "key" || err.code === "net" || err.code === "no_key") throw e;
    return Response.json({ cascade: true });
  }
}

// Thao tác tốn credit của ElevenLabs: hết hạn mức thì chặn trước khi gọi. Mỗi thao tác tự ghi credit nó dùng, theo số
// hãng báo hoặc theo độ dài thật. Giá trị là cách thay thế gợi ý trong lời báo hết hạn mức: đọc / trò chuyện → giọng
// trình duyệt; chép lời → micro của trình duyệt; còn lại → chờ hồi.
const PAID: Record<string, SpeechUse> = {
  tts: "voice", dialogue: "voice", speak: "voice", "agent/session": "voice", stt: "stt", "live/token": "stt",
  sfx: "other", music: "other", "music/video": "other", "music/stems": "other", isolate: "other", changer: "other",
    "more/run": "other",
  align: "other", dub: "other", podcast: "other", book: "other", native: "other", design: "other", remix: "other",
};

async function POSTop(req: Request, u: UserRow, op: string[]) {
  const use = PAID[op.join("/")];
  if (use) checkBudget(u, use);
  return POSTrun(req, u, op);
}
async function POSTrun(req: Request, u: UserRow, op: string[]) {
  const key = op.join("/");
  // Không gọi ElevenLabs: giới hạn riêng, sửa tên nhiều lần không ăn vào số lượt tạo âm thanh.
  if (key === "items/names") {
    try { limit("speech-names:" + u.id, 300, 10 * 60_000); } catch {
      throw new SpeechErr("Bạn sửa quá nhiều lần trong thời gian ngắn. Thử lại sau ít phút.", 429);
    }
    return saveNames(u, (await bodyOf(req)) as Record<string, unknown>);
  }
  // Đóng phiên nói: tính lại credit theo thời lượng. Không ăn vào số lượt tạo âm thanh, kẻo hết lượt thì không hoàn được.
  if (key === "live/end") {
    const b = (await bodyOf(req)) as Record<string, unknown>;
    const sec = typeof b.seconds === "number" && Number.isFinite(b.seconds) ? b.seconds : undefined;
    return ok({ cost: closeHold(u.id, str(b.hold, 40), sec) });
  }
  const isForm = (req.headers.get("content-type") ?? "").includes("multipart/form-data");
  const staged = isForm ? await stagedForm(req, u.id).catch((e) => {
    if (e instanceof AuthError) throw new SpeechErr(e.message, e.status);
    throw new SpeechErr("Không đọc được tệp tải lên (tệp quá lớn hoặc bị ngắt giữa chừng).");
  }) : null;
  try { return await POSTform(req, u, op, staged?.form ?? null); } finally { await staged?.done(); }
}
async function POSTform(req: Request, u: UserRow, op: string[], form: FormData | null) {
  const key = op.join("/"), isForm = !!form;
  const b = isForm ? {} : ((await bodyOf(req)) as Record<string, unknown>);
  await gateVoices(u, voiceIds(b, form));
  if (/^(ivc|voices\/save|voices\/add|pvc\/create)$/.test(key) && !isAdmin(u)) {
    return withVoiceSlot(u, () => dispatch(u, key, op, b, form));
  }
  return dispatch(u, key, op, b, form);
}
// Lượt đang chờ hãng trả lời cũng giữ một chỗ: bấm thêm nhiều giọng cùng lúc không vượt được mức.
const adding = new Map<string, number>();
async function withVoiceSlot(u: UserRow, run: () => Promise<Response>) {
  const busy = adding.get(u.id) ?? 0;
  if (ownedVoices(u.id) + busy >= MAX_OWN_VOICES) {
    throw new SpeechErr(`Mỗi tài khoản giữ tối đa ${MAX_OWN_VOICES} giọng riêng. Hãy xóa bớt một giọng rồi tạo lại.`, 403);
  }
  adding.set(u.id, busy + 1);
  try { return await run(); } finally {
    const left = (adding.get(u.id) ?? 1) - 1;
    if (left > 0) adding.set(u.id, left); else adding.delete(u.id);
  }
}
async function dispatch(
  u: UserRow, key: string, op: string[], b: Record<string, unknown>, form: FormData | null,
): Promise<Response> {
  if (key !== "speak" && key !== "live/token") { try { limit("speech:" + u.id, 120, 10 * 60_000); } catch { throw new SpeechErr("Bạn tạo quá nhiều trong thời gian ngắn. Thử lại sau ít phút.", 429); } }
  else { try { limit("speak:" + u.id, 400, 10 * 60_000); } catch { throw new SpeechErr("Đọc to quá nhiều lần trong thời gian ngắn.", 429); } }
  switch (key) {
    case "tts": return tts(u, b);
    case "dialogue": return dialogue(u, b);
    case "speak": return speak(u, b);
    case "stt": return stt(u, form ?? new FormData());
    case "sfx": return sfx(u, b);
    case "music": return music(u, b);
    case "isolate": return isolate(u, form ?? new FormData());
    case "changer": return changer(u, form ?? new FormData());
    case "align": return align(u, form ?? new FormData());
    case "design": return design(u, b);
    case "remix": return remix(u, b);
    case "voices/save": return saveDesigned(b);
    case "voices/add": return addLibrary(u, b);
    case "voices/owner": return assignVoice(u, b);
    case "ivc": return ivc(form ?? new FormData());
    case "pvc/create": return pvc(b, "create");
    case "pvc/samples": case "pvc/verify": case "pvc/train": return pvc(form ?? new FormData(), op[1]);
    case "dub": return dub(u, form ?? new FormData());
    case "podcast": return podcast(u, b);
    case "book": return book(u, form ?? new FormData());
    case "live/token": {
      await need("live");
      const t = await scribeToken(str(b.lang, 8));
      return Response.json({ ...t, hold: openHold(u.id, "live", t.model) });
    }
    case "live/save": {
      // Lưu bản chép lời trực tiếp hoặc lời thoại của cuộc gọi thử Voice Agent vào lịch sử.
      const kind = b.kind === "call" ? "call" : "live";
      const lines = (Array.isArray(b.lines) ? b.lines : []).map((l: { who?: unknown; text?: unknown }) => ({ who: str(l.who, 20), text: str(l.text, 4000) })).filter((l) => l.text).slice(0, 2000);
      if (!lines.length) throw new SpeechErr("Chưa có lời nào để lưu.");
      const text = lines.map((l) => l.text).join(kind === "call" ? "\n" : " ");
      const item = saveItem(u, kind, str(b.title, 120) || titleOf(text), { lines: lines.length, preview: text.slice(0, 300), seconds: num(b.seconds, 0, 86400, 0), lang: str(b.lang, 8) });
      sideWrite(u, item.id, { text, lines });
      return Response.json({ item });
    }
    case "agent/session": return agentSession(u, b);
    case "music/video": return videoMusic(u, form ?? new FormData());
    case "music/stems": return stems(u, form ?? new FormData());
    case "dicts": return dictCreate(u, b);
    case "dicts/rules": return dictRules(u, b);
    case "dicts/archive": return dictArchive(u, b);
    case "native": return native(u, b);
    case "more/run": return ok(await runMore(u, form ?? new FormData()));
    case "script": return script(u, b);
  }
  throw new SpeechErr("Không có thao tác này.", 404);
}

async function run(req: Request, ctx: Ctx, method: "GET" | "POST" | "DELETE") {
  const c = current(req);
  if (!c) return Response.json({ error: "Bạn cần đăng nhập." }, { status: 401 });
  if (method !== "GET") { try { sameOrigin(req); } catch { return Response.json({ error: "Yêu cầu không hợp lệ." }, { status: 403 }); } }
  if (!can(c.user, "speech")) {
    const error = deniedMsg(c.user, ["speech"], "Quản trị viên chưa cho phép tài khoản của bạn dùng Speech.");
    return Response.json({ error }, { status: 403 });
  }
  const { op } = await ctx.params;
  // Chạy mọi phương thức trong spender (giữ id người gọi) để ok()/credits luôn hiện hạn mức riêng của đúng người xem, kể cả GET và DELETE.
  try {
    return await spender.run(c.user.id, async () => {
    if (method === "GET") return await GETop(req, c.user, op.join("/"));
    if (method === "POST") return await POSTop(req, c.user, op);
    const q = new URL(req.url).searchParams;
    if (op[0] === "items") return Response.json({ ok: deleteItem(c.user, q.get("id") ?? "") });
    if (op[0] === "voices") {
      // Giọng nằm trong tài khoản ElevenLabs dùng chung: người tạo xóa được giọng của mình, còn lại chỉ quản trị viên.
      const vid = q.get("id") ?? "";
      if (!isAdmin(c.user) && voiceOwner(vid) !== c.user.id) return Response.json({ error: "Bạn chỉ xóa được giọng do chính mình tạo." }, { status: 403 });
      await el(`/v1/voices/${encodeURIComponent(vid)}`, { method: "DELETE" });
      forgetVoiceOwner(vid);
      voiceDeleted(vid);
      return ok({ ok: true });
    }
    return Response.json({ error: "Không có thao tác này." }, { status: 404 });
    });
  } catch (e) {
    if (e instanceof SpeechErr) return Response.json({ error: e.message, code: e.code,
      ...(e.field ? { field: e.field } : {}) }, { status: e.status });
    if (e instanceof AuthError) return Response.json({ error: e.message }, { status: e.status });
    console.error("[speech]", op.join("/"), e);
    return Response.json({ error: "Lỗi máy chủ khi xử lý âm thanh. Thử lại sau." }, { status: 500 });
  }
}
export const GET = timed((req: Request, ctx: Ctx) => run(req, ctx, "GET"));
export const POST = timed((req: Request, ctx: Ctx) => longJob(() => run(req, ctx, "POST")));
export const DELETE = timed((req: Request, ctx: Ctx) => run(req, ctx, "DELETE"));
