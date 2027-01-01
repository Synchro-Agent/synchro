// Khung Speech và các trang Đọc: giao diện thật trong Chrome ẩn, ElevenLabs do phòng thử đóng vai
// (tests/lib/speechlab.mjs), không cần máy chủ và không trừ credit nào. Bấm, gõ, phím tắt như người dùng.
// Chạy tay: CDP_PORT=9793 node tests/ui/speech-frame.mjs   ONLY=3,7: chỉ các bài đó   SHOTS=<thư mục>: giữ ảnh.
import { LAYOUT, item, openLab, plan } from "../lib/speechlab.mjs";
import { sleep } from "../lib/wait.mjs";

let bad = 0, n = 0;
const ok = (c, name, detail) => {
  n++;
  if (!c) bad++;
  console.log(`${c ? "  ✓" : "  ✗"} ${name}`, c || detail === undefined ? "" : JSON.stringify(detail).slice(0, 700));
};
const lab = await openLab({ port: Number(process.env.CDP_PORT ?? 9693), name: "speech-frame",
  shots: process.env.SHOTS });
const { t, state, over } = lab, only = process.env.ONLY?.split(",");
const step = async (name, f) => {
  if (only && !only.includes(name.split(".")[0])) return;
  console.log(name);
  lab.reset();
  await t.size(1440, 900);
  try { await f(); } catch (e) { ok(false, `${name}: chạy hết bài`, String(e?.stack ?? e)); }
};
const s = JSON.stringify, never = () => new Promise(() => {});
const STORY = "Sáng nào bà Tư cũng dậy từ bốn giờ, nhóm bếp than, rang mẻ cà phê đầu tiên. [pause] Mùi thơm len qua "
  + "từng ô cửa, đánh thức cả con hẻm nhỏ. [softly] Người ta bảo rằng cà phê của bà ngon vì bà chưa bao giờ vội.";
/** Mốc từng từ rải đều, bỏ qua thẻ trong ngoặc vuông: [từ ký tự, tới ký tự, giây đầu, giây cuối]. */
const words = (text, sec, from = 0) => {
  const m = [...text.matchAll(/\S+/g)].filter((x) => !/^\[|\]$/.test(x[0])), d = sec / m.length;
  return m.map((x, i) => [x.index, x.index + x[0].length, from + i * d, from + (i + 1) * d - .05]);
};
const read = (id, voice, voiceName, sec, seed) => item(id, "tts", STORY.slice(0, 80), sec, { seed, meta: { text: STORY,
  voice, voiceName, model: "eleven_v4", chars: STORY.length, words: words(STORY, sec),
  settings: { stability: .5, similarity: .75, style: 0, speed: 1, boost: true } } });
const READS = () => [read("r3", "maianh", "Mai Anh", 14, 1), read("r2", "hoangnam", "Hoàng Nam", 16, 2),
  read("r1", "bacsau", "Bác Sáu", 15, 3)];
const LINES = [["maianh", "Mai Anh", "[excited] Ê, cậu nghe tin gì chưa?"], ["hoangnam", "Hoàng Nam", "Tin gì thế?"],
  ["maianh", "Mai Anh", "Synchro vừa có giọng nói AI đó."], ["hoangnam", "Hoàng Nam", "Thật á? Thử ngay thôi!"]];
const TALK = () => item("g1", "dialogue", "Ê, cậu nghe tin gì chưa?", 16, { seed: 2, meta: { model: "eleven_v4",
  speakers: 2, words: LINES.map(([, , x], i) => words(x, 3.5, i * 4)),
  lines: LINES.map(([voice_id, name, text]) => ({ voice_id, name, text })) } });
const PENDING = { url: null, mime: null };

const tts = (items, o) => { if (items) state.items = items; return lab.open("tts", "single", o); };
const has = (sel) => t.ev(`!!document.querySelector(${s(sel)})`);
const text = (sel) => t.ev(`document.querySelector(${s(sel)})?.innerText.replace(/\\s+/g, " ").trim() ?? ""`);
const hit = async (sel, ms = 250) => {
  if (!(await t.until(`!!document.querySelector(${s(sel)})`, 5000))) throw new Error(`không thấy ${sel}`);
  await t.ev(`document.querySelector(${s(sel)}).click()`); await sleep(ms);
};
/** Mở một bản trong Đã tạo, rồi đóng tấm ở máy tính. */
const openMade = async (title) => {
  await lab.press("Đã tạo");
  if (!(await t.until(`[...document.querySelectorAll(".sx-hi")].some((x) => x.innerText.includes(${s(title)}))`, 5000)))
    throw new Error(`không thấy “${title}” trong Đã tạo`);
  await t.ev(`[...document.querySelectorAll(".sx-hi")].find((x) => x.innerText.includes(${s(title)})).click()`);
  await sleep(400);
  if (await has(".sx-hi")) await lab.press("Đã tạo");
};
const NOW = `(() => { const p = __player.now(); return { src: p.src, playing: p.playing, bad: p.bad,
  loop: p.loop, rate: p.rate, dur: p.dur, at: __player.at(p.src) }; })()`;
const now = () => t.ev(NOW);
const blur = () => t.ev("document.activeElement?.blur()");
const drop = async (name, type, body = "x") => {
  await t.ev(`(() => { const d = new DataTransfer(); 
      d.items.add(new File([${s(body)}], ${s(name)}, { type: ${s(type)} }));
    document.querySelector(".sx-app").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true,
      dataTransfer: d })); })()`);
  await sleep(350);
};

try {
  await step("1. Trang trống: nút khóa, mẫu, gõ chữ thì có giá", async () => {
    await tts([]);
    ok(await has(".sx-act .sx-btn.big:disabled"), "chưa có chữ: nút chính khóa");
    // Tâm của hàng trên là --hdr-c ở mọi trang: 34px trên web, 26px trong app Mac để ngang nhóm đèn cửa sổ.
    const row = await t.ev(`(() => { const c = parseFloat(getComputedStyle(document.documentElement)
      .getPropertyValue("--hdr-c")); return [...document.querySelectorAll(".sx-top button")].map((e) => {
      const r = e.getBoundingClientRect(); return r.top + r.height / 2 - c; }); })()`);
    ok(row.length > 6 && row.every((y) => Math.abs(y) < 1), "nút ở hàng trên cùng tâm với hàng trên của mọi trang",
      row);
    await lab.press("Kể một câu chuyện");
    ok((await text(".sx-paper")).length > 40, "bấm một mẫu: chữ vào trang", await text(".sx-paper"));
    await lab.type(".sx-paper", STORY);
    ok(await has(".sx-act .sx-btn.big:not(:disabled)") && /83 credit/.test(await text(".sx-act")),
      "có chữ: nút mở, giá theo model đang chọn", await text(".sx-act"));
    ok(await t.ev(`CSS.highlights.get("sx-tag")?.size === 2`), "hai thẻ cảm xúc được gạch chân",
      await t.ev(`CSS.highlights.get("sx-tag")?.size`));
    await lab.type(".sx-paper", STORY);
    ok(await t.ev(`[...CSS.highlights.get("sx-tag")].every((r) => String(r).startsWith("["))`),
      "dán đè đúng chữ cũ: gạch chân vẫn đúng chỗ");
    for (const [x, want] of [["Nhạc lo-fi êm, có tiếng mưa", /Sáng tác nhạc/],
      ["tiếng mưa trên mái tôn", /Tạo tiếng động/],
      ["https://example.com/bai", /Chép lời từ liên kết.*Làm podcast/], ["Tiếng Việt giàu và đẹp.", /^$/]]) {
      await lab.type(".sx-paper", x);
      ok(want.test(await text(".sx-hint")),
        `“${x}”: ${String(want) === "/^$/" ? "không gợi ý gì" : "gợi ý đúng công cụ"}`,
        await text(".sx-hint"));
    }
    await lab.press("Xóa hết");
    ok(await has(".sx-act .sx-btn.big:disabled"), "Xóa hết: về trang trống");
  });

  await step("2. Tạo, dừng, lỗi rồi thử lại", async () => {
    await tts([]);
    await lab.type(".sx-paper", STORY);
    over["POST tts"] = never;
    await t.key("Enter", "Enter", 13, 4); await sleep(300);
    ok(await has(".sx-deck .sx-wv.run"), "⌘ Enter trong ô chữ: bàn nghe có làn đang chạy");
    ok(/Dừng/.test(await text(".sx-act")), "nút chính thành Dừng", await text(".sx-act"));
    await lab.press("Dừng", ".sx-act");
    ok(/Tạo/.test(await text(".sx-act")) && !(await has(".sx-deck .sx-wv.run")), "Dừng: trở lại như trước");
    over["POST tts"] = () => ({ http: 503, error: "ElevenLabs đang bận." });
    await lab.main(); await sleep(400);
    ok(/ElevenLabs đang bận/.test(await text(".sx-deck")), "lỗi nằm ngay ở làn vừa tạo", await text(".sx-deck"));
    ok((await text(".sx-paper")).startsWith("Sáng nào"), "lỗi: chữ đã gõ còn nguyên");
    delete over["POST tts"];
    await lab.press("Thử lại", ".sx-deck");
    ok(await t.until(`__player.now().playing`, 6000), "Thử lại: tạo xong thì phát luôn", await now());
    const f = lab.last("POST tts");
    ok(f?.text === STORY && f?.voice === "maianh" && f?.model === "eleven_v4", "gửi đúng chữ, giọng, model", f);
  });

  await step("3. Bàn nghe: phím tắt, đổi bản ở đúng từ, tua, lặp, tốc độ", async () => {
    await tts(READS());
    await openMade("bà Tư");
    await openMade("Hoàng Nam"); await openMade("Bác Sáu");
    await blur();
    const rows = await t.ev(`document.querySelectorAll(".sx-deck .sx-wv[data-lane]").length`);
    ok(rows >= 3, "ba bản cùng nằm trong bàn nghe", rows);
    // Máy bận thì trình duyệt mở loa chậm vài giây: đợi tiếng chạy thật, không đợi một khoảng cố định.
    await t.key(" "); await t.until(`${NOW}.at > .3 && CSS.highlights.has("sx-now")`, 20000);
    let a = await now();
    ok(a.playing && a.at > .3, "Space: phát", a);
    ok(await t.ev(`CSS.highlights.has("sx-now")`), "chữ đang đọc được tô");
    const word = (x) => { const l = READS().find((r) => x.src.includes(r.id));
      return l.meta.words.findLastIndex((w) => w[2] <= x.at); };
    await t.ev("__player.seek(6)");
    for (const k of ["1", "2", "3"]) {
      // Đọc vị trí ngay trước và ngay sau phím trong cùng một nhịp của trang: tiếng không kịp chạy thêm giữa hai lần đọc.
      const [was, b] = await t.ev(`(() => { const was = ${NOW};
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "${k}", bubbles: true, cancelable: true }));
        return [was, ${NOW}]; })()`);
      a = was;
      if (b.src === a.src) continue;
      await t.until(`${NOW}.playing`, 5000); b.playing = (await now()).playing;
      ok(b.playing && Math.abs(word(b) - word(a)) <= 1, `phím ${k}: sang bản khác, vẫn ở đúng từ`,
        { a, b, words: [word(a), word(b)] });
    }
    await t.key(" "); await sleep(150);
    ok(!(await now()).playing, "Space: dừng");
    a = await now(); await t.key("ArrowRight"); let b = await now();
    ok(Math.abs(b.at - a.at - 5) < .2, "mũi tên phải: tới 5 giây", [a.at, b.at]);
    await t.key("ArrowLeft"); b = await now();
    ok(Math.abs(b.at - a.at) < .2, "mũi tên trái: lùi 5 giây", [a.at, b.at]);
    await t.key("l"); ok((await now()).loop, "L: lặp");
    await t.key("l"); ok(!(await now()).loop, "L lần nữa: thôi lặp");
    const box = await t.ev(`(() => { const r = document.querySelector(".sx-deck [role=slider]").getBoundingClientRect();
      return [r.left, r.top + r.height / 2, r.width]; })()`);
    await t.click(box[0] + box[2] * .5, box[1]);
    b = await now();
    ok(Math.abs(b.at - 8) < .6, "bấm giữa sóng: tua tới giữa trục 16 giây", b);
    await t.ev(`document.querySelector(".sx-deck [role=slider]").focus()`);
    await t.key("Home");
    ok((await now()).at < .1, "sóng nhận phím Home như một thanh trượt");
    await lab.type(".sx-paper", "chữ có 1 2 3 và l");
    ok(!(await now()).playing && !(await now()).loop, "đang gõ thì phím tắt không chạy");
  });

  await step("4. Tệp hỏng và bản ghi không có thời lượng", async () => {
    state.items = [{ ...READS()[0], url: "/khong-co.wav" }];
    await tts(); await openMade("bà Tư"); await blur(); await t.key(" ");
    ok(await t.until(`document.querySelector(".sx-deck").innerText.includes("Không phát được bản này")`, 5000),
      "tệp không còn: nói rõ ở bàn nghe", await text(".sx-deck"));
    await t.ev(`(async () => { const c = new AudioContext(), o = c.createOscillator(),
        d = c.createMediaStreamDestination();
      o.connect(d); o.start(); const r = new MediaRecorder(d.stream, { mimeType: "audio/webm;codecs=opus" }), p = [];
      r.ondataavailable = (e) => p.push(e.data); r.start(100); await new Promise((y) => setTimeout(y, 2500));
      await new Promise((y) => { r.onstop = y; r.stop(); });
      window.__file = new File(p, "ghi-am.webm", { type: "audio/webm" }); })()`);
    await lab.open("isolate", "", { keep: true });
    await t.ev("__source.set(window.__file)"); await sleep(900);
    ok(/0:0[23]/.test(await text(".sx-work")), "bản ghi webm: ra đúng độ dài", await text(".sx-work"));
  });

  await step("5. Hội thoại: thêm người nói, câu, về một giọng", async () => {
    await tts([]);
    await lab.type(".sx-paper", "Chào cậu.");
    await lab.press("Thêm người nói");
    ok(await t.until(`document.querySelectorAll(".sx-sl1").length >= 1`, 4000), "sang hội thoại, chữ cũ thành câu đầu",
      await text(".sx-work"));
    const count = () => t.ev(`document.querySelectorAll(".sx-sl1").length`), was = await count();
    await lab.press("Thêm câu");
    ok(await count() === was + 1, "Thêm câu", [was, await count()]);
    await t.type("Câu mới thêm."); await sleep(150);
    await lab.press("Về một giọng");
    ok(/Chào cậu\..*Câu mới thêm\./.test(await text(".sx-paper")), "về một giọng: các câu gộp lại, không mất câu nào",
      await text(".sx-paper"));
    await lab.press("Thêm người nói");
    ok(await count() === was + 1, "sang hội thoại lần nữa: các câu còn nguyên", await count());
    const box = `[...document.querySelectorAll(".sx-sl1")].map((e) => e.querySelector("[contenteditable],textarea"))`;
    const tall = `(() => { const l = ${box}.map((e) => e.offsetHeight); return [l[0], l.at(-1)]; })()`;
    await t.ev(`${box}.at(-1).focus()`);
    await t.type(" Tin gì thế?".repeat(24)); await sleep(200);
    const [low, high] = await t.ev(tall);
    ok(low < 60 && high > low * 2, "câu ngắn chỉ cao một dòng, câu dài cao theo chữ", [low, high]);
    state.items = [TALK()];
    await tts(); await openMade("Ê, cậu");
    ok(await count() === 4 && /2 lượt nói/.test(await text(".sx-deck")), "mở bản hội thoại: bốn câu, mỗi người một làn",
      await text(".sx-deck"));
    await lab.main(); await sleep(500);
    const f = lab.last("POST tts/dialogue") ?? lab.last("POST dialogue");
    ok(f?.lines?.length === 4 || f?.inputs?.length === 4, "tạo lại: gửi đủ bốn câu", lab.sent.map((x) => x.key));
  });

  await step("6. Thẻ cảm xúc và chỉ số: tìm, chèn, gửi đi", async () => {
    await tts([]);
    await lab.type(".sx-paper", "Xin chào ");
    await lab.press("Thẻ cảm xúc");
    await lab.type(".sx-menu input", "whis");
    ok(await t.ev(`document.querySelectorAll(".sx-menu .sx-pill").length`) === 1, "tìm: còn một thẻ khớp");
    await hit(".sx-menu .sx-pill");
    ok(/\[whispers\]/.test(await text(".sx-paper")), "bấm thẻ: chèn vào chữ", await text(".sx-paper"));
    await t.key("Escape");
    await lab.press("Sáng tạo", ".sx-rack");
    await lab.main(); await sleep(500);
    ok(lab.last("POST tts")?.stability === 0 || lab.last("POST tts")?.settings?.stability === 0,
      "Độ ổn định: Sáng tạo được gửi", lab.last("POST tts"));
  });

  await step("7. Credit: thiếu, hết, hết phần chung, chưa nối", async () => {
    const c = (used, o) => ({ used, limit: 131_000, resetAt: Date.now() + 12 * 864e5, ...o });
    const at = async (p) => { state.plan = p; await tts([]); };
    await at(plan({ credits: c(130_940) }));
    await lab.type(".sx-paper", STORY);
    ok(/thiếu 23/.test(await text(".sx-note")) && await has(".sx-act .sx-btn.big:disabled"),
      "thiếu: nói thiếu bao nhiêu, nút khóa", await text(".sx-note"));
    await at(plan({ credits: c(131_000) }));
    await lab.type(".sx-paper", STORY);
    ok(/Có lại ngày/.test(await text(".sx-act")) && /Hết credit/.test(await text(".sx-top")), "hết: nói bao giờ có lại",
      [await text(".sx-act"), await text(".sx-top")]);
    ok(await has(".sx-foot [class*=sx-tb]") && /Giọng trình duyệt/.test(await text(".sx-foot")),
      "hết: còn giọng trình duyệt", await text(".sx-foot"));
    await at(plan({ credits: c(10, { shared: true }), owner: false }));
    await hit(".sx-top .sx-tb:has(.sx-cr)");
    ok(/Phần chung của hôm nay đã hết/.test(await text(".sx-menu")), "hết phần chung: bảng credit nói lý do",
      await text(".sx-menu"));
    await at({ ...plan(), connected: false, readPlan: false });
    ok(/Nối ElevenLabs để bắt đầu/.test(await text(".sx-work")), "quản trị chưa nối: chỉ chỗ nối",
      await text(".sx-work"));
    await tts([], { member: true });
    ok(/Speech chưa sẵn sàng/.test(await text(".sx-work")), "người dùng thường: nói đang chờ quản trị",
      await text(".sx-work"));
  });

  await step("8. Đi hết sáu việc: tab đúng việc, mở ra ở đầu trang", async () => {
    await tts([]);
    const low = [], seen = [];
    for (let i = 0; i < 6; i++) {
      await t.ev(`document.querySelectorAll(".sx-verbs button")[${i}].click()`); await sleep(250);
      const k = await t.ev(`document.querySelectorAll(".sx-tabl [role=tab]").length`);
      for (let j = 0; j < k; j++) {
        await t.ev(`document.querySelectorAll(".sx-tabl [role=tab]")[${j}].click()`); await sleep(150);
        const r = await t.ev(`({ name: document.querySelector(".sx-tabl .on")?.innerText.trim(),
          job: document.querySelector(".sx-verbs .on")?.innerText.trim(),
          n: document.querySelector(".sx-work").innerText.length,
          top: Math.max(0, ...[...document.querySelectorAll(".sx-in,.sx-ri")].map((e) => e.scrollTop)) })`);
        seen.push(`${r.job}/${r.name}`);
        if (r.top || r.n < 10) low.push(r);
      }
    }
    ok(seen.length >= 17 && new Set(seen).size === seen.length, `${seen.length} công cụ, tên không trùng`, seen);
    ok(!low.length, "trang nào cũng có nội dung và đứng ở đầu", low);
    await lab.press("Đọc", ".sx-verbs"); await lab.press("Podcast", ".sx-tabl");
    await lab.press("Giọng", ".sx-verbs"); await lab.press("Đọc", ".sx-verbs");
    ok(await text(".sx-tabl .on") === "Podcast", "về lại một việc: đúng công cụ vừa dùng", await text(".sx-tabl .on"));
    await t.ev(`document.querySelector(".sx-tabl .on").focus()`); await t.key("ArrowRight"); await sleep(200);
    ok(await text(".sx-tabl .on") === "Sách nói", "mũi tên trên hàng tab: sang công cụ kế", await text(".sx-tabl .on"));
  });

  await step("9. Thả tệp: hỏi muốn làm gì, tệp chữ thì vào trang, sách thì thành sách nói", async () => {
    await tts([]);
    await drop("phong-van.mp3", "audio/mpeg");
    const l = await text(".sx-work");
    ok(/Chép thành chữ/.test(l) && /Lọc tạp âm/.test(l) && !/chưa rõ giá/i.test(l),
      "tệp tiếng: các việc làm được, có giá", l);
    await lab.press("Lọc tạp âm", ".sx-work");
    ok(await t.ev("window.tool") === "isolate" && /phong-van/.test(await text(".sx-work")),
      "chọn việc: tệp đã nằm sẵn");
    await drop("ghi-chu.txt", "text/plain", "Chữ trong tệp ghi chú.");
    ok(await t.until(`document.querySelector(".sx-paper")?.innerText.includes("Chữ trong tệp")`, 3000),
      "tệp chữ: vào trang Văn bản", await text(".sx-work"));
    await drop("sach.epub", "application/epub+zip");
    ok(/sach\.epub/.test(await text(".sx-work")) && await text(".sx-tabl .on") === "Sách nói", "sách: mở Sách nói");
    await drop("la.xyz", "application/x-thing");
    ok((await t.ev("window.__say")).some((x) => /không đọc được/.test(x)), "loại lạ: nói không đọc được");
  });

  await step("10. Podcast, sách nói, nhúng web: chạy, rời trang, xong thì báo", async () => {
    const job = item("p2", "podcast", "Cà phê vỉa hè", 0, { ago: 1000, top: PENDING,
      meta: { status: "converting", peaks: undefined, dur: undefined } });
    over["POST podcast"] = () => { state.items = [job, ...state.items]; return { item: job }; };
    let done = false;
    const ready = item("p2", "podcast", "Cà phê vỉa hè", 60, { meta: { status: "done" } });
    over["GET project"] = () => ({ item: done ? ready : job });
    await lab.open("studio", "podcast");
    await lab.type(".sx-paper", "Vì sao cà phê vỉa hè vẫn đông.");
    await lab.main(); await sleep(500);
    ok(/Đang tạo/.test(await text(".sx-deck")) && !!lab.last("POST podcast"), "podcast: đang làm",
      await text(".sx-deck"));
    await lab.press("Chép lời", ".sx-verbs");
    ok(/1/.test(await text(".sx-top .sx-tb:has(.sx-spin)")), "sang việc khác: hàng trên ghi một việc đang chạy");
    done = true;
    ok(await t.until(`window.__say.some((x) => x.includes("Đã xong “Cà phê vỉa hè”"))`, 40_000), "xong thì báo",
      await t.ev("window.__say"));
    await lab.open("studio", "book");
    await lab.file("Chuyện con hẻm.epub", 2, "application/epub+zip");
    over["POST book"] = () => ({ item: item("b1", "book", "Chuyện con hẻm", 0, { top: PENDING,
      meta: { status: "converting", chapters: [{ name: "Chương 1", state: "converting" }] } }) });
    await lab.main(); await sleep(500);
    ok(/Chương 1/.test(await text(".sx-work")), "sách nói: danh sách chương hiện khi đang đọc", await text(".sx-work"));
    await lab.open("native");
    await lab.type(".sx-paper", "Cả xóm bảo rằng, cà phê của bà ngon vì bà chưa bao giờ vội.");
    over["POST native"] = () => ({ item: item("w1", "native", "Cà phê hẻm nhỏ", 17, { top: PENDING, meta: {
      status: "ready", voiceName: "Mai Anh", snippet: "<elevenlabs-audio-native></elevenlabs-audio-native>" } }) });
    await lab.main(); await sleep(500);
    ok(/<elevenlabs-audio-native>/.test(await text(".sx-code")), "nhúng web: có mã để dán", await text(".sx-work"));
  });

  await step("11. Đã tạo: tìm, chọn nhiều, xóa; công cụ mới mở đúng chỗ", async () => {
    state.items = [...READS(), item("mr", "more", "Khớp môi", 20, { meta: { tool: "lipsync", status: "done" } })];
    await tts();
    await lab.press("Đã tạo");
    await t.until(`document.querySelectorAll(".sx-hi").length === 4`, 5000);
    // Đổi loại khi danh sách trước chưa về: hiện đúng loại vừa chọn, không đứng mãi ở Đang tải.
    let first = true;
    over["GET items"] = async (q) => {
      const slow = first; first = false;
      if (slow) await sleep(1500);
      return { items: state.items.filter((x) => !q.kinds || q.kinds.split(",").includes(x.kind)) };
    };
    await lab.press("Đã tạo"); await lab.press("Đã tạo"); await lab.press("Văn bản", ".sx-rack");
    ok(await t.until(`document.querySelectorAll(".sx-hi").length === 3`, 3000), "đổi loại lúc đang tải: có danh sách");
    await sleep(1600);
    ok(await t.ev(`document.querySelectorAll(".sx-hi").length`) === 3, "danh sách cũ về sau không chen vào");
    delete over["GET items"];
    await lab.press("Mọi loại", ".sx-rack");
    await t.until(`document.querySelectorAll(".sx-hi").length === 4`, 5000);
    await lab.type(".sx-find input", "hoang nam");
    ok(await t.ev(`document.querySelectorAll(".sx-hi").length`) === 1, "tìm không dấu theo tên giọng");
    await lab.type(".sx-find input", " ");
    await lab.press("Chọn nhiều");
    await t.ev(`[...document.querySelectorAll(".sx-hi")].slice(0, 2).forEach((x) => x.click())`); await sleep(150);
    ok(/2 bản đã chọn/.test(await text(".sx-act")), "đếm bản đã chọn", await text(".sx-act"));
    await lab.press("Xóa", ".sx-act");
    ok(/Xóa 2 bản/.test((await t.ev("window.__ask"))?.join(" ") ?? ""), "xóa thì hỏi trước",
      await t.ev("window.__ask"));
    await t.ev("window.__yes()"); await sleep(500);
    ok(state.items.length === 2, "đồng ý: xóa đúng hai bản", state.items.map((x) => x.id));
    await tts(); await openMade("Khớp môi");
    ok(await t.ev("window.tool") === "more" && await text(".sx-tabl .on") === "Khớp môi",
      "sản phẩm của công cụ mới: mở đúng nó",
      await text(".sx-tabl"));
    // Việc dài của công cụ mới: sang chỗ khác vẫn thấy nó đang chạy, và hỏng thì không nói là đã xong.
    const job = item("mj", "more", "Khớp môi", 0, { top: PENDING, meta: { tool: "lipsync", status: "converting",
      part: .35 } });
    let failed = false;
    state.items = [job];
    over["GET more/job"] = () => ({ item: failed ? { ...job, meta: { ...job.meta, status: "failed" } } : job });
    await tts(); await sleep(400);
    const spin = ".sx-top .sx-tb:has(.sx-spin)";
    ok(/1/.test(await text(spin)), "công cụ mới đang chạy: hàng trên có đếm", await text(".sx-top"));
    await t.ev(`document.querySelector(${JSON.stringify(spin)}).click()`); await sleep(300);
    ok(/35%/.test(await text(".sx-job")), "có phần đã xong", await text(".sx-job"));
    failed = true;
    ok(await t.until(`window.__say.some((x) => x.includes("Không làm xong “Khớp môi”"))`, 40_000),
      "hỏng thì nói là hỏng", await t.ev("window.__say"));
  });

  await step("12. Đổi giọng, bản nháp còn khi quay lại", async () => {
    await tts([]);
    await lab.type(".sx-paper", STORY);
    await hit(".sx-vn");
    await t.until(`document.querySelectorAll(".sx-vi").length > 3`, 5000);
    await lab.type(".sx-find input", "bác sáu");
    ok(await t.ev(`document.querySelectorAll(".sx-vi").length`) === 1, "tìm giọng theo tên");
    await hit(".sx-vi .nm");
    ok(/Bác Sáu/.test(await text(".sx-rack")), "chọn: giá bên phải đổi giọng", await text(".sx-rack"));
    await lab.press("Sáng tác", ".sx-verbs"); await lab.press("Đọc", ".sx-verbs");
    await t.until(`!!document.querySelector(".sx-paper")`, 3000);
    ok((await text(".sx-paper")).startsWith("Sáng nào bà Tư"), "đi rồi về: chữ còn nguyên", await text(".sx-paper"));
    await lab.main(); await sleep(400);
    ok(lab.last("POST tts")?.voice === "bacsau", "gửi giọng vừa chọn", lab.last("POST tts"));
    // Danh sách chỉ mang phần đầu của bài dài: mở lại phải lấy bản đủ, lấy không được thì không dán nửa bài.
    const long = "Đoạn văn dài phải còn nguyên. ".repeat(250).trim();
    const cut = item("dai", "tts", "Đoạn văn dài", 15,
      { meta: { text: long.slice(0, 5000), more: true, voice: "maianh" } });
    over["GET items"] = (q) => (q.id ? { http: 503, error: "Máy chủ đang bận." } : { items: [cut] });
    await tts(); await lab.type(".sx-paper", "Bài đang viết."); await openMade("Đoạn văn dài");
    ok(await text(".sx-paper") === "Bài đang viết.", "bài dài lấy không được: bài đang viết còn nguyên");
    over["GET items"] = (q) => (q.id ? { item: cut, data: { text: long } } : { items: [cut] });
    await openMade("Đoạn văn dài");
    ok(await text(".sx-paper") === long, "mở lại bài dài: đủ cả bài", (await text(".sx-paper")).length);
  });

  await step("13. Điện thoại: tấm việc, tấm tùy chỉnh, bàn nghe gọn và đầy màn", async () => {
    await t.size(390, 844, true);
    await tts(READS());
    await hit(".sx-vb1");
    ok(await has(".sx-sheet") && /Chép lời/.test(await text(".sx-sheet")), "tên việc: mở tấm sáu việc");
    await lab.press("Khớp lời", ".sx-sheet");
    ok(!(await has(".sx-sheet")) && await text(".sx-tabl .on") === "Khớp lời", "chọn: tấm đóng, sang đúng công cụ");
    await tts(READS()); await lab.press("Đã tạo"); await sleep(400);
    const tall = () => t.ev(`Math.round(document.querySelector(".sx-sheet").getBoundingClientRect().height)`);
    const full = await tall(); await lab.type(".sx-sheet .sx-find input", "không có bản nào thế này");
    await sleep(300);
    ok(await tall() === full && full > 600, "tìm ít kết quả dần: tấm không co lại", [full, await tall()]);
    await t.key("Escape"); await sleep(400);
    await openMade("bà Tư");
    ok(!(await has(".sx-sheet")), "mở một bản: tấm Đã tạo đóng");
    await lab.press("Mở bàn nghe");
    ok(await has(".sx-full"), "bàn nghe đầy màn");
    await t.key("Escape"); await sleep(400);
    ok(!(await has(".sx-full")), "Esc: đóng");
  });

  await step("16. Tên người nói lưu theo bản chép; bản gốc còn phát được sau khi chọn tệp khác", async () => {
    state.catalog.tools.stt.extras = [{ name: "numbers_format", kind: "choice", label: "Cách viết số",
      options: [{ value: "digits", label: "Chữ số (42)" }, { value: "words", label: "Bằng chữ (bốn mươi hai)" }] }];
    await lab.open("stt", "file"); await lab.file("hop.wav");
    const rack = await text(".sx-rack");
    ok(/Cách viết số Mặc định/.test(rack), "thông số mà hãng không nói mặc định: để hãng tự chọn, không để trống",
      rack);
    state.items = [item("t1", "stt", "Họp tuần", 18, { meta: { lang: "vie" } })];
    await lab.open("stt", "file"); await openMade("Họp tuần");
    await lab.type(".sx-nm input", "Chị Lan");
    await lab.press("Khớp lời", ".sx-tabl"); await sleep(300);
    ok(Object.values(lab.last("POST items/names")?.names ?? {})[0] === "Chị Lan", "đổi tên rồi đi ngay: tên đã gửi lưu",
      lab.last("POST items/names"));
    await lab.press("Từ tệp", ".sx-tabl"); await openMade("Họp tuần");
    ok(await t.ev(`document.querySelector(".sx-nm input")?.value`) === "Chị Lan", "mở lại: vẫn là tên đã đặt");
    await lab.open("changer"); await lab.file("ban-mot.wav");
    await lab.main(); await t.until(`document.querySelectorAll(".sx-deck .sx-wv[data-lane]").length > 1`, 6000);
    await blur(); await t.key(" "); await sleep(200);
    let first = "";
    for (const k of ["1", "2"]) {
      await t.key(k); await sleep(150);
      if ((await now()).src?.startsWith("blob:")) first = (await now()).src;
    }
    await lab.file("ban-hai.wav"); await sleep(300);
    ok(first && await t.ev(`fetch(${s(first)}).then(() => true, () => false)`),
      "chọn tệp khác: bản gốc của kết quả cũ vẫn phát được", first);
  });

  await step("17. Quả cầu và sóng của một giọng cùng một sắc; quả cầu động khi đang nghe", async () => {
    await tts(READS()); await openMade("Bác Sáu"); await openMade("Hoàng Nam"); await openMade("bà Tư");
    await t.until(`document.querySelectorAll(".sx-rows .sx-orb canvas").length === 3`, 5000); await sleep(400);
    // Sắc trung bình của những điểm đậm trong một canvas, để so với màu của sóng cùng hàng.
    const hues = `[...document.querySelectorAll(".sx-row")].map((r) => {
      const hue = (c, d) => { const x = c.map((v) => v / d), a = Math.max(...x), b = Math.min(...x), k = a - b;
        const h = a === x[0] ? (x[1] - x[2]) / k : a === x[1] ? 2 + (x[2] - x[0]) / k : 4 + (x[0] - x[1]) / k;
        return Math.round((h * 60 + 360) % 360); };
      const c = r.querySelector(".sx-orb canvas"), p = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      const sum = [0, 0, 0]; for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 200)
        for (let j = 0; j < 3; j++) sum[j] += p[i + j];
      const g = document.createElement("canvas").getContext("2d");
      g.fillStyle = getComputedStyle(r.querySelector(".sx-pd canvas")).color; g.fillRect(0, 0, 1, 1);
      return [hue(sum, 1), hue([...g.getImageData(0, 0, 1, 1).data].slice(0, 3), 255)]; })`;
    const l = await t.ev(hues), far = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
    ok(l.length === 3 && l.every(([orb, wave]) => far(orb, wave) < 35), "quả cầu và phần đã nghe cùng sắc", l);
    ok(far(l[0][1], l[1][1]) > 20 && far(l[1][1], l[2][1]) > 20, "ba giọng ba màu", l);
    const cols = await t.ev(`(() => { const x = (e) => Math.round(e.getBoundingClientRect().left);
      return [document.querySelector(".sx-tt b"), ...document.querySelectorAll(".sx-lab>span:not(.sx-ld)")].map(x); })()`);
    ok(cols.length === 5 && Math.max(...cols) - Math.min(...cols) < 2, "tên bản và tên các làn thẳng một cột", cols);
    const at = await t.ev(`(() => { const r = document.querySelector(".sx-deck [role=slider]").getBoundingClientRect();
      return [r.left + r.width * .4, r.top + r.height / 2, r.left, r.width]; })()`);
    await t.click(at[0], at[1]); await sleep(150);
    const end = await t.ev(`document.querySelector(".sx-big .sx-pd").getBoundingClientRect().right`);
    ok(Math.abs((end - at[2]) / at[3] - .4) < .02, "phần có màu dừng đúng chỗ vừa bấm", [end, at]);
    const pic = () => t.ev(`document.querySelector(".sx-hear.big canvas").toDataURL()`);
    await hit(".sx-hear.big");
    ok(await t.until(`document.querySelector(".sx-hear.big").getAttribute("aria-pressed") === "true"`, 5000),
      "bấm quả cầu: nghe thử");
    const a = await pic(); await sleep(300);
    ok(a !== await pic(), "đang nghe: quả cầu động");
    await t.ev(`document.documentElement.dataset.motion = "reduced"`); await sleep(1200);
    await t.ev("__player.pause()"); await sleep(1200);
    const b = await pic(); await sleep(300);
    ok(b === await pic(), "giảm chuyển động: quả cầu đứng yên");
    await t.ev(`delete document.documentElement.dataset.motion`);
    await lab.open("changer");
    ok((await text(".sx-drop > :first-child")).startsWith("Đổi giọng bản thu nào?"),
      "chỗ thả tệp mở đầu bằng câu hỏi");
    await lab.file("ban-mot.wav");
    await lab.main(); await t.until(`document.querySelectorAll(".sx-deck .sx-wv[data-lane]").length > 1`, 6000);
    const tones = await t.ev(`[...document.querySelectorAll(".sx-deck .sx-wv")].map((x) => x.classList.contains("v"))`);
    ok(tones.join() === "true,false", "bản mới mang màu của giọng, bản gốc màu trung tính", tones);
    await t.size(768, 1024); await sleep(400);
    const card = await t.ev(`(() => { const b = (q) => document.querySelector(q).getBoundingClientRect().bottom;
      return [b(".sx-low"), b(".sx-low .sx-act")]; })()`);
    ok(card[0] - card[1] < 12, "máy tính bảng: tấm bàn nghe cao vừa nội dung", card);
    await t.size(1440, 900);
    await tts([TALK()]); await openMade("Ê, cậu");
    ok(await t.ev(`document.querySelectorAll(".sx-scr .who .sx-orb").length`) === LINES.length,
      "hội thoại: mỗi câu mang quả cầu của người nói");
    await lab.open("voices", "mine"); await t.until(`document.querySelectorAll(".sx-vi").length > 2`, 5000);
    const row = await t.ev(`(() => { const r = document.querySelectorAll(".sx-vi")[2].getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await t.hover(row[0], row[1]); await sleep(300);
    const seen = await t.ev(`[...document.querySelectorAll(".sx-vi .sx-hear i")].map((e) => +getComputedStyle(e).opacity)`);
    ok(seen[2] === 1 && !seen[3], "rê vào hàng: quả cầu của hàng đó hiện nút nghe", seen);
  });

  const more = (chapters) => item("b1", "book", "Chuyện con hẻm", 44, { seed: 3, meta: { status: "done", chapters } });
  const SCREENS = {
    trong: async () => {
      await tts([...READS(), ...state.items]);
      if (await text(".sx-paper")) await lab.press("Xóa hết"); // bản nháp của màn trước còn được giữ
    },
    viet: async () => { await tts([]); await lab.type(".sx-paper", STORY); },
    nghe: async () => { await tts(READS()); await openMade("bà Tư"); },
    loi: async () => { await SCREENS.viet(); over["POST tts"] = () => ({ http: 503, error: "ElevenLabs đang bận. "
      + "Chưa trừ credit, chữ và cài đặt vẫn còn." }); await lab.main(); await sleep(400); },
    het: async () => { state.plan = plan({ credits: { used: 131_000, limit: 131_000, resetAt: Date.now() + 864e6 } });
      await SCREENS.viet(); },
    "chua-noi": async () => { state.plan = { ...plan(), connected: false }; await tts([]); },
    "hoi-thoai": async () => { await tts([TALK()]); await openMade("Ê, cậu"); },
    podcast: () => lab.open("studio", "podcast"),
    sach: async () => { state.items = [more([{ name: "Chương 1: Sáng sớm", state: "converted" }])];
      await lab.open("studio", "book"); await hit(".sx-hr"); },
    "nhung-web": () => lab.open("native"),
    "da-tao": async () => { await tts([...READS(), ...state.items]); await lab.press("Đã tạo"); await sleep(400); },
    "vua-tha": async () => { await tts([]); await drop("phong-van.mp3", "audio/mpeg"); },
  };
  const VI = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
  await step("14. Bố cục: mọi màn ở ba bề rộng, sáng và tối, không tràn, không đè, không cắt chữ", async () => {
    const all = [];
    for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) {
      for (const k of Object.keys(SCREENS)) {
        lab.reset(); await t.size(w, h, w < 500);
        await SCREENS[k]();
        for (const e of await t.ev(LAYOUT)) all.push(`${k} ${w}: ${e}`);
        // Khung cuộn dọc mà lắc được sang ngang: có thứ rộng hơn cột.
        for (const e of await t.ev(`[...document.querySelectorAll(".sx, .sx *")].filter((x) =>
          /auto|scroll/.test(getComputedStyle(x).overflowY) && x.scrollWidth > x.clientWidth + 1)
          .map((x) => x.className + " " + (x.scrollWidth - x.clientWidth))`)) all.push(`${k} ${w}: lắc ngang ${e}`);
        if (process.env.SHOTS) for (const th of ["dark", "light"]) {
          await t.theme(th); await sleep(400); await t.shot(`${k}-${w}-${th}`);
        }
      }
    }
    ok(!all.length, `${Object.keys(SCREENS).length} màn`, all);
  });
  await step("15. Tiếng Anh: đủ chữ, bố cục vẫn đứng", async () => {
    const all = {}, left = `[...document.querySelectorAll(".sx, .sx *")].filter((e) => !e.closest("[data-notr]")
      && e.getClientRects().length).flatMap((e) => [...[...e.childNodes].filter((x) => x.nodeType === 3)
        .map((x) => x.data), ...["aria-label", "title", "placeholder"].map((a) => e.getAttribute(a) ?? "")])
      .filter((x) => ${VI}.test(x))`;
    const NAMES = /Thu Hà|Minh Quân|Mai Anh|Hoàng Nam|Út Miền Tây|Bác Sáu|Khớp môi|Nhận biết giọng AI/g;
    for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) {
      lab.reset(); await t.size(w, h, w < 500);
      await tts([...READS(), ...state.items], { lang: "en" });
      const seen = [...await t.ev(left), ...await t.ev(LAYOUT)];
      for (const [tool, sub] of [["studio", "podcast"], ["studio", "book"], ["native", ""], ["voices", "mine"],
        ["changes", ""]]) {
        await lab.open(tool, sub, { lang: "en" });
        seen.push(...await t.ev(left), ...await t.ev(LAYOUT));
      }
      const rest = [...new Set(seen)].filter((x) => !VI.test(x) || VI.test(x.replace(NAMES, "")));
      if (rest.length) all[w] = rest;
    }
    ok(!Object.keys(all).length, "không còn chữ Việt của giao diện, không vỡ hàng", all);
  });
  ok(!t.logs.filter((x) => !/khong-co\.wav|503|404/.test(x)).length, "không lỗi JavaScript",
    [...new Set(t.logs)].slice(0, 5));
} finally { await lab.close(); }
console.log(`\n${n - bad} đạt, ${bad} hỏng`);
process.exit(bad ? 1 : 0);
