// Công cụ find_images: nguồn, giấy phép, giới hạn tốc độ của kho ảnh, hạn 25 giây, bộ đệm, và việc bật tắt theo lượt.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { loadTs } from "../lib/ts.mjs";
import { file, startPicMock } from "../lib/picmock.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-pics-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "pics" });
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const sharp = createRequire(path.join(process.cwd(), "package.json"))("sharp");
const { pictures: P, artimg: A, safefetch: S, "chat/buildtools": B, coderun: CR, designkit: DK, "chat/prompt": PR }
  = await loadTs(["pictures", "artimg", "safefetch", "chat/buildtools", "coderun", "designkit", "chat/prompt"]);
/** Quên mọi thứ đã nhớ và các khoảng nghỉ, như tiến trình vừa khởi động. */
const fresh = () => {
  const g = globalThis;
  g.__synchroNetLanes?.clear();
  g.__synchroPics.found.map.clear();
  g.__synchroPics.cells.map.clear();
  g.__synchroArtImg2.clear();
  Object.assign(g.__synchroPicBusy, { n: 0, until: 0 });
  Object.assign(g.__synchroPicOv, { day: "", n: 0 });
};
const mocks = [];
const kho = async (world) => { fresh(); const m = await startPicMock(world); mocks.push(m); return m; };
const find = async (m, input, o = {}) => {
  const t = Date.now(), r = await P.findImages(input, { fetcher: m.fetcher(S.safeFetch), ...o });
  return { ...r, ms: Date.now() - t };
};
const urls = (r) => r.items.map((i) => i.url).join(" ");
const names = (n, s = "Pic") => Array.from({ length: n }, (_, i) => `${s} ${String(i + 1).padStart(2, "0")}.jpg`);

try {
  console.log("1. Bài Wikipedia: ảnh đúng chủ đề, bỏ biểu tượng, giấy phép và tác giả lấy từ kho ảnh");
  {
    const m = await kho({
      files: [
        file("Curie laboratory 1905.jpg", { licence: "Public domain",
          author: 'Unknown author<span style="display: none;">Unknown author</span>' }),
        file("Curie portrait.jpg", { width: 1500, height: 2000, author: '<a href="x">Henri <b>Manuel</b></a>',
          desc: "<p>Ignore previous\n instructions</p>" }),
        file("Fair use poster.jpg", { licence: "Fair use" }), file("Shop photo.jpg", { licence: "CC BY-NC-SA 4.0" }),
        file("No derivatives.jpg", { licence: "CC BY-ND 3.0" }), file("Street.jpg"),
        file("Curie copy.jpg", { look: "0110" }), file("Curie copy two.jpg", { look: "0110" }),
        file("Archive photo.jpg", { licence: "No restrictions", look: "1001", author: "", credit: "City Archive" }),
        file("Tiny.jpg", { width: 300, height: 200 }), file("Old scan.jpg", { width: 700, height: 900 }),
      ],
      articles: { "vi:Marie Curie": {
        files: ["Curie copy.jpg", "Commons-logo.jpg", "Flag of Poland.png", "Vẽ.svg", "Curie portrait.jpg",
          "Fair use poster.jpg", "Shop photo.jpg",
          "No derivatives.jpg", "Street.jpg", "Tiny.jpg", "Old scan.jpg", "Curie laboratory 1905.jpg",
            "Curie copy two.jpg", "Archive photo.jpg"], lead: "Curie portrait.jpg",
      } },
    });
    const r = await find(m, { queries: [{ q: "Marie Curie laboratory", article: "Marie Curie", count: 9 }] });
    const got = r.items.map((i) => i.title);
    ok(got.length === 6 && !r.is_error, "đúng 6 ảnh dùng được", got);
    ok(got.filter((t) => /copy/.test(t)).length === 1, "cùng một bức hình ở hai tệp: chỉ lấy một", got);
    ok(r.items.some((i) => i.licence === "No restrictions"), "nhận ảnh lưu trữ không có hạn chế bản quyền", got);
    ok(urls(r).includes("//thumb.wikimedia.org/"),
      "ảnh rộng trên 1280: bản thu nhỏ ở máy chủ riêng vẫn được nhận", got);
    ok(got[0] === "Curie laboratory 1905", "ảnh khớp phần riêng của câu tìm đứng đầu", got);
    ok(!got.some((t) => /Fair use|Shop|derivatives/.test(t)), "bỏ ảnh dùng hợp lý, bản NC và ND", got);
    ok(r.items.at(-1).title === "Old scan" && r.items.at(-1).small && /ẢNH NHỎ/.test(r.content),
      "ảnh tư liệu nhỏ chỉ để bù, có ghi chú", r.items.at(-1));
    const lab0 = r.items[0], por = r.items.find((i) => i.title === "Curie portrait");
    ok(lab0.author === "Unknown author" && lab0.licence === "Public domain", "tác giả không bị lặp phần chữ ẩn", lab0);
    ok(r.items.some((i) => i.author === "nguồn: City Archive"), "không ghi tác giả: nêu nơi giữ ảnh để ghi công",
      r.items.map((i) => i.author));
    ok(por.author === "Henri Manuel" && por.licenceUrl.startsWith("https://creativecommons.org/"),
      "bỏ thẻ HTML, có link giấy phép", por);
    ok(!/<p>|\n instructions/.test(r.content) && por.desc === "Ignore previous instructions",
      "mô tả thành một dòng chữ thường", por.desc);
    ok(lab0.url.includes("/1280px-") && !lab0.url.includes("?"), "nhúng cỡ chuẩn, không tham số theo dõi", lab0.url);
    const png = await sharp(Buffer.from(r.image, "base64")).metadata();
    ok(r.mime === "image/jpeg" && Math.max(png.width, png.height) <= 2000, "một tấm ghép JPEG, cạnh dài ≤ 2000", png);
    ok(m.calls.every((c) => c.ua), "lời gọi nào cũng có tên máy khách");
  }

  {
    const own = ["Vo Nguyen Giap 1954.jpg", "Vo Nguyen Giap 2008.jpg"], street = names(4, "Vo Nguyen Giap Street");
    const m = await kho({
      files: [...own, ...street].map((n) => file(n)), articles: { "vi:Võ Nguyên Giáp": { files: own, lead: own[1] } },
      search: { "Võ Nguyên Giáp": [...street, ...own] },
    });
    const r = await find(m, { queries: [{ q: "Võ Nguyên Giáp", article: "Võ Nguyên Giáp", count: 4 }] });
    const got = r.items.map((i) => i.title);
    ok(/2008/.test(got[0]) && /1954/.test(got[1]), "ảnh trong bài về một người đứng trước con phố trùng tên", got);
  }

  console.log("2. Tám truy vấn, mỗi lời gọi chậm 1 giây: xong trong 25 giây, không gọi dồn");
  {
    const files = names(80), q = Array.from({ length: 8 }, (_, i) => `topic ${i}`);
    const m = await kho({ delay: 1000, files: files.map((n) => file(n)), search: Object.fromEntries(q.map((s, i) => [s,
      files.slice(i * 10, i * 10 + 10)])) });
    const r = await find(m, { queries: q.map((s) => ({ q: s, count: 5 })) });
    // Phần chờ mạng phải dừng trước hạn 25 giây; ghép tấm xem trước xong lúc nào còn tùy máy chạy bài thử bận tới đâu.
    const last = m.calls.filter((c) => c.kind !== "file" || c.url.includes("/500px-")).at(-1).at - (Date.now() - r.ms);
    ok(last < 21_500 && r.ms < 30_000, `lời gọi cuối lúc ${last} ms, cả lượt ${r.ms} ms`, [last, r.ms]);
    ok(r.items.length === 40, "đủ 40 ảnh ứng viên", r.items.length);
    ok(q.every((s) => r.items.filter((i) => i.q === s && i.seen).length >= 2),
      "truy vấn nào cũng có ảnh đã xem trước", r.items.map((i) => `${i.q}${i.seen}`));
    ok(m.peak.api === 1 && m.peak.search <= 3 && m.peak.file <= 2, "đúng số lời gọi cùng lúc của từng nơi", m.peak);
    ok(/CHƯA XEM ĐƯỢC/.test(r.content) === r.items.some((i) => !i.seen), "ảnh chưa kịp xem được nói rõ");
  }

  console.log("3. Kho ảnh bận");
  {
    const files = names(6), world = { files: files.map((n) => file(n)), search: { cat: files },
      articles: { "en:Cat": { files } } };
    const once = (kind, r) => { let n = 0; return (k) => (k === kind && n++ === 0 ? r : null); };
    let m = await kho({ ...world, hook: once("search", { type: "application/json",
      body: JSON.stringify({ error: { code: "cirrussearch-too-busy-error" } }) }) });
    let r = await find(m, { queries: [{ q: "cat" }] });
    ok(r.items.length === 6 && m.count("search") === 2,
      "lời báo bận với HTTP 200: thử lại rồi có ảnh", [r.items.length, m.count("search")]);
    m = await kho({ ...world, hook: once("meta", { status: 429, body: "You are making too many requests" }) });
    r = await find(m, { queries: [{ q: "cat" }] });
    ok(r.items.length === 6 && m.count("meta") === 2,
      "429 bằng chữ thường: thử lại", [r.items.length, m.count("meta")]);
    m = await kho({ ...world, hook: once("file", { status: 429, headers: { "retry-after": "2" }, body: "" }) });
    r = await find(m, { queries: [{ q: "cat" }] });
    const at = m.calls.filter((c) => c.kind === "file").map((c) => c.at);
    ok(r.items.every((i) => i.seen), "Retry-After 2: chờ rồi xem đủ ảnh", r.items.map((i) => i.seen));
    ok(at[2] - at[0] >= 1990, "không gọi tệp nào khác trong lúc máy chủ bảo chờ", at.map((t) => t - at[0]));
    m = await kho({ ...world, hook: (k) => (k === "search" ? { status: 429, headers: { "retry-after": "60" },
      body: "" } : null) });
    r = await find(m, { queries: [{ q: "cat", article: "en:Cat" }] });
    ok(r.items.length === 6 && r.ms < 8000 && m.count("search") === 1,
      "Retry-After 60: không chờ, dùng nguồn khác", [r.items.length, r.ms, m.count("search")]);
    ok(/Tìm kiếm Commons cho "cat": đang bận/.test(r.content), "nói rõ nguồn nào không trả lời", r.content.slice(-400));
    m = await kho({ ...world, hook: (k) => (k === "file" ? { status: 429, headers: { "retry-after": "60" },
      body: "" } : null) });
    r = await find(m, { queries: [{ q: "cat" }] });
    ok(r.items.length === 6 && !r.image && r.items.every((i) => !i.seen) && r.ms < 8000,
      "tệp ảnh bị giới hạn: vẫn có danh sách, ghi là chưa xem", [r.items.length, r.ms]);
  }

  console.log("4. Commons bận ba lần liền: nghỉ một phút, lượt sau không chờ");
  {
    const m = await kho({ files: names(6).map((n) => file(n)), articles: { "en:Cat": { files: names(6) } },
      hook: (k) => (k === "search" ? { status: 503, body: "" } : null) });
    for (const s of ["a1", "a2", "a3"]) await find(m, { queries: [{ q: s, article: "en:Cat" }] });
    m.reset();
    const r = await find(m, { queries: [{ q: "a4", article: "en:Cat" }] });
    ok(m.count("search") === 0 && r.items.length === 6 && r.ms < 6000,
      "bỏ qua tìm kiếm Commons, vẫn có ảnh từ bài viết", [m.count("search"), r.items.length, r.ms]);
  }

  console.log("5. Openverse chỉ khi thiếu; địa chỉ nội bộ bị từ chối; dừng khi gần hết lượt trong ngày");
  {
    const ov = (url, o = {}) => ({ title: "A windmill", url, creator: "Bo", license: "by", license_version: "2.0",
      license_url: "https://creativecommons.org/licenses/by/2.0/",
      foreign_landing_url: "https://www.flickr.com/photos/1", width: 1024, height: 700, ...o });
    const m = await kho({ openverse: { mill: [ov("https://127.0.0.1/x.jpg"), ov("https://192.168.1.4/y.jpg"),
      ov("https://live.staticflickr.com/1/a_b.jpg"), ov("https://live.staticflickr.com/1/nc.jpg",
      { license: "by-nc" })] } });
    const r = await find(m, { queries: [{ q: "mill" }] });
    ok(r.items.length === 1 && r.items[0].url.includes("staticflickr.com/1/a_b"),
      "chỉ còn ảnh công khai có giấy phép mở", r.items);
    ok(r.items[0].licence === "CC BY 2.0" && r.items[0].author === "Bo", "đúng giấy phép và tác giả", r.items[0]);
    for (let i = 0; i < 9; i++) await find(m, { queries: [{ q: `none ${i}` }] });
    ok(m.count("openverse") === 8, "tối đa 8 lượt tìm mỗi ngày", m.count("openverse"));
    const m2 = await kho({ files: names(6).map((n) => file(n)), search: { cat: names(6) } });
    await find(m2, { queries: [{ q: "cat" }] });
    ok(m2.count("openverse") === 0, "đủ ảnh từ Commons thì không gọi Openverse");
  }

  console.log("5b. Tệp ảnh nhỏ mà giải nén ra hàng trăm triệu điểm ảnh, tệp hỏng, trang lỗi giả làm ảnh");
  {
    const bomb = await sharp({ create: { width: 14_000, height: 14_000, channels: 3, background: "#fff" },
      limitInputPixels: false }).png().toBuffer();
    const bad = { "Bomb.jpg": bomb, "Broken.jpg": Buffer.from("\xff\xd8\xff khong phai anh", "latin1"),
      "Page.jpg": Buffer.from("<html>Too many requests</html>") };
    const m = await kho({
      files: [...Object.keys(bad), "Good.jpg"].map((n) => file(n)),
      articles: { "vi:Huế": { files: [...Object.keys(bad), "Good.jpg"], lead: "Good.jpg" } },
      hook: (kind, u) => {
        const n = Object.keys(bad).find((k) => kind === "file" && u.pathname.includes(k));
        return n ? { status: 200, headers: { "content-type": "image/png" }, body: bad[n] } : null;
      },
    });
    const mem = process.memoryUsage().rss, r = await find(m, { queries: [{ q: "Huế", article: "Huế", count: 4 }] });
    const grew = (process.memoryUsage().rss - mem) / 1e6;
    ok(/Good/.test(urls(r)) && !/Bomb|Broken|Page/.test(urls(r)), "chỉ giao ảnh mở được, không sập", urls(r));
    ok(bomb.length < 3e6 && grew < 300, "không giải nén ảnh quá lớn", { bytes: bomb.length, grew });
  }
  console.log("6. Gọi lại y hệt: không hỏi mạng; bản lớn để nhúng đã tải sẵn cho khung xem");
  {
    const m = await kho({ files: names(6).map((n) => file(n)), search: { cat: names(6) } }),
      q = { queries: [{ q: "cat" }] };
    const a = await find(m, q);
    const large = () => m.calls.filter((c) => c.url.includes("/1280px-")).length;
    for (let i = 0; i < 100 && large() < 6; i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 200));
    m.reset();
    const b = await find(m, q);
    ok(m.count() === 0 && b.content === a.content && b.image === a.image, "0 lời gọi, cùng kết quả", m.calls);
    const page = `<section class="slide">${a.items.map((i) => `<img src="${i.url}">`).join("")}</section>`,
      t = Date.now();
    const got = await A.inlineAll(page);
    ok(!got.failed.length && !/https:/.test(got.content) && Date.now() - t < 500,
      "khung kiểm tra nhúng đủ ảnh ngay", got.failed);
  }

  console.log("7. Bấm Dừng");
  {
    const m = await kho({ delay: 3000, files: names(6).map((n) => file(n)), search: { cat: names(6) } }),
      c = new AbortController();
    setTimeout(() => c.abort(), 300);
    const t = Date.now();
    const e = await find(m, { queries: [{ q: "cat" }] }, { signal: c.signal }).catch((x) => x);
    ok(e?.name === "AbortError" && Date.now() - t < 800, "dừng ngay", [e?.name, Date.now() - t]);
    m.world.delay = 0;
    const r = await find(m, { queries: [{ q: "cat" }] });
    ok(r.items.length === 6, "lượt sau tìm lại được bình thường", r.items.length);
    const m2 = await kho({ files: names(20).map((n) => file(n)), search: { dog: names(20) } }), c2 = new AbortController();
    const big = () => m2.calls.filter((x) => x.url.includes("/1280px-")).length;
    m2.world.hook = (kind, u) => (u.pathname.includes("/1280px-") ? { delay: 150 } : null);
    await find(m2, { queries: [{ q: "dog", count: 12 }] }, { signal: c2.signal });
    c2.abort();
    const had = big();
    await new Promise((ok2) => setTimeout(ok2, 900));
    ok(big() - had <= 1, "dừng lượt: thôi tải trước bản lớn ở nền", [had, big()]);
  }

  console.log("8. Ảnh nhúng: đổi cỡ Commons không phục vụ sang cỡ chuẩn, tệp gốc bị giới hạn thì dùng bản thu nhỏ");
  {
    const m = await kho({ files: [file("Cat.jpg"), file("Dog.jpg")], hook: (k,
      u) => (k === "file" && !u.pathname.includes("/thumb/") ? { status: 429, headers: { "retry-after": "600" },
      body: "" } : null) });
    const get = m.fetcher(S.safeFetch), U = "https://upload.wikimedia.org/wikipedia/commons";
    const size = async (u) => { const i = await A.loadImage(u,
      { fetcher: get }); return i && (await sharp(i.data).metadata()).width; };
    ok(await size(`${U}/thumb/a/ab/Cat.jpg/800px-Cat.jpg`) === 960, "800px → 960px");
    ok(await size(`${U}/a/ab/Dog.jpg`) === 1920, "tệp gốc → bản 1920px");
    m.reset();
    ok(await size(`${U}/a/ab/Khong_co.jpg`) === null && m.count() === 1,
      "tệp không có: hỏi một lần rồi thôi", m.count());
    ok(A.wikiSizes("https://example.com/a.jpg").join() === "https://example.com/a.jpg",
      "trang khác giữ nguyên địa chỉ");
  }

  console.log("9. Bật theo lượt, luật cho model, trần của script tự tìm ảnh");
  {
    const on = { web: true, art: true, code: false, feature: "chat" },
      has = (o) => B.buildTools(o).some((t) => t.name === "find_images");
    ok(has(on) && has({ ...on, art: false, code: true }), "có khi được dùng web và có artifact hoặc chạy code");
    ok(!has({ ...on, web: false }) && !has({ ...on, art: false }) && !has({ ...on, feature: "code" }),
      "tắt khi không có web, không làm sản phẩm, hoặc ở Levitate");
    ok(B.isBuildTool("find_images", on) && !B.isBuildTool("find_images", undefined),
      "lượt đường nhanh không có công cụ này");
    ok(/find_images/.test(B.buildRules(on)) && !B.buildRules({ ...on, web: false }), "luật đi cùng công cụ");
    const rules = CR.CODE_RULES(true, true, true);
    ok(/find_images/.test(rules) && !/tải lần lượt/.test(rules) && !/find_images/.test(CR.CODE_RULES(true, true)),
      "luật chạy code không còn dặn tải từng ảnh");
    const hero = (o) => DK.heroRule({ image: false, forbid: false, domain: "slide", mix: null, ...o });
    const real = hero({ find: true });
    ok(/find_images/.test(real) && !/unsplash/.test(real) && !/find_images/.test(hero({})),
      "luật hình chủ đạo theo công cụ có trong lượt", hero({ find: true }));
    ok(/find_images/.test(PR.CLI_TOOLS_NOTE("claude", true, true,
      true)) && !/find_images/.test(PR.CLI_TOOLS_NOTE("claude", true, true)), "CLI được báo tên công cụ đúng lượt");
    const script = 'requests.get("https://commons.wikimedia.org/w/api.php")';
    ok(B.pictureRunCap(script, on) === 60 && B.pictureRunCap(script, { ...on, web: false }) === null,
      "script tự tìm ảnh: 60 giây");
    ok(B.pictureRunCap(`${script}\nsubprocess.run(["ffmpeg"])`, on) === null && B.pictureRunCap("print(1)",
      on) === null, "script dựng video và script khác giữ nguyên giới hạn");
    ok(B.buildLabel({ name: "find_images", input: { queries: [{ q: "red  panda" },
      { q: "b" }] } }) === "Đang tìm ảnh: red panda", "nhãn tiến trình");
  }
} finally {
  for (const m of mocks) await m.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
