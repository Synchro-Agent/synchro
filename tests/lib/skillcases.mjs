// Các lượt chat mẫu để so bộ skill (danh sách, mục lục, thư viện, gợi ý) trước và sau khi đổi cách chuẩn bị lượt:
// cùng câu, cùng kho thì phải trùng từng chữ. Dấu băm của bản đối chiếu nằm ở tests/fixtures/skillset.json.
import crypto from "node:crypto";
import { seedOwn, seedSkills } from "./skillkho.mjs";

const TEXTS = [
  "xin chào", "làm slide thuyết trình gọi vốn cho startup", "Tối ưu SEO cho website của tôi", "Soạn hợp đồng thuê nhà",
  "phân tích dữ liệu bán hàng trong file excel", "review code react cho tôi", "Thiết kế logo cho quán trà sữa",
  "dùng theme-factory làm bộ màu", "Soạn kế hoạch ra mắt sản phẩm mới", "viết email mời họp theo giọng thương hiệu",
  "Use the privacy-legal library to design a report", "Audit bảo mật cho API", "kiểm tra hóa đơn tháng này",
  "build a data pipeline with airflow", "thời tiết hôm nay thế nào?", "sua loi dang nhap tren trang web",
];
export const cases = [];
for (const who of ["rieng", "thuong"]) for (const text of TEXTS) cases.push({ who, text, body: {} });
for (const studio of ["design", "slides", "docs"]) for (const who of ["rieng", "thuong"]) {
  for (const text of TEXTS.slice(1, 9)) cases.push({ who, text, body: { studio } });
}
cases.push(
  { who: "rieng", text: TEXTS[9], body: { project: "p1" } },
  { who: "rieng", text: TEXTS[1], body: { recentSkills: ["pitch-deck", "khong-co", "seo-audit"] } },
  { who: "rieng", text: TEXTS[5], body: { pickedSkills: ["lib-seo-kit", "house-style", "khong-co"] } },
  { who: "thuong", text: TEXTS[2], body: { skills: false } },
);

/** Hai tài khoản: "rieng" có skill tự viết, thư viện riêng, lựa chọn riêng; "thuong" như người vừa đăng ký. */
export function setup(A) {
  const d = A.db();
  const user = (n) => A.createUser({ email: `${n}@cases.test`, name: n, verified: true });
  const users = { rieng: user("rieng"), thuong: user("thuong") }, uid = users.rieng.id;
  seedSkills(d, { every: 4, uid });
  seedOwn(d, uid, [
    { name: "giong-thuong-hieu", description: "Viết email, bài đăng theo giọng thương hiệu của công ty." },
    { name: "theme-factory", description: "Bộ màu riêng của tôi cho slide và trang web.", studio: "slides" },
    { name: "hop-dong-mau", description: "Soạn hợp đồng theo mẫu của công ty.", studio: "docs" },
    { name: "chi-du-an", description: "Quy trình riêng của dự án.", enabled: false },
    { name: "da-tat", description: "Thiết kế logo theo mẫu cũ.", enabled: false },
  ]);
  d.prepare("INSERT INTO skill_enablement (skill_id, scope, scope_id) VALUES (?, 'project', 'p1')")
    .run(`${uid}:chi-du-an`);
  const pref = d.prepare("INSERT INTO plugin_prefs (user_id, plugin_id, enabled, everywhere) VALUES (?, ?, ?, ?)");
  pref.run(uid, "pl_two", 0, null); pref.run(uid, "pl_seo", null, 1); pref.run(uid, "pl_c4", 0, null);
  const over = d.prepare("INSERT INTO skill_studio_user (user_id, studio, name, added, at) VALUES (?, ?, ?, ?, 1)");
  over.run(uid, "design", "brand-voice", 1); over.run(uid, "design", "logo-mark", 0);
  return users;
}
const sha = (v) => crypto.createHash("sha1").update(JSON.stringify(v)).digest("hex").slice(0, 16);
/** Thứ model và công cụ nhận: tên, mô tả, nội dung mục lục, thư viện của từng skill, gợi ý. */
export function digest(r) {
  // Id của skill tự viết có mã người dùng (ngẫu nhiên ở mỗi lần chạy): chỉ giữ phần tên.
  const body = (k) => (k.user_id === "studio" ? k.body : k.id.startsWith(k.user_id) ? "" : k.id);
  return {
    list: sha(r.list.map((k) => [k.name, k.description, body(k)])),
    visible: sha(r.visible.map((k) => [k.name, k.description, body(k)])),
    libs: sha(r.libs), prefer: sha(r.prefer), route: sha(r.route), own: r.ownSuggested,
  };
}
