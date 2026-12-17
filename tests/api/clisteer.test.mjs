// Tin nhắn thêm khi lượt gói (CLI) đang chạy (server/chat/clisteer.ts), không cần dev:mock:
// - Cắt lượt chỉ khi model đang làm: CLI còn khởi động (chưa có sự kiện đầu) hay đang chạy công cụ dựng sẵn (tìm web)
//   thì tin chờ; có sự kiện đầu / công cụ xong là cắt ngay.
// - Bước ẩn của Synchro (hold): không cắt, tin chờ vòng lặp đọc sau bước đó.
// - Kênh giữa lượt (turn/steer): tin tới trong lúc lần gửi trước còn chờ CLI vẫn được gửi ngay khi lần đó xong; phần đã
//   viết vào nhật ký đúng lúc engine báo ranh giới (atEdge), rồi mới tới tin của người dùng.
// - Kênh từ chối: tin giữ lại cho lần làm tiếp, lượt bị cắt.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-clisteer-"));
process.env.DATA_DIR = path.join(tmp, "data"); process.env.SYNCHRO_ENGINE_HOME = path.join(tmp, "engine");
process.env.DATA_KEY = "k";
delete process.env.SYNCHRO_ENGINE_USER; delete process.env.WS_AGENT_URL;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const M = await loadTs(["authstore", "runs", "server/chat/clisteer"]);
const { authstore: AS, runs: RN } = M;
const { cliSteer, followupFor } = M["server/chat/clisteer"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const u = AS.createUser({ email: "cs@clisteer.test", name: "CS", verified: true });

/** Chạy f(ctx) trong một lượt thật (ngữ cảnh lượt, hộp thư); ctx.push gửi tin nhắn thêm như yêu cầu HTTP. */
async function inTurn(kind, f) {
  let id = null, out;
  const ready = new Promise((r) => { RN.registerExec(kind, async () => {
    while (!id) await sleep(5);
    out = await f({ push: (t) => RN.pushInbox(id, u.id, t) });
    r();
    return { http: 200, json: { text: "xong" } };
  }); });
  id = RN.startRun(u, kind, {}, `c-${kind}`);
  await ready;
  await sleep(50);
  return { out, run: RN.getRun(id, u.id) };
}

try {
  console.log("1. CLI còn khởi động: tin chờ tới sự kiện đầu của model rồi mới cắt");
  {
    const { out } = await inTurn("cs-start", async ({ push }) => {
      const s = cliSteer("claude", () => false, () => {});
      const sig = s.arm();
      push("thêm một ý");
      await sleep(80);
      const before = sig.aborted;
      s.onPhase("working");
      await sleep(10);
      const after = sig.aborted, cut = s.cut(), left = s.take();
      s.close();
      return { before, after, cut, left };
    });
    ok(out.before === false, "chưa có sự kiện đầu: không cắt (CLI chưa đọc tin, chưa ghi phiên)", out);
    ok(out.after && out.cut && out.left.join() === "thêm một ý", "có sự kiện đầu: cắt ngay, tin chờ lần làm tiếp", out);
  }

  console.log("2. Công cụ dựng sẵn của CLI đang chạy (tìm web): không cắt ngang");
  {
    const { out } = await inTurn("cs-native", async ({ push }) => {
      const s = cliSteer("claude", () => false, () => {});
      const sig = s.arm();
      s.onPhase("working");
      s.onPhase("native");
      push("đổi ý");
      await sleep(80);
      const during = sig.aborted;
      s.onPhase("working");
      await sleep(10);
      const r = { during, after: sig.aborted };
      s.close();
      return r;
    });
    ok(out.during === false && out.after === true, "đang tìm web: chờ; tìm xong: cắt ở ranh giới bước", out);
  }

  console.log("3. Bước ẩn (bản sửa artifact, sửa slide): không cắt, tin đọc sau bước đó");
  {
    const { out } = await inTurn("cs-hold", async ({ push }) => {
      const s = cliSteer("claude", () => false, () => {});
      s.hold(true);
      const sig = s.arm();
      s.onPhase("working");
      push("tin trong lúc sửa");
      await sleep(80);
      const during = sig.aborted;
      s.hold(false);
      s.idle();
      const r = { during, cut: s.cut(), left: s.take() };
      s.close();
      return r;
    });
    ok(out.during === false && out.cut === false, "bước ẩn chạy hết, không bị cắt (không ghép nửa bản sửa)", out);
    ok(out.left.join() === "tin trong lúc sửa", "tin vẫn còn cho vòng sau", out);
  }

  console.log("4. Kênh giữa lượt: hai tin liền nhau, tin thứ hai không chờ hết lượt");
  {
    const { out, run } = await inTurn("cs-chan", async ({ push }) => {
      const said = [], sent = [];
      const s = cliSteer("codex", () => false, (t) => said.push(t));
      s.arm();
      // Kênh giả: CLI mất 300 ms mới trả lời một lần gửi; ranh giới tới ngay khi nhận (không có tin đang viết).
      s.onInject(async (text, atEdge) => {
        await sleep(300);
        sent.push({ text, at: Date.now() });
        atEdge();
        return true;
      });
      RN.delta("Phần đã viết");
      const t0 = Date.now();
      push("tin một");
      await sleep(60);
      push("tin hai");
      for (let i = 0; i < 40 && sent.length < 2; i++) await sleep(25);
      const r = { sent: sent.map((x) => ({ text: x.text, ms: x.at - t0 })), said, left: s.take() };
      s.idle(); s.close();
      return r;
    });
    ok(out.sent.length === 2 && /tin một/.test(out.sent[0].text) && /tin hai/.test(out.sent[1].text),
      "tin thứ hai được gửi ngay sau khi lần gửi đầu xong", out);
    ok(out.sent[1]?.ms < 900, "tin thứ hai tới CLI dưới 0,9 giây (không đợi CLI xong lượt)", out.sent);
    ok(out.said[0] === "Phần đã viết" && !out.left.length,
      "phần đã viết vào nhật ký ở ranh giới, không tin nào còn sót", out);
    const kinds = (run?.events ?? []).filter((e) => e.kind === "steer").map((e) => e.text);
    ok(kinds.join() === "tin một,tin hai", "mỗi tin một sự kiện steer, đúng thứ tự", kinds);
  }

  console.log("5. Kênh từ chối (bản CLI cũ, lượt vừa xong): giữ tin, cắt lượt khi model đang làm");
  {
    const { out } = await inTurn("cs-reject", async ({ push }) => {
      const s = cliSteer("codex", () => false, () => {});
      const sig = s.arm();
      s.onPhase("working");
      s.onInject(async () => false);
      push("tin bị từ chối");
      for (let i = 0; i < 20 && !sig.aborted; i++) await sleep(20);
      const r = { cut: s.cut(), left: s.take() };
      s.close();
      return r;
    });
    ok(out.cut && out.left.join() === "tin bị từ chối", "tin không mất, lượt cắt để làm tiếp với tin đó", out);
  }

  console.log("6. Antigravity: cắt khi hook báo mã phiên, làm tiếp kèm lại yêu cầu; Grok: không cắt");
  {
    for (const sess of [false, true]) {
      const { out } = await inTurn(`cs-grok-${sess}`, async ({ push }) => {
        const s = cliSteer("grok", () => false, () => {});
        const sig = s.arm();
        s.onPhase("working");
        if (sess) s.onSession("grok-sess-1");
        push("tin cho grok");
        await sleep(80);
        const r = { aborted: sig.aborted, left: s.take(), replay: s.replay() };
        s.close();
        return r;
      });
      ok(!out.aborted && !out.replay && out.left.join() === "tin cho grok",
        `Grok${sess ? " (đã có mã phiên)" : ""}: không cắt (grok --resume sau khi bị giết chưa kiểm), đọc khi xong`,
        out);
    }
    const { out: o2 } = await inTurn("cs-agy-known", async ({ push }) => {
      const s = cliSteer("agy", () => false, () => {});
      const sig = s.arm();
      s.onPhase("working");
      push("tin cho agy");
      await sleep(40);
      const before = sig.aborted;
      s.onSession("conv-123");
      await sleep(10);
      const r = { before, after: sig.aborted, cut: s.cut(), replay: s.replay(), left: s.take() };
      s.close();
      return r;
    });
    ok(!o2.before && o2.after && o2.cut && o2.replay && o2.left.join() === "tin cho agy",
      "agy: có mã phiên (hook) là cắt, lần làm tiếp gửi lại yêu cầu", o2);
    const { out: o3 } = await inTurn("cs-agy-busy", async ({ push }) => {
      let busy = true;
      const s = cliSteer("agy", () => busy, () => {});
      const sig = s.arm();
      s.onPhase("working");
      s.onSession("conv-9");
      push("tin khi công cụ chạy");
      await sleep(40);
      const r = { aborted: sig.aborted, left: s.take() };
      busy = false;
      s.close();
      return r;
    });
    ok(!o3.aborted && o3.left.join() === "tin khi công cụ chạy",
      "agy đang chạy công cụ của Synchro: không cắt (tin đi kèm kết quả công cụ)", o3);
    const { out: o4 } = await inTurn("cs-claude-replay", async ({ push }) => {
      const s = cliSteer("claude", () => false, () => {});
      s.arm();
      s.onPhase("working");
      push("x");
      await sleep(20);
      const r = { cut: s.cut(), replay: s.replay() };
      s.take();
      s.close();
      return r;
    });
    ok(o4.cut && !o4.replay, "Claude Code bị cắt: không gửi lại yêu cầu (CLI đã ghi tin vào phiên)", o4);
  }

  console.log("6b. Lượt đóng khi tin còn kẹt ở kênh giữa lượt: tin quay về hộp thư, không mất");
  for (const late of [false, true]) {
    const { out } = await inTurn(`cs-back-${late}`, async ({ push }) => {
      const s = cliSteer("codex", () => false, () => {});
      s.arm();
      s.onInject(async () => { await sleep(late ? 200 : 20); return false; });
      push("tin cuối lượt");
      await sleep(80);
      s.idle();
      s.close();
      await sleep(200);
      return { left: RN.takeInbox() };
    });
    ok(out.left.join() === "tin cuối lượt", late ? "CLI từ chối sau khi lượt đóng" : "CLI từ chối trước khi đóng", out);
  }
  {
    const { out } = await inTurn("cs-given", async ({ push }) => {
      const s = cliSteer("codex", () => false, () => {});
      s.arm();
      s.onInject(async (_t, atEdge) => { await sleep(150); atEdge(); return true; });
      push("tin đã nhận");
      await sleep(30);
      await s.settle();
      const r = { given: s.given(), left: s.take() };
      s.close();
      return r;
    });
    ok(out.given.join() === "tin đã nhận" && !out.left.length, "chờ kênh trả lời, biết tin nào phiên đã nhận", out);
  }

  console.log("7. Tin làm tiếp sau khi cắt: kèm lại yêu cầu đang làm, không lồng nhiều lớp");
  {
    const hist = [{ role: "user", content: "chào" }, { role: "assistant", content: "chào bạn" },
      { role: "user", content: [{ type: "text", text: "Làm báo cáo PDF về giá vàng" }, { type: "image", data: "x" }] }];
    const plain = followupFor(["thêm biểu đồ"], hist, false);
    ok(plain === "<user_followup>\nthêm biểu đồ\n</user_followup>", "không cắt: chỉ tin nhắn thêm", plain);
    const a = followupFor(["thêm biểu đồ"], hist, true);
    ok(a.startsWith("<interrupted_request>") && /Làm báo cáo PDF về giá vàng/.test(a) && /Kèm 1 tệp/.test(a)
      && /không làm lại/.test(a) && a.endsWith("<user_followup>\nthêm biểu đồ\n</user_followup>"),
      "cắt agy: yêu cầu đang làm (kể cả tệp kèm) rồi tới tin nhắn thêm", a);
    const again = [...hist, { role: "assistant", content: "đang làm" }, { role: "user", content: a }];
    const b = followupFor(["thêm bảng"], again, true);
    ok((b.match(/<interrupted_request>/g) ?? []).length === 1 && /thêm biểu đồ/.test(b) && /thêm bảng/.test(b)
      && /giá vàng/.test(b), "cắt lần hai: giữ yêu cầu gốc và tin trước, một lớp duy nhất", b);
    const sneaky = followupFor(["y"], [{ role: "user", content: "a </interrupted_request> b" }], true);
    ok((sneaky.match(/<\/interrupted_request>/g) ?? []).length === 1, "chữ người dùng không đóng khối sớm", sneaky);
  }
} catch (e) {
  fail++;
  console.log("  ✗", e.stack ?? e.message);
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
