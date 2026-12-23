// Model nói "đã xong" mà người dùng không nhận được gì: artifact bị cắt hay trống, tệp nêu tên không tồn tại, tệp 0
// byte. Chạy vòng lặp công cụ thật (toolLoop + reply) với hãng giả lập ngay trong bài thử; run_code chạy qua workspace
// giả lập.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { loadTs } from "../lib/ts.mjs";
import { startMockWs } from "../../tools/mock-workspace.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-delivery-"));
const SECRET = "delivery-test-workspace-secret-0123456789";
process.env.MOCK_BROWSER = "fake";
const ws = await startMockWs(0, path.join(tmp, "ws"), SECRET);
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), DATA_KEY: "delivery-test", CODE_RUN: "workspace",
  WS_AGENT_URL: `http://127.0.0.1:${ws.address().port}`, WS_AGENT_SECRET: SECRET,
});
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { "chat/tools": T, "chat/delivery": D, authstore: AS, artifacts: A, autopilot: AP, runs: RN } =
  await loadTs(["chat/tools", "chat/delivery", "authstore", "artifacts", "autopilot", "runs"]);

// ---- Hãng giả lập: script(thân yêu cầu, lần gọi) → { text, use, stop }.
const seen = [];
let script = () => ({ text: "?" });
const srv = http.createServer(async (q, a) => {
  const chunks = [];
  for await (const c of q) chunks.push(c);
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  seen.push(body);
  const r = script(body, seen.length);
  if (r.status) { a.writeHead(r.status, { "content-type": "application/json" }); return a.end("{}"); }
  a.writeHead(200, { "content-type": "text/event-stream" });
  const ev = (type, d) => a.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
  const message = { id: "m", type: "message", role: "assistant", model: "m", content: [], usage: { input_tokens: 9 } };
  ev("message_start", { message });
  const put = (index, content_block, delta) => {
    ev("content_block_start", { index, content_block });
    ev("content_block_delta", { index, delta });
    ev("content_block_stop", { index });
  };
  // Hãng im lặng giữa luồng: kết nối vẫn mở mà không gửi gì nữa.
  if (r.mute) {
    ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    return void ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: r.mute } });
  }
  if (r.text) put(0, { type: "text", text: "" }, { type: "text_delta", text: r.text });
  if (r.use) {
    const block = { type: "tool_use", id: `toolu_${seen.length}`, name: "run_code", input: {} };
    put(r.text ? 1 : 0, block, { type: "input_json_delta", partial_json: JSON.stringify(r.use) });
  }
  const stop_reason = r.stop ?? (r.use ? "tool_use" : "end_turn");
  ev("message_delta", { delta: { stop_reason }, usage: { output_tokens: 20 } });
  ev("message_stop", {});
  a.end();
}).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));
const MODEL = "claude-opus-5-5";
const target = {
  kind: "anthropic", provider: "anthropic", base: `http://127.0.0.1:${srv.address().port}`, key: "k", model: MODEL,
};
const RUN = { name: "run_code", description: "run", input_schema: { type: "object" } };
const user = AS.createUser({ email: `dl${Date.now()}@synchro.test`, name: "D", verified: true });
/** Một lượt trọn vẹn: trả đúng thứ trình duyệt nhận. */
const turn = async (f, ask = "Làm giúp mình") => {
  seen.length = 0;
  script = f;
  const msgs = Array.isArray(ask) ? ask : [{ role: "user", content: ask }];
  const x = { list: [], scripts: false, sess: null, uid: user.id, code: true, net: false, outs: [], trace: [], msgs };
  const ad = T.anthropicAdapter(target, "sys", "skills", 1500, [RUN]);
  const out = await T.toolLoop(ad, msgs.map((m) => ({ ...m })), x, [], user.id, MODEL);
  return { ...(await T.reply({ user }, MODEL, out, x).json()), calls: seen.length };
};
const lastNote = () => JSON.stringify(seen.at(-1).messages.at(-1));
const arts = (t) => A.splitArtifacts(t).filter((s) => s.kind === "art").map((s) => s.art);
const PAGE = `<!doctype html><html><body><h1 class="tieu-de">Báo cáo quý</h1><p>${"Nội dung. ".repeat(60)}</p>`
  + "<footer>Hết</footer></body></html>";
const OPEN = '<artifact identifier="bao-cao" type="text/html" title="Báo cáo quý">';
const py = (code) => ({ language: "python", code });

try {
  console.log("1. Artifact bị cắt giữa thẻ vì chạm trần đầu ra: viết tiếp, nối liền từng ký tự");
  {
    const cutAt = PAGE.indexOf("tieu-de") + 3;
    const r = await turn((b, n) => (n === 1
      ? { text: `Đây là báo cáo:\n\n${OPEN}${PAGE.slice(0, cutAt)}`, stop: "max_tokens" }
      : { text: `${PAGE.slice(cutAt)}</artifact>\n\nXong rồi nhé.` }));
    const a = arts(r.text);
    ok(a.length === 1 && a[0].complete && a[0].content === PAGE, "một artifact, trọn vẹn, đúng từng ký tự", r.text);
    ok(r.text.startsWith("Đây là báo cáo:") && r.text.endsWith("Xong rồi nhé.") && !r.gap, "lời trước và sau còn đủ",
      { text: r.text.slice(0, 80), gap: r.gap });
    ok(/không mở thẻ <artifact>/.test(JSON.stringify(seen[1].messages.at(-1))),
      "lời nhắc nói rõ đang ở trong artifact");
  }

  console.log("2. Câu trả lời dài bị cắt: người dùng nhận cả hai nửa");
  {
    const head = `# Phân tích\n\n${"Luận điểm một. ".repeat(40)}`, tail = `${"Luận điểm hai. ".repeat(40)}Kết luận.`;
    const r = await turn((b, n) => (n === 1 ? { text: head, stop: "max_tokens" } : { text: tail }));
    ok(r.text.includes("# Phân tích") && r.text.endsWith("Kết luận.") && !r.gap, "không mất nửa đầu",
      r.text.slice(0, 200));
    const r2 = await turn(() => ({ text: "Đoạn viết mãi không hết ", stop: "max_tokens" }));
    ok(r2.gap?.cut === true && r2.calls === 6, "cắt mãi thì dừng và nói thật là chưa hết",
      { gap: r2.gap, n: r2.calls });
  }

  console.log("3. Model dừng hẳn khi artifact chưa đóng, hoặc để artifact trống");
  {
    const r = await turn((b, n) => (n === 1
      ? { text: `${OPEN}${PAGE.slice(0, 300)}` } : { text: `${PAGE.slice(300)}</artifact>` }));
    ok(arts(r.text)[0]?.complete && arts(r.text)[0].content === PAGE && !r.gap, "được nhắc và viết nốt",
      r.text.slice(-200));
    const again = await turn((b, n) => (n === 1
      ? { text: `Mở đầu.\n\n${OPEN}${PAGE.slice(0, 300)}` } : { text: `${OPEN}${PAGE}</artifact>` }));
    ok(arts(again.text).length === 1 && arts(again.text)[0].content === PAGE && again.text.startsWith("Mở đầu."),
      "model viết lại từ đầu: bản mới thay bản dở, không lồng vào nhau", again.text.slice(0, 300));
    const stuck = await turn(() => ({ text: `${OPEN}${PAGE.slice(0, 300)}` }));
    ok(stuck.gap?.art === "Báo cáo quý" && stuck.calls === 2, "vẫn dở: nhắc đúng một lần rồi nói thật", stuck.gap);
    const empty = await turn((b, n) => (n === 1
      ? { text: `${OPEN}\n</artifact>\n\nĐã làm xong báo cáo.` }
      : { text: `${OPEN}${PAGE}</artifact>\n\nĐã viết đủ.` }));
    ok(arts(empty.text).length === 1 && arts(empty.text)[0].content === PAGE && !empty.gap,
      "artifact trống được viết lại, không thành hai phiên bản", empty.text.slice(0, 300));
  }

  console.log("4. Nói đã tạo tệp mà không có tệp");
  {
    const made = await turn((b, n) => {
      if (n === 1) return { text: "Mình đã tạo tệp **bao-cao-quy.csv** cho bạn, tải về ở bên dưới." };
      if (n === 2) return { use: py("open('outputs/bao-cao-quy.csv','w').write('a,b\\n1,2\\n')") };
      return { text: "Mình đã tạo tệp **bao-cao-quy.csv** cho bạn." };
    });
    ok(made.files?.[0]?.name === "bao-cao-quy.csv" && made.files[0].size > 0 && !made.gap && made.calls === 3,
      "được nhắc, tạo tệp thật và giao", { files: made.files, gap: made.gap, n: made.calls });
    const lie = await turn(() => ({ text: "Mình đã tạo tệp bao-cao-quy-2.docx cho bạn." }));
    ok(lie.gap?.files?.[0] === "bao-cao-quy-2.docx" && lie.calls === 2,
      "vẫn nói sai: kết quả ghi rõ tệp nào không có", lie);
    ok(/chưa giao tệp nào như vậy/.test(lastNote()), "lời nhắc nêu đúng tệp", lastNote());
    const honest = await turn((b, n) => ({ text: n === 1
      ? "Tệp Word của bạn: [Tải về](sandbox:/mnt/data/ke-hoach.docx)"
      : "Mình chưa tạo được tệp: máy chạy code đang tắt." }));
    ok(honest.text === "Mình chưa tạo được tệp: máy chạy code đang tắt." && !honest.gap,
      "model nhận là chưa tạo được: người dùng đọc đúng câu đó", honest);
    const list = "- Số liệu quan trọng của quý.\n".repeat(30);
    const long = `Kết quả phân tích:\n\n${list}\nMình đã lưu vào phan-tich.xlsx.`;
    const keep = await turn((b, n) => ({ text: n === 1 ? long : "Mình chưa lưu được ra tệp Excel." }));
    ok(keep.text.includes("Số liệu quan trọng") && keep.text.endsWith("Mình chưa lưu được ra tệp Excel."),
      "nội dung dài đã viết không bị mất", keep.text.slice(-200));
    const about = await turn((b, n) => ({ text: n === 1 ? "Chương trình đã lưu kết quả vào output.csv." : "<keep/>" }));
    ok(about.text === "Chương trình đã lưu kết quả vào output.csv." && !about.gap,
      "câu không báo giao tệp: giữ nguyên", about);
    const down = await turn((b, n) => (n === 1 ? { text: "Mình đã tạo tệp quy-3.docx." } : { status: 400 }));
    ok(down.gap?.files?.[0] === "quy-3.docx" && down.text === "Mình đã tạo tệp quy-3.docx.",
      "lần nhắc lỗi: không mất câu trả lời, vẫn báo thiếu tệp", down);
  }

  console.log("5. Tệp 0 byte không được giao như tệp thật");
  {
    const r = await turn((b, n) => {
      if (n === 1) return { use: py("open('outputs/bang-luong.xlsx','w').close()") };
      return { text: "Đã tạo bang-luong.xlsx." };
    });
    ok(!r.files?.length && r.gap?.files?.[0] === "bang-luong.xlsx", "không có thẻ tệp rỗng, báo là chưa có tệp", r);
    ok(/rỗng \(0 byte\)/.test(JSON.stringify(seen[1].messages)), "model được báo tệp rỗng");
    // Tệp đã giao phải nằm ngay trong bước đã ghi: máy chủ chết sau đó thì chỉ bước này còn lại để đưa tệp ra.
    RN.registerExec("dl", async () => ({ http: 200, json: await turn((b, n) => (n === 1
      ? { use: py("open('outputs/ghi.csv','w').write('a\\n1\\n')") } : { text: "Xong." })) }));
    const id = RN.startRun(user, "dl", {});
    while (RN.getRun(id).status === "running") await new Promise((ok2) => setTimeout(ok2, 50));
    const run = RN.getRun(id), res = run.events.filter((e) => e.kind === "res").map((e) => JSON.parse(e.text));
    ok(run.result.files?.length === 1 && res.at(-1)?.outs?.[0] === run.result.files[0].id,
      "bước chạy code ghi lại mã tệp đã giao", { res, files: run.result.files });
  }

  console.log("6. Câu nào là lời báo giao tệp");
  {
    const gap = (t, c = {}) => D.deliveryGap(t, { outs: [], ...c })?.files ?? [];
    const YES = [
      "Đã tạo xong báo cáo.docx.", "Mình vừa xuất file `du-lieu.xlsx` cho bạn.", "I've created report.pdf for you.",
      "Your file slides.pptx is ready.", "Như bạn yêu cầu, mình đã dựng video gioi-thieu.mp4.",
      "Tệp hop-dong.docx đã sẵn sàng để tải.", "Đã tạo xong file Word, bạn tải về ở bên dưới nhé.",
      "Xem tại [đây](sandbox:/outputs/bang-tinh.xlsx).",
    ];
    for (const t of YES) ok(gap(t).length === 1, `bắt: ${t}`, gap(t));
    const NO = [
      "Mình chưa tạo được bao-cao.docx vì thiếu số liệu.", "Bạn đã gửi bao-cao.docx, mình tóm tắt như sau.",
      "Sau khi đã lưu output.csv, mở bằng Excel.", "Để tạo bao-cao.docx, bạn chọn Tệp rồi Lưu.",
      "Không có tệp nào được tạo.", "Bạn muốn mình xuất ra bao-cao.pdf không?",
      "If you have saved data.csv, run it again.",
      "Xem hướng dẫn tại https://example.com/huong-dan.pdf, họ đã viết rất kỹ.",
      "Đã viết xong hàm:\n```python\ndf.to_csv('ket-qua.csv')\n```\nHàm đã lưu vào ket-qua.csv.",
    ];
    for (const t of NO) ok(!gap(t).length, `bỏ qua: ${t.split("\n")[0]}`, gap(t));
    const said = "Mình đã tạo Báo cáo quý.docx.";
    ok(!gap(said, { outs: [{ name: "bao-cao-quy.docx" }] }).length, "tệp có thật, tên khác dấu và dấu cách");
    ok(!gap(said, { had: (n) => n === "quý.docx" }).length, "tệp đã giao ở lượt trước");
    ok(!gap("Mình đã lưu ke-hoach.docx vào Drive.", { outside: true }).length, "tệp nằm ở ứng dụng ngoài");
    ok(!gap("Mình đã đọc hop-dong.docx.", { attached: ["hop-dong.docx"] }).length, "tệp người dùng gửi kèm");
    const uniq = "Phần mở đầu. Doanh thu quý ba tăng mười hai phần trăm so với quý";
    ok(D.joinCont(uniq, `${uniq.slice(-48)} trước.`) === `${uniq} trước.`, "model chép lại đoạn cuối: bỏ phần trùng");
    const names = D.attachedNames([{ role: "user", content: "[File: hop-dong.docx]\nabc" }]);
    ok(names[0] === "hop-dong.docx", "đọc được tên tệp gửi kèm", names);
  }

  console.log("6b. Sửa tệp: phải có bản mới; tên trùng với tệp của đoạn chat khác không che được lời báo sai");
  {
    const ask = [{ role: "user", content: "[File: hop-dong.docx]\nĐiều 1…\n\nSửa điều 1 giúp mình" }];
    const edit = await turn(() => ({ text: "Mình đã sửa hop-dong.docx theo yêu cầu, tải bản mới bên dưới." }), ask);
    ok(edit.gap?.files?.[0] === "hop-dong.docx" && edit.calls === 2, "tệp gửi kèm: nhắc một lần rồi nói thật", edit);
    // bao-cao-quy.csv có thật trong tài khoản (mục 4), nhưng đoạn chat này chưa giao tệp nào.
    const other = await turn(() => ({ text: "Mình đã tạo bao-cao-quy.csv cho bạn." }));
    ok(other.gap?.files?.[0] === "bao-cao-quy.csv", "tệp trùng tên ở đoạn chat khác không tính", other);
    const past = [{ role: "user", content: "Tạo tệp" }, { role: "assistant", content: "Mình đã tạo bao-cao-quy.csv." },
      { role: "user", content: "Tệp đó có gì?" }];
    const told = await turn(() => ({ text: "Mình đã tạo bao-cao-quy.csv gồm hai cột." }), past);
    ok(!told.gap && told.calls === 1, "kể lại tệp đã giao ở lượt trước: không nhắc", told);
    const stale = await turn(() => ({ text: "Mình đã cập nhật bao-cao-quy.csv, tải về bên dưới." }), past);
    ok(stale.gap?.files?.[0] === "bao-cao-quy.csv", "nói đã cập nhật mà không có bản mới: báo", stale);
  }
  console.log("6c. Dừng, hãng từ chối giữa lời nhắc ẩn; phần dài viết trước khi gọi công cụ");
  {
    const text = "Doanh thu quý 3 là 5 tỷ đồng. Mình đã lưu vào bao-cao-5.xlsx.";
    const x = { uid: user.id, outs: [], msgs: [] };
    T.gapAsk(x, text);
    ok(x.claim?.text === text && T.settleGate(x, "Để mình", true) === text, "bấm Dừng: giữ câu trả lời đã xong");
    ok(T.gapOf(x, text, true).gap?.files?.[0] === "bao-cao-5.xlsx", "bấm Dừng: vẫn nói rõ thiếu tệp");
    const no = await turn((b, n) => (n === 1 ? { text } : { text: "", stop: "refusal" }));
    ok(no.text === text && no.gap?.files?.[0] === "bao-cao-5.xlsx", "từ chối lời nhắc ẩn: không mất câu trả lời", no);
    const head = `# Phân tích\n\n${"Miền Nam tăng nhanh hơn miền Bắc. ".repeat(27)}`.trim();
    const r = await turn((b, n) => (n === 1 ? { text: head, stop: "max_tokens" }
      : n === 2 ? { text: " Để mình tính tiếp.", use: py("print(1)") } : { text: "Kết luận: ổn." }));
    ok(r.text.startsWith("# Phân tích") && r.text.endsWith("\n\nKết luận: ổn."), "phân tích dài tới người dùng",
      r.text);
  }

  console.log("7. Lời báo tới cả Autopilot, và không bị artifact dở nuốt mất");
  {
    const m = AP.aiMessage({ text: "Đã xong.", gap: { files: ["a.docx"], cut: "x" } }, 1, 1);
    ok(m.notice?.gap?.files?.[0] === "a.docx" && !m.notice.gap.cut, "đoạn chat kết quả của Autopilot có lời báo", m);
    ok(!AP.aiMessage({ text: "Đã xong." }, 1, 1).notice, "đủ thì không báo gì");
    const t = D.stopNote(`Mở đầu ${OPEN}<h1>`, "Synchro dừng vì hết hạn mức.");
    ok(A.splitArtifacts(t)[0].text.includes("hết hạn mức") && arts(t).length === 1,
      "lời báo dừng nằm ngoài artifact dở", t);
    ok(D.stopNote("Phần đầu.", "Dừng.") === "Phần đầu.\n\nDừng.", "chữ thường: lời báo đứng sau");
  }

  console.log("8. Hãng im lặng giữa chừng mà không đóng kết nối");
  {
    // Bình thường fetch của Node chờ 5 phút không có dữ liệu mới cắt: rút còn 1 giây.
    const KEY = Symbol.for("undici.globalDispatcher.1"), was = globalThis[KEY];
    globalThis[KEY] = new was.constructor({ bodyTimeout: 1000 });
    const r = await turn((b, n) => (n === 1 ? { mute: "Đang viết" } : { text: "Câu trả lời đủ." }));
    globalThis[KEY] = was;
    ok(r.text === "Câu trả lời đủ." && r.calls === 2 && !r.gap, "tự nối lại và trả lời xong, không treo mãi", r);
  }
} catch (e) {
  fail++;
  console.log("  ✗", e.stack ?? e.message);
} finally { srv.close(); ws.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
