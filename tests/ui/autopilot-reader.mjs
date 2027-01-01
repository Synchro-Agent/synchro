// Khung đọc của Autopilot không cần máy chủ Synchro: thành phần giao diện THẬT đóng gói bằng webpack
// (tests/lib/uibundle.mjs) trong Chrome ẩn, API do bài kiểm đóng vai và ghi lại mọi yêu cầu.
// - Mỗi trạng thái (kết quả, đang chạy, chưa xong, quá cũ, bốn loại đề xuất, chờ Chrome, đăng nhập lại, tờ
//   việc, việc mới, lần đầu) ở 1440, 1024 và 390px, sáng và tối, hai ngôn ngữ: không gì tràn ngang, không chữ tiếng
//   Việt nào lọt vào bản tiếng Anh, trên điện thoại nút nào cũng chạm được.
// - Kết quả: câu đầu đã làm tiêu đề không lặp lại bên dưới. Lần chưa xong nói rõ đã làm gì ra ngoài.
// - Quyết một mục rồi bấm đúp: mục kế không bị duyệt nhầm. Đang chờ Chrome: chạy luôn hoặc bỏ lần này.
// - Tờ việc: sửa thì hàng nút thành Lưu thay đổi; đi khỏi rồi quay lại còn chữ; để trống ngày thì không lưu.
// - Việc mới: kế hoạch, bảy ngày tới, không model nào trả lời, tạo rồi chạy thử.
// Chạy tay: node tests/ui/autopilot-reader.mjs   SHOTS=<thư mục>: giữ ảnh.   ONLY=<tên>: chỉ các trạng thái có tên đó.
// LOOK=1: chỉ xem các trạng thái.   NOLOOK=1: chỉ kiểm hành vi.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { loadTs } from "../lib/ts.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  if (!c || !n.startsWith("·")) console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 600));
};
const { schedule: SC } = await loadTs(["schedule"]);
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { FirstRun } from "./ui/autopilot/new";
import { PanePlace } from "./ui/autopilot/pane";
import { Reader } from "./ui/autopilot/reader";
import { AppCtx } from "./ui/store";
import { I18n, useLangReady } from "./ui/i18n";
import { setUserScope } from "./ui/userscope";
setUserScope("U1");
window.__say = []; window.__open = []; window.__act = [];
const say = (m) => window.__say.push(m);
const q = new URLSearchParams(location.search);
const ME = { id: "U1", email: "a@x.test", name: "An", avatar: null, isAdmin: false, role: "member",
  hasPassword: true, methods: [], createdAt: 1, emailVerified: q.get("mail") !== "0",
  perms: { features: { code: q.get("code") === "1", chrome: q.get("chrome") !== "0", skills: true } } };
const did = (k) => (...a) => { window.__act.push([k, ...a.map((x) =>
  x?.id ?? x?.run ?? x)]); return Promise.resolve(); };
const act = { say, ...Object.fromEntries(["reload", "run", "stop", "flip", "del", "read", "remove", "openChat", "only",
  "settled", "made"].map((k) => [k, did(k)])),
  read: async (...a) => { await did("read")(...a); return true; } };
function App() {
  const known = useLangReady(); // như trang chính: từ điển về rồi mới vẽ
  const [s, set] = useState(null), [sel, setSel] = useState(null), [w, setW] = useState(innerWidth);
  window.show = (x) => { set(x); setSel(x.sel); }; window.sel = sel;
  useEffect(() => { const f = () => setW(innerWidth); addEventListener("resize", f); return () =>
    removeEventListener("resize", f); }, []);
  const app = { say, me: ME, setMe() {}, confirm: (a, b, c, f) => f(), ask() {}, upgrade() {}, goCode() {},
    exportData() {}, wipe() {}, close() {}, logout() {}, allow: () => true, openSettings: (t) =>
      window.__open.push(t) };
  const split = w >= 1240, data = s && { ...s.data, sending: new Set(s.data.sending) };
  return <AppCtx.Provider value={app}><I18n />
    <div style={{ display: "flex", height: "100dvh" }}>
      {w > 760 && <div style={{ width: 260, flex: "none" }} />}
      {known && s && <div className="au" data-split={split || undefined} data-open={sel ? "" : undefined}>
        {w > 760 && <div style={{ height: 63, flex: "none" }} />}
        <div className={"au-panel today" + (split || s?.first ? "" : " cover")}>
          {s.first ? <div className="au-first"><FirstRun say={say} onMade={act.made} /></div>
            : <div className="au-cols">
            {split && <div className="au-list" />}
            {sel && <div className="au-read"><PanePlace.Provider value={split ? "fixed" : "cover"}>
              <Reader key={JSON.stringify(sel)} sel={sel} data={data} act={act} onSel={setSel} />
            </PanePlace.Provider></div>}</div>}
        </div></div>}
    </div></AppCtx.Provider>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/efforttrack.css", "ui/styles/orchestra.css", "ui/styles/autopilot.css",
    "ui/styles/autopilot-job.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");

// ---------------------------------------------------------------- dữ liệu mẫu
const HCM = "Asia/Ho_Chi_Minh", NOW = Date.now(), MIN = 60_000, DAY = 86_400_000;
const at = (d, h, m = 0) => new Date(new Date(NOW).setHours(h, m, 0, 0)).getTime() + d * DAY;
const base = { model: null, effort: null, enabled: true, next_run_at: at(1, 8, 30), last_run_at: NOW - 60 * MIN,
  created_at: NOW - 40 * DAY, runs: 24, browser: "auto", memory: true, email: false, wait_since: null, retries: 0,
  last: null, pending: 0, engine: "chat", sid: null, relogin: null };
const T = {
  stock: { ...base, id: "stock", title: "Giá cổ phiếu FPT và VNM", schedule: { kind: "weekdays", time: "08:30",
    tz: HCM },
    prompt: "Tra giá đóng cửa hôm trước, khối lượng và tin mới của FPT và VNM. So với 20 phiên gần nhất, nêu xu hướng rồi "
      + "đưa ra gợi ý giao dịch kèm vùng giá, mức cắt lỗ và rủi ro. Ghi rõ nguồn và thời điểm của số liệu.",
    last: { run: "r-stock", at: NOW - 60 * MIN, status: "done" }, email: true },
  shopee: { ...base, id: "shopee", title: "Đối chiếu đơn Shopee với kho", browser: "user", runs: 9,
    schedule: { kind: "daily", time: "10:30", tz: HCM }, prompt: "Tải đơn trong ngày rồi đối chiếu với bảng tồn kho.",
    last: { run: "r-shopee", at: NOW - 12 * MIN, status: "running" } },
  deps: { ...base, id: "deps", title: "Kiểm tra và vá thư viện synchro-site", engine: "code", model: "c/opus",
    effort: "high", schedule: { kind: "weekly", weekday: 1, time: "02:00", tz: HCM }, prompt: "Chạy npm audit rồi vá.",
    last: { run: "r-deps", at: NOW - 90 * MIN, status: "error" } },
  flight: { ...base, id: "flight", title: "Vé Tết Sài Gòn đi Hà Nội", browser: "user", wait_since: NOW - 95 * MIN,
    schedule: { kind: "hourly", every: 6, tz: HCM }, prompt: "Xem giá vé rồi báo chuyến rẻ nhất." },
  mail: { ...base, id: "mail", title: "Tổng hợp email khách hàng", model: "g/gemini", relogin: "Gemini", enabled: false,
    next_run_at: null, schedule: { kind: "daily", time: "17:30", tz: HCM }, prompt: "Đọc email rồi tóm tắt." },
  fresh: { ...base, id: "fresh", title: "Nhắc họp quý", runs: 0, last: null, last_run_at: null,
    schedule: { kind: "once", at: "2027-03-01T09:00", tz: "America/New_York" }, prompt: "Nhắc tôi họp quý." },
};
const item = (run, task, o) => ({ run, task, title: T[task]?.title ?? "", at: NOW - 60 * MIN, end: NOW - 58 * MIN,
  read: true,
  status: "done", text: "Đã xong.", kind: "task", model: "c/sonnet", ...o });
const TABLE = "| Mã | Đóng cửa | So với hôm trước | Khối lượng |\n|---|---|---|---|\n"
  + "| FPT | 146.200đ | +2,1% | 5,1 triệu |\n| VNM | 64.900đ | -0,1% | 2,8 triệu |";
const DECK = ["<!doctype html><html><body>", '<section class="slide"><h1>Tuần 52</h1></section>'.repeat(8),
  "</body></html>"].join("");
// Một CLI trả cả lượt trong một khối chữ: lời model kể từng bước đứng ngay trước kết quả.
const TOLD = ["Mình sẽ tìm trong kho skill xem có công cụ hỗ trợ học từ vựng nào phù hợp không, đồng thời đọc lại ghi "
  + "chú các đợt trước.",
  "Mình chưa thấy skill chuyên biệt nào cho bộ từ vựng này, nên mình sẽ kiểm tra thêm trang chủ "
  + "đề và nhật ký hai ngày gần đây.", "Mình sẽ đọc nhanh nhật ký ngày 29/12 và 30/12 để xem chi tiết các từ đã học."];
const R = {
  stock: item("r-stock", "stock", { line: "FPT giữ xu hướng tăng, VNM đi ngang.",
    text: `FPT giữ xu hướng tăng, VNM đi ngang.\n\n${TABLE}\n\n#### Gợi ý\n\nCó thể mua thêm FPT quanh 144.000 đến 145.000, cắt lỗ `
      + "dưới 140.500. Với VNM chưa có lý do để thêm.\n\n#### Rủi ro\n\n- Khối lượng FPT cao hơn trung bình 20 phiên 1,4 lần.\n"
      + "- Tin về đơn hàng Nhật chưa được công ty xác nhận.",
    used: [{ k: "search", n: 1 }, { k: "read", n: 3 }, { k: "code", n: 1 }] }),
  deck: item("r-deck", "stock", { line: "Tuần 52 đạt 1,284 tỷ đồng, tăng 8,2%.",
    note: "Đã dùng trình duyệt của Synchro.",
    text: `Tuần 52 đạt 1,284 tỷ đồng, tăng 8,2%.\n\nBản trình bày có tám trang.\n\n<artifact identifier="deck" type="text/html" `
      + `title="Doanh thu tuần 52">\n${DECK}\n</artifact>`,
    used: [{ k: "connector", n: 1, name: "Google Sheets" }, { k: "code", n: 1 }] }),
  told: item("r-told", "stock", { line: "Hôm nay (31/12/2026) là bộ 30 từ học thuật theo chủ đề Đô thị hóa.",
    text: `${TOLD.join("\n")}\nHôm nay (31/12/2026) là bộ **30 từ học thuật** theo chủ đề **Đô thị hóa**.\n\n`
      + "#### Nhóm 1\n\n- **urban sprawl**: đô thị lan rộng\n- **commute**: đi làm hằng ngày",
    used: [{ k: "skill", n: 1 }] }),
  live: item("r-shopee", "shopee", { status: "running", at: NOW - 12 * MIN, end: undefined, text: "",
    model: undefined }),
  stopped: item("r-stop", "shopee", { status: "stopped", line: "Đã đọc 40 trên 128 đơn.",
    text: "Đã đọc 40 trên 128 đơn." }),
  error: item("r-deps", "deps", { status: "error", text: "", read: false, line: undefined, did: [],
    error: "529 overloaded_error: Overloaded. The model is currently overloaded, please retry.",
    note: "Thử lại lần 2/2 vì model quá tải", used: [{ k: "command", n: 2 }] }),
  sent: item("r-sent", "deps", { status: "error", text: "", did: ["Đang dùng Gmail · send_email"],
    error: "Phiên đăng nhập đã hết hạn.", relogin: true }),
  old: item("r-old", "stock", { status: "error", error: "Kết quả này đã quá cũ nên không còn lưu.", text: "",
    model: undefined,
    end: undefined }),
};
const prop = (id, kind, title, payload, o = {}) => ({ id, kind, title, payload, task: "stock", taskTitle: T.stock.title,
  run: "r-stock", summary: "", status: "pending", result: null, at: NOW - 40 * MIN, decidedAt: null, ...o });
const SKILL = "---\nname: typst-slides\ndescription: Dựng bản trình bày từ Markdown bằng Typst\n---\n\n# Khi nào dùng\n"
  + "Người dùng cần bản trình bày gọn, xuất PDF.\n\n# Cách làm\n1. Đọc dàn ý, chia mỗi ý chính một trang.";
const P = {
  action: prop("p-action", "action", "Gửi 3 câu trả lời bình luận",
    { instructions: "Mở trang Nhà Gốm trong Chrome của bạn, "
    + "trả lời ba bình luận dưới bài Bộ ấm men lam đúng nguyên văn các câu đã duyệt." }, {
    summary: "**Chị Hạnh**: Dạ bộ 6 món còn 4 bộ ạ. Chị nhắn địa chỉ, shop gửi trong hôm nay và bọc chống vỡ hai lớp nhé."
      + "\n\n**Anh Quân**: Dạ Đà Nẵng nhận sau 2 đến 3 ngày ạ, phí 35.000 đ." }),
  skill: prop("p-skill", "skill", "Tạo skill typst-slides",
    { description: "Dựng bản trình bày gọn, đúng lề từ Markdown.",
    skill_md: SKILL, files: [{ path: "templates/basic.typ" }], source: "https://github.com/touying/typst-slides" }),
  site: prop("p-site", "site", "Mở trang hoanghamobile.com", { host: "hoanghamobile.com",
    url: "https://hoanghamobile.com/dien-thoai" }),
  tool: prop("p-tool", "tool", "Đổi tên tệp trên Google Drive", { connector: "Google Drive", tool: "rename_file",
    input: { file: "HD-2026-014.pdf", name: "HD-2026-014, hết hạn 12/1.pdf" } }),
  // Lời gọi bị khóa gửi giữ lại: thư, đẩy code, code có mạng, bấm trên trang.
  mail: prop("p-mail", "tool", "Gmail: Gửi thư · Báo giá bộ ấm men lam", { tool: "cx__COMPOSIO_MULTI_EXECUTE_TOOL",
    connector: "Composio", input: { tools: [{ tool_slug: "GMAIL_SEND_EMAIL", arguments: {
      recipient_email: "minh.tran@congty-rat-dai-ten.example.com", cc: ["ke-toan@example.com", "kho@example.com"],
      subject: "Báo giá bộ ấm men lam", body: "Chào anh Minh,\n\nEm gửi anh báo giá bộ 6 món: 1.250.000 đ.\n\nAn",
      attachment: { name: "bao-gia-thang-1.pdf" } } }] } }),
  push: prop("p-push", "tool", "GitHub: Đẩy code", { via: "git", tool: "git_push", connector: "GitHub",
    act: "Đẩy code và mở pull request", input: {}, repo: "an/synchro-site", branch: "synchro/va-thu-vien",
    head: "4f2a91c0", commits: ["4f2a91c Vá thư viện có lỗ hổng", "88b01de Cập nhật bài thử"] }),
  code: prop("p-code", "tool", "Chạy code Python", { via: "code", tool: "run_code", act: "Chạy code Python",
    input: { language: "python", network: true, code: "import requests\nprint(requests.get('https://x.vn').text)" } }),
  click: prop("p-click", "site", "shopee.vn", { host: "shopee.vn", url: "https://shopee.vn/don-hang", act: true }),
};
const need = (p) => ({ id: p.id, kind: p.kind, at: p.at, title: p.title, line: p.taskTitle, p });
const ALL = [need(P.action), need(P.skill),
  { id: "wait_flight", kind: "chrome", at: T.flight.wait_since, title: "Mở Chrome để chạy tiếp", line: T.flight.title,
    task: T.flight },
  { id: "r-deps", kind: "error", at: R.error.at, title: T.deps.title, line: "Chưa xong", item: R.error, task: T.deps },
  { id: "login_Gemini", kind: "login", at: NOW - 300 * MIN, title: "Đăng nhập lại gói Gemini", line: T.mail.title,
    plan: "Gemini",
    tasks: [T.mail] }];
const data = (o = {}) => ({ items: Object.values(R), tasks: Object.values(T), needs: ALL, proposals: Object.values(P),
  sending: [],
  ...o });
const HISTORY = Array.from({ length: 24 }, (_, i) => ({ run: i ? `h${i}` : "r-stock", at: NOW - 60 * MIN - i * DAY,
  end: NOW - 60 * MIN - i * DAY + (90 + (i * 37) % 80) * 1000, status: i === 5 ? "error" : i === 9 ? "stopped" : "done",
  line: i === 5 ? undefined : ["FPT giữ xu hướng tăng, VNM đi ngang.", "FPT tăng nhẹ, VNM giảm 0,4%."][i % 2],
  ...(i === 5 ? { error: "529 overloaded_error" } : {}), read: i > 1 }));
const LOG = { "r-shopee": ["Mở banhang.shopee.vn trong Chrome của bạn", "Đang tải don-hang-28-12.xlsx",
  "Đang dùng Google Sheets · read_range", "Đang chạy code"], "r-deps": ["Chạy lệnh: git clone synchro-site",
    "Chạy lệnh: npm test"],
"r-stock": ["Đang tìm trên web “giá cổ phiếu FPT”", "Đang đọc trang web “hsx.vn”", "Đang đọc trang web “cafef.vn/fpt”",
  "Đang chạy code"] };
// Tên việc, tiêu đề và câu tóm tắt dài hết cỡ, kèm sơ đồ nhóm của Orchestra: không gì được tràn hay đẩy nút đi.
const LONG = "Tổng hợp tin tuyển dụng, đơn ứng tuyển, lịch phỏng vấn và phản hồi của từng trưởng bộ phận trong tuần";
const orch = (live) => ({ v: 1, title: LONG, surface: "chat", phase: live ? "work" : "done", tokens: 48_000,
  usd: 0, started: NOW - 5 * MIN, ended: live ? undefined : NOW - 1 * MIN, log: [],
  members: [["boss", "Claude Opus 5.6"], ["staff", "Gemini 3.5 Pro"], ["intern", "GPT 5.6"]].map(([role, name], i) => ({
    role, name, model: `m${i}`, status: live && i ? "working" : "done", tokens: 9000 })),
  tasks: [["Đọc mail ứng tuyển", "staff"], ["So lịch phỏng vấn của các trưởng bộ phận", "intern"]].map(([title, role],
    i) => ({
    id: `b${i}`, title, role, model: `m${i + 1}`, name: ["Gemini 3.5 Pro", "GPT 5.6"][i], deps: [], tokens: 9000,
    status: live ? "run" : "done", ms: 40_000 })) });
const run = (x, o) => ({ sel: { k: "run", id: x.run }, data: data({ run: x, proposals: [], ...o }) });
const STATES = {
  "02-ket-qua": run(R.stock), "02e-loi-ke": run(R.told),
  "02g-co-doan-chat": run({ ...R.stock, chat: 7 }),
  "02c-ket-qua-dang-hoi": run({ ...R.stock }, { proposals: [P.action] }),
  "02d-dai-co-nhom": run({ ...R.stock, title: LONG, line: `${LONG}, kèm việc cần bạn quyết trước thứ Sáu.`,
    orch: orch() },
    { proposals: Array.from({ length: 6 }, (_, i) => ({ ...P.action, id: `p${i}`, run: R.stock.run, title: LONG })) }),
  "03-dang-chay": run(R.live), "03b-dang-chay-nhom": run({ ...R.live, title: LONG, orch: orch(true) }),
    "04-loi": { sel: { k: "need", id: "r-deps" }, data: data() },
  "04b-loi-dang-nhap": run(R.sent), "05-cho-chrome": { sel: { k: "need", id: "wait_flight" }, data: data() },
  "06-dang-nhap": { sel: { k: "need", id: "login_Gemini" }, data: data() },
  "07-duyet-skill": { sel: { k: "need", id: "p-skill" }, data: data(), api: { admin: true } },
  "08-duyet-viec": { sel: { k: "need", id: "p-action" }, data: data() },
  "08b-dang-lam": { sel: { k: "need", id: "p-action" }, data: data({ needs: [need({ ...P.action,
    status: "running" })] }) },
  "08c-cong-cu-loi": { sel: { k: "need", id: "p-tool" }, data: data({ needs: [need({ ...P.tool, status: "failed",
    result: "Không có tệp này." })] }) },
  "09-trinh-bay": run(R.deck), "12-mot-viec": { sel: { k: "job", id: "stock" },
    data: data({ needs: [need(P.action)] }) },
  "12d-viec-dang-chay": { sel: { k: "job", id: "shopee" }, data: data({ needs: [] }) },
  "12e-viec-moi-tao": { sel: { k: "job", id: "fresh" }, data: data({ needs: [] }) },
  "12f-viec-dang-nhap": { sel: { k: "job", id: "mail" }, data: data() },
  "20-viec-moi": { sel: { k: "new" }, data: data() }, "30-lan-dau": { first: true, sel: null, data: data() },
  "37-duyet-trang": { sel: { k: "need", id: "p-site" }, data: data({ needs: [need(P.site)] }) },
  "37b-duyet-cong-cu": { sel: { k: "need", id: "p-tool" }, data: data({ needs: [need(P.tool)] }) },
  "42-giu-thu": { sel: { k: "need", id: "p-mail" }, data: data({ needs: [need(P.mail)] }) },
  "42c-khong-ro": { sel: { k: "need", id: "p-mail" }, data: data({ needs: [need({ ...P.mail, status: "unsure",
    decidedAt: NOW, result: "Lần gửi bị ngắt giữa chừng." })] }) },
  "42g-code-khong-ro": { sel: { k: "need", id: "p-code" }, data: data({ needs: [need({ ...P.code, status: "unsure",
    decidedAt: NOW, result: "Lần chạy bị ngắt giữa chừng." })] }) },
  "42d-day-code": { sel: { k: "need", id: "p-push" }, data: data({ needs: [need(P.push)] }) },
  "42e-chay-code": { sel: { k: "need", id: "p-code" }, data: data({ needs: [need(P.code)] }) },
  "42f-bam-trang": { sel: { k: "need", id: "p-click" }, data: data({ needs: [need(P.click)] }) },
  "38b-da-quyet": { sel: { k: "need", id: "p-site" }, data: data({ needs: [], proposals: [{ ...P.site, status: "done",
    decidedAt: NOW }] }) },
  "39b-da-dung": run(R.stopped), "40-qua-cu": run(R.old),
  "41-khong-con": { sel: { k: "run", id: "x" }, data: data({ run: null }) },
};
// Trạng thái phải bấm vài cái mới tới. Tìm nút theo chỗ đứng chứ không theo chữ, để dùng được cho cả hai ngôn ngữ.
const row = (n) => click(`document.querySelectorAll(".auj-row>button")[${n}]`, `dòng ${n} của tờ việc`);
const chip = (n) => click(`document.querySelectorAll(".auj-chs button")[${n}]`, `lựa chọn ${n}`);
const fold = () => click(`document.querySelector(".auj-trust>button")`, "dòng mở ra");
const plan = async () => {
  await fill(`document.querySelector(".auj-wr textarea")`, "8h30 sáng các ngày làm việc, tra giá FPT");
  await click(`document.querySelector(".auj-wr .btn.dark")`, "Lên kế hoạch");
  if (!(await t.until(`!!document.querySelector(".auj-wk .has")`, 8000))) throw new Error("không có bảy ngày tới");
};
const JOB = { sel: { k: "job", id: "stock" }, data: data({ needs: [] }) }, NEW = { sel: { k: "new" }, data: data() };
// Việc đã được tự gửi, và việc còn khóa nhưng có trang được bấm.
const withSend = (send, acts) => ({ ...JOB, data: { ...JOB.data,
  tasks: Object.values(T).map((x) => (x.id === "stock" ? { ...x, send, acts } : x)) } });
Object.assign(STATES, {
  "42b-sua-thu": { ...STATES["42-giu-thu"], go: () => click(`document.querySelectorAll(".au-df .btn")[1]`, "Sửa") },
  "43-tu-gui": withSend(true, []), "43b-duoc-bam": withSend(false, ["shopee.vn", "banhang.trang-dai.example.com"]),
  "02b-nhat-ky": { ...run(R.stock), go: fold },
  // Lỗi của hãng viết bằng tiếng Anh: bản tiếng Anh hiện thẳng nguyên văn, chỉ bản tiếng Việt mới có dòng mở ra.
  "04c-nguyen-van": { ...run(R.error), vi: true, go: () => click(`document.querySelector(".auj-raw")`,
    "Xem nguyên văn lỗi") },
  "02f-loi-ke-mo": { ...run(R.told), go: fold },
  "07b-sua-skill": { ...STATES["07-duyet-skill"], go: fold }, "08d-sua-viec": { ...STATES["08-duyet-viec"], go: fold },
  "12b-sua-lich": { ...JOB, go: async () => { await row(1); await chip(5); } }, "12c-sua-model": { ...JOB, go: () =>
    row(3) },
  "12c2-muc-ultra": { ...JOB, data: { ...JOB.data, tasks: Object.values(T).map((x) => x.id !== "stock" ? x
    : { ...x, model: "o/sol", effort: "ultra" }) }, go: () => row(3) },
  "12g-bang-gi": { ...JOB, q: { code: 1, chrome: 0 }, go: () => row(2) },
  "21-ke-hoach": { ...NEW, go: plan }, "30b-lan-dau-ke-hoach": { ...STATES["30-lan-dau"], go: plan },
    "21b-ke-hoach-cron": { ...NEW, go: async () => { await plan(); await row(1); await chip(6); } },
  "22-ke-hoach-thieu": { ...NEW, q: { mail: 0, chrome: 0 }, api: { model: null, browser: "user" }, go: plan },
});

// ---------------------------------------------------------------- API đóng vai
const PLAN = { title: "Giá cổ phiếu FPT mỗi sáng", prompt: T.stock.prompt, browser: "auto", engine: "chat",
  schedule: { kind: "weekdays", time: "08:30", tz: HCM }, approvals: ["Gửi email ra ngoài"], needs: ["Google Sheets"] };
const MODELS = { default: null, allowed: [], effort: {}, replaced: {}, providers: [
  { id: "c", kind: "anthropic", name: "Claude", models: [{ key: "c/opus", id: "claude-opus-5-6",
    name: "Claude Opus 5.6" },
    { key: "c/sonnet", id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" }] },
  { id: "g", kind: "gemini", name: "Gemini", models: [{ key: "g/gemini", id: "gemini-3.5-pro",
    name: "Gemini 3.5 Pro" }] },
  { id: "o", kind: "openai", name: "ChatGPT", models: [{ key: "o/sol", id: "gpt-6.1-sol", name: "GPT-6.1 Sol",
    efforts: ["low", "medium", "high", "extra", "max", "ultra"] }] }] };
let S;
const reset = () => { S = { sent: [], decide: null, model: "c/sonnet", chrome: false, browser: "auto",
  admin: false }; };
reset();
const route = async (m, u, j) => {
  const p = u.pathname;
  if (m !== "GET") S.sent.push({ m, p, j });
  if (p === "/api/tasks/fires") {
    const s = SC.cleanSchedule(j.schedule);
    try { SC.checkSchedule(s); } catch (e) { return { status: 400, error: e.message }; }
    return { fires: SC.fires(s, Date.now()) };
  }
  if (p === "/api/tasks/plan") { await sleep(150); return { plan: { ...PLAN, browser: S.browser }, model: S.model }; }
  if (p === "/api/tasks") return { task: { ...base, ...j, id: "moi", next_run_at: at(1, 8, 30) } };
  if (p.endsWith("/runs")) return { runs: p.includes("/fresh/") ? [] : HISTORY };
  if (p.endsWith("/run")) { await sleep(150); return j.skip ? {} : { run: "r-new" }; }
  if (m === "PATCH") return { task: { ...T.stock, ...j } };
  if (p.startsWith("/api/runs/") && m === "GET") {
    const id = p.split("/")[3], after = Number(u.searchParams.get("after")), l = LOG[id] ?? [];
    return { run: { status: id === "r-shopee" ? "running" : "done", events: l.map((text, i) => ({ seq: i + 1,
      at: NOW - 12 * MIN + i * 9000, kind: "tool", text })).filter((e) => e.seq > after) } };
  }
  if (p.startsWith("/api/runs/")) return { queued: true };
  if (p === "/api/autopilot/proposals") {
    await sleep(100);
    return S.decide ?? { proposal: { ...Object.values(P).find((x) => x.id === j.id), status: j.decision === "reject"
      ? "rejected" : "done" }, ...(j.id === "p-action" && j.decision === "approve" ? { run: "r-act" } : {}) };
  }
  if (p === "/api/artifacts/pptx") return {};
  if (p === "/api/browser/ext") return { allowed: true, connected: S.chrome, devices: [] };
  if (p === "/api/models") return MODELS;
  if (p === "/api/plugins") return { admin: S.admin };
  return { status: 404, error: "không có" };
};
const server = http.createServer(async (q, r) => {
  const u = new URL(q.url, "http://x");
  let body = ""; for await (const c of q) body += c;
  const send = (code, type, b) => { r.writeHead(code, { "content-type": type }); r.end(b); };
  if (u.pathname === "/") return send(200, "text/html; charset=utf-8",
    `<!doctype html><html lang="vi" data-theme="${u.searchParams.get("theme") ?? "light"}"><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
  if (u.pathname.startsWith("/b/")) {
    const f = path.join(bundle.dir, path.basename(u.pathname));
    return fs.existsSync(f) ? send(200, "text/javascript", fs.readFileSync(f)) : send(404, "text/plain", "");
  }
  if (u.pathname.startsWith("/fonts/")) return send(200, "font/woff2", fs.readFileSync(`public${u.pathname}`));
  if (!u.pathname.startsWith("/api/")) return send(404, "text/plain", "");
  const { status = 200, ...j } = await route(q.method, u, /^[[{]/.test(body) ? JSON.parse(body) : {});
  send(status, "application/json", JSON.stringify(j));
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`, SHOTS = process.env.SHOTS, ONLY = process.env.ONLY;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9300 + (process.pid % 500)),
  name: `apread-${process.pid}`, shots: SHOTS });

// ---------------------------------------------------------------- thao tác như người dùng
const J = JSON.stringify;
const by = (sel, text) => `[...document.querySelectorAll(${J(sel)})]`
  + `.find((e) => e.textContent.trim().startsWith(${J(text)}) && e.getBoundingClientRect().width > 0)`;
const spot = async (expr, what) => {
  if (!(await t.until(`!!(${expr})`, 8000))) throw new Error("không thấy: " + what);
  return t.ev(`(() => { const el = ${expr}; el.scrollIntoView({ block: "center" });
    const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
};
const click = async (expr, what = expr) => { await t.click(...await spot(expr, what)); await sleep(250); };
const btn = (name) => click(by(".au-pane button, .au-first button", name), `nút ${name}`);
const fill = (sel, value) => t.ev(`(() => { const i = ${sel};
  const P = i.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(P.prototype, "value").set.call(i, ${J(value)});
  i.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
const text = (sel = ".au-pane") => t.ev(`document.querySelector(${J(sel)})?.innerText ?? ""`);
const acted = (k) => t.ev(`window.__act.filter((a) => a[0] === ${J(k)})`);
const sees = (word, ms = 5000) => t.until(`document.body.innerText.includes(${J(word)})`, ms);
const load = async (name, o = {}) => {
  reset(); Object.assign(S, STATES[name].api);
  const st = STATES[name], q = { ...st.q, ...o.q, theme: o.theme ?? "light", r: Math.random() };
  await t.P("Page.navigate", { url: `${B}/?${new URLSearchParams(q)}` });
  if (!(await t.until("window.ready === true && !!window.show", 20000))) throw new Error("gói không chạy: "
    + t.logs.join(" | "));
  if (!o.keep) {
    await t.ev(`sessionStorage.clear(); localStorage.clear();
      localStorage.setItem("p:uilang", ${J(J(o.lang ?? "vi"))}); 1`);
    return load(name, { ...o, keep: true });
  }
  await t.until(`document.documentElement.dataset.lang === ${J(o.lang ?? "vi")}`, 5000);
  await t.ev(`window.show(${J({ sel: st.sel, data: st.data, first: !!st.first })}); 1`);
  await t.until(`!!document.querySelector(".au-panel")`, 20000);
  await sleep(o.wait ?? 450);
  if (st.go && !o.still) { await st.go(); await sleep(300); }
};

// ---------------------------------------------------------------- mọi trạng thái, mọi bề rộng
// Chữ của người dùng (tên việc, kết quả, tên việc của nhóm trong nhãn của sơ đồ Orchestra) giữ nguyên ngôn ngữ của họ:
// chỉ xét chữ của giao diện.
const CHECK = `(() => {
  const box = document.querySelector(".au-panel").getBoundingClientRect(), W = innerWidth, out = [], raw = [],
    small = [];
  const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const inScroll = (e) => { for (let p = e.parentElement; p; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth
      && !p.matches(".au-db,.au-first")) return true; }
    return false; };
  for (const e of document.querySelectorAll(".au-panel *")) {
    if (!seen(e)) continue;
    const b = e.getBoundingClientRect();
    // .et-run: khối trong suốt mang núm của thanh nỗ lực, phần thò ra đã bị cắt (effort() đo khung không trượt ngang).
    if ((b.right > Math.min(box.right, W) + 1 || b.left < box.left - 1) && !inScroll(e) && !e.closest("svg,.et-run")) {
      out.push(e.className?.toString?.() || e.tagName);
    }
    // Đầu cột của bảng dùng chung với đoạn chat (cả ô là vùng chạm của nó), không phải của trang này.
    if (W < 700 && e.matches("button,a.btn,[role=switch]") && b.height < 36
      && !e.matches(".auj-lk,.au-lk,.au-bars *,.toggle,sup *,.md-th")) {
      small.push((e.className || e.tagName) + " " + Math.round(b.height));
    }
  }
  const w = document.createTreeWalker(document.querySelector(".au-panel"), NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const p = n.parentElement;
    if (seen(p) && !p.closest("[data-notr],.mdx,textarea,pre,h2,.au-ov")
      && /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i
      .test(n.textContent)) raw.push(n.textContent.trim());
  }
  for (const e of document.querySelectorAll(".au-panel [placeholder], .au-panel [aria-label]")) {
    for (const a of ["placeholder", "aria-label"]) if (/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i
      .test(e.getAttribute(a) ?? "") && !e.closest(".au-bars,.orc")) raw.push(a + ": " + e.getAttribute(a));
  }
  const db = document.querySelector(".au-db"), df = document.querySelector(".au-df");
  return { out: [...new Set(out)], raw, small: [...new Set(small)], wide: document.documentElement.scrollWidth - W,
    foot: df && df.getBoundingClientRect().bottom > innerHeight + 1, over: db && df
      && db.getBoundingClientRect().bottom > df.getBoundingClientRect().top + 5 };
})()`;
async function look() {
  for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) {
    await t.size(w, h, w < 700);
    for (const [theme, lang] of [["light", "vi"], ["dark", "vi"], ["light", "en"]]) {
      if (theme === "dark" && w === 1024) continue;
      for (const name of Object.keys(STATES)) {
        if ((ONLY && !name.includes(ONLY)) || (lang === "en" && STATES[name].vi)) continue;
        try { await load(name, { theme, lang }); } catch (e) {
          ok(false, `${name}-${w} ${theme} ${lang}: ${e.message}`, await text().catch(() => ""));
          continue;
        }
        const r = await t.ev(CHECK), tag = `${name}-${w}${theme === "dark" ? "-toi" : ""}${lang === "en" ? "-en" : ""}`;
        ok(!r.out.length && r.wide <= 0 && !r.foot && !r.over, `· ${tag}: không gì tràn, không gì che nhau`, r);
        ok(!r.small.length, `· ${tag}: nút chạm được`, r.small);
        if (lang === "en") ok(!r.raw.length, `· ${tag}: đủ tiếng Anh`, r.raw);
        if (SHOTS) await t.shot(tag);
      }
    }
    console.log(`  đã xem mọi trạng thái ở ${w}px`);
  }
  await t.size(1440, 900, false);
}

// ---------------------------------------------------------------- hành vi
const sent = (m, p) => S.sent.filter((x) => x.m === m && x.p === p).map((x) => x.j);
const said = () => t.ev("window.__say.join(' | ')");
// Hai cú bấm thật luôn là hai tác vụ riêng của trình duyệt.
const PAUSE = "await new Promise((y) => setTimeout(y))";
const twice = (name) => t.ev(`(async () => { const b = ${by(".au-pane button", name)}; b.click(); ${PAUSE}; b.click();
  return 1; })()`);
const box = (sel) => `document.querySelector(${J(sel)})`;

async function results() {
  await load("02-ket-qua");
  const shown = await text();
  ok(shown.split("FPT giữ xu hướng tăng, VNM đi ngang.").length === 2, "câu đầu làm tiêu đề, không lặp lại bên dưới",
    shown);
  ok(await t.ev(`getComputedStyle(document.querySelector(".auj-md td:nth-child(2)")).textAlign`) === "right"
    && await t.ev(`getComputedStyle(document.querySelector(".auj-md td")).textAlign`) === "left",
      "cột số canh phải, cột tên canh trái");
  await twice("Chạy lại");
  ok(J(await acted("run")) === J([["run", "stock"]]), "bấm đúp Chạy lại chỉ gửi một lần", await acted("run"));
  await btn("Hỏi tiếp");
  ok((await acted("openChat"))[0]?.[1] === "r-stock", "Hỏi tiếp mở đoạn chat của kết quả");
  await load("02g-co-doan-chat");
  const slim = await text();
  ok(!slim.includes("FPT giữ") && slim.includes("Kết quả nằm trong đoạn chat"),
    "lần có đoạn chat: không chép lại chữ kết quả, chỉ đường tới đoạn chat", slim);
  await btn("Mở đoạn chat kết quả");
  ok((await acted("openChat"))[0]?.[1] === "r-stock", "mở đúng đoạn chat của lần đó");
  await load("02e-loi-ke");
  const told = await text();
  ok(!told.includes("Mình sẽ") && told.includes("Nhóm 1")
    && told.indexOf("Nhóm 1") < told.indexOf("Các bước đã làm"),
    "lời model kể từng bước không đứng trước kết quả, chỉ còn một dòng ở dưới", told);
  await fold();
  const open = await text();
  ok(TOLD.every((x) => open.includes(x)), "mở dòng đó thì đọc được đủ lời kể", open);
  await load("09-trinh-bay");
  await btn("PowerPoint"); await sleep(300);
  ok(J(sent("POST", "/api/artifacts/pptx")) === J([{ run: "r-deck", identifier: "deck" }]),
    "tải PowerPoint đúng bản trình bày", S.sent);
  ok((await said()).includes("Đã tải tệp PowerPoint"), "tải xong thì báo", await said());
  await click(box(".auj-out>button"), "thẻ sản phẩm");
  ok(J((await acted("openChat"))[0]) === J(["openChat", "r-deck", "deck"]), "thẻ sản phẩm mở đúng artifact",
    await acted("openChat"));
}

async function failed() {
  await load("04-loi");
  const x = await text();
  ok(x.includes("Đã tự thử lại") && x.includes("Chưa gửi hay sửa gì") && !x.includes("tránh làm hai lần"),
    "lần lỗi chưa làm gì ra ngoài thì nói rõ là chưa", x);
  await btn("Bỏ qua");
  ok((await acted("read"))[0]?.[1]?.[0] === "r-deps" && (await acted("settled"))[0]?.[1] === "r-deps",
    "Bỏ qua: đánh dấu đã đọc rồi sang mục kế", [await acted("read"), await acted("settled")]);
  await load("04b-loi-dang-nhap");
  const y = await text();
  ok(y.includes("Gmail") && y.includes("tránh làm hai lần"),
    "đã gửi thư ra ngoài thì nói đã làm gì, không tự chạy lại", y);
  ok(!(await t.ev(`!!${by(".au-df button", "Chạy lại")}`)), "phiên hết hạn: không mời chạy lại");
  await btn("Đăng nhập lại");
  ok((await t.ev("window.__open"))[0] === "Providers", "Đăng nhập lại mở đúng chỗ trong Cài đặt");
}

async function decide() {
  await load("08d-sua-viec");
  await fill(box("textarea.auj-src"), "Chỉ trả lời chị Hạnh.");
  // Bấm đúp, rồi mục kế mở ra dưới con trỏ và bị bấm tiếp ngay: chỉ mục đầu được duyệt.
  await t.ev(`(async () => {
    const yes = () => document.querySelector(".au-df .btn.dark"), b = yes(); b.click(); ${PAUSE}; b.click();
    while (!window.__act.some((a) => a[0] === "settled")) await new Promise((y) => setTimeout(y, 5));
    window.show(${J({ ...STATES["07-duyet-skill"] })});
    while (!document.querySelector("h2")?.textContent.includes("skill")) await new Promise((y) => setTimeout(y, 5));
    yes().click(); await new Promise((y) => setTimeout(y, 200)); return 1; })()`);
  const d = sent("POST", "/api/autopilot/proposals");
  ok(d.length === 1 && d[0].id === "p-action" && d[0].edits.instructions === "Chỉ trả lời chị Hạnh.",
    "duyệt đúng một mục, kèm chữ đã sửa", d);
  ok(J((await acted("settled"))[0]) === J(["settled", "p-action", "r-act"]), "duyệt xong thì mở lượt vừa chạy",
    await acted("settled"));
  await sleep(400);
  await btn("Tạo skill");
  await sleep(300);
  ok(sent("POST", "/api/autopilot/proposals")[1]?.id === "p-skill", "một nhịp sau thì mục kế quyết được");
  await load("37b-duyet-cong-cu");
  S.decide = { proposal: { ...P.tool, status: "failed", result: "Không có tệp này." } };
  await btn("Gửi"); await sleep(400);
  ok((await said()).includes("Chưa gửi được") && await t.ev(`!${by(".au-df button", "Bỏ")}.disabled`),
    "công cụ báo lỗi: nói chưa gửi được, các nút dùng lại được", await said());

  await load("42-giu-thu");
  const mail = await text();
  ok(["minh.tran@congty-rat-dai-ten.example.com", "ke-toan@example.com", "Báo giá bộ ấm men lam", "1.250.000 đ",
    "bao-gia-thang-1.pdf"].every((x) => mail.includes(x)),
    "thư đang giữ: đủ người nhận, tiêu đề, nội dung, tệp kèm", mail);
  await btn("Sửa");
  await fill(`document.querySelector(".au-pane textarea")`, "Chào anh Minh, giá mới là 1.200.000 đ.");
  await twice("Gửi"); await sleep(400);
  const go = sent("POST", "/api/autopilot/proposals"), args = go[0]?.edits?.input?.tools?.[0];
  ok(go.length === 1 && args?.tool_slug === "GMAIL_SEND_EMAIL" && "seen" in go[0]
    && args.arguments.body === "Chào anh Minh, giá mới là 1.200.000 đ."
    && args.arguments.subject === "Báo giá bộ ấm men lam", "sửa rồi gửi, bấm đúp: một yêu cầu, đúng chữ vừa sửa", go);
  await load("42-giu-thu");
  await btn("Bỏ"); await sleep(400);
  ok(sent("POST", "/api/autopilot/proposals")[0]?.decision === "reject", "Bỏ: không gửi", S.sent);
  await load("42c-khong-ro");
  ok((await text()).includes("Không rõ đã gửi chưa") && await t.ev(`!!${by(".au-df button", "Gửi lại")}`),
    "không rõ đã gửi: nói thẳng, chỉ gửi lại khi người dùng bấm", await text());

  await load("43b-duoc-bam");
  await click(by(".auj-act button", "Gỡ"), "Bỏ quyền bấm"); await sleep(300);
  ok(await t.ev(`!document.querySelector(".au-panel").innerText.includes("shopee.vn")`), "bỏ quyền bấm trên một trang");
}

async function waiting() {
  await load("05-cho-chrome");
  await twice("Chạy luôn, không cần Chrome"); await sleep(500);
  ok(J(sent("POST", "/api/tasks/flight/run")) === J([{ without: "chrome" }]),
    "chạy luôn không cần Chrome, gửi một lần", S.sent);
  ok(J((await acted("settled"))[0]) === J(["settled", "wait_flight", "r-new"]), "mở lượt vừa chạy",
    await acted("settled"));
  await load("05-cho-chrome");
  await btn("Bỏ lần này"); await sleep(400);
  ok(J(sent("POST", "/api/tasks/flight/run")) === J([{ skip: true }]), "bỏ lần này", S.sent);
  await load("06-dang-nhap");
  await btn("Đổi sang Tự động"); await sleep(400);
  ok(sent("PATCH", "/api/tasks/mail").length === 1, "đăng nhập lại: đổi việc sang Tự động", S.sent);
}

async function sheet() {
  await load("12-mot-viec");
  await row(0);
  await fill(box(".auj-ed textarea"), "Chỉ tra giá FPT.");
  ok(await sees("Lưu thay đổi") && !(await t.ev(`!!${by(".au-df button", "Chạy ngay")}`)),
    "sửa thì hàng nút thành Lưu thay đổi");
  await load("12-mot-viec", { keep: true });
  ok(await sees("Đã mở lại phần bạn đang gõ dở.") && (await text()).includes("Chỉ tra giá FPT."),
    "đi khỏi rồi quay lại còn chữ", await text());
  await fill(box(".auj-ttl"), "");
  await btn("Lưu thay đổi"); await sleep(300);
  ok(!sent("PATCH", "/api/tasks/stock").length && (await said()).includes("Hãy đặt tên cho việc."),
    "xóa trống tên: nút vẫn bấm được và nói thiếu gì", await said());
  await fill(box(".auj-ttl"), T.stock.title);
  await row(1); await chip(1);
  await fill(box(".auj-date"), "");
  await btn("Lưu thay đổi"); await sleep(300);
  ok(!sent("PATCH", "/api/tasks/stock").length && (await said()).includes("chọn ngày và giờ"),
    "để trống ngày thì chưa lưu", await said());
  await chip(5);
  await btn("Lưu thay đổi"); await sleep(400);
  const [b] = sent("PATCH", "/api/tasks/stock");
  ok(b?.schedule.kind === "weekly" && b.prompt === "Chỉ tra giá FPT." && b.effort === "auto",
    "lưu đúng lịch và chữ mới", b);
  ok(await sees("Chạy ngay") && !(await text()).includes("gõ dở"), "lưu xong thì hết phần dở");
  await load("12-mot-viec");
  await click(box(".auj-swl .toggle"), "công tắc");
  ok((await acted("flip")).length === 1, "công tắc tạm dừng việc");
}

/** Mức nỗ lực của việc là của riêng việc, không đụng mức người dùng đặt cho khung chat. */
async function effort() {
  await load("12c-sua-model");
  const mine = "JSON.stringify(Object.entries(localStorage).filter(([k]) => /effort/i.test(k)))",
    before = await t.ev(mine);
  await click(box(".auj-eff [role=slider]"), "thanh nỗ lực");
  await t.key("ArrowRight"); await sleep(300);
  await btn("Lưu thay đổi"); await sleep(400);
  const [b] = sent("PATCH", "/api/tasks/stock");
  ok(b && b.effort !== "auto", "kéo thanh nỗ lực thì lưu vào việc", b);
  ok(await t.ev(mine) === before && !sent("PUT", "/api/prefs").length, "mức của khung chat giữ nguyên");
  // Model có nhiều mức nhất (Ultra): khung bên hẹp hơn menu của ô soạn, tên mức vẫn không được đè nhau.
  for (const [w, h] of [[1440, 900], [1180, 800], [1024, 768], [390, 844], [360, 740]]) {
    await t.size(w, h, w < 700);
    await load("12c2-muc-ultra");
    await t.until("document.querySelector('.auj-eff .et-names')");
    const n = await t.ev(`[...document.querySelectorAll(".auj-eff .et-names span")].map((e) => {
      const b = e.getBoundingClientRect(); return [e.textContent, Math.round(b.left), Math.round(b.right)]; })`);
    ok(n.length === 7 && n[6][0] === "Ultra" && n.every((x, i) => !i || x[1] >= n[i - 1][2] + 2)
      && n[0][1] >= 0 && n[6][2] <= w, `${w}px: bảy mức hiện trọn, tên không đè nhau`, n);
    const drift = await t.ev(`(() => { const d = document.querySelector(".au-db"); d.scrollLeft = 99;
      return [d.scrollLeft, d.scrollWidth - d.clientWidth]; })()`);
    ok(drift.every((x) => x === 0), `${w}px: núm ở mức cuối không làm khung trượt ngang`, drift);
  }
  await t.size(1440, 900);
}

async function create() {
  await load("20-viec-moi");
  await plan();
  ok(await t.ev(`document.querySelectorAll(".auj-wk>div").length`) === 7 && (await text()).includes("Hỏi bạn trước")
    && (await text()).includes("Lần đầu"), "kế hoạch có bảy ngày tới và chỗ phải hỏi trước", await text());
  await load("20-viec-moi", { keep: true });
  ok(await sees("Đã mở lại phần bạn đang gõ dở."), "kế hoạch chưa tạo vẫn còn khi quay lại");
  await twice("Tạo và chạy thử"); await sleep(600);
  ok(sent("POST", "/api/tasks").length === 1 && sent("POST", "/api/tasks/moi/run").length === 1,
    "tạo và chạy thử, đúng một lần", S.sent);
  ok(J((await acted("made"))[0]) === J(["made", "moi", true]), "trang được báo việc mới đang chạy",
    await acted("made"));
  await load("22-ke-hoach-thieu");
  const x = await text();
  ok(x.includes("Chưa model nào trả lời") && x.includes("chưa xác minh") && x.includes("Quản trị viên chưa cho phép"),
    "thiếu gì thì nói đúng chỗ đó", x);
  await btn("Viết lại");
  ok((await t.ev(`${box(".auj-wr textarea")}.value`)).startsWith("8h30"), "Viết lại còn nguyên câu đã gõ");
  // Chưa đủ thì nút vẫn bấm được: nói thiếu gì, con trỏ ở đúng ô, chưa gửi gì.
  const lacks = async (word, at, name = "Lên lịch") => {
    await t.ev("document.activeElement?.blur(); 1");
    await btn(name);
    const says = await t.ev(`document.querySelector(".au-meta")?.textContent`);
    ok(says === word && await t.ev(`!!document.activeElement?.matches(${J(at)})`)
      && !sent("POST", "/api/tasks").length, `${name}: “${word}”, con trỏ ở ô đó`,
      [says, await t.ev("document.activeElement?.outerHTML.slice(0, 120)")]);
  };
  await fill(box(".auj-wr textarea"), "");
  await btn("Tự điền từng mục");
  await lacks("Hãy đặt tên cho việc.", ".auj-ttl");
  await lacks("Hãy đặt tên cho việc.", ".auj-ttl", "Tạo và chạy thử");
  await fill(box(".auj-ttl"), "Bản tin sáng");
  await lacks("Hãy viết việc cần làm.", ".auj-ed textarea");
  await fill(box(".auj-ed textarea"), "Tóm tắt tin công nghệ.");
  await row(1); await chip(1);
  await fill(box(".auj-ed .auj-date"), "");
  await lacks("Hãy chọn ngày và giờ chạy.", ".auj-ed input", "Hẹn giờ");
  await chip(2);
  await btn("Lên lịch"); await sleep(400);
  ok(sent("POST", "/api/tasks").length === 1, "đủ tên và việc cần làm thì tạo được", S.sent);
}

async function live() {
  await load("03-dang-chay");
  await fill(box(".auj-say input"), "Chỉ cần 20 đơn đầu.");
  await t.ev(`(async () => { const f = ${box(".auj-say")}; f.requestSubmit(); ${PAUSE}; f.requestSubmit(); return 1; })()`);
  await sleep(400);
  ok(J(sent("POST", "/api/runs/r-shopee")) === J([{ text: "Chỉ cần 20 đơn đầu." }]),
    "nhắn thêm cho việc đang chạy, gửi một lần", S.sent);
  ok(await t.ev(`${box(".auj-say input")}.value`) === "", "gửi được thì ô trống lại");
  await btn("Dừng");
  ok((await acted("stop"))[0]?.[1] === "r-shopee", "dừng được");
}

/** Bảng chọn giờ nằm trọn trong màn hình, không bị khung đọc cắt; Esc chỉ đóng bảng này. */
async function clockPick() {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    await t.size(w, h, w < 700);
    await load("12-mot-viec");
    await row(1); await chip(3);
    await click(box(".auj-ed .tpk input"), "ô giờ"); await sleep(300);
    const seen = `(() => { const p = document.querySelector(".tpk-pop"); if (!p) return null;
      const r = p.getBoundingClientRect(); return { r: [r.left, r.top, r.right, r.bottom],
        top: !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(".tpk-pop") }; })()`;
    const v = await t.ev(seen);
    ok(v?.top && v.r[0] >= 0 && v.r[1] >= 0 && v.r[2] <= w && v.r[3] <= h, `${w}px: bảng chọn giờ hiện trọn`, v);
    await t.key("Escape", "Escape", 27); await sleep(250);
    ok(!(await t.ev(seen)) && await t.ev(`!!${box(".auj-ed")}`), `${w}px: Esc đóng bảng giờ, ô sửa vẫn mở`);
  }
  await t.size(1440, 900, false);
}

const PARTS = process.env.NOLOOK ? [results, failed, decide, waiting, sheet, clockPick, effort, create, live]
  : process.env.ONLY
  || process.env.LOOK ? [look] : [results, failed, decide, waiting, sheet, clockPick, effort, create, live, look];
try {
  for (const f of PARTS) {
    try { await f(); } catch (e) { ok(false, `${f.name}: ${e.message}`, t.logs); }
  }
  ok(!t.logs.length, "không lỗi JavaScript nào", t.logs);
} finally {
  t.close(); server.close(); bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
