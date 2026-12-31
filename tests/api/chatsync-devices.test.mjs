// Một đoạn chat được viết từ hai thẻ / hai thiết bị, theo mọi thứ tự có mạng và mất mạng: không tin nào của người
// dùng được biến mất. Chạy đúng mã đồng bộ của trang (tests/lib/syncdevice.mjs) với kho máy chủ thật. Tự chạy được,
// không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { Device } from "../lib/syncdevice.mjs";

let pass = 0,
  fail = 0;
const show = (x) => String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900);
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : show(x));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-devices-"));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "k";
process.env.SYNCHRO_MIN_FREE_MB = "1";
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { authstore: A, chatstore: CS } = await loadTs(["authstore", "chatstore"]);

const COPY = "(bản trên thiết bị này)";
let n = 0;
/** Một tài khoản mới với các thiết bị; before(req) → phản hồi thay thế (giả máy chủ chậm, mất phản hồi…). */
const world = async (names, fn, before = () => null) => {
  const u = A.createUser({ email: `d${++n}@sync.test`, name: "D", verified: true });
  const handle = async (q) => {
    const other = await before(q, u);
    if (other) return other;
    const p = new URL(q.url, "http://x").searchParams;
    if (q.method === "PUT") {
      if (q.body.wipe !== undefined) {
        CS.wipeItems(u.id, q.body.wipe);
        return { status: 200, json: { ok: true } };
      }
      return { status: 200, json: { results: CS.pushItems(u.id, q.body.items) } };
    }
    if (p.get("keys") !== null)
      return { status: 200, json: { items: CS.itemsByKey(u.id, p.get("keys").split(",").filter(Boolean)) } };
    return { status: 200, json: await CS.changesSince(u.id, Number(p.get("since")) || 0) };
  };
  const d = {};
  for (const k of names) d[k] = await Device.open(u.id, handle);
  const id = Date.now();
  const server = () =>
    CS.itemsByKey(u.id, [`chat:${id}`])
      .filter((r) => !r.deleted)
      .map((r) => JSON.parse(r.data))
      .map((c) => ({
        title: c.title,
        users: c.msgs.filter((m) => m.role === "user").map((m) => m.text),
        ai: c.msgs.filter((m) => m.role === "ai").map((m) => m.text),
      }))[0];
  const all = async () =>
    (await CS.changesSince(u.id, 0)).items
      .filter((r) => r.kind === "chat" && !r.deleted)
      .map((r) => JSON.parse(r.data));
  try {
    await fn({ ...d, id, server, all, uid: u.id, handle });
  } finally {
    await Promise.all(Object.values(d).map((x) => x.stop()));
  }
};
const until = async (f, ms = 6000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v || Date.now() > end) return v;
    await sleep(40);
  }
};
const chatOn = async (dev, id, tab = "1") => (await dev.run("chats", tab)).find((c) => c.id === id);
const has = (c, ...t) => !!c && t.every((x) => c.users.includes(x));
const same = (c, ...t) => !!c && c.users.join("|") === t.join("|");
/** Hai thiết bị cùng có đoạn chat với tin "gốc". */
const seed = async (w, a, b) => {
  await a.run("open", "1");
  await a.run("newChat", "1", w.id, "gốc", "đáp gốc");
  await until(() => w.server());
  await b.run("open", "1");
  await until(() => chatOn(b, w.id));
};

try {
  console.log("1. Cả hai đang mở: B gửi khi chưa kịp nhận tin của A");
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.a.run("ask", "1", w.id, "tin A");
    await until(() => has(w.server(), "tin A"));
    await w.b.run("ask", "1", w.id, "tin D");
    await until(() => has(w.server(), "tin A", "tin D"));
    ok(same(w.server(), "gốc", "tin A", "tin D"), "máy chủ có đủ hai tin, đúng thứ tự", w.server());
    ok(w.server()?.ai.join("|") === "đáp gốc|đáp tin A|đáp tin D", "đủ câu trả lời của cả hai", w.server());
    await until(async () => has(await chatOn(w.a, w.id), "tin D") && has(await chatOn(w.b, w.id), "tin A"));
    ok(
      same(await chatOn(w.a, w.id), "gốc", "tin A", "tin D") &&
        same(await chatOn(w.b, w.id), "gốc", "tin A", "tin D"),
      "hai thiết bị thấy như nhau",
      [await chatOn(w.a, w.id), await chatOn(w.b, w.id)],
    );
    ok(
      (await w.all()).length === 1,
      "trộn được thì không sinh bản sao",
      (await w.all()).map((c) => c.title),
    );
  });

  console.log("1b. Thiết bị kia đang mở, không ai chạm vào: tin mới tự hiện sau vài giây");
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.a.run("ask", "1", w.id, "tin A");
    await until(() => has(w.server(), "tin A"));
    const from = Date.now();
    const seen = await until(async () => has(await chatOn(w.b, w.id), "tin A"), 12_000);
    ok(seen, "B thấy tin của A trong 12 giây mà không cần bấm gì", Date.now() - from);
  });

  console.log("2. Mất mạng rồi có lại, theo từng thứ tự");
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.b.run("net", false);
    await w.b.run("ask", "1", w.id, "D lúc mất mạng");
    await sleep(5);
    await w.a.run("ask", "1", w.id, "tin A");
    await until(() => has(w.server(), "tin A"));
    await w.b.run("net", true);
    await until(() => has(w.server(), "tin A", "D lúc mất mạng"));
    ok(
      same(w.server(), "gốc", "D lúc mất mạng", "tin A"),
      "B mất mạng gửi trước, A gửi sau: đủ cả hai, theo giờ gửi",
      w.server(),
    );
    ok(
      await until(async () => same(await chatOn(w.a, w.id), "gốc", "D lúc mất mạng", "tin A")),
      "A nhận tin của B",
      await chatOn(w.a, w.id),
    );
  });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.b.run("net", false);
    await w.a.run("ask", "1", w.id, "tin A");
    await until(() => has(w.server(), "tin A"));
    await w.b.run("ask", "1", w.id, "D sau");
    await w.b.run("net", true);
    ok(
      await until(() => same(w.server(), "gốc", "tin A", "D sau")),
      "A gửi trước, B mất mạng gửi sau: đủ cả hai",
      w.server(),
    );
  });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.a.run("net", false);
    await w.b.run("net", false);
    await w.a.run("ask", "1", w.id, "A1");
    await sleep(3);
    await w.b.run("ask", "1", w.id, "D1");
    await sleep(3);
    await w.a.run("ask", "1", w.id, "A2");
    await sleep(3);
    await w.b.run("ask", "1", w.id, "D2");
    await w.a.run("net", true);
    await w.b.run("net", true);
    ok(
      await until(() => same(w.server(), "gốc", "A1", "D1", "A2", "D2")),
      "cả hai mất mạng, nhiều tin xen kẽ: đủ bốn tin",
      w.server(),
    );
    ok(
      await until(async () =>
        (await Promise.all([w.a, w.b].map((d) => chatOn(d, w.id)))).every((c) =>
          same(c, "gốc", "A1", "D1", "A2", "D2"),
        ),
      ),
      "hai thiết bị như nhau",
    );
    ok((await w.all()).length === 1, "không có bản sao thừa");
  });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.b.run("net", false);
    await w.b.run("ask", "1", w.id, "D1");
    await w.a.run("ask", "1", w.id, "A1");
    await until(() => has(w.server(), "A1"));
    // B trộn xong nhưng chưa đẩy được thì A đã nhắn tiếp: tin chưa từng tới máy chủ không được coi là "máy chủ đã
    // bỏ".
    await w.b.run("net", true);
    await w.a.run("ask", "1", w.id, "A2");
    await w.b.run("ask", "1", w.id, "D2");
    await w.a.run("ask", "1", w.id, "A3");
    await until(() => has(w.server(), "D1", "A1", "A2", "D2", "A3"), 10_000);
    ok(
      has(w.server(), "gốc", "D1", "A1", "A2", "D2", "A3") && (await w.all()).length === 1,
      "viết dồn dập lúc đang trộn: vẫn đủ",
      w.server(),
    );
  });

  console.log("3. Tải lại trang giữa chừng");
  for (const crash of [false, true])
    await world(["a", "b"], async (w) => {
      await seed(w, w.a, w.b);
      await w.b.run("net", false);
      await w.b.run("ask", "1", w.id, "D1");
      await sleep(40); // lưu vào kho của thiết bị
      await w.b.run("close", "1", { crash });
      await w.a.run("ask", "1", w.id, "A1");
      await until(() => has(w.server(), "A1"));
      await w.b.run("net", true);
      await w.b.run("open", "1");
      ok(
        await until(() => has(w.server(), "D1", "A1")),
        `B đóng trang (${crash ? "đột ngột" : "bình thường"}) khi chưa đẩy, mở lại sau khi A đã gửi`,
        w.server(),
      );
      ok(
        (await w.all()).length === 1,
        "không có bản sao",
        (await w.all()).map((c) => c.title),
      );
    });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.b.run("closeJournalOnly", "1");
    await w.b.run("open", "1");
    await until(async () => {
      const c = await chatOn(w.b, w.id);
      return c && !c.stub;
    });
    await w.b.run("net", false);
    await w.b.run("ask", "1", w.id, "chỉ ở nhật ký");
    await w.b.run("closeJournalOnly", "1");
    await w.a.run("ask", "1", w.id, "A1");
    await until(() => has(w.server(), "A1"));
    await w.b.run("net", true);
    await w.b.run("open", "1");
    ok(
      await until(() => has(w.server(), "chỉ ở nhật ký", "A1")),
      "đóng thẻ ngay sau khi gửi (chỉ kịp ghi nhật ký): tin vẫn lên máy chủ",
      w.server(),
    );
  });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.a.run("ask", "1", w.id, "A1");
    await until(() => has(w.server(), "A1"));
    await until(async () => has(await chatOn(w.b, w.id), "A1"));
    await sleep(60);
    // Mốc đồng bộ đã ghi là bản mới nhất nhưng thân trong kho còn bản trước (trang chết giữa hai lần ghi).
    const meta = await w.b.run("meta");
    await w.b.run("close", "1");
    const [row] = await w.b.run("disk", "body");
    const old = JSON.parse(row.s);
    old.msgs = old.msgs.slice(0, 2);
    await w.b.run("patchDisk", w.id, JSON.stringify(old));
    await w.b.run("setMeta", meta);
    await w.b.run("open", "1");
    await until(async () => has(await chatOn(w.b, w.id), "A1"));
    await sleep(200);
    ok(
      has(w.server(), "gốc", "A1") && has(await chatOn(w.b, w.id), "A1"),
      "thân trong kho cũ hơn mốc đồng bộ: không đẩy bản cũ đè máy chủ",
      [w.server(), await chatOn(w.b, w.id)],
    );
  });

  console.log("4. Sửa tin, thử lại, xóa");
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.a.run("ask", "1", w.id, "hai");
    await sleep(3);
    await w.a.run("ask", "1", w.id, "ba");
    await until(async () => has(await chatOn(w.b, w.id), "ba"));
    await w.a.run("edit", "1", w.id, 2, "hai sửa");
    ok(
      await until(() => same(w.server(), "gốc", "hai sửa")),
      "sửa tin ở một thiết bị: tin bị thay không quay lại",
      w.server(),
    );
    ok(
      await until(async () => same(await chatOn(w.b, w.id), "gốc", "hai sửa")),
      "thiết bị kia theo bản đã sửa",
      await chatOn(w.b, w.id),
    );
    await sleep(150);
    ok((await w.all()).length === 1 && same(w.server(), "gốc", "hai sửa"), "không sinh bản sao");
  });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.a.run("ask", "1", w.id, "hai");
    await until(async () => has(await chatOn(w.b, w.id), "hai"));
    await w.b.run("net", false);
    await w.b.run("edit", "1", w.id, 2, "hai sửa ở B");
    await w.a.run("rename", "1", w.id, "Tên mới");
    await until(() => w.server()?.title === "Tên mới");
    await w.b.run("net", true);
    ok(
      await until(() => same(w.server(), "gốc", "hai sửa ở B")),
      "B sửa tin khi mất mạng, A chỉ đổi tên: theo bản sửa của B",
      w.server(),
    );
    ok((await w.all()).length === 1, "không có bản sao");
  });
  for (const first of ["a", "b"])
    await world(["a", "b"], async (w) => {
      await seed(w, w.a, w.b);
      await w.a.run("ask", "1", w.id, "hai");
      await until(async () => has(await chatOn(w.b, w.id), "hai"));
      // Một bên sửa lại tin "hai", bên kia nhắn tiếp sau "hai".
      const [x, y] = first === "a" ? [w.a, w.b] : [w.b, w.a];
      await y.run("net", false);
      await y.run("ask", "1", w.id, "nhắn tiếp sau hai");
      await x.run("edit", "1", w.id, 2, "hai sửa");
      await until(() => has(w.server(), "hai sửa"));
      await y.run("net", true);
      await until(async () => (await w.all()).length === 2);
      const l = await w.all(),
        copy = l.find((c) => c.title.includes(COPY)),
        texts = l.flatMap((c) => c.msgs.map((m) => m.text));
      ok(
        same(w.server(), "gốc", "hai sửa") && copy?.msgs.some((m) => m.text === "nhắn tiếp sau hai"),
        `rẽ nhánh (${first} sửa, bên kia nhắn tiếp): bản máy chủ giữ nguyên, bản kia thành đoạn chat riêng`,
        l,
      );
      ok(
        ["gốc", "hai", "hai sửa", "nhắn tiếp sau hai"].every((t) => texts.includes(t)) && l.length === 2,
        "không tin nào mất, đúng một bản sao",
        l.map((c) => c.title),
      );
    });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.b.run("net", false);
    await w.b.run("ask", "1", w.id, "chưa lên máy chủ");
    await sleep(5);
    await w.a.run("del", "1", w.id);
    await until(() => !w.server());
    await w.b.run("net", true);
    await until(async () => (await w.all()).length === 1);
    const l = await w.all();
    ok(
      !w.server() &&
        l.length === 1 &&
        l[0].title.includes(COPY) &&
        l[0].msgs.some((m) => m.text === "chưa lên máy chủ"),
      "A xóa đoạn chat khi B còn tin chưa gửi được: đoạn gốc vẫn xóa, phần của B thành đoạn chat riêng",
      l,
    );
  });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.b.run("net", false);
    await w.b.run("rename", "1", w.id, "Tên ở B");
    await sleep(5);
    await w.a.run("del", "1", w.id);
    await until(() => !w.server());
    await w.b.run("net", true);
    ok(
      (await until(async () => !(await chatOn(w.b, w.id)))) && !(await w.all()).length,
      "A xóa, B chỉ đổi tên trước đó: xóa, không để lại bản sao",
      await w.all(),
    );
  });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.b.run("net", false);
    await w.b.run("ask", "1", w.id, "bí mật");
    await sleep(5);
    await w.a.run("wipe", "1");
    await until(() => !w.server());
    await w.b.run("net", true);
    await until(async () => !(await chatOn(w.b, w.id)));
    await sleep(200);
    ok(
      !(await w.all()).length && !(await w.b.run("chats", "1")).length,
      '"Xóa tất cả" là ý muốn xóa hết: không thiết bị nào để lại bản sao',
      await w.all(),
    );
  });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.a.run("net", false);
    await w.a.run("del", "1", w.id);
    await sleep(5);
    await w.b.run("ask", "1", w.id, "nhắn sau khi A xóa");
    await until(() => has(w.server(), "nhắn sau khi A xóa"));
    await w.a.run("net", true);
    await sleep(300);
    ok(has(w.server(), "gốc", "nhắn sau khi A xóa"), "A xóa lúc mất mạng, B nhắn sau đó: tin của B còn", w.server());
  });

  console.log("5. Câu trả lời đang chạy");
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.b.run("send", "1", w.id, "D đang chạy");
    ok(
      await until(() => has(w.server(), "D đang chạy"), 900),
      "tin vừa gửi lên máy chủ ngay, không chờ nhịp đẩy thưa của lượt đang chạy",
      w.server(),
    );
    await w.a.run("ask", "1", w.id, "tin A");
    await until(() => has(w.server(), "tin A"));
    await sleep(100);
    ok(
      (await chatOn(w.b, w.id)).users.at(-1) === "D đang chạy",
      "đang trả lời: danh sách tin ở B không bị xáo trộn",
      await chatOn(w.b, w.id),
    );
    await w.b.run("finish", "1", w.id, "đáp D");
    ok(
      await until(() => same(w.server(), "gốc", "D đang chạy", "tin A") && w.server().ai.includes("đáp D")),
      "xong lượt thì trộn, đủ tin và câu trả lời",
      w.server(),
    );
  });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.a.run("ask", "1", w.id, "hai");
    await until(() => w.server()?.ai.includes("đáp hai"));
    await w.a.run("send", "1", w.id, "gửi rồi đóng");
    await w.a.run("hide", true);
    ok(
      await until(() => has(w.server(), "gửi rồi đóng"), 500),
      "ẩn trang ngay sau khi gửi: tin lên máy chủ ngay",
      w.server(),
    );
    await w.a.run("close", "1", { crash: true });
    ok(
      await until(async () => has(await chatOn(w.b, w.id), "gửi rồi đóng")),
      "thiết bị khác thấy tin",
      await chatOn(w.b, w.id),
    );
  });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.a.run("newChat", "1", w.id + 1, "đoạn khác", "x");
    await w.a.run("send", "1", w.id, "đang chạy lâu");
    await until(() => has(w.server(), "đang chạy lâu"));
    await w.a.run("rename", "1", w.id, "chữ đang chảy");
    await sleep(120);
    await w.a.run("rename", "1", w.id + 1, "Tên đoạn khác");
    ok(
      await until(async () => (await w.all()).some((c) => c.title === "Tên đoạn khác"), 600),
      "một đoạn đang trả lời không làm chậm việc đẩy đoạn khác",
      (await w.all()).map((c) => c.title),
    );
  });

  console.log("6. Hai thẻ của cùng một trình duyệt");
  await world(["a"], async (w) => {
    await w.a.run("open", "1");
    await w.a.run("newChat", "1", w.id, "gốc", "đáp gốc");
    await until(() => w.server());
    await sleep(80);
    await w.a.run("open", "2");
    await w.a.run("ask", "1", w.id, "thẻ 1");
    await until(() => has(w.server(), "thẻ 1"));
    await w.a.run("ask", "2", w.id, "thẻ 2");
    ok(await until(() => same(w.server(), "gốc", "thẻ 1", "thẻ 2")), "cùng mạng: đủ hai tin", w.server());
    ok(await until(async () => has(await chatOn(w.a, w.id, "1"), "thẻ 2")), "thẻ 1 nhận tin của thẻ 2");
  });
  for (const [k, crash] of [
    ["đóng bình thường", false],
    ["đóng đột ngột", true],
  ])
    await world(["a"], async (w) => {
      await w.a.run("open", "1");
      await w.a.run("newChat", "1", w.id, "gốc", "đáp gốc");
      await until(() => w.server());
      await sleep(80);
      await w.a.run("open", "2");
      await w.a.run("net", false);
      await w.a.run("ask", "1", w.id, "chỉ có ở kho");
      await sleep(60);
      await w.a.run("close", "1", { crash });
      // Thẻ 2 chưa biết tin của thẻ 1 và ghi đè cùng đoạn chat trong kho của thiết bị.
      await w.a.run("ask", "2", w.id, "thẻ 2");
      await sleep(100);
      const [row] = await w.a.run("disk", "body");
      const texts = JSON.parse(row.s).msgs.map((m) => m.text);
      ok(
        ["gốc", "chỉ có ở kho", "thẻ 2"].every((t) => texts.includes(t)),
        `mất mạng, thẻ 1 ${k}: kho giữ tin của cả hai thẻ`,
        texts,
      );
      await w.a.run("close", "2", { crash });
      await w.a.run("net", true);
      await w.a.run("open", "3");
      ok(
        await until(() => has(w.server(), "gốc", "chỉ có ở kho", "thẻ 2")),
        "mở lại có mạng: cả hai lên máy chủ",
        w.server(),
      );
    });
  await world(["a"], async (w) => {
    await w.a.run("open", "1");
    await w.a.run("newChat", "1", w.id, "gốc", "đáp gốc");
    await until(() => w.server());
    await sleep(80);
    await w.a.run("open", "2");
    // Thẻ 2 gửi tin, trang chết trước khi đẩy; thẻ 1 đã đẩy tin của mình và ghi mốc đồng bộ chung sau đó.
    await w.a.run("ask", "1", w.id, "thẻ 1");
    await until(() => has(w.server(), "thẻ 1"));
    await sleep(60);
    const meta = await w.a.run("meta");
    await w.a.run("close", "1");
    const [row] = await w.a.run("disk", "body");
    const c = JSON.parse(row.s);
    c.msgs = [
      ...c.msgs.slice(0, 2),
      { role: "user", text: "thẻ 2", time: Date.now(), done: true },
      { role: "ai", text: "x", time: Date.now(), done: true },
    ];
    await w.a.run("close", "2", { crash: true });
    await w.a.run("patchDisk", w.id, JSON.stringify(c));
    await w.a.run("setMeta", meta);
    await w.a.run("open", "3");
    ok(
      await until(() => has(w.server(), "gốc", "thẻ 1", "thẻ 2")),
      "mốc đồng bộ của thẻ này, thân của thẻ kia: không đè mất tin trên máy chủ",
      w.server(),
    );
  });
  // Thẻ 2 không sửa gì, chỉ ghi lại bản đồng bộ vào kho chung (dấu ghi mới): tin thẻ 1 vừa sửa đi không được sống lại.
  await world(["a"], async (w) => {
    await w.a.run("open", "1");
    await w.a.run("newChat", "1", w.id, "gốc", "đáp gốc");
    await until(() => w.server());
    await sleep(80);
    await w.a.run("open", "2");
    await until(async () => has(await chatOn(w.a, w.id, "2"), "gốc"));
    await w.a.run("ask", "1", w.id, "tin cũ");
    await until(() => has(w.server(), "tin cũ"));
    await until(async () => has(await chatOn(w.a, w.id, "2"), "tin cũ"));
    await sleep(800);
    await w.a.run("edit", "1", w.id, 2, "tin đã sửa");
    await sleep(2500);
    const t1 = await chatOn(w.a, w.id, "1"), t2 = await chatOn(w.a, w.id, "2");
    ok(same(t1, "gốc", "tin đã sửa"), "sửa tin khi thẻ kia đang mở: tin cũ không sống lại ở thẻ sửa", t1);
    ok(same(w.server(), "gốc", "tin đã sửa"), "… trên máy chủ", w.server());
    ok(await until(async () => same(await chatOn(w.a, w.id, "2"), "gốc", "tin đã sửa")), "… ở thẻ kia", t2);
  });
  // Thẻ 1 sửa tin X; thẻ 2 chưa biết nên vẫn hiện X, và người dùng làm tiếp ở đó. Hai thẻ của một trình duyệt là một
  // người, nên vẫn là một đoạn chat, không tách bản sao. Mỗi cách chạy năm lần vì thứ tự ghi của hai thẻ thay đổi.
  const stale = [
    ["thẻ 2 gửi ngay lúc đó", "gốc|X sửa|Z", async (w) => {
      await w.a.run("edit", "1", w.id, 2, "X sửa");
      await sleep(2);
      await w.a.run("ask", "2", w.id, "Z");
    }],
    ["thẻ 2 gửi khi máy chủ đã có bản sửa", "gốc|X sửa|Z", async (w) => {
      await w.a.run("edit", "1", w.id, 2, "X sửa");
      await until(() => has(w.server(), "X sửa"));
      await w.a.run("ask", "2", w.id, "Z");
    }],
    ["bản sửa về từ máy chủ đúng lúc thẻ 2 vừa gửi, chưa kịp lưu", "gốc|X sửa|Z", async (w) => {
      await w.a.run("edit", "1", w.id, 2, "X sửa");
      await until(() => has(w.server(), "X sửa"));
      await Promise.all([w.a.run("send", "2", w.id, "Z"), w.a.run("finish", "2", w.id, "đáp Z"), w.a.run("focus")]);
    }],
    ["câu trả lời ở thẻ 2 chạy lâu", "gốc|X sửa|Z", async (w) => {
      await w.a.run("edit", "1", w.id, 2, "X sửa");
      await sleep(6);
      await w.a.run("send", "2", w.id, "Z");
      await sleep(700);
      await w.a.run("finish", "2", w.id, "đáp Z");
    }],
    ["cả hai làm lúc mất mạng", "gốc|X sửa|Z", async (w) => {
      await w.a.run("net", false);
      await w.a.run("edit", "1", w.id, 2, "X sửa");
      await sleep(60);
      await w.a.run("ask", "2", w.id, "Z");
      await sleep(200);
      await w.a.run("net", true);
    }],
    ["thẻ 2 thử lại chính tin X", "gốc|X sửa|X=đáp lại X", async (w) => {
      await w.a.run("edit", "1", w.id, 2, "X sửa");
      await sleep(30);
      await w.a.run("retry", "2", w.id);
      await sleep(300);
      await w.a.run("finish", "2", w.id, "đáp lại X");
    }],
    ["thẻ 2 thử lại tin X, bản của máy chủ về trước lần lưu, thẻ 1 gửi tiếp", "gốc|X sửa|X=đáp lại X|W", async (w) => {
      await w.a.run("edit", "1", w.id, 2, "X sửa");
      await until(() => has(w.server(), "X sửa"));
      await w.a.run("retry", "2", w.id);
      await sleep(100);
      await Promise.all([w.a.run("finish", "2", w.id, "đáp lại X"), w.a.run("focus")]);
      await until(async () => has(await chatOn(w.a, w.id, "2"), "X sửa"));
      await w.a.run("ask", "1", w.id, "W");
    }],
    ["câu trả lời X đang chạy ở thẻ 2 từ trước lúc sửa", "gốc|X sửa", async (w) => {
      await w.a.run("retry", "2", w.id);
      await sleep(6);
      await w.a.run("edit", "1", w.id, 2, "X sửa");
      await sleep(300);
      await w.a.run("finish", "2", w.id, "đáp X cũ");
    }],
    ["thẻ 2 thử lại chính tin X rồi gửi tiếp", "gốc|X sửa|X=đáp lại X|Z", async (w) => {
      await w.a.run("edit", "1", w.id, 2, "X sửa");
      await sleep(30);
      await w.a.run("retry", "2", w.id);
      await sleep(300);
      await w.a.run("finish", "2", w.id, "đáp lại X");
      await sleep(3);
      await w.a.run("ask", "2", w.id, "Z");
    }],
    ["thẻ 2 gửi, thẻ 1 hoàn tác lần sửa, thẻ 2 gửi nữa", "gốc|X|Z|W", async (w) => {
      await w.a.run("keep", "1", w.id);
      await w.a.run("edit", "1", w.id, 2, "X sửa");
      await sleep(6);
      await w.a.run("ask", "2", w.id, "Z");
      await until(async () => has(await chatOn(w.a, w.id, "2"), "X sửa"));
      await w.a.run("undo", "1", w.id);
      await sleep(40);
      await w.a.run("ask", "2", w.id, "W");
    }],
  ];
  for (const [what, want, act] of stale) {
    const bad = [];
    await Promise.all([1, 2, 3, 4, 5].map(() => world(["a"], async (w) => {
      await w.a.run("open", "1");
      await w.a.run("newChat", "1", w.id, "gốc", "đáp gốc");
      await until(() => w.server());
      await sleep(80);
      await w.a.run("open", "2");
      await w.a.run("ask", "1", w.id, "X");
      await until(async () => has(await chatOn(w.a, w.id, "2"), "X") && has(w.server(), "X"));
      await sleep(300);
      await act(w);
      const seen = async () => [
        ...(await w.all()).map((c) => c.msgs),
        ...["1", "2"].map((t) => w.a.run("chats", t)),
        ...(await w.a.run("disk", "body")).map((r) => JSON.parse(r.s).msgs),
      ];
      // Mỗi lượt là câu hỏi; lượt nào câu trả lời không phải "đáp <câu hỏi>" thì ghi rõ câu trả lời.
      const turns = (q, r) => q.map((t, i) => (r[i] === `đáp ${t}` ? t : `${t}=${r[i]}`)).join("|");
      const said = (msgs, role) => msgs.filter((m) => m.role === role).map((m) => m.text);
      const lists = async () => (await Promise.all(await seen())).map((x) =>
        (x[0]?.users ? x.map((c) => turns(c.users, c.ai)).join(" + ") : turns(said(x, "user"), said(x, "ai"))));
      const good = (l) => l.length === 4 && l.every((x) => x === want);
      await until(async () => good(await lists()), 8000);
      // Đúng rồi thì phải giữ nguyên: không có lần đồng bộ nào sau đó làm nó đổi lại.
      await sleep(600);
      const l = await lists();
      if (!good(l)) bad.push(l);
    })));
    ok(!bad.length, `${what}: một đoạn chat, đủ tin, giống nhau ở máy chủ, hai thẻ và kho`, bad);
  }
  // Đổi tên ở máy B, máy A (chưa nhận bản đổi tên) sửa tin ngay sau đó: trộn giữ cả tin đã sửa lẫn tên mới.
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.a.run("ask", "1", w.id, "tin cũ");
    await until(async () => has(await chatOn(w.b, w.id), "tin cũ"));
    await w.b.run("rename", "1", w.id, "Tên mới");
    await sleep(800);
    await w.a.run("edit", "1", w.id, 2, "tin đã sửa");
    ok(await until(() => same(w.server(), "gốc", "tin đã sửa")), "đổi tên ở máy kia: tin cũ không sống lại",
      w.server());
    ok(await until(() => w.server()?.title === "Tên mới"), "… và tên mới còn", w.server()?.title);
  });

  console.log("7. Mạng chập chờn, đồng hồ lệch, bản app cũ");
  {
    let drop = 0;
    await world(
      ["a", "b"],
      async (w) => {
        await seed(w, w.a, w.b);
        drop = 1;
        await w.a.run("ask", "1", w.id, "mất trả lời");
        await until(() => has(w.server(), "mất trả lời"));
        await w.b.run("ask", "1", w.id, "tin B");
        ok(
          (await until(() => has(w.server(), "mất trả lời", "tin B"), 15_000)) && (await w.all()).length === 1,
          "máy chủ đã ghi mà thiết bị không nhận được trả lời: gửi lại không hỏng gì",
          w.server(),
        );
      },
      (q, u) => {
        if (q.method !== "PUT" || !drop) return null;
        drop--;
        CS.pushItems(u.id, q.body.items);
        return { status: 502, json: {} };
      },
    );
  }
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    const now = CS.itemsByKey(w.uid, [`chat:${w.id}`])[0];
    const [r] = CS.pushItems(w.uid, [
      {
        kind: "chat",
        id: String(w.id),
        upd: 5,
        base: now.upd,
        data: JSON.stringify({
          id: w.id,
          title: "T",
          msgs: [
            { role: "user", text: "gốc", time: JSON.parse(now.data).msgs[0].time },
            { role: "ai", text: "đáp gốc", time: 2 },
            { role: "user", text: "đồng hồ chậm", time: 3 },
          ],
        }),
      },
    ]);
    ok(r.ok && r.upd > now.upd, "đồng hồ chạy chậm mà sửa đúng bản hiện có: vẫn nhận, mốc tiến lên", r);
    ok(await until(async () => has(await chatOn(w.a, w.id), "đồng hồ chậm")), "thiết bị khác nhận được");
  });
  await world(["a", "old"], async (w) => {
    await seed(w, w.a, w.old);
    await w.a.run("ask", "1", w.id, "tin A");
    await until(() => has(w.server(), "tin A"));
    const was = CS.itemsByKey(w.uid, [`chat:${w.id}`])[0];
    const base = JSON.parse(was.data),
      stale = JSON.stringify({
        ...base,
        msgs: [
          ...base.msgs.slice(0, 2),
          { role: "user", text: "tin thẻ cũ", time: Date.now() },
          { role: "ai", text: "x", time: Date.now() },
        ],
      });
    const [r] = CS.pushItems(w.uid, [{ kind: "chat", id: String(w.id), upd: Date.now(), data: stale }]);
    ok(
      !r.ok && !r.error && r.upd === was.upd && has(w.server(), "tin A"),
      "thẻ bản cũ (không gửi base) đè mất tin của A: từ chối như bản cũ hơn, để nó lấy về và giữ bản sao",
      r,
    );
    const grown = JSON.stringify({
      ...base,
      msgs: [...base.msgs, { role: "user", text: "tin thẻ cũ", time: Date.now() }],
    });
    const [r2] = CS.pushItems(w.uid, [{ kind: "chat", id: String(w.id), upd: Date.now(), data: grown }]);
    ok(r2.ok && has(w.server(), "tin A", "tin thẻ cũ"), "thẻ bản cũ đã có đủ tin thì vẫn gửi được như trước", r2);
    ok(await until(async () => has(await chatOn(w.a, w.id), "tin thẻ cũ")), "thiết bị bản mới nhận được");
  });
  await world(["a", "b"], async (w) => {
    await seed(w, w.a, w.b);
    await w.b.run("net", false);
    await w.b.run("ask", "1", w.id, "trước khi cập nhật app");
    await sleep(60);
    await w.b.run("close", "1");
    const meta = await w.b.run("meta");
    delete meta.base;
    await w.b.run("setMeta", meta);
    await w.a.run("ask", "1", w.id, "tin A");
    await until(() => has(w.server(), "tin A"));
    await w.b.run("net", true);
    await w.b.run("open", "1");
    ok(
      await until(() => has(w.server(), "trước khi cập nhật app", "tin A")),
      "dữ liệu theo dõi của bản app cũ (không có base): giữ tin của cả hai",
      w.server(),
    );
  });
  await world(
    ["a", "b"],
    async (w) => {
      await seed(w, w.a, w.b);
      await w.a.run("ask", "1", w.id, "tin A");
      await until(() => has(w.server(), "tin A"));
      await w.b.run("ask", "1", w.id, "tin D");
      ok(
        (await until(
          async () =>
            has(await chatOn(w.b, w.id), "tin D") &&
            (await w.all()).some((c) => c.msgs.some((m) => m.text === "tin D")),
        )) && (await w.all()).some((c) => c.msgs.some((m) => m.text === "tin A")),
        "máy chủ chưa biết conflict (đang cập nhật): vẫn không mất tin",
        (await w.all()).map((c) => c.msgs.map((m) => m.text)),
      );
    },
    (q, u) => {
      if (q.method !== "PUT" || !q.body.items) return null;
      // Máy chủ bản cũ: bỏ qua base, không có trường conflict.
      return {
        status: 200,
        json: {
          results: CS.pushItems(
            u.id,
            q.body.items.map(({ base: _b, ...x }) => x),
          ),
        },
      };
    },
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
