// Kiểm tra toàn bộ trước khi deploy: npm run qa (cần npm run dev:mock:fast đang chạy ở http://localhost:3200, dựng từ đúng mã sẽ deploy).
// Chạy lần lượt các bộ kiểm giao diện bằng Chrome ẩn và toàn bộ bộ kiểm API; chỉ báo đạt khi không bộ nào lỗi. Bộ soát giao diện
// (audit.mjs) không trả mã lỗi nên đọc dòng "━━ Vấn đề (N)". Mọi tệp tests/ui/*.mjs đều chạy (glob), trừ tệp nằm trong SKIP kèm lý do:
// bộ kiểm mới tự vào QA, không thể bị bỏ sót như 27 tệp trước đây. SUITES chỉ đặt tên / biến môi trường riêng và thứ tự cho các bộ đã biết.
// Dùng: node tools/qa.mjs [đoạn tên tệp…]   --no-api: bỏ bộ API (CI chạy nó ở bước trước)   --list: in danh sách sẽ chạy rồi thoát.
//      --smoke: bộ ngắn (SMOKE), chạy sau mỗi thay đổi; không thay cho lần chạy đủ trước khi deploy.
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

// Mỗi bộ: [tên, tệp, biến môi trường thêm (tùy chọn)]: một tệp chạy nhiều lần với biến khác nhau (vd. THEME sáng / tối) là nhiều bộ.
// Bộ API chạy trước: các bộ giao diện để lại việc chạy nền ở máy chủ (đặt tên đoạn chat, hội đồng phản biện…) gọi model giả lập liên tục,
// đẩy lời gọi mà bộ API cần kiểm ra khỏi lịch sử 30 lời gọi gần nhất của máy giả lập.
const SUITES = [
  // B3.7: ngân sách tải đầu của trang chủ (JS ≤ 350 KB, CSS ≤ 45 KB gzip) đọc từ bản build của dev:mock:fast; vượt trần chống tăng lại là lỗi.
  // Mã thoát 2: chưa đo được (không có bản build, hay bản build cũ hơn mã nguồn) — không báo đạt khi chưa đo đúng bản sẽ deploy.
  ["Ngân sách tải đầu: JS 350 KB gzip (bắt buộc), CSS 45 KB gzip (CHƯA BẮT BUỘC tới B5, chặn ở trần 83,6 KB)", "tools/budget.mjs"],
  // B5: chỉ số CSS (!important, tiền tố html body, cỡ chữ / z-index cứng, mốc @media lạ, hex ở giao diện tối) chỉ được giảm, không cần máy chủ.
  ["Chỉ số CSS chỉ giảm: !important, html body, cỡ chữ cứng, z-index, mốc @media, hex giao diện tối", "tools/css-metrics.mjs"],
  ["Toàn bộ bộ kiểm API", "tests/run-all.mjs"],
  ["Soát giao diện toàn trang (sáng/tối × 390/768/1440px)", "tests/ui/audit.mjs"],
  // Bộ chặn lỗi hoàn thiện (chủ dự án báo 2026-11-18): ô chọn / ô màu gốc, bo viên thuốc trên chữ nhiều dòng, thanh cuộn thừa, chữ bị cắt, dải cuộn cắt mép, bố cục tự rung.
  ["Độ hoàn thiện: ô chọn gốc, bo viên thuốc, thanh cuộn thừa, chữ bị cắt, dải cuộn cắt mép, bố cục tự rung (sáng/tối × 390/768/1440px)", "tests/ui/polish.mjs"],
  ["Một ca cho mỗi lỗi U2–U14 (390/768/1440px), giao diện sáng", "tests/ui/u-bugs.mjs", { THEME: "light" }],
  ["Một ca cho mỗi lỗi U2–U14 (390/768/1440px), giao diện tối", "tests/ui/u-bugs.mjs", { THEME: "dark" }],
  ["Menu, bảng nổi, gợi ý, vòng Mức dùng", "tests/ui/popovers.mjs"],
  ["Menu + không che chữ đang gõ, tấm phủ trên điện thoại, lời chào mảnh", "tests/ui/plusmenu.mjs"],
  ["Thanh công cụ đoạn chat: Danh sách việc, Tệp, menu Tùy chọn", "tests/ui/sessionpanel.mjs"],
  ["Zapier: liên kết, quyền, menu +, thẻ duyệt chỉ cho phép một lần", "tests/ui/zapier.mjs"],
  ["Phông nền: không kính trên phông, bản tĩnh dưới thanh bên, dừng đúng lúc, Cài đặt, dự phòng", "tests/ui/backdrop.mjs"],
  ["Chữ gõ dở không mất khi đổi mục, Speech, ảnh đại diện, đường dẫn xác minh hết hạn", "tests/ui/drafts.mjs"],
  ["Lượt chat: tải lại giữa lượt, tin chờ, tệp đang tải, hai thiết bị, duyệt công cụ", "tests/ui/chat-lifecycle.mjs"],
  ["Tệp đã gửi: xem, tải về sau khi tải lại trang; ảnh trùng tên", "tests/ui/chat-files.mjs"],
  ["Xuất PowerPoint", "tests/ui/pptx.mjs"],
  ["Bộ thiết kế trong khung artifact: chuyển động, phép đo tự kiểm tra, chụp PowerPoint", "tests/ui/design-kit.mjs"],
  ["Đồ họa nâng cao: ảnh chia sẻ và PNG 3x, PowerPoint Morph, biểu đồ ECharts, nền shader 3D", "tests/ui/media-kit.mjs"],
  ["Xem trước Word, Excel, PowerPoint, PDF", "tests/ui/officeview.mjs"],
  ["Quét skill rác", "tests/ui/skillscan.mjs"],
  ["Đoạn chat theo tài khoản, chia sẻ thật", "tests/ui/chatsync.mjs"],
  ["Hộp thoại giữ tiêu điểm, bảng lệnh, đọc to", "tests/ui/dialogs.mjs"],
  ["Chat chạy nền khi chuyển mục", "tests/ui/bgrun.mjs"],
  ["Chữ hiện dần, nút Dừng", "tests/ui/stream.mjs"],
  ["Lỗi, tiêu điểm, bàn phím, sửa tin, phiên hết hạn", "tests/ui/ux-states.mjs"],
  ["Tải lại giữ đoạn chat, mất mạng lúc mở, thẻ kết nối lại, nhãn Cần bạn, một từ điển", "tests/ui/states.mjs"],
  ["Tải lại trang khi đang trả lời", "tests/ui/runs-reload.mjs"],
  ["Khung phủ nằm trên thanh bên", "tests/ui/layers.mjs"],
  ["Khóa Anthropic không gắn với workspace", "tests/ui/wskey.mjs"],
  ["Danh sách model của từng hãng: đo đúng chiều cao, cuộn bên trong khung", "tests/ui/modelsub.mjs"],
  ["Chuyển cảnh đăng nhập → phim → trang chủ", "tests/ui/introfilm.mjs"],
  ["Màn Đăng nhập, Giới thiệu về bạn trên màn thấp", "tests/ui/authfit.mjs"],
  ["Danh sách model lỗi ở lần hỏi đầu", "tests/ui/models-retry.mjs"],
  ["Đăng nhập connector quay về dù có COOP", "tests/ui/connector-login.mjs"],
  ["Ảnh từ URL ngoài trong artifact", "tests/ui/artimg.mjs"],
  ["Tạo ảnh: chip, trạng thái, thẻ ảnh, tải về", "tests/ui/imagegen.mjs"],
  ["Nút studio của plugin, số skill và danh sách ở trang Artifacts", "tests/ui/studio-select.mjs"],
  ["Câu trả lời Markdown trên trang thật: danh sách, công thức, khối code, bảng", "tests/ui/markdown.mjs"],
  ["Bảng trong câu trả lời đo bằng CSS thật: không vỡ chữ, cuộn ngang", "tests/ui/mdtable.mjs"],
  ["Lượt Code mất mạng, gửi khi phiên đang chạy, lỗi lượt theo ngôn ngữ", "tests/ui/codereconnect.mjs"],
  ["Khung chờ đúng kích thước: mở app, danh sách đoạn chat, tin nhắn, khung artifact, cài đặt (đo vị trí và CLS)", "tests/ui/skeletons.mjs"],
  // B2: câu trả lời dài đang chảy, CPU chậm 4 lần: Ô soạn tin và Thanh bên không vẽ lại, không tác vụ nào dài hơn 50 ms (bản production của dev:mock:fast).
  ["Chữ đang chảy: Ô soạn tin, Thanh bên không vẽ lại, không tác vụ dài > 50 ms (1440px và 375px)", "tests/ui/render-perf.mjs", { GATE_LT: "1" }],
  // B6: đi qua mọi màn hình ở tiếng Việt rồi tiếng Anh; STRICT=1 thì còn chữ sai ngôn ngữ hay chữ tiếng Việt nháy khi tải trang là lỗi.
  ["Chữ sai ngôn ngữ ở mọi màn hình (tiếng Việt, tiếng Anh) và chữ nháy khi tải trang", "tests/ui/lang.mjs", { STRICT: "1" }],
];
// Bộ ngắn: các đường mà hỏng là người dùng dừng hẳn (đăng nhập, gửi tin, chữ chạy ra, tải lại, tệp, tài khoản miễn phí,
// hộp thoại, lần tải đầu). Bộ API chỉ chạy các bộ có tên bắt đầu như trong API_SMOKE.
const SMOKE = [
  "tools/budget.mjs", "tools/css-metrics.mjs", "tests/run-all.mjs", "tests/ui/free-account.mjs",
  "tests/ui/chat-lifecycle.mjs", "tests/ui/stream.mjs", "tests/ui/states.mjs", "tests/ui/chat-files.mjs",
  "tests/ui/dialogs.mjs",
];
const API_SMOKE = ["core", "runs.", "verify.", "usage-next", "shared-key-total", "login-limits", "i18n"];
// Tệp trong tests/ui/ KHÔNG chạy trong QA, mỗi tệp một lý do. Thêm vào đây thay vì để tệp nằm ngoài danh sách mà không ai biết.
const SKIP = {
  "tests/ui/snapshots.mjs": "công cụ chụp ảnh cho tests/ui/diff.py (so ảnh bằng mắt), luôn thoát mã 0, không có phép kiểm đạt / lỗi",
  "tests/ui/cascade.mjs": "công cụ so trước / sau (B5): chụp computed style của mọi phần tử vào JSON rồi so hai lần chụp; một lần chạy riêng không có gì để so",
};

// Tên của bộ chạy theo glob: dòng chú thích đầu tiên nói bộ đó kiểm gì (bỏ dòng chung "Kiểm thử giao diện bằng Chrome ẩn…").
function describe(file) {
  const lines = readFileSync(file, "utf8").split("\n").slice(0, 8).filter((l) => l.startsWith("//")).map((l) => l.replace(/^\/\/\s*/, ""));
  const first = lines.find((l) => !/^Kiểm thử giao diện bằng Chrome ẩn/.test(l)) ?? lines[0] ?? file;
  const s = first.replace(/\s*Chạy tay:.*$/, "").replace(/\s*\(?npm run dev:mock\)?:?\s*$/, "").trim();
  return s.length > 110 ? `${s.slice(0, 108).trimEnd()}…` : s;
}

/** Danh sách sẽ chạy: SUITES theo thứ tự đã đặt, rồi mọi tệp tests/ui/*.mjs còn lại (trừ SKIP) theo thứ tự tên. */
function plan(dir = "tests/ui") {
  const known = new Set(SUITES.map((s) => s[1]));
  const rest = readdirSync(dir).filter((f) => f.endsWith(".mjs")).sort().map((f) => `${dir}/${f}`).filter((f) => !known.has(f) && !(f in SKIP));
  return [...SUITES, ...rest.map((f) => [describe(f), f])];
}

// Chrome cho bộ giao diện: máy Linux (CI) không có đường dẫn macOS mặc định trong từng bộ, nên tìm sẵn một lần ở đây.
function chromePath() {
  if (process.env.CHROME_PATH || process.platform === "darwin") return process.env.CHROME_PATH;
  return ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => existsSync(p));
}

const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith("--"));
const noApi = args.includes("--no-api"), smoke = args.includes("--smoke");
const suites = plan().filter(([, file]) => !(noApi && file === "tests/run-all.mjs")).filter(([, file]) => !only.length || only.some((o) => file.includes(o)))
  .filter(([, file]) => !smoke || SMOKE.includes(file));
for (const f of Object.keys(SKIP)) if (!existsSync(f)) console.warn(`(SKIP có ${f} nhưng tệp không còn: xóa khỏi SKIP)`);
if (args.includes("--list")) {
  for (const [name, file, env] of suites) console.log(`${file}${env ? ` ${JSON.stringify(env)}` : ""} — ${name}`);
  console.log(`\n${suites.length} bộ sẽ chạy; bỏ qua có lý do:`);
  for (const [f, why] of Object.entries(SKIP)) console.log(`  ${f}: ${why}`);
  // Trên macOS, ống ra ghi không đồng bộ: thoát ngay thì nơi đọc danh sách (qa-plan.test) chỉ nhận được phần đầu.
  await new Promise((done) => process.stdout.write("", done));
  process.exit(0);
}
const CHROME = chromePath();

const run = (file, env = {}) => new Promise((ok) => {
  const pick = smoke && file === "tests/run-all.mjs" ? API_SMOKE : [];
  const p = spawn(process.execPath, [file, ...pick], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...(CHROME ? { CHROME_PATH: CHROME } : {}), ...env } });
  let out = "";
  p.stdout.on("data", (d) => { out += d; process.stdout.write(d); });
  p.stderr.on("data", (d) => { out += d; process.stderr.write(d); });
  p.on("close", (code) => ok({ code, out }));
});

// Lựa chọn hiển thị đi theo tài khoản: bộ trước để giao diện tối thì bộ sau, mở Chrome mới bằng cùng tài khoản quản trị
// thử nghiệm, sẽ nhận giao diện tối. Mỗi bộ bắt đầu từ mặc định.
const MOCK_DB = process.env.MOCK_DB ?? "data-mock/synchro.db";
const resetPrefs = () => {
  if (!existsSync(MOCK_DB)) return;
  const db = new (createRequire(import.meta.url)("better-sqlite3"))(MOCK_DB);
  db.pragma("busy_timeout = 5000");
  db.exec("DELETE FROM user_prefs");
  db.close();
};

const res = [];
for (const [name, file, env] of suites) {
  resetPrefs();
  console.log(`\n████ ${name} (${file})`);
  const t = Date.now();
  const { code, out } = await run(file, env);
  const issues = /━━ Vấn đề \((\d+)\)/.exec(out);
  const ok = code === 0 && (!issues || issues[1] === "0");
  // Bộ thiếu điều kiện để chạy (vd. tests/ui/introfilm.mjs khi máy giả lập không có tệp phim) in "BỎ QUA: <lý do>" và thoát 0: không tính lỗi, nhưng tổng kết ghi rõ.
  const skip = code === 0 && /^BỎ QUA: (.*)$/m.exec(out)?.[1];
  res.push({ name, ok, skip, s: Math.round((Date.now() - t) / 1000), note: issues ? `${issues[1]} vấn đề` : code === 2 && file === "tools/budget.mjs" ? "chưa đo: không có bản build hoặc bản build cũ hơn mã nguồn" : code ? `mã thoát ${code}` : "" });
}
console.log("\n████ Tổng kết QA");
for (const r of res) console.log(`${r.skip ? "○" : r.ok ? "✓" : "✗"} ${r.name} (${r.s}s)${r.skip ? ` — bỏ qua: ${r.skip}` : r.ok ? "" : ` — ${r.note}`}`);
const bad = res.filter((r) => !r.ok).length;
const skipped = res.filter((r) => r.skip).length;
console.log(bad ? `\n${bad} bộ chưa đạt: không deploy.` : skipped ? `\nTất cả đạt, ${skipped} bộ bỏ qua (xem lý do ở trên).` : "\nTất cả đạt.");
process.exitCode = bad ? 1 : 0;
