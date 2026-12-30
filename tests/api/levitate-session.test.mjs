// Phần thuần của ô soạn Levitate (/code): lời dặn model của một lượt (chế độ, kiểu trả lời, nghiêm ngặt, lệnh /, luật
// dự án, lượt không có workspace), @ nhắc đến, dán nhiều dòng, hàng chờ tin nhắn gửi trong lúc agent đang làm (tin
// không bao giờ mất, không bao giờ thành lệnh dừng), làm gọn / xuất phiên,
// tệp ngữ cảnh dài, chép code block cuối, ước lượng ngữ cảnh;
// khung workspace (chạy code block bằng gì, Auto-Fix tối đa 3 lần, độ rộng khung, tên nhánh).
// Chạy không cần máy chủ: node tests/api/levitate-session.test.mjs
import { loadTs } from "../lib/ts.mjs";

const { "ui/codespace/compose": C, "ui/codespace/work": W, "shared/sessiontitle": S } =
  await loadTs(["ui/codespace/compose", "ui/codespace/work", "shared/sessiontitle"]);
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 400));
};

console.log("— lời dặn model");
{
  const base = { mode: "code", text: "sửa lỗi", style: "default" };
  const plain = C.systemFor(base);
  ok(!plain.includes(C.STRICT_SYS), "không nghiêm ngặt thì không dặn chỉ trả code");
  ok(C.systemFor({ ...base, strict: true }).includes(C.STRICT_SYS), "⌘↵ (nghiêm ngặt) dặn chỉ trả code block");
  ok(plain.includes(C.SECRET_NOTE), "lượt có workspace nhắc giữ nguyên khóa đã che");
  const review = C.systemFor({ ...base, text: "/review đoạn này" });
  ok(review.length > plain.length && C.slashSys("/review đoạn này"), "lệnh /review thêm lời dặn review");
  ok(!C.slashSys("/reviewer"), "chữ chỉ bắt đầu giống lệnh thì không tính là lệnh");
  ok(C.systemFor({ ...base, rule: "luôn dùng pnpm" }).includes("Luật dự án: luôn dùng pnpm"), "luật dự án vào lời dặn");
  ok(C.systemFor({ ...base, style: "explain" }).length > plain.length, "kiểu trả lời Giải thích thêm lời dặn");
  const auto = C.systemFor({ ...base, mode: "auto" });
  ok(auto.includes("Gợi ý giai đoạn mở đầu"), "chế độ Tự động gợi ý giai đoạn mở đầu");
  const noWs = C.systemFor({ ...base, noWs: true, ctx: [{ name: "a.ts", text: "const a = 1" }],
    snips: [{ file: "a.ts", name: "a", code: "const a = 1" }] });
  ok(noWs.includes(C.RULES_SYS) && noWs.includes("@Codebase") && noWs.includes("--- a.ts ---"),
    "không workspace: quy tắc code block, đoạn @Codebase, tệp ngữ cảnh", noWs.slice(0, 300));
  ok(!noWs.includes(C.SECRET_NOTE) && noWs.includes("<REDACTED_KEY_N>"),
    "không workspace vẫn nhắc khóa đã che một lần");
}

console.log("— luật dự án");
ok(C.ruleText({ preset: "custom", custom: "  dùng pnpm  " }) === "dùng pnpm", "luật tự viết bỏ khoảng trắng hai đầu");
ok(C.ruleText({ preset: "none", custom: "" }) === "", "không có luật");
ok(C.ruleText({ preset: "next", custom: "" }).includes("Next.js"), "bộ luật có sẵn");
ok(C.ruleLabel({ preset: "none", custom: "" }) === "Không có luật", "nhãn khi không có luật");

console.log("— nội dung tin");
{
  const u = C.userContent({ user: "Xem lỗi", hid: "Tìm nguyên nhân", atts: [{ name: "log", text: "Error: x" }] });
  ok(u.startsWith("Xem lỗi") && u.includes("Tìm nguyên nhân") && u.includes("[log]\nError: x"),
    "chữ, phần ẩn, đính kèm");
  ok(C.sentNote([{ name: "src", folder: true }, { name: "a.png" }]).includes(".synchro/uploads/src/, "),
    "tệp gửi kèm lượt trước: chỉ nhắc đường dẫn trong workspace");
  ok(C.sentNote([]) === "", "không có tệp thì không nhắc");
}

console.log("— @ nhắc đến");
{
  ok(C.mentionAt("xem @ap", 7)?.q === "ap" && C.mentionAt("xem @ap", 7)?.start === 4, "đang gõ @ap");
  ok(C.mentionAt("mail a@b", 8) === null, "@ giữa chữ (email) không phải nhắc đến");
  ok(C.mentionAt("@", 1)?.q === "", "@ đầu ô");
  const ctx = [
    { id: 1, name: "src/api.ts", text: "export function login() {}\nconst logout = async () => {}", size: 50,
      kind: "file" },
    { id: 2, name: "docs.example.com/x", text: "…", size: 1, kind: "doc" },
  ];
  const all = C.mentionItems("", ctx);
  const groups = new Set(all.map((x) => x.g));
  ok(["File", "Folder", "Codebase", "Docs"].every((g) => groups.has(g)), "@ trống: tệp, thư mục, codebase, tài liệu",
    [...groups]);
  ok(!all.some((x) => x.label === "docs.example.com/x"), "tài liệu từ link không hiện như tệp");
  const fns = C.mentionItems("log", ctx).filter((x) => x.g === "Hàm").map((x) => x.ins);
  ok(fns.includes("api.ts#login") && fns.includes("api.ts#logout"), "@Function tìm hàm trong tệp", fns);
  ok(!C.mentionItems("zzz", ctx).length, "không khớp gì thì không gợi ý");
  ok(C.mentionItems("", []).map((x) => x.g).join() === "Docs", "chưa có tệp: vẫn thêm được tài liệu");
  const r = C.insertMention("xem @ap rồi sửa", { q: "ap", start: 4 }, 7, "api.ts");
  ok(r.text === "xem @api.ts  rồi sửa" && r.caret === 12, "chèn nhắc đến, con trỏ sau chỗ chèn", r);
}

console.log("— lệnh / và tài liệu");
ok(C.slashItems("/re").map((x) => x.cmd).join() === "/review,/refactor", "gõ /re gợi ý /review và /refactor");
ok(C.slashItems("/compact").length === 1 && C.slashSys("/compact") === undefined,
  "bảng lệnh có /compact, gửi nguyên văn, không kèm lời dặn");
ok(!C.slashItems("xem /re").length && !C.slashItems("/review x").length, "chỉ gợi ý khi ô chỉ có một từ /");
ok(C.docName("docs.example.com/api") === "docs.example.com/api", "tên tài liệu từ link không có https");
ok(C.docName("https://x.dev/") === "x.dev", "trang gốc chỉ lấy tên miền");

console.log("— dán");
{
  ok(C.pasteAtt("a\nb\nc") === null, "đoạn ngắn để nguyên trong ô soạn");
  const trace = "Error: boom\n" + Array.from({ length: 20 }, (_, i) => `    at f${i} (a.js:${i}:1)`).join("\n");
  const t = C.pasteAtt(trace);
  ok(t?.k === "error" && t.name.includes("21 dòng") && t.pills?.length > 0,
    "stack trace dài thành thẻ lỗi kèm gợi ý", t);
  const obj = Object.fromEntries(Array.from({ length: 20 }, (_, i) => ["k" + i, i]));
  const json = C.pasteAtt(JSON.stringify(obj, null, 1));
  ok(json?.k === "paste" && json.name.startsWith("JSON"), "JSON dài thành thẻ JSON", json?.name);
  ok(C.errorAtt("a\nb\n").name.includes("2 dòng"), "log lỗi dán qua hộp riêng đếm đúng dòng");
  const at = new Date(2026, 0, 1, 9, 8, 7);
  ok(C.pastedName("image.png", "image/jpeg", at) === "anh-dan-090807.jpg", "ảnh dán đặt tên theo giờ");
  ok(C.pastedName("chup.png", "image/png", at) === "chup.png", "tệp có tên thật giữ nguyên tên");
}

console.log("— hàng chờ tin nhắn khi agent đang làm");
{
  const q = [
    { id: 1, text: "thêm test", mode: "steer" }, { id: 2, text: "thêm test", mode: "steer" },
    { id: 3, text: "sau đó deploy", mode: "later" },
  ];
  const d = C.steerDelivered(q, "thêm test");
  ok(d.length === 2 && d[0].id === 2, "máy chủ nhận một tin: bỏ đúng một tin trùng chữ", d);
  ok(C.steerDelivered(q, "khác") === q, "tin không có trong hàng chờ thì giữ nguyên");
  const after = C.afterDone(q, ["thêm test", "tin máy chủ trả lại"], 100);
  ok(after.every((x) => x.mode === "later") && after.length === 4, "lượt xong: mọi tin còn lại thành gửi sau", after);
  ok(after[3].text === "tin máy chủ trả lại" && after[3].id === 100, "tin máy chủ trả lại vào cuối hàng chờ");
  const ref = C.steerRefused(q, 1);
  ok(ref[0].mode === "later" && ref[1].mode === "steer" && ref.length === 3,
    "bị từ chối: tin thành gửi sau, không mất");
  ok(C.nextLater(q)?.id === 3 && C.nextLater(C.steerRefused(q, 1))?.id === 1, "tin gửi sau đầu tiên đi trước");
}

console.log("— phiên");
{
  const path = [
    { user: "Viết   hàm\nlogin", ai: "Đây:\n```ts\nconst a = 1;\n```\nvà\n```js\nlet b;\n```" },
    { user: "Giải thích", ai: "Không có code" },
  ];
  const md = C.exportText(path, "Levitate", (t) => t.toUpperCase());
  ok(md.includes("## Levitate") && md.includes("GIẢI THÍCH") && md.split("## Bạn").length === 3,
    "xuất .md đủ các lượt");
  ok(C.lastCode(path) === "let b;", "⌘⇧C chép code block cuối cùng", C.lastCode(path));
  ok(C.lastCode([{ user: "a", ai: "b" }]) === "", "không có code block thì không chép gì");
  const u = C.ctxUse({ hist: 100_000, files: 20_000, sys: 10_000, draft: 0 });
  ok(u.total === 130_000 && u.free === 0 && u.pct === 100, "vượt ngữ cảnh: còn trống 0, 100%", u);
  const wide = C.ctxUse({ hist: 100_000, files: 0, sys: 0, draft: 0 }, 1_000_000);
  ok(wide.max === 1_000_000 && wide.pct === 10 && wide.free === 900_000, "tính theo cửa sổ của model đang chọn", wide);
  ok(C.fmtK(950) === "950" && C.fmtK(1500) === "1.5k" && C.fmtK(2000) === "2k" && C.fmtK(128_000) === "128k", "số gọn");
}

console.log("— làm gọn phiên");
{
  const turn = (n) => ({ user: `câu ${n}`, ai: `trả lời ${n}` });
  const names = (a) => a.map((x) => x.user).join(",");
  const path = [1, 2, 3, 4, 5].map(turn);
  ok(C.histOf(path) !== path && names(C.histOf(path)) === names(path), "chưa làm gọn thì gửi đủ các lượt");
  ok(names(C.toSummarize(path)) === "câu 1,câu 2,câu 3", "tóm tắt phần đầu, hai lượt cuối gửi nguyên văn",
    names(C.toSummarize(path)));
  ok(!C.toSummarize(path.slice(0, 2)).length, "phiên ngắn thì chưa có gì để làm gọn");
  const sum = { user: "Làm gọn phiên", ai: "đã làm X", sum: true };
  const later = [...path, sum, turn(6)];
  ok(names(C.histOf(later)) === "Làm gọn phiên,câu 4,câu 5,câu 6",
    "sau khi làm gọn: bản tóm tắt, hai lượt ngay trước, rồi các lượt mới", names(C.histOf(later)));
  ok(later.length === 7, "hội thoại trên màn hình không mất lượt nào");
  ok(names(C.histOf([...path, { ...sum, ai: "" }])) === names(path), "chưa có bản tóm tắt thì vẫn gửi đủ như cũ");
  ok(names(C.toSummarize([...later, turn(7), turn(8)])) === "Làm gọn phiên,câu 4,câu 5,câu 6",
    "làm gọn lần nữa: bản tóm tắt cũ cũng được tóm tắt tiếp", names(C.toSummarize([...later, turn(7), turn(8)])));
  ok(!C.toSummarize([...path, sum]).length, "vừa làm gọn xong thì không làm lại");
  const long = C.transcript([{ user: "đầu" + "x".repeat(9000) + "cuối", ai: "ok" }], 8000);
  ok(long.includes("đầu") && long.includes("cuối") && long.length < 9000, "lượt dài bớt phần giữa, giữ đầu và cuối");
}

console.log("— tệp ngữ cảnh gửi tới đâu nói tới đó");
{
  const big = { name: "to.ts", text: Array.from({ length: 3000 }, (_, i) => `const dong${i + 1} = ${i};`).join("\n") };
  const small = { name: "nho.ts", text: "const a = 1;" };
  const at = (room) => C.fitFiles([big, small], room);
  ok(at(1_000_000).every((f) => !f.cut) && at(1_000_000)[0].text === big.text, "còn chỗ thì gửi cả tệp 3.000 dòng");
  const f = at(10_000);
  ok(!f[1].cut && f[1].text === small.text, "tệp ngắn luôn đi nguyên");
  ok(f[0].cut?.[1] === 3000 && f[0].text.split("\n").length === f[0].cut[0],
    "tệp dài: nói đúng số dòng đã gửi", f[0].cut);
  ok(f[0].text.endsWith(";") && f[0].text.length + f[1].text.length <= 10_000, "cắt ở cuối dòng, không quá chỗ");
  const sys = C.systemFor({ mode: "code", text: "đọc", style: "default", ctx: [big], room: 10_000 });
  ok(sys.includes(`dòng 1-${C.fitFiles([big], 10_000)[0].cut[0]} trên 3000`), "model cũng biết tệp bị cắt");
  ok(C.systemFor({ mode: "code", text: "đọc", style: "default", ctx: [big] }).includes("dong3000 ="),
    "chưa biết model nào thì tệp 3.000 dòng vẫn tới dòng cuối");
  ok(C.ctxRoom(1_000_000, 0) > C.ctxRoom(128_000, 0) && C.ctxRoom(128_000, 100_000) < C.ctxRoom(128_000, 0),
    "chỗ theo cửa sổ của model và phần hội thoại đã dùng");
}

console.log("— luồng hội thoại");
{
  const ai = "<!-- mode:plan -->\nKế hoạch\n<!-- mode:code -->\n<!-- mode:code -->\n```ts\nlet a = 1;\n```\n"
    + "<!-- mode:debug -->\n```py\nprint(1)\n```";
  ok(JSON.stringify(C.phasesOf(ai)) === '["plan","code","debug"]', "giai đoạn theo thứ tự, bỏ trùng liền kề",
    C.phasesOf(ai));
  ok(C.phasesOf("không có dấu").length === 0, "câu trả lời không có dấu giai đoạn");
  const b = C.blocksOf(ai);
  ok(b.length === 2 && b[0].lang === "ts" && b[0].code === "let a = 1;" && b[1].lang === "py",
    "code block đã đóng để so Diff", b);
  ok(C.blocksOf("```js\nchưa đóng").length === 0, "khối chưa đóng không tính");
  const full = "line1\nline2\nline3\nline4";
  const q = C.quoteAtt(full, "line2\nline3");
  ok(q.k === "quote" && q.name.endsWith("2-3") && q.text === "2: line2\n3: line3", "trích dẫn kèm số dòng", q);
  ok(C.quoteAtt(full, "line4").name.endsWith(" 4"), "một dòng thì ghi một số");
  const ie = C.inlineEdit("Rewrite: dùng const", "let a = 1");
  ok(ie.text === "Rewrite: dùng const" && ie.atts[0].text === "let a = 1" && ie.hid.includes("filepath"),
    "Inline Edit gửi câu nhờ, đoạn trích và lời dặn có đường dẫn để so Diff", ie);
  ok(C.fmtDur(0) === "0s" && C.fmtDur(12_400) === "12s" && C.fmtDur(185_000) === "3m 05s", "thời gian làm của lượt");
  ok(C.PAGE_TURNS >= 20, "luồng dài hiện dần theo trang");
}

console.log("— khung soạn / chạy thử và workspace");
{
  ok(W.tierOf("python", "print(1)") === "pyodide" && W.tierOf("html", "<p>") === "frame",
    "Python chạy Pyodide, HTML ở khung");
  ok(W.tierOf("js", "console.log(1)") === "frame", "JS thuần chạy ngay trong khung xem trước");
  ok(W.tierOf("js", "const fs = require('fs')") === "webcontainer"
    && W.tierOf("javascript", "import x from 'y'\nx()") === "webcontainer",
  "JS cần Node (require / import) chạy WebContainer");
  ok(!W.runnable("rust") && W.runnable("PY") && W.runnable("html"), "chỉ HTML, JS, Python có nút chạy");
  const p = W.panelFor({ lang: "html", code: "<b>x</b>", name: "a.html", run: true });
  ok(p.tab === "preview" && p.runnable, "Chạy thử mở thẳng thẻ Xem trước", p);
  ok(W.panelFor({ lang: "rust", code: "fn main(){}", name: "m.rs", run: true }).tab === "code",
    "khối không chạy được thì mở thẻ Mã dù bấm Chạy thử");
  const doc = W.previewDoc("js", "console.log('</script><b>')");
  ok(!doc.includes("console.log('</script>") && doc.includes("<\\/script"),
    "JS có </script> không phá khung xem trước");
  ok(W.previewDoc("html", "<p>hi</p>").endsWith("<p>hi</p>") && W.previewDoc("html", "").includes("nx:\"err\""),
    "HTML chạy nguyên, có móc báo lỗi cho Auto-Fix");
  const fp = W.fixPrompt("app.js", "TypeError: x", "let a");
  ok(fp.includes("TypeError: x") && fp.includes("let a") && fp.includes("app.js"),
    "lời nhờ sửa kèm lỗi, code và tên khối");
  const fixed = W.fixedPanel([{ lang: "js", code: "1" }, { lang: "md", code: "x" }, { lang: "python", code: "2" }], 2);
  ok(fixed?.code === "2" && fixed.fix === 2 && fixed.tab === "preview" && fixed.name === "fixed.py",
    "sửa xong: khối chạy được cuối cùng mở lại và chạy, đếm lần sửa", fixed);
  ok(W.fixedPanel([{ lang: "md", code: "x" }], 1) === null, "câu trả lời không có khối chạy được thì giữ khung cũ");
  ok(!W.autoFixAgain(undefined) && W.autoFixAgain(1) && W.autoFixAgain(2) && !W.autoFixAgain(W.MAX_FIX)
    && W.MAX_FIX === 3,
    "Auto-Fix tự chạy tiếp tới tối đa 3 lần, lần đầu do người dùng bấm");
  ok(W.clampPaneW(100, 1400) === 320 && W.clampPaneW(2000, 1400) === 1020 && W.clampPaneW(2000, 1400, 300) === 720,
    "khung bên phải không hẹp hơn 320px, luôn chừa 380px cho hội thoại và bảng tổng quan");
  ok(W.clampPaneW(560, 600) === 320, "màn hẹp: khung vẫn đủ 320px");
  ok(W.clampPaneW(900, 1024) === 512 && W.clampPaneW(400, 1024) === 400, "cửa sổ nhỏ: khung không quá nửa cửa sổ");
  // 2 giờ sáng ở Việt Nam vẫn là hôm trước theo giờ quốc tế: tên nhánh phải mang ngày của người dùng.
  process.env.TZ = "Asia/Ho_Chi_Minh";
  const d = new Date("2026-12-09T19:00:00Z");
  ok(W.branchDefault("team/", d) === "team/2026-12-10" && W.branchDefault("", d) === "synchro/2026-12-10",
    "tên nhánh gợi ý: tiền tố trong Cài đặt cộng ngày");
  ok(W.okBranch("feat/login-2") && !W.okBranch("a..b") && !W.okBranch("-x") && !W.okBranch("có dấu") && !W.okBranch(""),
    "tên nhánh hợp lệ theo đúng điều kiện của máy chủ");
  ok(W.repoShort("acme/web") === "web" && W.repoShort("solo") === "solo", "chip repo ghi tên gọn");
}

console.log("— tên phiên");
{
  const long = "Sửa lỗi phiên đăng nhập hết hạn sớm khi đồng hồ máy bị lệch so với máy chủ rồi viết thêm bài thử";
  const cut = S.sessionTitle(long);
  ok(S.sessionTitle("  Sửa   lỗi\nđăng nhập ") === "Sửa lỗi đăng nhập", "câu ngắn giữ nguyên, gộp khoảng trắng");
  ok(cut.length <= 80 && cut.endsWith("…") && long.startsWith(cut.slice(0, -1) + " "),
    "câu dài dừng ở cuối một từ và có dấu …", cut);
  ok(S.sessionTitle("một hai, ba bốn năm", 9) === "Một hai…", "không để dấu câu đứng trước dấu …",
    S.sessionTitle("một hai, ba bốn năm", 9));
  const url = S.sessionTitle("https://example.test/" + "a".repeat(200));
  ok(url.length <= 80 && url.endsWith("…"), "một từ dài hơn cả tên thì cắt trong từ đó", url);
  ok(S.sessionTitle("   ") === "", "câu trống cho tên trống");
  ok(S.sessionTitle("Hãy **sửa** lỗi `login`") === "Sửa lỗi login", "chọn chữ như tên đoạn chat",
    S.sessionTitle("Hãy **sửa** lỗi `login`"));
}

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
