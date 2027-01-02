// Bấm Dừng khi Levitate đang chạy một lệnh: lệnh tắt hẳn chứ không chạy ngầm tới hết, tệp không đổi thêm, lượt khép
// ngay nên danh sách phiên thôi báo đang chạy. Lệnh không bị dừng vẫn giữ đúng mã thoát. Cần npm run dev:mock.
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200", J = JSON.stringify;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : J(x).slice(0, 500)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const u = await tempUser(B, "agent-stop", { verified: true });
const sid = String(Date.now());
const turn = (...steps) => {
  const user = `Làm #seq=${J(steps.map(([tool, args]) => ({ tool, args })))}`;
  return fetch(`${B}/api/agent`, { method: "POST",
    headers: { "content-type": "application/json", origin: B, cookie: u.cookie },
    body: J({ sid, system: "", messages: [{ role: "user", content: user }], model: "anthropic/claude-sonnet-5-5",
      node: { id: Date.now(), user }, perm: {} }) }).then((r) => r.text());
};
const info = async () => (await u.api("GET", `/api/agent?json=1&sid=${sid}`)).j;
const has = async (path) => (await u.api("POST", "/api/ws", { op: "read", sid, path })).s === 200;
try {
  await u.api("PATCH", "/api/code/prefs", { permMode: "auto", suggest: false });
  const open = turn(["bash", { command: "echo bat-dau > dau.txt; (sleep 6; echo con > con.txt); echo het > cuoi.txt" }]);
  for (let i = 0; i < 60 && !(await has("dau.txt")); i++) await sleep(250);
  ok((await info()).running === true, "lệnh đang chạy");
  const r = await u.api("DELETE", `/api/agent?sid=${sid}`), at = Date.now();
  ok(r.j?.stopped === true, "máy chủ nhận Dừng", r);
  for (let i = 0; i < 40 && (await info()).running; i++) await sleep(250);
  ok(Date.now() - at < 5000, "lượt khép trong 5 giây", Date.now() - at);
  const end = await open;
  ok(/"stopped":true/.test(end), "trình duyệt biết lượt đã dừng", end.slice(-200));
  const row = (await u.api("GET", "/api/code/sessions")).j.sessions.find((x) => String(x.id) === sid);
  ok(row?.running === false, "danh sách phiên thôi báo đang chạy", row);
  await sleep(Math.max(0, 8000 - (Date.now() - at)));
  ok(!(await has("con.txt")) && !(await has("cuoi.txt")), "lệnh đã tắt: phần sau không ghi thêm tệp nào");

  const fine = await turn(["bash", { command: "echo mot; exit 3" }], ["bash", { command: "echo hai | cat" }]);
  ok(/\[exit 3\]|exit 3/.test(fine) && /hai/.test(fine), "lệnh không bị dừng: giữ mã thoát và đầu ra", fine.slice(0, 900));
} finally { await u.remove(); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
