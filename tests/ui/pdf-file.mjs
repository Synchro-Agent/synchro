// PDF tiếng Việt thật (Chrome in ra, hai trang) đi đúng đường người dùng trên npm run dev:mock:
// - gắn vào ô soạn tin: thẻ có ảnh trang đầu, không trắng;
// - thêm vào tệp của dự án: trình duyệt tự trích đủ chữ có dấu của cả hai trang, không nhờ máy chủ.
// Cả hai việc chạy thư viện đọc PDF trong trình duyệt, nâng bản thư viện mà lệch luồng nền là hỏng ngay ở đây.
// Chạy tay: node tests/ui/pdf-file.mjs   (BASE=… đổi máy, SHOTS=<thư mục> chụp ảnh, CDP_PORT đổi cổng Chrome)
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { login, openChrome, sleep } from "../lib/cdp.mjs";

const B = process.env.BASE ?? "http://localhost:3200";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 500));
};

const tag = Date.now().toString(36);
const dir = path.join(tmpdir(), "synchro-ui", `pdf-file-${tag}`);
mkdirSync(dir, { recursive: true });
const PAGE1 = "Hợp đồng thuê nhà ở Đà Lạt";
const PAGE2 = "Điều khoản cuối: đặt cọc hai tháng";
const HTML = `<meta charset="utf-8"><body style="font:28px Arial"><h1 style="background:#123;color:#fff">${PAGE1}</h1>
<p>Bên thuê trả tiền đúng ngày.</p><p style="break-before:page">${PAGE2}</p></body>`;

const { cookie } = await login(B);
const me = await (await fetch(`${B}/api/auth/me`, { headers: { cookie } })).json();
const port = Number(process.env.CDP_PORT ?? 9417);
const t = await openChrome({ base: B, port, name: "pdf-file", shots: process.env.SHOTS });
const { P, ev, until, size, shot } = t;
const tap = async (sel) => {
  const at = await ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect();
    return b ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
  if (!at) throw new Error(`không thấy ${sel}`);
  await t.click(at[0], at[1]);
};
const attach = async (sel, file) => {
  const inp = await P("Runtime.evaluate", { expression: `document.querySelector(${JSON.stringify(sel)})` });
  if (!inp.result.objectId) throw new Error(`không thấy ô chọn tệp ${sel}`);
  await P("DOM.setFileInputFiles", { files: [file], objectId: inp.result.objectId });
};

try {
  await size(1440, 900);
  await P("Page.navigate", { url: `data:text/html;charset=utf-8,${encodeURIComponent(HTML)}` });
  await sleep(500);
  const pdf = path.join(dir, "hop-dong.pdf");
  writeFileSync(pdf, Buffer.from((await P("Page.printToPDF", { printBackground: true })).data, "base64"));

  await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await P("Page.navigate", { url: `${B}/` });
  if (!(await until(`!!document.querySelector(".composer textarea")`, 60_000))) throw new Error("app không mở");
  await sleep(1000);

  console.log("1. Gắn vào ô soạn tin");
  await attach("input[type=file][multiple]", pdf);
  const IMG = `document.querySelector('.composer .attach .ft img[src^="data:image/jpeg"]')`;
  ok(await until(`!!${IMG}?.naturalWidth`, 30_000), "thẻ tệp có ảnh trang đầu",
    await ev(`document.querySelector(".composer .attach")?.innerText ?? ""`));
  const dark = await ev(`(() => { const i = ${IMG}; if (!i) return 0; const c = document.createElement("canvas");
    c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext("2d"); x.drawImage(i, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k] < 100) n++; return n / (d.length / 4); })()`);
  ok(dark > 0.01 && dark < 0.6, "ảnh có chữ và khối màu, không trắng, không đen", dark);
  ok(await until(`!document.querySelector(".composer .attach .ft-prog, .composer .attach .ft-bad")`, 30_000),
    "tải lên xong, không báo lỗi");
  await shot("1-o-soan");

  console.log("2. Thêm vào tệp của dự án");
  await P("Page.navigate", { url: `${B}/#v=projects` });
  await until(`!!document.querySelector(".pj-new")`, 30_000);
  await tap(".pj-new");
  await until(`!!document.querySelector("#sy-pj-name")`, 8000);
  await tap("#sy-pj-name");
  await t.type(`PDF ${tag}`);
  await tap(".sy-modal .sy-mf .btn.dark");
  await until(`!!document.querySelector(".pj-compose textarea") && !document.querySelector("#sy-pj-name")`, 10_000);
  const before = t.reqs.length;
  const tab = `[...document.querySelectorAll(".pj-in [role=tab]")].find((e) => /Tệp|Ngữ cảnh/.test(e.textContent))`;
  await until(`!!${tab}`, 8000);
  await ev(`${tab}?.click()`);
  // Ô soạn tin của dự án cũng có ô chọn tệp, nhưng kèm danh sách loại tệp (accept).
  const PICK = ".pj-in input[type=file]:not([accept])";
  await until(`!!document.querySelector("${PICK}")`, 8000);
  await attach(PICK, pdf);
  const CTX = `JSON.parse(localStorage.getItem(${JSON.stringify(`u:${me.user.id}:projects`)}) || "[]")
    .find((p) => p.name === ${JSON.stringify(`PDF ${tag}`)})?.ctx?.[0]?.text ?? ""`;
  await until(`(${CTX}).length > 0`, 30_000);
  const text = String(await ev(CTX)).normalize("NFC").replace(/\s+/g, " ");
  ok(text.includes(PAGE1) && text.includes(PAGE2), "chữ tiếng Việt có dấu của cả hai trang", text);
  const asked = t.reqs.slice(before).filter((u) => u.includes("/api/markitdown"));
  ok(!asked.length, "trình duyệt tự đọc, không phải nhờ máy chủ đọc thay", asked);
  ok(!t.logs.length, "không có lỗi JavaScript", t.logs);
  await shot("2-du-an");
} catch (e) {
  ok(false, "lỗi khi chạy", String(e.stack ?? e));
} finally {
  await t.close?.();
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
