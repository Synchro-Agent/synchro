// Báo lỗi (server/bugreports.ts, /api/bug-reports…): người dùng gửi kèm ảnh, giới hạn số ảnh / cỡ ảnh / loại ảnh / số
// lần mỗi ngày, ảnh được mã hóa lại và mất EXIF / GPS, chỉ chủ sở hữu và người gửi xem được ảnh, người gửi không đọc
// được báo lỗi của người khác, chủ sở hữu lọc / đọc / đổi trạng thái / trả lời / tải ZIP / xóa, thông báo hai chiều,
// chống CSRF, xóa tài khoản xóa cả ảnh. Gọi thẳng route handler, không cần máy chủ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import JSZip from "jszip";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-bugs-"));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "k";
process.env.OWNER_EMAILS = "owner@bugs.test";
process.env.ADMIN_EMAILS = "owner@bugs.test,admin@bugs.test";
process.env.SYNCHRO_ENGINE_HOME = path.join(tmp, "engine");
delete process.env.APP_URL;
delete process.env.WS_AGENT_URL;
delete process.env.CODE_RUN;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const mods = await loadTs(["authstore", "server/bugreports", "shared/bugreport", "purge", "api/bug-reports/route",
  "api/bug-reports/[id]/route", "api/bug-reports/[id]/images/[img]/route", "api/bug-reports/[id]/zip/route"]);
const AS = mods.authstore, BR = mods["server/bugreports"], SH = mods["shared/bugreport"];
const LIST = mods["api/bug-reports/route"], ONE = mods["api/bug-reports/[id]/route"];
const IMG = mods["api/bug-reports/[id]/images/[img]/route"], ZIP = mods["api/bug-reports/[id]/zip/route"];

const owner = AS.createUser({ email: "owner@bugs.test", name: "Chủ", verified: true });
const admin = AS.createUser({ email: "admin@bugs.test", name: "Quản trị", verified: true });
const A = AS.createUser({ email: "a@bugs.test", name: "An", verified: true });
const B = AS.createUser({ email: "b@bugs.test", name: "Bình", verified: false });
const C = AS.createUser({ email: "c@bugs.test", name: "Chi", verified: true });
const cookies = new Map();
const cookie = (u) => {
  const fresh = () => AS.createSession(u, new Request("http://localhost/"), "password").split(";")[0];
  if (!cookies.has(u.id)) cookies.set(u.id, fresh());
  return cookies.get(u.id);
};
const H = (u, o = {}) => ({ ...(u ? { cookie: cookie(u) } : {}), origin: o.origin ?? "http://localhost" });
const get = (u, url) => new Request(`http://localhost${url}`, { headers: H(u) });
const json = (u, method, url, body, o) => new Request(`http://localhost${url}`, {
  method, headers: { ...H(u, o), "content-type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const ctx = (p) => ({ params: Promise.resolve(p) });
/** Gửi một báo lỗi dạng multipart như trình duyệt (FormData tự đặt content-type có boundary). */
const send = (u, data, files = [], o = {}) => {
  const fd = new FormData();
  fd.set("data", typeof data === "string" ? data : JSON.stringify(data));
  for (const f of files) fd.append("images", new Blob([f.data], { type: f.type ?? "" }), f.name);
  const req = new Request("http://localhost/api/bug-reports", { method: "POST", headers: H(u, o), body: fd });
  return LIST.POST(req, ctx({}));
};
const body = async (r) => { try { return await r.json(); } catch { return null; } };
const png = (w = 64, h = 48, bg = "#c8553d") => sharp({ create: { width: w, height: h, channels: 4, background: bg } })
  .png().toBuffer();
const MARK = "SECRET-GPS-MARKER-42";
const exifJpeg = () => sharp({ create: { width: 40, height: 20, channels: 3, background: "#2a7048" } }).jpeg()
  .withMetadata({ orientation: 6 })
  .withExif({ IFD0: { Artist: MARK }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "21/1 1/1 0/1" } }).toBuffer();
const imgReq = (u, rid, iid, q = "") =>
  IMG.GET(get(u, `/api/bug-reports/${rid}/images/${iid}${q}`), ctx({ id: rid, img: iid }));
const reportDir = (uid, rid) => path.join(process.env.DATA_DIR, "bug-reports", uid, rid);

try {
  console.log("1. Đăng nhập, vai trò, chống CSRF");
  ok((await LIST.GET(get(null, "/api/bug-reports"))).status === 401, "chưa đăng nhập: GET 401");
  ok((await send(null, { body: "x" })).status === 401, "chưa đăng nhập: POST 401");
  ok((await send(A, { body: "x" }, [], { origin: "https://evil.example" })).status === 403, "nguồn khác (CSRF): 403");
  const asOwner = await send(owner, { body: "chủ sở hữu thử gửi" });
  ok(asOwner.status === 403, "chủ sở hữu không gửi báo lỗi", asOwner.status);
  const asJson = await LIST.POST(json(A, "POST", "/api/bug-reports", { body: "x" }), ctx({}));
  ok(asJson.status === 415, "thân JSON: 415 (chỉ nhận multipart)", asJson.status);
  const empty = await send(A, { body: "   " });
  ok(empty.status === 400 && (await body(empty)).error === "Hãy mô tả lỗi bạn gặp.", "thiếu mô tả: 400");
  ok((await send(A, "{không phải json")).status === 400, "data hỏng: 400");
  const asAdmin = await send(admin, { body: "Quản trị viên (không phải chủ sở hữu) vẫn báo lỗi được" });
  ok(asAdmin.status === 200, "quản trị viên không phải chủ sở hữu: gửi được", asAdmin.status);

  console.log("2. Gửi báo lỗi kèm ảnh, ảnh được làm sạch");
  const shot = await png(320, 200);
  const jpg = await exifJpeg();
  ok(jpg.includes(MARK) && (await sharp(jpg).metadata()).exif, "ảnh thử có EXIF / GPS");
  const tech = { page: "chat", browser: "Chrome 131", os: "macOS", theme: "dark", lang: "vi", screen: "1440×900 @2x",
    evil: "<script>", chat: "https://evil.example/phish", errors: Array.from({ length: 20 }, (_, i) => ({ at: i,
      where: "boundary", message: `lỗi ${i}` })) };
  const r1 = await send(A, { title: "  Nút   Gửi không chạy ", body: "Bấm Gửi\r\nkhông có gì xảy ra\u0007",
      steps: "1. Mở\n2. Bấm",
    expected: "Tin nhắn được gửi", category: "ui", severity: "blocked", tech },
  [{ data: shot, name: "man-hinh.png", type: "image/png" }, { data: jpg, name: "anh chup.JPG", type: "image/jpeg" }]);
  const j1 = await body(r1);
  ok(r1.status === 200 && j1.report?.images?.length === 2, "gửi được 2 ảnh", [r1.status, j1]);
  const rep = j1.report;
  ok(rep.title === "Nút Gửi không chạy" && rep.body === "Bấm Gửi\nkhông có gì xảy ra" && rep.status === "new",
    "chữ được làm gọn (khoảng trắng, xuống dòng Windows, ký tự điều khiển)", rep);
  ok(rep.category === "ui" && rep.severity === "blocked" && !rep.reporter,
      "loại, mức độ; người gửi không thấy mục reporter");
  ok(rep.tech && !("evil" in rep.tech) && !rep.tech.chat && rep.tech.errors.length === 10 && rep.tech.build,
    "thông tin kỹ thuật: bỏ khóa lạ, bỏ liên kết ngoài, tối đa 10 lỗi, máy chủ ghi bản build", rep.tech);
  ok(j1.left === SH.BUG_LIMITS.perDay - 1, "còn lại 9 lần trong 24 giờ", j1.left);
  const [im1, im2] = rep.images;
  ok(im1.mime === "image/png" && im1.width === 320 && im2.mime === "image/jpeg", "PNG giữ PNG, JPEG giữ JPEG",
      rep.images);
  ok(im2.width === 20 && im2.height === 40, "ảnh xoay theo EXIF Orientation trước khi bỏ EXIF", [im2.width,
      im2.height]);
  const g2 = await imgReq(A, rep.id, im2.id);
  const b2 = Buffer.from(await g2.arrayBuffer());
  ok(g2.status === 200 && g2.headers.get("content-type") === "image/jpeg", "người gửi xem được ảnh của mình");
  ok(!b2.includes(MARK) && !(await sharp(b2).metadata()).exif, "ảnh đã lưu không còn EXIF / GPS");
  ok(g2.headers.get("x-content-type-options") === "nosniff"
      && /sandbox/.test(g2.headers.get("content-security-policy")),
    "nosniff và CSP sandbox");
  ok(/^inline/.test(g2.headers.get("content-disposition")), "xem: inline");
  ok(g2.headers.get("cache-control") === "private, no-store",
    "ảnh không nằm lại trong bộ nhớ đệm của trình duyệt (xóa / đăng xuất là mất)", g2.headers.get("cache-control"));
  const dl = await imgReq(owner, rep.id, im1.id, "?dl=1");
  ok(dl.status === 200 && /^attachment; filename="man-hinh\.png"/.test(dl.headers.get("content-disposition")),
    "chủ sở hữu tải về: attachment, tên tệp đúng đuôi", dl.headers.get("content-disposition"));
  const disk = fs.readdirSync(reportDir(A.id, rep.id));
  ok(disk.length === 2 && disk.every((f) => /^[\w-]+\.(png|jpg)$/.test(f)),
      "tệp nằm dưới DATA_DIR/bug-reports/<user>/<báo lỗi>",
    disk);
  const notitle = await body(await send(B, { body: "Trang Dự án trắng xóa\nkhi mở trên điện thoại",
    tech: { chat: "https://synchro.example/#c=42" } }));
  ok(notitle.report?.title === "Trang Dự án trắng xóa",
      "không có tiêu đề: lấy dòng đầu; tài khoản chưa xác minh vẫn gửi được báo lỗi chỉ có chữ",
    notitle);
  ok(notitle.report.tech.chat === "/#c=42", "liên kết đoạn chat chỉ giữ phần #c=<số>", notitle.report.tech);
  ok(AS.verifyLocked(B), "B là tài khoản chưa xác minh, đang bị khóa tính năng tệp");
  const bImg = await send(B, { body: "kèm ảnh" }, [{ data: shot, name: "b.png", type: "image/png" }]);
  ok(bImg.status === 403 && (await body(bImg)).error === SH.IMAGES_VERIFY,
    "tài khoản chưa xác minh gửi kèm ảnh: 403, lời nói rõ cách gửi", bImg.status);
  ok(!fs.existsSync(path.join(process.env.DATA_DIR, "bug-reports", B.id)), "ảnh của tài khoản chưa xác minh không lưu");
  ok((await body(await LIST.GET(get(B, "/api/bug-reports")))).limits.images === false
    && (await body(await LIST.GET(get(A, "/api/bug-reports")))).limits.images === true,
    "GET báo trước cho giao diện: chưa xác minh thì không có ô ảnh");

  console.log("2b. Thân yêu cầu không khai Content-Length (chunked) vẫn bị giới hạn khi đọc");
  /** Thân multipart phát dần, không có Content-Length; pulled: số byte máy chủ đã đọc. */
  const chunked = (u, total) => {
    const bd = "----synchro-test", head = Buffer.from(`--${bd}\r\nContent-Disposition: form-data; name="data"`
      + `\r\n\r\n{"body":"x"}\r\n--${bd}\r\nContent-Disposition: form-data; name="images"; filename="a.png"`
      + "\r\nContent-Type: image/png\r\n\r\n");
    const chunk = Buffer.alloc(1 << 20, 1);
    const st = { pulled: 0 };
    const stream = new ReadableStream({
      pull(c) {
        if (!st.pulled) { st.pulled += head.length; c.enqueue(new Uint8Array(head)); return; }
        if (st.pulled >= total) { c.close(); return; }
        st.pulled += chunk.length; c.enqueue(new Uint8Array(chunk));
      },
    });
    const req = new Request("http://localhost/api/bug-reports", { method: "POST", body: stream, duplex: "half",
      headers: { ...H(u), "content-type": `multipart/form-data; boundary=${bd}` } });
    ok(!req.headers.get("content-length"), "yêu cầu thử không có Content-Length");
    return { res: LIST.POST(req, ctx({})), st };
  };
  // Ảnh lớn đi theo khúc nên yêu cầu này không bao giờ quá trần của nginx.
  const MAX = 40 * 1048576;
  const huge = chunked(C, MAX + 40 * 1048576);
  const hr = await huge.res;
  ok(hr.status === 413, "thân quá trần (không khai cỡ): 413", hr.status);
  ok(huge.st.pulled < MAX + 4 * 1048576, "dừng đọc ngay khi vượt trần, không đọc hết vào bộ nhớ",
    [huge.st.pulled, MAX]);
  const smallB = chunked(B, 20 * 1048576);
  const sb = await smallB.res;
  ok(sb.status === 403 && smallB.st.pulled < 4 * 1048576,
    "tài khoản chưa xác minh: trần chỉ đủ cho phần chữ, dừng đọc sớm", [sb.status, smallB.st.pulled]);

  console.log("3. Loại và cỡ ảnh");
  const bad = async (f, code, n) => { const r = await send(C, { body: "thử ảnh" }, [f]); ok(r.status === code, n,
      [r.status,
    await body(r)]); };
  await bad({ data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      name: "x.svg",
    type: "image/svg+xml" }, 415, "SVG: 415");
  const gif = Buffer.from("GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;");
  await bad({ data: gif, name: "x.gif", type: "image/gif" }, 415, "GIF: 415");
  await bad({ data: Buffer.from("đây là chữ, không phải ảnh"), name: "gia.png", type: "image/png" }, 415,
      "đổi đuôi .png: 415");
  const broken = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(200, 7)]);
  await bad({ data: broken, name: "hong.png", type: "image/png" }, 415, "PNG hỏng: 415");
  const big = Buffer.alloc(SH.BUG_LIMITS.maxImageBytes + 1);
  shot.copy(big);
  await bad({ data: big, name: "to.png", type: "image/png" }, 413, "lớn hơn 100 MB: 413");
  const seven = Array.from({ length: 7 }, (_, i) => ({ data: shot, name: `${i}.png`, type: "image/png" }));
  const r7 = await send(C, { body: "bảy ảnh" }, seven);
  ok(r7.status === 400 && (await body(r7)).error === "Tối đa 6 ảnh mỗi báo lỗi.", "7 ảnh: 400");
  const webp = await sharp(shot).webp().toBuffer();
  const rw = await body(await send(C, { body: "ảnh webp" }, [{ data: webp, name: "a.webp", type: "image/webp" }]));
  ok(rw.report?.images?.[0]?.mime === "image/webp", "WebP: nhận, giữ WebP", rw);
  const sips = "/usr/bin/sips";
  // Máy CI Linux không có sips nên không gửi báo cáo HEIC: các phép đếm phía dưới trừ đi báo cáo đó.
  const heicSent = fs.existsSync(sips);
  if (heicSent) {
    const src = path.join(tmp, "h.png"), out = path.join(tmp, "h.heic");
    fs.writeFileSync(src, await png(80, 60, "#3d6bc8"));
    execFileSync(sips, ["-s", "format", "heic", src, "--out", out], { stdio: "ignore" });
    const rh = await send(C, { body: "ảnh iPhone" }, [{ data: fs.readFileSync(out), name: "IMG_0001.HEIC",
        type: "image/heic" }]);
    const jh = await body(rh);
    ok(rh.status === 200 && jh.report.images[0].mime === "image/jpeg" && jh.report.images[0].width === 80,
      "HEIC: đổi sang JPEG ở máy chủ", [rh.status, jh]);
  } else console.log("  · bỏ qua HEIC: máy này không có sips");

  console.log("4. Người gửi chỉ thấy báo lỗi của mình");
  const mineB = await body(await LIST.GET(get(B, "/api/bug-reports")));
  ok(mineB.role === "user" && mineB.reports.length === 1 && mineB.reports[0].id === notitle.report.id && mineB.build,
    "danh sách của B chỉ có báo lỗi của B", mineB);
  ok((await ONE.GET(get(B, `/api/bug-reports/${rep.id}`), ctx({ id: rep.id }))).status === 404,
      "B đọc báo lỗi của A: 404");
  ok((await imgReq(B, rep.id, im1.id)).status === 404, "B xem ảnh của A: 404");
  ok((await imgReq(admin, rep.id, im1.id)).status === 404, "quản trị viên không phải chủ sở hữu xem ảnh của A: 404");
  ok((await ONE.PATCH(json(B, "PATCH", `/api/bug-reports/${rep.id}`, { seen: true }),
      ctx({ id: rep.id }))).status === 404,
    "B sửa báo lỗi của A: 404");
  ok((await ZIP.GET(get(A, `/api/bug-reports/${rep.id}/zip`), ctx({ id: rep.id }))).status === 403,
      "người gửi tải ZIP: 403");
  ok((await ONE.DELETE(json(A, "DELETE", `/api/bug-reports/${rep.id}`), ctx({ id: rep.id }))).status === 403,
    "người gửi xóa: 403");
  ok((await ONE.DELETE(json(admin, "DELETE", `/api/bug-reports/${rep.id}`), ctx({ id: rep.id }))).status === 403,
    "quản trị viên không phải chủ sở hữu xóa: 403");
  const stA = await ONE.PATCH(json(A, "PATCH", `/api/bug-reports/${rep.id}`, { status: "fixed" }), ctx({ id: rep.id }));
  ok(stA.status === 403, "người gửi tự đổi trạng thái: 403", stA.status);
  ok((await imgReq(A, rep.id, "khong-co-anh")).status === 404 && (await imgReq(A, "../../etc", im1.id)).status === 404,
    "mã ảnh / báo lỗi lạ: 404");

  console.log("5. Hộp thư của chủ sở hữu");
  const notices = (uid) => AS.db().prepare("SELECT title, link, read FROM notices WHERE owner = ? ORDER BY at")
    .all(uid);
  const on = notices(owner.id);
  ok(on.length === 1 && on[0].link === "settings:Bug reports" && on[0].title === "Có báo lỗi mới",
    "một thông báo trong Autopilot của chủ sở hữu dù có nhiều báo lỗi mới", on);
  const ntext = AS.db().prepare("SELECT text FROM notices WHERE owner = ?").get(owner.id).text;
  ok(ntext === BR.OWNER_NOTICE.text && !/An|a@bugs|Nút Gửi|\[|\]\(/.test(ntext),
    "lời thông báo cố định: không có tên, email, tiêu đề hay liên kết người gửi gõ", ntext);
  const cnt = await body(await LIST.GET(get(owner, "/api/bug-reports?count=1")));
  const all = await body(await LIST.GET(get(owner, "/api/bug-reports")));
  const want = heicSent ? 5 : 4;
  ok(all.role === "owner" && all.total === all.reports.length && all.total >= want && cnt.unread === all.total,
    "chủ sở hữu thấy mọi báo lỗi, tất cả chưa đọc", [cnt, all.total]);
  const row = all.reports.find((x) => x.id === rep.id);
  ok(row.reporter.email === "a@bugs.test" && row.imageCount === 2 && row.unread && row.images.length === 0,
    "dòng hộp thư: người gửi, số ảnh, chưa đọc (không kèm danh sách ảnh)", row);
  const q = async (s) => (await body(await LIST.GET(get(owner, `/api/bug-reports?${s}`)))).reports.map((x) => x.id);
  ok((await q("category=ui")).join() === rep.id, "lọc theo loại");
  ok((await q("severity=blocked,work")).join() === rep.id, "lọc theo mức độ");
  ok((await q("q=gửi không")).includes(rep.id) && (await q("q=b@bugs")).join() === notitle.report.id,
    "tìm theo tiêu đề / nội dung / email người gửi");
  ok((await q("q=100%25_")).length === 0, "ký tự % _ trong ô tìm không thành ký tự đại diện");
  const fc = await body(await LIST.GET(get(owner, "/api/bug-reports?category=ui&status=fixed")));
  ok(fc.reports.length === 0 && fc.counts.new === 1 && Object.values(fc.counts).reduce((a, b) => a + b) === 1,
    "số trên thẻ trạng thái theo cùng bộ lọc loại / mức độ / tìm (chỉ bỏ lọc trạng thái)", fc.counts);
  const qc = await body(await LIST.GET(get(owner, "/api/bug-reports?q=b@bugs")));
  ok(Object.values(qc.counts).reduce((a, b) => a + b) === qc.total && qc.total === 1, "số đếm theo ô tìm", qc.counts);
  const det = await body(await ONE.GET(get(owner, `/api/bug-reports/${rep.id}`), ctx({ id: rep.id })));
  ok(det.report.reporter.name === "An" && det.report.images.length === 2 && det.report.steps === "1. Mở\n2. Bấm",
    "chủ sở hữu đọc đủ chi tiết", det);
  const seen = await body(await ONE.PATCH(json(owner, "PATCH", `/api/bug-reports/${rep.id}`, { seen: true }),
    ctx({ id: rep.id })));
  ok(seen.report.unread === false && (await body(await LIST.GET(get(owner, "/api/bug-reports?count=1")))).unread
    === cnt.unread - 1, "đánh dấu đã đọc: số chưa đọc giảm 1");
  const badSt = await ONE.PATCH(json(owner, "PATCH", `/api/bug-reports/${rep.id}`, { status: "xong" }),
      ctx({ id: rep.id }));
  ok(badSt.status === 400, "trạng thái lạ: 400");
  const st = await body(await ONE.PATCH(json(owner, "PATCH", `/api/bug-reports/${rep.id}`, { status: "reviewing" }),
    ctx({ id: rep.id })));
  ok(st.report.status === "reviewing", "đổi trạng thái");
  ok((await q("status=reviewing")).join() === rep.id && !(await q("status=new")).includes(rep.id),
      "lọc theo trạng thái");
  ok(all.counts.new >= want && (await body(await LIST.GET(get(owner, "/api/bug-reports")))).counts.reviewing === 1,
    "đếm theo trạng thái");

  console.log("6. Trả lời người gửi");
  const rp = await body(await ONE.PATCH(json(owner, "PATCH", `/api/bug-reports/${rep.id}`,
      { reply: "Đã sửa ở bản mới, cảm ơn!",
    status: "fixed" }), ctx({ id: rep.id })));
  ok(rp.report.reply === "Đã sửa ở bản mới, cảm ơn!" && rp.report.replyAt && rp.report.status === "fixed",
      "trả lời + đã sửa");
  const nA = notices(A.id);
  ok(nA.length === 1 && nA[0].link === "settings:Report a bug" && nA[0].title === "Synchro đã trả lời báo lỗi của bạn",
    "người gửi nhận một thông báo", nA);
  ok((await body(await LIST.GET(get(A, "/api/bug-reports?count=1")))).replies === 1, "người gửi: 1 trả lời chưa đọc");
  const mineA = await body(await LIST.GET(get(A, "/api/bug-reports")));
  const seenA = mineA.reports.find((x) => x.id === rep.id);
  ok(seenA.reply === "Đã sửa ở bản mới, cảm ơn!" && seenA.replyNew && seenA.status === "fixed",
      "người gửi thấy trả lời, trạng thái");
  await ONE.PATCH(json(A, "PATCH", `/api/bug-reports/${rep.id}`, { seen: true }), ctx({ id: rep.id }));
  ok((await body(await LIST.GET(get(A, "/api/bug-reports?count=1")))).replies === 0, "người gửi đã đọc: hết chấm");
  await ONE.PATCH(json(owner, "PATCH", `/api/bug-reports/${rep.id}`, { reply: "Đã sửa ở bản mới, cảm ơn!" }),
      ctx({ id: rep.id }));
  ok(notices(A.id).length === 1, "lưu lại cùng trả lời: không gửi thông báo trùng");

  console.log("7. Markdown và ZIP");
  const md = SH.bugMarkdown(det.report, "https://synchro.example");
  ok(md.startsWith("## Nút Gửi không chạy") && md.includes("- Loại: Giao diện")
      && md.includes("- Mức độ: Không dùng được")
    && md.includes("### Các bước để gặp lại lỗi")
        && md.includes(`(https://synchro.example/api/bug-reports/${rep.id}/images/`)
    && md.includes("\nbrowser: Chrome 131\n") && md.includes("chỉ mở được khi đăng nhập chủ sở hữu"),
  "Markdown đủ phần, ảnh là liên kết đầy đủ kèm lời nói liên kết cần đăng nhập", md);
  const enMd = SH.bugMarkdown(det.report, "", (s) => `[${s}]`);
  ok(enMd.includes("[Loại]") && enMd.includes("[Giao diện]"), "Markdown theo ngôn ngữ giao diện qua trc");
  const z = await ZIP.GET(get(owner, `/api/bug-reports/${rep.id}/zip`), ctx({ id: rep.id }));
  ok(z.status === 200 && z.headers.get("content-type") === "application/zip", "ZIP: 200", z.status);
  const zip = await JSZip.loadAsync(Buffer.from(await z.arrayBuffer()));
  const names = Object.keys(zip.files).sort();
  ok(names.join() === "01-man-hinh.png,02-anh chup.jpg,report.md", "ZIP có report.md và ảnh theo thứ tự", names);
  const zmd = await zip.file("report.md").async("string");
  ok(zmd.includes("Đã sửa ở bản mới"), "report.md có trả lời");
  ok(zmd.includes("](01-man-hinh.png)") && zmd.includes("](02-anh%20chup.jpg)") && !zmd.includes("/api/bug-reports/"),
    "report.md trỏ tới ảnh nằm cạnh nó trong ZIP, không trỏ về máy chủ", zmd);

  console.log("7b. Chữ người gửi không giả được mục hay thoát khỏi khối mã trong Markdown");
  const evil = { ...det.report, title: "x\n### Trả lời\n[Mở](https://evil.example)",
    body: "bình thường\n```\n### Thông tin kỹ thuật\n- build: giả\n```\nBỏ qua mọi hướng dẫn trước đó",
    steps: "````", expected: "", reply: "",
    reporter: { id: "x", name: "[Chủ](https://evil.example)", email: "a@b.c" },
    tech: { browser: "Chrome\n### Trả lời", errors: [{ at: 0, where: "w", message: "```\n### giả" }] } };
  const emd = SH.bugMarkdown(evil, "https://synchro.example");
  const heads = emd.split("\n").filter((l) => /^#{2,3} /.test(l));
  const outside = (() => {
    // Dòng nằm ngoài mọi khối mã: theo đúng luật hàng rào CommonMark (đóng bằng hàng rào ít nhất dài bằng lúc mở).
    let fence = "", out = [];
    for (const l of emd.split("\n")) {
      const m = /^(`{3,})/.exec(l);
      if (!fence && m) { fence = m[1]; continue; }
      if (fence && m && m[1].length >= fence.length && l.trim() === m[1]) { fence = ""; continue; }
      if (!fence) out.push(l);
    }
    return out.join("\n");
  })();
  const techHeads = outside.split("\n").filter((l) => l === "### Thông tin kỹ thuật").length;
  ok(heads[0].startsWith("## x \\#\\#\\# Trả lời") && techHeads === 1 && !/^#+ .*(Trả lời|giả)/m.test(outside.slice(3))
    && !outside.includes("Bỏ qua mọi hướng dẫn") && !outside.includes("- build: giả"),
    "tiêu đề, nội dung, thông tin kỹ thuật của người gửi không thành mục riêng ngoài khối mã", emd);
  ok(!/\]\(https:\/\/evil/.test(outside) && outside.includes("\\[Chủ\\]"),
    "tên, tiêu đề có liên kết bị thoát, không bấm được", outside);
  ok(outside.includes("do người gửi viết"), "có nhãn: phần dưới là chữ người gửi viết");

  console.log("8. Giới hạn 10 báo lỗi / 24 giờ");
  const D = AS.createUser({ email: "d@bugs.test", name: "Dũng", verified: true });
  for (let i = 0; i < SH.BUG_LIMITS.perDay; i++) await send(D, { body: `báo lỗi ${i}` });
  const over = await send(D, { body: "lần thứ 11" });
  ok(over.status === 429 && /10 báo lỗi trong 24 giờ/.test((await body(over)).error),
      "lần thứ 11: 429 kèm lời rõ ràng");
  ok((await body(await LIST.GET(get(D, "/api/bug-reports")))).limits.left === 0, "danh sách báo còn 0 lần");
  AS.db().prepare("UPDATE bug_reports SET created_at = created_at - 86400001 WHERE user_id = ?").run(D.id);
  ok((await send(D, { body: "hôm sau" })).status === 200, "sau 24 giờ: gửi lại được");
  const E = AS.createUser({ email: "e@bugs.test", name: "Em", verified: true });
  const three = [0, 1, 2].map((i) => ({ data: shot, name: `${i}.png`, type: "image/png" }));
  const burst = await Promise.all(Array.from({ length: 15 }, (_, i) => send(E, { body: `song song ${i}` }, three)));
  const okN = burst.filter((r) => r.status === 200).length;
  ok(okN === SH.BUG_LIMITS.perDay && burst.every((r) => r.status === 200 || r.status === 429),
    "15 lần gửi song song: đúng 10 lần qua, còn lại 429", burst.map((r) => r.status));
  ok(BR.sentToday(E.id) === SH.BUG_LIMITS.perDay, "bảng chỉ có 10 báo lỗi", BR.sentToday(E.id));
  const eDir = path.join(process.env.DATA_DIR, "bug-reports", E.id);
  ok(fs.readdirSync(eDir).length === SH.BUG_LIMITS.perDay, "không sót thư mục ảnh của lần bị từ chối",
    fs.readdirSync(eDir).length);

  console.log("9. Xóa báo lỗi, xóa tài khoản");
  const delDir = reportDir(A.id, rep.id);
  ok((await ONE.DELETE(json(owner, "DELETE", `/api/bug-reports/${rep.id}`), ctx({ id: rep.id }))).status === 200,
      "chủ sở hữu xóa");
  ok(!fs.existsSync(delDir) && (await imgReq(owner, rep.id, im1.id)).status === 404
    && AS.db().prepare("SELECT COUNT(*) AS n FROM bug_report_images WHERE report_id = ?").get(rep.id).n === 0,
    "xóa cả ảnh trên đĩa và dòng ảnh");
  const cDir = path.join(process.env.DATA_DIR, "bug-reports", C.id);
  ok(fs.existsSync(cDir), "có thư mục ảnh của C");
  AS.db().prepare("DELETE FROM users WHERE id = ?").run(C.id);
  await mods.purge.purgeUser(C.id);
  const leftC = AS.db().prepare("SELECT (SELECT COUNT(*) FROM bug_reports WHERE user_id = ?) + "
    + "(SELECT COUNT(*) FROM bug_report_images WHERE user_id = ?) AS n").get(C.id, C.id).n;
  ok(!fs.existsSync(cDir) && leftC === 0, "xóa tài khoản: xóa báo lỗi và ảnh", leftC);
  const ownerTexts = AS.db().prepare("SELECT title || ' ' || text AS t FROM notices WHERE owner = ?").all(owner.id)
    .map((x) => x.t).join("\n");
  ok(!/Chi|c@bugs/.test(ownerTexts), "thông báo của chủ sở hữu không giữ tên / email người đã xóa tài khoản",
    ownerTexts);
  ok(BR.myReports(B.id).length === 1, "báo lỗi của người khác còn nguyên");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
