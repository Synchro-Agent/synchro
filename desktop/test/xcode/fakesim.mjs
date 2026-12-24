// synchro-sim giả: cùng giao thức với native/sim, không đụng máy giả lập nào. Tham số đầu là thư mục trạng thái: tệp
// "sim" chọn kịch bản (ready, off, crash, nokit, nokeys, jpeg: hình là ảnh trong tệp "screen"),
// "ops" ghi lại lệnh đã nhận, "sim-pid" các lần mở.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const dir = process.argv[2];
const mode = fs.readFileSync(path.join(dir, "sim"), "utf8").trim();
const say = (kind, b) => {
  const h = Buffer.alloc(5);
  h.writeUInt32BE(b.length + 1, 0);
  h[4] = kind;
  process.stdout.write(Buffer.concat([h, b]));
};
const json = (o) => say(1, Buffer.from(JSON.stringify(o)));
fs.appendFileSync(path.join(dir, "sim-pid"), `${process.pid}\n`);

let turn = 0;
let seq = 0;
let acked = 0;
let on = false;
let key = true;
// Số lần hỏi đầu tiên mà app chưa khai phần tử nào (tệp "sim-bare"); có thêm tệp "sim-half" thì mới khai một phần.
let bare = fs.existsSync(path.join(dir, "sim-bare")) ? Number(fs.readFileSync(path.join(dir, "sim-bare"), "utf8")) : 0;
// Thao tác đang chạy dở (tệp "sim-slow": số mili giây mỗi thao tác); bị hủy thì trả lời cancelled như bản thật.
let going = null;
const cut = () => {
  if (!going) return;
  clearTimeout(going.timer);
  json({ id: going.id, error: "cancelled" });
  going = null;
};
let field = { r: "AXTextField", s: "", l: "Tên", v: "" };
const ready = () => json({ ev: "ready", api: 1, screen: { w: 1206, h: 2622, turn, source: "screen", id: 1 },
  touch: mode !== "nokeys", keys: mode !== "nokeys", paste: true, tree: mode !== "nokeys" });
const frame = () => {
  if (!on || seq - acked >= 4) return;
  const jpeg = mode === "jpeg";
  const b = jpeg ? Buffer.concat([Buffer.alloc(28), JPG]) : Buffer.alloc(40);
  b[0] = key ? 1 : 0;
  b[1] = jpeg ? 1 : 0;
  b.writeUInt16BE(turn, 2);
  b.writeUInt32BE(++seq, 4);
  b.writeUInt32BE(1206, 16);
  b.writeUInt32BE(2622, 20);
  key = false;
  say(2, b);
};
const TREE = [{ r: "AXButton", s: "", l: "Tăng", v: "", i: "", on: true, f: [100, 200, 60, 40] },
  { r: "AXStaticText", s: "", l: "Tăng", v: "", i: "", on: true, f: [110, 205, 40, 30] },
  { r: "AXButton", s: "", l: "Xóa", v: "", i: "a", on: true, f: [0, 0, 20, 20] },
  { r: "AXButton", s: "", l: "Xóa", v: "", i: "b", on: true, f: [0, 100, 20, 20] }];
const early = fs.existsSync(path.join(dir, "sim-half")) ? TREE.filter((n) => n.l !== "Tăng") : [];
const JPG = fs.readFileSync(path.join(dir, "screen"));

const run = (m) => {
  const ok = (r = {}) => m.id && json({ id: m.id, ...r });
  switch (m.op) {
    // Như bản thật: người xem mới không bao giờ báo nhận những khung gửi trước đó.
    case "view": on = m.on; key = true; acked = seq; return ok();
    case "ack": acked = m.seq; return;
    case "key_frame": key = true; acked = seq; return frame();
    case "shot": { const b = Buffer.alloc(4); b.writeUInt32BE(m.id); return say(3, Buffer.concat([b, JPG])); }
    case "tree":
      if (fs.existsSync(path.join(dir, "sim-lag"))) return void setTimeout(() => ok({ app: "Mẫu", pid: 1, list: TREE,
        size: [402, 874], cut: false }), 400);
      return ok({ app: "Mẫu", pid: 1, list: bare-- > 0 ? early : TREE, size: [402, 874], cut: false });
    case "focus":
      if (fs.existsSync(path.join(dir, "sim-nofocus"))) return ok();
      return ok(fs.existsSync(path.join(dir, "sim-secure")) ? { ...field, s: "AXSecureTextField", v: "" } : field);
    case "text":
      // App không nhận chữ dán.
      if (fs.existsSync(path.join(dir, "sim-refuse"))) return ok({ error: "not_typed" });
      field = { ...field, v: field.v + m.text }; return ok();
    case "rotate": turn = [0, 0, 180, 270, 90][m.to]; json({ ev: "turn", turn }); return ok();
    case "gesture":
      if (fs.existsSync(path.join(dir, "sim-hang"))) return;
      json({ ev: "touch", phase: "down", p: m.steps[0].slice(1) });
      if (fs.existsSync(path.join(dir, "sim-slow"))) {
        going = { id: m.id, timer: setTimeout(() => {
          going = null;
          ok();
        }, Number(fs.readFileSync(path.join(dir, "sim-slow"), "utf8"))) };
        return;
      }
      json({ ev: "touch", phase: "up", p: m.steps.at(-1).slice(1) });
      return ok();
    case "cancel": cut(); return ok();
    case "touch": if (m.phase === "down") cut(); return ok();
    case "settle": return ok({ calm: true, ms: 10 });
    default: ok();
  }
};
if (mode === "nokit") {
  json({ ev: "fatal", code: "no_api", message: "SimDevice" });
  process.exitCode = 3;
} else {
  if (mode === "off") json({ ev: "gone", why: "off" });
  else ready();
  setInterval(frame, 5);
  readline.createInterface({ input: process.stdin }).on("line", (l) => {
    const m = JSON.parse(l);
    fs.appendFileSync(path.join(dir, "ops"), `${l}\n`);
    if (mode === "crash" && m.op !== "ack") process.exit(9);
    run(m);
  }).on("close", () => process.exit(0));
  // Kiểm thử báo máy bật hay tắt bằng tín hiệu.
  process.on("SIGUSR2", () => {
    on = false;
    json({ ev: "gone", why: "shutdown" });
  });
  process.on("SIGHUP", ready);
}
