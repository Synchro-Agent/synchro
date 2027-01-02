// Sửa trực quan trên React, Vue, Svelte: chỉ ghi khi còn đúng một chỗ khớp và giá trị là chữ có sẵn; còn lại phải nhờ
// model. Vị trí từng thẻ JSX được so với bộ phân tích của TypeScript trên toàn bộ mã giao diện của repo.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { memory, MODS, picker, project, short } from "../lib/visualedit.mjs";

const ts = createRequire(path.join(process.cwd(), "package.json"))("typescript");
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 700));
};
const V = short(await loadTs(MODS)), pick = picker(V);
const { splice } = V.text, { lit } = V.tree;

console.log("— vị trí thẻ JSX so với TypeScript");
{
  const list = execFileSync("git", ["ls-files", "*.tsx"], { encoding: "utf8" }).trim().split("\n");
  let tags = 0, bad = 0;
  for (const p of list) {
    const text = readFileSync(p, "utf8"), sf = ts.createSourceFile(p, text, ts.ScriptTarget.Latest, true,
      ts.ScriptKind.TSX);
    const want = [], row = (tag, n, open, shut) => `${tag.tagName.getText()} ${n.getStart()}-${open}-${shut}-${n.end}`;
    const visit = (n) => {
      if (ts.isJsxElement(n)) want.push(row(n.openingElement, n, n.openingElement.end, n.closingElement.getStart()));
      else if (ts.isJsxSelfClosingElement(n)) want.push(row(n, n, n.end, n.end));
      ts.forEachChild(n, visit);
    };
    visit(sf);
    const got = V.source.treeOf({ path: p, text }).all.map((e) => `${e.name} ${e.at}-${e.open}-${e.shut}-${e.end}`);
    const miss = want.filter((w) => !got.includes(w)), more = got.filter((g) => !want.includes(g));
    tags += want.length; bad += miss.length + more.length;
    if (miss.length + more.length) console.log("   ", p, "thiếu", miss.slice(0, 2), "thừa", more.slice(0, 2),
      miss.length, more.length);
  }
  ok(tags > 2000 && !bad, `${list.length} tệp, ${tags} thẻ: trùng hết`, { tags, bad });
}

const files = project("react"), app = files.find((f) => f.path === "src/App.tsx");
const run = (p, op, list = files, more = {}) => {
  const r = V.edit.plan({ files: list, ...more }, p, op);
  if (r.ask) return r;
  const out = Object.fromEntries(list.map((f) => [f.path, splice(f.text, r.edits.filter((e) => e.path === f.path))]));
  return { ...r, out };
};
const P = (find, dom) => ({ ...pick(app, find, dom), at: null });
/** Tệp đổi đúng một đoạn: chữ cũ thay bằng chữ mới, mọi tệp khác nguyên vẹn. */
const swapped = (r, file, was, now) => r.out && files.every((f) => r.out[f.path] === (f.path === file
  ? f.text.replace(was, now) : f.text))
  && r.out[file] !== files.find((f) => f.path === file).text;
const A = "src/App.tsx";

console.log("— chỗ chắc chắn: ghi thẳng");
{
  const h1 = (e) => e.name === "h1";
  // Lớp trên trang của module CSS đã bị đổi tên.
  const hero = { up: [{ tag: "section", id: "", cls: ["hero_hero__x1Y2z"], nth: 0, of: 5 },
    { tag: "main", id: "", cls: ["mx-auto", "max-w-4xl", "p-6"], nth: 0, of: 1 }] };
  let r = run(P(h1, hero), { k: "text", i: 0, value: "Đặt hàng trong một chạm" });
  ok(swapped(r, A, "một phút", "một chạm") && r.via.line === 19, "chữ trong thẻ", r);
  r = run(P(h1, hero), { k: "style", prop: "font-size", value: "48px" });
  ok(swapped(r, A, "text-4xl", "text-5xl") && r.via.how === "tw", "lớp Tailwind đổi một lấy một", r);
  r = run(P(h1, hero), { k: "style", prop: "color", value: "#0f766e" });
  ok(swapped(r, A, "text-slate-900", "text-[#0f766e]"), "màu", r);
  const p = (e) => e.name === "p" && V.tree.attr(e, "style");
  r = run(P(p, hero), { k: "style", prop: "color", value: "#111827" });
  ok(swapped(r, A, "#475569", "#111827") && r.via.how === "inline", "style={{…}}: giá trị là chuỗi", r);
  r = run(P(p, hero), { k: "style", prop: "margin-top", value: "20px" });
  ok(swapped(r, A, "marginTop: 12", "marginTop: \"20px\""), "style={{…}}: giá trị là số", r);
  r = run(P(p, hero), { k: "style", prop: "line-height", value: "1.8" });
  ok(swapped(r, A, "marginTop: 12 }", "marginTop: 12, lineHeight: \"1.8\" }"), "style={{…}}: thêm một khai báo", r);
  r = run(P(p, hero), { k: "text", i: 0, value: "Không cần tải ứng dụng & không cần thẻ {mới}." });
  ok(swapped(r, A, "không cần thẻ.", "không cần thẻ &#123;mới&#125;."), "chữ có dấu ngoặc nhọn được viết đúng", r);
  const sec = { cls: ["hero_hero__x1Y2z"] };
  r = run(P((e) => e.name === "section", sec), { k: "style", prop: "padding", value: "40px" });
  ok(swapped(r, "src/hero.module.css", "24px", "40px"), "module CSS: đổi trong tệp .module.css", r);
  r = run(P((e) => e.name === "section", sec), { k: "style", prop: "background-color", value: "#ffffff" });
  ok(swapped(r, "src/hero.module.css", "#f8fafc", "#ffffff"), "nền ghi bằng background: đổi tại đó", r);
  const btn = { texts: ["Thử ngay", "0"], cls: ["rounded-lg", "bg-blue-600", "px-4", "py-2", "text-white",
    "opacity-50"] };
  r = run(P((e) => e.name === "button", btn), { k: "style", prop: "background-color", value: "#16a34a" });
  ok(swapped(r, A, "bg-blue-600", "bg-[#16a34a]"), "lớp ghép bằng cn(…): đổi đúng chuỗi chứa nó", r);
  r = run(P((e) => e.name === "button", btn), { k: "text", i: 0, value: "Bắt đầu" });
  ok(swapped(r, A, "Thử ngay", "Bắt đầu"), "chữ đứng cạnh biểu thức", r);
  r = run(P((e) => lit(e, "classname") === "foot"), { k: "style", prop: "color", value: "#334155" });
  ok(swapped(r, "src/globals.css", "#64748b", "#334155") && r.via.name === ".foot", "lớp CSS thường dùng một lần", r);
  r = run(P((e) => lit(e, "classname") === "foot"), { k: "text", i: 1, value: "Huế" });
  ok(swapped(r, A, "Hà Nội", "Huế"), "đoạn chữ sau thẻ <br/>", r);
  r = run(P((e) => lit(e, "href") === "/b"), { k: "text", i: 0, value: "Liên hệ" });
  ok(r.out?.[A].includes("href=\"/a\">Xem thêm<") && r.out[A].includes("href=\"/b\">Liên hệ<"),
    "hai liên kết giống nhau, khác địa chỉ", r);
  r = run(P((e) => lit(e, "href") === "/b"), { k: "move", to: 0 });
  ok(r.out?.[A].indexOf("/b") < r.out?.[A].indexOf("/a\">"), "đổi thứ tự hai thẻ liền nhau", r);
}

console.log("— danh sách và dữ liệu");
{
  const li = (e) => lit(e, "classname") === "rounded-xl border p-4";
  let r = run(P(li, { nth: 1, of: 2 }), { k: "style", prop: "padding", value: "24px" });
  ok(swapped(r, A, "border p-4", "border p-6") && r.via.list, "một thẻ trong .map: đổi cả danh sách và nói rõ điều đó",
    r);
  r = run(P((e) => e.name === "h3", { texts: ["Gói 'lớn'"] }), { k: "text", i: 0, value: "Gói \"to\"" });
  ok(r.out?.["src/data.ts"].includes("name: \"Gói \\\"to\\\"\"") && r.out[A] === app.text, "chữ nằm trong mảng dữ liệu",
    r);
  ok(run(P(li), { k: "del" }).ask === "loop" && run(P(li), { k: "dup" }).ask === "loop",
    "xóa hay nhân đôi một thẻ sinh từ mảng: nhờ model");
}

console.log("— chỗ không chắc: không ghi, nhờ model");
{
  const h1 = (e) => e.name === "h1";
  ok(run(P((e) => lit(e, "classname") === "twice", { prev: "", next: "" }), { k: "text", i: 0, value: "x" }).ask,
    "không khớp anh em nào");
  const twin = [{ path: "a.tsx", text: "export const A = () => <p className=\"t\">Chào</p>;" },
    { path: "b.tsx", text: "export const B = () => <p className=\"t\">Chào</p>;" }];
  const tp = { ...pick(twin[0], (e) => e.name === "p"), at: null };
  ok(run(tp, { k: "text", i: 0, value: "x" }, twin).ask === "many", "hai tệp có thẻ giống hệt nhau",
    run(tp, { k: "text", i: 0, value: "x" }, twin));
  ok(run(tp, { k: "text", i: 0, value: "x" }, [twin[0]], { more: true }).ask === "big",
    "chưa đọc hết dự án: một chỗ khớp vẫn là chưa chắc");
  ok(run(P(h1, { texts: ["Chữ khác hẳn"] }), { k: "text", i: 0, value: "x" }).ask === "gone",
    "chữ trên trang không có trong mã");
  ok(run(P((e) => lit(e, "classname") === "note", { texts: ["Đã bấm", "nhiều", "lần"] }), { k: "del" }).ask === "part",
    "một vế của biểu thức: không cắt");
  ok(run(P((e) => e.name === "main"), { k: "del" }).ask === "part", "phần tử gốc của component: không cắt");
  const dyn = [{ path: "a.tsx", text: "export const A = ({ c, u }) => <img className=\"pic\" src={u} style={c} />;" }];
  const dp = { ...pick(dyn[0], (e) => e.name === "img", { attrs: { src: "/x.png" } }), at: null };
  ok(run(dp, { k: "attr", name: "src", value: "/y.png" }, dyn).ask === "code"
    && run(dp, { k: "style", prop: "color", value: "red" }, dyn).ask === "code",
    "địa chỉ và kiểu là biến: không ghi đè biến");
}

console.log("— Vue và Svelte");
{
  const vue = [{ path: "App.vue",
    text: "<template>\n  <main>\n    <h1 class=\"t\">Xin chào {{ name }}</h1>\n"
      + "    <li v-for=\"x in xs\" class=\"row\">{{ x }}</li>\n"
    + "    <p :class=\"c\">Cố định</p>\n  </main>\n</template>\n"
      + "<script setup>const xs = [\"<h1>\"]</script>\n<style scoped>\n.t { color: red; }\n</style>\n" }];
  const vp = (f, dom) => ({ ...pick(vue[0], f, dom), at: null, up: [{ tag: "main", id: "", cls: [], nth: 0, of: 1 },
    { tag: "div", id: "app", cls: [], nth: 0, of: 1 }] });
  let r = run(vp((e) => e.name === "h1", { texts: ["Xin chào An"], cls: ["t"] }), { k: "style", prop: "color",
    value: "#00ff00" }, vue);
  ok(r.out?.["App.vue"] === vue[0].text.replace("red", "#00ff00"), "Vue: luật trong <style scoped>", r);
  r = run(vp((e) => e.name === "p", { cls: ["x"] }), { k: "text", i: 0, value: "Đã đổi" }, vue);
  ok(r.out?.["App.vue"] === vue[0].text.replace("Cố định", "Đã đổi"), "Vue: chữ", r);
  const sv = [{ path: "App.svelte",
    text: "<script>let n = 1;</script>\n<h1 class=\"big\">Xin chào</h1>\n{#each xs as x}\n"
      + "<li>{x}</li>\n{/each}\n<style>.big { font-size: 40px }</style>\n" }];
  const sp = { ...pick(sv[0], (e) => e.name === "h1", { cls: ["big", "svelte-1abc"] }), at: null, next: "a" };
  r = run(sp, { k: "style", prop: "font-size", value: "44px" }, sv);
  ok(r.out?.["App.svelte"] === sv[0].text.replace("40px", "44px"), "Svelte: luật trong <style>", r);
}

console.log("— React có vị trí sẵn, và chuỗi sửa rồi hoàn tác");
{
  const one = [{ path: "app.jsx", text: app.text }], m = memory(one, { page: "app.jsx" });
  const e = new V.engine.Engine(m.store);
  e.frame(V.engine.sum(app.text));
  const p = (f, dom) => pick(app, f, dom);
  const a = await e.apply(p((x) => lit(x, "classname") === "twice" && x.up.kids.indexOf(x) === x.up.kids.length - 1),
    { k: "text", i: 0, value: "Khác nhau" });
  const b = await e.apply(p((x) => lit(x, "classname") === "rounded-xl border p-4", { same: 2 }),
    { k: "style", prop: "border-radius", value: "8px" });
  const now = m.at.get("app.jsx");
  ok(a.ok && b.ok && /Giống nhau<\/footer>\n\s+<footer className="twice">Khác nhau/.test(now)
    && now.includes("rounded-lg border p-4"),
    "thẻ giống hệt nhau vẫn đúng chỗ nhờ vị trí", [a, b]);
  await e.undo(); await e.undo();
  ok(m.at.get("app.jsx") === app.text, "hoàn tác về đúng từng byte");
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
