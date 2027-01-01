// Synchro tự theo ElevenLabs, phía máy chủ: đọc nguồn, giữ bản cũ khi nguồn hỏng, lưu trữ, khóa giữa hai tiến trình,
// lời từ chối, giá đo được, đổi gói, thông báo và quyền xem công cụ mới. Không máy chủ, không mạng.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { answerFeed, newFeed, speechModel } from "../lib/elevenfeed.mjs";
import { loadTs } from "../lib/ts.mjs";

let bad = 0, n = 0;
const ok = (c, name, x = "") => { n++; if (!c) { bad++;
  console.log(`  ✗ ${name} — ${JSON.stringify(x)?.slice(0, 500)}`); } };
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-follow-"));
Object.assign(process.env, { DATA_KEY: "follow-key", ELEVENLABS_API_KEY: "khoa-thu", MCP_ALLOW_PRIVATE: "1",
  ADMIN_EMAILS: "chu@synchro.test" });
delete process.env.APP_URL;
let feed = newFeed(), down = false;
const asked = [];
globalThis.fetch = async (url, init = {}) => {
  asked.push({ url: String(url), key: new Headers(init.headers).get("xi-api-key"), redirect: init.redirect });
  if (down) throw new TypeError("fetch failed");
  const r = answerFeed(feed, String(url));
  if (!r) throw new Error(`đích lạ: ${url}`);
  return r;
};
const { speechfollow: F, authstore: A } = await loadTs(["speechfollow", "authstore"], { lazy: true });
const db = A.db(), HOUR = 3_600_000;
db.prepare("INSERT INTO users (id, email, name, role, status, created_at, email_verified) VALUES (?,?,?,?,?,?,1)")
  .run("u_admin", "chu@synchro.test", "Chủ", "admin", "active", Date.now());
const real = Date.now;
/** Đi tới tương lai: mọi quy tắc theo giờ của máy chủ đọc Date.now. */
let shift = 0;
Date.now = () => real() + shift;
const later = (h) => { shift += h * HOUR; };
const both = ["fast", "slow"];
const ids = (k, o) => F.catalog(o).tools[k].models.map((m) => m.id);
const notices = () => db.prepare("SELECT title, text, link FROM notices ORDER BY rowid").all();
// Thông báo được ghi sau lượt đọc; lần đầu còn phải nạp mô-đun tác vụ nên chờ lâu hơn.
let warm = false;
const nap = async () => {
  for (let i = 0; i < (warm ? 3 : 500) && (warm || !notices().length);
    i++) await new Promise((r) => { setTimeout(r, 20); });
  warm = true;
};
const kept = () => JSON.parse(A.getSetting("speech_follow_kept", "{}"));

// 1. chưa đọc được lần nào
down = true;
await F.check(both, 0);
let cat = F.catalog();
ok(cat.tools.tts.def === "eleven_v4" && cat.tools.stt.def === "scribe_v3" && cat.checkedAt === null,
  "mất mạng: danh mục dựng sẵn", cat.tools.tts);
ok(cat.tools.changer.extras.length === 2 && cat.tools.tts.formats.length > 4, "có sẵn tùy chọn và định dạng");
ok(F.useModel("tts", "eleven_v4").model.id === "eleven_v4", "mọi công cụ vẫn dùng được");
await new Promise((r) => { setTimeout(r, 200); });
ok(notices().length === 0, "chưa có thông báo nào", notices());

// 2. lần đọc đầu
down = false;
asked.length = 0;
let r = await F.check(both, 0);
cat = F.catalog({ admin: true });
ok(r.changed && cat.checkedAt > 0 && cat.rev > 0, "đọc được: số bản tăng", cat.rev);
ok(asked.filter((x) => x.key).every((x) => x.url === "https://api.elevenlabs.io/v1/models")
  && asked.filter((x) => x.key).length === 1, "khóa chỉ gửi tới máy chủ API, ba nguồn công khai không có khóa", asked);
ok(cat.tools.stt.models.find((m) => m.id === "scribe_v3").isNew && !cat.tools.tts.models.find((m) =>
  m.id === "eleven_v3").isNew, "mới với người dùng thì có dấu, đồ cũ thì không");
await nap();
ok(notices().length === 1 && notices()[0].title.startsWith("ElevenLabs có thay đổi: ") && notices()[0].link
  === "speech:changes" && notices()[0].text.split("\n").length <= 12, "đúng một thông báo gọn", notices());
ok(JSON.stringify(JSON.parse(A.getSetting("speech_follow", ""))).length < 150_000, "sổ nhỏ hơn 150 KB",
  A.getSetting("speech_follow", "").length);

// 3. đọc lại mà không có gì đổi
const rev = F.followRev();
r = await F.check(both, 0);
await nap();
ok(!r.changed && F.followRev() === rev && notices().length === 1, "không đổi gì: giữ số bản, không báo", F.followRev());
feed.reads.models = 0;
await F.check(["fast"], 60_000);
ok(feed.reads.models === 0, "vừa đọc xong thì không đọc nữa");
await Promise.all([F.check(["fast"], 0), F.check(["fast"], 0), F.check(["fast"], 0)]);
ok(feed.reads.models === 1, "gọi cùng lúc dùng chung một lượt", feed.reads);

// 10, 11. nguồn hỏng đủ kiểu: danh mục không đổi, nguồn khác vẫn vào
feed.bad = {};
const page = (s, o) => () => new Response(s, o);
const broken = { "mất mạng": () => { throw new TypeError("fetch failed"); }, "trống": page(""),
  "HTML": page("<html>lỗi</html>"),
  "lỗi 500": page("x", { status: 500 }), "chuyển hướng": page(null, { status: 302,
    headers: { location: "https://evil.example/" } }),
  "quá lớn": page("x", { headers: { "content-length": "99999999" } }) };
for (const k of ["models", "spec", "docs", "live"]) for (const [name, f] of Object.entries(broken)) {
  const before = JSON.stringify([F.catalog({ admin: true }).tools, F.catalog({ admin: true }).more]);
  feed.bad = { [k]: f };
  await F.check(both, 0);
  ok(JSON.stringify([F.catalog({ admin: true }).tools, F.catalog({ admin: true }).more]) === before,
    `${k} ${name}: giữ nguyên danh mục`);
  const s = F.adminView().sources;
  ok(!s.find((x) => x.key === k).ok && s.filter((x) => !x.ok).length === 1, `${k} ${name}: chỉ nguồn đó báo lỗi`, s);
}
ok(!asked.some((x) => x.url.includes("evil")), "không đi theo chuyển hướng");
feed.bad = {};
feed.models = feed.models.slice(0, 2);
await F.check(["fast"], 0);
ok(ids("tts").length === 5, "đột nhiên mất hơn một nửa: giữ bản cũ", ids("tts"));
feed = newFeed();
await F.check(both, 0);
ok(F.adminView().sources.every((s) => s.ok), "nguồn trở lại: hết báo lỗi");
await nap();
let had = notices().length;
feed.bad = { docs: broken["lỗi 500"] };
await F.check(["slow"], 0); later(25); await F.check(["slow"], 0); await F.check(["slow"], 0);
await nap();
ok(notices().length === had + 1 && /nguồn chưa đọc được/.test(notices().at(-1).title),
  "hỏng quá 24 giờ: báo đúng một lần", notices().slice(had));
feed.bad = {};

// 3. model mới, 6. bị từ chối, giá đo được
feed.models.push(speechModel("eleven_v5", "Eleven v5", { model_rates: { character_cost_multiplier: 0.3 } }));
await F.check(["fast"], 0);
await nap();
ok(ids("tts").includes("eleven_v5") && F.catalog().tools.tts.def === "eleven_v4",
  "model mới vào đúng chỗ, chưa là mặc định", F.catalog().tools.tts.def);
ok(/1 model mới/.test(notices().at(-1).title), "báo model mới", notices().at(-1));
later(49); await F.check(["fast"], 0);
ok(F.catalog().tools.tts.def === "eleven_v5", "sau 48 giờ, rẻ hơn: thành mặc định", F.catalog().tools.tts.def);
F.refuse("model:eleven_v5", { why: "refused" });
let u = F.useModel("tts", "eleven_v5");
ok(u.model.id === "eleven_v4" && u.swap.why === "refused" && F.useModel("tts").model.id === "eleven_v4",
  "bị từ chối: bản trước trả lời thay", u);
later(25);
ok(F.useModel("tts", "eleven_v5").model.id === "eleven_v5", "qua 24 giờ thì thử lại");
for (const c of [21, 20, 20, 21, 20]) F.learnCost("tts", "eleven_v5", c, 100);
ok(F.catalog().tools.tts.models.find((m) => m.id === "eleven_v5").cost.from === "measured",
  "giá đo được thay hệ số của hãng", F.catalog().tools.tts.models[0]);
const v4 = () => F.costFor("tts", "eleven_v4").credits, was = v4();
for (const [c, n] of [[14, 35], [11, 26], [29, 71], [12, 31], [14, 35]]) F.learnCost("tts", "eleven_v4", c, n);
ok(was === 0.4 && v4() === 0.4, "câu ngắn bị làm tròn không kéo giá lệch", v4());
for (let i = 0; i < 5; i++) F.learnCost("tts", "eleven_v4", 50, 100);
ok(v4() === 0.5, "giá đổi thật thì vẫn học", v4());
for (let i = 0; i < 5; i++) F.learnCost("tts", "eleven_v4", 40, 100);
F.learnCost("sfx", "eleven_text_to_sound_v3", 3, 1);
ok(!kept().costs["sfx:eleven_text_to_sound_v3"], "số quá nhỏ thì không học");

// 19. định dạng và tham số bị từ chối: đúng thứ đó thôi
F.refuse("format:tts:mp3_44100_192", { why: "refused" });
ok(!F.catalog().tools.tts.formats.some((f) => f.id === "mp3_44100_192") && F.catalog().tools.music.formats.some((f) =>
  f.id === "mp3_44100_192"), "định dạng bị từ chối chỉ mất ở công cụ đó");
F.refuse("param:changer:eleven_voice_changer_v2:pitch_shift_semitones", { why: "refused" });
ok(!F.catalog().tools.changer.extras.some((c) => c.name === "pitch_shift_semitones"
  && (!c.models || c.models.includes("eleven_voice_changer_v2"))), "tham số bị từ chối ẩn với model đó");

// 21. đổi gói
F.notePlan("free", 10_000);
ok(F.catalog().tools.tts.formats.find((f) => f.id === "wav_44100").need === "Pro"
  && F.catalog().tools.tts.models.find((m) =>
  m.id === "eleven_v4").maxChars === 2500, "gói Free: định dạng cần gói cao hơn, giới hạn của Free",
    F.catalog().tools.tts.formats);
await nap();
had = notices().length;
ok(F.notePlan("pro", 500_000), "nhận ra đã đổi gói");
await nap();
ok(!F.catalog().tools.tts.formats.some((f) => f.need)
  && F.catalog().tools.tts.formats.some((f) => f.id === "mp3_44100_192"),
  "gói Pro: mở hết, quên lời từ chối cũ", F.catalog().tools.tts.formats);
ok(/1 gói mới/.test(notices().at(-1).title) && /Free → Pro/.test(notices().at(-1).text) && notices().length === had + 1,
  "báo gói mới", notices().at(-1));
ok(!F.notePlan("pro", 500_000), "đọc lại cùng gói: không làm gì");

// 24. công cụ mới: quản trị viên trước
const wm = "content-provenance-watermark";
ok(F.catalog({ admin: true }).more.some((t) => t.id === wm && t.adminOnly) && !F.catalog().more.length,
  "công cụ mới chỉ quản trị viên thấy", F.catalog({ admin: true }).more.map((t) => t.id));
ok(F.moreDesc(wm, false) === "off" && F.moreDesc("khong-co", true) === "unknown"
  && F.moreDesc("lipsync", false) === "off", "người thường không chạy được; mã lạ là không có");
ok(F.setTool(wm, "open", "Kiểm tra dấu <b>AI</b>") && F.catalog().more[0].name === "Kiểm tra dấu AI",
  "mở cho mọi người, tên chỉ là chữ thường", F.catalog().more);
F.setTool(wm, "off");
ok(!F.catalog({ admin: true }).more.some((x) => x.id === wm) && F.moreDesc(wm, true) === "off",
  "tắt thì quản trị viên cũng không chạy được");
// Kết quả của Khớp môi nằm ở nơi chưa được duyệt (LINK_PREFIXES rỗng): chỉ liệt kê, không ai chạy hay mở được.
const lips = F.adminView().tools.find((t) => t.id === "lipsync");
ok(!F.LINK_PREFIXES.length && lips.state === "listed" && lips.why && !F.setTool("lipsync", "open")
  && !F.catalog({ admin: true }).more.some((t) => t.id === "lipsync"), "Khớp môi: liệt kê kèm lý do", lips);
F.setTool(wm, "admin");
delete feed.spec.paths["/v1/content-provenance/watermark"];
for (let i = 0; i < 3; i++) { await F.check(["slow"], 0); later(7); }
ok(!F.catalog({ admin: true }).more.length && F.adminView().tools.find((t) => t.id === wm).state === "gone",
  "hãng bỏ: thành đã bỏ", F.adminView().tools.find((t) => t.id === wm));

// quản trị: ghim, chặn
ok(F.pinDefault("tts", "eleven_v3") && F.catalog().tools.tts.def === "eleven_v3" && !F.pinDefault("tts", "khong_co_v1"),
  "ghim mặc định");
F.pinDefault("tts", null);
ok(F.blockModel("eleven_v5", true) && !ids("tts").includes("eleven_v5") && F.useModel("tts",
  "eleven_v5").swap?.toId === "eleven_v4", "chặn model", F.useModel("tts", "eleven_v5"));
ok(!F.blockModel("la_hoac_v9", true), "không chặn được model lạ");
F.blockModel("eleven_v5", false);
ok(F.adminView().state.unseen > 0, "có thay đổi chưa xem"); F.markSeen();
ok(F.adminView().state.unseen === 0, "xem rồi thì hết dấu");

// 12. hai tiến trình: tiến trình kia giữ khóa thì chờ, chết thì hết hạn
const lease = (o) => A.setSetting("speech_follow_lease", JSON.stringify(o));
lease({ by: "tiến trình khác", until: Date.now() + 60_000 });
feed.reads.models = 0;
const waits = F.check(["fast"], 0);
await nap();
A.setSetting("speech_follow_ver", String(F.followRev() + 1));
lease({ until: 0 });
ok((await waits).changed && feed.reads.models === 0, "tiến trình kia đang đọc: chờ và dùng kết quả của nó", feed.reads);
lease({ by: "tiến trình đã chết", until: Date.now() - 1 });
await F.check(["fast"], 0);
ok(feed.reads.models === 1, "khóa quá hạn thì lấy được");

// A4. bản dịch chỉ được là chữ thường
const V = (a, src = ["Pitch", "Speed"]) => F.vetted(src, a);
ok(V('["Cao độ","Tốc độ"]').Pitch === "Cao độ" && V('```json\n["Cao độ","Tốc độ"]\n```').Speed === "Tốc độ",
  "nhận bản dịch");
ok(!Object.keys(V('["một"]')).length && !Object.keys(V("xin lỗi")).length && !V('["<img src=x>","Tốc độ"]').Pitch
  && !V('["xem https://evil.example","b"]').Pitch && !V(`["${"dài ".repeat(60)}","b"]`).Pitch, "bỏ bản dịch lạ");

console.log(`speech-follow-server: ${n - bad} đạt, ${bad} lỗi`);
process.exit(bad ? 1 : 0);
