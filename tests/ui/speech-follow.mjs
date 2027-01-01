// Các công cụ Speech theo ElevenLabs: danh mục đổi thì giao diện đổi theo, không sửa mã. Giao diện thật trong Chrome
// ẩn,
// ElevenLabs do phòng thử đóng vai (tests/lib/speechlab.mjs), không cần máy chủ và không trừ credit nào.
// Chạy tay: CDP_PORT=9760 node tests/ui/speech-follow.mjs. SHOTS=<thư mục> thì chụp mọi trạng thái, sáng và tối.
import { LAYOUT, RULES, SHELF, item, openLab } from "../lib/speechlab.mjs";
import { STATES, show } from "../lib/speechstates.mjs";
import { sleep } from "../lib/wait.mjs";

let bad = 0, n = 0;
const ok = (c, name, detail) => {
  n++;
  if (!c) bad++;
  console.log(`${c ? "  ✓" : "  ✗"} ${name}`, c || detail === undefined ? "" : JSON.stringify(detail).slice(0, 700));
};
const lab = await openLab({ port: Number(process.env.CDP_PORT ?? 9492), name: "speech-follow",
  shots: process.env.SHOTS });
const { t, state, over } = lab, only = process.env.ONLY?.split(",");
const step = async (name, f) => {
  if (only && !only.some((x) => name.startsWith(x))) return;
  console.log(name);
  lab.reset();
  try { await f(); } catch (e) { ok(false, `${name}: chạy hết bài`, String(e?.stack ?? e)); }
};
const has = (text, sel) => lab.text(sel).then((s) => s.includes(text));
const row = (id) => t.ev(`(() => { const b = [...document.querySelectorAll(".sx-set")]
  .find((x) => x.innerText.trim().startsWith(${JSON.stringify(id)}));
    b?.click(); return b?.innerText.replace(/\\s+/g, " "); })()`)
  .then(async (s) => { await sleep(200); return s; });
/** Tấm đang mở cạnh thẻ: Tùy chỉnh, chọn giọng, chi tiết giọng. */
const PANEL = ".sx-panel";
const RECORD = ["Chuyện con hẻm.m4a", 15, "audio/wav", 2];
const tool = (k) => state.catalog.tools[k];

try {
  await t.size(1440, 900);

  await step("1. Model mới tự có mặt, chọn được và gửi đi đúng mã", async () => {
    const m = tool("changer").models[0];
    tool("changer").models.unshift({ ...m, id: "vendor_new_1", name: "Model Vừa Ra", isNew: true });
    await lab.open("changer"); await lab.file(...RECORD); await lab.rack();
    await row("Model");
    ok(await has("Model Vừa Ra", ".sx-fold"), "hàng Model có model vừa ra", await lab.text(".sx-fold"));
    await lab.press("Model Vừa Ra", ".sx-fold");
    await lab.main(); await sleep(500);
    ok(lab.last("POST changer")?.model === "vendor_new_1", "gửi đúng model đã chọn", lab.last("POST changer"));
  });

  await step("2. Model đã chọn bị hãng ngừng: sang model thay và nói một câu", async () => {
    const heir = tool("changer").models[0];
    state.catalog.replaced.vendor_old = { to: heir.id, name: heir.name };
    await lab.open("changer", "", { prefs: { spModels: { changer: "vendor_old" } } });
    await lab.file(...RECORD);
    ok(await t.until(`/đã chuyển sang/.test(document.querySelector(".sx-note")?.innerText)`, 5000),
      "có câu báo đã chuyển",
      await lab.text());
    await lab.main(); await sleep(500);
    ok(lab.last("POST changer")?.model === heir.id, "gửi model thay", lab.last("POST changer"));
  });

  await step("3. Thông số mới của hãng hiện thành ô chỉnh và được gửi kèm", async () => {
    tool("changer").extras.push({ name: "pitch_shift", label: "Cao độ mới", kind: "range", required: false, min: -12,
      max: 12, step: 1, def: 0, isNew: true });
    await lab.open("changer"); await lab.file(...RECORD);
    ok(!/\d/.test(await lab.text(".sx-opts")), "chưa chỉnh: nút Tùy chỉnh không ghi số", await lab.text(".sx-opts"));
    await lab.rack();
    ok(await has("Cao độ mới", PANEL), "ô mới nằm trong Tùy chỉnh", await lab.text(PANEL));
    await t.ev(`(() => { const i = [...document.querySelectorAll(".sx-panel input[type=range]")].at(-1);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, "5");
      i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    ok((await lab.text(".sx-opts")).startsWith("Tùy chỉnh · 1"), "chỉnh một thứ: nút đếm một",
      await lab.text(".sx-opts"));
    await lab.main(); await sleep(500);
    ok(JSON.parse(lab.last("POST changer")?.extra ?? "{}").pitch_shift === 5, "gửi kèm giá trị vừa chỉnh",
      lab.last("POST changer"));
  });

  await step("4. Máy chủ phải thay model ngay trong lúc chạy", async () => {
    const [a] = tool("changer").models;
    over["POST changer"] = () => ({ item: item("s1", "changer", "a.m4a", 15, { ago: 0 }),
      swaps: [{ kind: "model", from: a.name, to: "Model Thay", toId: "vendor_2", why: "gone" }] });
    await lab.open("changer");
    await lab.file(...RECORD); await lab.main();
    ok(await t.until(`/đã ngừng, đã chuyển sang Model Thay/.test(document.querySelector(".sx-note")?.innerText)`, 5000),
      "nói rõ đã chuyển sang gì", await lab.text());
  });

  await step("5. Công cụ hãng vừa mở: mẫu nhập dựng từ danh mục", async () => {
    await lab.open("more", "lipsync");
    ok(await t.ev(`document.querySelectorAll(".sx-file").length`) === 2, "hai ô tệp");
    await lab.rack();
    ok(await has("Độ khớp", PANEL) && await has("Hình nét nhất", PANEL), "thông số còn lại ở Tùy chỉnh");
    ok(await has("Hiện chỉ quản trị thấy"), "nói rõ mới có quản trị thấy");
    await lab.main();
    ok(await has("Còn thiếu: Video có mặt người."), "thiếu tệp bắt buộc thì chỉ đúng ô", await lab.text());
    ok(!lab.last("POST more/run"), "chưa đủ thì không gửi");
    await lab.pick(".sx-file:nth-child(1) input", "mat.mp4", "video/mp4");
    await lab.pick(".sx-file:nth-child(2) input", "loi.mp3", "audio/mpeg");
    await lab.main(); await sleep(500);
    ok(lab.last("POST more/run")?.tool === "lipsync", "chạy đúng công cụ", lab.last("POST more/run"));
    ok(await has("Việc này lâu"), "việc lâu nói rõ là đóng trang được", await lab.text());
    await lab.open("more", "lipsync", { member: true });
    ok(!(await has("Mở cho mọi người")), "thành viên không có nút mở cho mọi người");
  });

  await step("6. Kết quả là thông tin; công cụ đổi hoặc tắt giữa chừng", async () => {
    await show(lab, "nhan-biet");
    ok(await has("Do ElevenLabs tạo") && await has("0,97"), "thông tin thành bảng", await lab.text());
    for (const [code, say] of [["stale", "Công cụ vừa đổi. Đã đọc lại"], ["off", "Công cụ này vừa tắt."]]) {
      over["POST more/run"] = () => ({ http: 409, error: "x", code });
      await lab.main(); await sleep(500);
      ok(await has(say), `máy chủ báo ${code}`, await lab.text());
    }
  });

  await step("7. Tìm giọng bằng Voice ID: đủ bốn câu trả lời", async () => {
    const id = (x) => x.padEnd(20, "A");
    over["GET voices"] = (q) => (!q.id ? { voices: q.lib ? SHELF : state.voices, more: false }
      : q.id.startsWith("co") ? { voice: { ...SHELF[0], id: q.id } }
        : q.id.startsWith("goi") ? { voice: { ...SHELF[4], id: q.id } }
          : q.id.startsWith("mang") ? { http: 502, error: "ElevenLabs không trả lời." }
            : { http: 404, error: "Không có giọng nào với mã này." });
    for (const [q, re] of [["co", /Lan Nhi/], ["goi", /Creator/], ["khong",
      /Không có giọng nào với mã này/],
      ["mang", /thử lại|không trả lời/i]]) {
      await lab.open("voices", "lib");
      await lab.type(".sx-find input", id(q));
      ok(await t.until(`${re}.test(document.querySelector(".sx-work").innerText)`, 5000), `mã ${q}`, await lab.text());
    }
  });

  await step("8. Trang ElevenLabs đổi gì", async () => {
    const seen = [];
    over.admin = (f) => { if (f?.action) seen.push(f); return state.admin; };
    await lab.open("changes");
    ok(await has("Eleven v4 Turbo") && await has("Sắp ngừng") && await has("Đã ngừng"), "thay đổi theo ngày");
    await lab.press("Nguồn và mặc định");
    ok(await has("Tốt") || await has("tốt"), "nguồn đang đọc được");
    ok(await has("lỗi từ"), "nguồn hỏng ghi rõ từ lúc nào");
    ok(seen.some((x) => x.action === "seen"), "mở trang là đã xem", seen);
    await t.ev(`[...document.querySelectorAll(".sx-ft .sx-seg button")]
      .find((b) => b.innerText === "Mọi người").click()`);
    await sleep(300);
    ok(seen.some((x) => x.action === "tool" && x.id === "lipsync" && x.state === "open"), "mở công cụ cho mọi người",
      seen);
    let asked = 0;
    over["GET voices"] = () => { asked++; return { voices: state.voices }; };
    await lab.main();
    await sleep(400);
    ok(seen.some((x) => x.action === "check") && asked === 1, "Kiểm tra ngay: giọng của trang đang mở cũng mới theo",
      [seen, asked]);
    delete over["GET voices"];
  });

  await step("9. Chép lời: gửi đủ lựa chọn, đặt tên người nói, che tên, mở lại từ Đã tạo", async () => {
    await lab.open("stt", "file");
    await lab.file("Họp tuần 52.m4a", 18); await lab.rack();
    await t.ev(`[...document.querySelectorAll(".sx-tog")].find((x) => x.innerText.includes("Ghi vai từng người"))
      .querySelector("[role=switch],input").click()`);
    await lab.main(); await sleep(700);
    const f = lab.last("POST stt");
    ok(f?.file.name === "Họp tuần 52.m4a" && f.diarize === "true" && f.granularity === "word" && f.model,
      "tệp, tách người nói, mốc từng từ, model", f);
    ok(await has("Dạ, em Minh Quân, số của em là 0912 345 678."), "bản chép có khoảng trắng đúng chỗ",
      await lab.text());
    await lab.press("Người nói", ".sx-picks"); await lab.type(".sx-nm input", "Lan");
    await t.ev(`document.querySelector(".sx-nm input").blur()`); await sleep(300);
    ok(Object.values(lab.last("POST items/names")?.names ?? {}).includes("Lan"), "tên người nói được lưu",
      lab.sent.at(-1));
    ok(await t.ev(`document.querySelector(".sx-scr").innerText.includes("Lan")`), "tên mới hiện ngay trong bản chép");
    await lab.rack();
    await t.ev(`[...document.querySelectorAll(".sx-tog")].find((x) => x.innerText.includes("Che tên"))
      .querySelector("[role=switch],input").click()`);
    await sleep(200);
    ok(!(await has("0912 345 678", ".sx-scr")) && !(await has("Minh Quân", ".sx-scr")), "che tên và số điện thoại",
      await lab.text(".sx-scr"));
    await lab.made("hop-tuan.m4a");
    ok(await t.until(`document.querySelector(".sx-dh")?.innerText.includes("hop-tuan.m4a")
      && !!document.querySelector(".sx-scr")`,
      6000), "mở lại một bản chép từ Đã tạo", await lab.text());
  });

  await step("10. Chỉnh tiếng: hai làn để so, lọc xong đi tiếp, tách đủ sáu phần, lồng tiếng có tiến độ", async () => {
    await show(lab, "doi-giong");
    const lanes = () => t.ev(`document.querySelectorAll(".sx-lane").length`);
    ok(await lanes() === 2, "đổi giọng: bản mới và bản gốc");
    await show(lab, "loc-tap-am");
    await lab.press("Dùng ở công cụ khác"); await lab.press("Đổi sang giọng khác"); await sleep(500);
    ok(await t.ev("window.tool") === "changer" && await has("Tệp khác"), "bản đã lọc sang Đổi giọng làm tệp nguồn",
      await lab.text());
    await show(lab, "tach-nhac");
    ok(await lanes() === 7, "tách nhạc: sáu phần và bản gốc", await lanes());
    ok(lab.last("POST music/stems")?.stems === "6" && !lab.last("POST music/stems").model, "chỉ gửi số phần",
      lab.last("POST music/stems"));
    await show(lab, "long-tieng");
    ok(await has("Rời trang vẫn chạy, xong sẽ báo") && /\d+ phút/.test(await lab.text(".sx-deck")),
      "đang lồng: còn bao lâu",
      await lab.text(".sx-deck"));
    await lab.press("Xem hình"); await sleep(200);
    ok(await t.ev(`!!document.querySelector(".sx-card video")`), "xem được hình cạnh tiếng");
    await lab.main(); await sleep(400);
    ok(lab.last("POST dub")?.target === "en", "gửi đúng thứ tiếng", lab.last("POST dub"));
  });

  await step("11. Sáng tác: chữ, độ dài, lời; thêm một bản cạnh bản trước", async () => {
    await show(lab, "nhac");
    const f = lab.last("POST music");
    ok(f?.prompt.startsWith("Lo-fi") && f.seconds > 0 && f.model, "nhạc: lời tả, độ dài, model", f);
    ok(await t.ev(`document.querySelectorAll(".sx-deck [role=radio]").length`) === 2, "hai lần tạo là hai bản để so");
    await lab.open("sfx");
    await lab.type(".sx-paper", "Mưa rào trên mái tôn"); await lab.main(); await sleep(500);
    ok(lab.last("POST sfx")?.text === "Mưa rào trên mái tôn", "tiếng động", lab.last("POST sfx"));
  });

  await step("12. Giọng: chọn nhiều rồi xóa, thêm từ thư viện, từ điển tự lưu", async () => {
    const first = async () => {
      if (!(await t.until(`!!document.querySelector(".sx-vi .nm")`, 10_000))) throw new Error("chưa có giọng nào");
      await t.ev(`document.querySelector(".sx-vi .nm").click()`); await sleep(200);
    };
    await lab.open("voices", "mine");
    await lab.press("Thêm", ".sx-seek"); await lab.press("Chọn nhiều", ".sx-menu");
    await first();
    ok(/1 giọng đã chọn/.test(await lab.text(".sx-bar")), "đếm giọng đã chọn", await lab.text(".sx-bar"));
    await lab.open("voices", "mine");
    await first();
    ok(/Xóa giọng/.test(await lab.text(PANEL)), "giọng của tài khoản xóa được", await lab.text(PANEL));
    await lab.type(".sx-find input", "ongbaAAAAAAAAAAAAAAA");
    await t.until(`document.querySelector(".sx-vi .nm")?.innerText.includes("Ông Ba Huế")`, 5000); await first();
    ok(await t.until(`document.querySelector(".sx-panel")?.innerText.includes("Ông Ba Huế")`, 5000)
      && !/Xóa giọng|Phối lại|Nhân bản|Ai dùng được/.test(await lab.text(PANEL)),
    "mã của giọng ngoài tài khoản: không mời xóa, giao hay phối lại", await lab.text(PANEL));
    await lab.open("voices", "lib");
    await first();
    await lab.press("Thêm và dùng", PANEL); await sleep(400);
    ok(!!lab.last("POST voices/add"), "thêm và dùng một giọng của thư viện", lab.sent);
    await lab.open("dict");
    ok(await t.until(`!!document.querySelector(".sx-work input")`, 5000), "từ điển mở sẵn bảng", await lab.text());
    await t.size(390, 844); await sleep(300);
    const tops = await t.ev(`[...document.querySelectorAll(".sx-dt input")].slice(0, 4)
      .map((e) => Math.round(e.getBoundingClientRect().top))`);
    ok(tops[0] === tops[1] && tops[2] === tops[3] && tops[2] > tops[0], "điện thoại: chữ và cách đọc cùng một hàng",
      tops);
    await t.size(1440, 900);
  });

  await step("13. Tiếng Anh: không còn chữ Việt nào của giao diện, không tràn, không gãy dòng", async () => {
    const VI = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
    const left = `(() => { const w = document.createTreeWalker(document.querySelector(".sx"),
      NodeFilter.SHOW_TEXT), r = [];
      for (let e = w.nextNode(); e; e = w.nextNode()) if (${VI}.test(e.data) && !e.parentElement.closest("[data-notr]")
        && e.parentElement.getClientRects().length) r.push(e.data.trim());
      for (const e of document.querySelectorAll(".sx [aria-label],.sx [title],.sx [placeholder]"))
        if (!e.closest("[data-notr]"))
        for (const a of ["aria-label", "title", "placeholder"]) if (${VI}.test(e.getAttribute(a) ?? ""))
          r.push(e.getAttribute(a));
      return [...new Set(r)]; })()`;
    const deep = (v) => (typeof v === "string" ? [v] : v && typeof v === "object"
      ? Object.values(v).flatMap(deep) : []);
    const admin = { ...state.admin, changes: [] }; // câu về thay đổi do Synchro viết: phải có bản tiếng Anh
    const data = deep({ ...state, SHELF, RULES, admin }).filter((x) => VI.test(x))
      .sort((a, b) => b.length - a.length), all = {};
    for (const k of Object.keys(STATES)) {
      await show(lab, k, "en");
      // Chữ của phòng thử (tên giọng, tên tệp, công cụ và tin của hãng) là dữ liệu, máy chủ thật tự trả theo ngôn ngữ.
      const l = (await t.ev(left)).filter((x) => VI.test(data.reduce((o, d) => o.replaceAll(d, ""), x)));
      l.push(...await t.ev(LAYOUT));
      if (l.length) all[k] = l;
      if (process.env.SHOTS) await t.shot(`en-${k}-1440-light`);
    }
    ok(!Object.keys(all).length, `${Object.keys(STATES).length} trạng thái`, all);
    if (Object.keys(all).length) console.log(JSON.stringify(all, null, 1));
  });

  await step("15. Trang mở sẵn: model, giọng và công cụ mới tự tới khi quay lại, không tải lại trang", async () => {
    await lab.open("tts"); await sleep(400);
    await t.ev("window.__same = 1");
    const m = tool("tts").models[0], v = state.voices[0];
    tool("tts").models.push({ ...m, id: "vendor_new_9", name: "Model Tới Sau", isNew: true });
    state.voices.unshift({ ...v, id: "giongtoisau01", name: "Giọng Tới Sau" });
    state.plan = { ...state.plan, rev: state.plan.rev + 1 };
    await t.ev(`(() => { const now = Date.now; Date.now = () => now() + 60_000;
      window.dispatchEvent(new Event("focus")); })()`);
    await sleep(900); await lab.rack(); await row("Model");
    ok(await has("Model Tới Sau", ".sx-fold"), "model mới trong trang đang mở", await lab.text(".sx-fold"));
    await lab.hit(".sx-pick.v>button:last-child");
    ok(await has("Giọng Tới Sau", PANEL), "giọng mới trong trang đang mở", await lab.text(PANEL));
    const asked = () => lab.sent.filter((x) => x.key === "GET plan").length, was = asked();
    await t.ev(`window.dispatchEvent(new Event("focus"))`); await sleep(300);
    ok(asked() === was && await t.ev("window.__same") === 1, "bấm qua lại liên tục không hỏi dồn", [was, asked()]);
  });

  await step("17. Giọng đang dùng: giọng mới không chen vào, giọng đã chọn còn nguyên khi mở lại", async () => {
    const now = () => t.ev(`document.querySelector(".sx-pick.v .sx-pt b")?.innerText.trim()`);
    const [head, second] = state.voices.filter((v) => v.langCode === "vi");
    await lab.open("tts"); await sleep(400);
    const was = await now();
    state.voices.unshift({ ...head, id: "giongmoinhat1", name: "Giọng Mới Nhất", isNew: true });
    await lab.open("tts", "", { stay: true }); await sleep(400);
    await lab.hit(".sx-pick.v>button:last-child");
    ok(!!was && await now() === was && await has("Giọng Mới Nhất", PANEL), "chưa chọn bao giờ: giọng cũ đứng yên",
      [was, await now()]);
    const other = second.name === was ? head.name : second.name;
    await t.ev(`[...document.querySelectorAll(".sx-panel .sx-vi")].find((b) => b.innerText.includes(${
      JSON.stringify(other)})).querySelector(".nm").click()`);
    await sleep(200);
    ok(await now() === other, "chọn giọng khác", [other, await now()]);
    await lab.open("tts", "", { stay: true }); await sleep(400);
    ok(await now() === other, "tải lại trang vẫn là giọng đã chọn", [other, await now()]);
    state.voices.shift();
  });

  await step("18. Bản không kèm độ dài: đo khi hàng hiện, tải lại trang không tải tệp lần nữa", async () => {
    const it = { ...item("khongsong", "changer", "ban-doi-giong.mp3", 9), createdAt: Date.now() };
    it.meta = { voiceName: "Mai Anh" };
    state.items.unshift(it);
    const pull = () => t.ev(`performance.getEntriesByType("resource").filter((x) => x.name.includes("khongsong")).length`);
    const line = `[...document.querySelectorAll(".sx-it")].find((e) => e.innerText.includes("ban-doi-giong"))`;
    await lab.open("made");
    ok(await t.until(`${line}?.innerText.includes("0:09")`, 8000),
      "hàng có độ dài", await t.ev(`${line}?.innerText`));
    await lab.open("made", "", { stay: true }); await sleep(600);
    ok(await t.ev(`!!${line}?.innerText.includes("0:09")`) && !(await pull()),
      "mở lại: có ngay, không tải tệp", await pull());
    state.items.shift();
  });

  await step("16. Điện thoại: tắt micro khi gọi, một nút kết thúc, đổi tệp thì tiếng cũ dừng", async () => {
    const low = () => t.ev(`[...document.querySelectorAll(".sx-card button")].map((b) => b.innerText || b.ariaLabel)`);
    await t.size(390, 844);
    await show(lab, "tro-chuyen");
    // Micro mở mãi chưa xong: cuộc gọi đứng ở bước nối, đủ để thấy các nút.
    await t.ev("navigator.mediaDevices.getUserMedia = () => new Promise(() => {}), 1");
    await lab.press("Gọi", ".sx-act"); await sleep(400);
    ok((await low()).filter((x) => x.startsWith("Kết thúc")).length === 1, "một nút kết thúc", await low());
    await lab.press("Tắt micro", ".sx-card"); await sleep(200);
    ok((await low()).includes("Bật micro"), "tắt rồi thì nút thành Bật micro", await low());
    await show(lab, "phoi-giong");
    await lab.type(".sx-paper", "Trẻ hơn mười tuổi");
    ok(await has("Chọn giọng gốc trước", ".sx-card"), "nút mờ có lý do", await lab.text(".sx-card"));
    await t.size(1440, 900);
    await show(lab, "doi-giong");
    const stop = () => t.ev(`!!document.querySelector('.sx-play[aria-label="Tạm dừng"]')`);
    if (!await stop()) { await t.ev(`document.querySelector(".sx-play").click()`); await sleep(300); }
    ok(await stop(), "bản mới đang phát");
    await lab.file("tep-khac.m4a", 12); await sleep(400);
    ok(!await stop() && await t.ev(`![...document.querySelectorAll("audio")].some((a) => !a.paused)`),
      "đổi tệp: tiếng của tệp trước dừng");
  });

  await step("14. Bố cục: mọi trạng thái ở ba bề rộng, không tràn, không đè, không cắt chữ", async () => {
    const all = [];
    for (const k of Object.keys(STATES)) {
      await t.size(1440, 900); await t.theme("light");
      await show(lab, k);
      for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) {
        await t.size(w, h); await sleep(300);
        for (const e of await t.ev(LAYOUT)) all.push(`${k} ${w}: ${e}`);
        if (process.env.SHOTS) for (const th of ["light", "dark"]) {
          await t.theme(th); await sleep(500); await t.shot(`${k}-${w}-${th}`);
        }
      }
    }
    await t.size(1440, 900); await t.theme("light");
    ok(!all.length, `${Object.keys(STATES).length} trạng thái`, all);
    if (all.length) console.log(all.join("\n"));
  });
  ok(!t.logs.length, "không lỗi JavaScript", [...new Set(t.logs)].slice(0, 5));
} finally { await lab.close(); }
console.log(`\n${n - bad} đạt, ${bad} hỏng`);
process.exit(bad ? 1 : 0);
