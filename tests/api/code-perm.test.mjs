// "Hỏi trước" phải giữ đúng nghĩa: lệnh nào chạy cũng qua thẻ duyệt, kể cả khi người dùng đổi quyền giữa lượt, thiết bị
// hay tab khác lưu quyền cũ, lần lưu bị hỏng rồi tải lại trang, bộ nhớ trình duyệt đầy, hay cài đặt chưa tải xong.
// Trang và route thật trong một tiến trình (tests/lib/codelab.mjs), không cần máy chủ. Mỗi ca kết thúc bằng rm -rf build.
import { openBrowser, openServer, sleep, steps, until } from "../lib/codelab.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 400));
};
const RM = "rm -rf build", S = await openServer(), B = await openBrowser(S);
const settled = (p) => until(() => p.card() || !p.s.busy, "lượt xong hoặc có thẻ duyệt", 40_000);
/** Gửi rm rồi xem: phải có thẻ, và lệnh chưa chạy. */
const asksRm = async (p, name) => {
  p.s.send(steps(RM));
  await sleep(300); await settled(p);
  // Nhãn trên trang có thể tới sau thẻ (cài đặt tài khoản còn đang tải).
  await until(() => p.s.perm.mode === "ask", "nhãn Hỏi trước", 5000).catch((e) => console.log("  ", e.message));
  ok(p.card()?.detail === RM && !S.ran.includes(RM) && p.s.perm.mode === "ask", name,
    { mode: p.s.perm.mode, sent: B.turns.at(-1), ran: S.ran });
  await done(p);
};
/** Từ chối thẻ còn chờ rồi đóng trang; quên các lệnh đã chạy để ca sau đếm lại từ đầu. */
const done = async (p) => {
  if (p.card()) p.s.answer(p.card().id, false);
  await until(() => !p.s.busy, "lượt dừng");
  p.close(); S.ran.length = 0;
};
/** Phiên có sẵn một lượt, đã chọn Tự động và đã lưu lên máy chủ. */
const session = async () => {
  const p = await B.open();
  p.s.setPermMode("auto"); await sleep(50);
  p.s.send(steps("echo 1")); await sleep(300); await settled(p); await sleep(1600);
  return p;
};
const saved = async (id) => (await S.call("GET", `/api/code/sessions?id=${id}`)).json();
const put = (id, base, data) => S.call("PUT", "/api/code/sessions", { id, title: "x", base, data });

const CASES = {
  "đổi sang Hỏi trước khi lượt Tự động đang chạy": async (name) => {
    const p = await B.open();
    p.s.send(steps("sleep 1", RM));
    await until(() => S.ran.length, "lệnh đầu chạy");
    p.s.setPermMode("ask"); await settled(p);
    ok(p.card()?.detail === RM && !S.ran.includes(RM), name, S.ran);
    await done(p);
  },
  "nới quyền khi lượt đang chạy thì chờ lượt sau": async (name) => {
    const p = await B.open();
    p.s.setPermMode("ask"); await sleep(50);
    p.s.send(steps("mkdir a", RM));
    await until(() => p.card(), "thẻ đầu");
    p.s.setPermMode("auto"); await sleep(100);
    const first = p.card().id;
    p.s.answer(first, true); await until(() => p.card()?.id !== first, "thẻ đầu đóng"); await settled(p);
    ok(p.card()?.detail === RM && !S.ran.includes(RM), name, S.ran);
    await done(p);
  },
  "bỏ các lệnh Luôn cho phép khi lượt đang chạy": async (name) => {
    const p = await B.open();
    p.s.setPermMode("ask"); await sleep(50);
    p.s.send(steps("mkdir a", "sleep 1", "mkdir b"));
    await until(() => p.card(), "thẻ đầu");
    p.s.answer(p.card().id, true, { always: true });
    await until(() => p.card()?.detail === "sleep 1", "thẻ thứ hai");
    const kept = p.s.perm.allow.length;
    p.s.answer(p.card().id, true); await until(() => S.ran.includes("sleep 1"), "lệnh thứ hai chạy");
    p.s.resetAllow(); await until(() => !p.card(), "thẻ thứ hai đóng"); await settled(p);
    ok(kept === 1 && p.card()?.detail === "mkdir b" && !S.ran.includes("mkdir b"), name, { kept, ran: S.ran });
    await done(p);
  },
  "thiết bị khác lưu phiên với quyền cũ": async (name) => {
    let p = await session();
    const old = (await saved(p.sid)).data;
    p.s.setPermMode("ask"); await sleep(1600); p.close();
    p = await B.open(p.sid);
    await put(p.sid, 1, { ...old, ctx: [{ id: 1, name: "a.ts", text: "1", size: 1 }] });
    // Trang hỏi máy chủ theo nhịp vài giây; máy bận thì nhịp đó tới muộn.
    const came = async () => p.s.ctx.length === 1 && (await saved(p.sid)).data.perm.mode === "ask";
    for (const end = Date.now() + 30_000; Date.now() < end && !(await came());) await sleep(250);
    ok(await came(), "phần khác của thiết bị kia vẫn tới", [p.s.ctx, (await saved(p.sid)).data.perm]);
    await asksRm(p, name);
  },
  "chọn Hỏi trước lúc mất mạng rồi tải lại trang": async (name) => {
    let p = await session();
    B.net.offline = true;
    p.s.setPermMode("ask"); await sleep(1600); p.close();
    B.net.offline = false;
    p = await B.open(p.sid); await sleep(6000);
    await asksRm(p, name);
  },
  "bộ nhớ trình duyệt đầy lúc chọn Hỏi trước": async (name) => {
    const p = await session(), before = await saved(p.sid);
    B.net.full = true;
    p.s.setPermMode("ask"); await sleep(100);
    // Bản của máy chủ tới khi lựa chọn mới chưa kịp gửi: bản lưu trên máy vẫn là Tự động.
    await put(p.sid, before.updated, before.data);
    await sleep(6000);
    B.net.full = false;
    await asksRm(p, name);
  },
  "tab thứ hai của phiên đổi thứ khác": async (name) => {
    const p = await session(), tab = await B.open(p.sid);
    await sleep(500);
    p.s.setPermMode("ask"); await sleep(200);
    tab.s.setCtx([{ id: 1, kind: "file", name: "b.ts", text: "1", size: 1 }]);
    await sleep(8000); tab.close();
    await asksRm(p, name);
  },
  "gửi trước khi cài đặt tài khoản (Hỏi trước) tải xong": async (name) => {
    S.prefs({ permMode: "ask" });
    B.net.delay = (u) => (u === "/api/code/prefs" ? 2000 : 0);
    const p = await B.open();
    await asksRm(p, name);
    B.net.delay = () => 0;
  },
};
for (const [name, run] of Object.entries(CASES)) {
  try { await run(name); } catch (e) { ok(false, name, e.message); }
}
console.log(`${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
