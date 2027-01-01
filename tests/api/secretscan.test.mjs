// Bộ quét bí mật dùng chung (shared/secretscan.ts): khóa thật bị chặn, giá trị .env lọt vào trang bị bắt ở mọi dạng, mã
// đã rút gọn và chuỗi băm không bị báo nhầm, bản chia sẻ không còn khóa nào. Tự chạy được, không cần máy chủ.
import fs from "node:fs";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 500));
};
const { "shared/secretscan": S, "ui/devtools": D } = await loadTs(["shared/secretscan", "ui/devtools"]);
const { "shared/shipprep": P } = await loadTs(["shared/shipprep"]);
const R = (n, a = "Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z") => a.repeat(9).slice(0, n);
const j = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (role) => `${j({ alg: "HS256", typ: "JWT" })}.${j({ role, iss: "supabase" })}.${R(43)}`;
const level = (t, env = []) => S.scanSecrets(t, env).map((h) => `${h.level}:${h.what}`);

console.log("1. Khóa của dịch vụ quen bị chặn, có dòng, giá trị che");
const KEYS = {
  openai: `sk-proj-${R(40)}`, stripe: `sk_live_${R(24)}`, aws: "AKIAIOSFODNN7EXAMPLE", github: `ghp_${R(36)}`,
  gitlab: `glpat-${R(20)}`, slack: `xoxb-1234567890-${R(20)}`, google: `AIza${R(35)}`, npm: `npm_${R(36)}`,
  sendgrid: `SG.${R(22)}.${R(43)}`, telegram: `123456789:AA${R(33)}`, huggingface: `hf_${R(34)}`,
};
for (const [k, v] of Object.entries(KEYS)) {
  const h = S.scanSecrets(`const a = 1;\nconst b = 2;\nfetch(u,{headers:{k:"${v}"}})`);
  ok(h.length === 1 && h[0].level === "block" && h[0].what === k && h[0].line === 3 && !v.slice(6).includes(h[0].mask)
    && !h[0].mask.includes(v.slice(5)), `${k}: chặn, đúng dòng 3, che giá trị`, h);
}
ok(level("-----BEGIN RSA PRIVATE KEY-----\nMIIB\n-----END RSA PRIVATE KEY-----").includes("block:pem"),
  "khóa riêng PEM");
ok(level("-----BEGIN PRIVATE KEY-----\nMIIB… bị cắt").includes("block:pem"), "khóa riêng bị cắt cụt vẫn bắt");
ok(level(`url="postgres://app:S3cr3t-pw@db.shop.vn:5432/shop"`).includes("block:db"), "chuỗi kết nối có mật khẩu");
ok(!level("postgres://user:password@localhost:5432/db").length || !level("postgres://user:password@localhost:5432/db")
  .some((x) => x.startsWith("block")), "chuỗi kết nối mẫu trong tài liệu không bị chặn");

console.log("2. Khóa vốn để trong trang: chỉ cần đồng ý");
ok(level(jwt("anon")).join() === "tick:jwt", "khóa anon của Supabase", level(jwt("anon")));
ok(level(jwt("service_role")).join() === "block:jwt", "khóa service_role thì chặn");
ok(level(`{apiKey:"AIza${R(35)}",authDomain:"x.firebaseapp.com"}`).join() === "tick:google", "khóa web của Firebase");
const pubEnv = S.envValues(`VITE_MAP_KEY=AIza${R(35)}\nMAP_SECRET=zz9-very-private-1`);
ok(level(`m("AIza${R(35)}")`, pubEnv).join() === "tick:env:VITE_MAP_KEY", "giá trị VITE_ hiện một lần, mức đồng ý",
  level(`m("AIza${R(35)}")`, pubEnv));

console.log("3. Tệp .env và mọi dạng của giá trị");
const env = S.envValues([
  "# chú thích", "export DB_PASSWORD='mật khẩu có dấu 9'", 'ADMIN_TOKEN="t0ken/with+odd=chars&9"', "EMPTY=",
    "DEBUG=true",
  "SHOP_NAME=Cửa hàng hoa tươi Hà Nội", "PORT=3000 # cổng",
    'PEM_KEY="-----BEGIN KEY-----\\nabc123\\n-----END KEY-----"',
  "RANDOM=q8Zk2Lw9Xc4Vb7Nm1Pr5",
].join("\n"));
ok(env.find((e) => e.name === "PORT")?.value === "3000" && !env.some((e) => e.name === "EMPTY"),
  "bỏ chú thích, bỏ dòng trống", env);
const tok = "t0ken/with+odd=chars&9";
for (const [n, t] of [["nguyên văn", `x="${tok}"`], ["trong địa chỉ", `?k=${encodeURIComponent(tok)}`],
  ["base64", `atob("${Buffer.from(tok).toString("base64")}")`]]) {
  ok(level(t, env).includes("block:env:ADMIN_TOKEN"), `giá trị .env ${n}`, level(t, env));
}
ok(level('{"p":"mật khẩu có dấu 9"}', env).includes("block:env:DB_PASSWORD"), "giá trị có dấu và khoảng trắng");
ok(level("k=q8Zk2Lw9Xc4Vb7Nm1Pr5", env).includes("block:env:RANDOM"), "tên không nói gì nhưng giá trị trông như khóa");
ok(!level("<h1>Cửa hàng hoa tươi Hà Nội</h1> true 3000", env).some((x) => x.startsWith("block")),
  "tên cửa hàng, cổng, true trong .env không chặn trang", level("<h1>Cửa hàng hoa tươi Hà Nội</h1>", env));

console.log("4. Không báo nhầm trên mã đã dựng");
const lib = ["react-18.3.1.min.js", "recharts-2.15.4.min.js", "babel-7.29.11.min.js", "tailwind-browser-4.3.3.js"]
  .map((f) => path.join("public/vendor", f)).filter((f) => fs.existsSync(f));
ok(lib.length >= 3, "có thư viện thật để thử", lib);
for (const f of lib) {
  const t0 = performance.now(), h = S.scanSecrets(fs.readFileSync(f, "utf8"), env).filter((x) => x.level !== "hint");
  ok(!h.length, `${path.basename(f)}: không báo gì`, h);
  ok(performance.now() - t0 < 3000, `${path.basename(f)}: quét nhanh`, performance.now() - t0);
}
const lock = `integrity sha512-${R(86)}== main.4f3a9b2c1d.js sk-loading-indicator-wrapper-large sha384-${R(64)}`;
ok(!level(lock).length, "chuỗi băm, tên tệp có băm, tên lớp sk-…", level(lock));
ok(level("viết cho lan@shop.vn hay gọi 0912 345 678, thử http://localhost:3000/a").every((x) => x.startsWith("hint")),
  "thư, số điện thoại, địa chỉ máy mình chỉ là lời nhắc");
ok(!level('<img src="icon@2x.png"> npm i a@1.2.3').length, "tên ảnh @2x và phiên bản gói không phải thư");

console.log("5. Bản chia sẻ: không còn bí mật nào");
const dirty = Object.values(KEYS).join("\n") + `\nBearer ${R(30)}\nDB_PASSWORD=${"zx81-pass"}`
  + `\nmysql://root:hunter22@10.0.0.4/a\n${tok}\n${jwt("anon")}`;
const c = S.dropSecrets(dirty, env);
const left = [...Object.values(KEYS), R(30), "zx81-pass", "hunter22", tok,
  jwt("anon")].filter((v) => c.text.includes(v));
ok(!left.length && c.count >= 15, "mọi khóa đã che, đếm đủ", { left, n: c.count, t: c.text });
ok(c.text.includes("mysql://root:••••@10.0.0.4/a") && c.text.includes("DB_PASSWORD=••••"),
  "phần không bí mật còn đọc được", c.text);
ok(S.dropSecrets("chữ thường, const a = 1").count === 0, "chữ thường giữ nguyên");
ok(S.dropSecrets(c.text, env).count === 0, "chạy lần hai không che thêm gì", S.dropSecrets(c.text, env));

console.log("5b. Khóa trải nhiều dòng, khóa nằm trong tệp khó đọc");
{
  const rows = [R(64), R(64, "Zk8wQ2mN5xT1vB7cL4hJ9gF3dS6aP0yU"), R(40, "Mn7Lk3Jh9Gf2Ds5Aq8We4Rt6")];
  const B = "-----BEGIN PRIVATE KEY-----", E = "-----END PRIVATE KEY-----";
  const clean = (ls, e) => S.dropDiffSecrets(ls, e, "<M>");
  const safe = (ls) => !rows.some((x) => ls.join("\n").includes(x));
  const whole = clean([" const a = 1;", `+${B}`, ...rows.map((x) => `+${x}`), `+${E}`, " const b = 2;"]);
  ok(safe(whole) && whole.length === 7 && whole[0] === " const a = 1;" && whole[6] === " const b = 2;"
    && whole.filter((l) => l.includes("<M>")).length === 1, "cả khóa: che hết, tính là một", whole);
  ok(safe(clean([`+k = "${B}\\n" +`, ...rows.map((x) => `+  "${x}\\n" +`)])), "khúc chỉ có đầu khóa, viết nối chuỗi");
  ok(safe(clean([...rows.map((x) => `-${x}`), `-${E}`])), "khúc chỉ có cuối khóa");
  ok(safe(clean([` ${rows[0]}`, `+${rows[1]}`])), "khúc nằm giữa khóa");
  const e = S.envValues(`BIG_KEY="${rows.join("\n")}"`);
  ok(safe([S.dropSecrets(`x ${rows[2]} y`, e).text]) && level(`k("${rows[2]}")`, e).includes("block:env:BIG_KEY"),
    "một dòng của giá trị .env nhiều dòng");
  ok(safe([S.dropSecrets(`${B}\n${rows.join("\n")}\n… bị cắt`).text]), "khóa cắt cụt trong câu chữ: che cả thân");
  const plain = ["+import a from './a';", `+const sha = "${"0a1b2c3d".repeat(8)}";`, "-// -----", " }"];
  ok(clean(plain).join() === plain.join(), "code thường giữ nguyên", clean(plain));
  const file = (src, body) => P.scanFiles([{ src, body: Buffer.from(body) }], e).map((h) => `${h.level}:${h.what}`);
  const map = Buffer.from(JSON.stringify({ sourcesContent: [`const k = "${KEYS.stripe}"`] })).toString("base64");
  const js = "x()\n" + `//# sourceMappingURL=data:application/json;charset=utf-8;base64,${map}`;
  ok(file("a.js", js).includes("block:stripe"), "khóa trong bản đồ mã nguồn nhúng");
  ok(file("kho.dat", `\0\0SQLite ${KEYS.github}\0`).includes("block:github")
    && file("a.wasm", `\0asm ${KEYS.aws} `).includes("block:aws"), "khóa trong tệp không phải chữ");
  const font = `a{src:url(data:font/woff2;base64,${R(200, "d09GMgABAAAAAD")})}`;
  ok(!file("a.css", font).length, "phông chữ nhúng không bị báo nhầm");
}

console.log("6. Ô soạn Code che như trước");
const red = D.redact(`A_KEY=abcd1234\nsk-${R(20)} ghp_${R(20)} postgres://a:b@c/d`);
ok(red.count === 4 && D.unredact(red.text).includes("abcd1234") && !red.text.includes("abcd1234"),
  "che và trả lại đúng", red);
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
