// Mọi câu lỗi máy chủ trả về ở Kho kỹ năng, Connectors, Composio, Zapier và GitHub đều có bản tiếng Anh. Trước đây 50
// trong 170 câu hiện tiếng Việt giữa giao diện tiếng Anh. Đọc cây cú pháp để lấy đủ câu, kể cả câu ghép có biến; câu
// lỗi thêm sau mà quên bản dịch cũng bị bắt. Không cần máy chủ.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { VI } from "../lib/i18n-scan.mjs";
import { loadTs } from "../lib/ts.mjs";

const ts = createRequire(path.join(process.cwd(), "package.json"))("typescript");
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x));
};
const { "i18n-server": TR, "app/api/github/done/route": DONE } = await loadTs(
  ["i18n-server", "app/api/github/done/route"]);

const WHO = ["Thư viện chung của tổ chức", "Tài khoản của bạn"];
const NAMES = ["skillstore", "skillgen", "skillscan", "skillexport", "skillheal", "plugins", "plugjob", "claudedir",
  "repofetch", "safefetch", "connectors", "mcp", "mcpauth", "composio", "zapier", "ghlink", "ghrepos", "github"];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name))
    : e.name.endsWith(".ts") ? [path.join(d, e.name)] : []));
const FILES = [...NAMES.map((n) => `server/${n}.ts`),
  ...["skills", "skill-scan", "plugins", "connectors", "github"].flatMap((d) => walk(`app/api/${d}`))];

/** Mọi dạng của một câu: nhánh ?: và chuỗi lồng nhau được mở ra, biến thay bằng \u0001. */
function forms(n) {
  if (!n) return [];
  if (ts.isStringLiteralLike(n)) return [n.text];
  if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n)) return forms(n.expression);
  if (ts.isConditionalExpression(n)) return [...forms(n.whenTrue), ...forms(n.whenFalse)];
  if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return forms(n.left).flatMap((a) => forms(n.right).map((b) => a + b));
  }
  if (ts.isBinaryExpression(n) && /^(\?\?|\|\|)$/.test(n.operatorToken.getText())) {
    return [...forms(n.left), ...forms(n.right)];
  }
  if (!ts.isTemplateExpression(n)) return ["\u0001"];
  return n.templateSpans.reduce((acc, s) => acc.flatMap((a) => forms(s.expression).map((b) => a + b + s.literal.text)),
    [n.head.text]);
}
const found = new Map();
for (const file of FILES) {
  const src = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const line = (n) => src.getLineAndCharacterOfPosition(n.pos).line + 1;
  const take = (n) => {
    for (const t of forms(n)) if (VI.test(t)) found.set(t, `${file}:${line(n)}`);
  };
  const visit = (n) => {
    if (ts.isNewExpression(n) && /Error$|^FetchBlocked$|^TempFail$/.test(n.expression.getText())) {
      take(n.arguments?.[0]);
    }
    if (ts.isCallExpression(n) && /^(fail|bad|deny|noHost)$/.test(n.expression.getText())) take(n.arguments[0]);
    // Lưu ý kèm skill (xem trước, chi tiết skill) cũng là chữ người dùng đọc.
    if (ts.isCallExpression(n) && n.expression.getText() === "warnings.push") n.arguments.forEach(take);
    if (ts.isBinaryExpression(n) && n.left.getText() === "blocked") take(n.right);
    if (ts.isPropertyAssignment(n) && /^(error|message)$/.test(n.name.getText())) take(n.initializer);
    ts.forEachChild(n, visit);
  };
  visit(src);
}

console.log("1. Câu lỗi máy chủ của phần skill, connector, GitHub");
// Biến thử bằng số, chữ và tên có dấu chấm: luật dịch thường chỉ nhận đúng một kiểu.
const SAMPLES = ["7", "abc", "abc.def", "a-b/c", "7,5"];
const english = (t) => SAMPLES.some((v) => [t, ...WHO.map((w) => t.replace("\u0001", w))]
  .some((x) => !VI.test(TR.trOn(x.replaceAll("\u0001", v), "en"))));
found.set("SKILL.md nhắc tới \"\u0001\" nhưng gói không có file này", "server/skillstore.ts (missingRefs)");
found.set("Gói có script. Máy chủ chưa có nơi chạy code nên model chỉ đọc script như tài liệu, không chạy",
  "server/skillstore.ts (scriptNote)");
found.set("Không có skill nào cài được trong gói này: Đây là mẫu trống để tạo skill, không phải skill dùng được. "
  + "Skill quá lớn (30.0MB, tối đa 20MB).", "server/plugins.ts (nhiều lý do)");
const missing = [...found].filter(([t]) => !english(t));
ok(found.size > 150, `đọc được ${found.size} câu`);
ok(!missing.length, "câu nào cũng có bản tiếng Anh",
  missing.map(([t, at]) => `\n     ${at} ${t.replaceAll("\u0001", "{}")}`).join(""));

console.log("2. Trang sau khi kết nối GitHub theo ngôn ngữ của người dùng");
const page = async (qs, lang) => {
  const html = await (await DONE.GET(new Request(`http://x.test/api/github/done${qs}`))).text();
  const el = { textContent: "" }, root = { lang: "vi" }, store = { "p:uilang": JSON.stringify(lang) };
  const doc = { getElementById: () => el, documentElement: root };
  const mem = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  new Function("document", "localStorage", "window", "location", "setTimeout", js)(
    doc, mem, { close() {} }, {}, () => 0);
  return { text: el.textContent, lang: root.lang, sent: store["synchro:gh"] };
};
const denied = `?error=${encodeURIComponent("Bạn đã hủy đăng nhập.")}`;
ok(/^Đã kết nối GitHub/.test((await page("", "vi")).text), "tiếng Việt giữ nguyên");
const en = await page("", "en");
ok(!VI.test(en.text) && /GitHub/.test(en.text) && en.lang === "en", "tiếng Anh: đã kết nối", en.text);
ok(!VI.test((await page("?app=1", "en")).text), "tiếng Anh: mời quay lại ứng dụng");
const bad = await page(denied, "en");
ok(!VI.test(bad.text) && /GitHub/.test(bad.text), "tiếng Anh: kết nối hỏng, cả lý do", bad.text);
ok(/error/.test(bad.sent ?? ""), "vẫn báo kết quả cho tab Synchro", bad.sent);

console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
