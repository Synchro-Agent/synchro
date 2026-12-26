// Tìm trong danh mục bằng tiếng Việt, có dấu hay không dấu. Không cần máy chủ.
import { loadTs } from "../lib/ts.mjs";
const { claudedir: C } = await loadTs(["claudedir"]);
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)); };
const has = (q, w) => C.searchTerms(q).some((g) => g.includes(w));
ok(has("hóa đơn", "invoice") && has("hoa don", "invoice"), "hóa đơn ra invoice, có dấu hay không dấu", C.searchTerms("hóa đơn"));
ok(has("tài liệu", "document"), "tài liệu ra document");
ok(has("mẫu hợp đồng", "contract") && has("mẫu hợp đồng", "mau"), "từ khác vẫn giữ để lọc", C.searchTerms("mẫu hợp đồng"));
ok(JSON.stringify(C.searchTerms("invoice pdf")) === JSON.stringify([["invoice"], ["pdf"]]), "tiếng Anh giữ nguyên");
ok(!has("luathi", "legal"), "không khớp giữa từ");

// Câu người Việt gõ thật, trên danh mục thật: trước đây "làm slide" đòi mô tả tiếng Anh có đủ hai chữ "lam" và "slide".
const WANT = [
  ["làm slide", /slide|deck|presentation/i], ["lam slide", /slide|deck|presentation/i], ["dựng video", /video/i],
  ["viết CV xin việc", /\bcv\b|resume|career/i], ["skill tạo ảnh", /image/i], ["thời tiết", /weather/i],
  ["tính lương", /payroll|payslip|salary|compensation/i], ["tạo mã QR", /qr|barcode/i],
  ["học tiếng Nhật", /japan|jp-/i],
];
for (const [q, re] of WANT) {
  const r = C.dirPage({ q }), top = r.items.slice(0, 3);
  const hit = top.filter((p) => re.test(`${p.name} ${p.summary} ${p.skills.join(" ")}`)).length;
  ok(top.length === 3 && hit >= 2, `“${q}”: ${r.total} thư viện, ba thư viện đầu đúng việc`, top.map((p) => p.name));
}
ok(/slide/i.test(C.dirPage({ q: "làm slide" }).items[0].name), "thư viện có đúng việc trong tên đứng đầu");
const noUi = C.searchTerms("giao diện ui").some((g) => g.includes("ui")) && C.dirPage({ q: "giao diện ui" }).items[0];
ok(noUi && /design|ui|interface|figma/i.test(`${noUi.name} ${noUi.summary}`),
  "từ ngắn khớp cả chữ, không khớp giữa chữ",
  noUi?.name);
ok(C.dirPage({ q: "zzzzqq" }).total === 0, "chữ không có trong danh mục thì không bịa kết quả");
ok(C.dirPage({}).total === C.dirEntries().length, "không gõ gì thì đủ danh mục");
const two = C.dirPage({ q: "làm slide", page: 1, size: 10 }).items.map((p) => p.id);
const one = C.dirPage({ q: "làm slide", size: 10 }).items;
ok(two.length === 10 && !one.some((p) => two.includes(p.id)), "trang hai nối tiếp trang một");
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
