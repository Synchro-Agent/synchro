// Khung Tệp, khung Thay đổi, việc git và phím Esc của Levitate, bằng thành phần thật trên trang trắng có đúng CSS; máy
// chủ là một ổ tệp giả trong bộ nhớ, từ chối ghi đè như máy chủ thật.
// - Tệp: tìm cả cây, tạo, đổi tên, xóa có hỏi, tải lên, kéo thả vào đúng thư mục; mất mạng thì nói lý do.
// - Đang sửa: đổi phiên vẫn còn, đóng thì hỏi, tệp đổi ở nơi khác thì cho chọn và so sánh.
// - Thay đổi: từng lượt và cả phiên, mở đúng tệp của dòng vừa bấm, không còn bản chụp thì nói rõ.
// - Tạo pull request khi còn tệp chưa commit: hỏi luôn trong hộp. Esc chỉ đóng lớp trên cùng.
// - Gói của Prism không chạy được ở đây: lý do thay cho nút Cài.
// Chạy tay: node tests/ui/levitate-files.mjs   SHOTS=<thư mục>: giữ ảnh.
import { openLev, sleep } from "../lib/levbundle.mjs";

const disk = new Map(Object.entries({ "src/lịch hẹn.ts": "export const ngay = 1;\n", "src/gia.ts": "export const gia = 2;\n",
  "README.md": "# Quán\n", "anh.png": "\0PNG" }));
const hash = (t) => `h${[...t].reduce((n, c) => (n * 31 + c.codePointAt(0)) | 0, 7)}`;
const fold = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
const ops = [];
let down = false, dirty = 2, gitCalls = [];
const now = (p) => (disk.has(p) ? { content: disk.get(p), hash: hash(disk.get(p)), size: disk.get(p).length }
  : { hash: "", gone: true });
const list = (dir) => {
  const at = dir === "." ? "" : `${dir}/`, out = new Map();
  for (const [p, t] of disk) {
    if (!p.startsWith(at)) continue;
    const [name, ...rest] = p.slice(at.length).split("/");
    if (name && name !== ".giu") out.set(name, { name, path: at + name, dir: rest.length > 0, size: t.length });
  }
  return [...out.values()].sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
};
const SNAP = { 1: [{ path: "src/gia.ts", state: "edit", add: 2, del: 1, binary: false },
  { path: "src/lịch hẹn.ts", state: "new", add: 1, del: 0, binary: false }],
3: [],
0: [{ path: "src/gia.ts", state: "edit", add: 3, del: 1, binary: false },
  { path: "cũ.css", state: "gone", add: 0, del: 9, binary: false }, { path: "anh.png", state: "new", add: 0, del: 0, binary: true }] };
const git = () => ({ git: true, repo: "quan/ca-phe", branch: "trang-chu", ahead: 1, behind: 0,
  files: Array.from({ length: dirty }, (_, i) => ({ path: `f${i}`, st: "M" })) });
const ws = (b) => {
  ops.push(b);
  if (down) return [503, { error: "Workspace đang bật, thử lại sau ít giây." }];
  if (b.op === "list") return { entries: list(b.path) };
  if (b.op === "find") {
    const files = [...disk.keys()].filter((p) => fold(p).includes(fold(b.q)));
    return { files, more: false };
  }
  if (b.op === "read") {
    const f = now(b.path);
    return f.gone ? [400, { error: "Không tìm thấy tệp" }] : b.path === "anh.png" ? { binary: true, hash: f.hash, size: 9 } : f;
  }
  if (b.op === "write") {
    const f = now(b.path);
    if (b.base !== undefined && f.hash !== b.base) return [409, { error: "Tệp đã đổi", conflict: true, ...f }];
    disk.set(b.path, b.content);
    return now(b.path);
  }
  if (b.op === "new") {
    if (disk.has(b.path)) return [400, { error: "Tên này đã có" }];
    disk.set(b.dir ? `${b.path}/.giu` : b.path, "");
    return {};
  }
  if (b.op === "mv") {
    for (const [p, t] of [...disk]) {
      if (p === b.path || p.startsWith(`${b.path}/`)) { disk.delete(p); disk.set(b.to + p.slice(b.path.length), t); }
    }
    return {};
  }
  if (b.op === "rm") { for (const p of [...disk.keys()]) if (p === b.path || p.startsWith(`${b.path}/`)) disk.delete(p); return {}; }
  if (b.op === "snap.turns") return { turns: [1] };
  if (b.op === "snap.diff") return SNAP[b.node] ? { files: SNAP[b.node] } : [404, { error: "Không còn bản chụp", snap: "none" }];
  if (b.op === "snap.patch") {
    return { path: b.path, binary: false, hunks: [{ id: "1", head: "@@ -1,2 +1,3 @@ export function tinh()",
      lines: [" const a = 1;", "-const gia = 1;", "+const gia = 2;", "+const thue = 0.1;"] }] };
  }
  if (b.op === "git") {
    gitCalls.push(b);
    if (b.action === "pr" && dirty && !b.commit && !b.leave) return [409, { error: "Còn tệp chưa commit", dirty }];
    if (b.commit) dirty = 0;
    return b.action === "pr" ? { ...git(), pr: { number: 12, url: "about:blank#pr", created: true } } : git();
  }
  return {};
};

const L = await openLev(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { FilesPane } from "./ui/codespace/solid/filespane";
import { ChangesPane } from "./ui/codespace/solid/changes";
import { CloseAsk } from "./ui/codespace/solid/fileview";
import * as D from "./ui/codespace/solid/filedocs";
import { useGitActs } from "./ui/codespace/solid/gitacts";
import { Dialog } from "./ui/codespace/attach";
import { Palette, useMenu, Popper } from "./ui/codespace/menus";
import { markPacks } from "./ui/codespace/hostpacks";
import { I18n } from "./ui/i18n";
import { usePref } from "./ui/store";
Object.assign(window, { D, markPacks, said: [], opened: [] });
window.open = (u) => { window.opened.push(u); return null; };
const say = (m) => window.said.push(m);
const TURNS = [{ id: 1, text: "Sửa giá" }, { id: 2, text: "Vẽ lại trang đầu" }];
function Git({ g }) {
  const a = useGitActs({ sid: 5, git: g, onGit: () => {}, say });
  window.git = a;
  return a.dialogs;
}
function Menu() {
  const m = useMenu();
  window.menu = m;
  return <div ref={m.ref}><button id="mb" onClick={() => m.setOpen(!m.open)}>menu</button>
    {m.open && <Popper anchor={{ current: document.getElementById("mb") }}><div id="mbox">menu mở</div></Popper>}</div>;
}
function App() {
  const [o, set] = useState({ k: "files", sid: 5, arg: undefined, desk: false, git: null, dlg: false, pal: false, busy: false });
  [, window.setLang] = usePref("uilang", "vi");
  window.put = (p) => set((x) => ({ ...x, ...p }));
  const { tabs, act } = D.useDocTabs(o.sid);
  window.tabs = tabs; window.act = act;
  return <div className="cs-root cs-stage" style={{ height: "100vh" }}><I18n />
    <div className="cs-pane" data-testid="pane" style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
      {o.k === "files" && <FilesPane sid={o.sid} act={act} visible say={say} desk={o.desk} />}
      {o.k === "changes" && <ChangesPane sid={o.sid} active hold={false} arg={o.arg} say={say} c={{ turns: () => TURNS,
        busy: o.busy, openPane: (k) => window.put({ k }) }} />}
    </div>
    <CloseAsk say={say} /><Git g={o.git} />
    {o.dlg && <Dialog label="Hộp" onClose={() => window.put({ dlg: false })}><Menu /></Dialog>}
    {o.pal && <Palette items={[{ t: "Nhánh mới", d: "GitHub", f: () => {} }]} onClose={() => window.put({ pal: false })} />}
  </div>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`, { port: 9667, name: "levfiles", css: ["solid"], api: (m, u, b, raw) => {
  if (u.pathname === "/api/ws") return ws(b);
  if (u.pathname === "/api/ws/upload") {
    const field = (k) => new RegExp(`name="${k}"\\r\\n\\r\\n([^\\r]*)`).exec(raw)[1];
    const at = field("dir"), p = (at === "." ? "" : `${at}/`) + field("name");
    if (p.endsWith("hong.txt")) return [400, { error: "Tên không hợp lệ" }];
    disk.set(p, "tải lên");
    return { path: p };
  }
  return undefined;
} });
const { t, ev, until, ok, click } = L;
const J = JSON.stringify;
const tid = (x) => `document.querySelector('[data-testid="${x}"]')`;
const row = (p) => `document.querySelector('.fp-row[title=${J(p)}]')`;
const rows = () => ev(`[...document.querySelectorAll(".fp-row")].map((e) => e.title)`);
const said = async (s) => until(`window.said.some((x) => x.includes(${J(s)}))`, 4000);
const item = (l) => `[...document.querySelectorAll('[role="menuitem"]')].find((e) => e.innerText.trim() === ${J(l)})`;
const fill = async (js, v) => ev(`(() => { const e = ${js};
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, ${J(v)});
  e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const esc = async () => { await t.key("Escape", "Escape", 27); await sleep(80); };
const put = async (o) => { await ev(`window.put(${J(o)})`); await sleep(120); };
const fits = () => ev(`(() => { const p = ${tid("pane")}; return document.documentElement.scrollWidth <= innerWidth
  && [...p.querySelectorAll("button, input, p, span")].every((e) => { const b = e.getBoundingClientRect();
    return !b.width || (b.right <= innerWidth + 1 && b.left >= -1); }); })()`);
const shots = async (name) => {
  for (const th of ["light", "dark"]) {
    await L.theme(th);
    for (const [w, h] of [[620, 760], [390, 844]]) {
      await t.size(w, h, w < 500); await sleep(150);
      ok(await fits(), `${name}: không tràn ngang ở ${w}`);
      await t.shot(`files-${name}-${th}-${w}`);
    }
  }
  await L.theme("light"); await t.size(620, 760); await sleep(80);
};
await t.size(620, 760);

console.log("— Cây tệp");
ok(await until(`!!${row("README.md")}`), "đọc được thư mục gốc", await rows());
ok(await ev(`!!document.querySelector('.cs-files-desk a[href="/download"]')`), "trên web có một dòng dẫn tới ứng dụng");
await click(row("src"));
ok(await until(`!!${row("src/gia.ts")}`), "mở thư mục thấy tệp bên trong");
await shots("cay");
await fill(`document.querySelector(".fp-search input")`, "lich");
ok(await until(`document.querySelectorAll(".fp-row").length === 1 && !!${row("src/lịch hẹn.ts")}`), "tìm không dấu trong cả cây",
  await rows());
await fill(`document.querySelector(".fp-search input")`, "khong-co");
ok(await until(`document.querySelector(".fp-rows").innerText.includes("Không có tệp nào khớp")`), "không thấy thì nói rõ");
await fill(`document.querySelector(".fp-search input")`, "");

console.log("— Tạo, đổi tên, xóa");
await click(tid("cs-files-add"));
await shots("menu");
await click(tid("cs-dir-new"));
await fill(tid("cs-ask-input"), "a/../b");
ok(await ev(`${tid("cs-ask-ok")}.disabled || !!document.querySelector(".cs-ask-bad, [role=alert]")`), "tên sai không tạo được");
await fill(tid("cs-ask-input"), "trang");
await click(tid("cs-ask-ok"));
ok(await until(`!!${row("trang")}`), "tạo thư mục", await rows());
await ev(`${row("trang")}.closest(".cs-frow").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
await sleep(80);
await click(tid("cs-file-new"));
await fill(tid("cs-ask-input"), "dau.html");
await click(tid("cs-ask-ok"));
ok(await until(`window.act === "trang/dau.html"`) && disk.has("trang/dau.html"), "tệp mới nằm trong thư mục vừa chọn và mở ra");
await ev(`window.D.setAct(5, null)`);
ok(await until(`!!${row("trang/dau.html")}`), "về cây thấy tệp mới", await rows());
await ev(`${row("trang/dau.html")}.nextElementSibling.click()`); await sleep(80);
await click(tid("cs-file-name"));
await fill(tid("cs-ask-input"), "trang chu.html");
await click(tid("cs-ask-ok"));
ok(await until(`!!${row("trang/trang chu.html")}`) && await ev(`window.tabs.some((x) => x.path === "trang/trang chu.html")`),
  "đổi tên: cây và thẻ đang mở cùng đổi", await ev("window.tabs"));
await ev(`${row("trang/trang chu.html")}.nextElementSibling.click()`); await sleep(80);
await click(tid("cs-file-rm"));
ok(disk.has("trang/trang chu.html") && await ev(`!!${tid("cs-file-rm-ok")}`), "xóa thì hỏi trước");
await shots("xoa");
await esc();
ok(await ev(`!${tid("cs-file-rm-ok")}`) && disk.has("trang/trang chu.html"), "Esc: không xóa");
await ev(`${row("trang/trang chu.html")}.nextElementSibling.click()`); await sleep(80);
await click(tid("cs-file-rm"));
await click(tid("cs-file-rm-ok"));
ok(await until(`!${row("trang/trang chu.html")}`) && !disk.has("trang/trang chu.html")
  && await ev("window.tabs.length === 0"), "đồng ý mới xóa, thẻ của nó đóng theo");

console.log("— Tải lên, kéo thả");
await ev(`(() => { const d = new DataTransfer(); d.items.add(new File(["1"], "mau.css"));
  d.items.add(new File(["2"], "hong.txt")); const i = ${tid("cs-files-pick")}; i.files = d.files;
  i.dispatchEvent(new Event("change", { bubbles: true })); })()`);
ok(await said("hong.txt: Tên không hợp lệ") && disk.has("mau.css"), "một tệp hỏng không chặn tệp khác, có nói lý do",
  await ev("window.said"));
await ev(`(() => { const d = new DataTransfer(); d.items.add(new File(["3"], "tha.txt")); const r = ${row("src/gia.ts")};
  for (const k of ["dragover", "drop"]) r.dispatchEvent(new DragEvent(k, { bubbles: true, cancelable: true, dataTransfer: d }));
})()`);
ok(await until(`!!${row("src/tha.txt")}`) && disk.has("src/tha.txt"), "thả lên một tệp thì vào thư mục chứa nó", [...disk.keys()]);

console.log("— Đang sửa dở");
await click(row("src/gia.ts"));
ok(await until(`window.act === "src/gia.ts"`), "mở tệp");
await ev(`window.D.editDoc(5, "src/gia.ts", "export const gia = 3;\\n")`);
ok(await until(`window.tabs[0].title.endsWith("•")`), "thẻ có dấu chưa lưu");
await put({ sid: 6 }); await put({ sid: 5 });
ok(await ev(`window.D.openOf(5).docs[0].content.includes("gia = 3")`), "sang phiên khác rồi về: phần đang sửa còn nguyên");
disk.set("src/gia.ts", "export const gia = 9;\n");
await ev(`window.D.refreshDoc(5, "src/gia.ts")`);
ok(await until(`!!${tid("cs-clash")}`), "tệp đổi ở nơi khác: hỏi giữ bản nào");
await sleep(300);
const bg = (q) => `getComputedStyle(document.querySelector("${q}")).backgroundColor`;
await L.theme("dark");
ok(await until(`${bg(".fp-ed .monaco-editor")} === ${bg("body")}`), "trình soạn mang nền của khung",
  await ev(`[${bg(".fp-ed .monaco-editor")}, ${bg("body")}]`));
await L.theme("light");
await shots("trung");
await click(tid("cs-clash-compare"));
ok(await until(`!!${tid("cs-compare")} && !document.querySelector("[data-active-file-uri]")`), "xem hai bản cạnh nhau");
await click(tid("cs-clash-mine"));
ok(await until(`!${tid("cs-clash")}`) && disk.get("src/gia.ts").includes("gia = 3"), "giữ bản của mình thì ghi đè",
  disk.get("src/gia.ts"));
await ev(`window.D.editDoc(5, "src/gia.ts", "nháp")`);
await ev(`window.D.closeDoc(5, "src/gia.ts")`);
ok(await until(`!!${tid("cs-close-save")}`), "đóng tệp sửa dở thì hỏi");
await shots("dong");
await esc();
ok(await ev(`!${tid("cs-close-save")} && window.tabs.length === 1`), "Esc: vẫn mở");
await ev(`window.D.closeDoc(5, "src/gia.ts")`); await sleep(80);
await click(tid("cs-close-drop"));
ok(await until(`window.tabs.length === 0`) && !disk.get("src/gia.ts").includes("nháp"), "Không lưu: đóng, tệp giữ nguyên");
await until(`!!${row("anh.png")}`);
await click(row("anh.png"));
ok(await until(`!!${tid("binary-file-no-preview")}`), "tệp nhị phân có nút tải về");
await ev(`window.D.dropDoc(5, "anh.png")`);
down = true;
await put({ sid: 7 });
ok(await until(`document.querySelector(".fp-rows").innerText.includes("Workspace đang bật")`), "không đọc được thì nói lý do");
await shots("loi");
down = false;
await click(`document.querySelector('.fp-rows .cs-chip')`);
ok(await until(`!!${row("README.md")}`), "Thử lại đọc được");
await put({ desk: true });
ok(await ev(`!document.querySelector(".cs-files-desk")`), "trong ứng dụng không có dòng mời tải ứng dụng");

console.log("— Khung Thay đổi");
await put({ k: "changes", sid: 5, arg: { path: "src/lịch hẹn.ts", node: 1 } });
ok(await until(`document.querySelectorAll('[data-testid="cs-chg-file"]').length === 2`), "một lượt: đủ tệp của lượt đó");
ok(await until(`document.querySelectorAll(".cs-chg-p").length === 1
  && !!document.querySelector('[data-testid="cs-chg-file"][data-state="new"] .cs-chg-p')`), "mở đúng tệp vừa bấm");
ok(await ev(`${tid("cs-chg-sum")}.innerText.replace(/\\s+/g, " ").trim()`) === "2 tệp +3 −1", "tổng số dòng đúng",
  await ev(`${tid("cs-chg-sum")}.innerText`));
await shots("doi");
await click(tid("cs-chg-which"));
ok(await ev(`document.querySelectorAll('[data-testid="cs-chg-turn"]').length`) === 1, "chỉ chọn được lượt còn bản chụp");
await click(tid("cs-chg-whole"));
ok(await until(`document.querySelectorAll('[data-testid="cs-chg-file"]').length === 3`), "cả phiên: gồm tệp đã xóa và tệp ảnh");
await shots("ca-phien");
await put({ arg: { node: 2 } });
ok(await until(`${tid("cs-chg-none")}?.innerText.includes("không còn bản chụp")`), "lượt không còn bản chụp thì nói rõ");
await click(`${tid("cs-chg-none")}.querySelector("button")`);
ok(await until(`document.querySelectorAll('[data-testid="cs-chg-file"]').length === 3`), "có lối sang cả phiên");
await put({ arg: { node: 3 } });
ok(await until(`${tid("cs-chg-none")}?.innerText.includes("Lượt này không đổi tệp nào")`), "lượt không đổi tệp thì nói rõ");
await click(tid("cs-chg-all"));
ok(await until(`document.querySelectorAll('[data-testid="cs-chg-file"]').length === 3`), "và cũng có lối sang cả phiên");
await click(tid("cs-chg-open"));
ok(await until(`window.act === "src/gia.ts" && !!document.querySelector("[data-active-file-uri]")`), "mở tệp từ khung Thay đổi");

console.log("— Tạo pull request");
await put({ git: git() });
await ev(`window.git.ask("pr")`); await sleep(100);
await fill(tid("cs-ask-input"), "Trang giá mới");
ok(await ev(`${tid("cs-pr-commit")}.value`) === "Trang giá mới", "nội dung commit theo tiêu đề cho tới khi tự sửa");
await fill(tid("cs-pr-commit"), "Tính lại giá");
await shots("pr");
await click(tid("cs-ask-ok"));
ok(await until(`window.opened.length === 1`) && J(gitCalls.at(-1)) === J({ op: "git", sid: "5", action: "pr",
  title: "Trang giá mới", commit: "Tính lại giá" }), "commit rồi tạo, một yêu cầu", gitCalls.at(-1));
dirty = 3;
await put({ git: { ...git(), files: [] } });
await ev(`window.git.ask("pr")`); await sleep(100);
await fill(tid("cs-ask-input"), "Lần hai");
await click(tid("cs-ask-ok"));
ok(await until(`!!${tid("cs-pr-commit")}`) && await ev(`${tid("cs-ask-input")}.value`) === "Lần hai",
  "trang chưa biết còn tệp chưa commit: hỏi lại, giữ tiêu đề đã gõ");
await click(tid("cs-pr-leave"));
await until(`window.opened.length === 2`);
ok(gitCalls.at(-1).leave === true && !gitCalls.at(-1).commit, "chỉ gửi phần đã commit", gitCalls.at(-1));

console.log("— Esc");
await put({ dlg: true });
await click(`document.getElementById("mb")`);
await esc();
ok(await ev(`!document.getElementById("mbox") && !!document.getElementById("mb")`), "menu trong hộp thoại: chỉ menu đóng");
await put({ pal: true }); await esc();
ok(await ev(`!document.querySelector(".cs-pal") && !!document.getElementById("mb")`), "bảng lệnh trên hộp thoại: chỉ bảng đóng");
await esc();
ok(await ev(`!document.getElementById("mb")`), "lần nữa mới đóng hộp thoại");

console.log("— Gói không chạy được");
const pack = await ev(`(() => { const d = document.createElement("div");
  d.innerHTML = ["wallpaper-scene-engine", "periodic-keyboard-3d"].map((id) => '<div class="dock-dlc-node" data-dlc-id="' + id
    + '"><div class="dock-row-info"><span class="ctrl-label">gốc</span><span class="ctrl-desc">gốc</span></div>'
    + '<button data-dock-action="dlc-install">Cài</button></div>').join("");
  window.markPacks(d); window.markPacks(d);
  return [...d.children].map((e) => [e.innerText || e.textContent, !!e.querySelector("button")]); })()`);
ok(pack[0][0].includes("chương trình Windows") && !pack[0][1] && pack[1][0].includes("gốc") && pack[1][1],
  "gói của Windows có lý do thay nút Cài, gói khác giữ nguyên", pack);

console.log("— Tiếng Anh");
await ev(`window.setLang("en")`); await sleep(200);
const VI = /[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i;
const left = async () => (await ev(`(() => { const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode, p = n.parentElement;
    if (!p.closest("[data-notr], script, style, .cs-ed, .fp-ed, .fp-diff")) out.push(n.data.trim()); }
  for (const e of document.querySelectorAll("[aria-label], [placeholder]")) if (!e.closest("[data-notr]"))
    out.push(e.getAttribute("aria-label") ?? "", e.getAttribute("placeholder") ?? "");
  return out; })()`)).filter((x) => VI.test(x));
await put({ k: "files", sid: 8, desk: false });
await until(`!!${row("README.md")}`);
await click(tid("cs-files-add"));
ok(!(await left()).length, "khung Tệp không còn chữ tiếng Việt", await left());
await shots("en-cay"); await esc();
await put({ k: "changes", arg: { node: 0 } }); await sleep(300);
ok(!(await left()).length, "khung Thay đổi không còn chữ tiếng Việt", await left());
await put({ git: { ...git(), files: [{}, {}] } });
await ev(`window.git.ask("pr")`); await sleep(100);
ok(!(await left()).length, "hộp tạo pull request không còn chữ tiếng Việt", await left());
await shots("en-pr");
await L.end();
