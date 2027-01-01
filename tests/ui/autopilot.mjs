// Autopilot trên npm run dev:mock (Chrome ẩn; BASE=… đổi máy, SHOTS=<thư mục> chụp ảnh), máy tính 1440 px và điện thoại
// 375 px, sáng và tối:
// - Địa chỉ cũ #v=inbox mở trang Autopilot và đổi sang #v=autopilot; đầu trang có hai góc nhìn và thanh công cụ.
// - Việc mới, tự điền từng mục: lịch cron có ô biểu thức và lời giải thích, múi giờ mặc định Việt Nam, công tắc gửi
//   email; tờ việc nằm trọn trong màn hình, không cuộn ngang. Cron chạy mỗi phút bị từ chối kèm lý do.
// - Lưu cron hợp lệ: bảng "Mọi việc" ghi lịch và lần tới theo múi giờ của việc dù máy ở New York; tắt rồi bật được.
// - Đổi việc sang một lần: hiện ô ngày và giờ. Sửa yêu cầu rồi lưu (lịch giữ nguyên) thì lưu được. Bộ lên kế hoạch nhận
//   đúng múi giờ tờ việc sẽ lưu, không phải múi giờ của trình duyệt.
// - Việc chạy xong trên máy chủ khi người dùng đang ở chỗ khác: dòng thông báo "Autopilot đã xong" có nút "Mở đoạn
//   chat", bấm vào mở đúng đoạn chat kết quả và hỏi tiếp được (model giả lập trả lời); trên điện thoại tối, dòng thông
//   báo nằm trọn trong màn hình.
// Ảnh chỉ chụp khi mọi hiệu ứng đã chạy xong. Việc của bài này bị xóa khi xong.
import os from "node:os";
import path from "node:path";
import { login, openChrome, sleep } from "../lib/cdp.mjs";

const B = process.env.BASE ?? "http://localhost:3200";
const SHOTS = process.env.SHOTS ?? path.join(os.tmpdir(), "synchro-ui", "autopilot");
const TITLE = "Bản tin đầu tháng (thử Autopilot)";
const RUN_TITLE = "Câu chào (thử kết quả Autopilot)";
const HCM = "Asia/Ho_Chi_Minh";
// Ngày chạy luôn cách hôm nay hơn một tuần: trang ghi lần tới bằng ngày tháng, không thành "09:00" hay "ngày mai" khi
// bài này chạy đúng ngày hẹn. Không quá 28 để tháng nào cũng có.
const vnDay = (t) => Number(new Date(t).toLocaleString("en-US", { timeZone: HCM, day: "numeric" }));
const DUE = Math.min(28, vnDay(Date.now() + 10 * 86_400_000)), CRON = `0 9 ${DUE} * *`;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const { cookie } = await login(B);
const api = async (p, body, method = body ? "POST" : "GET") => {
  const headers = { "content-type": "application/json", origin: B, cookie };
  const r = await fetch(B + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return r.json().catch(() => ({}));
};
const clear = async () => {
  for (const x of (await api("/api/tasks")).tasks ?? []) {
    if (x.title === TITLE || x.title === RUN_TITLE) await api(`/api/tasks/${x.id}`, undefined, "DELETE");
  }
};
await clear();

const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9421), name: "autopilot", shots: SHOTS });
const { P, ev, until, size } = t;
// Hộp hiện dần trong .3s, thẻ việc mờ dần khi tạm dừng: chụp lúc đó thì nửa trong suốt, ảnh không chứng minh được gì.
// Chờ mọi hiệu ứng hữu hạn chạy xong (vòng quay đang tải chạy mãi nên bỏ qua) rồi mới chụp.
const settle = async () => {
  const done = `document.getAnimations().every((a) => a.playState !== "running"
    || a.effect?.getComputedTiming().iterations === Infinity)`;
  const ok = await until(done, 5000);
  await sleep(60);
  return ok;
};
const shot = async (name) => { await settle(); await t.shot(name); };
const click = async (expr, what) => {
  const js = `(() => { const el = ${expr}; if (!el) return null; el.scrollIntoView({ block: "nearest" });`
    + " const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()";
  const r = await ev(js);
  if (!r) throw new Error("không thấy: " + what);
  await t.click(r[0], r[1]);
};
const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})]`
  + `.find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}) && e.getBoundingClientRect().width > 0)`;
// Tài khoản chưa có việc nào thì tờ việc mới đứng giữa trang, có rồi thì ở khung đọc.
const READ = `document.querySelector(".au-read,.auj-plan")`;
const inRead = (sel, text) => `[...(${READ}?.querySelectorAll(${JSON.stringify(sel)}) ?? [])]`
  + `.find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}))`;
// Gõ vào ô (React): đặt giá trị qua setter gốc rồi phát sự kiện input.
const fill = (sel, value) => ev(`(() => { const i = ${sel};
  const proto = i.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(i, ${JSON.stringify(value)});
  i.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
// Tờ việc nằm trọn trong màn hình, trang không cuộn ngang, không ô nào tràn khỏi tờ.
const GEOM = `(() => { const m = ${READ}; if (!m) return null; const q = m.getBoundingClientRect();
  const wide = [...m.querySelectorAll(".auj-row, .field, .dd, .auj-chs button")]
    .filter((e) => e.getBoundingClientRect().right > q.right + 1).length;
  return { l: Math.round(q.left), r: Math.round(q.right), w: innerWidth,
    page: document.documentElement.scrollWidth <= innerWidth + 1, wide }; })()`;
const fits = (g) => g && g.l >= 0 && g.r <= g.w && g.page && g.wide === 0;
const toast = `document.querySelector(".toast")?.textContent ?? ""`;
const job = byText(".au-jr", TITLE), jobText = `(${job})?.innerText.replace(/\\s+/g, " ") ?? ""`;
const tab = (i) => click(`document.querySelectorAll(".au-top [role=tab]")[${i}]`, "góc nhìn " + i);
const part = async (i) => { await click(`${READ}.querySelectorAll(".auj-row>button")[${i}]`, "mục " + i); await sleep(250); };
const kind = async (name) => {
  await click(`[...${READ}.querySelectorAll(".auj-chs button")].find((b) => b.textContent.trim() === "${name}")`, name);
  await sleep(250);
};
const mail = `${READ}.querySelector('[role=switch][aria-label="Gửi thêm email"]')`;
/** Màn hẹp: khung đọc phủ lên danh sách, bấm quay lại để thấy bảng. */
const back = async () => {
  if (await ev(`!!document.querySelector(".au-back")`)) await click(`document.querySelector(".au-back")`, "quay lại");
  await until(`!!document.querySelector(".au-top [role=tab]") && !!document.querySelector(".au-list")`, 4000);
  await sleep(300);
};
const manual = async () => {
  if (await ev(`!!document.querySelector(".au-top>.btn.dark")`)) {
    await click(`document.querySelector(".au-top>.btn.dark")`, "Việc mới");
  }
  if (!(await until(`!!document.querySelector(".auj-wr-b .btn.ghost")`, 8000))) throw new Error("không thấy ô giao việc");
};

// Sửa yêu cầu rồi lưu: tờ việc gửi lại đúng lịch cũ, máy chủ lưu được. Rồi giao việc bằng câu thường: bộ lên kế hoạch
// nhận múi giờ tờ việc sẽ lưu, không phải múi giờ của trình duyệt (đang giả là New York).
async function editAndPlan() {
  await part(0);
  await fill(`${READ}.querySelector(".auj-ed textarea")`, "Tóm tắt tin công nghệ nổi bật của tháng trước, kèm nguồn.");
  await click(inRead(".au-df .btn", "Lưu thay đổi"), "Lưu thay đổi");
  ok(await until(`/Đã lưu, dùng từ lần chạy tới/.test(${toast})`, 8000), "sửa yêu cầu, lịch giữ nguyên: lưu được",
    await ev(toast));
  const saved = ((await api("/api/tasks")).tasks ?? []).find((x) => x.title === TITLE);
  ok(/kèm nguồn/.test(saved?.prompt ?? "") && saved?.schedule.cron === CRON, "máy chủ có yêu cầu mới", saved);

  await ev(`(() => { window.__plan = null; const f = window.fetch;
    window.fetch = (u, o) => { if (String(u).includes("/api/tasks/plan")) window.__plan = o?.body ?? null;
      return f(u, o); };
    return 1; })()`);
  await manual();
  await fill(`document.querySelector(".auj-wr textarea")`, "9h sáng mai tóm tắt tin công nghệ");
  await click(byText(".auj-wr-b .btn", "Lên kế hoạch"), "Lên kế hoạch");
  ok(await until(`!!document.querySelector(".auj-sheet")`, 30000), "lên kế hoạch: mở tờ việc để xem lại");
  const sent = JSON.parse((await ev("window.__plan")) ?? "{}");
  ok(sent.tz === HCM, "bộ lên kế hoạch nhận múi giờ của việc (máy ở New York)", sent.tz);
  await click(inRead(".au-df .btn", "Viết lại"), "Viết lại");
  await fill(`document.querySelector(".auj-wr textarea")`, "");
}

// Việc "Một lần, chạy ngay" chạy trên máy chủ khi người dùng đang ở đoạn chat mới; xong thì dòng thông báo có nút mở
// đúng đoạn chat kết quả.
async function freshToast(tag) {
  const made = await api("/api/tasks", { title: RUN_TITLE, prompt: "Viết một câu chào ngắn.", schedule: { kind: "once",
    tz: HCM } });
  ok(!!made.task?.id, `${tag}: tạo việc chạy ngay`, made);
  let item;
  for (let i = 0; i < 75 && !item; i++) {
    item = ((await api("/api/autopilot")).items ?? []).find((x) => x.task === made.task?.id && x.status !== "running");
    if (!item) await sleep(2000);
  }
  ok(item?.status === "done" && !!item.chat, `${tag}: việc chạy xong trên máy chủ, có đoạn chat kết quả`, item);
  // Số đếm tự hỏi mỗi phút; phát sự kiện đổi Autopilot để hỏi ngay thay vì chờ.
  let seen = false;
  for (let i = 0; i < 10 && !seen; i++) {
    await ev(`window.dispatchEvent(new Event("synchro:inbox"))`);
    seen = await until(`/Autopilot đã xong/.test(${toast}) && !!document.querySelector(".toast.act .btn")`, 2000);
  }
  ok(seen, `${tag}: dòng thông báo "Autopilot đã xong" có nút mở`, await ev(toast));
  return item;
}
async function resultChat() {
  console.log("Kết quả thành đoạn chat, hỏi tiếp được");
  await size(1440, 900, false);
  await t.theme("light");
  await P("Page.navigate", { url: `${B}/?lan=ket-qua` });
  ok(await until(`!!document.querySelector("textarea")`, 60000), "mở đoạn chat mới");
  await freshToast("máy tính sáng");
  await shot("ket-qua-1-thong-bao");
  ok(/Mở đoạn chat/.test(await ev(`document.querySelector(".toast.act .btn")?.textContent ?? ""`)),
    "nút trên dòng thông báo là Mở đoạn chat");
  await click(`document.querySelector(".toast.act .btn")`, "Mở đoạn chat");
  const opened = `[...document.querySelectorAll(".user-msg")].some((e) => /Viết một câu chào ngắn/.test(e.innerText))
    && document.querySelectorAll(".ai-msg").length >= 1`;
  ok(await until(opened, 15000), "bấm Mở đoạn chat: mở đúng đoạn chat kết quả");
  const n0 = await ev(`document.querySelectorAll(".ai-msg").length`);
  await click(`document.querySelector("textarea")`, "ô soạn tin");
  await t.type("Tóm tắt lại trong một dòng.");
  await t.key("Enter", "Enter", 13);
  const replied = `document.querySelectorAll(".ai-msg").length > ${n0}
    && ([...document.querySelectorAll(".ai-msg")].pop()?.innerText.trim().length ?? 0) > 0
    && !document.querySelector(".chat-item .ct-run")`;
  ok(await until(replied, 60000), "hỏi tiếp trong đoạn chat kết quả: model trả lời",
    await ev(`[...document.querySelectorAll(".ai-msg")].pop()?.innerText.slice(0, 200) ?? ""`));
  await shot("ket-qua-2-hoi-tiep");

  await size(375, 812, true);
  await t.theme("dark");
  await P("Page.navigate", { url: `${B}/?lan=ket-qua-dt` });
  ok(await until(`!!document.querySelector("textarea")`, 60000), "điện thoại tối: mở đoạn chat mới");
  await freshToast("điện thoại tối");
  // Dòng thông báo chỉ ở 8 giây: không chờ các hiệu ứng khác của trang, chỉ chờ nó hiện xong (.2s).
  await sleep(400);
  const box = await ev(`(() => { const t = document.querySelector(".toast.act"), b = t?.querySelector(".btn");
    if (!t || !b) return null; const r = t.getBoundingClientRect(), q = b.getBoundingClientRect();
    return { l: r.left, r: r.right, w: innerWidth, inside: q.left >= r.left && q.right <= r.right + 0.5, h: q.height \
}; })()`);
  ok(box && box.l >= 0 && box.r <= box.w && box.inside && box.h >= 32, "điện thoại: dòng thông báo và nút nằm trọn",
    box);
  await t.shot("ket-qua-3-dien-thoai-toi");
  await click(`document.querySelector(".toast.act .btn")`, "Mở đoạn chat");
  ok(await until(opened, 15000), "điện thoại: bấm Mở đoạn chat mở đúng đoạn chat kết quả");
}

try {
  await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  // Máy ở New York, việc ở Asia/Ho_Chi_Minh: giờ trên thẻ việc và giờ bộ lên kế hoạch dùng phải theo múi giờ của việc.
  await P("Emulation.setTimezoneOverride", { timezoneId: "America/New_York" });
  const views = [
    { name: "may-tinh", w: 1440, h: 900, mobile: false }, { name: "dien-thoai", w: 375, h: 812, mobile: true },
  ];
  let first = true;
  for (const v of views) {
    for (const theme of ["light", "dark"]) {
      const tag = `${v.name}-${theme}`;
      console.log(`${v.w} px, ${theme === "light" ? "sáng" : "tối"}`);
      await size(v.w, v.h, v.mobile);
      await t.theme(theme);
      // Mỗi lượt tải lại hẳn trang (khác ?lan=): đổi mỗi phần # thì trình duyệt giữ nguyên trang của lượt trước.
      await P("Page.navigate", { url: `${B}/?lan=${tag}#v=inbox` });
      const here = `!!document.querySelector(".au-top h1") && location.hash === "#v=autopilot"`;
      ok(await until(here, 90000), `${tag}: địa chỉ cũ #v=inbox mở Autopilot, đổi sang #v=autopilot`,
        await ev("location.hash").catch(() => ""));
      if (first) {
        // Bấm địa chỉ cũ khi đang ở Autopilot (không tải lại trang): địa chỉ vẫn đổi sang #v=autopilot.
        await ev(`location.hash = "#v=inbox"`);
        ok(await until(here, 5000), "đang ở Autopilot, bấm #v=inbox: vẫn ở Autopilot, địa chỉ đổi sang #v=autopilot",
          await ev("location.hash"));
      }
      const head = await ev(`({ h: document.querySelectorAll("h1").length, bar: !!document.querySelector(".au-top .workbar"),
        tops: document.querySelectorAll(".main>.topbar").length })`);
      ok(head.h === 1 && head.bar && !head.tops, `${tag}: một đầu trang duy nhất, có thanh công cụ chung`, head);
      if (!v.mobile) {
        ok(await ev(`!!${byText(".sidebar .nav .nav-item", "Autopilot")}`), `${tag}: thanh bên có mục Autopilot`);
      }
      await sleep(600);
      await shot(`${tag}-1-trang`);

      await manual();
      await click(`document.querySelector(".auj-wr-b .btn.ghost")`, "Tự điền từng mục");
      ok(await until(`!!document.querySelector(".auj-sheet")`, 5000), `${tag}: mở tờ việc mới`);
      await part(1);
      await kind("Cron");
      const f = await ev(`(() => { const m = ${READ}; return { cron: !!m.querySelector(".auj-flds input.mono"),
        help: m.textContent.includes("Phút, giờ, ngày, tháng, thứ"), email: !!${mail},
        zone: m.querySelector(".auj-flds .dd-v")?.textContent ?? "" }; })()`);
      ok(f.cron && f.help && f.zone.startsWith("Việt Nam") && f.email,
        `${tag}: cron có ô biểu thức và lời giải thích, múi giờ mặc định Việt Nam, có công tắc gửi email`, f);
      const g = await ev(GEOM);
      ok(fits(g), `${tag}: tờ việc nằm trọn trong màn hình, không ô nào tràn`, g);
      await shot(`${tag}-2-cron`);
      if (first) {
        const cron = `${READ}.querySelector(".auj-flds input.mono")`;
        await fill(`${READ}.querySelector("textarea.auj-ttl")`, TITLE);
        await fill(cron, "* * * * *");
        await part(0);
        await fill(`${READ}.querySelector(".auj-ed textarea")`, "Tóm tắt tin công nghệ nổi bật của tháng trước.");
        await click(inRead(".au-df .btn", "Lên lịch"), "Lên lịch");
        ok(await until(`/mỗi giờ một lần/.test(${toast})`, 8000) && (await ev(`!!document.querySelector(".auj-sheet")`)),
          "cron chạy mỗi phút bị từ chối, tờ việc vẫn mở", await ev(toast));
        await part(1);
        await fill(cron, CRON);
        await click(mail, "Gửi thêm email");
        await click(inRead(".au-df .btn", "Lên lịch"), "Lên lịch");
        ok(await until(`!!document.querySelector(".auj-hist")`, 8000), "lưu cron hợp lệ: mở luôn việc vừa tạo");
        const saved = ((await api("/api/tasks")).tasks ?? []).find((x) => x.title === TITLE);
        const s = saved?.schedule;
        ok(s?.kind === "cron" && s.cron === CRON && s.tz === HCM && saved.email === true,
          "máy chủ lưu đúng lịch, múi giờ và email", saved);
        first = false;
      } else {
        await click(inRead(".au-df .btn", "Viết lại"), "Viết lại");
      }
      await back();

      await tab(1);
      ok(await until(`!!${job}`, 8000), `${tag}: việc có trong Mọi việc`);
      // Dòng dùng content-visibility: chữ chỉ đọc được sau lần vẽ đầu tiên của nó.
      await until(`(${jobText}) !== ""`, 5000);
      const line = await ev(jobText);
      ok(line.includes(`Ngày ${DUE} hằng tháng lúc 09:00`) && line.includes(`09:00 ${String(DUE).padStart(2, "0")}/`),
        `${tag}: dòng việc ghi lịch và lần tới 09:00 theo múi giờ của việc (máy ở New York)`, line);
      await shot(`${tag}-3-viec`);
      await click(job, "mở việc");
      const on = `${READ}?.querySelector(".au-da [role=switch]")`;
      ok(await until(`${on}?.getAttribute("aria-checked") === "true"`, 5000), `${tag}: mở việc, lịch đang bật`);
      await click(on, "tạm dừng");
      ok(await until(`${on}?.getAttribute("aria-checked") === "false" && /Đã tạm dừng/.test(${toast})`, 6000),
        `${tag}: tạm dừng được`, await ev(toast));
      await click(on, "bật lại");
      ok(await until(`${on}?.getAttribute("aria-checked") === "true" && /Đã bật, lần tới/.test(${toast})`, 6000),
        `${tag}: bật lại, nói lần chạy tới`, await ev(toast));

      await part(1);
      await kind("Một lần");
      const at = await ev(`({ date: !!${READ}.querySelector("input.auj-date"),
        cron: !!${READ}.querySelector(".auj-flds input.mono") })`);
      ok(at.date && !at.cron, `${tag}: việc một lần có ô ngày, không còn ô cron`, at);
      const g2 = await ev(GEOM);
      ok(fits(g2), `${tag}: tờ việc nằm trọn, không ô nào tràn`, g2);
      await shot(`${tag}-4-hen-gio`);
      await click(`[...${READ}.querySelectorAll(".au-df .btn")].find((b) => b.textContent.trim() === "Bỏ")`, "Bỏ");
      if (tag === "may-tinh-light") await editAndPlan();
    }
  }
  await resultChat();
} catch (e) {
  fail++;
  console.log("  ✗", e.message);
  // Ảnh lỗi chỉ để xem lại; Chrome đã đóng kết nối thì không chụp được, lỗi chính đã ghi ở dòng trên.
  await t.shot("loi").catch((err) => console.log("  (không chụp được ảnh lỗi)", err.message));
} finally {
  t.close();
  await clear();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh: ${SHOTS}`);
process.exit(fail ? 1 : 0);
