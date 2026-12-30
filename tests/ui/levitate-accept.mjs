// Nút Chấp nhận của một code block trong Levitate, trên cả không gian thật (tests/lib/levspace.mjs): tệp có thật trong
// workspace, báo đúng tên; tệp trên đĩa đã khác bản vừa so sánh thì hỏi, trả lời rồi mới ghi đè; từ chối thì không ghi.
// Máy chủ do bài thử đóng vai. Chạy tay: node tests/ui/levitate-accept.mjs   SHOTS=<thư mục>: giữ ảnh.
import { memory, openSpace, sleep } from "../lib/levspace.mjs";

const models = { providers: [{ id: "anthropic", name: "Claude", kind: "anthropic", source: "api",
  models: [{ key: "anthropic/claude-opus-5-5", id: "claude-opus-5-5", name: "Claude Opus 5.5" }] }],
default: "anthropic/claude-opus-5-5", allowed: ["*"], effort: {}, replaced: {}, sharedApi: true };
const F = "src/lib/chao.ts", said = ["một", "hai", "ba", "bốn"], m = memory();
const L = await openSpace({ port: Number(process.env.CDP_PORT ?? 9669), name: "levaccept", m, models,
  api: (a, u) => {
    if (u.pathname === "/api/ws" && a === "GET") return { available: true, running: true };
    if (u.pathname !== "/api/agent" || a !== "POST") return undefined;
    const e = (x) => `${JSON.stringify(x)}\n`, n = said.shift();
    const text = `Mình sửa tệp này.\n\n\`\`\`ts\n// filepath: ${F}\nexport const chao = "${n}";\n\`\`\``;
    return new Response(e({ t: "run", node: null, running: true, count: 0 }) + e({ t: "text", text, s: 1 })
      + e({ t: "end", s: 2 }), { headers: { "content-type": "application/x-ndjson" } });
  } });
const { t, ev, until, ok, click, tid } = L;
const last = `[...document.querySelectorAll(".cs-turn")].at(-1)`;
const tail = () => ev(`${last}.innerText.slice(-300)`);
const send = async (s) => {
  const n = await ev(`document.querySelectorAll(".cs-turn").length`);
  await click(tid("cs-editor")); await t.type(s); await t.key("Enter", "Enter", 13);
  if (!await until(`document.querySelectorAll(".cs-turn").length > ${n} && !${tid("input-cancel-button")}`, 15000))
    throw new Error("lượt không xong");
  await sleep(500);
};
const compare = () => click(`${last}.querySelector(".cb-pm").closest("button")`);
const yes = `${last}.querySelector('[data-testid="cb-accept"] .ok')`;
const disk = () => m.files.get(`${sid}/${F}`) ?? null;
const write = async (want) => { for (let i = 0; i < 20 && disk() !== want; i++) await sleep(250); return disk(); };

await send("Viết lời chào"); await send("Sửa lời chào");
const sid = Number(/s=(\d+)/.exec(await ev("location.hash"))[1]);
await compare(); await click(yes);
ok(await write('export const chao = "hai";\n') === 'export const chao = "hai";\n', "Chấp nhận thì tệp có thật, không kèm "
  + "dòng filepath", disk());
ok(await until(`[...document.querySelectorAll(".cs-toast")].some((e) => e.innerText.includes("Đã ghi ${F}"))`, 5000),
  "báo đã ghi, kèm tên tệp", await tail());

m.files.set(`${sid}/${F}`, "// tôi tự sửa\n");
await send("Sửa lần nữa");
await compare(); await click(yes);
ok(await until(`/khác bản vừa so sánh/.test(${last}.innerText)`, 5000), "tệp đã khác: hỏi trước", await tail());
ok(disk() === "// tôi tự sửa\n", "chưa trả lời thì chưa ghi đè", disk());
if (process.env.SHOTS) await t.shot("chap-nhan-hoi");
await click(yes);
ok(await write('export const chao = "ba";\n') === 'export const chao = "ba";\n', "Ghi đè thì mới ghi", disk());

await send("Thêm một lần");
await compare();
await click(`${last}.querySelector('[data-testid="cb-accept"] button:not(.ok)')`); await sleep(600);
ok(disk() === 'export const chao = "ba";\n', "từ chối thì tệp giữ nguyên", disk());
await L.end();
