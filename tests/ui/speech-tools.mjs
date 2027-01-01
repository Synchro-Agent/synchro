// Các công cụ Speech làm đúng cách của máy chủ: giá ghi trước khi chạy, tệp tới 100 MB gửi theo khúc và báo phần trăm,
// mỗi lúc một máy phát, video của Khớp môi xem được. Giao diện thật trong Chrome ẩn, máy chủ do phòng thử đóng vai.
// Chạy tay: CDP_PORT=9690 node tests/ui/speech-tools.mjs   ONLY=1,3: chỉ các bài đó   SHOTS=<thư mục>: giữ ảnh.
import { item, openLab, plan } from "../lib/speechlab.mjs";
import { sleep } from "../lib/wait.mjs";

let bad = 0, n = 0;
const ok = (c, name, detail) => {
  n++;
  if (!c) bad++;
  console.log(`${c ? "  ✓" : "  ✗"} ${name}`, c || detail === undefined ? "" : JSON.stringify(detail).slice(0, 600));
};
const lab = await openLab({ port: Number(process.env.CDP_PORT ?? 9690), name: "speech-tools",
  shots: process.env.SHOTS });
const { t, state, over } = lab, only = process.env.ONLY?.split(","), s = JSON.stringify;
const step = async (name, f) => {
  if (only && !only.includes(name.split(".")[0])) return;
  console.log(name);
  lab.reset();
  await t.size(1440, 900);
  try { await f(); } catch (e) { ok(false, `${name}: chạy hết bài`, String(e?.stack ?? e)); }
};
const text = (sel) => t.ev(`document.querySelector(${s(sel)})?.innerText.replace(/\\s+/g, " ").trim() ?? ""`);
const count = (sel) => t.ev(`document.querySelectorAll(${s(sel)}).length`);
const now = () => t.ev(`(() => { const p = __player.now(); return { src: p.src, playing: p.playing }; })()`);
const price = () => text(".sx-act .sx-price");
const MB = 1048576;
/** Tệp nặng size byte đã nằm trong công cụ. */
const heavy = async (size, name = "phong-van.wav") => {
  await t.ev(`__source.set(new File([new Uint8Array(${size})], ${s(name)}, { type: "audio/wav" }))`); await sleep(500);
};

try {
  await step("1. Giá ghi trước khi chạy: theo phút khi chưa biết độ dài, theo tệp khi đã chọn", async () => {
    state.plan = plan({ credits: { used: 128_000, limit: 131_000, resetAt: Date.now() + 864e5 } });
    for (const [tool, sub, sec, want] of [["stt", "file", 12, /^66 credit$/], ["isolate", "", 6, /^100 credit$/],
      ["changer", "", 6, /^100 credit$/]]) {
      await lab.open(tool, sub);
      const was = await price();
      ok(!/^\d+ credit$/.test(was), `${tool}, chưa có tệp: chưa ghi một số credit chắc chắn`, was);
      await lab.file("a.wav", sec);
      ok(want.test(await price()), `${tool}, ${sec} giây: ${want.source}`, await price());
    }
    await lab.open("dub"); await lab.file("dai.wav", 200);
    ok(await price() === "6.667 credit", "lồng tiếng 200 giây, có dấu: 6.667 credit", await price());
    await lab.open("isolate");
    await lab.file("dai.wav", 200);
    ok(/thiếu 333/.test(await text(".sx-note")) && await count(".sx-act .sx-btn.big:disabled") === 1,
      "vượt số còn lại: nói thiếu bao nhiêu trước khi bấm", await text(".sx-note"));
    await lab.open("sfx"); await lab.type(".sx-paper", "mưa");
    ok(/200 credit/.test(await price()), "tiếng động: 200 credit", await price());
    await lab.open("agent");
    ok(/800 credit/.test(await text(".sx-work")), "Trò chuyện: 800 credit mỗi phút", await price());
  });

  await step("2. Tệp lớn: gửi theo khúc, nút chính ghi phần trăm, dừng thì xóa phần đã gửi", async () => {
    let parts = 0, hold = null;
    const wire = () => {
      parts = 0;
      over["POST /api/files/upload"] = () => ({ id: "f".repeat(32), have: [] });
      over[`PUT /api/files/upload/${"f".repeat(32)}`] = async () => { parts++; if (parts > 2) await hold; return {}; };
    };
    let free; hold = new Promise((r) => { free = r; }); wire();
    await lab.open("isolate"); await heavy(30 * MB);
    await lab.main();
    ok(await t.until(`/Đang tải lên \\d+%/.test(document.querySelector(".sx-act").innerText)`, 6000),
      "đang gửi: nút chính ghi phần trăm", await text(".sx-act"));
    ok(/đừng đóng trang/.test(await text(".sx-deck")), "bàn nghe dặn đừng đóng trang", await text(".sx-deck"));
    ok(!lab.last("POST isolate"), "chưa gửi yêu cầu khi tệp chưa tới đủ");
    if (process.env.SHOTS) await t.shot("dang-tai-len");
    free();
    ok(await t.until(`document.querySelectorAll(".sx-deck .sx-wv[data-lane]").length > 1`, 8000), "gửi xong thì chạy tiếp",
      await text(".sx-deck"));
    const f = lab.last("POST isolate");
    ok(parts === 4 && !f.file && /"field":"file"/.test(f.__staged ?? ""), "bốn khúc, biểu mẫu chỉ mang mã tệp",
      [parts, f]);
    hold = new Promise(() => {}); wire();
    await lab.open("isolate"); await heavy(30 * MB); await lab.main();
    await t.until(`/Đang tải lên/.test(document.querySelector(".sx-act").innerText)`, 6000);
    await lab.press("Dừng"); await sleep(400);
    ok(lab.sent.some((x) => x.key.startsWith("DELETE files/upload/")) && !lab.last("POST isolate")
      && (await t.ev("__say.at(-1)")) === "Đã thôi tải tệp lên.", "Dừng: bỏ phần đã gửi, nói đúng",
      [lab.sent.map((x) => x.key), await t.ev("__say.at(-1)")]);
  });

  await step("3. Mức 100 MB cho tệp, 10 MB cho mẫu giọng", async () => {
    // Mọi công cụ nhận tệp: chữ trên trang phải đúng mức thật, không chỗ nào còn mức cũ.
    for (const [tool, sub] of [["studio", "book"], ["stt", "file"], ["isolate", ""], ["dub", ""], ["music", "stems"],
      ["music", "video"], ["changer", ""]]) {
      await lab.open(tool, sub);
      const says = (await text(".sx-work")).match(/\d+ MB/g) ?? [];
      ok(says.every((x) => x === "100 MB"), `${tool} ${sub}: mức ghi trên trang là 100 MB`, says);
      if (sub === "book") ok(says.length === 1, "Sách nói: có ghi mức", says);
    }
    const give = async (size) => {
      await t.ev(`(() => { const i = document.querySelector(".sx-work input[type=file]"), d = new DataTransfer();
        d.items.add(new File([new Uint8Array(${size})], "to.wav", { type: "audio/wav" }));
        i.files = d.files; i.dispatchEvent(new Event("change", { bubbles: true })); })()`);
      await sleep(600);
    };
    await give(101 * MB);
    ok(/lớn hơn 100 MB/.test(await t.ev("__say.at(-1) ?? ''")), "101 MB: không nhận", await t.ev("__say.at(-1)"));
    await give(99 * MB);
    ok(/to\.wav/.test(await text(".sx-work")), "99 MB: nhận", await text(".sx-work"));
    await lab.open("create", "ivc"); await give(11 * MB);
    ok(/10 MB/.test(await t.ev("__say.at(-1) ?? ''")), "mẫu giọng 11 MB: nói giới hạn 10 MB", await t.ev("__say.at(-1)"));
  });

  await step("4. Mỗi lúc một máy phát khi sang công cụ khác", async () => {
    const bars = async () => [await count(".sx-other"), await count(".sx-deck")];
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      await t.size(w, h, w < 500);
      await lab.open("changer"); await lab.file("goc.wav", 15);
      await t.ev("document.activeElement?.blur()"); await t.key(" ");
      await t.until("__player.now().playing", 5000);
      const src = (await now()).src;
      await lab.open("stt", "file", { keep: true });
      let b = await bars();
      ok(b.join() === "0,1", `${w}px: sang Chép lời cùng tệp: một bàn nghe`, b);
      ok((await now()).playing && (await now()).src === src, `${w}px: tiếng chạy tiếp, không ngắt`, await now());
      if (process.env.SHOTS) await t.shot(`mot-may-phat-${w}`);
      ok(await t.ev(`!!document.querySelector(".sx-deck .sx-play[aria-label='Tạm dừng']")`),
        `${w}px: nút của bàn nghe này dừng được tiếng đó`);
      await lab.open("sfx", "", { keep: true });
      b = await bars();
      ok(b[0] === 1 && !b[1], `${w}px: công cụ không có bàn nghe: một hàng để dừng`, b);
      await lab.open("isolate", "", { keep: true });
      ok((await bars()).join() === "0,1", `${w}px: trở lại công cụ có tệp: một bàn nghe`, await bars());
    }
    await t.size(1440, 900);
    state.items = [item("r9", "tts", "Bản đọc dài", 30, { meta: { text: "Bản đọc dài", voice: "bacsau" } })];
    await lab.open("tts", "single"); await lab.press("Đã tạo");
    await t.until(`document.querySelectorAll(".sx-hi").length > 0`, 5000);
    await t.ev(`document.querySelector(".sx-hi").click()`); await sleep(400);
    await t.ev(`document.querySelector(".sx-deck .sx-play").click()`); await t.until("__player.now().playing", 5000);
    await lab.file("goc.wav", 15);
    await lab.open("changer", "", { keep: true });
    ok((await bars()).join() === "0,1" && !(await now()).playing, "tiếng khác của công cụ trước: dừng, còn một bàn nghe",
      [await bars(), await now()]);
    // Tua trên sóng trước rồi mới bấm phát: sang công cụ khác vẫn phải có chỗ để dừng.
    await lab.open("changer"); await lab.file("goc.wav", 15);
    const wave = await t.ev(`(() => { const r = document.querySelector(".sx-deck .sx-wv").getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await t.click(...wave); await sleep(200); await t.ev("document.activeElement?.blur()"); await t.key(" ");
    await t.until("__player.now().playing", 5000);
    await lab.open("sfx", "", { keep: true });
    ok((await now()).playing && (await bars()).join() === "1,0", "tua rồi phát, sang công cụ khác: có hàng để dừng",
      [await bars(), await now()]);
    // Bản đầu còn đang tạo thì bàn nghe đã có nút phát của nó: hàng của công cụ trước không được đứng cạnh.
    over["POST podcast"] = () => { const it = item("p1", "podcast", "Podcast mới", 0, { ago: 0,
      top: { url: null, mime: null }, meta: { status: "converting", voice: "maianh" } });
      state.items = [it]; return { item: it }; };
    over["GET project"] = () => ({ item: state.items[0] });
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      await t.size(w, h, w < 500); state.items = [];
      await lab.open("changer"); await lab.file("goc.wav", 15);
      await t.ev("document.activeElement?.blur()"); await t.key(" "); await t.until("__player.now().playing", 5000);
      await lab.open("studio", "podcast", { keep: true }); await lab.type(".sx-paper", "Cà phê sáng ở Sài Gòn.");
      await lab.main();
      const made = await t.until(`document.querySelectorAll(".sx-deck").length === 1`, 5000);
      ok(made && (await bars()).join() === "0,1" && !(await now()).playing, `${w}px: podcast đang tạo: một bàn nghe`,
        [await bars(), await now()]);
    }
  });

  await step("5. Khớp môi: video xong hiện hình, mở đúng bản đã chọn trong Đã tạo", async () => {
    const lips = (id, title, ago) => item(id, "more", title, 6, { ago, top: { mime: "video/mp4" },
      meta: { tool: "lipsync", status: "done" } });
    state.items = [lips("v2", "Phim mới", 60_000), lips("v1", "Phim cũ", 900_000)];
    await lab.open("more", "lipsync");
    ok(await t.until(`document.querySelector("video.sx-vid")?.src.includes("/snd/v2.wav")`, 5000), "hiện hình của bản mới",
      await t.ev(`document.querySelector("video.sx-vid")?.src`));
    await lab.open("tts", "single", { keep: true }); await lab.press("Đã tạo");
    await t.until(`document.querySelectorAll(".sx-hi").length === 2`, 5000);
    await t.ev(`[...document.querySelectorAll(".sx-hi")].find((x) => x.innerText.includes("Phim cũ")).click()`);
    ok(await t.until(`document.querySelector("video.sx-vid")?.src.includes("/snd/v1.wav")`, 5000),
      "bấm bản cũ trong Đã tạo: mở đúng bản đó", await t.ev(`document.querySelector("video.sx-vid")?.src`));
    if (process.env.SHOTS) await t.shot("khop-moi");
  });

  await step("6. Ô nhập đủ rộng, chữ gợi ý hiện trọn, tiếng Anh dùng động từ", async () => {
    const short = `(() => { const g = document.createElement("canvas").getContext("2d");
      return [...document.querySelectorAll(".sx input[placeholder]")].filter((e) => e.clientWidth).flatMap((e) => {
        const c = getComputedStyle(e); g.font = c.font;
        const need = g.measureText(e.placeholder).width, has = e.clientWidth - parseFloat(c.paddingLeft)
          - parseFloat(c.paddingRight);
        return need > has + 1 || e.clientWidth < 80 ? [[e.placeholder, Math.round(need), Math.round(has)]] : []; }); })()`;
    for (const w of [1440, 1024, 780, 390]) {
      await t.size(w, 900, w < 500);
      const all = [];
      for (const [tool, sub] of [["voices", "mine"], ["voices", "library"], ["dict"], ["native"]]) {
        await lab.open(tool, sub);
        if (tool === "dict") {
          await t.ev(`[...document.querySelectorAll(".sx-work button")].find((b) => /Tên riêng/.test(b.innerText))?.click()`);
          await sleep(300);
        }
        const x = await t.ev(short);
        if (x.length) all.push([tool, sub, x]);
      }
      ok(!all.length, `${w}px: ô nhập`, all);
    }
    await t.size(1440, 900);
    for (const [tool, sub, verb] of [["changer", "", "Change voice"], ["stt", "file", "Transcribe"],
      ["dub", "", "Dub"], ["isolate", "", "Remove noise"]]) {
      await lab.open(tool, sub, { lang: "en" }); await lab.file(); await sleep(200);
      ok(await text(".sx-act .sx-btn.big") === verb, `tiếng Anh, ${tool}: “${verb}”`, await text(".sx-act .sx-btn.big"));
    }
  });
  ok(!t.logs.filter((x) => !/503|404/.test(x)).length, "không lỗi JavaScript", t.logs.slice(0, 5));
} finally { await lab.close(); }
console.log(`\nKết quả: ${n - bad} đạt, ${bad} lỗi`);
process.exit(bad ? 1 : 0);
