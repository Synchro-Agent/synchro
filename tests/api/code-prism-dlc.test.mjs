// Gói bàn phím 3D (DLC periodic-keyboard-3d) với daemon thật của một tài khoản: cài, bật, dựng gói Ch8, gỡ đều đi qua
// binding của Dock như người dùng bấm. Chạy: node tests/api/code-prism-dlc.test.mjs (không cần Synchro giả lập).
//
// 1. Daemon không gọi mạng, nên upstream dùng gói ở <thư mục cài>/dist/dlc; gói đó phải là bản chép thật của tệp trong
//    kho (upstream từ chối liên kết), và tự được thay khi tệp trong kho đổi.
// 2. Cài xong thì cấu hình nhận keyboard3d và gói Ch8 mang đúng tiếng Việt của bản 3D.
// 3. Nhập .zip theo đường dẫn: đường dẫn người dùng gõ không tới được đĩa của máy chủ, kể cả khi tệp có thật.
// 4. Gỡ gói thì về bản 2D.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 800));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await sleep(50); }
  return null;
};
const TREE = path.join(process.cwd(), "vendor/obsidian-prism"), PACK = "periodic-keyboard-3d";
const ZIP = fs.readdirSync(`${TREE}-dlc`).find((n) => n.startsWith(PACK));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "prism-dlc-")));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "khoa-kiem-thu";

try {
  const { "server/prismtransport": T, "server/prismroute": R } =
    await loadTs(["server/prismtransport", "server/prismroute"]);
  const uid = "u-dlc", acctDir = R.acctDir(uid), doc = "doc-dlc-000001";
  const replies = [], scripts = [], asks = [];
  const open = async () => {
    const host = await T.hostFor({ uid, acctDir, localeHint: "vi-VN", tree: TREE });
    const writer = (event, data) => {
      if (event === "host") { asks.push(data); return; }
      if (event !== "ev") return;
      setImmediate(() => {
        const s = T.takeEvalScript(uid, data.id);
        if (s && /Resolve/.test(s)) replies.push(s); else if (s) scripts.push(s);
        void T.settleEval(uid, data.id, { s: "ok", t: "object", v: { status: "ok", ready: true, isHostDom: true } });
      });
    };
    const o = host.open({ tab: "", doc, url: "http://localhost:3300/code", title: "Levitate",
      pageHost: "localhost:3300", writer });
    await until(async () => (await T.transportState(uid)).sessions > 0);
    return o.tab;
  };
  let tab = await open(), n = 0;
  const call = async (action, payload, ms = 60000) => {
    const id = ++n;
    await T.bindingCall(uid, { tab, doc, name: "__agPrismDockCall",
      payload: JSON.stringify({ id, action, payload, input: payload }) });
    const found = await until(() => replies.find((s) => s.includes(`Resolve(${id},`)), ms);
    return (found ?? "").replaceAll("\\", "");
  };
  if (!(await until(() => call("dlc-state", {}, 500), 30000))) throw new Error("daemon không trả lời Dock");

  const walk = (d, f) => fs.readdirSync(d, { recursive: true }).filter((x) => x.endsWith(f)).map((x) => path.join(d, x));
  const placed = walk(acctDir, path.join("dist", "dlc", ZIP))[0];
  const st = placed && fs.lstatSync(placed);
  ok(st?.isFile() && st.nlink === 1 && fs.readFileSync(placed).equals(fs.readFileSync(path.join(`${TREE}-dlc`, ZIP))),
    "gói nằm ở thư mục cài của tài khoản là bản chép thật", placed);

  const before = await call("dlc-state", {});
  ok(/"id":"periodic-keyboard-3d"/.test(before) && !/"installed":true/.test(before), "lúc đầu chưa cài", before);
  const zipAsk = await call("dlc-import-zip", { zipPath: placed });
  ok(/"ok":false/.test(zipAsk) && /invalid_zip_path/.test(zipAsk) && !zipAsk.includes(acctDir),
    "nhập .zip theo đường dẫn: không đọc đĩa máy chủ", zipAsk);
  ok(asks.some((a) => JSON.stringify(a).includes('"na"')), "trang được báo lý do", JSON.stringify(asks));

  const inst = await call("dlc-install", { packId: PACK });
  ok(/"ok":true/.test(inst), "cài bằng nút của Dock", inst);
  const on = await call("config-patch", { patch: { periodicModelPicker: "keyboard3d" } });
  ok(/"ok":true/.test(on), "chọn bản 3D", on);
  const dir = walk(acctDir, "keyboard-3d-gl.js").find((f) => f.includes(`dlc${path.sep}${PACK}`));
  ok(dir, "tệp 3D nằm trong thư mục riêng của tài khoản");
  // Bản đầy đủ chỉ được giao khi người dùng mở bảng lần đầu: tập lệnh nhỏ của Ch8 xin nó bằng đúng tin này.
  await T.bindingCall(uid, { tab, doc, name: "__agPrismSetting",
    payload: JSON.stringify({ action: "request-periodic-picker", reason: "click" }) });
  const ch8 = await until(() => scripts.find((s) => s.includes("DƯ DẢ") && s.includes("Khí hiếm")), 20000);
  ok(ch8, "gói Ch8 có bản 3D và chữ tiếng Việt", `${scripts.length} tập lệnh`);

  await T.stopAllHosts();
  fs.writeFileSync(placed, "cu");
  tab = await open();
  ok(await until(() => fs.readFileSync(placed).equals(fs.readFileSync(path.join(`${TREE}-dlc`, ZIP)))),
    "daemon khởi động lại: gói cũ được thay bằng gói đang có trong kho");
  if (!(await until(() => call("dlc-state", {}, 500), 30000))) throw new Error("daemon không trả lời sau khi mở lại");
  const again = await call("dlc-state", {});
  ok(/"installed":true/.test(again) && !/"corrupted":true/.test(again), "gói đã cài còn nguyên", again);
  const un = await call("dlc-uninstall", { packId: PACK });
  const after = await call("dlc-state", {});
  ok(/"ok":true/.test(un) && !/"installed":true/.test(after), "gỡ gói", un + after);
  await T.stopAllHosts();
} catch (e) {
  ok(false, "lỗi", e?.stack ?? e);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
