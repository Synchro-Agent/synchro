// Tên gọi tắt của gói Claude (opus, sonnet…) theo model mà bản Claude Code đang cài thật sự chạy (không cần dev:mock).
// CLI giả lập đóng vai bản cũ (5.5) và bản mới (5.6), không gọi hãng nào. Kiểm:
// 1. Đọc mã model trong tệp chạy: mã nằm vắt qua hai khúc, mã dính chuỗi kế bên, bản chụp theo ngày, mã lạc.
// 2. Bộ chọn hiện 5.5 khi CLI chạy 5.5, dù khóa API đã có 5.6; đọc tệp hỏng thì tên chung, không bịa số.
// 3. Khóa API có model mới: hẹn cập nhật sớm, tôn trọng nút tắt, bản chưa biết model thì không đổi sang, không tải
//    lại.
//    Bản kế tiếp đủ tuổi lúc nào thì thử lại lúc đó, không chờ trọn một ngày.
// 4. Cập nhật xong: gói hiện 5.6 với nhãn Mới, quản trị viên được báo một lần, hẹn sớm được bỏ, lịch tuần giữ nguyên.
// 5. Bản sớm hỏng thì bản cũ chạy tiếp, chỉ báo một lần.
import fs from "node:fs";
import http from "node:http";
import { register } from "node:module";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

// Mã máy chủ nạp chậm bằng import("./x") không đuôi: chỉ cho Node tệp .mjs đã dịch cạnh đó.
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, next) {
  try { return await next(s, c); } catch (e) { if (/^\\.{1,2}\\//.test(s)) return next(s + ".mjs", c); throw e; }
}`)}`);
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "synchro-alias-")));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin"), DATA = path.join(tmp, "data");
const SRC = path.join(tmp, "src");
Object.assign(process.env, {
  DATA_DIR: DATA, SYNCHRO_ENGINE_HOME: HOME, SYNCHRO_ENGINE_USER: "", DATA_KEY: "alias-test",
  ADMIN_EMAILS: "owner@alias.test", SYNCHRO_CLI_UPDATE_SOURCE: SRC,
});
for (const k of ["SYNCHRO_ENGINE_BWRAP", "SYNCHRO_CLI_AUTOUPDATE", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) {
  delete process.env[k];
}
/** Đặt CLI giả lập vào một thư mục; edit sửa mã của claude (số phiên bản, model mà tên gọi tắt trỏ tới). */
function install(dir, edit = (s) => s) {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync("tools/mock-cli")) {
    fs.copyFileSync(path.join("tools/mock-cli", f), path.join(dir, f));
    fs.chmodSync(path.join(dir, f), 0o755);
  }
  fs.writeFileSync(path.join(dir, "mock-cli.json"), JSON.stringify({ base: "http://127.0.0.1:9" }));
  const f = path.join(dir, "claude");
  fs.writeFileSync(f, edit(fs.readFileSync(f, "utf8")));
}
const release = (v, edit) => {
  install(path.join(SRC, "claude", v), (s) => edit(s.replaceAll("2.1.310", v)));
  fs.writeFileSync(path.join(SRC, "claude", "latest"), v);
};
const to56 = (s) => s.replaceAll("claude-opus-5-5", "claude-opus-5-6")
  .replaceAll("claude-sonnet-5-5", "claude-sonnet-5-6");
install(BIN);
fs.mkdirSync(path.join(DATA, "engine-tokens"), { recursive: true });

const M = await loadTs(["ai/climodels", "ai/cliupdate", "ai/cli_auth", "ai/subs", "authstore", "tasks", "modelreg",
  "providers", "modelslist", "shared/i18n-models"]);
const { "ai/climodels": C, "ai/cliupdate": CU, "ai/subs": S, authstore: AS, modelreg: G, modelslist: ML } = M;
const D = AS.db(), DAY = 86_400_000;
const wait = async (f, ms = 20_000) => {
  for (const t = Date.now(); Date.now() - t < ms; await new Promise((r) => setTimeout(r, 50))) {
    if (await f()) return true;
  }
  return false;
};

try {
  console.log("1. Đọc mã model trong tệp chạy");
  {
    const f = path.join(tmp, "bin.dat"), junk = Buffer.alloc(5000, 0x90);
    const put = (...parts) => fs.writeFileSync(f, Buffer.concat(parts.flatMap((p) => [junk, Buffer.from(p)])));
    put("claude-opus-5-5us.anthropic.claude-opus-5-5", "claude-opus-5-6tier", "claude-opus-5-6",
      "claude-sonnet-4-20250514", "claude-sonnet-4-20250514", "claude-sonnet-5-5", "claude-sonnet-5-5",
      "claude-haiku-5-512", "claude-haiku-5-5",
      "claude-haiku-5-5", "claude-fable-5-2", "claude-code-20250219", "claude-opus-9-9");
    const want = { fable: "claude-fable-5-2", opus: "claude-opus-5-6", sonnet: "claude-sonnet-5-5",
      haiku: "claude-haiku-5-5" };
    const same = (x) => JSON.stringify(x) === JSON.stringify(want);
    const got = await C.scanClaudeIds(f);
    ok(same(got), "mới nhất mỗi dòng; mã chỉ thấy một lần không thắng mã thấy nhiều lần", got);
    const cuts = [];
    for (const n of [65, 97, 128, 1000, 5003, 5010]) if (!same(await C.scanClaudeIds(f, n))) cuts.push(n);
    ok(!cuts.length, "cắt khúc ở đâu cũng ra cùng kết quả", cuts);
    put("không có gì");
    ok(await C.scanClaudeIds(f) === null, "không có mã nào: null, không đoán");
    const none = await C.claudeIdsOf(path.join(tmp, "khong-co"), "9.9.9");
    ok(none === null && C.knownClaudeIds("9.9.9") === undefined, "tệp không đọc được: null, không nhớ kết quả hỏng");
  }

  const owner = AS.createUser({ email: "owner@alias.test", name: "O", verified: true });
  const login = path.join(HOME, "logins", "claude", owner.id);
  fs.mkdirSync(login, { recursive: true, mode: 0o700 });
  const env = M["ai/cli_auth"];
  fs.writeFileSync(path.join(DATA, "engine-tokens", `claude-${owner.id}.login`), "1");
  for (const d of [login, path.join(login, ".claude")]) {
    fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, ".mock-login"), "1");
  }
  env.forget("claude", owner.id);
  const api = (ids, x = {}) => G.syncListed("anthropic", "anthropic", ids.map((id) => ({ id, name: id, ...x })));
  const plan = async () => (await S.planModelsFor("claude", AS.getUser(owner.id)))?.map((m) => m.name).join(", ");
  const picker = async () => (await ML.modelsFor(AS.getUser(owner.id))).providers
    .find((p) => p.id === "anthropic");
  const st = () => JSON.parse(AS.getSetting("cli_update", "{}"));
  const notes = () => D.prepare("SELECT title, text FROM notices WHERE owner = ? ORDER BY at, rowid").all(owner.id);
  const now55 = "Claude Fable 5.1, Claude Opus 5.5, Claude Sonnet 5.5, Claude Haiku 5.5";

  console.log("2. Tên theo bản CLI đang cài");
  {
    api(["claude-opus-5-5", "claude-sonnet-5-5"]);
    await G.discoverModels("timer");
    ok(await plan() === now55, "tên lấy từ tệp chạy khi chưa có lượt chat nào", await plan());
    ok(!notes().length && !G.isNewModel("sub-claude/opus") && !st().early, "danh sách nền: không báo, không hẹn",
      notes());
    api(["claude-opus-5-5", "claude-sonnet-5-5", "claude-opus-5-6", "claude-sonnet-5-6"]);
    D.prepare("UPDATE model_registry SET status = 'active', notified = 1 WHERE provider = 'anthropic'").run();
    S.forgetAllSubModels("claude");
    ok(await plan() === now55, "khóa API đã có 5.6, CLI vẫn chạy 5.5: hiện 5.5", await plan());
    const p = await picker();
    ok(p?.models.every((m) => !m.isNew && !("real" in m)), "không có nhãn Mới sai, không gửi trường nội bộ", p?.models);
  }

  console.log("3. Hẹn cập nhật sớm");
  {
    AS.setSetting("cli_update", JSON.stringify({ ...st(), on: false }));
    globalThis.__synchroCliUpdate.st = null;
    ok(!(await CU.wantClaudeModels(["claude-opus-5-6"])).length && !st().early, "đã tắt tự cập nhật: không hẹn");
    AS.setSetting("cli_update", JSON.stringify({ ...st(), on: true, nextAt: Date.now() + 6 * DAY, lastRun: 5 }));
    globalThis.__synchroCliUpdate.st = null;
    ok(!(await CU.wantClaudeModels(["claude-opus-5-5", "claude-opus-5", "claude-opus-6-preview"])).length,
      "model cũ, bằng hoặc bản xem trước: không hẹn");
    await G.discoverModels("timer");
    const e = st().early, in5 = e?.at - Date.now();
    ok(e?.want.join() === "claude-opus-5-6,claude-sonnet-5-6" && in5 > 0 && in5 < 10 * 60_000,
      "sổ model thấy 5.6: hẹn trong vài phút", e);
    const v = await CU.cliUpdateView();
    ok(v.early?.at === e.at && v.early.models.join() === "Claude Opus 5.6,Claude Sonnet 5.6",
      "trang Cập nhật CLI có giờ hẹn và tên model", v.early);
    CU.setAutoUpdate(false);
    ok((await CU.cliUpdateView()).early === null, "tắt tự cập nhật: trang không còn báo hẹn sớm");
    CU.setAutoUpdate(true);
    ok((await CU.cliUpdateView()).early?.at === e.at, "bật lại: vẫn giờ hẹn cũ");
    release("2.1.350", (s) => s);
    const before = fs.realpathSync(path.join(BIN, "claude"));
    const [r] = await CU.runUpdate("early", "claude");
    ok(r.outcome === "skipped" && fs.realpathSync(path.join(BIN, "claude")) === before && !notes().length,
      "bản mới vẫn chưa biết 5.6: không đổi sang, không làm phiền quản trị viên", r);
    ok(st().early.tried === "2.1.350" && st().early.at - Date.now() > 23 * 3_600_000, "nhớ bản đã thử, mai thử lại",
      st().early);
    fs.rmSync(path.join(SRC, "claude", "2.1.350"), { recursive: true });
    const [again] = await CU.runUpdate("early", "claude");
    ok(again.outcome === "skipped", "ngày sau vẫn bản đó: không tải lại", again);
    ok(st().lastRun === 5 && st().nextAt > Date.now() + 5 * DAY && !st().clis.claude?.last,
      "lịch hằng tuần giữ nguyên", st());
  }

  console.log("3b. Thử lại ngay khi bản kế tiếp đủ tuổi");
  {
    const HOUR = 3_600_000, now = Date.now(), iso = (h) => new Date(now + h * HOUR).toISOString();
    const time = { created: iso(-99), modified: iso(0), "2.1.350": iso(-60), "2.1.354": iso(-22), "2.1.355": iso(-11),
      "2.1.356-beta.1": iso(-23.9), "2.1.357": iso(-23.5) };
    const at = (than, since, latest = "2.1.355") => {
      const v = CU.nextRipe(time, latest, than, since, DAY);
      return v === null ? null : Math.round((v - now) / HOUR);
    };
    ok(at("2.1.350", now) === 2, "bản gần đủ tuổi nhất, bỏ bản thử và bản vượt thẻ latest", at("2.1.350", now));
    ok(at("2.1.354", now) === 13, "bản đã thử không tính lại", at("2.1.354", now));
    ok(at("2.1.350", now + 3 * HOUR) === 13, "bản đủ tuổi trước lần thử gần nhất: không thử lại liên tục");
    ok(at("2.1.355", now) === null, "không có bản mới hơn: giữ lịch mỗi ngày");

    // Kho npm giả: chỉ có danh sách bản, tải gói về thì lỗi 404 (bản đã đủ tuổi cài không được).
    let views = 0, base = "", down = false;
    const reg = http.createServer((q, r) => {
      if (down || !/claude-code$/.test(decodeURIComponent(q.url))) return void r.writeHead(404).end("{}");
      views++;
      r.writeHead(200, { "content-type": "application/json" });
      r.end(JSON.stringify({ name: "@anthropic-ai/claude-code", "dist-tags": { latest: "2.1.355" }, time,
        versions: Object.fromEntries(["2.1.350", "2.1.354", "2.1.355"].map((v) => [v,
          { name: "@anthropic-ai/claude-code", version: v, dist: { tarball: `${base}x.tgz` } }])) }));
    });
    await new Promise((r) => reg.listen(0, "127.0.0.1", r));
    delete process.env.SYNCHRO_CLI_UPDATE_SOURCE;
    process.env.SYNCHRO_NPM_REGISTRY = base = `http://127.0.0.1:${reg.address().port}/`;
    const hours = () => (st().early.at - Date.now()) / HOUR;
    const reload = (early) => {
      AS.setSetting("cli_update", JSON.stringify({ ...st(), early: { ...st().early, ...early } }));
      globalThis.__synchroCliUpdate.st = null;
    };
    const want = ["claude-opus-5-6", "claude-sonnet-5-6"];
    // Trạng thái của bản Synchro trước: chưa có mốc last, hẹn sau trọn một ngày.
    reload({ last: undefined, tried: "2.1.350", at: now + 23 * HOUR });
    await CU.wantClaudeModels(want);
    ok(Math.abs(hours() - 2) < 0.1, "hẹn cũ còn xa: kéo về lúc 2.1.354 đủ 24 giờ", [hours(), views]);
    time["2.1.354"] = iso(-25);
    reload({ last: now - 2 * HOUR, at: now + 22 * HOUR });
    await CU.wantClaudeModels(want);
    ok(hours() > 0 && hours() < 0.2, "bản vừa đủ tuổi sau lần thử trước: chạy trong vài phút", hours());
    const [r] = await CU.runUpdate("early", "claude");
    ok(r.outcome === "failed" && r.to === "2.1.354" && Math.abs(hours() - 13) < 0.1,
      "cài hỏng: không thử lại bản đó ngay, hẹn tới bản kế tiếp", [r, hours()]);
    reload({ at: now + 22 * HOUR });
    down = true;
    await CU.wantClaudeModels(want);
    ok(Math.abs(hours() - 22) < 0.1, "không đọc được kho npm: giữ nguyên lịch", hours());
    // Kho npm hỏng đúng lúc chạy: chưa thử bản nào nên kho sống lại là hẹn lại ngay, không chờ trọn một ngày.
    for (const last of [now - 2 * HOUR, undefined]) {
      down = true;
      reload({ last, at: now });
      const [x] = await CU.runUpdate("early", "claude");
      const kept = hours();
      down = false;
      await CU.wantClaudeModels(want);
      ok(x.outcome === "failed" && !x.to && kept > 23 && hours() > 0 && hours() < 0.2,
        `kho npm hỏng lúc chạy (${last ? "đã từng thử" : "lần đầu"}): sống lại thì hẹn trong vài phút`,
        [x, kept, hours()]);
    }
    reg.close();
    delete process.env.SYNCHRO_NPM_REGISTRY;
    process.env.SYNCHRO_CLI_UPDATE_SOURCE = SRC;
    D.prepare("DELETE FROM notices").run();
    reload({ told: undefined });
  }

  console.log("4. Bản biết model mới nhưng hỏng");
  {
    release("2.1.353", (s) => to56(s).replace('a[1] === "status") {', 'a[1] === "status") { process.exit(3);'));
    const [r] = await CU.runUpdate("early", "claude");
    await CU.runUpdate("early", "claude");
    ok(r.outcome === "smoke_failed" && notes().length === 1, "kiểm tra đăng nhập hỏng: bản cũ chạy tiếp, báo một lần",
      [r, notes()]);
    ok(await plan() === now55, "tên vẫn là 5.5", await plan());
  }

  console.log("5. Cập nhật xong");
  {
    D.prepare("DELETE FROM notices").run();
    release("2.1.354", to56);
    const [r] = await CU.runUpdate("early", "claude");
    ok(r.outcome === "updated", "đổi sang bản biết 5.6", r);
    ok(await wait(() => notes().length >= 2 && !st().early), "sổ model dò lại ngay, hẹn sớm được bỏ",
      [notes(), st().early]);
    ok((await CU.cliUpdateView()).early === null, "trang Cập nhật CLI thôi báo hẹn sớm");
    const p = await picker(), by = Object.fromEntries((p?.models ?? []).map((m) => [m.id, m]));
    ok(by.opus?.name === "Claude Opus 5.6" && by.sonnet?.name === "Claude Sonnet 5.6"
      && by.opus.isNew && by.sonnet.isNew,
      "gói hiện Opus 5.6, Sonnet 5.6 với nhãn Mới", p?.models);
    ok(by.haiku && !by.haiku.isNew && !by.fable.isNew, "Haiku, Fable không đổi: không có nhãn Mới", p?.models);
    const n = notes();
    ok(n.some((x) => /sớm hơn lịch hằng tuần/.test(x.text) && /Opus 5\.6/.test(x.text)), "báo vì sao cập nhật sớm", n);
    const add = n.find((x) => x.title.startsWith("Synchro đã thêm model mới"));
    ok(/Claude Opus 5\.6/.test(add?.title) && /Claude Sonnet 5\.6/.test(add?.title) && !/Haiku/.test(add?.title),
      "báo model mới của gói", n);
    const rule = M["shared/i18n-models"].MODELS_RULES_EN.find(([re]) => re.test(add?.text ?? ""));
    ok(rule && !/[ăâđêôơư]/i.test(rule[1](add.text.match(rule[0]))), "lời báo có bản tiếng Anh", add);
    await G.discoverModels("timer");
    ok(notes().length === n.length, "lượt dò sau không báo lại", notes());
    // Một thành viên vẫn được phục vụ Opus 5.5: tên và nhãn theo đúng model của họ.
    ok(!G.regMark("sub-claude/opus", "claude-opus-5-5").isNew && G.regMark("sub-claude/opus", "claude-opus-5-6").isNew,
      "nhãn Mới theo model thật, không theo tên gọi tắt");
  }

  console.log("6. Trả về bản trước");
  {
    await CU.rollback("claude", "thử", "owner");
    await G.discoverModels("timer");
    ok(await plan() === now55, "tên quay lại 5.5 theo bản đang chạy", await plan());
    const p = await picker();
    ok(p?.models.every((m) => !m.isNew), "hết nhãn Mới", p?.models);
  }
} catch (e) { ok(false, "bài thử chạy trọn", e.stack); } finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
