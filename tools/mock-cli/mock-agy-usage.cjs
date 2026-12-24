// Hạn mức của Antigravity CLI giả lập: lệnh `agy usage --json` (có từ 1.5.22), `agy -p "/usage"` (từ 1.2.15) và bảng
// /usage trong terminal. Dạng JSON theo tài liệu và các bản ghi công khai của lệnh thật; màn hình của các bản sau 1.4.7
// là phỏng đoán có chủ ý khác nhau, để bộ đọc phải nhận theo cấu trúc.
// mock-cli.json: agyVersion → số bản; agyUsage → cách lệnh trả lời; agyPanel → màn hình khi mở tương tác. Mọi phím gõ
// vào màn hình ghi ở panel-input.log.
const C = require(require("path").join(__dirname, "mock-cli-common.cjs"));
const { fs, path } = C;
const H = 3600e3, D = 24 * H, NAMES = { weekly: "Weekly Limit Remaining", "5h": "Five Hour Limit Remaining" };
const bucket = (id, left, ms, more = {}) => {
  const window = id.endsWith("weekly") ? "weekly" : "5h";
  const reset = ms ? { reset_time: new Date(Date.now() + ms).toISOString() } : {};
  return { id, name: NAMES[window], window, remaining_fraction: left, ...reset, ...more };
};

/** Phần còn lại theo số lượt đã chạy của tài khoản. */
const left = (gem) => {
  const n = C.totalTurns(gem);
  return { h5: Math.max(0, 100 - n * 12), week: Math.max(0, 100 - n * 4) };
};
function groups(gem, how) {
  const { h5, week } = left(gem);
  const g = [{ name: "Gemini Models", description: "Models within this group: Gemini Flash, Gemini Pro",
    buckets: [bucket("gemini-weekly", week / 100, 5 * D), bucket("gemini-5h", h5 / 100, 3.2 * H)] },
  { name: "Claude and GPT models", description: "Models within this group: Claude Opus, Claude Sonnet, GPT-OSS",
    buckets: [bucket("3p-weekly", 1, 5 * D), bucket("3p-5h", 1, 5 * H)] }];
  if (how === "own") g.push({ name: "Gemini 4 Argon", buckets: [bucket("gemini-argon-wtu-weekly", 0, 2 * D)] });
  // Chưa dùng lần nào: mốc năm 1970; chỉ báo số lượt; mục đã tắt.
  if (how === "odd") {
    g[0].buckets = [bucket("gemini-weekly", 1, 0, { reset_time: "1970-01-01T00:00:00Z" }),
      { id: "gemini-5h", name: NAMES["5h"], window: "5h", remaining_amount: 12 }];
    g[1].buckets[1].disabled = true;
  }
  return how === "info" ? [{ name: "Shared pool", description: "Your organization shares one quota." }] : g;
}
/** `agy usage --json`, hay `-p "/usage"` (viaPrint) bọc trong kết quả của một lượt. */
async function report(gem, ready, viaPrint) {
  const how = C.cfg.agyUsage ?? "";
  if (how === "hang") await C.sleep(120_000);
  const stop = (code, s) => { console.error(s); process.exit(code); };
  if (how === "unknown") stop(1, 'Error: unknown command "usage" for "agy"');
  if (how === "signin") stop(1, "Error: authentication required. Please sign in.");
  if (how === "fail") stop(1, "Error: failed to load quota for nguyen.van.a@example.com");
  // Chưa ai thấy lệnh thật trả gì khi tài khoản chưa qua màn hình làm quen: giả lập coi là không trả số.
  if (!ready) stop(1, "Error: first-run setup is not complete.");
  if (how === "text") {
    const { h5, week } = left(gem);
    return console.log(`Gemini Models          Weekly Limit     ${week}% remaining   Resets in 5d 2h\n`
      + `Gemini Models          Five Hour Limit  ${h5}% remaining   Resets in 3h 12m\n`
      + "Claude and GPT models  Weekly Limit     100% remaining  Resets in 5d 2h");
  }
  const command = { name: "usage", data: { description: "Models & Quota", groups: groups(gem, how) } };
  const turn = viaPrint ? { status: "SUCCESS", response: "", num_turns: 0, usage: { total_tokens: 0 } } : {};
  return console.log(JSON.stringify({ ...turn, command }));
}

// ---------------------------------------------------------------- màn hình tương tác
const bar = (p) => `[${"█".repeat(Math.round(p / 5))}${"░".repeat(20 - Math.round(p / 5))}]`;
const ASK = {
  trust: ["Do you trust the files in this folder?", "/home/nguyenvana/engine/work", "", "> 1. Yes, I trust this folder",
    "  2. No, exit", "", "enter Confirm · esc Cancel"],
  terms: ["Updated Terms of Service", "", "> [ ] Help improve Antigravity CLI", "[Previous]   [Done]"],
  update: ["A new version of Antigravity CLI is available.", "", "> Update now", "  Skip this version", "",
    "↑/↓ Navigate · enter Select"],
  yesno: ["Import settings from another editor? [y/N]", ">"],
  // Trả lời bằng cách gõ trên một dòng "> ": trông gần như ô chat trống.
  trustline: ["Do you trust the files in this folder?", "Type yes to continue, no to exit.", ">"],
  termsline: ["Please read the Terms of Service.", "Type accept to agree:", ">"],
  name: ["What should we call you?", ">"],
  namebox: ["What should we call you?", "╭──────────────╮", "│ >            │", "╰──────────────╯"],
  // Menu có nhiều dòng chữ bên dưới; mục đang chọn mở đầu như chữ mờ của ô chat.
  menu: ["How should commands run?", "", "> Allow everything", "  Runs every command without asking", "  Ask first",
    "  Shows each command before it runs", "", "↑/↓ Navigate · enter Select", "Tip: change this later in settings",
    "Tip: a allows, s skips", "Tip: rules live in the config file", "Tip: press g for the guide"],
  askfirst: ["How should commands run?", "", "  Allow everything", "> Ask first", "", "↑/↓ Navigate · enter Select",
    "Tip: change this later in settings", "Tip: a allows, s skips", "Tip: rules live in the config file",
    "Tip: press g for the guide"],
};
const ODD = ["Xin chao Nguyen Van A (nguyen.van.a@example.com)",
  "Project lively-cedar-448213 /home/nguyenvana/secret/x",
  "Pick up where you left off", "Weekly digest ready"];
const table = (gem, how) => {
  const { h5, week } = left(gem);
  if (how === "used") return ["Usage", "", "Gemini", `  Week     ${bar(100 - week)} ${100 - week}% used`,
    "           Resets in 3d 3h 59m", `  5h       ${bar(100 - h5)} ${100 - h5}% used`, "           Resets in 3h 12m",
    "Third-party models", "  Week     [░░░░] 0% used", "           Resets in 3d 3h 59m",
    "Nano pool", "  Week     [████] 100% used", "           Resets in 6d", "PLAN", "  Google AI Pro · /upgrade"];
  return ["Models & Quota", "Account: nguyen.van.a@example.com", "GEMINI MODELS",
    "  Models within this group: Gemini Flash, Gemini Pro", "  Weekly Limit Remaining", `  ${bar(week)} ${week}%`,
    "  Refreshes in 5d 2h 2m", "  Five Hour Limit Remaining", `  ${bar(h5)} ${h5}%`, "  Refreshes in 3h 12m",
    "CLAUDE AND GPT MODELS", "  Weekly Limit Remaining", `  ${bar(100)} 100%`, "  Refreshes in 5d 2h",
    "  Five Hour Limit Remaining", "  Quota info unavailable", "PLAN", "  Google AI Pro"];
};
async function panel(gem, how) {
  const log = path.join(gem, "antigravity-cli", "panel-input.log"), out = (s) => process.stdout.write(s);
  process.stdin.setRawMode(true);
  let text = "", shown = "", enters = 0, open = false, tick = 0;
  const card = ["┌ New: Gemini 4 Argon · read the updated terms and pick a theme with /config ┐"];
  const draw = () => {
    if (how === "odd") return out(`\x1b[2J\x1b[H${ODD.join("\r\n")}`);
    if (ASK[how]) return out(`\x1b[2J\x1b[H${ASK[how].join("\r\n")}`);
    const top = open ? table(gem, how) : ["Antigravity CLI", "Signed in as nguyen.van.a@example.com", ...card];
    const sub = text.startsWith("/") && !open ? ["  /usage  Show model quota", "  /upgrade  See plans"] : [];
    const body = open && how === "spin" ? [`${"⣾⣽⣻⢿"[tick++ % 4]} Loading quota… ${tick}s`] : top;
    const box = open ? ["↑/↓ Scroll · esc Close"]
      : how === "plainbox" ? [`> ${text}`, "? for shortcuts"]
      : ["╭──────────────╮", `│ > ${text || "Ask anything"} │`, "╰──────────────╯", ...sub, "? for shortcuts"];
    // Vẽ lại như lúc đổi cỡ cửa sổ: xóa màn hình, về góc trên; riêng "redraw" còn xóa phần đã cuộn sau khi vẽ xong.
    const scr = [...body, "", ...box].join("\r\n");
    return out(`\x1b[?2026h\x1b[2J\x1b[H${scr}${how === "redraw" ? "\x1b[3J" : ""}\x1b[?2026l`);
  };
  process.stdin.on("data", (d) => {
    for (const k of String(d)) {
      fs.appendFileSync(log, `${JSON.stringify(k)}\n`);
      if (how === "deaf" || how === "odd" || ASK[how]) continue;
      if (k === "\x1b") { open = false; text = ""; } else if (k === "\r") {
        enters++;
        if (text === "/exit") process.exit(0);
        // "suggest": Enter đầu chỉ chọn gợi ý, Enter sau mới chạy lệnh.
        if (text === "/usage" && (how !== "suggest" || enters > 1)) { open = true; text = ""; }
      } else text += k;
      if (text + open !== shown) { shown = text + open; draw(); }
    }
  });
  if (how === "die") { out("Error: could not start the local server\r\n"); process.exit(1); }
  if (how === "slow") await C.sleep(6000);
  draw();
  if (how === "spin") setInterval(draw, 200);
  await new Promise(() => {});
}
module.exports = { report, panel };
