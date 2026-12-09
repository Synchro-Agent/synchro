// Synchro Code tự chọn agent viết code của hãng, không có mới dùng model thường (npm run dev:mock, CLI giả lập):
// gói Claude đã đăng nhập thì Code chạy trong Claude Code; hãng từ chối vì gói không gồm Claude Code (như gói Free) thì
// chính lượt đó chạy lại bằng model thường của Claude, người dùng chỉ thấy một dòng báo, lượt sau đi thẳng tới model
// thường, bộ chọn của Code đổi nhóm Claude sang model thường kèm lý do; đăng nhập lại thì thử lại Claude Code. Codex
// (app-server) từ chối riêng một model với tài khoản ChatGPT: chỉ model đó chạy bằng khóa API.
const B = process.env.SYNCHRO_URL ?? "http://localhost:3200", M = process.env.MOCK_URL ?? "http://127.0.0.1:4010";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
let cookie = process.env.SYNCHRO_ADMIN_COOKIE ?? "";
const api = async (method, p, body) => {
  const r = await fetch(B + p, { method, headers: { "content-type": "application/json", origin: B, cookie },
    body: body === undefined ? undefined : JSON.stringify(body) });
  for (const c of r.headers.getSetCookie?.() ?? []) if (c.startsWith("synchro_session=")) cookie = c.split(";")[0];
  let j = null;
  try { j = await r.json(); } catch { j = null; }
  return { s: r.status, j };
};
if (!cookie) await api("POST", "/api/auth/login", { email: "admin@synchro.test", password: "synchro-mock-123" });
const codeOf = async (cli) =>
  /id="code"[^>]*>([^<]+)</.exec(await fetch(`${M}/mock-login/${cli}`).then((r) => r.text()))?.[1];
const loginClaude = async () => {
  await api("POST", "/api/engines/claude/login/start", {});
  return (await api("POST", "/api/engines/claude/login/code", { code: await codeOf("claude") })).j?.state === "done";
};
// Một lượt Synchro Code: đọc NDJSON tới khi xong.
const turn = async (model, text, sid) => {
  const headers = { "content-type": "application/json", origin: B, cookie };
  const r = await fetch(`${B}/api/agent`, { method: "POST", headers,
    body: JSON.stringify({ sid, model, messages: [{ role: "user", content: text }] }) });
  if (!r.ok) return { status: r.status, events: [], error: (await r.json().catch(() => ({}))).error };
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = "";
  const events = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (l) events.push(JSON.parse(l));
    }
  }
  return { status: r.status, events, done: events.find((e) => e.t === "done"),
    error: events.find((e) => e.t === "error")?.error };
};
const group = async (kind) => (await api("GET", "/api/models")).j?.providers?.find((p) => p.kind === kind);
const claudeGroup = () => group("anthropic");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const loginCodex = async () => {
  const cx = await api("POST", "/api/engines/codex/login/start", {});
  await fetch(`${M}/mock-login/codex/approve?code=${cx.j?.userCode}`);
  for (let i = 0; i < 20; i++) {
    if ((await api("GET", "/api/engines/codex/status?fresh=1")).j?.loggedIn) return true;
    await sleep(500);
  }
  return false;
};

await api("POST", "/api/engines/claude/logout");
await api("POST", "/api/engines/codex/logout");
try {
  console.log("1. Gói Claude đã đăng nhập: Code chạy trong Claude Code");
  ok(await loginClaude(), "đã đăng nhập gói Claude");
  let g = await claudeGroup();
  ok(g?.source === "plan" && g.code?.on && g.code.agent === "Claude Code" && !g.code.models,
    "nhóm Claude ở Code là Claude Code", g?.code);

  console.log("2. Hãng từ chối vì gói không gồm Claude Code");
  const sid = String(1790000000000 + Math.floor(Math.random() * 1e6));
  const t0 = Date.now();
  let r = await turn("sub-claude/sonnet", "[mock:notinplan] Viết hàm cộng hai số", sid);
  const swap = r.events.find((e) => e.t === "swap");
  ok(r.status === 200 && swap?.model?.startsWith("anthropic/") && swap.missing === "Claude Code"
    && swap.plan === "Claude",
    "chạy lại bằng model thường của Claude, báo một dòng", r.events.map((e) => e.t));
  ok(!!r.done && !r.error, "lượt xong, không có lỗi đáng sợ", r.error ?? r.events.slice(-3));
  ok(Date.now() - t0 < 60_000, "không chờ CLI tự thử lại", Date.now() - t0);
  g = await claudeGroup();
  ok(g?.code?.why === "upgrade" && g.code.plan === "Claude" && !g.code.on && g.code.models?.length
    && g.code.models.every((m) => m.key.startsWith("anthropic/")),
    "bộ chọn của Code: nhóm Claude là model thường kèm lý do", g?.code);
  ok(g?.source === "plan" && g.models.every((m) => m.key.startsWith("sub-claude/")), "bộ chọn của chat không đổi");
  // Lời từ chối nằm trong cơ sở dữ liệu: lượt sau (kể cả sau khi máy chủ khởi động lại) đi thẳng tới model thường.
  const st = (await api("GET", "/api/engines/claude/status")).j;
  ok(st?.loggedIn && !st.relogin, "không bị coi là mất đăng nhập", st);

  console.log("3. Lượt sau đi thẳng tới model thường");
  r = await turn("sub-claude/sonnet", "Thêm chú thích cho hàm", sid);
  const sw2 = r.events.find((e) => e.t === "swap");
  ok(r.events[0]?.t === "swap" || (sw2 && r.events.indexOf(sw2) <= 1), "đổi ngay từ đầu, không thử lại gói",
    r.events.map((e) => e.t));
  ok(!!r.done && !r.error, "lượt xong", r.error);

  console.log("4. Đăng nhập lại: thử lại Claude Code");
  await api("POST", "/api/engines/claude/logout");
  ok(await loginClaude(), "đăng nhập lại");
  g = await claudeGroup();
  ok(g?.code?.on && g.code.agent === "Claude Code", "nhóm Claude ở Code lại là Claude Code", g?.code);
  r = await turn("sub-claude/sonnet", "Chào", sid);
  ok(!r.events.some((e) => e.t === "swap") && !!r.done, "lượt chạy trong Claude Code", r.events.map((e) => e.t));

  // Codex chạy qua app-server (mặc định): lời từ chối riêng model với tài khoản ChatGPT là "gói không gồm model này",
  // không phải mất đăng nhập; chỉ model đó chuyển sang khóa API, model khác của gói vẫn chạy trong Codex.
  console.log("5. Codex từ chối riêng một model với tài khoản ChatGPT");
  ok(await loginCodex(), "đã đăng nhập gói ChatGPT");
  let cg = await group("openai");
  const keys = (cg?.models ?? []).map((m) => m.key).filter((k) => k.startsWith("sub-codex/"));
  ok(cg?.code?.on && cg.code.agent === "Codex" && keys.length >= 2, "nhóm ChatGPT ở Code là Codex", cg?.code);
  const [k1, k2] = keys;
  const sid2 = String(1790000000000 + Math.floor(Math.random() * 1e6));
  const t1 = Date.now();
  r = await turn(k1, "[mock:notinplan] Viết hàm nhân hai số", sid2);
  const cs = r.events.find((e) => e.t === "swap");
  ok(r.status === 200 && cs?.model?.startsWith("openai/") && cs.plan === "ChatGPT" && cs.missing !== "Codex",
    "chạy lại bằng model thường của OpenAI, chỉ nói model bị từ chối", JSON.stringify(cs ?? r.events.map((e) => e.t)));
  ok(!!r.done && !r.error, "lượt Codex xong, không có lỗi đáng sợ", r.error ?? r.events.slice(-3));
  ok(Date.now() - t1 < 45_000, "không chờ Codex tự kết nối lại tới hết lượt", Date.now() - t1);
  const cst = (await api("GET", "/api/engines/codex/status")).j;
  ok(cst?.loggedIn && !cst.relogin, "Codex không bị coi là mất đăng nhập", cst);
  cg = await group("openai");
  const left = (cg?.code?.models ?? []).map((m) => m.key);
  ok(cg?.code?.on && !left.includes(k1) && left.includes(k2),
    "bộ chọn của Code: chỉ bỏ model bị từ chối, nhóm vẫn chạy trong Codex", cg?.code);
  r = await turn(k2, "Chào", sid2);
  ok(!r.events.some((e) => e.t === "swap") && !!r.done, "model khác của gói vẫn chạy trong Codex",
    r.error ?? r.events.map((e) => e.t));
} finally {
  await api("POST", "/api/engines/claude/logout");
  await api("POST", "/api/engines/codex/logout");
}
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
