// Tiến trình daemon Prism của một tài khoản (server/codeprism.ts + server/prismdaemon.mjs), không cần trang:
//   1. bản cài của tài khoản: config.json lần đầu = createFreshInstallConfig() của upstream + hiệu ứng mở sẵn, đã tắt
//      thì giữ tắt; thư mục nhà của tiến trình là <thư mục cài>/home (dữ liệu upstream ghi theo os.homedir() là của
//      riêng tài khoản);
//   2. chuyển cấu hình cũ trong trình duyệt: chỉ khóa hợp lệ theo validateConfigEntry của upstream được ghi, khóa lạ /
//      giá trị sai bị từ chối và báo lại;
//   3. hai tài khoản có hai tiến trình, hai thư mục nhà;
//   4. dừng thì tiến trình thoát; cây vendored không có tệp mới.
// Hành vi trong trang (Dock, binding, hai cửa sổ) do tests/prism-host/run.mjs so với daemon gốc trên replica.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 600));
};
const alive = (pid) => {
  try { process.kill(pid, 0); return true; }
  // ESRCH: tiến trình không còn; EPERM: còn nhưng không có quyền gửi tín hiệu.
  catch (e) { return e.code === "EPERM"; }
};

const { "server/prismtransport": T, "server/drain": D } = await loadTs(["server/prismtransport", "server/drain"]);
const TREE = path.resolve("vendor/obsidian-prism");
const { createFreshInstallConfig, validateConfigEntry } =
  createRequire(path.join(TREE, "cdp.js"))("./src/config/schema.cjs");
const vendorBefore = fs.readdirSync(TREE).sort().join();
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "prism-daemon-")));
const pids = [];
// Chỗ bộ cài upstream đặt plugin trong thư mục nhà.
const inst = (x) => path.join(x.acctDir, "home", ".gemini", "config", "plugins", "obsidian-prism");

try {
  console.log("1. bản cài của tài khoản");
  const a = { uid: "u-daemon-a", acctDir: path.join(tmp, "a") };
  await T.hostFor({ ...a, localeHint: "en-US", tree: TREE });
  const st = await T.transportState(a.uid);
  pids.push(st?.daemon?.pid);
  ok(Number.isInteger(st?.daemon?.pid) && st.daemon.pid !== process.pid, "daemon chạy trong tiến trình riêng",
    JSON.stringify(st?.daemon));
  ok(st?.daemon?.home === path.join(a.acctDir, "home"), "thư mục nhà của tiến trình là <thư mục tài khoản>/home",
    st?.daemon?.home);
  const cfg = JSON.parse(fs.readFileSync(path.join(inst(a), "config.json"), "utf8"));
  // Mở lần đầu phải thấy hiệu ứng: bốn linh vật, quầng sáng, gợn sóng. Mọi khóa khác đúng như bản cài mới của upstream.
  const fresh = createFreshInstallConfig();
  const look = { homeGlow: true, homeRipple: true, ripple: "on", mascot: "quad-minis", cornerStyle: "soft",
    darkAura: "balanced", hiddenDockTabs: "wallpaper,ai", features: { ...fresh.features, mascot: true } };
  let same = true;
  try { assert.deepEqual(cfg, { ...fresh, ...look }); }
  catch (e) { same = false; console.log(String(e.message).slice(0, 600)); }
  ok(same, "config.json lần đầu = createFreshInstallConfig() + các hiệu ứng mở sẵn");
  ok(["homeGlow", "homeRipple", "mascot", "cornerStyle", "darkAura", "hiddenDockTabs"]
    .every((k) => validateConfigEntry(k, cfg[k])), "giá trị mở sẵn hợp lệ theo schema upstream");
  ok(fs.lstatSync(path.join(inst(a), "src")).isSymbolicLink(), "mã của bản cài là liên kết tới cây vendored");
  ok(st?.daemon?.refused?.exec === 0 && st?.daemon?.refused?.net === 0, "khởi động không mở tiến trình hay gọi mạng",
    JSON.stringify(st?.daemon?.refused));

  console.log("2. chuyển cấu hình cũ trong trình duyệt");
  const r = await T.migrateLegacy(a.uid, { palette: "warm", motionLevel: "subtle", khoaLa: 1, themeOverride: "tim" });
  ok(r.ok && r.applied.sort().join() === "motionLevel,palette", "khóa hợp lệ được ghi", JSON.stringify(r));
  ok(r.rejected.sort().join() === "khoaLa,themeOverride", "khóa lạ và giá trị sai bị từ chối", JSON.stringify(r));
  const cfg2 = JSON.parse(fs.readFileSync(path.join(inst(a), "config.json"), "utf8"));
  ok(cfg2.palette === "warm" && cfg2.motionLevel === "subtle" && cfg2.themeOverride === cfg.themeOverride,
    "config.json mang đúng các khóa đã nhận", JSON.stringify({ p: cfg2.palette, m: cfg2.motionLevel }));
  const r2 = await T.migrateLegacy(a.uid, { chiCoKhoaLa: true });
  ok(r2.ok && r2.applied.length === 0 && r2.rejected.join() === "chiCoKhoaLa", "không có khóa hợp lệ: không ghi gì",
    JSON.stringify(r2));

  console.log("2b. người dùng tắt hiệu ứng thì mở lại vẫn tắt");
  await T.migrateLegacy(a.uid, { homeGlow: false, mascot: "off" });
  await T.stopAllHosts();
  await T.hostFor({ ...a, localeHint: "en-US", tree: TREE });
  const again = (await T.transportState(a.uid))?.daemon?.pid; // tiến trình mới của tài khoản này: phần 4 theo nó
  pids.push(again);
  const cfg3 = JSON.parse(fs.readFileSync(path.join(inst(a), "config.json"), "utf8"));
  ok(cfg3.homeGlow === false && cfg3.mascot === "off" && cfg3.homeRipple === true, "lựa chọn được giữ",
    JSON.stringify({ g: cfg3.homeGlow, m: cfg3.mascot, r: cfg3.homeRipple }));

  console.log("3. hai tài khoản");
  const b = { uid: "u-daemon-b", acctDir: path.join(tmp, "b") };
  await T.hostFor({ ...b, localeHint: "vi-VN", tree: TREE });
  const sb = await T.transportState(b.uid);
  pids.push(sb?.daemon?.pid);
  ok(sb?.daemon?.pid && sb.daemon.pid !== again, "mỗi tài khoản một tiến trình");
  ok(sb?.daemon?.home === path.join(b.acctDir, "home"), "thư mục nhà riêng của tài khoản thứ hai", sb?.daemon?.home);
  const cfgB = JSON.parse(fs.readFileSync(path.join(inst(b), "config.json"), "utf8"));
  ok(cfgB.palette === createFreshInstallConfig().palette, "cấu hình của tài khoản này không đổi theo tài khoản kia");

  console.log("4. trần số daemon của cả máy chủ");
  ok(T.maxHosts(1 << 30) === 4 && T.maxHosts(8 * 2 ** 30) === 17, "trần theo bộ nhớ, ít nhất 4",
    [T.maxHosts(1 << 30), T.maxHosts(8 * 2 ** 30)].join());
  const c = { uid: "u-daemon-c", acctDir: path.join(tmp, "c") };
  const tab = (h, doc, writer = () => {}) => h.open({ tab: "", doc, url: "http://localhost/code", title: "Levitate",
    pageHost: "localhost", writer });
  const hA = await T.hostFor({ ...a, localeHint: "en-US", tree: TREE });
  const hB = await T.hostFor({ ...b, localeHint: "vi-VN", tree: TREE });
  const tA = tab(hA, "doc-aaaaaaaa1").target;
  const daemonLives = () => alive(sb.daemon.pid);
  const ends = [];
  tab(hB, "doc-bbbbbbbb1", Object.assign(() => {}, { end: () => ends.push(daemonLives()) }));
  const full = await T.hostFor({ ...c, localeHint: "en-US", tree: TREE, max: 2 }).then(() => null, (e) => e);
  ok(full instanceof T.HostsFull, "đủ trần, ai cũng đang mở tab: người mới phải chờ",
    String(full));
  ok(alive(again) && alive(sb.daemon.pid), "daemon đang có tab không bị dừng");
  hA.closeTarget(tA);
  await T.hostFor({ ...c, localeHint: "en-US", tree: TREE, max: 2 });
  pids.push((await T.transportState(c.uid))?.daemon?.pid);
  ok(!alive(again) && (await T.existingHost(a.uid)) === null, "có daemon rảnh thì dừng nó để nhường chỗ");
  ok(alive(sb.daemon.pid) && alive(pids.at(-1)), "daemon đang có tab và daemon mới cùng chạy");

  // Đổi ngôn ngữ: trang đang nối thì giữ daemon; trang vừa đi để tải lại (còn giữ chỗ) thì daemon nhận ngôn ngữ mới.
  const d = { uid: "u-daemon-d", acctDir: path.join(tmp, "d") }, w = () => {};
  const vi = await T.hostFor({ ...d, localeHint: "vi-VN", tree: TREE });
  pids.push((await T.transportState(d.uid))?.daemon?.pid);
  const tD = tab(vi, "doc-dddddddd1", w).target;
  ok((await T.hostFor({ ...d, localeHint: "en-US", tree: TREE })) === vi, "trang đang mở: không đổi daemon dưới chân nó");
  // Trang khác của tài khoản vẫn mở: trang mới nhất quyết định ngôn ngữ, trang cũ giữ nguyên chỗ và nối lại không lật về.
  const old = pids.at(-1), ask = (doc, localeHint) => T.hostFor({ ...d, localeHint, tree: TREE, doc });
  await ask("doc-dddddddd1", "vi-VN");
  await Promise.all([ask("doc-dddddddd2", "en-US"), ask("doc-dddddddd3", "en-US")]);
  const turned = await T.transportState(d.uid);
  pids.push(turned.daemon.pid);
  ok(turned.localeHint === "en-US" && turned.tabs.length === 1 && pids.at(-1) !== old && !alive(old),
    "trang mới mở bằng ngôn ngữ khác: daemon theo nó, trang đang mở còn nguyên", JSON.stringify(turned));
  await ask("doc-dddddddd1", "vi-VN");
  ok((await T.transportState(d.uid)).daemon.pid === pids.at(-1), "trang cũ chỉ nối lại: không lật ngôn ngữ");
  await ask("doc-dddddddd2", "vi-VN");
  const back = await T.transportState(d.uid);
  pids.push(back.daemon.pid);
  ok(back.localeHint === "vi-VN" && back.daemon.pid !== pids.at(-2), "trang đổi ngôn ngữ khi đang mở: daemon đổi theo");
  tD.disconnectDoc("doc-dddddddd1", w);
  ok((await T.hostFor({ ...d, localeHint: "vi-VN", tree: TREE })) === vi, "tải lại, cùng ngôn ngữ: vẫn daemon cũ");
  const en = await T.hostFor({ ...d, localeHint: "en-US", tree: TREE });
  pids.push((await T.transportState(d.uid))?.daemon?.pid);
  ok(en !== vi && en.localeHint === "en-US" && !alive(pids.at(-2)), "tải lại với ngôn ngữ mới: daemon theo ngôn ngữ mới");

  console.log("5. đổi bản (tắt êm): daemon thoát rồi trang mới được nối lại");
  await D.drain({ busy: () => 0 });
  for (let i = 0; i < 150 && !ends.length; i++) await new Promise((r) => setTimeout(r, 100));
  ok(ends.length === 1 && ends[0] === false, "SSE đóng một lần, sau khi daemon của tài khoản đã thoát",
    JSON.stringify(ends));
} catch (e) {
  ok(false, "lỗi", e?.stack ?? e);
} finally {
  console.log("6. dừng");
  await T.stopAllHosts();
  const t0 = Date.now();
  while (pids.some((p) => p && alive(p)) && Date.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 100));
  ok(pids.length === 8 && pids.every((p) => p && !alive(p)), "các tiến trình daemon đã thoát", JSON.stringify(pids));
  ok(fs.readdirSync(TREE).sort().join() === vendorBefore, "cây vendored không có tệp mới");
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
