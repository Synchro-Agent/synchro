// Cửa sổ bật lên của tiện ích Synchro: ghép nối bằng mã, hai kết nối Web và Desktop (mỗi mục ghép, ngắt, tạm dừng, dừng
// riêng), quyền điều khiển (mọi tab / chỉ nhóm tab Synchro), chia sẻ tab đang xem.
// Đầu cửa sổ là khối "cầu nối" (trình duyệt này ⟷ Synchro) dựng một lần rồi chỉ đổi lớp theo trạng thái, nên nhịp chạy trên cầu không giật
// khi cửa sổ vẽ lại; phần dưới (#app) vẽ lại mỗi lần trạng thái đổi.
import { SERVER } from "./config.js";
import { said, t } from "./i18n.js";
import { lockup, mark } from "./brand.js";
import { PH } from "./phosphor.js";

const $ = (s) => document.querySelector(s);
const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === "on") for (const [ev, f] of Object.entries(v)) e.addEventListener(ev, f); else if (k.startsWith("aria") || k === "role") e.setAttribute(k.replace(/^aria([A-Z])/, (_, c) => `aria-${c.toLowerCase()}`), v); else if (v !== undefined && v !== false) e[k] = v; } e.append(...kids.flat().filter((x) => x != null && x !== false)); return e; };
// Biểu tượng: Phosphor Regular như app (extension/phosphor.js, lưới 256), tô bằng màu chữ, dựng bằng DOM.
const icon = (n) => {
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 256 256"); s.setAttribute("class", "ic"); s.setAttribute("aria-hidden", "true");
  for (const [tag, attrs] of PH[n] ?? []) { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); s.append(e); }
  return s;
};
const ask = (m) => chrome.runtime.sendMessage(m);
// Đang chạy: mark của logo xoay theo nhịp đồng bộ (như loader trong app), thay cho chấm / vòng quay.
const loader = (px) => mark(px, "mk-load");
const host = (u) => String(u || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
// Mã ghép nối luôn hiện dạng ABCD-EFGH khi gõ / dán.
const fmtCode = (v) => { const c = v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8); return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c; };
for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(el.dataset.t);
// Logo đầu cửa sổ: mở ra thì hai nửa đang khớp thành vòng tròn tách ra thành chữ S; rê chuột thì khớp lại; ghép nối xong thì khớp pha một nhịp.
const logo = lockup(17, "intro");
$("#logo").append(logo);
const synced = () => { logo.classList.remove("intro", "synced"); void logo.getBoundingClientRect(); logo.classList.add("synced"); };
// Báo theme cho background (dự phòng khi trình duyệt không có chrome.offscreen): logo trên thanh công cụ đổi theo.
chrome.runtime.sendMessage({ op: "theme", dark: matchMedia("(prefers-color-scheme: dark)").matches }).catch(() => {});

let busy = false, err = "", codeVal = "", srvVal = null, srvEdit = false, shake = false;
// land: mục vừa làm xong, để con trỏ bàn phím về đúng dòng đó khi nút vừa bấm không còn.
let land = "";
// open: mục đang mở ô nhập mã; cut: mục đang hỏi "Ngắt?"; note: { slot, text } khi mã thuộc nơi khác với mục vừa bấm.
let open = "", cut = "", note = null;

// ---------------------------------------------------------------- khối cầu nối: nút trình duyệt — đường nối có nhịp chạy — nút Synchro
const hero = $("#hero");
const synMark = mark(20);
const chip = h("span", { className: "chip" });
const hTitle = h("h1", {}), hSub = h("p", { className: "sub" });
hero.append(
  h("div", { className: "stage", ariaHidden: "true" },
    h("div", { className: "bridge" },
      h("span", { className: "node nb" }, icon("tab")),
      h("span", { className: "track" }, h("i", { className: "wire" }), h("i", { className: "pulse" }), chip),
      h("span", { className: "node ns" }, synMark)),
    h("div", { className: "caps" }, h("span", {}, t("nodeBrowser")), h("span", {}, "Synchro"))),
  h("div", { className: "copy" }, hTitle, hSub));
let chipFor = "";
function paintHero(state, title, sub, { bad = false } = {}) {
  hero.className = `hero s-${state}`;
  synMark.classList.toggle("mk-load", state === "acting" || state === "connecting");
  const c = { unpaired: "link", paused: "pause", offline: "alert", online: "check" }[state] ?? "";
  if (c !== chipFor) { chipFor = c; chip.replaceChildren(...(c ? [icon(c)] : [])); }
  hTitle.textContent = title;
  hSub.textContent = sub || "";
  hSub.classList.toggle("bad", !!bad);
}

// Mã ghép nối 8 ô (ABCD-EFGH): ô nhập thật phủ lên trên (gõ, dán, đọc màn hình như ô nhập thường), các ô chỉ để hiển thị.
function codeBox() {
  const code = h("input", { type: "text", id: "code", className: "code", value: codeVal, maxLength: 9, autocomplete: "one-time-code", spellcheck: false, ariaLabel: t("code"), placeholder: "ABCD-EFGH" });
  const cells = Array.from({ length: 8 }, () => h("span", { className: "cell" }));
  const box = h("div", { className: `otp${shake ? " shake" : ""}${err ? " bad" : ""}` },
    h("div", { className: "cells", ariaHidden: "true" }, ...cells.slice(0, 4), h("span", { className: "dash" }), ...cells.slice(4)), code);
  const paint = () => {
    const raw = code.value.replace(/-/g, ""), focus = document.activeElement === code;
    cells.forEach((c, i) => { c.textContent = raw[i] ?? ""; c.classList.toggle("fill", !!raw[i]); c.classList.toggle("on", focus && i === Math.min(raw.length, 7)); });
    box.classList.toggle("full", raw.length === 8);
  };
  code.addEventListener("input", () => { code.value = codeVal = fmtCode(code.value); paint(); });
  for (const ev of ["focus", "blur", "keyup", "click"]) code.addEventListener(ev, paint);
  paint();
  shake = false;
  return { box, code };
}

const SLOTS = ["web", "desktop"];
const cap = (id) => id[0].toUpperCase() + id.slice(1);
const ICON = { web: "globe", desktop: "monitor", task: "autopilot" };
const act = async (m) => render(await ask(m));

// Ghép nối: slot là mục có ô nhập mã đang mở ("" ở màn hình đầu). Mã lấy ở đâu thì máy chủ nối vào đúng nơi đó.
async function pair(s, slot, server) {
  const raw = $("#code").value;
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  codeVal = fmtCode(raw);
  if (c.length !== 8) { err = t("badCode"); shake = true; return render(s); }
  busy = true; err = ""; note = null; render(s);
  const r = await ask({ op: "pair", server, code: c, slot });
  busy = false; err = said(r.error);
  if (r.error) { shake = true; return render(); }
  codeVal = ""; srvVal = null; srvEdit = false; open = ""; land = r.pairedSlot ?? slot;
  if (slot && r.pairedSlot && r.pairedSlot !== slot) note = { slot: r.pairedSlot, text: t(`went${cap(r.pairedSlot)}`) };
  synced();
  return render(r);
}
// Ô nhập mã và dòng máy chủ, dùng ở màn hình đầu và trong từng mục.
function pairForm(s, slot) {
  const known = s.links[slot]?.server || s.server || SERVER || "";
  const server = h("input", {
    type: "text", id: "server", value: srvVal ?? known, placeholder: "https://…", spellcheck: false,
    ariaLabel: t("server"), on: { input: () => { srvVal = server.value; } } });
  const { box, code } = codeBox();
  const go = () => pair(s, slot, server.value);
  code.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  server.addEventListener("keydown", (e) => { if (e.key === "Enter") code.focus(); });
  const editing = srvEdit || !known;
  const edit = () => { srvEdit = true; render(s); $("#server")?.focus(); };
  return {
    known, box, editing, go, server,
    first: editing && !server.value ? server : code,
    where: editing ? null : h("div", { className: "srv" }, icon("globe"),
      h("span", { className: "ell" }, t("serverAt"), " ", h("b", {}, host(srvVal ?? known))),
      h("button", { className: "link", on: { click: edit } }, t("change"))),
    submit: h("button", { className: "pri", id: "go", disabled: busy, on: { click: go } },
      busy ? [loader(16), t("pairing")] : [t("pair"), icon("arrow")]),
  };
}
const openSynchro = (url) =>
  h("button", { className: "ghost", on: { click: () => chrome.tabs.create({ url }) } }, icon("open"), t("open"));

// Màn hình đầu: chưa có kết nối nào.
function firstRun(s) {
  paintHero("unpaired", t("heroTitle"), t("sub"));
  const f = pairForm(s, "");
  const msg = err || said(SLOTS.map((id) => s.links[id].error).find(Boolean));
  return { first: f.first, kids: [
    h("ol", { className: "steps" }, [t("step1"), t("step2"), t("step3")]
      .map((x) => h("li", {}, h("span", { className: "dot" }), h("span", {}, x)))),
    f.editing ? h("div", { className: "field" }, h("label", { htmlFor: "server" }, t("server")), f.server) : null,
    h("div", { className: "field" }, h("label", { htmlFor: "code" }, t("code")), f.box),
    f.where,
    msg ? h("p", { className: "err", role: "alert" }, icon("alert"), h("span", {}, msg)) : null,
    f.submit,
    f.known ? h("footer", {}, openSynchro(f.known)) : null,
  ] };
}

// Nút Tạm dừng / Tiếp tục và Dừng của riêng một làn: dừng bên này không đụng bên kia.
const laneActs = (id, l) => [
  h("button", { className: "ib", id: `hold-${id}`, title: t(l.paused ? "resume" : "pause"),
    ariaLabel: `${t(l.paused ? "resume" : "pause")} ${t(id)}`,
    on: { click: () => act({ op: l.paused ? "resume" : "pause", lane: id }) } }, icon(l.paused ? "play" : "pause")),
  h("button", { className: "ib ink", id: `stop-${id}`, title: t("stop"), ariaLabel: `${t("stop")} ${t(id)}`,
    on: { click: () => act({ op: "stop", lane: id }) } }, icon("stop")),
];
const row = (id, cls, dot, sub, acts, more, title = t(id)) =>
  h("div", { className: `lnk ${cls}`.trim(), id: `row-${id}` },
  h("div", { className: "lnk-h" },
    h("span", { className: "tab-ic" }, icon(ICON[id])),
    h("div", { className: "tt" },
      h("b", {}, h("span", { className: "ell" }, title), dot),
      h("small", { className: "ell", title: typeof sub === "string" ? sub : "" }, sub)),
    h("div", { className: "lnk-a" }, acts)),
  more);
const dotOf = (state) => state === "connecting" ? loader(10)
  : h("i", { className: `dot ${state}`, role: "img", ariaLabel: t(`st${cap(state)}`) });
// Lượt đang mở trên làn này, tính cả lúc model nghĩ giữa hai thao tác: nút Dừng không nhấp nháy, và cú bấm nhắm vào
// Dừng không rơi trúng nút Ngắt.
const working = (s) => Object.values(s.lanes).filter((l) => l.live && !l.paused);
const onTab = (l) => l.paused ? t("stPaused")
  : l.actTab?.title ? `${t("actingOn")} ${l.actTab.title}` : t("stActing");

function linkRow(s, id) {
  const l = s.links[id], lane = s.lanes[id], live = lane.live || lane.paused;
  const other = SLOTS.find((x) => x !== id);
  if (cut === id && l.paired) {
    return row(id, "ask", null, t("cutHelp"), [
      h("button", { className: "mini ink", id: `cut-${id}`,
        on: { click: () => { cut = ""; act({ op: "unpair", slot: id }); } } }, t("cut")),
      h("button", { className: "mini", id: `keep-${id}`, on: { click: () => { cut = ""; render(s); } } }, t("cancel")),
    ], null, t(`cut${cap(id)}`));
  }
  // Đang làm (kể cả khi đi nhờ kết nối của mục kia): cho biết ở tab nào và dừng được ngay tại đây.
  if (live) {
    return row(id, "live", lane.paused ? mark(10) : loader(10), onTab(lane), laneActs(id, lane));
  }
  if (!l.paired) {
    const on = open === id;
    const sub = said(l.error) || (s.links[other].state === "online" ? t(`share${cap(other)}`) : t("stUnpaired"));
    const toggle = () => {
      open = on ? "" : id; cut = ""; err = ""; codeVal = "";
      srvEdit = false; srvVal = null; note = null;
      render(s);
    };
    const f = on ? pairForm(s, id) : null;
    return row(id, on ? "open" : "", dotOf("unpaired"), sub,
      h("button", { className: "mini", id: `pair-${id}`, ariaExpanded: String(on), on: { click: toggle } },
        t(on ? "cancel" : "link")),
      f && h("div", { className: "lnk-f" },
        f.editing ? f.server : null,
        h("p", { className: err ? "hint bad" : "hint", role: err ? "alert" : undefined }, err || t(`code${cap(id)}`)),
        f.box, f.where, f.submit));
  }
  const name = l.user?.name || l.user?.email || "";
  const off = l.state === "offline";
  const sub = off ? said(l.error) || t("offline") : [name, host(l.server)].filter(Boolean).join(" · ");
  const ask1 = () => { cut = id; open = ""; note = null; render(s); $(`#keep-${id}`)?.focus(); };
  return row(id, off ? "off" : "", dotOf(l.state), sub,
    h("button", { className: "ib", id: `leave-${id}`, title: t(`unpair${cap(id)}`), ariaLabel: t(`unpair${cap(id)}`),
      on: { click: ask1 } }, icon("leave")),
    note?.slot === id ? h("p", { className: "lnk-n", role: "status" }, icon("check"), h("span", {}, note.text)) : null);
}

function connected(s) {
  const paired = SLOTS.map((id) => s.links[id]).filter((l) => l.paired);
  const live = working(s), held = Object.values(s.lanes).some((l) => l.paused);
  // Khối đầu nói điều đáng biết nhất; một kết nối mất mà kết nối kia còn thì trình duyệt vẫn dùng được, dòng bị mất tự
  // báo.
  if (live.length) {
    const one = live.length === 1 && live[0].actTab?.title;
    paintHero("acting", t("acting"), one ? `${t("actingOn")} ${one}` : t("actingHelp"));
  } else if (held) paintHero("paused", t("paused"), t("pausedHelp"));
  else if (paired.some((l) => l.state === "online")) paintHero("online", t("hReady"), t("idleHelp"));
  else if (paired.some((l) => l.state === "connecting")) paintHero("connecting", t("hConnecting"), t("connecting"));
  else paintHero("offline", t("hOffline"), said(paired[0]?.error) || t("offlineHelp"), { bad: !!paired[0]?.error });

  const tab = s.tab, restricted = !tab?.url || /^(chrome|edge|brave|about|chrome-extension):/i.test(tab.url);
  const task = s.lanes.task;
  const seg = (v, label, ic) => h("label", {}, h("input", { type: "radio", name: "scope", id: `scope-${v}`, value: v,
    checked: s.scope === v, on: { change: () => act({ op: "scope", scope: v }) } }), icon(ic), label);
  // Tab do một bên mở là của riêng bên đó: gạt nút này thì bên kia cũng làm tiếp được trên tab đó.
  const name = tab?.by ? t("shareAll") : t("share");
  const share = s.scope === "group" && tab && !restricted && h("div", { className: "card tabrow" },
    h("span", { className: "tab-ic" }, icon("tab")),
    h("div", { className: "tt" }, h("b", {}, name),
      h("small", { className: "ell" }, tab.by ? t(`by${cap(tab.by)}`) : tab.title || host(tab.url))),
    h("button", { className: "sw", id: "share", role: "switch", ariaChecked: String(!!tab.shared),
      ariaLabel: name,
      on: { click: () => act({ op: "share", tab: tab.id, on: !tab.shared }) } }));
  return { first: open ? $("#code") : null, kids: [
    h("section", { className: "sec" }, h("div", { className: "sec-h" }, t("links")),
      h("div", { className: "card lnks" }, SLOTS.map((id) => linkRow(s, id)),
        task.live || task.paused
          ? row("task", "live", task.paused ? mark(10) : loader(10), onTab(task), laneActs("task", task)) : null)),
    // Đang nhập mã: chỉ còn một việc trên màn hình, và cửa sổ không dài quá mức Chrome cho phép.
    open ? null : h("section", { className: "sec" },
      h("div", { className: "sec-h" }, t("scope")),
      h("div", { className: "seg", role: "radiogroup", ariaLabel: t("scope") },
        seg("all", t("scopeAll"), "tabs"), seg("group", t("scopeGroup"), "group")),
      // Có thêm dòng Autopilot thì bỏ lời giải thích, giữ cửa sổ không phải cuộn.
      task.live || task.paused ? null
        : h("p", { className: "hint" }, t(s.scope === "group" ? "scopeGroupHelp" : "scopeAllHelp")), share),
    h("footer", {}, openSynchro(paired.find((l) => l.state === "online")?.server || paired[0]?.server || s.server)),
  ] };
}

// Màn hình đang hiện: đổi màn hình (hay mở ô mã khác) thì đưa con trỏ vào ô nhập, vẽ lại thì giữ nguyên chỗ.
let shown = "";
async function render(s) {
  s ??= await ask({ op: "state" });
  if (!s?.links) return; // background vừa bị Chrome tắt: tin "changed" kế tiếp sẽ vẽ lại
  const paired = SLOTS.filter((id) => s.links[id].paired);
  if (!paired.length) { open = ""; cut = ""; }
  if (open && s.links[open].paired) open = "";
  const has = (v) => paired.some((id) => s.links[id].state === v);
  const state = working(s).length ? "acting" : Object.values(s.lanes).some((l) => l.paused) ? "paused"
    : ["online", "connecting", "offline"].find(has) ?? "unpaired";
  const st = $("#st");
  st.className = `st ${state}`;
  st.replaceChildren(...(state === "acting" || state === "connecting" ? [loader(11)] : state === "paused" ? [mark(11)] : []),
    t(`st${cap(state)}`));
  // Vẽ lại khi trạng thái đổi giữa lúc đang gõ mã hay đang dùng bàn phím: trả con trỏ về đúng chỗ.
  const at = document.activeElement, back = at?.id && $("#app").contains(at)
    ? { id: at.id, from: at.type === "text" ? at.selectionStart : null,
      to: at.type === "text" ? at.selectionEnd : null } : null;
  document.body.classList.toggle("linked", paired.length > 0);
  const { kids, first } = paired.length ? connected(s) : firstRun(s);
  $("#app").replaceChildren(...kids.filter(Boolean));
  const screen = `${paired.length ? "links" : "first"}:${open}`;
  const first1 = !busy && screen !== shown ? first ?? (open ? $("#code") : null) : null;
  const was = back && document.getElementById(back.id);
  if (first1) first1.focus();
  else if (was && !was.disabled) {
    was.focus();
    if (back.from != null) was.setSelectionRange(back.from, back.to);
  } else if (back || land) {
    // Nút vừa bấm đã biến mất cùng màn hình cũ (Hủy, Dừng, Ngắt, Kết nối): đưa con trỏ về dòng vừa thao tác, nếu không
    // người dùng bàn phím phải Tab lại từ đầu cửa sổ.
    const slot = land || /-(web|desktop|task)$/.exec(back.id)?.[1] || shown.split(":")[1];
    const to = [`leave-${slot}`, `pair-${slot}`, "code"].map((id) => document.getElementById(id)).find(Boolean)
      ?? $("#app button:not(:disabled)");
    to?.focus();
  }
  if (!busy) land = "";
  shown = screen;
}
chrome.runtime.onMessage.addListener((m) => { if (m.op === "changed" && !busy) render(); });
// Lần mở đầu: các khối hiện lần lượt (nhẹ); những lần vẽ lại sau không chạy lại.
// Mở cửa sổ là lúc người dùng cần tới: kết nối nào đang mất thì thử lại ngay, không đợi nhịp kế tiếp.
ask({ op: "reconnect" }).then(render).then(() => setTimeout(() => document.body.classList.remove("boot"), 700));
