// Vòng đời một lượt chat trên trang chat THẬT (tests/lib/homepage.mjs): nhắn thêm và xếp hàng qua lần tải lại trang,
// tệp còn đang tải lên, thiết bị thứ hai mở giữa lượt, duyệt công cụ rồi tải lại. Máy chủ do bài kiểm đóng vai. Chạy
// tay: node tests/ui/chat-lifecycle.mjs [số mục…] SHOTS=<thư mục>: giữ ảnh. Không cần máy chủ Synchro.
import { openHome } from "../lib/homepage.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0,
  fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const only = process.argv.slice(2);
const H = await openHome({ name: "life" });
const { S } = H;
const poll = async (f, ms = 8000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(80)) if (await f()) return true;
  return false;
};
/** Lượt thứ n (từ 0) tính từ lúc mục bắt đầu. */
let from = 0;
const run = async (n, ms) => ((await poll(() => S.runs.length > from + n, ms)) ? S.runs[from + n] : null);
const asked = (r) => {
  const c = r?.body.messages.at(-1)?.content;
  return typeof c === "string" ? c : (c ?? []).map((b) => b.text ?? `[${b.type}:${b.id ?? ""}]`).join(" ");
};
const part = async (n, title, f) => {
  if (only.length && !only.includes(n)) return;
  console.log(`${n}. ${title}`);
  from = S.runs.length;
  Object.assign(S, { holdUploads: false, contextError: "", steerNo: null });
  const d = await H.device();
  try {
    await f(d, await d.tab());
  } catch (e) {
    ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
  }
  for (const r of S.runs) r.done();
  for (const u of S.uploads.splice(0)) u.go();
  await d.close();
};
const last = async (t) => (await t.text()).slice(-400);

await part("1", "Tải lại trang giữa lượt rồi nhắn thêm: tin nằm trong đoạn chat", async (d, t) => {
  await t.load();
  await t.send("Câu một");
  const r = await run(0);
  r.step("say", "Đang xem");
  await t.sees("Đang xem");
  await sleep(700);
  await t.reload();
  await t.busy();
  await t.send("Nhắn thêm giữa lượt");
  ok(await poll(() => r.steers.length === 1), "tin tới lượt đang chạy", r.steers);
  r.step("steer", "Nhắn thêm giữa lượt");
  r.write("Trả lời có tính tin thêm");
  await sleep(300);
  r.done();
  await t.busy(false);
  ok((await t.text()).includes("Nhắn thêm giữa lượt"), "tin nhắn thêm hiện trong đoạn chat", await last(t));
  await sleep(1200);
  await t.reload();
  await t.sees("Trả lời có tính tin thêm");
  ok((await t.text()).includes("Nhắn thêm giữa lượt"), "tải lại vẫn còn", await last(t));
  ok(S.runs.length === from + 1, "không gửi thêm lượt nào", S.runs.length - from);
});

await part("2", "Tin nhắn thêm model không kịp đọc ở lượt nối lại", async (d, t) => {
  await t.load();
  await t.send("Câu một");
  const r = await run(0);
  r.step("say", "Đang xem");
  await t.sees("Đang xem");
  await sleep(700);
  await t.reload();
  await t.busy();
  await t.send("Tin tới muộn");
  await poll(() => r.steers.length === 1);
  r.write("Xong câu một");
  r.done({ steer: ["Tin tới muộn"] });
  const r2 = await run(1);
  ok(asked(r2) === "Tin tới muộn", "gửi thành lượt tiếp theo", asked(r2));
  r2?.write("Xong tin muộn");
  r2?.done();
  await t.busy(false);
  await sleep(500);
  ok(S.runs.length === from + 2, "đúng một lần", S.runs.length - from);
  await t.send("Câu ba");
  const r3 = await run(2);
  r3.step("say", "Đang nghĩ");
  await t.sees("Đang nghĩ");
  await sleep(700);
  await t.reload();
  await t.busy();
  await t.send("Tin rồi dừng");
  await poll(() => r3.steers.length === 1);
  await t.stop();
  ok(
    await t.until(`document.querySelector("textarea").value.includes("Tin rồi dừng")`),
    "bấm Dừng: tin về ô soạn, không tự gửi",
    await t.ev(`document.querySelector("textarea").value`),
  );
  await sleep(700);
  ok(S.runs.length === from + 3, "không mở lượt mới sau khi Dừng", S.runs.length - from);
});

await part("3", "Tin xếp hàng (gửi sau khi xong) qua lần tải lại trang", async (d, t) => {
  await t.load();
  await t.send("Câu một");
  const r = await run(0);
  r.step("say", "Đang xem");
  await t.sees("Đang xem");
  await t.send("Gửi sau nhé", true);
  ok(await t.sees("Gửi sau nhé"), "chip tin chờ hiện");
  await sleep(700);
  await t.reload();
  ok(await t.sees("Gửi sau nhé"), "tải lại vẫn còn chip", await last(t));
  await sleep(800);
  ok(S.runs.length === from + 1, "không gửi khi lượt trước còn chạy", S.runs.length - from);
  r.write("Xong câu một");
  r.done();
  const r2 = await run(1);
  ok(asked(r2) === "Gửi sau nhé", "lượt trước xong thì gửi", asked(r2));
  r2?.write("Đã trả lời tin sau");
  r2?.done();
  await t.busy(false);
  await sleep(700);
  await t.reload();
  await t.sees("Đã trả lời tin sau");
  await sleep(1200);
  ok(S.runs.length === from + 2, "gửi đúng một lần, tải lại không gửi lại", S.runs.length - from);
});

await part("4", "Gửi tin khi tệp còn đang tải lên", async (d, t) => {
  S.holdUploads = true;
  await t.load();
  await t.attach("bao-cao.txt", "nội dung báo cáo");
  await poll(() => S.uploads.length === 1);
  await t.send("Đọc tệp này");
  ok(await t.busy(true, 2500), "nút Dừng hiện ngay");
  await t.send("Câu hai");
  await sleep(700);
  ok(S.runs.length === from, "tin thứ hai không mở lượt song song", S.runs.map(asked));
  S.uploads.shift().go();
  const r = await run(0);
  ok(asked(r).startsWith("Đọc tệp này") && asked(r).includes("bao-cao.txt"), "tin đầu đi kèm tệp", asked(r));
  r.write("Đã đọc tệp");
  r.done();
  const r2 = await run(1);
  ok(asked(r2) === "Câu hai", "xong thì tới tin thứ hai", asked(r2));
  r2?.write("Trả lời câu hai");
  r2?.done();
  await t.busy(false);
  const want = "Đọc tệp này|Đã đọc tệp|Câu hai|Trả lời câu hai";
  const order = async () => (await S.chats()).map((c) => c.msgs.map((m) => m.text).join("|"));
  const right = await poll(async () => (await order()).includes(want));
  ok(right, "mỗi câu trả lời nằm đúng dưới câu hỏi của nó", await order());

  await t.attach("khac.txt", "tệp khác");
  await poll(() => S.uploads.length === 1);
  await t.send("Tin sẽ dừng");
  await t.busy();
  await t.stop();
  ok(await t.busy(false), "bấm Dừng lúc đang tải tệp");
  S.uploads.shift().go();
  await sleep(900);
  ok(S.runs.length === from + 2, "đã dừng thì không gọi model", S.runs.length - from);

  S.holdUploads = false;
  S.contextError = "Máy chủ đầy đĩa";
  await t.attach("loi.txt", "tệp lỗi");
  await t.until(`!document.querySelector(".attach [role=progressbar], .attach .uploading")`, 3000);
  await t.send("Tệp sẽ lỗi");
  ok(await t.sees("Máy chủ đầy đĩa"), "không đọc được tệp: thẻ lỗi");
  ok(await t.busy(false), "đoạn chat không kẹt ở trạng thái đang trả lời");
});

await part("5", "Đính kèm tệp khi câu trả lời đang chạy", async (d, t) => {
  await t.load();
  await t.send("Câu một");
  const r = await run(0);
  r.step("say", "Đang xem");
  await t.sees("Đang xem");
  S.holdUploads = true;
  await t.attach("so-lieu.txt", "số liệu");
  await poll(() => S.uploads.length === 1);
  await t.send("Xem thêm tệp này");
  await sleep(300);
  ok(!r.steers.length, "tệp còn đang tải lên: chưa ghép chữ rời khỏi tệp", r.steers);
  ok(await t.ev(`!document.querySelector(".composer .attach, .att-strip")`), "ô soạn đã trống");
  ok(await t.sees("so-lieu.txt"), "tin đang chờ nói có tệp nào", await last(t));
  await t.shot("5-cho-ghep");
  S.holdUploads = false;
  S.uploads.shift().go();
  ok(await poll(() => r.steers.length === 1), "tải xong thì ghép vào việc đang làm, không đợi câu trả lời xong");
  ok(r.metas[0].files?.join() === "so-lieu.txt" && r.metas[0].fids["so-lieu.txt"], "kèm mã tệp", r.metas[0]);
  r.read(0);
  r.write("Đã xem cả số liệu");
  ok(await t.until(`document.querySelectorAll(".steer-pending").length === 0`), "model đọc rồi: hết trạng thái chờ");
  ok(await t.ev(`!!document.querySelector(".user-wrap:not(.steer-pending) .attach.sent")`),
    "tin trong đoạn chat có thẻ tệp");
  await t.shot("5-da-ghep");
  r.done();
  await t.busy(false);
  await sleep(600);
  ok(S.runs.length === from + 1, "không gửi lại thành lượt mới", S.runs.length - from);
  await t.send("Câu tiếp");
  const r2 = await run(1);
  const refs = JSON.stringify(r2?.body.messages ?? "");
  ok(refs.includes('"file_ref"') && refs.includes("so-lieu.txt"), "lượt sau vẫn gửi kèm tệp đó", refs);
  ok(asked(r2) === "Câu tiếp", "tin sau không mang tệp cũ", asked(r2));
});

await part("5b", "Tin kèm tệp không ghép được, và bấm Dừng khi tin còn chờ", async (d, t) => {
  await t.load();
  await t.send("Câu một");
  const r = await run(0);
  r.step("say", "Đang xem");
  await t.sees("Đang xem");
  S.steerNo = (j) => (j.files ? "image" : null);
  await t.attach("anh.txt", "ảnh");
  await t.until(`document.body.innerText.includes("anh.txt")`);
  await sleep(300);
  await t.send("Làm giống ảnh này");
  ok(await t.until(`document.body.innerText.includes("Tin có ảnh sẽ được gửi ngay khi câu trả lời này xong")`),
    "nói rõ vì sao tin phải chờ");
  await t.shot("5b-anh-cho");
  await t.reload();
  r.write("Xong câu một");
  r.done();
  const r2 = await run(1);
  ok(asked(r2).startsWith("Làm giống ảnh này"), "gửi thành lượt riêng", asked(r2));
  ok(/file_ref:f\d+|anh\.txt/.test(asked(r2)), "kèm đúng tệp, kể cả sau khi tải lại trang", asked(r2));
  S.steerNo = null;
  r2.step("say", "Đang làm");
  await t.sees("Đang làm");
  await t.attach("ghi-chu.txt", "ghi chú");
  await t.until(`document.body.innerText.includes("ghi-chu.txt")`);
  await sleep(300);
  await t.send("Thêm ghi chú này");
  ok(await poll(() => r2.steers.length === 1), "tin kèm tệp tới lượt đang chạy", r2.steers);
  ok(await t.stop(), "bấm Dừng khi model chưa đọc");
  ok(await t.until(`document.querySelector("textarea").value === "Thêm ghi chú này"`), "chữ quay về ô soạn");
  ok(await t.until(`!!document.querySelector(".composer .attach, .att-strip")
    && document.querySelector(".dock").innerText.includes("ghi-chu.txt")`), "tệp quay về cùng", await last(t));
  await t.shot("5b-dung");
  await sleep(600);
  ok(S.runs.length === from + 2, "đã Dừng thì không tự gửi", S.runs.length - from);
});

await part("5c", "Hai tin chỉ có tệp: tin tải xong trước tới trước", async (d, t) => {
  await t.load();
  await t.send("Câu một");
  const r = await run(0);
  r.step("say", "Đang xem");
  await t.sees("Đang xem");
  S.holdUploads = true;
  for (const n of ["a.txt", "b.txt"]) {
    await t.attach(n, n);
    await poll(() => S.uploads.some((u) => u.name === n));
    await t.ev(`document.querySelector("textarea").focus()`);
    await t.key("Enter", 13);
    await sleep(150);
  }
  S.uploads.pop().go();
  await poll(() => r.steers.length === 1);
  ok(r.metas[0]?.files.join() === "b.txt", "tin thứ hai tới trước", r.metas[0]);
  r.read(0);
  await sleep(300);
  ok(await t.ev(`[...document.querySelectorAll(".steer-pending")].map((e) => e.innerText).join().includes("a.txt")`),
    "tin đầu vẫn chờ, đúng tệp của nó");
  S.uploads.shift().go();
  ok(await poll(() => r.steers.length === 2) && r.metas[1].files.join() === "a.txt", "tin đầu tới sau", r.metas[1]);
  r.read(1);
  await sleep(200);
  r.done();
  await t.busy(false);
  await sleep(600);
  ok(S.runs.length === from + 1, "không tin nào bị gửi lần nữa", S.runs.length - from);
});

await part("5d", "Nói phải chờ khi đúng model đang chạy chỉ đọc tin lúc xong bước", async (d, t) => {
  await t.load();
  await t.send("Câu một");
  const r = await run(0);
  r.step("say", "Đang xem");
  await t.sees("Đang xem");
  await t.send("Tin thường");
  ok(await poll(() => r.steers.length === 1) && await t.sees("Sẽ thêm vào việc đang làm"), "model đọc ngay: không nói phải chờ");
  S.steerLate = true;
  await t.send("Tin phải chờ");
  ok(await t.sees("Sẽ đọc khi xong bước này"), "model đọc muộn: nói rõ", await last(t));
  await t.shot("5d-doc-muon");
  S.steerLate = false;
});

await part("5e", "Bấm Dừng khi có tin bị từ chối ghép", async (d, t) => {
  await t.load();
  await t.send("Câu một");
  const r = await run(0);
  r.step("say", "Đang xem");
  await t.sees("Đang xem");
  await t.send("Tin một");
  ok(await poll(() => r.steers.length === 1), "tin một chờ ghép vào lượt", r.steers);
  S.steerNo = () => "long";
  await t.send("Tin hai rất dài");
  ok(await t.until(`document.body.innerText.includes("Tin dài sẽ được gửi ngay khi câu trả lời này xong")`),
    "tin hai không ghép được: chờ thành lượt riêng");
  S.steerNo = null;
  await t.send("Tự hẹn gửi sau", true);
  await sleep(300);
  await t.stop();
  ok(await t.until(`document.querySelector("textarea").value === "Tin một\\n\\nTin hai rất dài"`),
    "bấm Dừng: cả hai tin về ô soạn, đúng thứ tự", await t.ev(`document.querySelector("textarea").value`));
  const r2 = await run(1);
  ok(asked(r2) === "Tự hẹn gửi sau", "tin người dùng tự hẹn gửi sau thì vẫn gửi", asked(r2));
  await sleep(700);
  ok(S.runs.length === from + 2, "tin bị từ chối không tự gửi", S.runs.length - from);
  r2.write("Xong");
  r2.done();
  await t.busy(false);
});

await part("5f", "Bấm Dừng khi lượt chưa kịp bắt đầu mà đã nhắn thêm", async (d, t) => {
  await t.load();
  S.holdUploads = true;
  await t.attach("lon.txt", "tệp lớn");
  await t.until(`document.body.innerText.includes("lon.txt")`);
  await t.send("Đọc tệp này");
  ok(await t.busy(), "đang tải tệp, chưa có lượt nào ở máy chủ");
  await t.send("Nhắn thêm sớm");
  await sleep(300);
  await t.stop();
  ok(await t.until(`document.querySelector("textarea").value === "Nhắn thêm sớm"`), "tin nhắn thêm về ô soạn",
    await t.ev(`document.querySelector("textarea").value`));
  await sleep(900);
  ok(S.runs.length === from, "không tự gửi thành lượt mới", S.runs.length - from);
});

await part("6", "Thiết bị thứ hai mở đoạn chat giữa lượt", async (d, t) => {
  await t.load();
  await t.send("Câu hỏi từ máy một");
  const r = await run(0);
  r.step("say", "Đang tra cứu");
  await poll(async () => (await S.chats()).some((c) => c.msgs.at(-1)?.run === r.id), 6000);
  const id = (await S.chats()).find((c) => c.msgs.at(-1)?.run === r.id)?.id;
  ok(!!id, "lượt đang chạy lên máy chủ trong vài giây");
  const d2 = await H.device(),
    t2 = await d2.tab();
  await t2.load(`#c=${id}`);
  ok(await t2.sees("Câu hỏi từ máy một"), "máy hai thấy câu hỏi");
  ok(await t2.busy(), "máy hai hiện đang trả lời, có nút Dừng");
  r.write("Nửa câu trả lời");
  ok(await t2.sees("Nửa câu trả lời"), "chữ chảy về máy hai");
  await t2.send("Nhắn thêm từ máy hai");
  ok(await poll(() => r.steers.length === 1), "nhắn thêm từ máy hai tới lượt đó", r.steers);
  r.step("steer", "Nhắn thêm từ máy hai");
  r.write("Câu trả lời đầy đủ");
  await sleep(300);
  r.done();
  ok((await t2.busy(false)) && (await t2.sees("Câu trả lời đầy đủ")), "máy hai nhận đủ câu trả lời");
  ok((await t.sees("Câu trả lời đầy đủ")) && (await t.sees("Nhắn thêm từ máy hai")), "máy một cũng vậy");
  await sleep(5000);
  const c = (await S.chats()).find((x) => x.id === id);
  const users = c.msgs.filter((m) => m.role === "user").map((m) => m.text);
  ok(users.join("|") === "Câu hỏi từ máy một|Nhắn thêm từ máy hai", "máy chủ giữ mỗi tin đúng một lần", users);
  ok(
    (await S.chats()).filter((x) => x.msgs[0].text === "Câu hỏi từ máy một").length === 1,
    "không sinh bản sao đoạn chat",
  );
  ok(S.runs.length === from + 1, "không máy nào tự gửi thêm lượt", S.runs.length - from);
  await d2.close();
});

await part("7", "Duyệt công cụ rồi tải lại trang hai lần", async (d, t) => {
  await t.load();
  await t.send("Ghi việc giúp tôi");
  const r = await run(0);
  r.step("say", "Chuẩn bị ghi");
  await sleep(200);
  S.askApproval(r);
  ok(await t.until(`!!(${t.button("Cho phép một lần")})`), "thẻ duyệt hiện");
  await sleep(900);
  await t.reload();
  ok(await t.click(t.button("Cho phép một lần")), "tải lại: thẻ hiện lại, bấm cho phép");
  const r2 = await run(1);
  ok(/^\d+$/.test(r2?.body.conv ?? ""), "lượt chạy tiếp có mã đoạn chat", r2?.body.conv);
  r2.step("say", "Đang ghi việc");
  ok(await t.sees("Đang ghi việc"), "bước của lượt chạy tiếp hiện ra");
  await sleep(900);
  const asks = S.asks.length;
  await t.reload();
  await t.busy();
  ok(!(await t.until(`!!(${t.button("Cho phép một lần")})`, 1500)), "không hỏi lại việc đã duyệt");
  r2.write("Đã ghi xong việc");
  r2.done();
  ok(await t.sees("Đã ghi xong việc"), "nhận được câu trả lời cuối", await last(t));
  ok(S.asks.length === asks, "không gửi lại quyết định duyệt");

  await t.send("Ghi việc nữa");
  const r3 = await run(2);
  S.askApproval(r3);
  await t.until(`!!(${t.button("Cho phép một lần")})`);
  await sleep(900);
  await t.reload();
  await t.click(t.button("Cho phép một lần"));
  const r4 = await run(3);
  r4.step("say", "Đang ghi lần hai");
  await t.sees("Đang ghi lần hai");
  await t.stop();
  ok(await poll(() => r4.cancelled), "bấm Dừng hủy đúng lượt đang chạy ở máy chủ");
});

await part("8", "Tải lại trang khi tệp của tin vừa gửi còn đang tải lên", async (d, t) => {
  S.holdUploads = true;
  await t.load();
  await t.attach("anh-hop.txt", "ảnh họp");
  await poll(() => S.uploads.length === 1);
  await t.send("Tóm tắt tệp");
  await t.busy();
  await sleep(2600);
  const id = (await S.chats()).find((c) => c.msgs[0].text === "Tóm tắt tệp")?.id;
  const d2 = await H.device(),
    t2 = await d2.tab();
  await t2.load(id ? `#c=${id}` : "");
  await t2.sees("Tóm tắt tệp", 3000);
  await sleep(4500);
  ok(!(await t2.text()).includes("Tin này chưa được gửi"), "máy khác không báo lỗi khi máy kia còn đang tải tệp");
  const tb = await d.tab();
  await tb.load(id ? `#c=${id}` : "");
  await tb.sees("Tóm tắt tệp", 3000);
  await sleep(4500);
  ok(!(await tb.text()).includes("Tin này chưa được gửi"), "thẻ khác cùng trình duyệt cũng vậy");
  await tb.close();
  await d2.close();
  await t.reload();
  ok(
    await t.sees("Tin này chưa được gửi vì trang đóng khi tệp còn đang tải lên", 9000),
    "tải lại: nói rõ lý do",
    await last(t),
  );
  await t.shot("8-chua-gui");
  ok(await t.busy(false), "không kẹt ở trạng thái đang trả lời");
  ok(S.runs.length === from, "không gọi model", S.runs.length - from);
});

await part("9", "Duyệt công cụ ở thiết bị khác", async (d, t) => {
  await t.load();
  await t.send("Ghi việc từ hai máy");
  const r = await run(0);
  r.step("say", "Chuẩn bị ghi");
  await poll(async () => (await S.chats()).some((c) => c.msgs.at(-1)?.run === r.id), 6000);
  const id = (await S.chats()).find((c) => c.msgs.at(-1)?.run === r.id).id;
  const d2 = await H.device(),
    t2 = await d2.tab();
  await t2.load(`#c=${id}`);
  await t2.busy();
  S.askApproval(r);
  const b = t.button("Cho phép một lần");
  ok((await t.until(`!!(${b})`)) && (await t2.until(`!!(${b})`)), "thẻ duyệt hiện ở cả hai máy");
  await t2.click(b);
  const r2 = await run(1);
  r2.step("say", "Đang ghi từ máy hai");
  ok(await t.until(`!(${b})`, 12_000), "máy một tự đóng thẻ đã được trả lời");
  ok(await t.sees("Đang ghi từ máy hai", 9000), "và theo tiếp lượt đó", await last(t));
  r2.write("Đã ghi từ máy hai");
  await sleep(300);
  r2.done();
  ok((await t.sees("Đã ghi từ máy hai")) && (await t2.sees("Đã ghi từ máy hai")), "cả hai nhận câu trả lời cuối");
  ok(!(await t.text()).includes("hết hạn"), "không máy nào báo lỗi hết hạn");
  await d2.close();
});

await part("10", "Lượt lỗi trả lại tin nhắn thêm của nơi đã đóng: không mất tin", async (d, t) => {
  // Lượt đang gửi ở thẻ này, tin nhắn thêm từ thiết bị khác rồi thiết bị đó đóng.
  await t.load();
  await t.send("Câu một");
  const r = await run(0);
  r.step("say", "Đang xem");
  await poll(async () => (await S.chats()).some((c) => c.msgs.at(-1)?.run === r.id), 6000);
  const id = (await S.chats()).find((c) => c.msgs.at(-1)?.run === r.id)?.id;
  const d2 = await H.device(),
    t2 = await d2.tab();
  await t2.load(`#c=${id}`);
  await t2.busy();
  await t2.send("Tin của máy đã đóng");
  ok(await poll(() => r.steers.length === 1), "tin tới lượt đang chạy", r.steers);
  await d2.close();
  r.done({ error: "Model đang quá tải", steer: ["Tin của máy đã đóng"] }, 529);
  ok(await t.sees("Model đang quá tải"), "lỗi hiện ra", await last(t));
  const r2 = await run(1, 15_000);
  ok(asked(r2) === "Tin của máy đã đóng", "tin chưa đọc thành lượt tiếp theo", asked(r2));
  r2?.write("Đã trả lời tin còn lại");
  r2?.done();
  await t.busy(false);

  // Lượt nối lại sau khi tải lại trang (thẻ mới), tin nhắn thêm gửi từ thẻ đã đóng.
  await t.send("Câu ba");
  const r3 = await run(2);
  r3.step("say", "Đang nghĩ");
  await t.sees("Đang nghĩ");
  await t.send("Tin của thẻ đã đóng");
  ok(await poll(() => r3.steers.length === 1), "tin tới lượt thứ ba", r3.steers);
  await sleep(700);
  await t.close();
  const tb = await d.tab();
  await tb.load(`#c=${id}`);
  await tb.busy();
  r3.done({ error: "Model đang quá tải", steer: ["Tin của thẻ đã đóng"] }, 529);
  const r4 = await run(3, 15_000);
  ok(asked(r4) === "Tin của thẻ đã đóng", "thẻ mới gửi thay tin chưa đọc", asked(r4));
  r4?.done();
  await sleep(1500);
  ok(S.runs.length === from + 4, "mỗi tin gửi đúng một lần", S.runs.length - from);
});

await part("11", "Sự kiện phím không có tên phím (trình duyệt tự điền ô nhập)", async (d, t) => {
  await t.load();
  const n = H.errors.length;
  await t.ev(`document.dispatchEvent(new Event("keydown", { bubbles: true }));
    document.querySelector("textarea").dispatchEvent(new Event("keydown", { bubbles: true })); 1`);
  await sleep(300);
  ok(H.errors.length === n, "trang không báo lỗi script", H.errors.slice(n));
});

await part("12", "Hai nơi cùng xem, tin nhắn thêm của nơi đã đóng: chỉ một nơi gửi thay", async (d, t) => {
  await t.load();
  await t.send("Câu một");
  const r = await run(0);
  r.step("say", "Đang xem");
  await poll(async () => (await S.chats()).some((c) => c.msgs.at(-1)?.run === r.id), 6000);
  const id = (await S.chats()).find((c) => c.msgs.at(-1)?.run === r.id)?.id;
  const d3 = await H.device(),
    t3 = await d3.tab();
  await t3.load(`#c=${id}`);
  ok(await t3.busy(), "máy ba đang theo lượt");
  const d2 = await H.device(),
    t2 = await d2.tab();
  await t2.load(`#c=${id}`);
  await t2.busy();
  await t2.send("Tin của máy đã đóng");
  ok(await poll(() => r.steers.length === 1), "tin tới lượt đang chạy", r.steers);
  await d2.close();
  r.write("Xong câu một");
  r.done({ steer: ["Tin của máy đã đóng"] });
  const r2 = await run(1, 15_000);
  ok(asked(r2) === "Tin của máy đã đóng", "tin chưa đọc thành lượt tiếp theo", asked(r2));
  await sleep(4000);
  ok(S.runs.length === from + 2, "hai nơi đang xem: gửi đúng một lần", S.runs.slice(from).map(asked));
  for (const x of S.runs) x.done();
  await sleep(1500);
  await d3.close();
});

await part("13", "Thẻ mở artifact đang gõ dở không nháy ra thành chữ", async (d, t) => {
  await t.load();
  await t.send("Viết giúp tài liệu");
  const r = await run(0);
  r.write("Đây là tài liệu, 3 < 5. ");
  await t.sees("3 < 5.");
  const said = () => t.ev(`document.querySelector(".ai-msg.ai-streaming")?.innerText ?? ""`);
  for (const bit of ["<", "arti", `fact identifier="ghi-chu" ty`]) {
    r.write(bit);
    await sleep(500);
    const s = await said();
    ok(s.includes("3 < 5.") && !/<$|<a|arti/.test(s.trim()), `sau "${bit}": không thấy thẻ`, s);
  }
  r.write(`pe="text/markdown" title="Ghi chú"># Xong</artifact>`);
  await sleep(300);
  r.done();
  await t.busy(false);
  ok(await t.until(`!!document.querySelector(".art-card")`), "thẻ tài liệu hiện");
  await t.send("Câu hai");
  const q = await run(1);
  q.write("So sánh a <");
  q.done();
  await t.busy(false);
  ok((await t.text()).includes("So sánh a <"), "câu trả lời xong giữ nguyên chữ", await last(t));
});

const wide = (t, w, h = 844) =>
  t.P("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 800 });

await part("14", "Ô soạn tin trống cao đúng một hàng sau khi gửi, mọi cỡ màn hình", async (d, t) => {
  const box = () => t.ev(`document.querySelector(".dock textarea")?.offsetHeight ?? 0`);
  const long = Array(6).fill("Một dòng khá dài để ô soạn tin phải cao lên nhiều hàng").join("\n");
  let n = 0;
  for (const [w, first] of [[390, "Chào"], [390, long], [768, "Chào"], [1440, long]]) {
    const name = `${w}px, ${first === long ? "tin nhiều dòng" : "tin ngắn"}`;
    await wide(t, w);
    await t.load();
    await t.send(first);
    const r = await run(n++);
    r.write("Đang viết");
    await t.sees("Đang viết");
    ok(await poll(async () => (await box()) <= 26, 2000) && await box() > 0, `${name}: đang trả lời`, await box());
    r.done();
    await t.busy(false);
    await sleep(300);
    ok(await box() <= 26, `${name}: trả lời xong`, await box());
    await t.type(long);
    const tall = await box();
    await t.type("");
    ok(tall > 100 && await box() <= 26, `${name}: cao lên theo chữ rồi về một hàng`, [tall, await box()]);
  }
  // Xoay máy, kéo cửa sổ: chữ đang soạn xuống dòng khác đi thì ô cao theo, không cắt mất dòng cuối.
  await t.type(long);
  await wide(t, 390);
  const cut = `(() => { const e = document.querySelector(".dock textarea");
    return e.offsetHeight < 240 && e.scrollHeight > e.offsetHeight + 1; })()`;
  await sleep(400);
  ok(!(await t.ev(cut)), "thu hẹp khi đang soạn: ô cao theo chữ");
});

await part("15", "Điện thoại: số lỗi của các bước nằm trên một dòng", async (d, t) => {
  await wide(t, 390);
  await t.load();
  await t.send("Đọc tệp chi phí");
  const r = await run(0);
  r.step("tool", "Đang dùng công cụ read_ref");
  r.step("res", JSON.stringify({ ref: 1, ok: false,
    sum: "Không tìm thấy dữ liệu chi-phi.txt (mã sai hoặc đã quá 30 ngày)." }));
  r.write("Không đọc được tệp.");
  r.done();
  await t.busy(false);
  await t.click(`document.querySelector(".ai-msg button[aria-expanded=false]")`);
  await t.until(`!!document.querySelector(".wl-tools-h em")`);
  await sleep(500);
  await t.shot("buoc-loi-390");
  const m = await t.ev(`(() => { const e = document.querySelector(".wl-tools-h em"), g = document.createRange();
    g.selectNodeContents(e); const h = e.closest(".wl-tools-h").getBoundingClientRect();
    return { chữ: e.textContent, dòng: new Set([...g.getClientRects()].map((x) => Math.round(x.top))).size,
      phải: h.right, lýDo: document.querySelector(".wl-fail")?.getBoundingClientRect().width ?? 0 }; })()`);
  ok(m.chữ === "1 lỗi" && m.dòng === 1, "“1 lỗi” trên một dòng", m);
  ok(m.phải <= 390 && m.lýDo > 40, "hàng không tràn khỏi màn, lý do lỗi vẫn thấy", m);
});

await part("16", "Bấm Dừng khi artifact đang viết: thẻ và khung bên nói giống nhau", async (d, t) => {
  await t.load();
  await t.send("Làm trang web");
  const r = await run(0);
  r.write(`Đây ạ. <artifact identifier="quan" type="text/html" title="Quán"><!doctype html>\n<html><head>`);
  const kind = `document.querySelector(".art-head-t span")?.textContent`;
  ok(await t.until(`${kind} === "Đang tạo…" && !!document.querySelector(".art-caret")`),
    "đang viết: khung bên nói Đang tạo…", await t.ev(kind));
  await t.stop();
  await t.busy(false);
  ok(await t.until(`${kind} === "Chưa viết xong" && !document.querySelector(".art-caret")`, 4000),
    "đã dừng: khung bên nói Chưa viết xong, hết dấu đang gõ", await t.ev(kind));
  ok(await t.ev(`document.querySelector(".art-card-txt > span").textContent.trim()`) === "Chưa viết xong",
    "thẻ trong tin nhắn cũng vậy");
});

if (H.errors.length) console.log("Lỗi script trên trang:", [...new Set(H.errors)].slice(0, 5));
ok(!H.errors.length, "trang không có lỗi script");
await H.close();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
