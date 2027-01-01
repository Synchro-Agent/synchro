// Chrome của người dùng (tiện ích Synchro): ghép nối bằng mã, lệnh browser_* của mọi model chạy qua tiện ích, phạm vi tab, Dừng ngay trong
// Chrome, hết lượt thì thôi điều khiển, gỡ trình duyệt, tải tiện ích. Tiện ích giả lập (tools/mock-extension.mjs) chạy đúng mã của tiện ích
// thật (bản .zip) trên Chrome thật của máy này, chạy ẩn. Máy không có Chrome thì chỉ kiểm phần máy chủ.
import { spawn } from "node:child_process";
import path from "node:path";
import JSZip from "jszip";
import fs from "node:fs";
import { CDP, devJson } from "../../workspace/browser-core.mjs";
import { findChrome } from "../../tools/mock-workspace.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200", MOCK = process.env.MOCK_URL ?? "http://127.0.0.1:4010", PAGE = `${MOCK}/_fixture/browser-quiz`;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 600)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function client() {
  let cookie = "";
  const f = async (method, p, body, headers = {}) => {
    const r = await fetch(B + p, { method, headers: { "content-type": "application/json", origin: B, cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie?.() ?? []) if (c.startsWith("synchro_session=")) cookie = c.split(";")[0];
    let j = null; try { j = await r.json(); } catch {}
    return { s: r.status, j };
  };
  f.cookie = () => cookie;
  return f;
}
const raw = (p, body, headers = {}) => fetch(B + p, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body ?? {}) }).then(async (r) => ({ s: r.status, j: await r.json().catch(() => null) }));
const me = client();
const EMAIL = "ext-member@synchro.test";
await me("POST", "/api/auth/signup", { email: EMAIL, password: "Member-pass-123", profile: { fullName: "Ext Member", birthDate: "2000-01-01" } });
await me("POST", "/api/auth/login", { email: EMAIL, password: "Member-pass-123" });
// Quyền rõ ràng (không dựa vào quyền mặc định của tài khoản mới, có thể đã bị bộ kiểm thử khác đổi): mọi model, mọi tính năng
// (Synchro Code + Cloud sandbox để có trình duyệt của Synchro).
{
  let cookie = process.env.SYNCHRO_ADMIN_COOKIE ?? "";
  const admin = async (method, p, body) => {
    const r = await fetch(B + p, { method, headers: { "content-type": "application/json", origin: B, cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie?.() ?? []) if (c.startsWith("synchro_session=")) cookie = c.split(";")[0];
    return r.json().catch(() => null);
  };
  if (!cookie) await admin("POST", "/api/auth/login", { email: "admin@synchro.test", password: "synchro-mock-123" });
  const u = (await admin("GET", "/api/admin")).users.find((x) => x.email === EMAIL);
  await admin("PATCH", `/api/admin/users/${u.id}`, { action: "set_perms", perms: { models: ["*"], features: Object.fromEntries(Object.keys(u.perms.features).map((k) => [k, true])) } });
}
// Bắt đầu sạch: gỡ trình duyệt còn lại của lần chạy trước, dùng trình duyệt của Synchro làm mặc định.
for (const d of (await me("GET", "/api/browser/ext")).j?.devices ?? []) await me("POST", "/api/browser/ext", { op: "remove", id: d.id });
await me("PATCH", "/api/caps", { browse: true, mine: false });
// Lượt Levitate của lần chạy trước dạy Brain câu "trên Chrome của tôi"; nhắc lại câu đó là đổi trình duyệt model chọn.
await me("DELETE", "/api/brain");
const last = async () => (await fetch(`${MOCK}/_debug/last`)).json();
const ask = (model, text, extra = {}) => me("POST", "/api/llm", { system: "", model, skills: true, messages: [{ role: "user", content: text }], ...extra });
const MINE = `#browser mở ${PAGE} trên Chrome của tôi rồi làm bài giúp mình`;

console.log("1. Chưa ghép nối: model vẫn có tham số chọn trình duyệt, nhờ “Chrome của tôi” thì báo chưa kết nối (không tự làm ở trình duyệt khác)");
let r = await me("GET", "/api/browser/ext");
ok(r.s === 200 && r.j.allowed === true && r.j.devices.length === 0 && r.j.connected === false && r.j.target === "synchro", "GET /api/browser/ext: chưa có trình duyệt nào, mặc định trình duyệt của Synchro", JSON.stringify(r.j));
r = await me("GET", "/api/caps");
ok(r.j.paired === false && r.j.caps.mine === false && r.j.locks.mine === undefined, "Cài đặt → Extension: chưa ghép nối, chưa dùng Chrome của bạn", JSON.stringify(r.j));
r = await ask("anthropic/claude-haiku-5-5", MINE);
const L0 = await last();
const nav = L0.anthropic.tools?.find((t) => t.name === "browser_navigate");
ok(nav?.input_schema?.properties?.browser?.enum?.join() === "synchro,user", "browser_navigate có tham số browser (synchro / user)", JSON.stringify(nav));
ok(/Chrome \/ Edge \/ Brave của chính người dùng/.test(JSON.stringify(L0.anthropic.system)), "hướng dẫn <browser> nói về Chrome của người dùng");
ok(r.s === 200 && /Chưa làm được trên trình duyệt: Chrome của người dùng chưa kết nối/.test(r.j?.text ?? ""), "nhờ làm trên Chrome của tôi khi chưa kết nối → báo rõ, kèm cách cài", JSON.stringify(r.j).slice(0, 300));

console.log("2. Ghép nối bằng mã một lần, khóa riêng của trình duyệt");
ok((await raw("/api/browser/ext/pair", { code: "AAAA-BBBB" })).s === 400, "mã sai → 400");
ok((await raw("/api/browser/ext/connect", {})).s === 401, "xin vé không có khóa → 401");
ok((await raw("/api/browser/ext/connect", {}, { authorization: "Bearer sxt_khong-co-that-0123456789abcdef" })).s === 401, "khóa không có thật → 401");
const code = (await me("POST", "/api/browser/ext", { op: "code" })).j;
ok(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(code?.code ?? "") && code.expiresAt > Date.now() + 9 * 60_000, "mã ghép nối dạng ABCD-EFGH, hết hạn sau 10 phút", JSON.stringify(code));
ok((await me("POST", "/api/browser/ext", { op: "code" }, { origin: "https://evil.example" })).s === 403, "lấy mã từ trang khác (CSRF) → 403");

const chrome = findChrome();
if (!chrome) {
  console.log("  (máy này không có Chrome / Chromium: bỏ qua phần chạy tiện ích giả lập)");
} else {
  const PROFILE = path.resolve("data-mock/ext-test");
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const proc = spawn(process.execPath, ["tools/mock-extension.mjs", "--server", B, "--code", code.code, "--headless", "--mute-audio", "--quiet", "--profile", PROFILE], { stdio: ["ignore", "pipe", "inherit"] });
  const ready = await new Promise((res) => { let buf = ""; proc.stdout.on("data", (d) => { buf += d; const l = buf.split("\n").find((x) => x.startsWith("{")); if (l) res(JSON.parse(l)); }); proc.on("exit", () => res(null)); setTimeout(() => res(null), 30_000); });
  ok(!!ready?.control, "tiện ích giả lập bật Chrome thật và ghép nối xong", JSON.stringify(ready));
  const ctl = (p, body) => fetch(`http://127.0.0.1:${ready.control}${p}`, { method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined }).then((x) => x.json());
  const DT = `http://127.0.0.1:${ready?.devtools}`;
  // Chạy JS trong một tab của Chrome giả lập (như người dùng thao tác trên trang).
  const inTab = async (match, expr) => {
    const t = (await devJson(`${DT}/json/list`)).find((x) => x.type === "page" && match(x.url));
    if (!t) return undefined;
    const c = await CDP.open(`ws://127.0.0.1:${ready.devtools}/devtools/page/${t.id}`);
    try { return (await c.send("Runtime.evaluate", { expression: expr, returnByValue: true })).result.value; } finally { c.close(); }
  };
  try {
    for (let i = 0; i < 40 && !(await me("GET", "/api/browser/ext")).j?.connected; i++) await sleep(250);
    r = await me("GET", "/api/browser/ext");
    const dev = r.j.devices[0];
    ok(r.j.connected && r.j.devices.length === 1 && dev.connected && dev.scope === "group" && /Chrome giả lập/.test(dev.name), "trình duyệt đã kết nối, mặc định chỉ tab Synchro (group)", JSON.stringify(r.j));
    ok((await raw("/api/browser/ext/pair", { code: code.code })).s === 400, "mã đã dùng không dùng lại được");
    r = await me("GET", "/api/caps");
    ok(r.j.paired === true && r.j.caps.mine === true, "trình duyệt đầu tiên: từ giờ Synchro làm mặc định trên Chrome của bạn", JSON.stringify(r.j));
    ok((await me("GET", "/api/browser")).j?.target === "user", "GET /api/browser: mặc định Chrome của bạn");

    console.log("3. Model khóa API làm xong bài trên Chrome của người dùng (qua tiện ích), tab riêng trong nhóm Synchro");
    for (const model of ["anthropic/claude-haiku-5-5", "openai/gpt-6-luna", "google/gemini-3.8-flash"]) {
      const t0 = Date.now();
      r = await ask(model, MINE);
      ok(r.s === 200 && /Đã làm xong trên Chrome của bạn/.test(r.j?.text ?? "") && /6\/6 thao tác/.test(r.j.text) && /Trang cuối: Đã nộp bài/.test(r.j.text), `${model}: 6/6 thao tác trên Chrome của bạn, trang cuối "Đã nộp bài" (${Date.now() - t0} ms)`, JSON.stringify(r.j).slice(0, 400));
    }
    const L = await last();
    const tr = L.anthropic.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "tool_result");
    ok(tr.some((b) => Array.isArray(b.content) && b.content.some((x) => x.type === "image" && x.source?.data?.length > 1000)), "ảnh chụp từ Chrome của người dùng tới model");
    let st = await ctl("/state");
    const quiz = st.tabs.filter((t) => t.url.startsWith(PAGE));
    ok(quiz.length >= 1 && quiz.every((t) => t.groupId > 0) && st.tabs.some((t) => t.url === "about:blank" && t.groupId === -1), "trang mở ở tab riêng trong nhóm “Synchro”, tab sẵn có của người dùng không bị đụng", JSON.stringify(st.tabs));
    ok(st.control.attached.length === 0 && (await inTab((u) => u.startsWith(PAGE), "!!document.querySelector('synchro-control')")) === false, "hết lượt: thôi điều khiển (ngắt chrome.debugger, gỡ dải điều khiển)", JSON.stringify(st.control));
    r = await me("GET", "/api/browser/ext");
    ok(r.j.devices[0].tab?.url?.startsWith(PAGE) && r.j.devices[0].last?.label, "Synchro biết tab đang làm và thao tác gần nhất (khung trình duyệt hiện ra)", JSON.stringify(r.j.devices[0]));

    console.log("4. Mặc định theo lựa chọn của người dùng; model nói rõ thì theo model");
    r = await ask("anthropic/claude-haiku-5-5", `#browser mở ${PAGE}?mac-dinh=1 rồi làm bài`);
    st = await ctl("/state");
    ok(/Đã làm xong/.test(r.j?.text ?? "") && st.tabs.some((t) => t.url.includes("mac-dinh=1")), "không nói trình duyệt → làm trên Chrome của bạn (đang là mặc định)", JSON.stringify(r.j).slice(0, 200));
    await me("PATCH", "/api/caps", { mine: false });
    r = await ask("anthropic/claude-haiku-5-5", `#browser mở ${PAGE}?mac-dinh=2 rồi làm bài`);
    st = await ctl("/state");
    ok(/Đã làm xong trên trình duyệt/.test(r.j?.text ?? "") && !st.tabs.some((t) => t.url.includes("mac-dinh=2")), "đổi mặc định sang trình duyệt của Synchro → không đụng Chrome của bạn", JSON.stringify(r.j).slice(0, 200));
    r = await ask("anthropic/claude-haiku-5-5", `#browser mở ${PAGE}?ro=1 trên Chrome của tôi rồi làm bài`);
    st = await ctl("/state");
    ok(/Đã làm xong trên Chrome của bạn/.test(r.j?.text ?? "") && st.tabs.some((t) => t.url.includes("ro=1")), "nói “Chrome của tôi” → vẫn làm trên Chrome của bạn", JSON.stringify(r.j).slice(0, 200));
    await me("PATCH", "/api/caps", { mine: true });

    console.log("4b. Cùng tài khoản, chat trong Synchro Desktop: dùng ngay kết nối đang có, tab riêng của Desktop");
    {
      const DESK = { "user-agent": "Mozilla/5.0 Chrome/140 SynchroDesktop/1.2.0" };
      const seen = (await me("GET", "/api/browser/ext", undefined, DESK)).j;
      ok(seen.here === "desktop" && seen.surfaces.desktop.via === "web" && !seen.surfaces.desktop.paired,
        "Desktop chưa ghép: dùng chung kết nối Web", JSON.stringify(seen.surfaces));
      const body = { model: "anthropic/claude-haiku-5-5", system: "", skills: true, surface: "web",
        messages: [{ role: "user", content: `#browser mở ${PAGE}?noi=desktop trên Chrome của tôi rồi làm bài` }] };
      r = await me("POST", "/api/llm", body, DESK);
      st = await ctl("/state");
      const mine = st.tabs.find((t) => t.url.includes("noi=desktop")), web = st.tabs.find((t) => t.url.includes("ro=1"));
      ok(r.s === 200 && mine?.groupId > 0 && mine.groupId !== web?.groupId,
        "tab của Desktop ở nhóm khác nhóm của Web (nơi chat do máy chủ xác định)", JSON.stringify(st.tabs));
      await me("POST", "/api/browser/ext", { op: "off", surface: "desktop", off: true });
      r = await me("POST", "/api/llm", body, DESK);
      ok(/đã tắt Chrome cho Synchro Desktop/.test(r.j?.text ?? ""), "tắt Desktop: model báo đang tắt",
        JSON.stringify(r.j).slice(0, 300));
      r = await ask("anthropic/claude-haiku-5-5", `#browser mở ${PAGE}?noi=web trên Chrome của tôi rồi làm bài`);
      ok(/Đã làm xong trên Chrome của bạn/.test(r.j?.text ?? ""), "chat ở web không bị ảnh hưởng",
        JSON.stringify(r.j).slice(0, 300));
      // Synchro Code cũng theo đúng nơi đang gọi: tab ở nhóm của nơi đó, và nơi đã tắt thì không đụng tới Chrome.
      const code = async (tag, headers) => {
        const x = await me("POST", "/api/agent", { sid: `${Date.now()}`, model: "anthropic/claude-haiku-5-5",
          perm: { mode: "auto", allow: [] },
          messages: [{ role: "user", content: `#browser mở ${PAGE}?noi=${tag} trên Chrome của tôi rồi làm bài` }],
        }, headers);
        return { x, tab: (await ctl("/state")).tabs.find((t) => t.url.includes(`noi=${tag}`)) };
      };
      const cw = await code("code-web"), cd = await code("code-desktop", DESK);
      ok(cw.tab?.groupId === web?.groupId, "Code ở web: làm trong nhóm tab của Web", JSON.stringify(cw).slice(0, 500));
      ok(cd.x.s === 200 && !cd.tab, "Code ở Desktop đang tắt: không mở gì trong Chrome",
        JSON.stringify(cd).slice(0, 500));
      await me("POST", "/api/browser/ext", { op: "off", surface: "desktop", off: false });
    }

    console.log("5. Gói subscription (Claude Code) qua cầu nối MCP; phạm vi tab; không bao giờ điều khiển chính Synchro");
    const mcode = async () => /id="code"[^>]*>([^<]+)</.exec(await fetch(`${MOCK}/mock-login/claude`).then((x) => x.text()))?.[1];
    await me("POST", "/api/engines/claude/login/start", {});
    ok((await me("POST", "/api/engines/claude/login/code", { code: await mcode() })).s === 200, "đăng nhập gói Claude (giả lập)");
    const own = await ctl("/open", { url: `${PAGE}?cua-toi=1` });
    await ctl("/open", { url: `${B}/` });
    await sleep(800);
    // Danh sách tab model nhận được (kết quả đầy đủ của browser_tabs trong lời gọi model kế tiếp).
    const list = async () => {
      await ask("anthropic/claude-haiku-5-5", `#tool=browser_tabs #args={"op":"list","browser":"user"}`);
      const msgs = (await last()).anthropic.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []));
      const res = msgs.filter((b) => b.type === "tool_result").pop();
      return typeof res?.content === "string" ? res.content : JSON.stringify(res?.content ?? "");
    };
    // Mặc định của tiện ích là "group" (chỉ tab Synchro); toàn quyền phải do người dùng chọn rõ trong cửa sổ tiện ích.
    await ctl("/scope", { scope: "all" });
    let txt = await list();
    ok(/Các tab:/.test(txt) && txt.includes("cua-toi=1"), "toàn quyền: model thấy cả tab người dùng tự mở", txt.slice(0, 400));
    ok(!txt.includes(new URL(B).host), "không liệt kê tab của chính Synchro (trang chat)", txt.slice(0, 400));
    await ctl("/scope", { scope: "group" });
    txt = await list();
    ok(!txt.includes("cua-toi=1") && txt.includes("browser-quiz"), "chỉ nhóm tab Synchro: tab người dùng tự mở bị ẩn, tab Synchro vẫn thấy", txt.slice(0, 400));
    await ctl("/share", { tab: own.tab, on: true });
    txt = await list();
    ok(txt.includes("cua-toi=1"), "người dùng chia sẻ tab → Synchro dùng được tab đó", txt.slice(0, 400));
    ok((await me("GET", "/api/browser/ext")).j.devices[0].scope === "group", "Synchro biết phạm vi người dùng chọn");
    await ctl("/scope", { scope: "all" });
    r = await ask("sub-claude/sonnet", `#tool=browser_navigate #args={"url":"${PAGE}?mcp=1","browser":"user"}`);
    ok(/đã dùng browser_navigate: Đã mở trang\..*Bài kiểm tra thử/.test(r.j?.text ?? ""), "Claude Code mở trang trên Chrome của người dùng qua mcp__synchro__browser_navigate", JSON.stringify(r.j).slice(0, 300));
    // Gói Codex và Antigravity: cùng công cụ qua cầu nối MCP, làm trên Chrome của người dùng.
    for (const cli of ["codex", "agy"]) await me("POST", `/api/engines/${cli}/logout`);
    const cx = await me("POST", "/api/engines/codex/login/start", {});
    await fetch(`${MOCK}/mock-login/codex/approve?code=${cx.j?.userCode}`);
    for (let i = 0; i < 20 && !(await me("GET", "/api/engines/codex/status?fresh=1")).j?.loggedIn; i++) await sleep(500);
    await me("POST", "/api/engines/agy/login/start", {});
    const agyCode = /id="code"[^>]*>([^<]+)</.exec(await fetch(`${MOCK}/mock-login/agy`).then((x) => x.text()))?.[1];
    ok((await me("POST", "/api/engines/agy/login/code", { code: agyCode })).j?.state === "done", "đăng nhập gói Codex và Antigravity (giả lập)");
    for (const [model, tag] of [["sub-codex/gpt-6.1-sol", "codex"], ["sub-agy/gemini-3.8-flash", "agy"]]) {
      r = await ask(model, `#tool=browser_navigate #args={"url":"${PAGE}?${tag}=1","browser":"user"}`);
      const tabsNow = (await ctl("/state")).tabs;
      ok(/browser_navigate/.test(r.j?.text ?? "") && tabsNow.some((t) => t.url.includes(`${tag}=1`)), `${model} mở trang trên Chrome của người dùng qua cầu nối MCP`, JSON.stringify(r.j).slice(0, 300));
    }

    console.log("5b. Tệp đính kèm trong chat → tải lên trang trên Chrome của người dùng; tải về rồi đọc nội dung");
    {
      const LABP = `${MOCK}/_fixture/browser-lab`, M = "anthropic/claude-haiku-5-5", CV = "Họ tên: Nguyễn Thị Hương\nKinh nghiệm: 5 năm\n";
      // Đính kèm như khung chat: tải tệp lên /api/files rồi lấy khối nội dung (/api/files/context) gửi cùng tin nhắn.
      const fd = new FormData(); fd.append("file", new Blob([CV], { type: "text/plain" }), "cv-huong.txt");
      const up = await fetch(B + "/api/files", { method: "POST", headers: { origin: B, cookie: me.cookie() }, body: fd }).then((x) => x.json());
      const blocks = (await me("POST", "/api/files/context", { ids: [up.id], names: { [up.id]: "cv-huong.txt" }, query: "" })).j?.blocks ?? [];
      const turn = (text) => me("POST", "/api/llm", { system: "", model: M, skills: true, messages: [{ role: "user", content: [...blocks, { type: "text", text }] }] });
      await ask(M, `#tool=browser_navigate #args={"url":"${LABP}","browser":"user"}`);
      r = await ask(M, `#tool=browser_find #args={"query":"Chọn tệp CV","browser":"user"}`);
      const cvRef = Number(/\[(\d+)\] button "Chọn tệp CV"/.exec(r.j?.text ?? "")?.[1]);
      r = await turn(`#tool=browser_upload #args={"ref":${cvRef},"file":"cv-huong.txt","browser":"user"}`);
      const cvNow = await inTab((u) => u.startsWith(LABP), "JSON.stringify(window.lab().cv)");
      ok(/Đã chọn tệp: cv-huong\.txt/.test(r.j?.text ?? "") && cvNow === JSON.stringify([`cv-huong.txt:${Buffer.byteLength(CV)}`]), "tệp người dùng đính kèm trong chat được tải lên trang trên Chrome của họ (nút tải lên mở ô chọn tệp ẩn)", `${cvNow} ${JSON.stringify(r.j).slice(0, 300)}`);
      r = await turn(`#tool=browser_upload #args={"ref":${cvRef},"file":"khong-co.pdf","browser":"user"}`);
      ok(/Không thấy tệp "khong-co\.pdf".*cv-huong\.txt/.test(r.j?.text ?? ""), "tệp không có trong đoạn chat: báo rõ, kèm tên các tệp đang có", JSON.stringify(r.j).slice(0, 300));
      r = await ask(M, `#tool=browser_find #args={"query":"Tải bảng giá","browser":"user"}`);
      const dlRef = Number(/\[(\d+)\] link "Tải bảng giá"/.exec(r.j?.text ?? "")?.[1]);
      await ask(M, `#tool=browser_click #args={"ref":${dlRef},"browser":"user"}`);
      await sleep(800);
      r = await ask(M, `#tool=browser_downloads #args={"op":"read","name":"bang-gia.csv","browser":"user"}`);
      ok(/Tệp đã tải về: bang-gia\.csv/.test(r.j?.text ?? "") && /Áo khoác/.test(r.j?.text ?? "") && /450000/.test(r.j?.text ?? ""), "tải tệp về trên Chrome rồi đọc nội dung cho model (bảng giá CSV)", JSON.stringify(r.j).slice(0, 400));
    }

    console.log("6. Dừng ngay trong Chrome (nút Dừng trên dải điều khiển) dừng cả lượt; lượt sau làm tiếp được");
    const runOf = async (text) => (await me("POST", "/api/llm", { system: "", model: "anthropic/claude-haiku-5-5", skills: true, async: true, messages: [{ role: "user", content: text }] })).j?.run;
    const waitRun = async (id, ms = 30_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) { const x = (await me("GET", `/api/runs/${id}?json=1`)).j?.run; if (x && x.status !== "running") return x; } return null; };
    let t0 = Date.now();
    let run = await runOf(`#tool=browser_wait #args={"ms":25000,"browser":"user"}`);
    for (let i = 0; i < 40; i++) { const c = (await ctl("/state")).control; if (c.acting && c.attached.length) break; await sleep(200); }
    // Tab Synchro đang làm (theo tiện ích).
    const st6 = await ctl("/state"), curUrl = st6.tabs.find((t) => String(t.id) === st6.control.tab)?.url ?? "";
    const here = (u) => u === curUrl;
    const shown = await inTab(here, "!!document.querySelector('synchro-control')");
    ok(shown === true, "đang điều khiển: trang có dải “Synchro đang điều khiển tab này”");
    await inTab(here, "window.__synchroStop && (window.__synchroStop('stop'), true)");
    let done = await waitRun(run);
    ok(done?.result?.cancelled === true && Date.now() - t0 < 15_000, `bấm Dừng trong trang → lượt dừng ngay (${Date.now() - t0} ms, không chờ hết 25 giây)`, JSON.stringify(done).slice(0, 400));
    ok(done?.events?.some((e) => e.kind === "ui" && e.text === "browser:user"), "khung chat được báo Synchro làm trên Chrome của bạn (mở khung trạng thái)");
    ok((await inTab(here, "!!document.querySelector('synchro-control')")) === false && (await ctl("/state")).control.attached.length === 0, "dừng xong: gỡ dải điều khiển, ngắt chrome.debugger");
    r = await ask("anthropic/claude-haiku-5-5", MINE);
    ok(/Đã làm xong trên Chrome của bạn/.test(r.j?.text ?? ""), "lượt mới sau khi dừng: làm bình thường", JSON.stringify(r.j).slice(0, 200));
    t0 = Date.now();
    run = await runOf(`#tool=browser_wait #args={"ms":25000,"browser":"user"}`);
    for (let i = 0; i < 40; i++) { const c = (await ctl("/state")).control; if (c.acting && c.attached.length) break; await sleep(200); }
    await me("POST", "/api/browser/ext", { op: "stop" });
    done = await waitRun(run);
    ok(done?.status === "done" && Date.now() - t0 < 15_000, `nút Dừng ở khung trình duyệt của Synchro dừng thao tác trên Chrome (${Date.now() - t0} ms)`, JSON.stringify(done).slice(0, 300));
    t0 = Date.now();
    run = await runOf(`#tool=browser_wait #args={"ms":25000,"browser":"user"}`);
    for (let i = 0; i < 40; i++) { const c = (await ctl("/state")).control; if (c.acting && c.attached.length) break; await sleep(200); }
    await ctl("/cancel", {});
    done = await waitRun(run);
    ok(done?.result?.cancelled === true && Date.now() - t0 < 15_000, "bấm Hủy trên thanh “đang gỡ lỗi” của Chrome cũng là Dừng", JSON.stringify(done).slice(0, 300));

    console.log("6b. Tạm dừng / Tiếp tục trong Chrome: thao tác kế tiếp chờ tới khi bấm Tiếp tục; Dừng lúc đang tạm dừng thì dừng hẳn");
    const st6b = await ctl("/pause", {});
    ok(st6b.paused === true && (await ctl("/state")).control.paused === true, "bấm Tạm dừng: tiện ích ở trạng thái tạm dừng", JSON.stringify(st6b));
    t0 = Date.now();
    run = await runOf(`#tool=browser_wait #args={"ms":200,"browser":"user"}`);
    await sleep(2500);
    let held = (await me("GET", `/api/runs/${run}?json=1`)).j?.run;
    ok(held?.status === "running", "đang tạm dừng: thao tác kế tiếp chờ, lượt chưa xong sau 2,5 giây", JSON.stringify(held).slice(0, 200));
    ok((await ctl("/resume", {})).paused === false, "bấm Tiếp tục");
    done = await waitRun(run);
    ok(done?.status === "done" && !done?.result?.cancelled && Date.now() - t0 >= 2500, `Tiếp tục: thao tác chạy, lượt xong (${Date.now() - t0} ms)`, JSON.stringify(done).slice(0, 300));
    await ctl("/pause", {});
    t0 = Date.now();
    run = await runOf(`#tool=browser_wait #args={"ms":200,"browser":"user"}`);
    await sleep(1500);
    await ctl("/stop", {});
    done = await waitRun(run);
    ok(done?.result?.cancelled === true && Date.now() - t0 < 15_000 && (await ctl("/state")).control.paused === false, "bấm Dừng lúc đang tạm dừng: lượt dừng ngay, hết tạm dừng", JSON.stringify(done).slice(0, 300));

    console.log("7. Gỡ trình duyệt khỏi Synchro");
    const id = (await me("GET", "/api/browser/ext")).j.devices[0].id;
    r = await me("POST", "/api/browser/ext", { op: "remove", id });
    ok(r.s === 200 && r.j.devices.length === 0, "gỡ trình duyệt", JSON.stringify(r.j));
    for (let i = 0; i < 20 && (await ctl("/state")).link.state !== "unpaired"; i++) await sleep(200);
    st = await ctl("/state");
    ok(st.link.state === "unpaired" && !st.store.paired, "tiện ích nhận tin bị gỡ: xóa khóa, quay về màn hình ghép nối", JSON.stringify(st.link));
    r = await me("GET", "/api/caps");
    ok(r.j.paired === false && r.j.caps.mine === false, "không còn trình duyệt nào → về trình duyệt của Synchro", JSON.stringify(r.j));
    r = await ask("anthropic/claude-haiku-5-5", MINE);
    ok(/Chrome của người dùng chưa kết nối/.test(r.j?.text ?? ""), "nhờ Chrome của tôi sau khi gỡ → báo chưa kết nối", JSON.stringify(r.j).slice(0, 200));
  } finally {
    await ctl("/quit", {}).catch(() => {});
    proc.kill("SIGTERM");
  }
}

console.log("8. Tải tiện ích (.zip) gắn sẵn địa chỉ Synchro này");
const zr = await fetch(`${B}/api/browser/ext/download`);
const zip = await JSZip.loadAsync(Buffer.from(await zr.arrayBuffer())).catch(() => null);
const file = (p) => zip?.file(p)?.async("string");
const manifest = JSON.parse((await file("manifest.json")) ?? "{}");
ok(zr.status === 200 && zr.headers.get("content-type") === "application/zip" && /synchro-chrome\.zip/.test(zr.headers.get("content-disposition") ?? ""), "tải tệp synchro-chrome.zip", `${zr.status} ${zr.headers.get("content-type")}`);
ok(!!zip?.file("manifest.json") && !Object.keys(zip?.files ?? {}).some((n) => /^[^/]+\/manifest\.json$/.test(n)), "manifest.json nằm ngay ở gốc tệp zip: giải nén bằng Windows (Extract All) hay macOS đều được thư mục có manifest.json ngay bên trong", Object.keys(zip?.files ?? {}).slice(0, 5).join(", "));
ok(manifest.manifest_version === 3 && manifest.permissions?.includes("debugger") && manifest.background?.type === "module", "manifest V3, quyền debugger, service worker dạng module", JSON.stringify(manifest));
ok((await file("act.js")) === fs.readFileSync("workspace/browser-act.mjs", "utf8"), "act.js đúng là lõi thao tác của trình duyệt Synchro (workspace/browser-act.mjs)");
ok((await file("config.js"))?.includes(JSON.stringify(B)), "config.js ghi sẵn địa chỉ Synchro", await file("config.js"));
ok(!!(await file("background.js")) && !!(await file("popup.html")) && !!(await file("_locales/vi/messages.json")) && !zip?.file("build.mjs"), "đủ tệp của tiện ích, không kèm công cụ đóng gói");
const icons = [...Object.values(manifest.icons ?? {}), ...Object.values(manifest.action?.default_icon ?? {}), ...[16, 24, 32].map((n) => `icons/toolbar-dark-${n}.png`), "brand.js"];
ok(icons.length >= 11 && icons.every((p) => !!zip?.file(p)), "logo Synchro: biểu tượng tiện ích, biểu tượng thanh công cụ bản sáng và bản tối, logo cho cửa sổ tiện ích", icons.filter((p) => !zip?.file(p)).join(", "));
ok(manifest.permissions?.includes("offscreen") && /MATCH_MEDIA/.test((await file("background.js")) ?? "") && !!(await file("theme.html")), "đổi logo trên thanh công cụ theo theme sáng / tối của trình duyệt");

console.log("9. Quản trị viên tắt “Your Chrome” (Quyền truy cập): không ghép nối, không kết nối, model không điều khiển Chrome; bật lại thì như cũ");
{
  let cookie = process.env.SYNCHRO_ADMIN_COOKIE ?? "";
  const admin = async (method, p, body) => {
    const r = await fetch(B + p, { method, headers: { "content-type": "application/json", origin: B, cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie?.() ?? []) if (c.startsWith("synchro_session=")) cookie = c.split(";")[0];
    return r.json().catch(() => null);
  };
  if (!cookie) await admin("POST", "/api/auth/login", { email: "admin@synchro.test", password: "synchro-mock-123" });
  const u = (await admin("GET", "/api/admin")).users.find((x) => x.email === EMAIL);
  const setChrome = (on) => admin("PATCH", `/api/admin/users/${u.id}`, { action: "set_perms", perms: { models: ["*"], features: { ...Object.fromEntries(Object.keys(u.perms.features).map((k) => [k, true])), chrome: on } } });
  ok("chrome" in u.perms.features && u.perms.features.chrome === true, "Quyền truy cập có mục Your Chrome, mặc định bật", JSON.stringify(u.perms.features));
  // Ghép nối một trình duyệt và lấy sẵn một mã khi còn được phép.
  const c1 = (await me("POST", "/api/browser/ext", { op: "code" })).j.code;
  const paired = await raw("/api/browser/ext/pair", { code: c1, name: "Chrome thử khóa" });
  const c2 = (await me("POST", "/api/browser/ext", { op: "code" })).j.code;
  ok(paired.s === 200 && !!paired.j.token && !!c2, "còn được phép: ghép nối được", JSON.stringify(paired.j).slice(0, 200));
  await me("PATCH", "/api/caps", { browse: true, mine: true });
  await setChrome(false);
  r = await me("GET", "/api/caps");
  ok(r.j.locks.mine === "admin" && r.j.caps.mine === false && r.j.paired === false && r.j.caps.browse === true, "Cài đặt → Extension: Chrome của bạn bị khóa bởi quản trị viên, trình duyệt của Synchro vẫn dùng được", JSON.stringify(r.j));
  r = await me("GET", "/api/browser/ext");
  ok(r.j.allowed === false && r.j.locked === true && r.j.connected === false && r.j.target === "synchro", "GET /api/browser/ext: không cho dùng, mặc định trình duyệt của Synchro", JSON.stringify(r.j).slice(0, 300));
  ok((await me("GET", "/api/browser")).j?.ext?.allowed === false, "GET /api/browser: tiện ích không dùng được");
  r = await me("POST", "/api/browser/ext", { op: "code" });
  ok(r.s === 403 && /Quản trị viên chưa cho phép/.test(r.j?.error ?? ""), "không lấy được mã ghép nối mới", JSON.stringify(r.j));
  r = await raw("/api/browser/ext/pair", { code: c2, name: "Chrome lấy mã trước khi khóa" });
  ok(r.s === 403 && (await me("GET", "/api/browser/ext")).j.devices.every((d) => d.name !== "Chrome lấy mã trước khi khóa"), "mã lấy trước khi khóa: không ghép nối được, không tạo trình duyệt", JSON.stringify(r.j));
  r = await raw("/api/browser/ext/connect", {}, { authorization: `Bearer ${paired.j.token}` });
  ok(r.s === 403, "trình duyệt đã ghép nối: không xin được vé kết nối", JSON.stringify(r.j));
  await ask("anthropic/claude-haiku-5-5", MINE);
  const H = await (await fetch(`${MOCK}/_debug/hist`)).json();
  const Lk = (H.anthropic ?? []).map((x) => JSON.stringify(x.messages ?? [])).find((m) => m.includes("Tài khoản này chưa dùng được Chrome của người dùng")) ?? "";
  ok(!!Lk && Lk.includes("Dùng trình duyệt của Synchro"), "nhờ làm trên Chrome của tôi: model được báo Chrome bị khóa, gợi ý dùng trình duyệt của Synchro", Lk.slice(-400) || "không thấy lời gọi nào nhận thông báo khóa");
  await setChrome(true);
  r = await me("GET", "/api/caps");
  ok(r.j.locks.mine === undefined && r.j.paired === true, "bật lại: Chrome của bạn dùng được như cũ", JSON.stringify(r.j));
  ok((await raw("/api/browser/ext/connect", {}, { authorization: `Bearer ${paired.j.token}` })).s === 200, "bật lại: trình duyệt đã ghép nối kết nối lại được");
  for (const d of (await me("GET", "/api/browser/ext")).j?.devices ?? []) await me("POST", "/api/browser/ext", { op: "remove", id: d.id });
  await me("PATCH", "/api/caps", { browse: true, mine: false });
}

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
