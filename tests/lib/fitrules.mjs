// Luật đo bố cục chạy trong trang (page.evaluate) cho tests/ui/levitate-fit.mjs. measure(opts) đọc hình học thật đang
// hiện (getBoundingClientRect, Range của từng dòng chữ, kiểu đã tính) và trả danh sách lỗi; không sửa gì trong trang.
//
// Mỗi lỗi: { rule, who, sel, n, text, detail, rects }. who = "prism" khi phần tử do Prism dựng (kể cả trong shadow root
// của nó), "host" khi của Levitate. Cùng luật + cùng phần tử (theo tên) gộp thành một lỗi, n là số lần gặp.
//
// Luật (mã → nghĩa):
//   overlap   chữ đè chữ, hay nút / chữ bị một phần tử khác che
//   clip      chữ bị cắt không có dấu …, bị … tới mức còn dưới 4 chữ cái, dòng chữ bị xén ngang, từ gãy giữa hai dòng
//   outside   tràn khỏi màn hình hoặc khung chứa, cuộn ngang ngoài ý, phần đầu nội dung cuộn không tới được
//   inset     nội dung cách mép khung chứa dưới 8px
//   scale     padding / gap / margin ngoài thang khoảng cách (bội của 2px tới 16px, sau đó bội của 4px)
//   gaps      khoảng cách giữa các phần tử cùng loại lệch nhau quá 2px
//   align     icon lệch tâm dòng chữ quá 1px
//   heights   các điều khiển trên một hàng cao thấp khác nhau
//   touch     vùng chạm dưới 40px (chỉ ở màn điện thoại)
//   void      khung có viền mà nội dung chiếm dưới 35%
export const RULES = ["overlap", "clip", "outside", "inset", "scale", "gaps", "align", "heights", "touch", "void"];

/** Hàm chạy trong trang: đưa vào bằng toString nên không được dùng gì ở ngoài thân hàm. */
function measure(opts) {
  const W = innerWidth, H = innerHeight, phone = W <= 480;
  const found = new Map();
  const CTRL = 'button,a[href],input:not([type="hidden"]),select,textarea,[role="button"],[role="tab"],[role="option"],'
    + '[role="switch"],[role^="menuitem"]';
  // Khung chữ của trình soạn, terminal, trang nhúng, hình vẽ: tự lo phần cuộn và cắt bên trong.
  const OPAQUE = "svg,canvas,iframe,script,style,noscript,.monaco-editor,.xterm,video,nextjs-portal,[data-fit-mark]";
  const MONO = "pre,code,kbd,.cb-host,.ag-code-body,[data-cb],textarea";

  const styles = new WeakMap();
  const css = (e) => { let s = styles.get(e); if (!s) { s = getComputedStyle(e); styles.set(e, s); } return s; };
  const up = (e) => e.parentElement ?? (e.getRootNode() instanceof ShadowRoot ? e.getRootNode().host : null);
  const chain = (e) => { const a = []; for (let p = e; p; p = up(p)) a.push(p); return a; };
  const within = (a, b) => { for (let p = b; p; p = up(p)) if (p === a) return true; return false; };
  const related = (a, b) => within(a, b) || within(b, a);
  const px = (v) => parseFloat(v) || 0;
  const r1 = (v) => Math.round(v * 10) / 10;
  const box = (e) => e.getBoundingClientRect();
  const alphaOf = (c) => {
    if (!c || c === "transparent") return 0;
    const m = /rgba?\(([^)]+)\)/.exec(c);
    if (m) { const p = m[1].split(/[,\s/]+/).filter(Boolean); return p.length > 3 ? +p[3] : 1; }
    const s = /\/\s*([\d.]+%?)\s*\)/.exec(c);
    return s ? (s[1].endsWith("%") ? parseFloat(s[1]) / 100 : +s[1]) : 1;
  };
  const shownCache = new WeakMap();
  const shown = (e) => {
    if (shownCache.has(e)) return shownCache.get(e);
    let ok = true;
    if (e.checkVisibility && !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) ok = false;
    if (ok) {
      let op = 1;
      for (const p of chain(e)) {
        op *= +css(p).opacity;
        if (op < 0.06 || p.hasAttribute("inert")) { ok = false; break; }
      }
    }
    shownCache.set(e, ok);
    return ok;
  };
  // Phần tử do Prism dựng: id / lớp / mốc bắt đầu bằng ag- (chủ nhà dùng cs-, agy- và các mốc của ứng dụng gốc; mấy lớp
  // ag- mà chủ nhà mượn của ứng dụng gốc kể ở HOSTISH), hoặc nằm trong shadow root của một phần tử như vậy.
  const HOSTISH = /^ag-(code-body|diff-|code-|steer|composer-)/;
  const isPrism = (e) => {
    for (const p of chain(e)) {
      if (p === document.body || p === document.documentElement) return false;
      if (/^(ag|prism)-/.test(p.id) || /^(ag|prism)-/.test(p.getAttribute("data-testid") ?? "")) return true;
      for (const c of p.classList) if (/^(ag|prism|dock)-/.test(c) && !HOSTISH.test(c)) return true;
      if (/^cs-/.test(p.classList[0] ?? "")) return false;
    }
    return false;
  };
  const label = (e) => {
    const t = e.getAttribute("data-testid");
    if (t) return `[${t}]`;
    const c = [...e.classList].filter((x) => !/^(is|has)-|[:\[\]/]/.test(x)).slice(0, 2);
    if (c.length) return e.tagName.toLowerCase() + "." + c.join(".");
    return e.tagName.toLowerCase();
  };
  const nameOf = (e) => {
    const own = label(e);
    if (/[.[]/.test(own)) return own;
    for (let p = up(e), k = 0; p && k < 4; p = up(p), k++) if (/[.[]/.test(label(p))) return label(p) + " " + own;
    return own;
  };
  const add = (rule, el, rect, detail, text = "") => {
    const who = isPrism(el) ? "prism" : "host", sel = nameOf(el);
    const kind = detail.replace(/-?\d[\d.]*/g, "#").replace(/“[^”]*”/g, "“”");
    const key = [rule, who, sel, kind].join("|");
    let d = found.get(key);
    if (!d) {
      d = { rule, who, sel, n: 0, text: String(text).replace(/\s+/g, " ").trim().slice(0, 60), detail, rects: [] };
      found.set(key, d);
    }
    d.n++;
    if (d.rects.length < 24) d.rects.push([rect.left, rect.top, rect.right - rect.left,
      rect.bottom - rect.top].map(r1));
  };

  // ── Tập phần tử đang hiện trong phạm vi đo ────────────────────────────────────────────────────────────────────────
  const scopes = opts.scope ? [...document.querySelectorAll(opts.scope)].filter(shown) : [document.body];
  if (!scopes.length) return { missing: opts.scope, defects: [] };
  const skip = opts.skip ?? null;
  const all = [];
  const walk = (root) => {
    for (const e of root.children ?? []) {
      if (skip && e.matches(skip)) continue;
      if (e.matches("script,style,noscript,nextjs-portal,[data-fit-mark]")) continue;
      all.push(e);
      if (!e.matches("svg,canvas,iframe,.monaco-editor,.xterm")) {
        if (e.shadowRoot) walk(e.shadowRoot);
        walk(e);
      }
    }
  };
  for (const s of scopes) { if (s !== document.body) all.push(s); if (s.shadowRoot) walk(s.shadowRoot); walk(s); }

  /** Phần nhìn thấy của khung r sau khi cắt theo mọi tổ tiên có overflow; null khi khuất hẳn. */
  const clipTo = (e, r, o = {}) => {
    let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom, pos = css(e).position;
    for (let a = o.self ? e : up(e); a && a !== document.documentElement; a = up(a)) {
      const s = css(a);
      if (pos === "fixed") break;
      if ((s.overflowX !== "visible" || s.overflowY !== "visible") && !(pos === "absolute"
        && s.position === "static")) {
        const q = box(a);
        if (s.overflowX !== "visible") { x0 = Math.max(x0, q.left); x1 = Math.min(x1, q.right); }
        if (s.overflowY !== "visible") { y0 = Math.max(y0, q.top); y1 = Math.min(y1, q.bottom); }
      }
      if (s.position !== "static") pos = s.position;
    }
    x0 = Math.max(x0, 0); y0 = Math.max(y0, 0); x1 = Math.min(x1, W); y1 = Math.min(y1, H);
    return x1 - x0 > 0.5 && y1 - y0 > 0.5
      ? { left: x0, top: y0, right: x1, bottom: y1, width: x1 - x0, height: y1 - y0 } : null;
  };
  const live = all.filter((e) => { const r = box(e); return r.width > 0 && r.height > 0 && shown(e); });
  const liveSet = new Set(live);

  // ── Các dòng chữ ──────────────────────────────────────────────────────────────────────────────────────────────────
  const lines = [], texts = [];
  const rg = document.createRange();
  for (const e of live) {
    if (e.closest(OPAQUE) || e.matches(".sr-only,.skip-link")) continue;
    for (const n of e.childNodes) {
      if (n.nodeType !== 3 || !n.nodeValue.trim() || texts.length > 4000) continue;
      rg.selectNodeContents(n);
      const rs = [...rg.getClientRects()].filter((r) => r.width > 1 && r.height > 4);
      if (!rs.length) continue;
      texts.push({ n, e, rs });
      for (const r of rs) {
        const v = clipTo(e, r, { self: true });
        if (v) lines.push({ e, r, v, t: n.nodeValue.trim(), whole: v.width >= r.width - 1
          && v.height >= r.height - 2 });
      }
    }
  }
  const paints = (e) => {
    for (const pe of [null, "::before", "::after"]) {
      const s = getComputedStyle(e, pe);
      if (pe && s.content === "none") continue;
      if (alphaOf(s.backgroundColor) >= 0.85) return true;
      if (!pe && s.backdropFilter && s.backdropFilter !== "none") return true;
      if (!pe && s.backgroundImage !== "none" && alphaOf(s.backgroundColor) > 0.5) return true;
    }
    return false;
  };
  const stackAt = (e, x, y) => {
    const root = e.getRootNode();
    // Linh vật của Prism đi lại trên mép ô soạn, đè lên phần luồng đang cuộn qua đó rồi đi chỗ khác: không tính là che.
    return (root.elementsFromPoint ? root : document).elementsFromPoint(x, y)
      .filter((h) => !h.closest('[class*="mascot"]'));
  };

  // ── overlap ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const inScope = (e) => scopes.some((s) => within(s, e));
  for (let i = 0, over = 0; i < lines.length && over < 12; i++) {
    for (let j = i + 1; j < lines.length && over < 12; j++) {
      const A = lines[i], B = lines[j];
      if (A.e === B.e || related(A.e, B.e)) continue;
      const ix = Math.min(A.v.right, B.v.right) - Math.max(A.v.left, B.v.left);
      const iy = Math.min(A.v.bottom, B.v.bottom) - Math.max(A.v.top, B.v.top);
      if (ix <= 2 || iy <= 3 || ix * iy < Math.min(A.v.width * A.v.height, B.v.width * B.v.height) * 0.2) continue;
      const cx = Math.max(A.v.left, B.v.left) + ix / 2, cy = Math.max(A.v.top, B.v.top) + iy / 2;
      const st = stackAt(A.e, cx, cy);
      const at = (L) => st.findIndex((x) => related(x, L.e));
      const ia = at(A), ib = at(B), top = ia >= 0 && (ib < 0 || ia <= ib) ? A : B, low = top === A ? B : A;
      let hid = false;
      for (const p of chain(top.e)) { if (p === document.body || within(p, low.e)) break; if (paints(p)) hid = true; }
      if (hid) continue;
      over++;
      add("overlap", top.e, top.v, `chữ đè lên chữ “${low.t.slice(0, 24)}” của ${nameOf(low.e)}`, top.t);
    }
  }
  // Linh vật của Prism đi lại và bay nhảy trên cả màn hình: đi sau nút hay khung khác là đúng ý, không phải bị che.
  const controls = live.filter((e) => e.matches(CTRL) && !e.disabled && !e.closest('[class*="mascot"]'));
  // Lấy mẫu vài điểm của từng điều khiển và từng dòng chữ: điểm nào trúng phần tử khác có nền đặc thì đang bị che.
  // Thanh dính (sticky) và nút tròn nổi trên một khung cuộn: chữ chỉ đi qua bên dưới khi cuộn, cuộn tiếp là đọc được.
  // Lời báo ngắn (toast) tự tắt nên cũng không tính.
  const passing = (h, e) => {
    if (h.closest(".cs-toast")) return true;
    for (let s = up(e); s; s = up(s)) {
      if (!/auto|scroll/.test(css(s).overflowY) || s.scrollHeight <= s.clientHeight + 1) continue;
      const bar = chain(h).some((p) => within(s, p) && css(p).position === "sticky");
      const knob = chain(h).some((p) => p.matches(CTRL) && box(p).width <= 48 && box(p).height <= 48);
      if (bar || knob) return true;
    }
    return false;
  };
  const covered = (e, r, pts) => {
    for (const [x, y] of pts) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const st = stackAt(e, x, y);
      const k = st.findIndex((h) => related(h, e));
      if (k <= 0) continue;
      const by = st.slice(0, k).find((h) => !within(h, e) && paints(h) && shown(h) && !passing(h, e));
      if (by) return by;
    }
    return null;
  };
  for (const e of controls) {
    const v = clipTo(e, box(e));
    if (!v || v.width < 8 || v.height < 8) continue;
    const by = covered(e, v, [[v.left + v.width / 2, v.top + v.height / 2], [v.left + 3, v.top + v.height / 2],
      [v.right - 3, v.top + v.height / 2]]);
    if (by) add("overlap", e, v, `nút bị ${nameOf(by)} che`, e.innerText || e.getAttribute("aria-label") || "");
  }
  for (const L of lines) {
    if (L.v.width < 6 || L.e.closest(CTRL)) continue;
    const y = L.v.top + L.v.height / 2;
    const by = covered(L.e, L.v, [[L.v.left + 2, y], [L.v.left + L.v.width / 2, y], [L.v.right - 2, y]]);
    if (by) add("overlap", L.e, L.v, `chữ bị ${nameOf(by)} che`, L.t);
  }

  // ── clip ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  const letters = (s) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;
  for (const T of texts) {
    if (T.e.closest(MONO)) continue;
    const s = css(T.e);
    let done = false, pos = s.position;
    for (const a of chain(T.e)) {
      if (a === document.body || done) break;
      const c = css(a);
      const applies = c.overflowX !== "visible" && !(pos === "absolute" && c.position === "static" && a !== T.e);
      if (applies) {
        const q = box(a), hidX = /hidden|clip/.test(c.overflowX), hidY = /hidden|clip/.test(c.overflowY);
        const clamp = c.webkitLineClamp !== "none" && c.webkitLineClamp !== "";
        for (const r of T.rs) {
          if (hidX && (r.right > q.right + 1.5 || r.left < q.left - 1.5) && r.left < q.right - 1
            && r.right > q.left + 1) {
            if (c.textOverflow === "ellipsis" || clamp) {
              // Còn thấy bao nhiêu chữ trước dấu …: dò từng ký tự tới khi vượt mép khung trừ bề rộng dấu.
              const full = T.n.nodeValue, room = q.right - px(c.paddingRight) - px(c.fontSize) * 0.8;
              let k = 0;
              for (; k < full.length; k++) {
                rg.setStart(T.n, k); rg.setEnd(T.n, k + 1);
                const g = rg.getBoundingClientRect();
                if (g.width && g.right > room) break;
              }
              if (letters(full.slice(0, k)) < 4 && letters(full) > 4) {
                add("clip", a, q, `chữ bị … chỉ còn “${full.slice(0, k).trim()}”`, full);
              }
            } else if (shown(a)) add("clip", a, q, "chữ bị cắt ngang không có dấu …", T.n.nodeValue);
            done = true; break;
          }
          if (hidY && !clamp && c.maskImage === "none") {
            const seen = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top);
            if (seen > r.height * 0.15 && seen < r.height * 0.75) {
              add("clip", a, q, "dòng chữ bị xén ngang thân chữ", T.n.nodeValue); done = true; break;
            }
          }
        }
        if (/auto|scroll/.test(c.overflowX + c.overflowY)) break;
      }
      if (c.position !== "static") pos = c.position;
      if (c.position === "fixed") break;
    }
    // Từ gãy giữa hai dòng: một từ (chỉ chữ cái, tối đa 24) có khung ở hai dòng khác nhau.
    if (T.rs.length > 1) {
      for (const m of T.n.nodeValue.matchAll(/[\p{L}\p{M}]{2,24}/gu)) {
        rg.setStart(T.n, m.index); rg.setEnd(T.n, m.index + m[0].length);
        const w = [...rg.getClientRects()].filter((r) => r.width > 0.5);
        if (w.length > 1 && Math.abs(w[0].top - w.at(-1).top) > 4) {
          add("clip", T.e, w[0], `từ “${m[0]}” gãy giữa hai dòng`, T.n.nodeValue); break;
        }
      }
    }
  }
  for (const e of controls) {
    if (!e.matches("input,textarea") || e.value || !e.placeholder) continue;
    const s = css(e), cv = document.createElement("canvas").getContext("2d");
    cv.font = s.font;
    const need = cv.measureText(e.placeholder).width, room = e.clientWidth - px(s.paddingLeft) - px(s.paddingRight);
    // Ô đang có con trỏ thì trình duyệt bỏ dấu … dù có text-overflow.
    const dots = s.textOverflow === "ellipsis" && e.getRootNode().activeElement !== e;
    if (e.matches("input") && need > room + 2 && !dots) {
      add("clip", e, box(e), "chữ mờ của ô nhập bị cắt không có dấu …", e.placeholder);
    }
  }

  // ── outside ───────────────────────────────────────────────────────────────────────────────────────────────────────
  if (document.scrollingElement.scrollWidth > W + 1) {
    add("outside", document.body, { left: W - 4, top: 0, right: W, bottom: H },
      `trang tràn ngang ${document.scrollingElement.scrollWidth - W}px`);
  }
  const bearsInk = (e) => e.matches(CTRL + ",img,svg") || [...e.childNodes].some((n) => n.nodeType === 3
    && n.nodeValue.trim());
  for (const e of live) {
    if (e.closest("svg") && !e.matches("svg")) continue;
    if (!bearsInk(e) || e.closest(".monaco-editor,.xterm")) continue;
    const r = box(e);
    // Cắt theo tổ tiên nhưng chưa cắt theo màn hình: phần còn lại mà nằm ngoài màn là phần người dùng không thấy được.
    let x0 = r.left, x1 = r.right, y0 = r.top, y1 = r.bottom, scrollY = false, pos = css(e).position;
    for (let a = up(e); a && a !== document.documentElement; a = up(a)) {
      if (pos === "fixed") break;
      const s = css(a);
      if (!(pos === "absolute" && s.position === "static")) {
        const q = box(a);
        if (s.overflowX !== "visible") { x0 = Math.max(x0, q.left); x1 = Math.min(x1, q.right); }
        if (s.overflowY !== "visible") { y0 = Math.max(y0, q.top); y1 = Math.min(y1, q.bottom); }
        if (/auto|scroll/.test(s.overflowY) && a.scrollHeight > a.clientHeight + 1) scrollY = true;
      }
      if (s.position !== "static") pos = s.position;
    }
    if (x1 - x0 < 2 || y1 - y0 < 2) continue;
    if (x1 > W + 1) add("outside", e, r, `tràn mép phải màn hình ${Math.round(x1 - W)}px`, e.innerText ?? "");
    else if (x0 < -1 && x1 > 4) add("outside", e, r, `tràn mép trái màn hình ${Math.round(-x0)}px`, e.innerText ?? "");
    if (!scrollY && y1 > H + 1 && y0 < H) add("outside", e, r, `tràn đáy màn hình ${Math.round(y1 - H)}px`,
      e.innerText ?? "");
    else if (!scrollY && y0 < -1 && y1 > 2) add("outside", e, r, `tràn đỉnh màn hình ${Math.round(-y0)}px`,
      e.innerText ?? "");
  }
  for (const e of live) {
    const s = css(e);
    if (/auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 2
      && !e.closest(MONO + ',[role="tablist"],table,.md-table-scroll,.md-tbl,[data-native-scrollbar],.monaco-editor'
        + ",.xterm")
      && !e.querySelector(':scope > [role="tablist"],:scope > table') && clipTo(e, box(e))) {
      add("outside", e, box(e), `cuộn ngang ngoài ý: nội dung rộng hơn khung ${e.scrollWidth - e.clientWidth}px`);
    }
    // Nội dung canh giữa cao hơn khung cuộn: phần đầu nằm trên mép khung khi thanh cuộn đã ở đầu, không cuộn tới được.
    if (/auto|scroll/.test(s.overflowY) && e.scrollTop === 0 && e.clientHeight > 40) {
      const q = box(e);
      const lost = lines.find((L) => within(e, L.e) && L.r.top < q.top - 2 && css(L.e).position !== "sticky");
      if (lost) add("outside", e, q, "phần đầu nội dung nằm trên mép khung cuộn, không cuộn tới được", lost.t);
    }
  }

  // ── Khung (viền hay nền riêng) và nội dung nhìn thấy ngay trong khung ──────────────────────────────────────────────
  const edge = (e) => {
    const s = css(e);
    const sides = ["Top", "Right", "Bottom", "Left"].filter((k) => px(s[`border${k}Width`]) > 0
      && s[`border${k}Style`] !== "none" && alphaOf(s[`border${k}Color`]) > 0.03).length;
    // Vòng viền vẽ bằng bóng 0 0 0 1px (thẻ kính của Prism và chủ nhà).
    const ring = /(^|\) |, )(rgba?\([^)]*\) )?0px 0px 0px [1-9][\d.]*px/.test(s.boxShadow)
      && alphaOf(/(rgba?\([^)]*\)) 0px 0px 0px/.exec(s.boxShadow)?.[1] ?? "") > 0.03;
    return { full: sides >= 3 || ring, sides };
  };
  const bgBehind = (e) => {
    for (let p = up(e); p; p = up(p)) if (alphaOf(css(p).backgroundColor) > 0.5) return css(p).backgroundColor;
    return "";
  };
  const framedCache = new Map();
  const framed = (e) => {
    if (framedCache.has(e)) return framedCache.get(e);
    const s = css(e), b = edge(e);
    const bg = alphaOf(s.backgroundColor) > 0.03 && s.backgroundColor !== bgBehind(e);
    const v = s.display === "inline" || s.display === "contents" ? null : b.full ? "border" : bg ? "fill" : null;
    framedCache.set(e, v);
    return v;
  };
  const isCtrl = (e) => e.matches(CTRL);
  const inner = (e) => {
    const s = css(e), r = box(e);
    return { left: r.left + px(s.borderLeftWidth), right: r.right - px(s.borderRightWidth),
      top: r.top + px(s.borderTopWidth), bottom: r.bottom - px(s.borderBottomWidth) };
  };
  const homeOf = (e, self) => {
    for (let p = self ? e : up(e); p && p !== document.body; p = up(p)) if (framed(p)) return p;
    return null;
  };
  const atoms = [];
  for (const L of lines) atoms.push({ e: L.e, r: L.v, t: L.t, self: true, whole: L.whole });
  for (const e of live) {
    if (e.matches("svg,img,canvas,iframe,video,.monaco-editor,.xterm") && !(e.closest("svg") !== e
      && e.closest("svg"))) {
      const v = clipTo(e, box(e));
      if (v) atoms.push({ e, r: v, t: "", self: false, pic: true, whole: v.width >= box(e).width - 1 });
    } else if (framed(e) && (isCtrl(e) || box(e).height < 44)) {
      const v = clipTo(e, box(e));
      if (v) atoms.push({ e, r: v, t: e.innerText ?? "", self: false, ctl: true, whole: v.width >= box(e).width - 1 });
    }
  }
  const byFrame = new Map();
  for (const a of atoms) {
    const f = homeOf(a.e, a.self);
    if (f) { if (!byFrame.has(f)) byFrame.set(f, []); byFrame.get(f).push(a); }
  }

  // ── inset ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  const floats = (e, stop) => {
    for (let p = e; p && p !== stop; p = up(p)) if (/absolute|fixed/.test(css(p).position)) return true;
    return false;
  };
  const scrollsBetween = (e, stop) => {
    for (let p = e; p; p = up(p)) {
      if (/auto|scroll/.test(css(p).overflowY) && p.scrollHeight > p.clientHeight + 1) return true;
      if (p === stop) return false;
    }
    return false;
  };
  for (const [f, list] of byFrame) {
    const r = box(f), q = inner(f), small = isCtrl(f) || r.height < 44;
    // Khung phủ cả màn hình là nền trang: thanh đầu và các cột bên trong tự có lề riêng.
    if (r.width > W * 0.97 && r.height > H * 0.9) continue;
    if (r.width < 40 || r.height < 16 || f.matches(MONO) || f.closest("table,.monaco-editor,.xterm")) continue;
    // Điều khiển vuông / tròn chỉ có icon hay một ký tự (28x28): nội dung canh giữa, không có lề chữ để đo.
    if (small && r.width <= r.height * 1.3) continue;
    const vis = list.filter((a) => a.whole && !floats(a.e, f) && a.r.width > 1);
    if (!vis.length) continue;
    // Chip nhỏ (cao dưới 24px: nhãn, số đếm, phím tắt) theo nhịp riêng 4px; điều khiển và khung còn lại 8px. Một nút có
    // khung nằm trong khung khác (hàng của menu, ô trong thanh) tự có lề chữ nên chỉ cần cách 4px; thanh chọn kiểu viên
    // (mọi thứ trong khung đều là nút) cần 2px.
    const pills = vis.every((a) => a.ctl || isCtrl(up(a.e) ?? a.e) || isCtrl(a.e))
      && (small || /radiogroup|tablist/.test(f.getAttribute("role") ?? ""));
    const needOf = (a) => (small && r.height < 24 ? 4 : a.ctl ? (pills ? 2 : 4)
      : pills ? 4 : 8);
    const least = { left: null, right: null, top: null, bottom: null };
    const put = (side, d, a) => {
      const m = least[side], lack = needOf(a) - d;
      if (!m || lack > needOf(m.a) - m.d) least[side] = { d, a };
    };
    for (const a of vis) {
      const l = a.r.left - q.left, rt = q.right - a.r.right, tp = a.r.top - q.top, bt = q.bottom - a.r.bottom;
      // Ảnh, trang nhúng, trình soạn phủ kín khung là cố ý.
      if ((a.pic || a.ctl) && ((l < 2 && rt < 2) || (tp < 2 && bt < 2))) continue;
      if (!small && a.e.closest(MONO + ",table")) continue;
      put("left", l, a); put("right", rt, a);
      if (!small && !scrollsBetween(a.e, f)) { put("top", tp, a); put("bottom", bt, a); }
    }
    for (const [side, m] of Object.entries(least)) {
      if (!m || m.d >= needOf(m.a) - 0.6 || m.d < -1) continue;
      const need = needOf(m.a);
      const vi = { left: "trái", right: "phải", top: "trên", bottom: "dưới" }[side];
      add("inset", f, r, `nội dung cách mép ${vi} ${r1(m.d)}px (cần ${need}px)`, m.a.t || nameOf(m.a.e));
    }
  }
  // Chữ thò ra ngoài khung chứa không cắt.
  for (const L of lines) {
    const f = homeOf(L.e, true);
    if (!f || floats(L.e, f) || f.closest(MONO)) continue;
    const q = box(f), o = Math.max(L.v.right - q.right, q.left - L.v.left, L.v.bottom - q.bottom - 2,
      q.top - L.v.top - 2);
    if (o > 1) add("outside", f, q, `chữ thò ra ngoài khung ${Math.round(o)}px`, L.t);
  }

  // ── scale ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  // Đọc thẳng từ stylesheet của chủ nhà: chỉ luật nào ghi giá trị px lệch thang VÀ đang có hiệu lực trên một phần tử
  // hiện ra mới là lỗi (lề âm chỉ để nới vùng kéo, không tạo khoảng cách), nên giá trị do Prism đặt hay do em / canh
  // giữa sinh ra không bị tính nhầm.
  const onScale = (v) => { const a = Math.abs(v); return a <= 1 || (a % 2 === 0 && a <= 16) || a % 4 === 0; };
  // Mục cài đặt riêng của Levitate phải đứng cạnh thẻ cài đặt của Prism như một: dòng, nhóm nút và ô nhập giữ đúng số
  // đo Prism ghi trong settings-panel.js (.py-2 đệm 12px 15px; nhóm nút đệm 2.5px; ô nhập 0 9px; ô nhiều dòng 7px 9px;
  // chip cách 5px), dù chúng lệch thang của chủ nhà. Chỉ đúng cặp luật và giá trị này được miễn.
  const FROM_PRISM = { ".cs-setdlg-row": [15], ".cs-setdlg-sites": [15], ".cs-setdlg-seg": [2.5],
    ".cs-setdlg-input": [9], ".cs-setdlg-ta": [7, 9], ".cs-setdlg-chips": [5] };
  const PROPS = ["padding-top", "padding-right", "padding-bottom", "padding-left", "margin-top", "margin-right",
    "margin-bottom", "margin-left", "row-gap", "column-gap"];
  if (opts.scale) {
    const eachRule = (rules, f) => { for (const r of rules) { if (r.selectorText) f(r);
      if (r.cssRules) eachRule(r.cssRules, f); } };
    for (const sh of document.styleSheets) {
      if (!sh.href || !sh.href.includes(opts.scale)) continue;
      eachRule(sh.cssRules, (r) => {
        const bad = PROPS.map((p) => [p, r.style.getPropertyValue(p)])
          .filter(([, v]) => /^[\d.]+px$/.test(v) && !onScale(parseFloat(v))
            && !FROM_PRISM[r.selectorText]?.includes(parseFloat(v)));
        if (!bad.length || /::(before|after|placeholder)/.test(r.selectorText)) return;
        for (const e of live) {
          if (!inScope(e) || !e.matches(r.selectorText)) continue;
          const v = clipTo(e, box(e));
          if (!v) continue;
          const hit = bad.filter(([p, val]) => css(e).getPropertyValue(p) === val);
          if (!hit.length) continue;
          const say = [...new Set(hit.map(([p, val]) => 
            p.replace(/-(top|right|bottom|left)$/, "") + " " + val))].join(", ");
          add("scale", e, v, `${say} ngoài thang (luật ${r.selectorText.slice(0, 70)})`);
          break;
        }
      });
    }
  }

  // ── clip: nhãn, chip có khung bị khung chứa cắt mất một bên (chữ bên trong vẫn đủ nên luật chữ không thấy) ─────────
  for (const e of live) {
    const r = box(e);
    if (r.height > 44 || r.width > W * 0.5 || r.width < 8 || !framed(e) || !e.innerText?.trim()
      || e.closest(MONO)) continue;
    if (/absolute|fixed/.test(css(e).position)) continue;
    for (let a = up(e); a && a !== document.body; a = up(a)) {
      const c = css(a), q = box(a);
      if (/auto|scroll/.test(c.overflowX)) break;
      if (!/hidden|clip/.test(c.overflowX)) continue;
      const cut = Math.max(r.right - q.right, q.left - r.left);
      if (cut > 1.5 && r.left < q.right - 2 && r.right > q.left + 2) {
        add("clip", e, clipTo(e, r) ?? r, `khung bị ${nameOf(a)} cắt mất ${Math.round(cut)}px`, e.innerText);
        break;
      }
    }
  }

  // ── outside: thẻ của Prism bị chủ nhà ép thấp hơn nội dung (thẻ thành khung cuộn, phần dưới bị xén) ───────────────
  // Danh sách cuộn của chủ nhà là cố ý nên không xét; replica cho biết bề mặt nào của Prism vốn đã cuộn.
  for (const e of live) {
    const hid = e.scrollHeight - e.clientHeight;
    if (hid < 8 || e.clientHeight < 80 || !/auto|scroll/.test(css(e).overflowY) || !isPrism(e)) continue;
    if (e.closest(OPAQUE) || e.matches(MONO) || !clipTo(e, box(e))) continue;
    add("outside", e, box(e), `thẻ thấp hơn nội dung ${hid}px, phần dưới bị xén`);
  }

  // ── gaps ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  const kindOf = (e) => e.tagName + "|" + (e.classList[0] ?? "") + "|" + (e.getAttribute("role") ?? "");
  for (const p of new Set(live.map(up))) {
    if (!p || p.closest("svg,table,.monaco-editor,.xterm") || p.closest(MONO)) continue;
    // Phần tử đang mờ hẳn vẫn giữ chỗ trong hàng: nó ngắt chuỗi, không phải khoảng cách.
    const kids = [...p.children].filter((k) => box(k).height > 0 && !/absolute|fixed/.test(css(k).position)
      && css(k).float === "none");
    // Chuỗi các phần tử cùng loại đứng liền nhau trong DOM.
    for (let i = 0; i < kids.length;) {
      let j = i;
      while (j + 1 < kids.length && liveSet.has(kids[j + 1]) && kindOf(kids[j + 1]) === kindOf(kids[i])) j++;
      const run = kids.slice(i, j + 1).map((e) => ({ e, r: box(e) }));
      i = j + 1;
      if (run.length < 3 || !liveSet.has(run[0].e) || !/[a-z]/.test(kindOf(run[0].e).split("|")[1])
        || run[0].e.closest(".cs-md")) continue;
      const row = run.every((x) => Math.abs(x.r.top - run[0].r.top) < x.r.height / 2);
      const col = run.every((x) => Math.abs(x.r.left - run[0].r.left) < 1.5);
      if (!row && !col) continue;
      const gs = run.slice(1).map((x, k) => (row ? x.r.left - run[k].r.right : x.r.top - run[k].r.bottom));
      const lo = Math.min(...gs), hi = Math.max(...gs);
      if (hi - lo > 2 && clipTo(p, box(p))) {
        add("gaps", p, box(p), `khoảng cách giữa các ${label(run[0].e)} từ ${r1(lo)} tới ${r1(hi)}px`);
      }
    }
  }

  // ── align ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  for (const e of live) {
    if (!e.matches("svg,img") || e.parentElement?.closest("svg")) continue;
    const r = box(e);
    if (r.height > 24 || r.height < 8 || !clipTo(e, r)) continue;
    let rowEl = up(e);
    for (let k = 0; rowEl && k < 3 && !lines.some((L) => within(rowEl, L.e)); k++) rowEl = up(rowEl);
    if (!rowEl || !/flex|grid/.test(css(rowEl).display) || /column/.test(css(rowEl).flexDirection)) continue;
    if (box(rowEl).height > 72) continue;
    const near = lines.filter((L) => within(rowEl, L.e) && L.r.bottom > r.top - 8 && L.r.top < r.bottom + 8)
      .map((L) => ({ L, dx: Math.max(L.r.left - r.right, r.left - L.r.right, 0) })).sort((a, b) => a.dx - b.dx);
    if (!near.length || near[0].dx > 24) continue;
    const mid = (x) => (x.top + x.bottom) / 2, c = mid(r);
    // Dấu chọn ở cuối một mục hai dòng (tên, mô tả) thuộc về dòng ngang với nó, không phải dòng mô tả dài sát nó hơn.
    const beside = near.find((x) => x.L.r.top < c && x.L.r.bottom > c) ?? near[0];
    const owner = beside.L.e, own = lines.filter((L) => L.e === owner);
    const top = Math.min(...own.map((L) => L.r.top)), bot = Math.max(...own.map((L) => L.r.bottom));
    // Canh theo dòng gần nhất, theo cả khối chữ nhiều dòng, hoặc theo hàng: đúng một trong ba là canh chủ ý.
    const off = [...own.map((L) => mid(L.r)), (top + bot) / 2, near.length > 1 && own.length === 1
      ? (Math.min(...near.map((x) => x.L.r.top)) + Math.max(...near.map((x) => x.L.r.bottom))) / 2 : mid(own[0].r)]
      .map((m) => c - m).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
    if (Math.abs(off) > 1.25) add("align", e, r, `icon lệch tâm dòng chữ ${r1(off)}px`, beside.L.t);
  }

  // ── heights ───────────────────────────────────────────────────────────────────────────────────────────────────────
  for (const p of new Set(controls.map((c) => up(up(c)?.matches(".cs-pop-anchor") ? up(c) : c)))) {
    if (!p || !/flex|grid/.test(css(p).display) || /column/.test(css(p).flexDirection)) continue;
    // Chữ bấm được và ô nhập trần (không viền, nền, lề) không có khung nào để thấy cao thấp.
    const bare = (c) => !framed(c) && (c.matches("input") || (px(css(c).paddingTop) < 1 && !!c.innerText?.trim()));
    const set = controls.filter((c) => !bare(c) && (up(c) === p || (up(c)?.matches(".cs-pop-anchor")
      && up(up(c)) === p))
      && !floats(c, p) && css(c).display !== "inline" && clipTo(c, box(c)));
    // Hàng gồm nút nền trong suốt mang chữ và nút icon: khung bấm khác cao vẫn thấy lệch khi rê chuột.
    for (const c of set) {
      const r = box(c), mate = set.find((o) => o !== c && box(o).top < r.bottom && box(o).bottom > r.top
        && box(o).height - r.height > 1);
      if (mate) {
        add("heights", p, box(p), `${label(c)} cao ${r1(r.height)}px, ${label(mate)} cao ${r1(box(mate).height)}px`);
        break;
      }
    }
  }

  // ── touch ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  if (phone) {
    for (const e of controls) {
      const r = box(e), v = clipTo(e, r);
      // Đo replica chỉ hỏi cỡ nút của Prism, kể cả nút đang khuất sau khung khác: không dò điểm chạm.
      if (opts.sizeOnly) {
        if (r.width < 40 || r.height < 40) add("touch", e, r,
          `vùng chạm ${Math.round(r.width)}x${Math.round(r.height)}px, cần 40x40`);
        continue;
      }
      if (!v || v.width < r.width - 2 || v.height < r.height - 2) continue;
      if (css(e).display === "inline" && e.closest(".cs-md,p,li")) continue;
      if (e.matches("[contenteditable],textarea")) continue;
      const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
      const hit = (x, y) => {
        const h = stackAt(e, Math.min(W - 1, Math.max(0, x)), Math.min(H - 1, Math.max(0, y)))[0];
        // Chạm vào nhãn (label) bọc một nút là bấm chính nút đó.
        return !!h && (within(e, h) || h.closest("label")?.control === e);
      };
      if (!hit(cx, cy)) continue;
      // Vùng chạm có thể rộng hơn khung vẽ (::after nới ra): dò điểm cách tâm 19,5px.
      const w = r.width >= 40 || (hit(cx - 19.5, cy) && hit(cx + 19.5, cy));
      const h = r.height >= 40 || (hit(cx, cy - 19.5) && hit(cx, cy + 19.5));
      if (!w || !h) {
        add("touch", e, r, `vùng chạm ${Math.round(r.width)}x${Math.round(r.height)}px, cần 40x40`,
          e.innerText || e.getAttribute("aria-label") || "");
      }
    }
  }

  // ── void ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  for (const f of live) {
    if (framed(f) !== "border" || isCtrl(f)) continue;
    const r = box(f), v = clipTo(f, r);
    // Khung mới cuộn tới một phần thì chưa thấy hết nội dung, không tính được độ trống.
    if (!v || v.height < r.height - 2 || r.width < 120 || r.height < 80 || r.height > H * 0.7
      || f.matches(MONO)) continue;
    if (f.querySelector("textarea,[contenteditable],iframe,canvas,.monaco-editor,.xterm,pre")) continue;
    const mine = atoms.filter((a) => within(f, a.e) && a.e !== f && a.r.width > 1);
    if (!mine.length) { add("void", f, r, "khung có viền mà trống"); continue; }
    const w = Math.max(...mine.map((a) => a.r.right)) - Math.min(...mine.map((a) => a.r.left));
    const h = Math.max(...mine.map((a) => a.r.bottom)) - Math.min(...mine.map((a) => a.r.top));
    const fill = (w * h) / (r.width * r.height);
    if (fill < 0.35) add("void", f, r,
      `nội dung chiếm ${Math.round(fill * 100)}% khung ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  for (const t of live.filter((e) => e.matches("table"))) {
    const f = homeOf(t, false);
    if (!f || box(f).height > H * 0.7) continue;
    const spare = inner(f).right - box(t).right;
    if (spare > 24) add("void", f, box(f), `bảng hẹp hơn khung, thừa ${Math.round(spare)}px bên phải`);
  }
  return { defects: [...found.values()].sort((a, b) => opts.rules.indexOf(a.rule) - opts.rules.indexOf(b.rule)) };
}

/** Biểu thức chạy trong trang. o: { scope?, skip?, scale?, sizeOnly? } (bộ chọn phạm vi đo, bỏ qua,
 *  tên tệp CSS của chủ nhà, chỉ hỏi cỡ nút). */
export const fitExpr = (o = {}) => `(${measure.toString()})(${JSON.stringify({ rules: RULES, ...o })})`;

const COLOR = { overlap: "#ff2d55", clip: "#ff9500", outside: "#ff3b30", inset: "#0a84ff", scale: "#bf5af2",
  gaps: "#30d158",
  align: "#ffd60a", heights: "#64d2ff", touch: "#ff6482", void: "#ac8e68" };

/** Vẽ khung quanh các lỗi (chỉ để chụp ảnh), trả hàm gỡ dưới dạng biểu thức UNMARK. */
export const markExpr = (defects) => `(() => {
  const host = document.createElement("div");
  host.setAttribute("data-fit-mark", "");
  // popover đưa lớp đánh dấu lên trên cùng, kể cả khi có hộp thoại <dialog> hay lớp nổi của Prism.
  host.popover = "manual";
  host.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:none;"
    + "pointer-events:none;overflow:hidden;z-index:2147483647";
  const C = ${JSON.stringify(COLOR)};
  for (const [i, d] of ${JSON.stringify(defects.map((d) => ({ rule: d.rule, who: d.who,
    rects: d.rects })))}.entries()) {
    d.rects.forEach(([x, y, w, h], k) => {
      const b = document.createElement("div");
      b.style.cssText = "position:absolute;box-sizing:border-box;left:" + x + "px;top:" + y + "px;"
        + "width:" + Math.max(w, 3)
        + "px;height:" + Math.max(h, 3) + "px;border:1.5px " + (d.who === "prism" ? "dashed " : "solid ") + C[d.rule];
      if (!k) {
        const n = document.createElement("span");
        n.textContent = (i + 1) + " " + d.rule;
        n.style.cssText = "position:absolute;left:-1px;top:" + (y > 12 ? -12 : 0)
          + "px;font:10px/11px monospace;padding:0 3px;"
          + "color:#000;white-space:nowrap;background:" + C[d.rule];
        b.append(n);
      }
      host.append(b);
    });
  }
  document.documentElement.append(host);
  host.showPopover();
  return 1; })()`;
export const UNMARK = `(document.querySelectorAll("[data-fit-mark]").forEach((e) => e.remove()), 1)`;
