// Khóa và mạng của các tính năng AI trong daemon Prism (server/prismsecretfs.mjs, server/prismnet.mjs,
// server/prismdaemon.mjs), với một nhà cung cấp AI giả trên loopback. Chạy: node tests/api/code-prism-ai.test.mjs
//
// 1. Lớp mã hóa: mọi lối ghi của upstream (theo đường dẫn, qua số hiệu tệp, qua FileHandle) để lại bản mã trên đĩa, đọc
//    lại ra đúng nội dung; khóa của tài khoản khác không mở được; tệp không chứa khóa giữ nguyên; tệp trần có từ trước
//    vẫn đọc được.
// 2. Cửa mạng: loopback, mạng nội bộ, siêu dữ liệu đám mây, tên máy trỏ về đó, ổ cắm cục bộ đều bị từ chối; chỉ cổng
//    loopback đã khai mới đi được.
// 3. Daemon thật: hồ sơ lưu qua binding của Dock nằm mã hóa trên đĩa và dùng được để viết lại câu nhắn, kể cả sau khi
//    daemon khởi động lại; không khai cổng thì cùng hồ sơ đó không tới được loopback; hành động khác của Dock
//    không có mạng.
// 4. Xóa tài khoản xóa cả thư mục và dừng daemon.
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { ENHANCED, fixtureLlm, KEY, MODELS } from "../lib/fixture-llm.mjs";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 600));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await sleep(50); }
  return null;
};
const ROOT = process.cwd(), TREE = path.join(ROOT, "vendor/obsidian-prism");
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "prism-ai-")));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "khoa-kiem-thu";
const llm = await fixtureLlm();
process.env.SYNCHRO_PRISM_LOCAL_PORTS = String(llm.port);

/** Chạy một đoạn ESM trong tiến trình riêng (lớp mã hóa và cửa mạng thay hàm của cả tiến trình). */
const child = async (src) => JSON.parse((await promisify(execFile)(process.execPath,
  ["--input-type=module", "-e", src], { timeout: 60000 })).stdout);

try {
  console.log("1. tệp chứa khóa được mã hóa");
  {
    const dir = path.join(tmp, "fs");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "obsidian-prism-proxy.json"), '{"cu":1}');
    const SECRETFS = JSON.stringify(path.join(ROOT, "server/prismsecretfs.mjs"));
    const code = (key, body) => `import fs from "node:fs"; import path from "node:path";
      import { syncBuiltinESMExports } from "node:module";
      const { installSecretFs } = await import(${SECRETFS});
      installSecretFs(Buffer.alloc(32, ${key})); syncBuiltinESMExports();
      const named = await import("node:fs");
      const at = (f) => path.join(${JSON.stringify(dir)}, f); const V = '{"apiKey":"sk-bi-mat"}'; ${body}`;
    const r = await child(code(1, `
      fs.writeFileSync(at("llm-profiles.json"), V);
      const fd = fs.openSync(at("obsidian-prism-thought.json.123.tmp"), "w"); fs.writeFileSync(fd, V);
      fs.fsyncSync(fd); fs.closeSync(fd);
      fs.renameSync(at("obsidian-prism-thought.json.123.tmp"), at("obsidian-prism-thought.json"));
      const fh = await fs.promises.open(at(".obsidian-prism-suggester.json.tmp"), "w"); await fh.writeFile(V);
      await fh.close();
      fs.renameSync(at(".obsidian-prism-suggester.json.tmp"), at("obsidian-prism-suggester.json"));
      await fs.promises.writeFile(at("obsidian-prism-prompt-enhancer.json"), V);
      named.writeFileSync(at("config.json"), V);
      const files = ["llm-profiles.json", "obsidian-prism-thought.json", "obsidian-prism-suggester.json",
        "obsidian-prism-prompt-enhancer.json"];
      console.log(JSON.stringify({ sync: files.map((f) => fs.readFileSync(at(f), "utf8") === V),
        named: files.map((f) => named.readFileSync(at(f), "utf8") === V),
        buf: Buffer.isBuffer(fs.readFileSync(at(files[0]))),
        async: await Promise.all(files.map(async (f) => (await fs.promises.readFile(at(f), "utf8")) === V)),
        old: fs.readFileSync(at("obsidian-prism-proxy.json"), "utf8"),
        plain: fs.readFileSync(at("config.json"), "utf8") }));`));
    ok([...r.sync, ...r.named, ...r.async].every(Boolean) && r.buf, "đọc lại đúng nội dung ở mọi lối đọc",
      JSON.stringify(r));
    const raw = Object.fromEntries(fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")]));
    const sealed = ["llm-profiles.json", "obsidian-prism-thought.json", "obsidian-prism-suggester.json",
      "obsidian-prism-prompt-enhancer.json"];
    ok(sealed.every((f) => raw[f] && !raw[f].includes("sk-bi-mat") && !raw[f].includes("apiKey")),
      "bốn lối ghi đều để lại bản mã trên đĩa", JSON.stringify(raw));
    ok(raw["config.json"] === '{"apiKey":"sk-bi-mat"}' && r.plain === raw["config.json"],
      "tệp ngoài danh sách giữ nguyên byte");
    ok(r.old === '{"cu":1}', "tệp trần có từ trước vẫn đọc được");
    const other = await child(code(2,
      `console.log(JSON.stringify(fs.readFileSync(at("llm-profiles.json"), "utf8")));`));
    ok(other === "", "khóa của tài khoản khác không mở được", other);
  }

  console.log("2. cửa mạng");
  {
    const closed = http.createServer((q, s) => s.end("khong-duoc-toi"));
    await new Promise((r) => closed.listen(0, "127.0.0.1", r));
    const p2 = closed.address().port;
    const src = `import net from "node:net"; import dns from "node:dns";
      const guard = await import(${JSON.stringify(path.join(TREE, "src/security/net-guard.mjs"))});
      const { installNetGate, localPorts } = await import(${JSON.stringify(path.join(ROOT, "server/prismnet.mjs"))});
      const no = []; installNetGate({ guard, ports: localPorts(" ${llm.port}, abc,0"), onRefuse: (t) => no.push(t) });
      const go = (o) => new Promise((ok) => { const s = net.connect(o); s.setTimeout(3000, () => s.destroy());
        s.once("connect", () => { s.destroy(); ok("noi"); }); s.once("error", (e) => ok(e.code)); s.once("close",
        () => ok("dong")); });
      // Tên máy của kẻ xấu trỏ về mạng nội bộ.
      const lookup = (n, o, cb) => (o?.all ? cb(null, [{ address: "10.0.0.5", family: 4 }]) : cb(null, "10.0.0.5", 4));
      const f = (u) => fetch(u).then((r) => r.status, (e) => e.cause?.code ?? e.message);
      console.log(JSON.stringify({ mo: await go({ port: ${llm.port}, host: "127.0.0.1" }),
        dong: await go({ port: ${p2}, host: "127.0.0.1" }), ten: await go({ port: ${p2}, host: "localhost" }),
        v6: await go({ port: ${p2}, host: "::1" }), lan: await go({ port: 80, host: "192.168.1.1" }),
        meta: await go({ port: 80, host: "169.254.169.254" }), tro: await go({ port: 80, host: "x.example", lookup }),
        unix: await go({ path: "/var/run/docker.sock" }), fetchDong: await f("http://127.0.0.1:${p2}/"),
        fetchMo: await f("http://127.0.0.1:${llm.port}/v1/models"), no: no.length }));
      process.exit(0);`;
    const r = await child(src);
    ok(r.mo === "noi" && r.fetchMo === 401, "cổng loopback đã khai đi được", JSON.stringify(r));
    for (const [k, n] of [["dong", "loopback không khai"], ["ten", "localhost"], ["v6", "::1"], ["lan", "mạng nội bộ"],
      ["meta", "siêu dữ liệu đám mây"], ["tro", "tên máy trỏ về mạng nội bộ"], ["unix", "ổ cắm cục bộ"],
      ["fetchDong", "fetch tới loopback không khai"]]) {
      ok(r[k] === "ECONNREFUSED", `từ chối: ${n}`, JSON.stringify(r[k]));
    }
    closed.close();
  }

  console.log("3. daemon thật");
  const { "server/prismtransport": T, "server/prismroute": R, "server/spacehooks": H } =
    await loadTs(["server/prismtransport", "server/prismroute", "server/spacehooks"]);
  /** Một tab của tài khoản: trang trả mọi biểu thức bằng "chủ nhà đã nhận Prism" (như Ch1 trả khi gắn xong) và giữ
   *  kết quả binding daemon gửi về. */
  const openTab = async (uid) => {
    const acctDir = R.acctDir(uid), doc = "doc-ai-0000001";
    const host = await T.hostFor({ uid, acctDir, localeHint: "vi-VN", tree: TREE });
    const replies = [];
    const writer = (event, data) => {
      if (event !== "ev") return;
      setImmediate(() => {
        const s = T.takeEvalScript(uid, data.id);
        if (s && /Resolve/.test(s)) replies.push(s);
        void T.settleEval(uid, data.id, { s: "ok", t: "object",
          v: { status: "ok", ready: true, isHostDom: true } });
      });
    };
    const o = host.open({ tab: "", doc, url: "http://localhost:3300/code", title: "Levitate",
      pageHost: "localhost:3300", writer });
    await until(async () => (await T.transportState(uid)).sessions > 0);
    let n = 0;
    const call = async (name, action, payload, ms = 20000) => {
      const id = ++n;
      await T.bindingCall(uid, { tab: o.tab, doc, name,
        payload: JSON.stringify({ id, action, payload, input: payload }) });
      return until(() => replies.find((s) => s.includes(`Resolve(${id},`)), ms);
    };
    // Daemon chỉ trả lời sau khi đã đặt binding và nhận trang là chủ nhà.
    if (!(await until(() => call("__agPrismDockCall", "llm-state", {}, 500), 30000))) {
      throw new Error("daemon không trả lời binding của Dock");
    }
    return { uid, acctDir, call, replies };
  };
  const profile = { name: "Nhà cung cấp thử", protocol: "openai-compat", baseUrl: llm.base, apiKey: KEY,
    defaultModel: MODELS[0], timeoutMs: 8000, useProxy: false };
  const file = (a) => path.join(a.acctDir, "llm-profiles.json");
  const enhance = async (x) => {
    const t = await x.call("__agPrismPromptEnhancerCall", "enhance", { prompt: "sửa lỗi trang đăng nhập" });
    return String(t).includes(ENHANCED.slice(0, 20)) ? "ok" : String(t);
  };
  const find = (dir, f) => fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name === f).map((e) => path.join(e.parentPath, e.name));

  const a = await openTab("u-ai-a");
  await a.call("__agPrismDockCall", "llm-fetch-models", { profile, draft: profile });
  ok(llm.calls.some((c) => c.kind === "models" && c.auth === KEY), "Dock lấy danh sách model bằng khóa người dùng nhập",
    JSON.stringify({ calls: llm.calls, reply: a.replies.at(-1) }));
  const saved = await a.call("__agPrismDockCall", "llm-validate-and-save", { profile });
  ok(saved && !saved.includes(KEY), "trả lời về trang không mang khóa", saved);
  const at = fs.existsSync(file(a)) ? file(a) : find(a.acctDir, "llm-profiles.json")[0];
  const onDisk = at ? fs.readFileSync(at, "utf8") : "";
  ok(onDisk.startsWith("synchro-sealed:v1:") && !onDisk.includes(KEY), "hồ sơ nằm mã hóa trên đĩa", `${at} ${onDisk}`);
  const leak = fs.readdirSync(a.acctDir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()
    && fs.readFileSync(path.join(e.parentPath, e.name)).includes(KEY)).map((e) => e.name);
  ok(leak.length === 0, "không tệp nào trong thư mục tài khoản chứa khóa trần", leak.join());
  // Hồ sơ lưu ở Dock phải tới được phần viết lại, là dịch vụ khác và tự tìm hồ sơ trong thư mục nhà.
  const id = /prof_[0-9a-f]+/.exec(saved)?.[0];
  await a.call("__agPrismDockCall", "module-enable", { moduleId: "ai" });
  await a.call("__agPrismDockCall", "llm-save-bindings",
    { bindings: { promptEnhancer: { enabled: true, profileId: id } } });
  await T.migrateLegacy(a.uid, { promptEnhancer: "on" });
  const first = await enhance(a);
  ok(first === "ok", "viết lại câu nhắn bằng hồ sơ vừa lưu", first);
  await T.stopAllHosts();
  const a2 = await openTab(a.uid);
  const again = await enhance(a2);
  ok(again === "ok", "daemon khởi động lại: hồ sơ vẫn đọc được", again);
  const before = llm.calls.length;
  await a2.call("__agPrismDockCall", "check-update", {});
  await a2.call("__agPrismDockCall", "dlc-state", {});
  ok(llm.calls.length === before, "hành động khác của Dock không gọi nhà cung cấp");
  // Xuất cấu hình: thư mục nhà nằm trên máy chủ nên không ghi tệp ở đó; trang nhận nội dung để tự tải xuống.
  const out = String(await a2.call("__agPrismDockCall", "config-export", {})).replaceAll("\\", "");
  ok(/"ok":true/.test(out) && /"writeFile":false/.test(out) && /"exportedPath":null/.test(out)
    && /"config":\{/.test(out) && !out.includes(a2.acctDir),
    "xuất cấu hình: trả nội dung, không ghi tệp và không lộ đường dẫn máy chủ", out);
  const written = fs.readdirSync(a2.acctDir, { recursive: true }).filter((f) => /obsidian-prism-config-/.test(f));
  ok(written.length === 0, "không có tệp xuất nào trên máy chủ", written.join());
  const st = await T.transportState(a.uid);
  ok(!JSON.stringify(st).includes(KEY), "tình trạng của đường truyền không mang khóa");

  // Cùng hồ sơ, daemon khởi động lại trên máy chủ không khai cổng loopback nào: không còn tới được loopback.
  await T.stopAllHosts();
  process.env.SYNCHRO_PRISM_LOCAL_PORTS = "";
  const b = await openTab("u-ai-b");
  const n0 = llm.calls.length;
  const r = await b.call("__agPrismDockCall", "llm-test-profile", { profile });
  ok(llm.calls.length === n0 && r && /"ok":false/.test(r.replaceAll("\\", "")),
    "không khai cổng: loopback của máy chủ không tới được, trang nhận lỗi", r);

  console.log("4. xóa tài khoản");
  const pid = (await T.transportState(b.uid)).daemon.pid;
  await H.purgeSpace(b.uid);
  const dead = await until(() => {
    try { process.kill(pid, 0); return false; } catch (e) { return e.code === "ESRCH"; }
  });
  ok(dead && !fs.existsSync(b.acctDir), "daemon dừng và thư mục mất");
  ok(fs.existsSync(a.acctDir), "thư mục của tài khoản khác còn nguyên");
  await T.stopAllHosts();
} catch (e) {
  ok(false, "lỗi", e?.stack ?? e);
} finally {
  await llm.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
