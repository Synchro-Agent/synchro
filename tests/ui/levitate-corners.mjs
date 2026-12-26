// Góc bo lồng nhau của Levitate (/code) trên giao diện thật với dev:mock. Hai hình lồng nhau có chung một góc thì hai
// đường cong phải đồng tâm (bo trong = bo ngoài trừ khe), nếu không viền chỗ góc dày mỏng khác cạnh. Bài này mở lần
// lượt mọi trạng thái của tests/ui/levitate-fit/states.mjs ở ba bề rộng, trong mỗi trạng thái đổi qua ba kiểu góc
// (sharp, balanced, soft) và hai nền, rồi đo:
//   nest   góc trong cách góc ngoài tới 12px mà bo lệch quá 1.5px so với đồng tâm
//   poke   phần tử thò ra ngoài đường cong của khung bo
//   bar    vạch mảnh dán sát cạnh khung bo: đầu vạch cụt ngay chỗ cạnh bắt đầu cong
//   rim    canvas viền sáng của Prism không trùng đường cong của thẻ chứa nó
// Ảnh phóng 3 lần từng chỗ lỗi và results.json nằm ở CORNER_SHOTS; thoát mã 1 khi còn lỗi.
//
// Chạy tay: SYNCHRO_URL=http://localhost:3300 node tests/ui/levitate-corners.mjs (mặc định cổng 3200).
// Lọc: CORNER_STATES=home,settings-* CORNER_SIZES=1440,390 CORNER_THEMES=dark CORNER_STYLES=soft
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";
import { SCENES, seed } from "./levitate-fit/states.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200";
const SHOTS = path.resolve(process.env.CORNER_SHOTS ?? `${os.tmpdir()}/synchro-ui/levitate-corners`);
const pick = (k, all) => {
  const want = (process.env[k] ?? "").split(",").filter(Boolean);
  return want.length ? all.filter((x) => want.includes(String(x))) : all;
};
const SIZES = pick("CORNER_SIZES", [1440, 768, 390]);
const THEMES = pick("CORNER_THEMES", ["dark", "light"]);
const STYLES = pick("CORNER_STYLES", ["sharp", "balanced", "soft"]);
const globs = (process.env.CORNER_STATES ?? "").split(",").filter(Boolean)
  .map((g) => new RegExp("^" + g.replace(/\*/g, ".*") + "$"));
const wanted = (id) => !globs.length || globs.some((g) => g.test(id));
mkdirSync(SHOTS, { recursive: true });

/** Chạy trong trang (đưa vào bằng toString nên không dùng gì ngoài thân hàm). */
function measure(scope) {
  const NEAR = 12, SLACK = 1.5;
  const LIVE = 'button,a[href],[role^="menuitem"],[role="option"],[role="tab"],[role="button"]';
  const px = (v) => parseFloat(v) || 0;
  const alpha = (c) => {
    if (!c || c === "transparent") return 0;
    const slash = /\/\s*([\d.]+)(%?)\s*\)/.exec(c);
    if (slash) return +slash[1] / (slash[2] ? 100 : 1);
    const p = /^rgba\(([^)]+)\)/.exec(c)?.[1].split(",");
    return p ? +p[3] : 1;
  };
  const up = (e) => e.parentElement ?? (e.getRootNode() instanceof ShadowRoot ? e.getRootNode().host : null);
  const name = (e, pseudo = "") => {
    const id = e.getAttribute("data-testid"), c = [...e.classList].slice(0, 2);
    return (id ? `[${id}]` : e.tagName.toLowerCase() + c.map((x) => "." + x).join("")) + pseudo;
  };
  const SIDES = ["Top", "Right", "Bottom", "Left"];
  const line = (s) => (k) => px(s[`border${k}Width`]) > 0 && alpha(s[`border${k}Color`]) > 0.03;
  const edged = (s) => SIDES.some(line(s));
  // Hai cạnh gặp nhau ở từng góc (cùng thứ tự với radii).
  const MEET = [["Top", "Left"], ["Top", "Right"], ["Bottom", "Right"], ["Bottom", "Left"]];
  const filled = (e, s) => alpha(s.backgroundColor) > 0.03 || s.backgroundImage !== "none"
    || (s.boxShadow !== "none" && !/^rgba\(0, 0, 0, 0\)/.test(s.boxShadow))
    // Ảnh nhỏ là biểu tượng, hình nằm trong ảnh chứ không phải khung ảnh.
    || (/^(CANVAS|IMG|VIDEO|IFRAME)$/.test(e.tagName) && e.clientWidth > 24);
  const painted = (e, s) => filled(e, s) || edged(s);
  // Bốn góc theo thứ tự trên trái, trên phải, dưới phải, dưới trái; bán kính đã thu như trình duyệt vẽ.
  const radii = (s, w, h) => {
    const r = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map((k) => {
      const v = s[`border${k}Radius`].split(" ")[0];
      return v.endsWith("%") ? px(v) / 100 * Math.min(w, h) : px(v);
    });
    const f = Math.min(1, w / (r[0] + r[1] || 1), w / (r[3] + r[2] || 1), h / (r[0] + r[3] || 1),
      h / (r[1] + r[2] || 1));
    return r.map((x) => x * f);
  };
  const shapeOf = (el, s, b, pseudo = "") => ({ el, s, pseudo, x: b.x, y: b.y, r: b.x + b.w, b: b.y + b.h, w: b.w,
    h: b.h, rad: radii(s, b.w, b.h), painted: pseudo ? true : painted(el, s) });
  const shapes = new Map();
  const shape = (e) => {
    if (!shapes.has(e)) {
      const b = e.getBoundingClientRect();
      shapes.set(e, b.width < 1 || b.height < 1 ? null
        : shapeOf(e, getComputedStyle(e), { x: b.x, y: b.y, w: b.width, h: b.height }));
    }
    return shapes.get(e);
  };
  const pseudoOf = (e, which) => {
    const s = getComputedStyle(e, which);
    if (/^(none|normal)$/.test(s.content) || s.display === "none" || s.position !== "absolute") return null;
    if (s.transform !== "none" || s.translate !== "none" || +s.opacity < 0.06 || !painted(e, s)) return null;
    if (getComputedStyle(e).position === "static") return null;
    const b = shape(e), w = px(s.width), h = px(s.height);
    if (!b || !w || !h) return null;
    const add = s.boxSizing === "border-box" ? 0 : 1;
    return shapeOf(e, s, {
      x: b.x + px(b.s.borderLeftWidth) + px(s.left), y: b.y + px(b.s.borderTopWidth) + px(s.top),
      w: w + add * (px(s.borderLeftWidth) + px(s.borderRightWidth)),
      h: h + add * (px(s.borderTopWidth) + px(s.borderBottomWidth)) }, which);
  };
  const clips = (s) => /hidden|clip|auto|scroll/.test(s.overflowX + s.overflowY);
  const corners = (a) => [[a.x, a.y, 1, 1], [a.r, a.y, -1, 1], [a.r, a.b, -1, -1], [a.x, a.b, 1, -1]];
  const seen = (c, k) => {
    const [x, y, ux, uy] = corners(c)[k], qx = x + ux * 2, qy = y + uy * 2;
    if (qx < 0 || qy < 0 || qx > innerWidth || qy > innerHeight) return false;
    for (let p = c.pseudo ? c.el : up(c.el); p; p = up(p)) {
      if (p === document.body || p === document.documentElement || !clips(getComputedStyle(p))) continue;
      const b = p.getBoundingClientRect();
      if (qx < b.x || qy < b.y || qx > b.right || qy > b.bottom) return false;
    }
    return true;
  };
  const r1 = (v) => Math.round(v * 10) / 10;
  const out = [];
  let pairs = 0, rims = 0;
  const say = (rule, p, c, k, detail) => out.push({ rule, parent: name(p.el, p.pseudo), child: name(c.el, c.pseudo),
    detail, corner: ["trên trái", "trên phải", "dưới phải", "dưới trái"][k],
    at: corners(c)[k].slice(0, 2).map(Math.round) });

  const check = (c) => {
    // Khung bo gần nhất có vẽ thật; giữa đường có khung cắt bo thì phần thò ra đã bị cắt.
    let p = null, cut = false;
    for (let e = c.pseudo ? c.el : up(c.el); e && e !== document.body; e = up(e)) {
      const s = shape(e);
      if (!s || !s.rad.some((x) => x > 0.5)) continue;
      if (clips(s.s)) cut = true;
      if (s.painted) { p = s; break; }
    }
    if (!p) return;
    const isPill = (a) => Math.max(...a.rad) >= Math.min(a.w, a.h) * 0.48;
    const pill = isPill(c) || isPill(p);
    // Hình tròn (vòng quay, chấm, núm gạt) không có cạnh thẳng nên không có khe nào để so.
    if (isPill(c) && Math.abs(c.w - c.h) < 1) return;
    const pc = corners(p), cc = corners(c), rim = c.el.classList.contains("ag-cs-prism-rim-cv");
    for (let k = 0; k < 4; k++) {
      const [x, y, ux, uy] = pc[k], dx = (cc[k][0] - x) * ux, dy = (cc[k][1] - y) * uy;
      const R = p.rad[k], q = c.rad[k];
      if (Math.abs(dx) > NEAR || Math.abs(dy) > NEAR || !seen(c, k)) continue;
      pairs++;
      if (rim) {
        rims++;
        if (Math.abs(q - (R - (dx + dy) / 2)) > 0.6) say("rim", p, c, k, `canvas bo ${r1(q)}px, thẻ bo ${r1(R)}px`);
        continue;
      }
      // Lấy vài điểm trên cung của góc trong, xem có điểm nào ra ngoài cung ngoài không.
      let far = 0;
      if (dx > -0.5 && dy > -0.5) for (let a = 0; a <= 90; a += 15) {
        const t = a * Math.PI / 180;
        const vx = R - (dx + q * (1 - Math.cos(t))), vy = R - (dy + q * (1 - Math.sin(t)));
        if (vx > 0 && vy > 0) far = Math.max(far, Math.hypot(vx, vy) - R);
      }
      // Chỉ có một đường kẻ ở cạnh khác thì góc này không vẽ gì.
      if (!filled(c.el, c.s) && edged(c.s) && !MEET[k].some(line(c.s))) continue;
      // Khung cắt phần tử nằm sát mép: nền phẳng thì góc liền mạch, chỉ hỏng khi viền vòng qua góc và bị cắt cụt.
      if (cut && q < R && Math.min(dx, dy) <= 2 && !MEET[k].every(line(c.s))) continue;
      if (far > 0.6 && !cut && c.painted) {
        say("poke", p, c, k, `thò ${r1(far)}px, khung bo ${r1(R)}px, phần tử bo ${r1(q)}px`);
        continue;
      }
      if (Math.abs(dx - dy) > 3) continue;
      // Hình viên thuốc, hình tròn là hình riêng; chỉ khi ôm sát nhau mới phải cùng đường cong.
      if (pill && Math.min(dx, dy) > 2) continue;
      const lo = R - Math.max(dx, dy), hi = R - Math.min(dx, dy);
      // Khe đã ăn gần hết bo ngoài thì không còn đường cong chung: chỉ sai khi hình trong nằm gần mà tròn hơn cả khung.
      const off = hi < 3 ? Math.max(0, Math.max(dx, dy) <= 6 ? q - R : 0) : q > hi ? q - hi : q < lo ? q - lo : 0;
      if (Math.abs(off) <= SLACK) continue;
      say("nest", p, c, k, `ngoài ${r1(R)}px, khe ${r1((dx + dy) / 2)}px, trong ${r1(q)}px, `
        + `nên ${r1(Math.max((lo + hi) / 2, 0))}px`);
    }
    // Vạch mảnh dán vào một cạnh mà đầu vạch đã vào đoạn cong. Vạch liền hẳn vào cạnh (hai góc phía cạnh vuông) thì
    // được, miễn là nằm ở đoạn thẳng.
    const tall = c.h > c.w, R = Math.max(...p.rad);
    if (Math.min(c.w, c.h) > 4 || Math.max(c.w, c.h) < 12 || !c.painted || cut || R < 3) return;
    const near = tall ? Math.min(c.x - p.x, p.r - c.r) : Math.min(c.y - p.y, p.b - c.b);
    const ends = tall ? Math.min(c.y - p.y, p.b - c.b) : Math.min(c.x - p.x, p.r - c.r);
    if (near < -1 || near >= 3 || ends < 0 || ends >= R || !seen(c, 0)) return;
    const bend = R - Math.sqrt(R * R - (R - ends) ** 2);
    if (bend > 0.5) {
      say("bar", p, c, 0, `vạch cách cạnh ${r1(near)}px, đầu vạch cách góc ${r1(ends)}px, khung bo ${r1(R)}px`);
    }
  };

  const roots = scope ? [...document.querySelectorAll(scope)] : [document.body];
  if (!roots.length) return { missing: scope };
  const visit = (e) => {
    if (/^(SCRIPT|STYLE|NEXTJS-PORTAL|SVG)$/i.test(e.tagName)) return;
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return;
    const s = shape(e);
    // Nút và hàng chưa vẽ nền vẫn tính: rê chuột vào là hiện nền.
    if (s && (s.painted || (e.matches(LIVE) && s.rad.some((x) => x > 0.5)))) check(s);
    for (const w of ["::before", "::after"]) { const c = pseudoOf(e, w); if (c) check(c); }
    if (e.matches(".monaco-editor,.xterm")) return;
    for (const k of [...(e.shadowRoot?.children ?? []), ...e.children]) visit(k);
  };
  for (const e of roots) visit(e);
  return { found: out, pairs, rims };
}

const settle = (t, ms = 5000) => t.ev(`new Promise((ok) => { const t0 = performance.now(); let last = "", since = t0;
  const read = () => [...document.querySelectorAll('[class^="cs-"],[role="dialog"],[role="menu"]')].slice(0, 300)
    .map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); })
    .join("|");
  const tick = () => { const now = performance.now(), k = read(); if (k !== last) { last = k; since = now; }
    if (now - since > 350 || now - t0 > ${ms}) ok(1); else setTimeout(tick, 80); };
  tick(); })`);

const distinct = new Map(), broken = [], later = [];
let views = 0, pairs = 0, rims = 0;
const u = await tempUser(B, "levitate-corners", { verified: true, name: "Minh Anh" });
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9378), name: "levitate-corners",
  shots: SHOTS, args: ["--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });

async function gauge(ctx, id, w, scope) {
  for (const theme of THEMES) for (const style of STYLES) {
    const drawn = `document.documentElement.getAttribute("data-ag-cs-theme") === ${JSON.stringify(theme)}`;
    if (!(await t.ev(drawn))) {
      await ctx.theme(theme);
      // Sự kiện mà cài đặt giao diện phát ra: đổi nền ngay, không phải mở lại trang (menu đang mở sẽ mất).
      await t.ev(`dispatchEvent(new Event("syn-host-theme"))`);
      if (!(await t.until(drawn, 8000))) throw new Error("Prism không đổi sang nền " + theme);
    }
    await t.ev(`document.documentElement.setAttribute("data-ag-cs-corners", ${JSON.stringify(style)})`);
    await sleep(260);
    const r = await t.ev(`(${measure})(${JSON.stringify(scope ?? null)})`);
    if (r.missing) throw new Error("không thấy phạm vi đo " + r.missing);
    views++; pairs += r.pairs; rims += r.rims;
    for (const d of r.found) {
      const key = `${d.rule}|${d.parent}|${d.child}`;
      let row = distinct.get(key);
      if (!row) {
        const file = `${String(distinct.size + 1).padStart(3, "0")}-${d.rule}-${id}-${w}-${theme}-${style}`;
        distinct.set(key, row = { ...d, file, seen: [] });
        const clip = { x: Math.max(0, d.at[0] - 40), y: Math.max(0, d.at[1] - 40), width: 80, height: 80, scale: 3 };
        const { data } = await t.P("Page.captureScreenshot", { format: "png", clip });
        writeFileSync(`${SHOTS}/${file}.png`, Buffer.from(data, "base64"));
      }
      row.seen.push(`${id} ${w} ${theme} ${style} ${d.corner}: ${d.detail}`);
    }
  }
}

try {
  const ctx = await seed({ t, u, B, later: (f) => later.push(f) });
  for (const w of SIZES) {
    await t.size(w, w === 1440 ? 900 : w === 768 ? 1024 : 844, w < 500);
    await t.P("Emulation.setTouchEmulationEnabled", { enabled: w < 500 });
    for (const sc of SCENES) {
      let fresh = false;
      for (const s of sc.states.filter((x) => wanted(x.id) && (!x.only || x.only(w)))) {
        // Máy bận có thể làm một thao tác quá giờ: mở lại cảnh và thử thêm một lần rồi mới tính là hỏng.
        for (let go = 0; go < 2; go++) {
          try {
            if (!fresh || s.fresh) { await sc.open(ctx, w); fresh = true; }
            const got = (await s.open?.(ctx, w)) ?? {};
            await settle(t);
            const o = { ...(typeof s.opts === "function" ? s.opts(w) : s.opts), ...got };
            await gauge(ctx, s.id, w, o.scope);
            // Prism chỉ dựng canvas viền sáng khi chuột tới gần thẻ.
            if (s.id === "home") for (const sel of [".surface-composer-card", ".ag-cs-home-panel"]) {
              const at = await t.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)})
                .getBoundingClientRect(); return [b.x + 24, b.y + 24]; })()`);
              await t.hover(at[0] + 20, at[1] + 20); await t.hover(at[0], at[1]); await sleep(600);
              await gauge(ctx, "home-rim", w, sel);
              await ctx.park();
            }
            await s.close?.(ctx, w);
            break;
          } catch (e) {
            fresh = false;
            console.log(`  thử lại ${s.id} ${w}:`, e.message.split("\n")[0].slice(0, 200));
            if (go) broken.push(`${s.id} ${w}`);
          }
        }
      }
    }
    console.log(`  xong bề rộng ${w}: ${distinct.size} chỗ lệch khác nhau`);
  }
} finally {
  t.close();
  for (const f of later) await f();
  await u.remove();
}

const rows = [...distinct.values()].sort((a, b) => a.rule.localeCompare(b.rule) || b.seen.length - a.seen.length);
for (const r of rows) {
  console.log(`  ✗ ${r.rule} ${r.parent} > ${r.child} (${r.seen.length} lần, ${r.file}.png)\n      ${r.seen[0]}`);
}
writeFileSync(`${SHOTS}/results.json`, JSON.stringify({ views, pairs, broken, rows }, null, 1));
if (broken.length) console.log("  ! không mở được:", broken.join(", "));
console.log(`\n${views} lượt đo, ${pairs} góc lồng nhau, ${rims} góc viền sáng, ${rows.length} chỗ lệch, `
  + `${broken.length} trạng thái không mở được`);
if (wanted("home") && !rims) console.log("  ! chưa thấy canvas viền sáng nào của Prism");
process.exit(rows.length || broken.length || !pairs || (wanted("home") && !rims) ? 1 : 0);
