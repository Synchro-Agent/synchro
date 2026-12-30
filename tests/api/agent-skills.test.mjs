// Kỹ năng trong lượt Levitate: cùng bộ với khung chat. Thư viện trong kho mở được bằng tên, skill người dùng chọn ở ô
// soạn được nhắc đọc, skill riêng của dự án chỉ có trong dự án đó, và skill chưa kiểm chứng đánh dấu phiên. Chạy cho cả
// khóa API lẫn gói chạy bằng CLI: node tests/api/agent-skills.test.mjs
// Hãng giả chỉ nhắc lại đoạn đầu của kết quả công cụ, nên mỗi câu kiểm nhìn phần đầu đó.
import { API, counter, openPowers, PLAN, tool } from "../lib/powerlab.mjs";

process.env.SYNCHRO_DEFAULT_PLUGINS = "0";
const { ok, end } = counter();
const L = await openPowers({ more: ["plugins", "skillstudio", "server/skillstore", "authstore"] });
const uid = L.user.id, P = L.m.plugins, K = L.m["server/skillstore"], dirty = (sid) => L.m["server/convtrust"].convUntrusted(uid, L.conv(sid));
P.listPlugins(uid);
const d = L.m.authstore.db(), report = JSON.stringify({ risk: "none", license: "MIT" });
const lib = d.prepare("INSERT INTO plugins (id, owner, slug, catalog_id, name, description, sources, created_at, updated_at) VALUES (?, 'org', ?, ?, ?, ?, '[]', 1, 1)");
const skill = d.prepare("INSERT INTO plugin_skills (id, plugin_id, name, description, body, storage_path, files, report) VALUES (?, ?, ?, ?, ?, '', '[]', ?)");
lib.run("p1", "do-ben", null, "Độ bền", "Quy trình kiểm tra độ bền của dịch vụ");
for (const [n, t] of [["thu-tai", "Kiểm tải dịch vụ bằng k6: tăng dần tới 500 người dùng."], ["ngat-mach", "Cách đặt bộ ngắt mạch."], ["thu-lai", "Cách thử lại có giãn cách."]])
  skill.run(`p1-${n}`, "p1", n, `Kubernetes: kỹ năng ${n}`, t, report);
lib.run("p2", "cong-dong", "cd:cong-dong", "Cộng đồng", "Kỹ năng của cộng đồng");
for (const n of ["meo-vat", "meo-la", "meo-hay"]) skill.run(`p2-${n}`, "p2", n, `Kubernetes: kỹ năng ${n}`, "Mẹo chưa kiểm chứng.", report);
L.m.skillstudio.bumpTags();
const md = (n, t) => Buffer.from(`---\nname: ${n}\ndescription: Quy ước ${n}\n---\n${t}\n`);
await K.saveSkill(uid, "rieng.md", md("rieng", "Luôn dùng tab."), { enabled: true });
await K.saveSkill(uid, "cua-du-an.md", md("cua-du-an", "Chỉ dùng trong dự án này."), { enabled: false });
await K.setProjectEnabled(uid, "cua-du-an", "7001", true);

const lastUser = (b) => JSON.stringify(b.messages.filter((m) => m.role === "user").at(-1));
const asked = () => L.sent.find((b) => (b.tools ?? []).some((t) => /ask_user$/.test(t.name)));
const run = (model, text, body = {}) => { L.sent.length = 0; return L.turn({ model, text, body: { skills: true, ...body } }); };

for (const model of [API, PLAN]) {
  console.log(`\n${model}`);
  let r = await run(model, tool("load_skill", { name: "rieng" }));
  ok(/Luôn dùng tab/.test(r.text), "đọc được skill riêng", r.text);
  r = await run(model, tool("load_skill", { name: "lib-do-ben" }));
  ok(/Thư viện skill của plugin Độ bền/.test(r.text), "mở được thư viện trong kho", r.text);
  r = await run(model, tool("load_skill", { name: "thu-tai" }));
  ok(/k6/.test(r.text) && !dirty(r.sid), "đọc được skill bên trong thư viện, phiên vẫn sạch", r.text);
  r = await run(model, tool("search_skills", { query: "kubernetes", library: "lib-cong-dong" }));
  ok(/meo-/.test(r.text) && !/thu-tai/.test(r.text), "tìm trong đúng một thư viện", r.text);
  r = await run(model, tool("load_skill", { name: "meo-vat" }));
  ok(/chưa kiểm chứng/.test(r.text) && dirty(r.sid), "skill của danh mục công khai đánh dấu phiên", r.text);
  r = await run(model, tool("load_skill", { name: "cua-du-an" }));
  ok(!/Chỉ dùng trong dự án này/.test(r.text), "skill của dự án không có ngoài dự án", r.text);
  r = await run(model, tool("load_skill", { name: "cua-du-an" }), { project: 7001 });
  ok(/Chỉ dùng trong dự án này/.test(r.text), "phiên thuộc dự án thì có", r.text);
  r = await run(model, tool("load_skill", { name: "rieng" }), { skills: false });
  ok(!/Luôn dùng tab/.test(r.text), "tắt kỹ năng thì không có", r.text);
}
console.log("\nChọn ở ô soạn");
await run(API, "Dựng máy chủ", { picks: { skills: ["lib-do-ben", "rieng", "khong-co"], connectors: [], notes: [] } });
const b = asked();
ok(b && /tự chọn skill cho tin nhắn này[^<]*lib-do-ben, rieng\./.test(lastUser(b)), "tên đã chọn đi cạnh tin nhắn, tên không có thật thì bỏ", b && lastUser(b));
ok(/lib-do-ben/.test(JSON.stringify(b?.system)), "thư viện có trong mục lục kỹ năng của lượt");
end();
