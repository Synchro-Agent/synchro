// Trên giao diện, bằng Chrome ẩn trên npm run dev:mock: thư mục kết nối bền theo đoạn chat (chỉ Synchro Desktop).
// 1. Trình duyệt thường: không có hàng thư mục, menu + không có mục thư mục, không có ô chọn thư mục nào.
// 2. Trong app (preload giả tests/lib/deskfake.mjs, máy Mac giả lập tools/mock-desktop.mjs đã ghép nối và cho phép từ
//    thiết bị khác): hàng "Máy này" + "Kết nối thư mục" dưới ô soạn tin; kết nối, gửi tin đầu (quyền theo sang đoạn
//    chat thật, máy chủ nhớ), tải lại trang vẫn còn chip và số tệp; thêm tệp → dòng "1 tệp mới", lượt kế tiếp model
//    nhận đúng tên tệp; thêm tệp rồi gửi ngay (không bấm Làm mới, không quay lại cửa sổ) → model vẫn nhận tên tệp;
//    xóa tệp → lượt sau model biết tệp đã xóa; ngắt kết nối → chip mất, máy chủ không còn bản quét; đoạn chat ẩn danh
//    → thư mục chỉ quét trên máy, trang không gửi gì lên máy chủ.
// 3. Ảnh: sáng / tối, VI / EN, menu của chip, cửa sổ hẹp nhất của app (760 px) ở cả hai nền; ảnh web không có gì về
//    thư mục.
// Ảnh: SHOTS (mặc định <tmp>/synchro-ui/folder-bar). Chạy: node tests/ui/folder-bar.mjs.
import { tmpdir } from "node:os";
import path from "node:path";
import { mockDesktop } from "../../tools/mock-desktop.mjs";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { deskFake } from "../lib/deskfake.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.BASE ?? process.env.SYNCHRO_URL ?? "http://localhost:3200";
const MOCK = process.env.MOCK_URL ?? "http://127.0.0.1:4010";
const SHOTS = process.env.SHOTS ?? path.join(tmpdir(), "synchro-ui", "folder-bar");
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
  return c;
};
// Lượt chat đi tới model do bộ định tuyến chọn (Gemini, GPT, Claude…), sau đó còn lời gọi đặt tên đoạn chat: tìm trong
// lịch sử của mọi hãng yêu cầu có chuỗi cần thấy, thay vì chỉ đọc "lần gọi gần nhất" của một hãng.
const sentToModel = async (...needles) => {
  const H = await fetch(`${MOCK}/_debug/hist`).then((r) => r.json()).catch(() => ({}));
  const bodies = Object.values(H).filter(Array.isArray).flat().map((b) => JSON.stringify(b));
  const hit = bodies.find((b) => needles.every((n) => b.includes(n)));
  return { ok: !!hit, sample: (hit ?? bodies.at(-1) ?? "").slice(0, 400) };
};
const FOLDER = { id: "g1", name: "Báo cáo quý 3", path: "/Users/demo/Tài liệu/Báo cáo quý 3", mode: "rw" };
const FILES = [{ p: "tóm tắt.md", s: 1200, m: 1 }, { p: "số liệu/bảng.csv", s: 5400, m: 1 }, { p: ".env", s: 30, m: 1 }];
// Dòng của khối <folder_changes> như nằm trong thân yêu cầu gửi hãng (tên tệp là chuỗi JSON, nên có dấu " bị thoát).
const line = (kind, ...names) => JSON.stringify(`${kind} (${names.length}): ${names.map((n) => JSON.stringify(n))
  .join(", ")}`).slice(1, -1);

const u = await tempUser(B, "folder-bar", { name: "Folder Bar", fullPerms: true, verified: true });
const mac = await mockDesktop({ base: B, browser: u.api, name: "MacBook Air", remote: true });
await mac.signin();
const paired = await mac.pair();
if (paired.s !== 200) throw new Error(`ghép nối máy giả lập: ${paired.s} ${JSON.stringify(paired.j)}`);
await mac.connect();
let t = null;
try {
  t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9391), name: "folder-bar", shots: SHOTS });
  await t.P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
  await t.size(1280, 860);
  const errors = [];
  t.on("Runtime.consoleAPICalled", (p) => {
    if (p.type !== "error") return;
    const text = p.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300);
    if (!/Failed to load resource|net::ERR_/.test(text)) errors.push(text);
  });
  const setLang = (l) => t.ev(`localStorage.setItem("p:uilang", JSON.stringify("${l}"))`);
  const api = (q) => t.ev(`fetch("/api/chats/folders${q}").then((r) => r.json())`);
  const send = async (text) => {
    await t.ev(`document.querySelector(".composer textarea").focus()`);
    await t.type(text);
    await t.key("Enter", "Enter", 13);
    await sleep(800);
    return t.until(`!document.querySelector(".stop-btn, [aria-label='Dừng'], [aria-label='Stop']")`, 180_000);
  };
  // Mở menu của chip và chờ các mục hiện hẳn (menu mờ dần vào: chụp sớm là ra khung trắng).
  const openChip = async () => {
    await t.ev(`document.querySelector(".fbar .fchip").click()`);
    const shown = await t.until(`(() => { const i = document.querySelector(".fbar .fb-menu .menu-item");
      return !!i && getComputedStyle(i).opacity === "1" && i.getBoundingClientRect().height > 0; })()`, 5000);
    await sleep(150);
    return shown;
  };
  // Bấm ra ngoài như người dùng: sự kiện từ một phần tử của trang (body), không phải từ chính document.
  const closeMenus = () => t.ev(`document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))`);
  const item = (label) => `[...document.querySelectorAll(".fbar .fb-menu .menu-item")]
    .find((b) => b.textContent.includes(${JSON.stringify(label)}))`;

  console.log("━━ Trình duyệt thường: không có gì về thư mục");
  await setLang("vi").catch(() => {});
  await t.P("Page.navigate", { url: `${B}/` });
  ok(await t.until(`!!document.querySelector(".composer textarea")`, 180_000), "trang chủ mở");
  await sleep(1500);
  ok(await t.ev(`!document.querySelector(".fbar")`), "không có hàng thư mục");
  await t.ev(`document.querySelector(".composer button[aria-label='Thêm'], .composer .plus-btn, .composer .plus")
    ?.click()`);
  await sleep(600);
  const plus = await t.ev(`[...document.querySelectorAll(".menu .menu-item")].map((x) => x.textContent.trim())`);
  ok(plus.length > 0 && !plus.some((x) => /thư mục|folder/i.test(x)), "menu + không có mục thư mục", plus);
  ok(await t.ev(`!document.querySelector("input[webkitdirectory], input[directory]")`),
    "không có ô chọn thư mục trong trang chat");
  await t.shot("web-plus-menu-vi-light");
  await closeMenus();

  console.log("━━ Trong Synchro Desktop: kết nối thư mục, gửi tin đầu, máy chủ nhớ");
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: deskFake({ device: mac.deviceId, turn: true }) });
  await t.P("Page.navigate", { url: "about:blank" });
  await t.P("Page.navigate", { url: `${B}/` });
  ok(await t.until(`!!document.querySelector(".fbar .fb-loc")`, 120_000), "có hàng thư mục: Máy này");
  ok(await t.ev(`document.querySelector(".fbar").innerText.includes("Kết nối thư mục")`), "có nút Kết nối thư mục");
  await t.shot("desk-empty-vi-light");
  await t.ev(`window.__deskPick = ${JSON.stringify(FOLDER)}; window.__deskFs.files.g1 = ${JSON.stringify(FILES)};`);
  await t.ev(`document.querySelector(".fbar .fb-add").click()`);
  ok(await t.until(`document.querySelector(".fbar .fchip")?.innerText.includes("Báo cáo quý 3")`, 10_000),
    "chip thư mục hiện ngay");
  ok(await send("Tóm tắt thư mục giúp mình"), "gửi tin đầu, câu trả lời xong");
  ok(await t.until(`location.hash.startsWith("#c=")`, 30_000), "đoạn chat có id");
  const conv = (await t.ev("location.hash")).replace("#c=", "");
  let srv = null;
  // Đoạn chat vừa tạo lên máy chủ sau ~1,5 giây; hàng thư mục kết nối lại sau lượt (hay thử lại sau vài giây).
  for (let i = 0; i < 120 && !(srv?.folders?.length); i++) {
    srv = await api(`?conv=${conv}`);
    await sleep(250);
  }
  ok(srv?.folders?.length === 1 && srv.folders[0].files === 2 && srv.folders[0].device === mac.deviceId,
    "máy chủ nhớ thư mục của đoạn chat (2 tệp, .env không lên máy chủ)", srv);
  const sys1 = await sentToModel("<desktop>", "Tóm tắt thư mục giúp mình");
  ok(sys1.ok, "lượt có công cụ của máy Mac", sys1.sample);

  console.log("━━ Tải lại trang: chip vẫn còn");
  await t.P("Page.reload");
  ok(await t.until(`document.querySelector(".fbar .fchip")?.innerText.includes("Báo cáo quý 3")`, 120_000),
    "tải lại vẫn còn chip");
  await openChip();
  ok(await t.until(`document.querySelector(".fbar .fb-menu .fb-meta")?.innerText.includes("2 tệp")`, 30_000),
    "menu mở ngay khi trang vừa tải vẫn mở, có số tệp và lúc quét",
    await t.ev(`document.querySelector(".fbar .fb-menu")?.innerText`));
  await t.shot("desk-chip-menu-vi-light");
  await closeMenus();

  console.log("━━ Thêm tệp: dòng \"1 tệp mới\", lượt kế tiếp model biết tên tệp");
  await t.ev(`window.__deskFs.files.g1.push({ p: "mới/doanh thu tháng 11.xlsx", s: 8800, m: 2 })`);
  await openChip();
  await t.ev(`${item("Làm mới")}.click()`);
  ok(await t.until(`document.querySelector(".fbar .fb-note")?.innerText.includes("1 tệp mới")`, 10_000),
    "dòng ghi chú 1 tệp mới", await t.ev(`document.querySelector(".fbar")?.innerText`));
  await t.shot("desk-new-file-vi-light");
  ok(await send("Có gì mới trong thư mục?"), "gửi lượt tiếp");
  const sys2 = await sentToModel("<folder_changes>", line("mới", "mới/doanh thu tháng 11.xlsx"));
  ok(sys2.ok, "model nhận tên tệp mới", sys2.sample);
  ok(await t.until(`!document.querySelector(".fbar .fb-note")`, 15_000), "dòng ghi chú tắt khi lượt trả lời xong");

  console.log("━━ Thêm tệp rồi gửi ngay: không bấm Làm mới, không quay lại cửa sổ, model vẫn biết");
  await t.ev(`window.__deskFs.files.g1.push({ p: "hợp đồng/bản ký.pdf", s: 70_000, m: 4 })`);
  const scans0 = await t.ev(`window.__deskCalls.filter((c) => c[0] === "scanFolders").length`);
  ok(await send("Tệp nào vừa được thêm?"), "gửi lượt tiếp");
  const sys2b = await sentToModel("<folder_changes>", line("mới", "hợp đồng/bản ký.pdf"), "Tệp nào vừa được thêm?");
  ok(sys2b.ok, "lượt tự quét lại trước khi gửi: model nhận tên tệp mới", sys2b.sample);
  ok(await t.ev(`window.__deskCalls.filter((c) => c[0] === "scanFolders").length`) > scans0, "máy được quét lại");

  console.log("━━ Xóa tệp: lượt sau model biết tệp đã xóa");
  await t.ev(`window.__deskFs.files.g1 = window.__deskFs.files.g1.filter((e) => e.p !== "số liệu/bảng.csv")`);
  ok(await send("Còn những tệp nào?"), "gửi lượt tiếp");
  const sys3 = await sentToModel("<folder_changes>", line("đã xóa", "số liệu/bảng.csv"));
  ok(sys3.ok, "model biết tệp đã xóa", sys3.sample);
  srv = await api(`?conv=${conv}`);
  ok(srv.folders[0].files === 3 && srv.folders[0].fresh.removed === 0, "máy chủ: 3 tệp, đã báo xong", srv);

  console.log("━━ Ảnh: sáng / tối, VI / EN, cửa sổ hẹp");
  for (const lang of ["vi", "en"]) {
    await setLang(lang);
    for (const theme of ["light", "dark"]) {
      await t.P("Page.reload");
      await t.until(`!!document.querySelector(".fbar .fchip")`, 120_000);
      await t.theme(theme);
      await sleep(600);
      await t.ev(`window.__deskFs.files.g1.push({ p: "ảnh/${lang}-${theme}.png", s: 10, m: 3 })`);
      await t.ev(`window.dispatchEvent(new Event("focus"))`);
      await openChip();
      // Ảnh chụp lúc lần quét lại xong (số tệp, giờ quét), không phải lúc còn "Đang quét…".
      await t.until(`document.querySelector(".fbar .fb-menu .fb-meta")?.innerText.includes("·")`, 30_000);
      await sleep(400);
      if (lang === "en") {
        const txt = await t.ev(`document.querySelector(".fbar").innerText`);
        ok(txt.includes("This Mac") && txt.includes("Refresh") && !txt.includes("Làm mới"), "giao diện tiếng Anh", txt);
      }
      await t.shot(`desk-menu-${lang}-${theme}`);
      await closeMenus();
    }
  }
  await setLang("vi");
  // Cửa sổ hẹp nhất của Synchro Desktop (desktop/src/main/windows.ts: minWidth 760).
  await t.size(760, 820, false);
  for (const theme of ["light", "dark"]) {
    await t.P("Page.reload");
    await t.until(`!!document.querySelector(".fbar .fchip")`, 120_000);
    await t.theme(theme);
    await sleep(800);
    ok(await t.ev(`document.documentElement.scrollWidth <= innerWidth + 1`), `cửa sổ 760 px (${theme}): không cuộn ngang`);
    ok(await t.ev(`(() => { const b = document.querySelector(".fbar").getBoundingClientRect();
      return b.left >= 0 && b.right <= innerWidth; })()`), `cửa sổ 760 px (${theme}): hàng thư mục nằm trọn`);
    ok(await openChip(), `cửa sổ 760 px (${theme}): menu hiện đủ mục`);
    ok(await t.ev(`(() => { const m = document.querySelector(".fbar .fb-menu").getBoundingClientRect();
      return m.left >= 0 && m.right <= innerWidth + 1 && m.top >= 0; })()`), `cửa sổ 760 px (${theme}): menu nằm trọn`);
    await t.shot(`desk-narrow-760-vi-${theme}`);
    await closeMenus();
  }
  await t.theme("light");
  await t.size(1280, 860);

  console.log("━━ Ngắt kết nối: chip mất, máy chủ không còn bản quét");
  await t.P("Page.reload");
  await t.until(`!!document.querySelector(".fbar .fchip")`, 120_000);
  await openChip();
  await t.ev(`${item("Ngắt kết nối")}.click()`);
  ok(await t.until(`!document.querySelector(".fbar .fchip")`, 10_000), "chip mất ngay");
  // Lệnh xóa đi sau khi lần đồng bộ đang chạy (trang vừa tải lại) xong, rồi mới gỡ quyền trên máy.
  ok(await t.until(`window.__deskCalls.some((c) => c[0] === "removeFolder")`, 15_000), "quyền trên máy được gỡ");
  srv = await api(`?conv=${conv}`);
  ok(srv.folders.length === 0, "máy chủ không còn thư mục của đoạn chat", srv);
  await sleep(3000);
  srv = await api(`?conv=${conv}`);
  ok(srv.folders.length === 0, "lần đồng bộ chạy dở không dựng lại thư mục vừa ngắt", srv);

  console.log("━━ Đoạn chat ẩn danh: thư mục chỉ ở trên máy, trang không gửi gì lên máy chủ");
  await t.P("Page.navigate", { url: `${B}/` });
  await t.until(`!!document.querySelector(".fbar .fb-loc") && !!document.querySelector(".ghost-btn")`, 120_000);
  // Ghi lại mọi lời gọi tới /api/chats/folders của trang (phương thức, đường dẫn) từ lúc này.
  await t.ev(`(() => { const f = window.fetch; window.__folderCalls = [];
    window.fetch = (u, o) => { const s = String(u?.url ?? u);
      if (s.includes("/api/chats/folders")) window.__folderCalls.push([(o?.method ?? "GET").toUpperCase(), s]);
      return f(u, o); }; })()`);
  await t.ev(`document.querySelector(".ghost-btn").click()`);
  ok(await t.until(`!!document.querySelector(".greeting svg")`, 5000), "bật ẩn danh");
  await t.ev(`window.__deskPick = ${JSON.stringify({ ...FOLDER, id: "g9", name: "Riêng tư" })};
    window.__deskFs.files.g9 = [{ p: "nhật ký.md", s: 10, m: 1 }];`);
  await t.ev(`document.querySelector(".fbar .fb-add").click()`);
  ok(await t.until(`document.querySelector(".fbar .fchip")?.innerText.includes("Riêng tư")`, 10_000), "chip hiện");
  ok(await send("Đọc nhật ký giúp mình"), "gửi tin trong đoạn chat ẩn danh");
  await sleep(4000);
  const fc = await t.ev("window.__folderCalls");
  ok(!fc.some((c) => c[0] !== "GET"), "không gửi bản quét hay kết nối nào lên máy chủ", fc);
  ok(await t.ev(`window.__deskCalls.some((c) => c[0] === "scanFolders" && /^\\d+$/.test(String(c[1]?.[0])))`),
    "vẫn quét thư mục trên máy cho đoạn chat ẩn danh");
  ok(!errors.length && !t.logs.length, "không có lỗi lúc chạy", [...errors, ...t.logs]);
} finally {
  t?.close();
  mac.close();
  await u.remove?.().catch((e) => console.warn("dọn người dùng tạm:", e));
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
