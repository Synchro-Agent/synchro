// Sửa trực quan trên tệp HTML, SVG và CSS: đổi đúng đoạn người dùng đổi, mọi byte khác giữ nguyên, hoàn tác trả lại
// đúng tệp ban đầu.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { loadTs } from "../lib/ts.mjs";
import { memory, MODS, picker, project, short } from "../lib/visualedit.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  if (!c || !/^\s/.test(n)) console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 700));
};
const V = short(await loadTs(MODS)), pick = picker(V);
const { plan } = V.edit, { splice } = V.text;
const run = (files, p, op, page) => {
  const pr = { files, ...(page ? { page } : {}) }, r = plan(pr, p, op);
  if (r.ask) return { ask: r.ask };
  const out = Object.fromEntries(files.map((f) => [f.path, f.text]));
  for (const f of files) out[f.path] = splice(f.text, r.edits.filter((e) => e.path === f.path));
  return { out, via: r.via, edits: r.edits };
};
/** Phần khác nhau giữa hai bản: [chỗ bắt đầu, đoạn cũ, đoạn mới]. */
const diff = (a, b) => {
  let i = 0, j = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return [i, a.slice(i, a.length - j), b.slice(i, b.length - j)];
};

console.log("— mọi tệp HTML và SVG có trong repo: đổi chữ và kiểu, phần còn lại không xê dịch");
{
  const list = execFileSync("git", ["ls-files", "*.html", "*.svg"], { encoding: "utf8" }).trim().split("\n")
    .map((p) => ({ path: p.split("/").pop(), text: readFileSync(p, "utf8") })).filter((f) => f.text.length < 4e5);
  // Cùng tệp đó khi được lưu trên máy khác: xuống dòng kiểu CRLF, thụt bằng tab, và bản nén một dòng.
  const alt = list.flatMap((f) => [f, { ...f, text: f.text.replace(/\r?\n/g, "\r\n").replace(/^ {2}/gm, "\t") },
    { ...f, text: f.text.replace(/>\s*\n\s*</g, "><") }]);
  let done = 0, bad = 0, files = 0;
  for (const f of alt) {
    const t = V.source.treeOf(f);
    let used = 0;
    for (const e of t.all) {
      if (/^(?:html|head|title|style|script|noscript|textarea)$/i.test(e.name) || used > 24) continue;
      const bits = V.tree.seen(f.text, e), p = pick(f, e);
      if (bits.length) {
        used++; done++;
        const r = run([f], p, { k: "text", i: 0, value: `${p.texts[0]} mới <&> "x"` }, f.path);
        const back = r.out && V.source.treeOf({ path: f.path, text: r.out[f.path] }).all[t.all.indexOf(e)];
        const now = back && V.tree.bitText(r.out[f.path], V.tree.seen(r.out[f.path], back)[0]);
        const [at, was] = r.out ? diff(f.text, r.out[f.path]) : [-1, "?"];
        if (was !== "" || at < bits[0].from || at > bits[0].to || now !== `${p.texts[0]} mới <&> "x"`) {
          bad++;
          if (bad < 4) console.log("   ", f.path, e.name, r.ask, [at, was, now]);
        }
      }
      used++; done++;
      const r = run([f], p, { k: "style", prop: "letter-spacing", value: "1.5px" }, f.path);
      // Chỉ thêm, hoặc thay đúng giá trị letter-spacing đang có: không mất byte nào khác của bản cũ.
      const [, old, now] = r.out ? diff(f.text, r.out[f.path]) : [];
      // Trang dùng Tailwind thì đúng giá trị đó nằm trong một từ của class.
      const good = r.via?.how === "word" || /tracking-\[/.test(r.out?.[f.path] ?? "")
        ? /(?:^|[\s"-])(?:tracking-)?\[1\.5px\]$/.test(now ?? "")
        : /letter-spacing: ?1\.5px/.test(r.out?.[f.path] ?? "") && (!old || now === "1.5px");
      if (!good) {
        bad++;
        if (bad < 4) console.log("   ", f.path, e.name, r.ask, r.out && diff(f.text, r.out[f.path]));
      }
    }
    files++;
  }
  ok(files >= 60 && done > 1000 && !bad, `${files} bản của ${list.length} tệp, ${done} lần sửa`, { files, done, bad });
}

console.log("— dự án HTML và CSS thường");
{
  const files = project("plain"), page = files.find((f) => f.path === "index.html"), css = "css/site.css";
  const go = (find, op, dom) => run(files, pick(page, find, dom), op, "index.html");
  const only = (r, path, was, now) => r.out && files.every((f) => f.path === path || r.out[f.path] === f.text)
    && JSON.stringify(diff(files.find((f) => f.path === path).text, r.out[path]).slice(1)) === JSON.stringify([was,
      now]);
  let r = go((e) => e.name === "h1", { k: "text", i: 0, value: "Cà phê & bánh mì mỗi chiều" });
  ok(only(r, "index.html", "sáng", "chiều"), "đổi một từ: thực thể, dấu cách thừa và xuống dòng giữ nguyên", r.edits);
  r = go((e) => e.name === "p" && V.tree.lit(e, "class") === "lead", { k: "text", i: 1, value: "đến 23\u00a0giờ." });
  ok(only(r, "index.html", "2", "3"), "đoạn chữ thứ hai của phần tử có thẻ con", r.edits);
  r = go((e) => e.name === "p" && V.tree.lit(e, "class") === "lead", { k: "style", prop: "color", value: "#0f766e" });
  ok(only(r, "index.html", "333", "0f766e") && r.via.how === "inline", "màu đang ghi trong style: đổi tại đó", r);
  r = go((e) => V.tree.lit(e, "class") === "lead", { k: "style", prop: "font-size", value: "22px" });
  ok(only(r, css, "18", "22") && r.via.how === "rule" && r.via.name === ".lead", "lớp chỉ dùng một lần: đổi trong luật",
    r);
  r = go((e) => V.tree.lit(e, "class") === "lead", { k: "style", prop: "text-align", value: "center" });
  ok(only(r, css, "", ";\n\ttext-align: center") || only(r, css, "", "\ttext-align: center;\n")
    || r.out?.[css].includes("line-height: 1.6;\n\ttext-align: center\n}"),
      "thêm khai báo: xuống dòng và tab như khối đó", r.edits);
  const h2 = (e, s) => e.name === "h2" && s === "Bạc xỉu";
  r = go(h2, { k: "style", prop: "font-size", value: "24px" });
  ok(only(r, "index.html", "", " style=\"font-size: 24px\"") && r.via.how === "inline",
    "luật nhiều phần cùng dùng: chỉ đổi riêng phần này", r);
  r = go(h2, { k: "style", prop: "font-size", value: "24px", all: true });
  ok(only(r, css, "0", "4") && r.via.n === 3, "chọn mọi phần: đổi trong luật, báo đúng số phần", r);
  r = go((e) => e.name === "h1", { k: "style", prop: "font-size", value: "40px" }, { vw: 390 });
  ok(only(r, "index.html", "32", "40"), "màn hẹp: đổi đúng trong @media đang có hiệu lực", r.edits);
  r = go((e) => e.name === "h1", { k: "style", prop: "font-size", value: "52px" });
  ok(only(r, "index.html", "48", "52"), "màn rộng: luật ngoài @media", r.edits);
  r = go((e, s) => s === "Xem thực đơn", { k: "style", prop: "background-color", value: "#111111" });
  ok(r.out?.["index.html"].includes("class=\"btn\" style=\"background-color: #111111\" href")
    && r.out[css].includes("var(--accent)"), "lớp .btn dùng hai nơi: không đụng luật chung", r);
  r = go((e) => V.tree.lit(e, "id") === "last", { k: "style", prop: "margin-left", value: "12px" });
  ok(only(r, css, "8", "12") && r.out[css].includes("12px !important;"), "giữ !important", r);
  r = go((e) => e.name === "img", { k: "attr", name: "src", value: "img/mới & đẹp.jpg" });
  ok(only(r, "index.html", "img/quan.jpg", "\"img/mới &amp; đẹp.jpg\"") || r.out?.["index.html"].includes(
    "<img src=\"img/mới & đẹp.jpg\" alt=\"Góc quán\">"), "ảnh không có dấu nháy: thêm nháy", r.edits);
  r = go((e) => e.name === "img", { k: "attr", name: "alt", value: "Góc \"quen\"" });
  ok(r.out?.["index.html"].includes("alt=\"Góc &quot;quen&quot;\""), "dấu nháy trong thuộc tính được viết đúng",
    r.edits);
  r = go((e, s) => e.name === "li" && s.startsWith("Bạc"), { k: "move", to: 0 });
  const li = (s) => [...s.matchAll(/<h2>([^<]+)/g)].map((m) => m[1]).join();
  ok(r.out && li(r.out["index.html"]) === "Bạc xỉu,Đen đá,Trà đào" && r.out["index.html"].length === page.text.length,
    "đổi thứ tự: khoảng trắng giữa các phần đứng yên", r);
  r = go((e) => V.tree.lit(e, "id") === "last", { k: "dup" });
  ok(r.out && li(r.out["index.html"]) === "Đen đá,Bạc xỉu,Trà đào,Trà đào"
    && r.out["index.html"].match(/id="last"/g).length === 1, "nhân đôi: thụt dòng như cũ, id không lặp", r.edits);
  r = go((e) => e.name === "a", { k: "del" });
  ok(only(r, "index.html", "\t<a class=\"btn\" href=\"/menu.html\">Xem thực đơn</a>\n\t", "")
    || r.out?.["index.html"] === page.text.replace("\n\t\t<a class=\"btn\" href=\"/menu.html\">Xem thực đơn</a>", ""),
  "xóa: bỏ trọn dòng", r.edits);
  ok(go((e) => e.name === "h1", { k: "text", i: 0, value: "x" }, { same: 3 }).ask === "loop",
    "script nhân bản thẻ: không tự sửa");
  ok(go((e) => e.name === "h1", { k: "text", i: 0, value: "x" }, { at: 5 }).ask === "gone",
    "vị trí không có thẻ: không tự sửa");
  ok(go((e) => e.name === "h1", { k: "style", prop: "color", value: "red;} body{display:none" }).ask === "code",
    "giá trị không thoát ra khỏi khai báo");
  ok(JSON.stringify(V.edit.shared({ files, page: "index.html" }, pick(page, h2))) === JSON.stringify({ name: ".card h2",
    n: 3 }),
    "biết lớp dùng chung cho mấy phần", V.edit.shared({ files, page: "index.html" }, pick(page, h2)));
}

console.log("— trang Tailwind");
{
  const files = project("tailwind"), page = files[0];
  const go = (find, prop, value, dom) => {
    const r = run(files, pick(page, find, dom), { k: "style", prop, value }, "index.html");
    return r.out ? diff(page.text, r.out["index.html"]).slice(1).join("→") : r.ask;
  };
  const h1 = (e) => e.name === "h1";
  ok(go(h1, "font-size", "48px") === "6→5", "đổi đúng từ đang có hiệu lực ở màn rộng (md:text-6xl)",
    go(h1, "font-size", "48px"));
  ok(go(h1, "font-size", "30px", { vw: 390 }) === "4→3", "ở màn hẹp thì đổi từ gốc");
  ok(go(h1, "color", "#ff0000", { dark: true }) === "white→[#ff0000]", "nền tối: đổi từ dark:",
    go(h1, "color", "#ff0000", { dark: true }));
  ok(go(h1, "color", "#ff0000") === "slate-900→[#ff0000]", "màu lấy đúng từ màu, không nhầm cỡ chữ",
    go(h1, "color", "#ff0000"));
  ok(go((e) => e.name === "main", "padding-top", "40px") === "→ md:pt-10", "cạnh riêng thắng md:py-24",
    go((e) => e.name === "main", "padding-top", "40px"));
  ok(go(h1, "font-weight", "500") === "semibold→medium", "độ đậm");
  ok(go((e, s) => e.name === "div" && s === "Rõ", "border-radius", "24px") === "→3" || go((e, s) => e.name === "div"
    && s === "Rõ",
    "border-radius", "24px") === "x→3x", "bo góc", go((e, s) => e.name === "div" && s === "Rõ", "border-radius",
      "24px"));
  ok(go((e, s) => e.name === "div" && s === "Rõ", "padding", "13px") === "4→[13px]",
    "ngoài thang thì viết giá trị trong ngoặc vuông");
}

console.log("— hoàn tác, làm lại, và tệp bị sửa ở nơi khác");
{
  const files = project("plain"), m = memory(files, { page: "index.html" });
  const src = () => ({ path: "index.html", text: m.at.get("index.html") });
  const first = files.map((f) => f.text).join("\0"), all = () => files.map((f) => m.at.get(f.path)).join("\0");
  const e = new V.engine.Engine(m.store);
  const framed = src();
  e.frame(V.engine.sum(framed.text));
  // Mọi vị trí lấy từ lúc khung được dựng: các lần sửa sau phải tự dời.
  const p = (f) => pick(framed, f);
  const steps = [
    [(x) => x.name === "h1", { k: "text", i: 0, value: "Mộc" }], [(x) => x.name === "h1",
      { k: "style", prop: "font-size", value: "60px" }],
    [(x, s) => x.name === "h2" && s === "Trà đào", { k: "style", prop: "color", value: "#123456" }],
    [(x) => x.name === "a", { k: "text", i: 0, value: "Thực đơn hôm nay" }],
    [(x) => V.tree.lit(x, "class") === "lead", { k: "style", prop: "font-size", value: "20px" }],
  ];
  const shots = [all()];
  for (const [f, op] of steps) {
    const r = await e.apply(p(f), op);
    ok(r.ok, `  ${op.k}`, r); shots.push(all());
  }
  ok(new Set(shots).size === 6 && /Thực đơn hôm nay/.test(all()), "năm lần sửa liên tiếp từ một khung không nạp lại");
  let good = true;
  for (let i = 4; i >= 0; i--) { await e.undo(); good &&= all() === shots[i]; }
  ok(good && all() === first, "hoàn tác hết: đúng từng byte của tệp ban đầu");
  for (let i = 1; i <= 5; i++) { await e.redo(); good &&= all() === shots[i]; }
  ok(good, "làm lại hết: đúng từng bước");
  // Model chèn một đoạn ở đầu trang trong lúc đang chỉnh.
  m.at.set("index.html", m.at.get("index.html").replace("<body>", "<body>\n\t<nav>Mới</nav>"));
  for (let i = 0; i < 5; i++) await e.undo();
  ok(m.at.get("index.html") === files.find((f) => f.path === "index.html").text.replace("<body>",
    "<body>\n\t<nav>Mới</nav>"),
    "tệp bị sửa chỗ khác: hoàn tác vẫn đúng, phần của người khác giữ nguyên");
  await e.apply(pick(src(), (x) => x.name === "h1"), { k: "text", i: 0, value: "Lần nữa" });
  m.at.set("index.html", m.at.get("index.html").replace("Lần nữa", "Người khác viết"));
  const u = await e.undo();
  ok(!u.ok && u.error === "moved" && /Người khác viết/.test(m.at.get("index.html")), "đúng chỗ đó bị sửa: không đè lên",
    u);
}
{
  const files = project("plain"), m = memory(files, { page: "index.html" }),
    page = files.find((f) => f.path === "index.html");
  const e = new V.engine.Engine(m.store);
  e.frame(V.engine.sum(page.text));
  // Tệp đổi ngay giữa lúc đọc và lúc ghi.
  const write = m.store.write;
  let once = true;
  m.store.write = async (p, t, b) => {
    if (once) { once = false; m.at.set(p, m.at.get(p).replace("Xem thực đơn", "Xem menu")); }
    return write(p, t, b);
  };
  const r = await e.apply(pick(page, (x) => x.name === "h1"), { k: "text", i: 0, value: "Mộc" });
  ok(r.ok && /Xem menu/.test(m.at.get("index.html")) && />Mộc<\/h1>/.test(m.at.get("index.html")),
    "ghi trúng lúc người khác vừa ghi: đọc lại, tìm lại, giữ cả hai", r);
}

{
  // Trang do máy chủ dev dựng, phần này nằm y hệt ở hai tệp; rồi một tệp mất đi mà chưa ai báo cho bộ ghi.
  const text = "<main><p>Mở cửa từ 7 giờ.</p></main>\n", m = memory([{ path: "a.html", text }, { path: "b.html", text }], {});
  const e = new V.engine.Engine(m.store), p = { ...pick({ path: "a.html", text }, (x) => x.name === "p"), at: null };
  const op = { k: "text", i: 0, value: "Mở từ 5 giờ." }, load = m.store.load;
  let reads = 0;
  m.store.load = async (x) => { reads++; const pr = await load(x);
    return { ...pr, files: pr.files.filter((f) => m.at.has(f.path)) }; };
  const two = await e.apply(p, op);
  ok(two.ask && reads === 1 && m.at.get("a.html") === text, "hai tệp giống nhau: nhờ model, chỉ đọc một lần", [two, reads]);
  m.at.delete("b.html");
  const one = await e.apply(p, op);
  ok(one.ok && m.at.get("a.html") === text.replace("Mở cửa từ 7 giờ.", "Mở từ 5 giờ."),
    "bản đã đọc là bản cũ: đọc lại rồi tự ghi, không nhờ thừa", one);
}

console.log("— bộ slide, biến màu, và dữ liệu từ trang");
{
  const files = project("deck"), page = files[0];
  let r = run(files, pick(page, (e, s) => s === "12 tỷ"), { k: "style", prop: "font-size", value: "96px" },
    "index.html");
  ok(r.via?.name === ".big" && r.out["index.html"] === page.text.replace("120px", "96px"), "slide: luật dùng một lần",
    r);
  r = run(files, pick(page, (e, s) => e.name === "section" && s.startsWith("Lời")), { k: "move", to: 1 }, "index.html");
  ok(r.out && [...r.out["index.html"].matchAll(/<h2>([^<]+)/g)].map((m) =>
    m[1]).join() === "Mộc năm 2026,Lời mời,Doanh thu",
    "slide: đổi thứ tự", r);
}
{
  const files = [...project("plain"), ...project("react").map((f) => ({ ...f, path: `r/${f.path}` }))];
  const v = V.theme.vars({ files }), by = (n, dark = false) => v.find((x) => x.name === n && x.dark === dark);
  ok(by("--accent")?.kind === "color" && by("--accent", true)?.value === "#e08a5b" && by("--radius").kind === "radius"
    && by("--font-body").kind === "font" && by("--space").kind === "space" && by("--color-brand").kind === "color"
    && by("--primary").kind === "color", "đọc biến ở :root, [data-theme], .dark và @theme",
      v.map((x) => [x.name, x.kind, x.at]));
  const [e] = V.theme.setVars({ files }, [{ ...by("--primary", true), value: V.color.like(by("--primary", true).value,
    "#ffffff") }]);
  ok(e.text === "0 0% 100%" && files.find((f) => f.path === e.path).text.slice(e.from, e.to) === "210 40% 98%",
    "màu dạng ba số giữ nguyên dạng", e);
  ok(V.color.like("#B5532A", "#aa00ff") === "#AA00FF"
    && V.color.toHex(V.color.parseColor("oklch(0.62 0.19 259)")).startsWith("#"),
    "màu viết hoa giữ chữ hoa");
  ok(V.color.toHex(V.color.parseColor("hsl(210 40% 98%)")) === "#f8fafc"
    && V.color.toHex(V.color.parseColor("oklch(1 0 0)")) === "#ffffff",
    "đổi hsl và oklch ra mã màu", V.color.toHex(V.color.parseColor("hsl(210 40% 98%)")));
}
{
  const src = "<!doctype html><html><head><title>a</title></head><body>"
    + "<img src=\"/a.png\" srcset=\"/a.png 1x, /b.png 2x\">"
    + "<a href=\"//x.vn\">b</a><div style=\"background:url(/c.png)\">c</div></body></html>";
  const out = V.page.pageHtml(src, { head: "<script>1</script>", root: "/s/T/" });
  ok(out.includes("<head><script>1</script><title>") && out.includes("src=\"/s/T/a.png\"")
    && out.includes("srcset=\"/s/T/a.png 1x, /s/T/b.png 2x\"") && out.includes("href=\"//x.vn\"")
      && out.includes("url(/s/T/c.png)"),
  "bản để xem: script đầu tiên, địa chỉ gốc về đúng thư mục", out);
  ok([...out.matchAll(/<(\w+) data-sx-at="(\d+)"/g)].every((m) => src.startsWith(`<${m[1]}`, Number(m[2]))),
    "vị trí thẻ đúng", out);
}
{
  // Người dùng, nơi ghi và model chỉ thấy chữ trong tệp, không thấy địa chỉ tạm có chữ ký.
  const root = "/api/ws/site/KY/~web/", p = V.page.unroot({ tag: "a", html: `<a href="${root}menu.html">x</a>`,
    attrs: { href: `${root}menu.html`, class: "btn" }, inline: { "background-image": `url(${root}a.png)` } }, root);
  ok(p.html === '<a href="/menu.html">x</a>' && p.attrs.href === "/menu.html" && p.attrs.class === "btn"
    && p.inline["background-image"] === "url(/a.png)", "địa chỉ tạm trở về đúng chữ trong tệp", p);
}
{
  // Dạng viết gọn "font:" có cả cỡ và giãn dòng: danh sách phông chỉ lấy tên.
  const text = 'body{font:17px/1.6 "Inter",system-ui}h1{font:italic 500 2rem Lora,serif}button{font:inherit}'
    + "p{font:16px system-ui}small{font-family:Karla,sans-serif}";
  const got = V.theme.fonts({ files: [{ path: "a.css", text }] });
  ok(got.join("|") === '"Inter",system-ui|Lora,serif|Karla,sans-serif', "danh sách phông không lẫn cỡ chữ", got);
}
{
  const { parseMsg, parsePick } = V.protocol;
  ok(parseMsg({ t: "ready", rev: "a", w: 1280 }).w === 1280, "trang báo bề rộng thật của nội dung",
    parseMsg({ t: "ready", rev: "a", w: 1280 }));
  ok(parseMsg({ t: "write", path: "x" }) === null && parseMsg("x") === null && parsePick({ tag: "a b" }) === null
    && parseMsg({ t: "key", k: "rm" }) === null, "lời nhắn lạ từ trang bị bỏ");
  const p = parsePick({ tag: "P", cls: ["a", "b c", 3], texts: ["x".repeat(9000)], at: -1,
    css: { color: "red", cookie: "1" }, vw: 1e9 });
  ok(p.tag === "p" && p.cls.join() === "a" && p.texts[0].length === 4000 && p.at === null && !p.css.cookie
    && p.vw === 20000,
    "phần tử trang gửi ra được cắt gọn", p);
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
