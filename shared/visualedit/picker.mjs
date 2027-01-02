// Bộ chỉ phần tử, chạy bên trong trang đang xem. Hai hàm dưới đứng một mình: được chuyển thành chữ rồi nạp vào trang
// (khung xem trước, trình duyệt của workspace, khung của Synchro Desktop), nên không dùng gì ở ngoài thân hàm. Viết
// bằng JS thường vì dịch vụ workspace chạy thẳng tệp này, không qua bước dịch.
//
// Trang là của người dùng nhưng mã trong đó thì không chắc: chỉ nhận thao tác thật của người dùng (isTrusted), không
// đọc cookie, bộ nhớ hay chữ đã gõ trong ô nhập, và mọi thứ gửi ra ngoài đều bị nơi nhận kiểm lại.

/** @param {(m: object) => void} post  @param {{ props: string[] }} opt */
export function pagePicker(post, opt) {
  const D = document, root = D.documentElement;
  // Lấy sẵn hàm gốc: mã của trang có thể thay addEventListener để cướp hàm nghe rồi giả làm thao tác của người dùng.
  const add = addEventListener.bind(window);
  const css = (e) => getComputedStyle(e);
  const MARK = "data-sx-at", MAX = 400;
  let on = false, sel = null, hov = null, typing = null, drag = null, raf = 0, styled = null, bye = [];
  /** Kiểu xem thử trên từng phần tử: giá trị cũ để trả lại. @type {Map<Element, Map<string, [string, string]>>} */
  const temp = new Map();

  // ---- Lớp vẽ viền: nằm ngoài body, trong bóng riêng nên CSS của trang không chạm tới.
  const host = D.createElement("sx-pick");
  host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:none";
  const sh = host.attachShadow({ mode: "closed" });
  sh.innerHTML = "<style>div{position:fixed;box-sizing:border-box;display:none}"
    + "#h{border:1px solid #2f7bf6;background:rgba(47,123,246,.07);border-radius:2px}"
    + "#s{border:1.5px solid #2f7bf6;border-radius:2px;box-shadow:0 0 0 1px rgba(255,255,255,.55)}"
    + "#t{padding:2px 6px;background:#2f7bf6;color:#fff;font:400 11px/16px system-ui,sans-serif;border-radius:4px;"
    + "white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis}"
    + "#l{background:#2f7bf6;border-radius:2px}</style>"
    + "<div id=h></div><div id=s></div><div id=t></div><div id=l></div>";
  const [H, B, T, L] = ["h", "s", "t", "l"].map((i) => sh.getElementById(i));
  const box = (d, r) => {
    d.style.display = r ? "block" : "none";
    if (r) Object.assign(d.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`,
      height: `${r.height}px` });
  };
  const name = (e) => {
    const c = typeof e.className === "string" ? e.className.trim().split(/\s+/)[0] : "";
    return e.tagName.toLowerCase() + (e.id ? `#${e.id}` : c ? `.${c}` : "");
  };
  const draw = () => {
    raf = 0;
    if (sel && !sel.isConnected) choose(null);
    const live = on && !typing;
    box(H, live && !drag && hov && hov !== sel ? hov.getBoundingClientRect() : null);
    const r = on && sel ? sel.getBoundingClientRect() : null;
    box(B, r);
    T.style.display = r && !typing ? "block" : "none";
    if (r) {
      T.textContent = `${name(sel)}  ${Math.round(r.width)} × ${Math.round(r.height)}`;
      T.style.left = `${Math.max(2, Math.min(r.x, innerWidth - 120))}px`;
      T.style.top = `${r.y > 24 ? r.y - 22 : Math.min(innerHeight - 22, Math.max(2, r.bottom + 4))}px`;
    }
  };
  const soon = () => { raf ||= requestAnimationFrame(draw); };
  const seen = new ResizeObserver(soon);

  // ---- Đọc phần tử
  const fine = (e) => e instanceof Element && e !== D.body && e !== root && e !== host && D.body?.contains(e);
  const bits = (e) => [...e.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
  const line = (s) => s.replace(/[ \t\n\r\f]+/g, " ").trim();
  const cls = (e) => [...e.classList].slice(0, 60);
  const kin = (e) => (e.parentElement ? [...e.parentElement.children].filter((x) => x !== host) : [e]);
  const said = (e) => (e ? line(e.textContent || "").slice(0, 200) : "");
  const path = (e) => {
    const p = [];
    for (; e && e !== D.body; e = e.parentElement) p.unshift(kin(e).indexOf(e));
    return p.slice(0, 80);
  };
  const about = (e) => {
    const c = css(e), k = kin(e), r = e.getBoundingClientRect(), up = [], inline = {};
    for (let u = e.parentElement; u && u !== root && up.length < 40; u = u.parentElement) {
      const s = kin(u);
      up.push({ tag: u.tagName.toLowerCase(), id: u.id, cls: cls(u), nth: s.indexOf(u), of: s.length });
    }
    for (const p of opt.props) {
      const v = e.style?.getPropertyValue(p);
      if (v) inline[p] = v.slice(0, 200);
    }
    const at = e.getAttribute(MARK), attrs = {};
    // Địa chỉ ảnh theo đúng chữ trong thẻ; ảnh nhúng dài thì chỉ cần biết là ảnh nhúng.
    for (const a of ["src", "alt", "href"]) if (e.hasAttribute(a)) attrs[a] = e.getAttribute(a).slice(0, 2000);
    const copy = e.cloneNode(true);
    for (const x of [copy, ...copy.querySelectorAll("*")]) { x.removeAttribute(MARK); x.removeAttribute("value"); }
    const html = copy.outerHTML.replace(/(data:[\w/+.-]+;base64,)[A-Za-z0-9+/=]{40,}/g, "$1…").slice(0, 1500);
    const out = { tag: e.tagName.toLowerCase(), id: e.id || "", cls: cls(e), at: at === null ? null : Number(at),
      same: at === null ? 1 : D.querySelectorAll(`[${MARK}="${CSS.escape(at)}"]`).length, path: path(e),
      texts: bits(e).slice(0, 12).map((n) => line(n.data).slice(0, 4000)), up, prev: said(k[k.indexOf(e) - 1]),
      next: said(k[k.indexOf(e) + 1]), nth: k.indexOf(e), of: k.length, attrs, inline, html, css: {},
      rect: { x: r.x, y: r.y, w: r.width, h: r.height }, url: location.href.slice(0, 2000), vw: innerWidth,
      dark: matchMedia("(prefers-color-scheme: dark)").matches || root.classList.contains("dark")
        || root.dataset.theme === "dark" };
    for (const p of [...opt.props, "display", "background-image"]) out.css[p] = c.getPropertyValue(p).slice(0, MAX);
    return out;
  };
  const choose = (e, quiet) => {
    if (typing) finish(true);
    if (sel) seen.unobserve(sel);
    sel = e; hov = null;
    if (sel) seen.observe(sel);
    if (!quiet) post(sel ? { t: "pick", pick: about(sel) } : { t: "none" });
    soon();
  };
  const under = (ev) => {
    const e = D.elementFromPoint(ev.clientX, ev.clientY);
    return fine(e) ? e : null;
  };

  // ---- Xem thử kiểu
  const put = (e, prop, value, imp) => {
    // Trang có chuyển động khi đổi kiểu thì giá trị đọc lại ngay vẫn là giá trị cũ: tắt trong lúc đo.
    const had = [e.style.getPropertyValue("transition"), e.style.getPropertyPriority("transition")];
    e.style.setProperty("transition", "none", "important");
    const old = css(e).getPropertyValue(prop);
    if (value) e.style.setProperty(prop, value, imp ? "important" : ""); else e.style.removeProperty(prop);
    const now = css(e).getPropertyValue(prop);
    if (had[0]) e.style.setProperty("transition", ...had); else e.style.removeProperty("transition");
    return old !== now;
  };
  const style = (prop, value) => {
    if (!sel?.style || !opt.props.includes(prop)) return;
    const m = temp.get(sel) ?? new Map();
    if (!m.has(prop)) m.set(prop, [sel.style.getPropertyValue(prop), sel.style.getPropertyPriority(prop)]);
    temp.set(sel, m);
    // Trang có !important ở chỗ khác thì phải dùng !important mới thấy đổi: báo để nơi ghi tệp cũng ghi như vậy.
    let imp = false;
    if (value && !put(sel, prop, value, false)) {
      imp = put(sel, prop, value, true);
      if (!imp) put(sel, prop, value, false);
    } else if (!value) put(sel, prop, "", false);
    post({ t: "did", prop, imp, value: css(sel).getPropertyValue(prop).slice(0, MAX) });
    soon();
  };
  const undo = (only) => {
    for (const [e, m] of temp) {
      for (const [p, [v, q]] of m) if (!only || p === only) {
        if (v) e.style.setProperty(p, v, q); else e.style.removeProperty(p);
        if (only) m.delete(p);
      }
      if (!only || !m.size) temp.delete(e);
      if (!e.getAttribute("style")) e.removeAttribute("style");
    }
    soon();
  };
  /** Trang tự nạp lại phần vừa đổi (máy chủ dev): bỏ kiểu xem thử khi bản mới tới, chậm nhất sau hai giây. */
  const settle = () => {
    const list = [...temp.keys()], back = new Map(temp);
    let t = 0;
    const done = () => {
      mo.disconnect(); clearTimeout(t);
      for (const [e, m] of back) for (const [p, [v, q]] of m) {
        if (temp.get(e) !== m) continue;
        if (v) e.style.setProperty(p, v, q); else e.style.removeProperty(p);
        temp.delete(e);
      }
      soon();
    };
    const mo = new MutationObserver((ms) => {
      if (ms.some((m) => m.attributeName !== "style" && !host.contains(m.target))) setTimeout(done, 60);
    });
    if (!list.length) return;
    mo.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(done, 2000);
    bye.push(done);
  };

  // ---- Gõ chữ ngay trên trang
  const type = (e) => {
    if (e.childElementCount || !e.isContentEditable && !bits(e).length || !(e instanceof HTMLElement)) return;
    typing = { e, was: e.textContent, now: null, ce: e.getAttribute("contenteditable") };
    e.setAttribute("contenteditable", "plaintext-only");
    e.focus({ preventScroll: true });
    getSelection()?.selectAllChildren(e);
    soon();
  };
  const finish = (save) => {
    const t = typing;
    if (!t) return;
    typing = null;
    if (t.ce === null) t.e.removeAttribute("contenteditable"); else t.e.setAttribute("contenteditable", t.ce);
    t.e.blur();
    const text = save && t.now !== null ? line(t.now) : "";
    if (!text || text === line(t.was)) t.e.textContent = t.was;
    else {
      t.e.textContent = t.now;
      post({ t: "text", i: 0, value: text.slice(0, 4000) });
    }
    soon();
  };

  // ---- Kéo đổi chỗ trong nhóm
  const slot = (ev) => {
    const all = kin(sel), rest = all.filter((x) => x !== sel && x.getBoundingClientRect().width);
    if (!rest.length) return null;
    // Nhóm xếp ngang hay dọc: so hai anh em đầu tiên.
    const [a, b] = all.map((x) => x.getBoundingClientRect());
    const flow = b && b.left >= a.right - 1 && b.top < a.bottom;
    let best = null, near = Infinity;
    for (const x of rest) {
      const r = x.getBoundingClientRect(), d = Math.hypot(ev.clientX - (r.left + r.width / 2),
        ev.clientY - (r.top + r.height / 2));
      if (d < near) { near = d; best = { x, r }; }
    }
    const r = best.r, after = flow ? ev.clientX > r.left + r.width / 2 : ev.clientY > r.top + r.height / 2;
    const i = all.indexOf(best.x), from = all.indexOf(sel), to = i + (after ? 1 : 0) - (i > from ? 1 : 0);
    box(L, flow ? { x: (after ? r.right : r.left) - 1, y: r.top, width: 3, height: r.height }
      : { x: r.left, y: (after ? r.bottom : r.top) - 1, width: r.width, height: 3 });
    return to === from ? null : to;
  };
  const place = (e, to) => {
    const k = kin(e).filter((x) => x !== e);
    if (to < 0 || to > k.length) return;
    e.parentElement.insertBefore(e, k[to] ?? null);
  };

  // ---- Sự kiện
  const eat = (ev) => { ev.preventDefault(); ev.stopImmediatePropagation(); };
  const inside = (ev) => typing && typing.e.contains(ev.target);
  // Nghe từ lúc nạp, trước mọi mã của trang: trang (bộ slide, trò chơi…) chặn sự kiện thì ở đây vẫn nhận được trước.
  const listen = (n, f, o) => add(n, (ev) => { if (on && ev.isTrusted) f(ev); }, { capture: true, ...o });
  {
    listen("pointermove", (ev) => {
      if (inside(ev)) return;
      ev.stopImmediatePropagation();
      if (drag) {
        if (!drag.go && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 6) return;
        drag.go = true; drag.to = slot(ev); soon();
        return;
      }
      const e = under(ev);
      if (e !== hov) { hov = e; soon(); }
    });
    listen("pointerdown", (ev) => {
      if (inside(ev)) return;
      if (typing) finish(true);
      eat(ev);
      const e = ev.button === 0 ? under(ev) : null;
      drag = e && sel && sel.contains(e) && kin(sel).length > 1 ? { x: ev.clientX, y: ev.clientY, go: false, to: null }
        : null;
    });
    listen("pointerup", (ev) => {
      if (inside(ev)) return;
      eat(ev);
      const d = drag;
      drag = null; box(L, null);
      if (!d?.go) return;
      moved = true;
      if (d.to !== null) post({ t: "move", to: d.to });
      soon();
    });
    let moved = false;
    listen("click", (ev) => {
      if (inside(ev)) return;
      eat(ev);
      if (moved) { moved = false; return; }
      const e = under(ev);
      if (e && e !== sel) choose(e);
    });
    listen("dblclick", (ev) => {
      if (inside(ev)) return;
      eat(ev);
      const e = under(ev);
      if (!e) return;
      if (e !== sel) choose(e);
      type(e);
    });
    for (const n of ["mousedown", "mouseup", "auxclick", "contextmenu", "submit", "dragstart", "touchstart",
      "touchend"])
      listen(n, (ev) => { if (!inside(ev)) eat(ev); }, { passive: false });
    listen("pointerleave", () => { hov = null; soon(); });
    listen("input", (ev) => { if (inside(ev)) { typing.now = typing.e.textContent; ev.stopImmediatePropagation();
      soon(); } });
    listen("focusout", (ev) => { if (typing && ev.target === typing.e) finish(true); });
    listen("keyup", (ev) => ev.stopImmediatePropagation());
    listen("keydown", (ev) => {
      if (ev.isComposing || ev.keyCode === 229) { ev.stopImmediatePropagation(); return; }
      const mod = ev.metaKey || ev.ctrlKey, k = ev.key;
      if (typing) {
        ev.stopImmediatePropagation();
        if (k === "Enter" || k === "Escape") { ev.preventDefault(); finish(k === "Enter"); }
        return;
      }
      if (mod && k.toLowerCase() === "z") { eat(ev); post({ t: "key", k: ev.shiftKey ? "redo" : "undo" }); return; }
      if (k === "Escape") { eat(ev); if (sel) choose(null); else post({ t: "key", k: "esc" }); return; }
      if (!sel || mod) return;
      if (k === "Delete" || k === "Backspace") { eat(ev); post({ t: "key", k: "del" }); }
      else if (k === "Enter") { eat(ev); type(sel); }
      else if (ev.altKey && k === "ArrowUp") { eat(ev); if (fine(sel.parentElement)) choose(sel.parentElement); }
      else if (ev.altKey && k === "ArrowDown") { eat(ev); if (sel.firstElementChild) choose(sel.firstElementChild); }
      else if (k === "Tab") {
        eat(ev);
        const s = kin(sel), n = s[s.indexOf(sel) + (ev.shiftKey ? -1 : 1)];
        if (n) choose(n);
      }
    });
    listen("scroll", soon, { passive: true });
    listen("resize", soon);
  }
  const power = (v) => {
    if (v === on) return;
    on = v;
    host.style.display = on ? "block" : "none";
    if (on) { root.append(host); soon(); return; }
    if (typing) finish(false);
    undo();
    for (const f of bye.splice(0)) f();
    if (sel) seen.unobserve(sel);
    sel = hov = drag = null;
    host.remove();
  };
  const find = (p) => {
    let e = D.body;
    for (const i of p) { e = e && [...e.children].filter((x) => x !== host)[i]; if (!e) return null; }
    return fine(e) ? e : null;
  };

  return (m) => {
    if (m.t === "on") power(m.on === true);
    else if (m.t === "vars") {
      const list = Object.entries(m.vars ?? {}).filter(([k, v]) => /^--[\w-]+$/.test(k) && !/[{};]/.test(String(v)));
      styled ??= D.createElement("style");
      styled.textContent = list.length
        ? `:root:root:root,:root:root:root *{${list.map(([k, v]) => `${k}:${v}`).join(";")}}`
        : "";
      if (list.length) D.head.append(styled); else styled.remove();
      soon();
    } else if (m.t === "scroll") scrollTo({ left: Number(m.x) || 0, top: Number(m.y) || 0, behavior: "instant" });
    else if (!on) return;
    else if (m.t === "sel") {
      const e = Array.isArray(m.path) ? find(m.path) : null;
      choose(e);
      if (e && m.show) e.scrollIntoView({ block: "nearest", behavior: "instant" });
    } else if (m.t === "up") {
      let e = sel;
      for (let i = 0; i < Number(m.n) && e; i++) e = e.parentElement;
      if (fine(e)) choose(e);
    } else if (m.t === "shot") return sel;
    else if (m.t === "again") { if (sel) post({ t: "pick", pick: about(sel) }); }
    else if (m.t === "style") style(String(m.prop), String(m.value ?? ""));
    else if (m.t === "back") undo(m.prop ? String(m.prop) : "");
    else if (m.t === "keep") temp.clear();
    else if (m.t === "settle") settle();
    else if (!sel) return;
    else if (m.t === "text") { const n = bits(sel)[Number(m.i)]; if (n) { n.data = String(m.value); soon(); } }
    else if (m.t === "attr" && ["src", "alt", "href"].includes(m.name)) {
      if (m.name === "src") sel.removeAttribute("srcset");
      sel.setAttribute(m.name, String(m.show ?? m.value)); soon();
    } else if (m.t === "do" && m.k === "move") { place(sel, Number(m.to)); soon(); }
  };
}

/** Khung xem trước do Synchro dựng: nối với trang ngoài qua một cổng riêng mà mã của trang không thấy, báo
 *  lỗi của trang, và chuyển cú bấm vào liên kết trong dự án ra ngoài để mở đúng tệp.
 *  @param {typeof pagePicker} picker  @param {{ ch: string, rev: string, props: string[], lib: string }} o */
export function frameBoot(picker, o) {
  document.currentScript?.remove();
  // Hàm gốc, lấy trước mọi mã của trang: trang thay chúng thì cũng không chạm được vào cổng.
  const apply = Reflect.apply, getter = (P, k) => {
    const g = Object.getOwnPropertyDescriptor(P, k).get;
    return (x) => apply(g, x, []);
  };
  const dataOf = getter(MessageEvent.prototype, "data"), portsOf = getter(MessageEvent.prototype, "ports");
  const from = getter(MessageEvent.prototype, "source"), stop = Event.prototype.stopImmediatePropagation;
  const send = MessagePort.prototype.postMessage, top = parent;
  const hear = Object.getOwnPropertyDescriptor(MessagePort.prototype, "onmessage").set;
  let port = null;
  const early = [];
  const post = (m) => { if (port) apply(send, port, [m]); else if (early.length < 50) early.push(m); };
  const run = picker(post, o);
  // Ảnh của phần tử đang chọn, gửi kèm khi nhờ model. Trang chặn script ngoài thì không có ảnh.
  const shoot = (el) => {
    const fail = () => post({ t: "shot", jpeg: "" });
    if (!el) { fail(); return; }
    const go = () => {
      const w = Math.max(1, el.getBoundingClientRect().width);
      window.htmlToImage.toJpeg(el, { quality: 0.85, pixelRatio: Math.min(2, 1200 / w), skipFonts: true,
        backgroundColor: el.localName === "body" ? undefined : ground(el) })
        .then((jpeg) => post({ t: "shot", jpeg }), fail);
    };
    if (window.htmlToImage) { go(); return; }
    const s = document.createElement("script");
    s.src = o.lib; s.onload = go; s.onerror = fail;
    document.head.append(s);
  };
  const ground = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const c = getComputedStyle(e).backgroundColor;
      if (c && !/^(?:transparent|rgba\(.*, 0\))$/.test(c)) return c;
    }
    return "#fff";
  };
  const first = (ev) => {
    if (from(ev) !== top || dataOf(ev)?.sx !== o.ch) return;
    apply(stop, ev, []);
    const p = portsOf(ev)[0];
    if (port || !p) return;
    port = p;
    apply(hear, port, [(e) => {
      const m = dataOf(e);
      if (m?.t === "slide") window.__sxGo?.(Number(m.to) || 0);
      else if (m?.t === "shot") shoot(run(m));
      else run(m);
    }]);
    for (const m of early.splice(0)) post(m);
  };
  addEventListener("message", first, true);
  const bad = (m) => post({ t: "err", m: String(m).slice(0, 400) });
  addEventListener("error", (e) => {
    const src = e.target instanceof Element ? e.target.getAttribute("src") ?? e.target.getAttribute("href") : null;
    bad(src ? `404 ${src.slice(0, 200)}` : e.message);
  }, true);
  addEventListener("unhandledrejection", (e) => bad(e.reason?.message ?? e.reason));
  addEventListener("click", (e) => {
    const a = e.isTrusted && !e.defaultPrevented ? e.target.closest?.("a[href]") : null;
    const to = a?.getAttribute("href") ?? "";
    if (!a || !to || to.startsWith("#") || /^(?:mailto|tel|javascript|data|blob):/i.test(to)) return;
    e.preventDefault();
    post({ t: "open", href: a.href.slice(0, 2000) });
  });
  let last = 0;
  addEventListener("scroll", () => {
    if (last) return;
    last = setTimeout(() => { last = 0; post({ t: "at", x: scrollX, y: scrollY }); }, 120);
  }, { passive: true });
  const said = () => post({ t: "ready", rev: o.rev, w: document.documentElement.scrollWidth });
  if (document.readyState === "complete") said(); else addEventListener("load", said);
  parent.postMessage({ sx: o.ch, t: "hi" }, "*");
}
