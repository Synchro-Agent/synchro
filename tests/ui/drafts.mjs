// Chữ đang gõ dở và thứ người dùng vừa chọn không biến mất khi đổi mục: Cài đặt, báo lỗi, trả lời báo lỗi, Bộ não,
// Speech, ảnh đại diện; kèm trang đường dẫn xác minh hết hạn. Thành phần giao diện THẬT đóng gói bằng webpack
// (tests/lib/uibundle.mjs) trong Chrome ẩn, API do bài kiểm đóng vai.
// Chạy tay: node tests/ui/drafts.mjs   SHOTS=<thư mục>: giữ ảnh. Không cần máy chủ Synchro.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 400));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { SettingsBody } from "./ui/settings";
import { BrainWorkspace } from "./ui/brainui";
import { SpeechView } from "./ui/speech/view";
import { Avatar } from "./ui/avatar";
import { AvatarButton } from "./ui/avataredit";
import { AppCtx } from "./ui/store";
import VerifyEmail from "./app/verify/page";
import { setUserScope } from "./ui/userscope";
setUserScope("U1");
window.__say = []; window.__players = [];
// Trình phát dùng new Audio() ngoài trang: ghi lại để biết nó đang giữ địa chỉ nào.
const A0 = window.Audio;
window.Audio = function () { const a = new A0(); window.__players.push(a); return a; };
const say = (m) => window.__say.push(m);
const ME = { id: "U1", email: "a@x.test", name: "An", avatar: null, isAdmin: true, role: "owner", hasPassword: true,
  methods: [], createdAt: 1, profile: { instructions: "Gọi tôi là An" } };
function App() {
  const [me, setMe] = useState(ME), [v, go] = useState({ k: "none" });
  window.go = (k, x) => go({ k, x });
  window.setMe = (p) => setMe((m) => ({ ...m, ...p }));
  const app = { say, me, setMe, confirm: (t, x, o, f) => f(), ask() {}, upgrade() {}, goCode() {}, exportData() {},
    wipe() {}, close() {}, logout() {} };
  return <AppCtx.Provider value={app}>
    <div id="rail"><Avatar name="An" /></div>
    {v.k === "set" ? <SettingsBody tab={v.x} theme="light" setTheme={() => {}} go={() => {}} />
      : v.k === "brain" ? <BrainWorkspace key={v.x} initial={v.x} />
      : v.k === "speech" ? <SpeechView say={say} tool={v.x} sideOpen
        setTool={(t) => go({ k: "speech", x: t })} onSide={() => {}} />
      : v.k === "avatar" ? <AvatarButton name="An" /> : v.k === "verify" ? <VerifyEmail /> : null}
  </AppCtx.Provider>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/bugreport.css", "ui/styles/brainview.css", "ui/styles/speech.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");

// ---------------------------------------------------------------- API đóng vai
const voice = { id: "v1", name: "Mai", desc: "", lang: "Tiếng Việt", langCode: "vi", accent: "", gender: "", age: "",
  use: "",
  category: "premade", preview: null, mine: true };
const FEATS = ["tts", "dialogue", "stt", "align", "changer", "sts", "live", "sfx", "music", "isolate"];
const models = [{ id: "eleven_v4", name: "Eleven v4", max: 40000, langs: [] }];
const plan = { connected: true, owner: true, tier: "creator", tierName: "Creator", credits: { used: 0, limit: 1e5 },
  voices: {},
  features: Object.fromEntries(FEATS.map((f) => [f, true])), formats: [], tts: models, sts: models, reasons: {} };
const LONG = "Đoạn văn dài phải còn nguyên. ".repeat(250).trim();
const item = (id, kind, title, meta) => ({ id, kind, title, meta, mime: null, size: 0, createdAt: 1_797_000_000_000,
  url: null });
const items = [
  item("t1", "stt", "Họp tuần", { lang: "vi", speakers: 2 }),
  item("h1", "tts", "Đoạn văn dài", { text: LONG.slice(0, 5000), more: true, voice: "v1", chars: LONG.length }),
];
const words = [["Chào ", "speaker_0"], ["bạn.", "speaker_0"], ["Vâng.", "speaker_1"]]
  .map(([t, sp], i) => ({ t, sp, s: i, e: i + 0.8 }));
const bug = { id: "b1", title: "Nút đứng im", body: "Bấm không chạy", steps: "", expected: "", category: "other",
  severity: "minor", status: "new", tech: null, reply: "", replyAt: null, replyNew: false, unread: false,
    createdAt: 1, updatedAt: 1,
  images: [], imageCount: 0, reporter: { id: "U2", name: "Bình", email: "b@x.test" } };
const notes = { "Kế hoạch": "Nội dung đã lưu", "Danh sách": "Ghi chú khác" };
const noteOf = (t) => ({ note: { id: t, kind: "note", title: t, body: notes[t], createdAt: 1, updatedAt: 1,
  editable: true,
  generated: false, tags: [], props: {} }, outgoing: [], backlinks: [], unlinked: [], similar: [] });
let avatarDown = false;
const route = async (m, u, body) => {
  const p = u.pathname, j = body && /^[[{]/.test(body) ? JSON.parse(body) : {};
  if (p === "/api/auth/sessions") return { sessions: [] };
  if (p === "/api/auth/profile") {
    if (j.avatar !== undefined) {
      if (avatarDown) return { status: 500, error: "Đĩa máy chủ đầy." };
      return { user: { ...me, avatar: j.avatar ? "/anh-moi.png" : "" } };
    }
    me.profile = { instructions: j.instructions };
    return { user: me };
  }
  if (p === "/api/memory") return { items: [], cfg: { gen: true, sens: false, autoIns: false }, added: j.text ? 1 : 0 };
  if (p === "/api/bug-reports" && m === "POST") return { report: bug, left: 4 };
  if (p.startsWith("/api/bug-reports/")) return { report: { ...bug, reply: j.reply ?? "" } };
  if (p === "/api/bug-reports") {
    return u.searchParams.get("id") ? { report: bug } : { reports: [bug], total: 1, page: 1, per: 20, unread: 0,
      counts: { new: 1 }, limits: { left: 5, images: true }, build: "b" };
  }
  if (p === "/api/brain") {
    if (u.searchParams.get("tags")) return { tags: [] };
    const nodes = Object.keys(notes).map((t) => ({ id: t, title: t, kind: "note", tags: [], created: 1, links: 0 }));
    return { nodes, edges: [], cfg: { gen: true, sens: false, autoIns: false }, stats: { notes: 2, links: 0, chats: 0,
      topics: 0, entities: 0, maps: 0, pending: 0, memories: 0, learnedAt: null, gardenAt: null } };
  }
  if (p === "/api/brain/note" && m === "PUT") { notes[j.title] = j.body; return noteOf(j.title); }
  const note = u.searchParams.get("title");
  if (p === "/api/brain/note") return notes[note] ? noteOf(note) : { status: 404, error: "không có" };
  if (p === "/api/speech/plan") return plan;
  if (p === "/api/speech/voices") return { voices: [voice] };
  if (p === "/api/speech/items/names") { items[0].meta = { ...items[0].meta, names: j.names };
    return { item: items[0] }; }
  if (p === "/api/speech/items") {
    const id = u.searchParams.get("id"), it = items.find((x) => x.id === id);
    if (id) return { item: it, data: id === "t1" ? { text: "Chào bạn Vâng", words } : { text: LONG } };
    const kinds = (u.searchParams.get("kinds") ?? "").split(",");
    return { items: items.filter((x) => kinds.includes(x.kind)) };
  }
  if (p === "/api/speech/changer") return { item: { ...item("c1", "changer", "Giọng mới", {}), url: "/am.wav" } };
  return { status: 404, error: "không có" };
};
const me = { id: "U1", email: "a@x.test", name: "An", avatar: null, isAdmin: true, role: "owner", hasPassword: true,
  methods: [], createdAt: 1, profile: { instructions: "Gọi tôi là An" } };
const server = http.createServer(async (q, r) => {
  const u = new URL(q.url, "http://x");
  let body = ""; for await (const c of q) body += c;
  const send = (code, type, b) => { r.writeHead(code, { "content-type": type }); r.end(b); };
  if (u.pathname === "/") return send(200, "text/html; charset=utf-8",
    `<!doctype html><html lang="vi" data-theme="light"><head>
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
  if (u.pathname.startsWith("/b/")) {
    const f = path.join(bundle.dir, path.basename(u.pathname));
    return fs.existsSync(f) ? send(200, "text/javascript", fs.readFileSync(f)) : send(404, "text/plain", "");
  }
  if (!u.pathname.startsWith("/api/")) return send(404, "text/plain", "");
  const { status = 200, ...j } = await route(q.method, u, body);
  send(status, "application/json", JSON.stringify(j));
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9300 + (process.pid % 500)),
  name: `drafts-${process.pid}`,
  shots: process.env.SHOTS });

// ---------------------------------------------------------------- thao tác như người dùng
const s = JSON.stringify;
const load = async () => {
  await t.P("Page.navigate", { url: `${B}/?${Math.random()}` });
  if (await t.until("window.ready === true", 20000)) return;
  throw new Error("gói giao diện không chạy: " + t.logs.join(" | "));
};
const go = async (k, x) => { await t.ev(`window.go("none"); 1`); await sleep(60);
  await t.ev(`window.go(${s(k)}, ${s(x)}); 1`); };
const has = (sel, ms = 8000) => t.until(`!!document.querySelector(${s(sel)})`, ms);
const put = async (sel, text, i = 0) => {
  if (!(await t.until(`document.querySelectorAll(${s(sel)}).length > ${i}`, 8000))) return;
  await t.ev(`(() => { const e = document.querySelectorAll(${s(sel)})[${i}];
    const P = e.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement; e.focus();
      Object.getOwnPropertyDescriptor(P.prototype, "value").set.call(e, ${s(text)});
    e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await sleep(120);
};
const val = async (sel, i = 0) => {
  await t.until(`document.querySelectorAll(${s(sel)}).length > ${i}`, 8000);
  await sleep(250);
  return t.ev(`document.querySelectorAll(${s(sel)})[${i}]?.value ?? null`);
};
const press = async (label, root = "body") => {
  const q = `[...document.querySelectorAll(${s(root + " button")})]
    .find((b) => b.textContent.trim() === ${s(label)} && !b.disabled)`;
  if (!(await t.until(`!!${q}`, 6000))) return false;
  await t.ev(`${q}.click(); 1`); await sleep(200);
  return true;
};
const kept = () => t.ev(`Object.keys(sessionStorage).filter((k) => k.includes(":fd:"))`);
const text = () => t.ev("document.body.innerText");

try {
  await load();
  console.log("1. Cài đặt → Tài khoản: hướng dẫn cho Synchro");
  const INS = "#app textarea";
  await go("set", "Account");
  ok((await val(INS)) === "Gọi tôi là An", "mở ra thấy bản đã lưu", await val(INS));
  await put(INS, "Tôi đang ôn thi THPT");
  await go("set", "Usage"); await go("set", "Account");
  ok((await val(INS)) === "Tôi đang ôn thi THPT", "đổi mục rồi quay lại: chữ vẫn còn", await val(INS));
  await load(); await go("set", "Account");
  ok((await val(INS)) === "Tôi đang ôn thi THPT", "tải lại trang: chữ vẫn còn", await val(INS));
  await t.shot("01-huong-dan");
  ok(await press("Save changes"), "còn nút Lưu");
  await sleep(300);
  ok(me.profile.instructions === "Tôi đang ôn thi THPT" && !(await kept()).length, "lưu xong: hết bản nháp",
    await kept());

  console.log("2. Báo lỗi của người dùng");
  await go("set", "Report a bug");
  await put(".br-form input:not([type=file])", "Nút Gửi đứng im");
  await put(".br-form textarea", "Bấm mãi không gửi được");
  await t.ev(`(() => { const d = new DataTransfer(); d.items.add(new File(["x"], "a.png", { type: "image/png" }));
    const i = document.querySelector(".br-form input[type=file]"); i.files = d.files;
    i.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await sleep(200);
  ok(/ảnh phải đính kèm lại/.test(await text()), "có ảnh: nói trước là ảnh không được giữ");
  await go("set", "Account"); await go("set", "Report a bug");
  ok((await val(".br-form textarea")) === "Bấm mãi không gửi được"
    && (await val(".br-form input:not([type=file])")) === "Nút Gửi đứng im",
    "đổi mục: chữ vẫn còn", await val(".br-form textarea"));
  ok(/Ảnh thì không giữ được/.test(await text()), "quay lại: nhắc đính kèm lại ảnh");
  await t.shot("02-bao-loi");
  await t.ev(`document.querySelector(".br-form").requestSubmit(); 1`); await sleep(500);
  ok(!(await kept()).length, "gửi xong: hết bản nháp", await kept());

  console.log("3. Chủ sở hữu trả lời báo lỗi");
  const openBug = async () => {
    await go("set", "Bug reports"); await has(".bi-row"); await t.ev(`document.querySelector(".bi-row").click(); 1`);
  };
  await openBug(); await put("#app textarea", "Đã tìm ra nguyên nhân"); await go("set", "Account"); await openBug();
  ok((await val("#app textarea")) === "Đã tìm ra nguyên nhân", "mở lại báo lỗi: câu trả lời đang viết vẫn còn",
    await val("#app textarea"));
  await t.shot("03-tra-loi");

  console.log("4. Ghi chú trong Bộ não");
  const EDIT = ".bn-edit textarea, textarea.textarea";
  const edit = () => t.ev(`[...document.querySelectorAll("button")]
    .find((x) => /^Sửa/.test(x.textContent.trim() || x.getAttribute("aria-label") || ""))?.click(); 1`);
  await go("brain", "Kế hoạch"); await t.until(`document.body.innerText.includes("Nội dung đã lưu")`, 8000);
  await edit();
  await put(EDIT, "Đoạn mới đang viết dở");
  await go("brain", "Danh sách"); await t.until(`document.body.innerText.includes("Ghi chú khác")`, 8000);
  ok(!(await t.ev(`!!document.querySelector(${s(EDIT)})`)), "ghi chú khác không bị lẫn bản nháp");
  await go("brain", "Kế hoạch");
  ok((await val(EDIT)) === "Đoạn mới đang viết dở", "quay lại ghi chú: ô sửa và chữ vẫn còn", await val(EDIT));
  await t.shot("04-ghi-chu");
  await press("Lưu"); await sleep(400);
  ok(notes["Kế hoạch"] === "Đoạn mới đang viết dở", "lưu được", notes);

  console.log("5. Speech");
  await go("speech", "tts");
  const TXT = ".sp textarea";
  await put(TXT, "Bài đọc tôi vừa sửa"); await go("speech", "stt"); await has(".sp"); await go("speech", "tts");
  ok((await val(TXT)) === "Bài đọc tôi vừa sửa", "Đọc văn bản: đổi công cụ rồi quay lại vẫn còn bài", await val(TXT));
  await press("Lịch sử"); await press("Dùng lại văn bản và giọng"); await sleep(400);
  ok((await val(TXT)) === LONG, "Dùng lại: đủ văn bản dài", (await val(TXT))?.length);
  await t.shot("05-doc-van-ban");
  // Cột Lịch sử luôn có trong trang Chép lời, kể cả khi đang ở tab Trực tiếp hay Căn lời có sẵn.
  const openT = async () => {
    await press("Lịch sử"); await has(".sp-hitem"); await t.ev(`document.querySelector(".sp-hitem").click(); 1`);
  };
  await go("speech", "stt"); await press("Căn lời có sẵn");
  await openT();
  ok(await has(".sp-spkname input", 4000), "đang ở Căn lời, bấm một bản chép gần đây: bản chép hiện ra");
  await put(".sp-spkname input", "Chị Lan"); await go("none"); await sleep(400);
  ok(items[0].meta.names?.speaker_0 === "Chị Lan", "sửa tên rồi đóng ngay: tên đã được lưu", items[0].meta);
  await go("speech", "stt"); await openT();
  ok((await val(".sp-spkname input")) === "Chị Lan", "mở lại bản chép: vẫn là tên đã đặt",
    await val(".sp-spkname input"));
  await t.shot("06-chep-loi");

  await go("speech", "changer");
  // Tệp WAV 5 giây im lặng: đủ dài để Đổi giọng nhận.
  const choose = async (name) => {
    await has(".sp input[type=file]");
    await t.ev(`(() => {
      const n = 40000, b = new DataView(new ArrayBuffer(44 + n));
      const w = (o, x) => [...x].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
      const u32 = (o, v) => b.setUint32(o, v, true), u16 = (o, v) => b.setUint16(o, v, true);
      w(0, "RIFF"); u32(4, 36 + n); w(8, "WAVEfmt "); u32(16, 16); u16(20, 1); u16(22, 1); u32(24, 8000); u32(28, 8000);
      u16(32, 1); u16(34, 8); w(36, "data"); u32(40, n);
      for (let i = 0; i < n; i++) b.setUint8(44 + i, 128);
      const d = new DataTransfer(); d.items.add(new File([b], ${s(name)}, { type: "audio/wav" }));
      const i = document.querySelector(".sp input[type=file]"); i.files = d.files;
      i.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await t.until(`document.body.innerText.includes(${s(name)})`, 6000);
  };
  const origSrc = () => t.ev(`window.__players.map((a) => a.src).filter((x) => /^blob:/.test(x)).at(-1) ?? null`);
  await choose("ban-mot.wav"); await t.ev(`document.querySelector(".sp-go").click(); 1`);
  await t.until(`document.body.innerText.includes("Bản gốc")`, 8000); await sleep(200);
  const first = await origSrc();
  await choose("ban-hai.wav"); await sleep(200);
  ok(!!first && /Bản gốc/.test(await text()) && await t.ev(`fetch(${s(first)}).then(() => true, () => false)`),
    "Đổi giọng: chọn tệp khác, bản gốc của kết quả cũ vẫn phát được", first);
  await t.shot("07-doi-giong");

  console.log("6. Nhập bộ nhớ");
  const IMP = ".modal textarea";
  const openImp = async () => {
    await go("set", "Brain"); await t.until(`document.body.innerText.includes("Import memory from other")`, 8000);
    await press("Start import");
  };
  await openImp(); await put(IMP, "18 tuổi, thích chơi cờ"); await press("Cancel"); await openImp();
  ok((await val(IMP)) === "18 tuổi, thích chơi cờ", "đóng hộp rồi mở lại: phần đã dán vẫn còn", await val(IMP));
  await press("Add to memory"); await sleep(300); await openImp();
  ok((await val(IMP)) === "", "thêm xong: ô trống lại", await val(IMP));

  console.log("7. Ảnh đại diện");
  const img = () => t.ev(`document.querySelector("#rail img")?.getAttribute("src") ?? null`);
  await t.ev(`localStorage.setItem("u:U1:p:avatar", JSON.stringify("data:image/png;base64,CU")); 1`);
  await load();
  await t.ev(`window.setMe({ avatar: "/anh-may-khac.png" }); 1`); await sleep(150);
  ok((await img()) === "/anh-may-khac.png", "đổi ảnh ở máy khác: máy này theo ảnh mới, không giữ bản sao cũ",
    await img());
  const drop = async () => {
    await go("avatar"); await has(".av-edit"); await t.ev(`document.querySelector(".av-edit").click(); 1`);
      await sleep(300);
    return press("Xóa ảnh hiện tại");
  };
  avatarDown = true; await t.ev("window.__say = []; 1");
  ok(await drop(), "bấm được Xóa ảnh hiện tại"); await sleep(400);
  ok((await img()) === "/anh-may-khac.png", "máy chủ không lưu được: ảnh cũ trở lại", await img());
  ok((await t.ev("window.__say.length")) > 0, "và có báo lý do", await t.ev("window.__say"));
  avatarDown = false; await drop(); await sleep(400);
  ok((await img()) === null, "lưu được: ảnh đã xóa", await img());

  console.log("8. Đường dẫn xác minh email đã hết hạn");
  await go("verify"); await t.until(`document.body.innerText.includes("Đường dẫn đã hết hiệu lực")`, 8000);
  const ways = await t.ev(`[...document.querySelectorAll("#app a")].map((a) => a.getAttribute("href"))`);
  ok(ways.includes("/reset") && !/đăng nhập rồi gửi lại/i.test(await text()),
    "chỉ sang đặt lại mật khẩu, không bảo đăng nhập (chưa xác minh thì không đăng nhập được)", ways);
  await t.shot("08-xac-minh");
  ok(!t.logs.length, "không có lỗi JavaScript", t.logs.slice(0, 3));
} catch (e) { ok(false, "bài kiểm chạy hết", String(e?.stack ?? e)); } finally {
  t.close(); server.close(); bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
