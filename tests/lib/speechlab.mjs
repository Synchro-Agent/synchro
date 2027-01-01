// Phòng thử các công cụ Speech, không cần máy chủ: giao diện THẬT của ui/speech đóng gói bằng webpack, khung ngoài và
// ElevenLabs do phòng thử đóng vai. Mỗi bài kiểm đổi được câu trả lời của từng đường API và xem lại mọi thứ đã gửi.
// Dùng: const lab = await openLab({ port, name, shots }); await lab.open("changer"); await lab.file("a.mp3", 15); …
// await lab.close();
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { openChrome, sleep } from "./cdp.mjs";
import { loadTs } from "./ts.mjs";
import { bundleUi } from "./uibundle.mjs";

const JSZip = createRequire(path.join(process.cwd(), "package.json"))("jszip");

// ---------------------------------------------------------------- tiếng giả
// Vài "câu" nói cách nhau bằng khoảng lặng: sóng có chỗ dừng như tiếng thật. seed đổi nhịp và cao độ.
const RATE = 8000;
export function wav(sec, seed = 1) {
  const n = Math.round(sec * RATE), b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / RATE, f = 130 + seed * 23 + 26 * Math.sin(t * (1.1 + seed * .2));
    b.writeInt16LE(Math.round(loud(t, seed) * 9000 * Math.sin(2 * Math.PI * f * t)), 44 + i * 2);
  }
  return b;
}
const loud = (t, seed) => {
  const line = t % (3.1 + seed * .27), gap = line > 2.5 + seed * .2;
  return gap ? .01 : Math.max(.03,
    Math.abs(Math.sin(t * (7 + seed * .7))) * (.45 + .55 * Math.abs(Math.sin(t * 2.3 + seed))));
};
export const peaksOf = (sec, seed = 1, n = 640) => Array.from({ length: n }, (_, i) =>
  Math.round(loud(((i + .5) / n) * sec, seed) * 99));

// ---------------------------------------------------------------- dữ liệu mẫu
const NOW = Date.now(), MIN = 60_000, DAY = 86_400_000;
let seq = 0;
const V = (id, name, desc, accent, o = {}) => {
  const n = ++seq;
  return { id, name, desc, accent, lang: "Tiếng Việt", langCode: "vi", gender: "Nữ", age: "Trung niên",
    use: "Kể chuyện",
    category: "cloned", preview: `/snd/v${n}.wav?sec=3&seed=${n}`, mine: true, canDelete: true, holder: "shared",
    ...o };
};
const lib = { mine: false, canDelete: false, category: "professional" };
export const VOICES = [
  V("maianh", "Mai Anh", "Ấm, chậm rãi", "Hà Nội"),
  V("hoangnam", "Hoàng Nam", "Trầm, điềm tĩnh", "Hà Nội", { gender: "Nam", lib: true, category: "professional" }),
  V("utmientay", "Út Miền Tây", "Ngọt, tươi vui", "Miền Tây", { category: "generated",
    holder: "ban@vidu.example.com" }),
  V("bacsau", "Bác Sáu", "Khàn, kể chuyện xưa", "Miền Tây", { gender: "Nam", age: "Lớn tuổi", category: "generated",
    isNew: true }),
  V("thuha", "Thu Hà", "Rõ, trang trọng", "Hà Nội", { lib: true, category: "professional", endsOn: "2027-03-01" }),
  V("minhquan", "Minh Quân", "Trẻ, nhanh", "Sài Gòn", { gender: "Nam", age: "Trẻ", lib: true,
    category: "professional" }),
  V("rachel", "Rachel", "Điềm tĩnh, kể chuyện dài", "American", { category: "premade", lang: "Tiếng Anh",
    langCode: "en",
    canDelete: false }),
  V("george", "George", "Ấm, đọc sách", "British", { gender: "Nam", category: "premade", lang: "Tiếng Anh",
    langCode: "en", canDelete: false }),
];
export const SHELF = [
  V("lannhi", "Lan Nhi", "Trong, dịu, dạy trẻ nhỏ", "Đà Nẵng", { ...lib, uses: 12480, owner: "o1", isNew: true }),
  V("quochuy", "Quốc Huy", "Dứt khoát, quảng cáo", "Sài Gòn", { ...lib, uses: 9310, owner: "o2", gender: "Nam" }),
  V("thuha", "Thu Hà", "Rõ, trang trọng", "Hà Nội", { ...lib, uses: 8045, owner: "o3", added: true }),
  V("minhquan", "Minh Quân", "Trẻ, nhanh", "Sài Gòn", { ...lib, uses: 6200, owner: "o4", gender: "Nam", added: true }),
  V("ongba", "Ông Ba Huế", "Trầm, chậm, cổ tích", "Huế", { ...lib, uses: 4117, owner: "o5", gender: "Nam",
    need: "Creator" }),
];
export const item = (id, kind, title, sec, o = {}) => ({ id, kind, title, size: sec * 16000, mime: "audio/wav",
  createdAt: NOW - (o.ago ?? 12 * MIN), url: `/snd/${id}.wav?sec=${sec}&seed=${(o.seed ?? 1)}`,
  meta: { dur: sec, peaks: peaksOf(sec, o.seed ?? 1), ...o.meta }, ...o.top });
const TALK = [["speaker_0", "Chào cả nhà, mình bắt đầu buổi họp tuần nhé.", 0, 3.2],
  ["speaker_1", "Dạ, em Minh Quân, số của em là 0912 345 678.", 3.6, 7.4],
  ["speaker_0", "Tuần này nhóm mình cần xong bản dựng video cho Đà Nẵng.", 8, 12.1],
  ["speaker_1", "Em gửi bản nháp chiều thứ Tư, còn phụ đề thì sáng thứ Năm.", 12.6, 17.2]];
/** Bản chép có người nói và mốc từng từ, đúng dạng máy chủ trả. */
export const transcript = (o = {}) => ({
  text: TALK.map((x) => x[1]).join(" "),
  segments: TALK.map(([speaker, text, start, end]) => ({ speaker, text, start, end })),
  // Như ElevenLabs trả: khoảng trắng là một mục riêng (k 0), từ là k 1.
  words: TALK.flatMap(([sp, text, from, to]) => {
    const w = text.split(" "), d = (to - from) / w.length, r = (n) => Math.round(n * 100) / 100;
    return w.flatMap((x, i) => {
      const s0 = r(from + i * d), e0 = r(from + (i + 1) * d - .04);
      return [{ t: x, s: s0, e: e0, k: 1, sp }, ...(i < w.length - 1 ? [{ t: " ", s: e0, e: e0, k: 0, sp }] : [])];
    });
  }),
  entities: [{ text: "Minh Quân", type: "name" }, { text: "0912 345 678", type: "phone_number" },
    { text: "Đà Nẵng", type: "location" }], ...o });
const FEATS = ["tts", "dialogue", "stt", "live", "agent", "sfx", "isolate", "changer", "align", "music", "design",
  "remix",
  "ivc", "pvc", "dub", "dubClean", "podcast", "book", "dict", "native"];
export const plan = (o = {}) => ({ connected: true, readPlan: true, tier: "creator", tierName: "Creator",
  status: "active",
  credits: { used: 38_400, limit: 131_000, resetAt: NOW + 12 * DAY }, voices: { used: 6, limit: 30 },
  pro: { used: 0, limit: 1 }, features: Object.fromEntries(FEATS.map((f) => [f, true])), locked: {}, perms: {},
  realtime: true, library: true, formats: [], tts: [], sts: [], note: null, checkedAt: NOW, owner: true, rev: 7,
    ...o });
const LIPS = { id: "lipsync", ver: "a1", name: "Khớp môi", desc: "Ghép giọng đọc vào video, môi khớp theo lời.",
  isNew: true, adminOnly: true, gives: "video", slow: true, cost: null, controls: [
    { name: "video", label: "Video có mặt người", kind: "file", required: true, accept: "video/*", maxMB: 200,
      isNew: true },
    { name: "audio", label: "Bản thu", kind: "file", required: true, accept: "audio/*", maxMB: 40, isNew: true },
    { name: "prompt", label: "Dặn thêm", kind: "longText", required: false, maxLength: 500, isNew: true },
    { name: "strength", label: "Độ khớp", kind: "range", required: false, min: 0, max: 100, step: 1, def: 70,
      isNew: true },
    { name: "sync", label: "Kiểu khớp", kind: "choice", required: false, def: "loop", isNew: true,
      options: [{ value: "loop", label: "Lặp video cho đủ" }, { value: "cut", label: "Cắt theo tiếng" }] },
    { name: "hd", label: "Hình nét nhất", kind: "toggle", required: false, def: false, isNew: true }] };
const CHECK = { id: "detect", ver: "b2", name: "Nhận biết giọng AI",
  desc: "Nghe một bản thu và cho biết có phải do ElevenLabs tạo.",
  isNew: true, adminOnly: false, gives: "facts", slow: false, cost: { per: "run", credits: 100, from: "vendor" },
    controls: [
    { name: "file", label: "Bản thu", kind: "file", required: true, accept: "audio/*", maxMB: 40, isNew: true }] };
export const MORE = [LIPS, CHECK];
export const RULES = [{ word: "AI", type: "alias", say: "ây ai" }, { word: "Synchro", type: "alias", say: "xin-crô" },
  { word: "TP.HCM", type: "alias", say: "thành phố Hồ Chí Minh" },
  { word: "Nguyễn", type: "phoneme", alphabet: "ipa", say: "ŋʷiən" }];
export const ADMIN = {
  state: { last: NOW - 6 * MIN, next: NOW + 54 * MIN, running: false, off: false, unseen: 2 },
  tools: [{ ...LIPS, state: "admin", path: "/v1/lipsync",
    orig: { name: "Create Lipsync Job", desc: "Syncs a voice to a video." } },
    { ...CHECK, state: "open", path: "/v1/detect",
      orig: { name: "Detect AI speech", desc: "Checks a recording." } },
    { ...CHECK, id: "stream", name: "Speech Engine", desc: "", state: "listed", path: "/v1/engine",
      why: "kiểu gửi lên không hỗ trợ", orig: { name: "Speech Engine", desc: "" } }],
  changes: [
    { at: NOW - 2 * 3600_000, items: [
      { kind: "price", what: "new", text: "Eleven v4 Turbo: giá đo được 0,5 credit mỗi ký tự" },
      { kind: "model", what: "ending",
        text: "Sắp ngừng: Scribe v2 (Chép lời), ngày 1/3/2027, thay bằng Scribe v3" }] },
    { at: NOW - 3 * DAY, items: [
      { kind: "param", what: "changed", text: "Đổi giọng: giới hạn đổi, giây dài nhất 300 → 600" },
      { kind: "format", what: "new", text: "Đọc văn bản: định dạng mới WAV 44,1 kHz" },
      { kind: "model", what: "gone", text: "Đã ngừng: Scribe v1 (Chép lời), thay bằng Scribe v2" }] }],
  models: [{ id: "eleven_v4", name: "Eleven v4", tools: ["tts", "dialogue"], stage: "stable",
    firstSeen: NOW - 90 * DAY },
    { id: "eleven_v3", name: "Eleven v3", tools: ["tts", "dialogue"], stage: "stable", firstSeen: NOW - 400 * DAY,
      blocked: { until: null, why: "Quản trị viên tắt", byAdmin: true } }],
  sources: [{ key: "models", ok: true, at: NOW, since: null, count: 34 }, { key: "spec", ok: true, at: NOW, since: null,
    count: 210 }, { key: "docs", ok: false, at: NOW - DAY, since: NOW - 5 * 3600_000, why: "HTTP 503", count: 0 },
  { key: "live", ok: true, at: NOW, since: null, count: 4 }],
  defaults: [{ tool: "tts", id: "eleven_v4", pinned: false, options: [{ id: "eleven_v4", name: "Eleven v4" },
    { id: "eleven_flash_v2_5", name: "Eleven Flash v2.5" }] }, { tool: "stt", id: "scribe_v3", pinned: true,
    options: [{ id: "scribe_v3", name: "Scribe v3" }, { id: "scribe_v2", name: "Scribe v2" }] }],
};
const CALL = [{ who: "ai", text: "Phòng khám An Tâm xin nghe, em giúp gì được ạ?" },
  { who: "me", text: "Cho mình đặt lịch khám răng chiều mai." },
  { who: "ai", text: "Dạ, chiều mai còn trống lúc hai giờ và bốn giờ. Mình chọn giờ nào ạ?" }];
const ITEMS = () => [
  item("c1", "changer", "ghi-am-sang.m4a", 15, { seed: 2, meta: { voice: "hoangnam", voiceName: "Hoàng Nam" } }),
  item("i1", "isolate", "quan-ca-phe.m4a", 15, { seed: 3 }),
  item("m1", "music", "Lo-fi ấm, piano, mưa ngoài cửa sổ", 30, { seed: 4, ago: DAY }),
  item("x1", "sfx", "Mưa rào trên mái tôn", 6, { seed: 5, ago: 2 * DAY, meta: { dur: undefined, duration: 6 } }),
  item("t1", "stt", "hop-tuan.m4a", 18, { seed: 1, ago: 3600_000, meta: { lang: "vie", prob: .98,
    speakers: ["speaker_0", "speaker_1"], preview: TALK[0][1] } }),
  item("a1", "call", "Lễ tân phòng khám · 29/12", 62, { ago: DAY, top: { url: null, mime: null } }),
  item("z1", "stems", "bai-hat.mp3", 20, { ago: DAY, meta: { stems: 6 }, top: { url: "/zip/z1",
    mime: "application/zip" } }),
];
const dubItem = (id, target, o = {}) => item(id, "dub", "chuyen-con-hem.mp4", 20, { seed: 3 + id.length, ...o,
  meta: { target, status: "dubbed", ...o.meta } });

// ---------------------------------------------------------------- giao diện
const ENTRY = `
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { AppCtx } from "./ui/store";
import { I18n, loadDict, setPageLang } from "./ui/i18n";
import { setUserScope } from "./ui/userscope";
import { SpeechView } from "./ui/speech/view";
import { setSub } from "./ui/speech/place";
import { sourceFile } from "./ui/speech/source";
import { player } from "./ui/speech/player";
setUserScope("U1");
window.__say = []; window.__player = player; window.__source = sourceFile;
window.lang = (l) => loadDict(l).then(() => { document.documentElement.lang = l; setPageLang(l); });
const app = { say: (m) => window.__say.push(m), ask() {}, setMe() {}, allow: () => true, close() {},
  confirm: (...a) => { window.__ask = a.slice(0, 3); window.__yes = a[3]; }, me: { isAdmin: true } };
function Lab() {
  const [at, setAt] = useState(null);
  window.tool = at?.tool;
  window.go = (tool, sub, member) => { app.me.isAdmin = !member; if (sub) setSub(tool, sub); setAt({ tool }); };
  return at && <SpeechView say={app.say} tool={at.tool}
    setTool={(tool) => setAt({ tool })} sideOpen onSide={() => {}} />;
}
createRoot(document.getElementById("app")).render(<AppCtx.Provider value={app}><I18n /><Lab /></AppCtx.Provider>);
window.ready = true;
`;
// Chỗ của thanh bên để trống: vùng Speech rộng đúng như trong ứng dụng.
const SHELL = `body{margin:0}#app{position:fixed;inset:0;display:flex}#app>.sx{flex:1;min-width:0}
@media(min-width:1101px){#app{left:300px}}`;

const SEED = "shared/speech/follow/seed";
export async function openLab({ port, name = "speechlab", shots, api = {} }) {
  const { [SEED]: { seedCatalog } } = await loadTs([SEED]);
  const bundle = await bundleUi(ENTRY);
  const css = ["app/_shell/unbounded-preload.css", "app/_shell/tokens.css", "app/_shell/globals.css",
    "app/_shell/glass.css", "app/_shell/synchro-ds.css",
    "app/_shell/features.css", "ui/styles/speech.css", "ui/styles/speech-tools.css", "ui/styles/pearlorb.css"]
    .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
  const sent = [], over = { ...api };
  const fresh = () => ({ items: ITEMS(), plan: plan(), voices: VOICES, more: MORE, admin: ADMIN,
    /** Danh mục máy chủ trả: bản dựng sẵn của sản phẩm cộng các công cụ mới của phòng thử. */
    catalog: seedCatalog(), dicts: [{ id: "d1", name: "Tên riêng", desc: "", version: "v3", count: 12, createdAt: NOW },
      { id: "d2", name: "Thuật ngữ y khoa", desc: "", version: "v1", count: 40, createdAt: NOW - DAY }] });
  const state = fresh();
  const made = (kind, title, sec, o) => { const it = item(`n${++seq}`, kind, title, sec, { ago: 0, seed: seq % 7,
    ...o });
    state.items = [it, ...state.items]; return { item: it }; };
  const nameIn = (f) => f.file?.name ?? "tệp";
  /** Việc không còn thì báo 404 như máy chủ thật: vòng hỏi của màn trước có thể tới sau khi danh sách đã đặt lại. */
  const job = (q) => { const it = state.items.find((x) => x.id === q.id);
    return it ? { item: it } : { http: 404, error: "Không tìm thấy việc này." }; };
  const ROUTES = {
    "GET plan": () => state.plan,
    "GET voices": (q) => (q.id ? (() => { const v = [...VOICES, ...SHELF].find((x) => q.id.startsWith(x.id));
      return v ? { voice: v } : { http: 404, error: "Không có giọng nào với mã này." }; })()
      : q.lib ? { voices: q.page === "0" ? SHELF.filter((v) => !q.q
        || v.name.toLowerCase().includes(q.q.toLowerCase())) : [],
        more: false } : { voices: state.voices }),
    "GET items": (q) => (q.id ? { item: state.items.find((x) => x.id === q.id),
      data: q.id === "a1" ? { lines: CALL } : transcript() }
      : { items: state.items.filter((x) => !q.kinds || q.kinds.split(",").includes(x.kind))
        .sort((a, b) => b.createdAt - a.createdAt) }),
    "DELETE items": (q) => { state.items = state.items.filter((x) => x.id !== q.id); return { ok: true }; },
    "POST items/names": () => ({ ok: true }),
    "POST stt": (_q, f) => ({ ...made("stt", nameIn(f), 18, { meta: { lang: "vie", prob: .98 } }),
      data: transcript() }),
    "POST align": (_q, f) => ({ data: { words: f.text.split(/\s+/).map((t, i) => ({ t, s: i * .4,
      e: i * .4 + .36 })) } }),
    "POST changer": (_q, f) => made("changer", nameIn(f), 15,
      { meta: { voice: f.voice, voiceName: f.voiceName } }),
    "POST isolate": (_q, f) => made("isolate", nameIn(f), 15),
    "POST music": (_q, f) => made("music", f.prompt, f.seconds ?? 30),
    "POST music/video": (_q, f) => made("music", nameIn(f), 20),
    "POST music/stems": (_q, f) => made("stems", nameIn(f), 20, { meta: { stems: Number(f.stems) },
      top: { url: `/zip/${f.stems}`,
      mime: "application/zip" } }),
    "POST sfx": (_q, f) => made("sfx", f.text, 6),
    "POST dub": (_q, f) => { const it = { ...dubItem(`d${++seq}`, f.target, { ago: 0, meta: { status: "dubbing",
      expectedSec: 300 } }), title: nameIn(f), url: null, mime: null }; state.items = [it, ...state.items];
        return { item: it }; },
    "GET dub": job,
    "POST script": (_q, f) => ({ text: f.lang === "en"
      ? "The river was quiet that morning, and the boats had not left yet. "
      + "A small boy stood on the pier, counting birds."
        : "Buổi sáng hôm ấy dòng sông rất yên, những chiếc ghe còn chưa rời bến. "
      + "Có một cậu bé đứng trên cầu ván, đếm từng con chim bay qua. Cậu đếm được mười hai con thì mặt trời lên." }),
    "POST ivc": () => ({ voiceId: "new" }), "POST pvc/create": () => ({ voiceId: "pro1" }),
    "POST pvc/samples": () => ({ ok: true }), "GET pvc": () =>
      ({ text: "Tôi đồng ý cho Synchro dùng giọng nói này của tôi." }),
    "POST pvc/verify": () => ({ ok: true }), "POST pvc/train": () => ({ ok: true }),
    "POST design": () => ({ previews: [1, 2, 3].map((n) => ({ id: `p${n}`,
      audio: `/snd/p${n}.wav?sec=${3 + n}&seed=${n}`,
      dur: 3 + n })) }),
    "POST remix": () => ROUTES["POST design"](), "POST voices/save": () => ({ voiceId: "new" }),
    "POST voices/add": () => ({ voiceId: "added1" }), "POST voices/owner": () => ({ ok: true }),
    "DELETE voices": () => ({ ok: true }),
    "GET dicts": (q) => (q.id ? { dict: { ...state.dicts.find((d) => d.id === q.id), rules: RULES } }
      : { dicts: state.dicts }),
    "POST dicts": (_q, f) => ({ dict: { id: `d${++seq}`, name: f.name, desc: "", version: "v1",
      count: f.rules.length } }),
    "POST dicts/rules": (_q, f) => ({ dict: { id: f.id, name: "Tên riêng", desc: "", version: `v${++seq}`,
      count: f.rules.length } }), "POST dicts/archive": () => ({ ok: true }),
    "POST tts": (_q, f) => made("tts", f.text, 4),
    "POST agent/session": () => ({ http: 503, error: "ElevenLabs đang bận. Thử lại sau ít phút." }),
    "POST more/run": (_q, f) => (f.tool === "detect" ? { facts: [{ name: "Do ElevenLabs tạo", value: true },
      { name: "Tin cậy", value: .97 }, { name: "Công cụ", value: "Đọc văn bản" }] }
      : made("more", "Khớp môi", 20, { meta: { tool: f.tool, status: "running", part: .35 }, top: { url: null } })),
    "GET more/job": job,
  };
  const answer = async (key, q, f) => {
    if (over[key]) return over[key](q, f, state);
    if (key === "GET catalog") return { ...state.catalog, rev: state.plan.rev, checkedAt: NOW, more: state.more };
    return ROUTES[key]?.(q, f) ?? {};
  };
  const body = async (req) => {
    const type = req.headers["content-type"] ?? "", chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    if (/multipart/.test(type)) {
      const fd = await new Response(raw, { headers: { "content-type": type } }).formData(), o = {};
      for (const [k, v] of fd) o[k] = typeof v === "string" ? v : { name: v.name, size: v.size };
      return o;
    }
    if (/octet-stream/.test(type)) return { size: raw.length };
    return raw.length ? JSON.parse(raw) : {};
  };
  const TYPES = { ".js": "text/javascript", ".woff2": "font/woff2" };
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x"), p = u.pathname, q = Object.fromEntries(u.searchParams);
    const send = (code, type, b) => { res.writeHead(code, { "content-type": type, "accept-ranges": "none" });
      res.end(b); };
    if (p.startsWith("/b/") || p.startsWith("/fonts/")) {
      const f = p.startsWith("/b/") ? path.join(bundle.dir, p.slice(3)) : path.join("public", p);
      return fs.existsSync(f) ? send(200, TYPES[path.extname(f)] ?? "text/plain", fs.readFileSync(f)) : send(404,
        "text/plain", "");
    }
    if (p.startsWith("/snd/")) return send(200, "audio/wav", wav(Number(q.sec ?? 5), Number(q.seed ?? 1)));
    if (p.startsWith("/zip/")) {
      const z = new JSZip(), two = p.endsWith("/2");
      (two ? ["vocals", "other"] : ["vocals", "drums", "bass", "guitar", "piano", "other"])
        .forEach((n, i) => z.file(`${n}.wav`, wav(20, i + 1)));
      return send(200, "application/zip", await z.generateAsync({ type: "nodebuffer" }));
    }
    if (p.startsWith("/api/")) {
      const f = req.method === "GET" ? {} : await body(req);
      if (req.method !== "GET") sent.push({ key: `${req.method} ${p.replace(/^\/api\/(speech\/)?/, "")}`, q, f });
      const j = p === "/api/admin/speech" ? (over["admin"]?.(f, state) ?? state.admin)
        : await answer(`${req.method} ${p.replace("/api/speech/", "")}`, q, f);
      const { http: code = 200, ...rest } = j;
      return send(code, "application/json", JSON.stringify(rest));
    }
    if (p === "/lab") {
      return send(200, "text/html; charset=utf-8", `<!doctype html>
        <html lang="vi" data-theme="light"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width"><style>${css}${SHELL}</style>
        <body><div id="app"></div><script>if (!location.search.includes("stay=1")) localStorage.clear();
        for (const [k, v] of Object.entries(JSON.parse(new URLSearchParams(location.search).get("prefs") || "{}")))
          localStorage.setItem("u:U1:p:" + k, JSON.stringify(v));</script>
        <script src="/b/main.js"></script></body></html>`);
    }
    send(404, "text/plain", "");
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const t = await openChrome({ base, port, name, shots, args: ["--autoplay-policy=no-user-gesture-required",
    "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  /** stay: tải lại trang như người dùng, bộ nhớ của trình duyệt còn nguyên. */
  const load = async (prefs = {}, stay = false) => {
    await t.P("Page.navigate", { url: `${base}/lab?${new URLSearchParams({ n: ++seq, prefs: JSON.stringify(prefs),
      ...(stay ? { stay: 1 } : {}) })}` });
    if (!(await t.until(`window.ready && location.search.startsWith("?n=${seq}&")`)))
      throw new Error("lab không mở được");
  };
  const lab = {
    t, base, sent, state, over, load,
    /** Mở một công cụ từ trang mới tinh: không còn tệp, bản nháp hay bản đã tạo của lần trước. */
    open: async (tool, sub = "", { lang = "vi", keep = false, stay = false, prefs = {}, member = false } = {}) => {
      if (!keep) await load(prefs, stay);
      sent.length = 0;
      if (lang !== "vi") await t.ev(`lang(${JSON.stringify(lang)})`);
      await t.ev(`go(${JSON.stringify(tool)}, ${JSON.stringify(sub)}, ${member})`);
      if (!(await t.until(`!!document.querySelector(".sx-work")`))) throw new Error(`không mở được ${tool}`);
      await t.ev("document.fonts.ready.then(() => 1)");
      await sleep(250);
    },
    /** Tệp đã nằm sẵn trong công cụ, như vừa chọn. */
    file: async (name = "ghi-am.wav", sec = 15, type = "audio/wav", seed = 1) => {
      await t.ev(`fetch("/snd/f.wav?sec=${sec}&seed=${seed}").then((r) => r.blob()).then((b) => {
        window.__file = new File([b], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} });
        __source.set(window.__file); })`);
      await sleep(400);
    },
    /** Bấm nút theo chữ đang thấy hoặc theo nhãn đọc màn hình. */
    press: async (label, root = "body") => {
      const hit = await t.ev(`(() => { const l = ${JSON.stringify(label)};
        const b = [...document.querySelectorAll(${JSON.stringify(root)} + " :is(button,[role=menuitem],label.sx-btn)")]
          .filter((x) => x.getClientRects().length && !x.disabled);
        const e = b.find((x) => x.innerText.trim() === l) ?? b.find((x) => x.getAttribute("aria-label") === l)
          ?? b.find((x) => x.innerText.trim().startsWith(l));
        if (!e) return false; e.scrollIntoView({ block: "nearest" }); e.click(); return true; })()`);
      if (!hit) throw new Error(`không thấy nút “${label}”`);
      await sleep(180);
    },
    /** Nút chính của màn đang mở. */
    main: async () => {
      if (!(await t.until(`!!document.querySelector(".sx-act .sx-btn.big:not(:disabled)")`, 5000))) {
        throw new Error("nút chính còn khóa");
      }
      await t.ev(`document.querySelector(".sx-act .sx-btn.big").click()`); await sleep(180);
    },
    /** Chọn một tệp ở đúng ô nhập này. */
    pick: async (sel, name, type, size = 9000) => {
      await t.ev(`(() => { const i = document.querySelector(${JSON.stringify(sel)}), d = new DataTransfer();
        d.items.add(new File([new Uint8Array(${size})], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} }));
        i.files = d.files; i.dispatchEvent(new Event("change", { bubbles: true })); })()`);
      await sleep(200);
    },
    /** Bấm phần tử đầu tiên khớp, chờ nó hiện. */
    hit: async (sel, ms = 250) => {
      if (!(await t.until(`!!document.querySelector(${JSON.stringify(sel)})`, 5000))) {
        throw new Error(`không thấy ${sel}`);
      }
      await t.ev(`document.querySelector(${JSON.stringify(sel)}).click()`); await sleep(ms);
    },
    /** Mở tấm Tùy chỉnh, nếu chưa mở. */
    rack: async () => {
      if (await t.ev(`!document.querySelector(".sx-opts[aria-expanded=true]")`)) await lab.hit(".sx-opts");
    },
    /** Về danh sách công cụ như người dùng, rồi mở một công cụ theo khóa của nó (ui/speech/tabs.ts). */
    go: async (k) => {
      for (let i = 0; i < 3 && !(await t.ev(`!!document.querySelector(".sx-ways")`)); i++) {
        await lab.hit(await t.ev(`!!document.querySelector(".sx-pl")`) ? ".sx-pl" : ".sx-head>.sx-ib");
      }
      await lab.hit(`.sx-way[data-tool=${JSON.stringify(k)}]`);
    },
    /** Mở trang Đã tạo, bấm bản có tên này. */
    made: async (title) => {
      if (await t.ev(`!document.querySelector(".sx-pl")`)) await lab.hit(".sx-head>.sx-ib");
      await lab.press("Đã tạo", ".sx-pls");
      const at = `[...document.querySelectorAll(".sx-it")].find((x) => x.innerText.includes(${JSON.stringify(title)}))`;
      if (!(await t.until(`!!${at}`, 5000))) throw new Error(`không thấy “${title}” trong Đã tạo`);
      await t.ev(`${at}.querySelector(".nm").click()`); await sleep(400);
    },
    /** Dữ liệu và câu trả lời của phòng thử về như lúc mới mở. */
    reset: () => {
      Object.assign(state, fresh());
      for (const k of Object.keys(over)) if (!(k in api)) delete over[k];
      Object.assign(over, api);
    },
    type: async (sel, text) => {
      await t.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus();
        if (e.select) e.select(); else getSelection().selectAllChildren(e); })()`);
      await t.type(text); await sleep(150);
    },
    text: (sel = ".sx-work") => t.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? ""`),
    last: (key) => sent.filter((x) => x.key === key).at(-1)?.f,
    close: async () => { t.close(); srv.close(); bundle.remove(); },
  };
  await load();
  return lab;
}
export { dubItem };
/** Kiểm bố cục của màn đang hiện: tràn, đè, chữ bị cắt, nhãn xuống dòng, nút chính ngoài màn. Trả danh sách lỗi. */
export const LAYOUT = `(() => { const r = [],
  V = (e) => { const b = e.getBoundingClientRect(); return b.width && b.height ? b : null; };
  if (document.documentElement.scrollWidth > innerWidth) r.push("trang tràn ngang");
  for (const e of document.querySelectorAll(".sx button,.sx h1,.sx-lab,.sx-price,.sx-set,"
    + ".sx-tog>label,.sx-pl,.sx-way,.sx-it")) {
    const b = V(e); if (!b || e.closest("[aria-hidden]")) continue;
    if (b.right > innerWidth + 1 || b.left < -1) r.push("ngoài màn: "
      + e.className + " " + e.textContent.slice(0, 24)); }
  for (const c of document.querySelectorAll(".sx-top,.sx-foot,.sx-dh,.sx-act,.sx-src,.sx-vi,.sx-it,.sx-set,.sx-sld>div,"
    + ".sx-tog,.sx-lab,.sx-opt,.sx-dzb,.sx-ft,.sx-bl,.sx-kept,.sx-nm,.sx-dt,.sx-got,"
    + ".sx-stp,.sx-head,.sx-seek,.sx-bar,.sx-picks,.sx-pick,.sx-way")) {
    if (!V(c)) continue;
    const k = [...c.children].filter((x) => V(x) && getComputedStyle(x).position !== "absolute");
    for (let i = 1; i < k.length; i++) { const a = V(k[i - 1]), b = V(k[i]);
      if (b.left < a.right - 1 && Math.abs(a.top + a.height / 2 - b.top - b.height / 2) < 12)
        r.push("đè " + c.className + ": "
          + k[i - 1].textContent.slice(0, 16) + " | " + k[i].textContent.slice(0, 16)); }
    if (c.scrollWidth > c.clientWidth + 2)
      r.push("tràn trong " + c.className + " " + c.textContent.slice(0, 30)); }
  for (const e of document.querySelectorAll(".sx .cut:not([data-notr])")) { const b = V(e);
    if (b && e.scrollWidth > e.clientWidth + 1 && !e.closest(".sx-it,.sx-pick,.sx-src,.sx-dh,.sx-way small"))
      r.push("chữ bị cắt: " + e.textContent.slice(0, 34)); }
  for (const e of document.querySelectorAll(".sx-it small,.sx-way small"))
    if (V(e) && e.offsetHeight > (e.matches(".two") ? 40 : 30)) r.push("hàng gãy dòng: " + e.textContent.slice(0, 24));
  for (const e of document.querySelectorAll(".sx-deck .sx-play")) { const b = V(e); if (!b) continue;
    const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    if (at && !e.contains(at)) r.push("nút phát bị phủ bởi " + (at.className || at.tagName)); }
  const m = document.querySelector(".sx-act .sx-btn.big"); if (m && V(m)) { const b = V(m);
    if (b.bottom > innerHeight || b.right > innerWidth) r.push("nút chính ngoài màn");
    // Tấm đứng cạnh thì không được che nút chính; tấm nằm trên trang có lớp mờ phía sau, đó là chuyện khác.
    const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    if (!document.querySelector(".sx-tint,.sx-sheet,.sx-full") && at && !m.contains(at)) r.push("nút chính bị phủ"); }
  if (document.querySelectorAll(".sx-btn.ink:not(:disabled)").length > 1)
    r.push("hai nút đen trên một màn");
  // Đo chính chữ của nút: scrollHeight tính cả vùng bấm vô hình nới quanh nút ở điện thoại.
  const g = document.createRange();
  for (const e of document.querySelectorAll(".sx-pl,.sx-tb,.sx-seg button,.sx-btn")) {
    g.selectNodeContents(e);
    if (V(e) && g.getBoundingClientRect().height > e.clientHeight + 6)
      r.push("nhãn xuống dòng: " + e.textContent.slice(0, 24)); }
  return [...new Set(r)]; })()`;
