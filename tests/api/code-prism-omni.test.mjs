// Cổng xem tệp Omni của Prism: omni-server.mjs của cây vendored chạy nguyên sau hai mô-đun cầu (server/prismomni.mjs,
// server/prismomnifs.mjs, nạp qua server/prismhooks.mjs như trong daemon), tệp đọc trong workspace của phiên (dịch vụ
// workspace giả lập). Phần nối với tab, route cùng origin và đăng nhập do tests/prism-host/omni-gate.mjs kiểm.
// Chạy: node tests/api/code-prism-omni.test.mjs
//
// 1. getServerInfo: baseUrl là địa chỉ cùng origin, token và cổng là của omni-server, cổng được báo cho máy chủ.
// 2. Đọc tệp: trang xem, siêu dữ liệu, luồng có Range, tệp lớn nhiều khúc, sandbox HTML; trùng tệp trong phiên.
// 3. Từ chối: tệp của máy chủ, của phiên khác, liên kết mềm ra ngoài, "..", tệp nhạy cảm, thiếu token, Host lạ.
// 4. Yêu cầu HTTP không thừa hưởng tab đã mở cổng; đổi phiên đang mở thì phiên cũ không đọc được nữa.
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import fs from "node:fs";
import { register } from "node:module";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { startMockWs } from "../../tools/mock-workspace.mjs";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const until = async (f, ms = 15000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 30)); }
  return null;
};
const freePort = () => new Promise((done) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => done(p)); });
});

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "prism-omni-")));
const SECRET = crypto.randomBytes(24).toString("hex"), port = await freePort();
process.env.WS_AGENT_URL = `http://127.0.0.1:${port}`;
process.env.WS_AGENT_SECRET = SECRET;
const ws = await startMockWs(port, path.join(tmp, "ws"), SECRET);
const { "server/prismworkspace": PW } = await loadTs(["server/prismworkspace"]);
const uid = "u-omni", BASE = "http://localhost:3300/api/code/prism/omni/khoa-thu", WORK = "/home/user/work";

const url = (p) => pathToFileURL(path.resolve(p)).href;
const OMNI = "vendor/obsidian-prism/vendor/omni-viewer/omni-server.mjs";
register(url("server/prismhooks.mjs"), { data: { omni: url(OMNI), omniBridge: url("server/prismomni.mjs"),
  omniFs: url("server/prismomnifs.mjs") } });
// Phần của tiến trình daemon và máy chủ: các phiên đang mở, tab đang gọi, cổng được báo.
const caller = new AsyncLocalStorage();
let sessions = [7], port1 = -1;
const from = [];
globalThis.__synPrismWorkspace = {
  where: () => caller.getStore() ?? null, omniBase: BASE, omniPort: (p) => { port1 = p; },
  detached: (f) => caller.run(null, f),
  call: async (op, a) => {
    if (op === "omni-root") return PW.omniRoot(sessions[0] ?? null);
    from.push(a.wsUrl);
    return PW.omniTarget(uid, sessions, op, a);
  },
};
const { OmniServer } = await import(url(OMNI));
const srv = new OmniServer({});
const rpc = (action, params = {}) => caller.run({ wsUrl: "tab-1" }, () => srv.handleRpcAction(action, params));

try {
  const dir = path.join(tmp, "ws", uid, "s7");
  // Thư mục phiên do dịch vụ giả lập đặt: hỏi một tệp để nó tạo, rồi tìm đúng chỗ.
  await rpc("resolvePath", { rawPath: `${WORK}/s7/x` });
  const find = (d) => fs.readdirSync(d, { withFileTypes: true, recursive: true })
    .find((e) => e.isDirectory() && e.name === "s7");
  const at = fs.existsSync(dir) ? dir : ((e) => path.join(e.parentPath, e.name))(find(path.join(tmp, "ws")));
  const put = (rel, body) => {
    fs.mkdirSync(path.dirname(path.join(at, rel)), { recursive: true });
    fs.writeFileSync(path.join(at, rel), body);
  };
  const big = crypto.randomBytes(3_200_000);
  put("ghi chú/bảng số.csv", "tên,số\nan,1\nbình,2\n");
  put("phim.mp4", big);
  put("web/index.html", "<!doctype html><link rel=stylesheet href=a.css><h1>Xin chào</h1>");
  put("web/a.css", "h1{color:teal}");
  put(".env", "KHOA=1");
  put("../s8/rieng.txt", "phiên khác");
  fs.writeFileSync(path.join(tmp, "ngoai.txt"), "ngoài workspace");
  fs.symlinkSync(path.join(tmp, "ngoai.txt"), path.join(at, "lien-ket.txt"));

  console.log("1. getServerInfo");
  const info = await rpc("getServerInfo");
  ok(info?.ok && info.baseUrl === BASE && /^[0-9a-f]{64}$/.test(info.token),
    "địa chỉ cùng origin, token của Omni", info);
  ok(info.port > 0 && port1 === info.port, "cổng loopback báo cho máy chủ", [info.port, port1]);
  ok((await rpc("getServerInfo")).token === info.token, "gọi lại thì vẫn máy chủ đó");

  const get = (p, headers = {}) => new Promise((done, no) => {
    http.get({ host: "127.0.0.1", port: info.port, path: p, headers }, (r) => {
      const c = [];
      r.on("data", (x) => c.push(x)).on("error", no)
        .on("end", () => done({ status: r.statusCode, h: r.headers, body: Buffer.concat(c) }));
    }).on("error", no);
  });
  const q = (route, p, extra = "") => `/${route}?token=${info.token}&path=${encodeURIComponent(p)}${extra}`;

  console.log("2. đọc tệp trong phiên");
  const csv = `${WORK}/s7/ghi chú/bảng số.csv`;
  const rp = await rpc("resolvePath", { rawPath: "ghi chú/bảng số.csv", workspaceHint: `${WORK}/s7` });
  ok(rp?.exists && rp.absPath === csv && rp.size === fs.statSync(path.join(at, "ghi chú/bảng số.csv")).size,
    "resolvePath theo gốc phiên", rp);
  const view = await get(q("viewer", csv, "&kind=auto&lang=vi"));
  const html = view.body.toString().replaceAll("\\u002f", "/").replaceAll("\\/", "/");
  ok(view.status === 200 && html.includes(`"${info.baseUrl}"`) && !html.includes("127.0.0.1"),
    "trang xem trỏ tới route cùng origin", [view.status, html.length]);
  const meta = JSON.parse((await get(q("meta", csv))).body);
  ok(meta.ok && meta.textSlice === "tên,số\nan,1\nbình,2\n" && meta.previewKind === "table", "siêu dữ liệu", meta);
  const film = await get(q("stream", `${WORK}/s7/phim.mp4`));
  ok(film.status === 200 && film.body.equals(big), "tệp 3,2 MB đi qua nhiều khúc, trùng từng byte",
    [film.status, film.body.length]);
  const part = await get(q("stream", `${WORK}/s7/phim.mp4`), { range: "bytes=1349990-1350009" });
  ok(part.status === 206 && part.h["content-range"] === `bytes 1349990-1350009/${big.length}`
    && part.body.equals(big.subarray(1349990, 1350010)), "Range đúng đoạn", part.h);
  const sb = JSON.parse((await get(q("sandbox-init", `${WORK}/s7/web/index.html`))).body);
  ok(sb.ok && sb.url.startsWith(`${info.baseUrl}/sandbox/`), "sandbox của trang HTML cùng origin", sb);
  const inner = sb.url.slice(info.baseUrl.length);
  const page = await get(inner), css = await get(inner.replace("index.html", "a.css"));
  ok(page.status === 200 && page.h["content-security-policy"]?.startsWith("sandbox allow-scripts")
    && css.body.toString() === "h1{color:teal}", "trang HTML khóa sandbox, tệp cạnh nó tải được",
  [page.status, css.status]);

  console.log("3. từ chối");
  const no = async (n, p, want = [404]) => {
    const r = await get(q("stream", p)), v = await get(q("viewer", p));
    ok(want.includes(r.status) && want.includes(v.status), n, [r.status, v.status, r.body.toString().slice(0, 200)]);
  };
  await no("tệp của máy chủ", "/etc/hosts");
  await no("config.json của chính daemon", path.join(tmp, "acct/config.json"));
  await no("tệp phiên khác của cùng người", `${WORK}/s8/rieng.txt`);
  await no("liên kết mềm ra ngoài phiên", `${WORK}/s7/lien-ket.txt`);
  await no("'..' ra ngoài phiên", `${WORK}/s7/../s8/rieng.txt`);
  await no("tệp nhạy cảm (quy tắc upstream)", `${WORK}/s7/.env`, [403]);
  await no("thư mục", `${WORK}/s7/web`, [400, 404]);
  const out = await rpc("resolvePath", { rawPath: "/etc/hosts" });
  ok(out?.ok && out.exists === false && out.size === 0, "resolvePath không nói tệp của máy chủ có hay không", out);
  const slice = await rpc("readTextSlice", { path: `${WORK}/s8/rieng.txt` });
  ok(slice?.ok === false && !JSON.stringify(slice).includes("phiên khác"), "readTextSlice cũng vậy", slice);
  ok((await get(`/viewer?path=${encodeURIComponent(csv)}`)).status === 401, "thiếu token");
  ok((await get(q("meta", csv), { host: "synchro.example" })).status === 403, "Host lạ");
  const esc = await get(inner.replace("index.html", "..%2F.env"));
  ok(esc.status === 403 || esc.status === 404, "sandbox không ra khỏi thư mục của trang", esc.status);

  console.log("4. tab gọi và phiên đang mở");
  from.length = 0;
  await get(q("meta", `${WORK}/s7/web/a.css`));
  ok(from.length > 0 && from.every((x) => x === null), "yêu cầu HTTP không mang tab đã mở cổng", from);
  from.length = 0;
  await rpc("resolvePath", { rawPath: `${WORK}/s7/web/a.css` });
  ok(from.length > 0 && from.every((x) => x === "tab-1"), "lời gọi từ trang mang tab gọi", from);
  sessions = [8];
  await new Promise((r) => setTimeout(r, 1600));
  ok((await get(q("stream", csv))).status === 404, "phiên không còn mở: không đọc được");
  ok((await get(q("stream", `${WORK}/s8/rieng.txt`))).body.toString() === "phiên khác", "phiên đang mở đọc được");
  const moved = await rpc("resolvePath", { rawPath: "rieng.txt", workspaceHint: `${WORK}/s7` });
  ok(moved?.exists && moved.absPath === `${WORK}/s8/rieng.txt`, "đường dẫn tương đối theo phiên đang mở", moved);
  sessions = [];
  const none = await rpc("resolvePath", { rawPath: "rieng.txt" });
  ok(none.exists === false && none.absPath === `${WORK}/rieng.txt`, "chưa có phiên: không lộ thư mục máy chủ", none);
  await srv.stop();
  ok(port1 === 0, "dừng thì báo cổng 0");
} catch (e) {
  fail++;
  console.error("  ✗ lỗi", e);
} finally {
  await srv.stop();
  ws.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
