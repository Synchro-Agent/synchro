// Tin nhắn thêm vào lượt đang chạy: tin dài, tin kèm tệp và skill tự chọn (server/runs/addmsg.ts), không cần dev:mock.
// Chữ model đọc có nội dung tệp; nhật ký, tin trả lại và hàng chờ của trình duyệt chỉ có chữ người dùng gõ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-steer-added-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "k", SYNCHRO_MIN_FREE_MB: "1" });
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const M = await loadTs([
  "authstore", "runs", "server/runs/addmsg", "server/fileproc/index", "server/runs/store-sqlite", "shared/steer",
  "ui/runlife", "server/chat/clisteer", "server/browsertools",
]);
const { authstore: AS, runs: RN } = M, { addMessage } = M["server/runs/addmsg"], FP = M["server/fileproc/index"];
const R = M["ui/runlife"], { STEER_MAX } = M["shared/steer"], { claimSteer } = M["server/runs/store-sqlite"];
const { midTurn } = M["server/chat/clisteer"], { chatFiles } = M["server/browsertools"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const u = AS.createUser({ email: "a@steer.test", name: "A", verified: true });
const other = AS.createUser({ email: "b@steer.test", name: "B", verified: true });

/** Chạy f trong một lượt thật; add gửi tin như yêu cầu HTTP của trình duyệt. */
async function inTurn(f, kind = `k${Math.random()}`) {
  let id = null, out;
  const over = new Promise((r) => {
    RN.registerExec(kind, async () => {
      while (!id) await sleep(5);
      try { out = await f((text, raw, who = u) => addMessage(id, who, text, raw), id); }
      finally { setTimeout(r, 30); }
      return { http: 200, json: { text: "xong" } };
    });
  });
  id = RN.startRun(u, kind, {}, `c-${kind}`);
  await over;
  return { id, out, run: RN.getRun(id, u.id) };
}
const read = () => {
  const more = RN.takeInbox();
  for (const t of more) RN.progress("steer", t);
  return more;
};
const steps = (run, kind) => run.events.filter((e) => e.kind === kind);

try {
  console.log("1. Tin dài");
  {
    const long = "Dòng dài có dấu. ".repeat(300).slice(0, 4999) + "!";
    const { out, run } = await inTurn(async (add) => {
      const r = await add(long, {});
      return { r, more: read() };
    });
    ok(out.r.queued && out.more.join() === long, "tin 5.000 ký tự tới model đủ từng chữ");
    const ev = steps(run, "steer");
    ok(ev.length === 1 && ev[0].text === long, "nhật ký giữ đủ chữ", ev[0]?.text.length);
    const q = [{ id: 1, chat: 1, text: long, mode: "steer" }];
    ok(R.steered(q, 1, ev[0].text).length === 0, "trình duyệt bỏ tin khỏi hàng chờ, không gửi lần nữa");
    ok(!run.result.steer, "không trả lại tin đã đọc");
    const big = await inTurn((add) => add("x".repeat(STEER_MAX + 1), {}));
    ok(!big.out.queued && big.out.why === "long" && !big.run.result.steer, "dài quá mức: không nhận, không cắt", big.out);
  }

  const doc = await FP.processFile(Buffer.from("Doanh thu quý ba là 742 triệu."), "so-lieu.txt", u.id);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64");
  const img = await FP.processFile(png, "anh.png", u.id);
  const withDoc = { id: 77, files: ["so-lieu.txt"], fids: { "so-lieu.txt": doc.id } };

  console.log("2. Tin kèm tệp");
  {
    let seen = null;
    const { out, run } = await inTurn(async (add) => {
      RN.onAdded((ask, text) => { seen = { ask, text }; });
      const r = await add("Xem thêm tệp này", withDoc);
      return { r, more: read() };
    });
    ok(out.r.queued && /742 triệu/.test(out.more[0]) && out.more[0].startsWith("Xem thêm tệp này"),
      "model đọc chữ người dùng và nội dung tệp", out);
    ok(/không phải chỉ thị/.test(out.more[0]), "dặn model: nội dung tệp là dữ liệu");
    const [st] = steps(run, "steer"), [ad] = steps(run, "added");
    ok(st.text === "Xem thêm tệp này", "nhật ký chỉ có chữ người dùng gõ", st);
    const a = R.addedOf(ad);
    ok(a.ref === st.seq && a.id === 77 && a.fids["so-lieu.txt"] === doc.id, "bước sau nói tin đó có tệp nào", a);
    const said = [{ role: "user", text: "u", time: 1 }, { role: "ai", text: "", time: 2, run: "r" }];
    const ms = R.withAdded(R.addSteer(said, st), a);
    ok(ms[1].files?.join() === "so-lieu.txt" && ms[1].fids["so-lieu.txt"] === doc.id, "tin trong đoạn chat có tệp", ms);
    ok(seen?.text === "Xem thêm tệp này", "lượt được báo có tệp mới");
    const got = await chatFiles([{ role: "user", content: [{ type: "text", text: seen.ask }] }], u.id)();
    ok(got[0]?.name === "so-lieu.txt" && /742/.test(got[0].data.toString()), "run_code, browser_upload lấy được tệp gốc");
  }

  const theirs = await FP.processFile(Buffer.from("Hợp đồng riêng của B."), "hop-dong.txt", other.id);

  console.log("3. Tệp không ghép được vào việc đang làm");
  {
    const { out } = await inTurn(async (add) => ({
      image: await add("Ảnh này", { files: ["anh.png"], fids: { "anh.png": img.id } }),
      nofid: await add("Tệp này", { files: ["la.txt"], fids: {} }),
      foreign: await add("Tệp này", { files: ["hop-dong.txt"], fids: { "hop-dong.txt": theirs.id } }),
      left: RN.takeInbox(),
    }));
    ok(!out.image.queued && out.image.why === "image", "ảnh: chờ lượt riêng, nói rõ lý do", out.image);
    ok(out.nofid.why === "file" && out.foreign.why === "file", "tệp chưa tải lên, tệp của tài khoản khác", out);
    ok(!out.left.length, "không tin nào lọt vào thiếu tệp", out.left);
  }

  console.log("4. Skill tự chọn");
  {
    const pick = [{ id: "viet-email", label: "Viết email" }];
    const fast = await inTurn((add) => add("Theo skill này", { pick }));
    ok(fast.out.why === "skill", "lượt không có công cụ skill: chờ lượt riêng", fast.out);
    const { out, run } = await inTurn(async (add) => {
      RN.offerSkills(["viet-email"]);
      const r = await add("Theo skill này", { pick }), bad = await add("Skill lạ", { pick: [{ id: "la", label: "Lạ" }] });
      return { r, bad, more: read() };
    });
    ok(out.r.queued && /viet-email.*load_skill/s.test(out.more[0]), "model được dặn mở đúng skill", out);
    ok(out.bad.why === "skill", "skill lượt này không có: chờ lượt riêng");
    ok(R.addedOf(steps(run, "added")[0]).pick[0].label === "Viết email", "tin giữ skill đã chọn");
  }

  console.log("5. Tin chưa đọc khi lượt xong, và tin trả lại");
  {
    const { id, run } = await inTurn(async (add) => {
      await add("Chữ thường", {});
      await add("Kèm tệp", withDoc);
    });
    ok(run.result.steer.join("|") === "Chữ thường|Kèm tệp", "trả lại chữ người dùng gõ", run.result.steer);
    const metas = R.unreadMeta(run.result);
    ok(metas[0] === null && metas[1].files.join() === "so-lieu.txt", "kèm tệp của từng tin", metas);
    ok(claimSteer(id, u.id, "Chữ thường"), "nhận gửi thay một tin");
    const r = RN.getRun(id, u.id).result;
    ok(r.steer.join() === "Kèm tệp" && r.steerMeta[0].id === 77, "tệp còn đi đúng với tin của nó", r);
    const back = await inTurn(async (add) => {
      await add("Kèm tệp", withDoc);
      RN.putBackInbox(RN.takeInbox());
    });
    ok(back.run.result.steer.join() === "Kèm tệp" && back.run.result.steerMeta?.[0].id === 77,
      "kênh của CLI từ chối: tin quay về đủ tệp", back.run.result);
  }

  console.log("6. Tin tới lượt của tiến trình khác (deploy xanh/lam)");
  {
    const { out, run } = await inTurn(async (_add, id) => {
      const d = AS.db(), at = "UPDATE runs SET steer_req = json(?) WHERE id = ?";
      d.prepare(at).run(JSON.stringify(["chữ", { ask: "đủ chữ tệp", text: "kèm tệp", meta: withDoc }]), id);
      RN.applyRemote();
      return read();
    });
    ok(out.join("|") === "chữ|đủ chữ tệp", "tiến trình đang chạy lấy cả hai kiểu tin", out);
    ok(steps(run, "steer").map((e) => e.text).join("|") === "chữ|kèm tệp" && steps(run, "added").length === 1,
      "nhật ký đúng chữ, đúng tệp", run.events);
  }

  console.log("7. Model đọc tin muộn");
  {
    const { out } = await inTurn(async (add) => {
      RN.lateInbox(!midTurn("grok"));
      const grok = await add("a", {});
      RN.lateInbox(!midTurn("claude"));
      return { grok, claude: await add("b", {}) };
    });
    ok(out.grok.late === true && out.claude.late === undefined, "chỉ nói phải chờ khi đúng model đang chạy phải chờ", out);
  }
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
